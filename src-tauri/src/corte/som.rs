//! Som tratado de um bruto (ecrã Áudio): limpar o ruído de fundo e realçar a voz. Desligado por omissão.
//!
//! Trata-se o som inteiro de cada bruto uma vez e guarda-se na cache das cópias; **o mesmo ficheiro** serve o visor e a
//! exportação, por isso o que se ouve num é o que sai no outro. Só filtros do ffmpeg:
//! - limpar: `afftdn`, com o ruído de fundo medido em cada bruto (os 10 % de momentos mais calmos);
//! - realçar: menos graves embrulhados, mais presença, e um compressor que aproxima as frases em volume.
//!
//! - profissional, por pista (`Pista`): equalizador de 4 bandas, compressor, «s» e eco. Na música trata-se o ficheiro
//!   inteiro da mesma maneira (`musica_tratada`), e é esse que o visor e a exportação tocam.
//!
//! No fim a voz volta ao volume que tinha: senão o «depois» parecia melhor só por estar mais alto, e as contas da
//! música deixavam de bater. O `afftdn` atrasa o som (25 ms na versão de hoje) e não o diz; mede-se o atraso com um
//! impulso e desconta-se, para a voz não se descolar dos lábios.

use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Mutex, OnceLock};

use super::exportar::{correr, Parcial};
use super::{arquivo, copias, ferramentas};
use crate::projecto::{Bruto, Limpeza, Musica, Pista, Som};

/// Muda-se quando o tratamento passa a soar diferente (os ficheiros antigos deixam de servir).
const RECEITA: &str = "s1";
/// Taxa a que se mede (basta para a voz) e tamanho de cada momento.
const TAXA_DE_MEDIR: usize = 8_000;
const MOMENTO: usize = TAXA_DE_MEDIR / 10;
/// Volume a que se leva a voz antes do compressor, para ele actuar igual num bruto baixo e num alto.
const VOZ_NO_COMPRESSOR_DB: f64 = -20.0;

/// Há alguma coisa a fazer ao som dos brutos?
pub fn trata(s: &Som) -> bool {
    s.limpar != Limpeza::Nao || s.realcar || !s.voz.neutra()
}

fn db(potencia: f64) -> f64 {
    10.0 * potencia.max(1e-12).log10()
}

/// Potência média de cada momento de 100 ms, acima de 100 Hz (o ronco do ar condicionado não é voz).
fn momentos(f: &Path) -> Result<Vec<f64>, String> {
    let r = ferramentas::comando("ffmpeg")
        .args(["-v", "error", "-nostdin", "-i"])
        .arg(f)
        .args(["-map", "0:a:0", "-af", "highpass=f=100:p=2,highpass=f=100:p=2", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"])
        .output()
        .map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    if !r.status.success() {
        return Err(format!("não consegui ler o som: {}", String::from_utf8_lossy(&r.stderr).trim()));
    }
    let amostras: Vec<f64> = r.stdout.chunks_exact(2).map(|b| f64::from(i16::from_le_bytes([b[0], b[1]])) / 32768.0).collect();
    Ok(amostras.chunks(MOMENTO).filter(|c| c.len() == MOMENTO).map(|c| c.iter().map(|x| x * x).sum::<f64>() / MOMENTO as f64).collect())
}

/// Ruído de fundo (dB): o nível dos momentos mais calmos. Sem contar o silêncio digital, que não é a sala.
fn ruido(m: &[f64]) -> Option<f64> {
    let mut v: Vec<f64> = m.iter().copied().filter(|p| db(*p) > -85.0).collect();
    v.sort_by(f64::total_cmp);
    v.get(v.len() / 10).map(|p| db(*p))
}

/// Nível da voz (dB) nos momentos `quais`.
fn nivel(m: &[f64], quais: &[usize]) -> Option<f64> {
    let v: Vec<f64> = quais.iter().filter_map(|i| m.get(*i)).copied().collect();
    (!v.is_empty()).then(|| db(v.iter().sum::<f64>() / v.len() as f64))
}

/// Quantas amostras (a 48 kHz) o redutor de ruído atrasa o som neste ffmpeg.
fn atraso() -> usize {
    static ATRASO: OnceLock<usize> = OnceLock::new();
    *ATRASO.get_or_init(|| {
        const ONDE: usize = 24_000;
        let r = ferramentas::comando("ffmpeg")
            .args(["-v", "error", "-nostdin", "-f", "lavfi", "-i", &format!("aevalsrc='if(eq(n\\,{ONDE}),0.5,0)':s=48000:d=1")])
            .args(["-af", "afftdn=nr=12:nf=-40", "-f", "f32le", "-"])
            .output();
        let Ok(r) = r else { return 0 };
        let pico = r
            .stdout
            .chunks_exact(4)
            .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]).abs())
            .enumerate()
            .max_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(i, _)| i);
        pico.map(|i| i.saturating_sub(ONDE)).unwrap_or(0)
    })
}

/// Os filtros, a partir do ruído e da voz medidos (dB).
fn filtros(s: &Som, ruido: f64, voz: f64, atraso: usize) -> String {
    let mut f = vec!["highpass=f=80".to_string()];
    let reducao = match s.limpar {
        Limpeza::Nao => None,
        Limpeza::Pouco => Some(12),
        Limpeza::Muito => Some(22),
    };
    if let Some(nr) = reducao {
        // +14 dB: o `nf` do filtro conta por banda; calibrado a 22/12/2026 com fala sintética sobre ruído rosa.
        f.push(format!("afftdn=nr={nr}:nf={:.1}", (ruido + 14.0).clamp(-80.0, -20.0)));
        // Desconta o atraso; o fim perde-se em silêncio, que se repõe.
        f.push(format!("apad=pad_len={atraso},atrim=start_sample={atraso},asetpts=N/SR/TB"));
    }
    f.extend(equalizador(&s.voz));
    if s.realcar || s.voz.comp > 0.0 || s.voz.ess > 0.0 {
        f.push(format!("volume={:.2}dB", (VOZ_NO_COMPRESSOR_DB - voz).clamp(-30.0, 40.0)));
    }
    if s.realcar {
        f.push("equalizer=f=250:t=q:w=1:g=-2.5,equalizer=f=3500:t=q:w=0.9:g=3".into());
        f.push("acompressor=threshold=-24dB:ratio=3:attack=8:release=180:knee=6".into());
    }
    f.extend(dinamica(&s.voz));
    f.join(",")
}

/// As quatro bandas: prateleira nos graves e no brilho, sino nas outras duas. A curva do ecrã faz a mesma conta (`som.ts`).
pub const BANDAS_HZ: [f64; 4] = [90.0, 350.0, 2500.0, 9000.0];
fn equalizador(p: &Pista) -> Vec<String> {
    let tipos = ["lowshelf", "equalizer", "equalizer", "highshelf"];
    let v = tipos.iter().zip(BANDAS_HZ).zip(p.limitada().eq);
    v.filter(|(_, g)| *g != 0.0).map(|((t, hz), g)| format!("{t}=f={hz}:t=q:w=0.707:g={g:.2}")).collect()
}

/// Compressor, «s» e eco, com o som já ao volume de trabalho (`VOZ_NO_COMPRESSOR_DB`).
fn dinamica(p: &Pista) -> Vec<String> {
    let p = p.limitada();
    let mut f = Vec::new();
    if p.comp > 0.0 {
        let c = p.comp / 100.0;
        f.push(format!("acompressor=threshold={:.1}dB:ratio={:.2}:attack=8:release=180:knee=6", -20.0 - 10.0 * c, 1.0 + 4.0 * c));
    }
    if p.ess > 0.0 {
        // Medido a 22/12/2026: a 0,3 tira 8 dB aos «s» e a 0,5 tira 10,7, sem mexer na voz; daí para cima não tira mais.
        f.push(format!("deesser=i={:.3}:m=0.5", p.ess / 100.0 * 0.5));
    }
    if p.eco > 0.0 {
        // Reflexos curtos de uma sala pequena. Acabam em 0,1 s, a folga que os cortes deixam à volta da fala: um eco mais
        // longo deixava ouvir, depois do corte, a cauda de uma palavra que se tirou.
        let e = p.eco / 100.0;
        let forcas = [0.45, 0.35, 0.27, 0.2].map(|x| format!("{:.3}", x * e)).join("|");
        f.push(format!("aecho=1:1:23|41|67|97:{forcas}"));
    }
    f
}

/// O ficheiro do som tratado deste bruto na cache (só depende do original e do tratamento).
fn destino(pasta: &Path, b: &Bruto, s: &Som) -> PathBuf {
    let mut trat = format!("{RECEITA}|{:?}|{}", s.limpar, s.realcar);
    if !s.voz.neutra() {
        trat.push_str(&format!("|{:?}", s.voz.limitada()));
    }
    pasta.join(format!("som-{}-{:08x}.mp4", copias::chave_do_bruto(b).0, copias::fnv1a(&trat) as u32))
}

/// Uma de cada vez: o visor e a exportação podem pedir o mesmo som ao mesmo tempo.
static TRANCA: Mutex<()> = Mutex::new(());

fn passo(mut args: Vec<std::ffi::OsString>, saida: &Path, cancelar: &AtomicBool) -> Result<(), String> {
    let mut c = ferramentas::comando("ffmpeg");
    c.args(["-v", "error", "-y"]).args(args.drain(..)).args(["-map_metadata", "-1"]).arg(saida);
    let (bem, erros) = correr(c, cancelar, &|_| {})?;
    bem.then_some(()).ok_or_else(|| format!("não consegui tratar o som: {}", erros.lines().last().unwrap_or("?")))
}

/// O som tratado de um bruto (48 kHz, estéreo, sem perdas, com os tempos do original). `None` = nada a tratar.
pub fn tratado(pasta: &Path, b: &Bruto, s: &Som, cancelar: &AtomicBool) -> Result<Option<PathBuf>, String> {
    if !trata(s) || b.media.audio.is_none() {
        return Ok(None);
    }
    let final_ = destino(pasta, b, s);
    let _guarda = TRANCA.lock().unwrap_or_else(|e| e.into_inner());
    if final_.is_file() {
        copias::marcar_uso(&final_);
        return Ok(Some(final_));
    }
    std::fs::create_dir_all(pasta).map_err(|e| format!("não consegui criar a cache: {e}"))?;
    let os = |v: &[&str]| v.iter().map(std::ffi::OsString::from).collect::<Vec<_>>();
    // 1. Tira-se o som uma só vez (o bruto pode ter gigabytes e estar num disco lento), já no tempo do ficheiro.
    let cru = Parcial(final_.with_extension("cru.parcial.mp4"));
    let fonte = arquivo::fonte(b)?.caminho();
    let mut a = os(&["-i"]);
    a.push(fonte.into());
    a.extend(os(&["-map", "0:a:0", "-af", "aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo", "-c:a", "alac"]));
    passo(a, &cru.0, cancelar)?;
    // 2. Mede-se a sala e a voz.
    let antes = momentos(&cru.0)?;
    let Some(sala) = ruido(&antes) else { return Ok(None) }; // silêncio digital: não há o que tratar
    let fala: Vec<usize> = (0..antes.len()).filter(|i| db(antes[*i]) > sala + 10.0).collect();
    // Sem fala não há voz a realçar: o ganho do realce só levantava a sala (de −57 para −23 dB, 22/12/2026).
    let sem_fala = fala.is_empty();
    let pista = if sem_fala { Pista { comp: 0.0, ess: 0.0, ..s.voz } } else { s.voz };
    let s = &Som { realcar: s.realcar && !sem_fala, voz: pista, ..s.clone() };
    if !trata(s) {
        return Ok(None);
    }
    let voz = nivel(&antes, &fala).unwrap_or(sala);
    // 3. Trata-se e devolve-se à voz o volume que tinha.
    let meio = Parcial(final_.with_extension("meio.parcial.mp4"));
    let mut a = os(&["-i"]);
    a.push(cru.0.clone().into());
    // Em vírgula flutuante até ao fim, para nada cortar nos picos pelo caminho.
    let f = format!("aformat=sample_fmts=fltp,{}", filtros(s, sala, voz, if s.limpar == Limpeza::Nao { 0 } else { atraso() }));
    a.extend(os(&["-af", &f, "-c:a", "alac", "-sample_fmt", "s32p"]));
    passo(a, &meio.0, cancelar)?;
    // Sem fala não há voz a que acertar: fica como saiu.
    let depois = nivel(&momentos(&meio.0)?, &fala);
    let acerto = depois.map(|d| voz - d).unwrap_or(0.0).clamp(-40.0, 40.0);
    let parcial = Parcial(final_.with_extension("parcial.mp4"));
    let mut a = os(&["-i"]);
    a.push(meio.0.clone().into());
    a.extend(os(&["-af", &format!("aformat=sample_fmts=fltp,volume={acerto:.2}dB"), "-c:a", "alac", "-sample_fmt", "s32p", "-movflags", "+faststart"]));
    passo(a, &parcial.0, cancelar)?;
    std::fs::rename(&parcial.0, &final_).map_err(|e| format!("não consegui guardar o som tratado: {e}"))?;
    Ok(Some(final_))
}

/// A música com o equalizador, o compressor e o eco dela (48 kHz, estéreo, sem perdas, com os tempos do ficheiro). `None`
/// = nada a tratar. `chave` diz que ficheiro é (caminho, tamanho e data).
pub fn musica_tratada(pasta: &Path, m: &Musica, chave: &str, pista: &Pista, cancelar: &AtomicBool) -> Result<Option<PathBuf>, String> {
    let p = Pista { ess: 0.0, ..pista.limitada() };
    if p.neutra() {
        return Ok(None);
    }
    let final_ = pasta.join(format!("som-musica-{chave}-{:08x}.mp4", copias::fnv1a(&format!("{RECEITA}|{p:?}")) as u32));
    let _guarda = TRANCA.lock().unwrap_or_else(|e| e.into_inner());
    if final_.is_file() {
        copias::marcar_uso(&final_);
        return Ok(Some(final_));
    }
    std::fs::create_dir_all(pasta).map_err(|e| format!("não consegui criar a cache: {e}"))?;
    let original = Path::new(&m.caminho);
    let antes = momentos(original)?;
    let todos: Vec<usize> = (0..antes.len()).collect();
    let nivel_antes = nivel(&antes, &todos).unwrap_or(VOZ_NO_COMPRESSOR_DB);
    let ganho = (VOZ_NO_COMPRESSOR_DB - nivel_antes).clamp(-30.0, 40.0);
    let mut f = vec!["aresample=48000:async=1:first_pts=0".to_string(), "aformat=sample_fmts=fltp:channel_layouts=stereo".into()];
    f.extend(equalizador(&p));
    f.push(format!("volume={ganho:.2}dB"));
    f.extend(dinamica(&p));
    // Volta ao volume que tinha e sem passar do zero: mais graves não podem estalar.
    f.push(format!("volume={:.2}dB,alimiter=limit=0.95:level=false:latency=true", -ganho));
    let parcial = Parcial(final_.with_extension("parcial.mp4"));
    let os = |v: &[&str]| v.iter().map(std::ffi::OsString::from).collect::<Vec<_>>();
    let mut a = os(&["-i"]);
    a.push(original.into());
    a.extend(os(&["-map", "0:a:0", "-af", &f.join(","), "-c:a", "alac", "-sample_fmt", "s32p", "-movflags", "+faststart"]));
    passo(a, &parcial.0, cancelar)?;
    std::fs::rename(&parcial.0, &final_).map_err(|e| format!("não consegui guardar a música tratada: {e}"))?;
    Ok(Some(final_))
}

/// A cópia leve do visor com o som tratado no lugar do original. A imagem não se volta a codificar.
pub fn copia_do_visor(pasta: &Path, b: &Bruto, s: &Som, cancelar: &AtomicBool) -> Result<Option<PathBuf>, String> {
    let Some(som) = tratado(pasta, b, s, cancelar)? else { return Ok(None) };
    let copia = copias::fazer(pasta, b, &|_| {})?;
    let final_ = pasta.join(format!("visor-{}", som.file_name().unwrap_or_default().to_string_lossy()));
    let _guarda = TRANCA.lock().unwrap_or_else(|e| e.into_inner());
    if final_.is_file() {
        copias::marcar_uso(&final_);
        return Ok(Some(final_));
    }
    let parcial = Parcial(final_.with_extension("parcial.mp4"));
    let os = |v: &[&str]| v.iter().map(std::ffi::OsString::from).collect::<Vec<_>>();
    let mut a = os(&["-i"]);
    a.push(copia.caminho.into());
    a.push("-i".into());
    a.push(som.into());
    a.extend(os(&["-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart"]));
    passo(a, &parcial.0, cancelar)?;
    std::fs::rename(&parcial.0, &final_).map_err(|e| format!("não consegui guardar a cópia: {e}"))?;
    Ok(Some(final_))
}

/// Com a sala mais perto da voz do que isto, realçar sem limpar levanta o ruído. Medido a 22/12/2026 com voz e ruído reais:
/// de 17,8 dB de distância passava a 10,0; com «Muito» ficava em 24,8.
const SALA_PERTO_DA_VOZ_DB: f64 = 25.0;

/// Neste bruto, o ruído da sala está perto da voz? Mede-se na cópia leve, que se lê depressa. Sem fala não há realce: não.
pub fn sala_ruidosa(copia: &Path) -> Result<bool, String> {
    let m = momentos(copia)?;
    let Some(sala) = ruido(&m) else { return Ok(false) };
    let fala: Vec<usize> = (0..m.len()).filter(|i| db(m[*i]) > sala + 10.0).collect();
    Ok(nivel(&m, &fala).is_some_and(|voz| voz - sala < SALA_PERTO_DA_VOZ_DB))
}

/// Algum destes brutos tem a sala perto da voz? Para o ecrã Áudio sugerir «Limpar» quando só se realça.
#[tauri::command]
pub async fn som_sala_ruidosa(app: tauri::AppHandle, brutos: Vec<Bruto>) -> Result<bool, String> {
    let pasta = copias::pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        for b in brutos.iter().filter(|b| b.media.audio.is_some()) {
            if sala_ruidosa(Path::new(&copias::fazer(&pasta, b, &|_| {})?.caminho))? {
                return Ok(true);
            }
        }
        Ok(false)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Para o visor tocar com o som tratado: caminho da cópia, ou `null` se não há nada a tratar neste bruto.
#[tauri::command]
pub async fn som_no_visor(app: tauri::AppHandle, bruto: Bruto, som: Som) -> Result<Option<String>, String> {
    let pasta = copias::pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        copia_do_visor(&pasta, &bruto, &som, &AtomicBool::new(false)).map(|c| c.map(|c| c.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
pub(super) mod testes {
    use super::*;
    use crate::projecto::{AudioInfo, Cor, Media, Original};
    use std::process::Command;

    fn ffmpeg(args: &[&str]) {
        let r = Command::new("ffmpeg").args(["-v", "error", "-y"]).args(args).output().unwrap();
        assert!(r.status.success(), "{}", String::from_utf8_lossy(&r.stderr));
    }

    /// 9 s: «fala» (tom de 700 Hz às rajadas, a segunda mais baixa) aos 2–4 s e 5–7 s, sobre ruído de sala. O som começa
    /// 0,3 s depois da imagem, como em alguns telemóveis.
    pub fn bruto_com_ruido(pasta: &Path) -> Bruto {
        std::fs::create_dir_all(pasta).unwrap();
        let f = pasta.join("C0001.MP4");
        ffmpeg(&["-f", "lavfi", "-i", "testsrc2=s=320x180:r=25:d=9", "-itsoffset", "0.3", "-f", "lavfi", "-i",
                 "sine=f=700:d=8.7:r=48000,volume='if(between(t,1.7,3.7),2,if(between(t,4.7,6.7),0.6,0))*gt(sin(2*PI*4*t),-0.3)':eval=frame[v];\
                  anoisesrc=c=pink:a=0.03:d=8.7:r=48000:seed=5[r];[v][r]amix=inputs=2:normalize=0",
                 "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", "-f", "mov", f.to_str().unwrap()]);
        Bruto {
            id: "b".into(),
            nome: "C0001.MP4".into(),
            original: Original { caminho: f.to_string_lossy().into(), disco: None, tamanho_bytes: 0, modificado_em: None },
            comprimido: None,
            media: Media {
                duracao_ms: 9000,
                largura: Some(320),
                altura: Some(180),
                cor: Cor { curva: Some("rec709".into()), gamut: None, fonte: None },
                audio: Some(AudioInfo { canais: 1, taxa_hz: 48000, codec: None }),
                ..Default::default()
            },
            claquete: None,
            ruido_da_sala: None,
        }
    }

    /// Amostras a 48 kHz, no tempo do ficheiro. Passa por estéreo, como no visor e no exportar (um bruto mono perde aí 3 dB).
    pub fn pcm(f: &Path) -> Vec<f64> {
        let r = Command::new("ffmpeg").args(["-v", "error", "-i"]).arg(f)
            .args(["-map", "0:a:0", "-af", "aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo,highpass=f=100", "-ac", "1", "-f", "f32le", "-"]).output().unwrap();
        r.stdout.chunks_exact(4).map(|b| f64::from(f32::from_le_bytes([b[0], b[1], b[2], b[3]]))).collect()
    }

    pub fn rms(v: &[f64], de: f64, ate: f64) -> f64 {
        let v = &v[(de * 48000.0) as usize..((ate * 48000.0) as usize).min(v.len())];
        db(v.iter().map(|x| x * x).sum::<f64>() / v.len() as f64)
    }

    /// Desvio (amostras) entre as envolventes de dois sons: o tom repete-se, a envolvente das rajadas não engana.
    pub fn desvio(a: &[f64], b: &[f64]) -> i64 {
        let env = |v: &[f64]| {
            let mut e = 0.0;
            v.iter().map(|x| { e += (x.abs() - e) * 0.004; e }).collect::<Vec<f64>>()
        };
        let (a, b) = (env(a), env(b));
        (-3000i64..=3000).step_by(24).max_by(|x, y| {
            let c = |d: i64| (96_000..190_000).step_by(16).map(|i| a[(i as i64 + d) as usize] * b[i]).sum::<f64>()
                / (96_000..190_000).step_by(16).map(|i| a[(i as i64 + d) as usize].powi(2)).sum::<f64>().sqrt();
            c(*x).total_cmp(&c(*y))
        }).unwrap()
    }

    #[test]
    fn limpa_a_sala_sem_atrasar_nem_mudar_o_volume_da_voz() {
        let pasta = std::env::temp_dir().join(format!("hn-som-{}", crate::projecto::novo_id()));
        let b = bruto_com_ruido(&pasta);
        let nao = AtomicBool::new(false);
        let cache = pasta.join("copias");
        let antes = pcm(Path::new(&b.original.caminho));
        assert_eq!(tratado(&cache, &b, &Som::default(), &nao).unwrap(), None, "desligado por omissão");
        for (limpar, realcar, minimo, maximo) in
            [(Limpeza::Pouco, false, 7.0, 15.0), (Limpeza::Muito, false, 12.0, 26.0), (Limpeza::Nao, true, -8.0, 4.0), (Limpeza::Muito, true, 6.0, 26.0)]
        {
            let s = Som { limpar, realcar, ..Default::default() };
            let f = tratado(&cache, &b, &s, &nao).unwrap().unwrap();
            let depois = pcm(&f);
            let desceu = rms(&antes, 0.5, 1.8) - rms(&depois, 0.5, 1.8);
            assert!((minimo..=maximo).contains(&desceu), "{s:?}: a sala desceu {desceu:.1} dB");
            let voz = |v: &[f64]| 10.0 * ((10f64.powf(rms(v, 2.0, 4.0) / 10.0) + 10f64.powf(rms(v, 5.0, 7.0) / 10.0)) / 2.0).log10();
            assert!((voz(&antes) - voz(&depois)).abs() < 1.5, "{s:?}: a voz passou de {:.1} para {:.1}", voz(&antes), voz(&depois));
            let d = desvio(&depois, &antes);
            assert!(d.abs() <= 96, "{s:?}: o som desviou-se {d} amostras"); // 2 ms
            if realcar {
                let dif = |v: &[f64]| rms(v, 2.0, 4.0) - rms(v, 5.0, 7.0);
                assert!(dif(&depois) < dif(&antes) - 2.0, "as frases aproximam-se: {:.1} → {:.1}", dif(&antes), dif(&depois));
            }
            assert_eq!(tratado(&cache, &b, &s, &nao).unwrap().unwrap(), f, "reaproveita");
        }
        // O visor toca a mesma imagem com este som.
        let s = Som { limpar: Limpeza::Muito, ..Default::default() };
        let v = copia_do_visor(&cache, &b, &s, &nao).unwrap().unwrap();
        assert!(v.starts_with(&cache));
        assert!(desvio(&pcm(&v), &antes).abs() <= 96);
        assert!(std::fs::read_dir(&cache).unwrap().flatten().all(|e| !e.file_name().to_string_lossy().contains("parcial")));
        std::fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn sem_som_ou_em_silencio_nao_ha_nada_a_tratar() {
        let pasta = std::env::temp_dir().join(format!("hn-som-{}", crate::projecto::novo_id()));
        let mut b = bruto_com_ruido(&pasta);
        let (nao, s) = (AtomicBool::new(false), Som { limpar: Limpeza::Muito, realcar: true, ..Default::default() });
        let mudo = pasta.join("mudo.mp4");
        ffmpeg(&["-f", "lavfi", "-i", "color=s=64x64:d=2", "-f", "lavfi", "-i", "anullsrc=r=48000:d=2", "-shortest", "-c:v", "libx264", mudo.to_str().unwrap()]);
        b.original.caminho = mudo.to_string_lossy().into();
        assert_eq!(tratado(&pasta.join("c"), &b, &s, &nao).unwrap(), None);
        b.media.audio = None;
        assert_eq!(tratado(&pasta.join("c"), &b, &s, &nao).unwrap(), None);
        std::fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn avisa_so_quando_a_sala_esta_perto_da_voz() {
        let pasta = std::env::temp_dir().join(format!("hn-som-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        // Voz a cerca de −20 dB dos 2 aos 6 s, com a sala a distâncias diferentes; e um plano só com sala.
        for (nome, sala, voz, ruidosa) in [("perto", 0.06, 1.0, true), ("longe", 0.004, 1.0, false), ("sem-fala", 0.06, 0.0, false), ("silencio", 0.0, 0.0, false)] {
            let f = pasta.join(format!("{nome}.wav"));
            ffmpeg(&["-f", "lavfi", "-i", &format!("sine=f=700:d=8:r=48000,volume='{voz}*between(t,2,6)':eval=frame[v];\
                      anoisesrc=c=pink:a={sala}:d=8:r=48000:seed=5[r];[v][r]amix=inputs=2:normalize=0"), f.to_str().unwrap()]);
            let m = momentos(&f).unwrap();
            eprintln!("{nome}: voz − sala = {:.1}", db(m[40]) - db(m[10]));
            assert_eq!(sala_ruidosa(&f).unwrap(), ruidosa, "{nome}");
        }
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Planos só com ruído de sala (mãos a trabalhar, produto): o realce não tem voz e não pode levantar a sala.
    #[test]
    fn sem_fala_o_realce_nao_levanta_a_sala() {
        let pasta = std::env::temp_dir().join(format!("hn-som-{}", crate::projecto::novo_id()));
        let mut b = bruto_com_ruido(&pasta);
        let sala = pasta.join("sala.mov");
        ffmpeg(&["-f", "lavfi", "-i", "color=s=64x64:d=6", "-f", "lavfi", "-i", "anoisesrc=c=pink:a=0.01:d=6:r=48000:seed=5",
                 "-c:v", "libx264", "-c:a", "pcm_s16le", sala.to_str().unwrap()]);
        b.original.caminho = sala.to_string_lossy().into();
        let nao = AtomicBool::new(false);
        let antes = rms(&pcm(&sala), 1.0, 5.0);
        for limpar in [Limpeza::Nao, Limpeza::Muito] {
            let s = Som { limpar, realcar: true, ..Default::default() };
            let f = tratado(&pasta.join("c"), &b, &s, &nao).unwrap().unwrap_or(sala.clone());
            let depois = rms(&pcm(&f), 1.0, 5.0);
            assert!(depois < antes + 1.0, "{limpar:?}: a sala passou de {antes:.1} para {depois:.1} dB");
        }
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Nível (dB) só à volta de uma frequência.
    fn banda(f: &Path, hz: f64, de: f64, ate: f64) -> f64 {
        let filtro = format!("aformat=channel_layouts=stereo,bandpass=f={hz}:t=q:w=3,bandpass=f={hz}:t=q:w=3");
        let r = Command::new("ffmpeg").args(["-v", "error", "-i"]).arg(f)
            .args(["-map", "0:a:0", "-af", &filtro, "-ar", "48000", "-ac", "1", "-f", "f32le", "-"]).output().unwrap();
        let v: Vec<f64> = r.stdout.chunks_exact(4).map(|b| f64::from(f32::from_le_bytes([b[0], b[1], b[2], b[3]]))).collect();
        rms(&v, de, ate)
    }

    fn musica(f: &Path) -> Musica {
        super::super::musica::ler(f).unwrap()
    }

    #[test]
    fn o_equalizador_da_musica_faz_o_que_a_curva_mostra() {
        let pasta = std::env::temp_dir().join(format!("hn-som-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let f = pasta.join("m.wav");
        ffmpeg(&["-f", "lavfi", "-i", "anoisesrc=c=pink:a=0.2:d=8:r=48000:seed=9", "-ac", "2", f.to_str().unwrap()]);
        let nao = AtomicBool::new(false);
        let trata = |p: Pista| musica_tratada(&pasta, &musica(&f), "x", &p, &nao).unwrap();
        assert_eq!(trata(Pista::default()), None);
        assert_eq!(trata(Pista { ess: 80.0, ..Default::default() }), None, "os «s» são só da voz");
        // Uma banda de cada vez: muda essa, e longe dela (a mais de duas oitavas) quase nada.
        for (i, hz) in [45.0, 350.0, 2500.0, 15_000.0].into_iter().enumerate() {
            let mut p = Pista::default();
            p.eq[i] = -9.0;
            let g = trata(p).unwrap();
            let mudou = banda(&g, hz, 1.0, 7.0) - banda(&f, hz, 1.0, 7.0);
            assert!((-9.8..=-6.0).contains(&mudou), "banda {i}: {mudou:.1} dB");
            let longe = [2500.0, 9000.0, 90.0, 350.0][i];
            let ao_lado = banda(&g, longe, 1.0, 7.0) - banda(&f, longe, 1.0, 7.0);
            assert!(ao_lado.abs() < 1.2, "a banda {i} mexeu nos {longe} Hz: {ao_lado:.1} dB");
        }
        // Fora dos limites não rebenta.
        assert!(trata(Pista { eq: [99.0, f64::NAN, 0.0, 0.0], comp: 900.0, ess: 0.0, eco: -3.0 }).is_some());
        std::fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn o_som_profissional_da_voz_nao_a_atrasa_nem_lhe_muda_o_volume() {
        let pasta = std::env::temp_dir().join(format!("hn-som-{}", crate::projecto::novo_id()));
        let mut b = bruto_com_ruido(&pasta);
        // A mesma «fala», com um «s» (só agudos) no fim de cada rajada.
        let f = pasta.join("s.mov");
        ffmpeg(&["-i", &b.original.caminho, "-f", "lavfi", "-i",
                 "anoisesrc=c=white:a=0.3:d=9:r=48000:seed=2,highpass=f=5000:p=2,highpass=f=5000:p=2,volume='between(t,2,4)*lt(mod(t,0.5),0.12)':eval=frame",
                 "-filter_complex", "[0:a][1:a]amix=inputs=2:normalize=0[a]", "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "pcm_s16le", f.to_str().unwrap()]);
        b.original.caminho = f.to_string_lossy().into();
        let (nao, cache) = (AtomicBool::new(false), pasta.join("copias"));
        let antes = pcm(&f);
        let voz = |v: &[f64]| 10.0 * ((10f64.powf(rms(v, 2.0, 4.0) / 10.0) + 10f64.powf(rms(v, 5.0, 7.0) / 10.0)) / 2.0).log10();
        let dif = |v: &[f64]| rms(v, 2.0, 4.0) - rms(v, 5.0, 7.0);
        let com = |voz: Pista| Som { voz, ..Default::default() };
        let mut feitos = Vec::new();
        for p in [
            Pista { comp: 100.0, ..Default::default() },
            Pista { ess: 100.0, ..Default::default() },
            Pista { eco: 100.0, ..Default::default() },
            Pista { eq: [-6.0, -2.0, 2.5, 1.5], comp: 45.0, ess: 30.0, eco: 20.0 },
        ] {
            let g = tratado(&cache, &b, &com(p), &nao).unwrap().expect("há o que tratar");
            let depois = pcm(&g);
            assert!((voz(&antes) - voz(&depois)).abs() < 1.5, "{p:?}: a voz passou de {:.1} para {:.1}", voz(&antes), voz(&depois));
            assert!(desvio(&depois, &antes).abs() <= 960, "{p:?}: desviou-se {} amostras", desvio(&depois, &antes));
            assert!(!feitos.contains(&g), "cada ajuste tem o seu ficheiro");
            feitos.push(g);
        }
        // O compressor aproxima as frases.
        assert!(dif(&pcm(&feitos[0])) < dif(&antes) - 2.0, "{:.1} → {:.1}", dif(&antes), dif(&pcm(&feitos[0])));
        // Os «s» descem e o corpo da voz não.
        let s = banda(&feitos[1], 8000.0, 2.0, 4.0) - banda(&f, 8000.0, 2.0, 4.0);
        let corpo = banda(&feitos[1], 700.0, 2.0, 4.0) - banda(&f, 700.0, 2.0, 4.0);
        assert!(s < -5.0 && corpo.abs() < 1.5, "«s» {s:.1} dB, voz {corpo:.1} dB");
        // O eco acaba depressa: 0,15 s depois da fala já não há cauda acima da sala.
        assert!((rms(&pcm(&feitos[2]), 4.2, 4.6) - rms(&antes, 4.2, 4.6)).abs() < 3.5);
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Plano sem fala: o compressor não pode levantar a sala.
    #[test]
    fn sem_fala_o_compressor_nao_levanta_a_sala() {
        let pasta = std::env::temp_dir().join(format!("hn-som-{}", crate::projecto::novo_id()));
        let mut b = bruto_com_ruido(&pasta);
        let sala = pasta.join("sala.mov");
        ffmpeg(&["-f", "lavfi", "-i", "color=s=64x64:d=6", "-f", "lavfi", "-i", "anoisesrc=c=pink:a=0.01:d=6:r=48000:seed=5", "-c:v", "libx264", "-c:a", "pcm_s16le", sala.to_str().unwrap()]);
        b.original.caminho = sala.to_string_lossy().into();
        let nao = AtomicBool::new(false);
        let so_comp = Som { voz: Pista { comp: 100.0, ess: 50.0, ..Default::default() }, ..Default::default() };
        assert_eq!(tratado(&pasta.join("c"), &b, &so_comp, &nao).unwrap(), None);
        let com_eq = Som { voz: Pista { eq: [0.0, 0.0, 0.0, -6.0], comp: 100.0, ..Default::default() }, ..Default::default() };
        let g = tratado(&pasta.join("c"), &b, &com_eq, &nao).unwrap().unwrap();
        assert!(rms(&pcm(&g), 1.0, 5.0) < rms(&pcm(&sala), 1.0, 5.0) + 1.0);
        std::fs::remove_dir_all(pasta).unwrap();
    }
}
