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
//! No fim, a voz de cada bruto em que se ouve alguém fica ao mesmo volume (`volume_certo`): gravadas com o microfone a distâncias diferentes, uma
//! frase saía mais baixa do que a seguinte. O ganho é um só para o bruto inteiro, nunca corte a corte, e tem um tecto. Sem palavras, o som volta ao
//! volume que tinha: levantá-lo era levantar a sala. O visor conta com isto (`musica::voz_nas_copias`). O `afftdn` atrasa o som (25 ms na versão de hoje) e não o diz; mede-se o atraso com um
//! impulso e desconta-se, para a voz não se descolar dos lábios.

use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Mutex, OnceLock};

use super::exportar::{correr, Parcial};
use super::{arquivo, copias, ferramentas, musica, receita};
use crate::projecto::{Bruto, Limpeza, Musica, Palavra, Pista, Projecto, Som};

/// Muda-se quando o tratamento passa a soar diferente (os ficheiros antigos deixam de servir).
const RECEITA: &str = "s1";
/// Taxa a que se mede (basta para a voz) e tamanho de cada momento.
const TAXA_DE_MEDIR: usize = 8_000;
const MOMENTO: usize = TAXA_DE_MEDIR / 10;
/// Volume a que se leva a voz antes do compressor, para ele actuar igual num bruto baixo e num alto.
const VOZ_NO_COMPRESSOR_DB: f64 = -20.0;
/// Onde fica a voz de todos os brutos (LUFS, medidos só onde há palavras). O volume final do vídeo acerta-se depois: isto só tem de ser igual em
/// todos, e baixo que chegue para os picos caberem.
const VOZ_LUFS: f64 = -20.0;
/// Quanto pode subir ou descer. Mais do que isto a subir, a sala desse bruto vinha atrás e ouvia-se entrar e sair a cada corte.
const ACERTO_DB: (f64, f64) = (-20.0, 12.0);
/// Com menos fala do que isto, o que se mede pode ser uma tosse.
const FALA_PARA_MEDIR_MS: i64 = 1500;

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

/// O volume (LUFS) com que fica a voz de um bruto gravada a `lufs`, se o som dele se tratar.
fn volume_certo(lufs: f64) -> f64 {
    lufs + (VOZ_LUFS - lufs).clamp(ACERTO_DB.0, ACERTO_DB.1)
}

/// O filtro que deixa só as palavras deste bruto, para lhe medir a voz. `None` = não se ouve ninguém o bastante para isso.
fn so_a_voz(b: &Bruto, palavras: &[Palavra]) -> Option<String> {
    let dito: i64 = musica::trechos_de_fala(palavras, b.media.duracao_ms).iter().map(|(i, f)| f - i).sum();
    musica::so_a_fala(palavras, b.media.duracao_ms).filter(|_| dito >= FALA_PARA_MEDIR_MS)
}

/// A que volume (LUFS) se ouve a voz de um bruto que foi gravada a `lufs`: a que tinha, ou a que o tratamento lhe dá.
pub(crate) fn volume_da_voz(s: &Som, b: &Bruto, palavras: &[Palavra], lufs: f64) -> f64 {
    if trata(s) && so_a_voz(b, palavras).is_some() && musica::e_voz(Some(lufs)).is_some() { volume_certo(lufs) } else { lufs }
}

/// O que se disse neste bruto.
pub fn palavras_de<'a>(p: &'a Projecto, id: &str) -> &'a [Palavra] {
    p.corte.transcricoes.iter().find(|t| t.bruto_id == id).map_or(&[], |t| &t.palavras)
}

/// O mesmo, se for a voz do vídeo. A conversa de quem filma não se leva à altura das outras: subia ela, e a sala atrás. Decide-se pelo ficheiro
/// inteiro, para o som não mudar a cada corte. O mesmo em `soConversa` (`src/ecras/ia/voz.ts`).
pub fn voz_de<'a>(p: &'a Projecto, b: &Bruto) -> &'a [Palavra] {
    if super::legendas::conversa_de_fundo(p, &b.id, 0, b.media.duracao_ms) { &[] } else { palavras_de(p, &b.id) }
}

/// O ficheiro do som tratado deste bruto na cache (só depende do original e do tratamento).
fn destino(pasta: &Path, b: &Bruto, s: &Som, voz: Option<&str>) -> PathBuf {
    let mut trat = format!("{RECEITA}|{:?}|{}", s.limpar, s.realcar);
    if !s.voz.neutra() {
        trat.push_str(&format!("|{:?}", s.voz.limitada()));
    }
    if let Some(voz) = voz {
        trat.push_str(&format!("|{VOZ_LUFS}|{ACERTO_DB:?}|{voz}"));
    }
    pasta.join(format!("som-{}-{:08x}.mp4", copias::chave_do_bruto(b).0, copias::fnv1a(&trat) as u32))
}

/// Uma de cada vez: o visor e a exportação podem pedir o mesmo som ao mesmo tempo.
static TRANCA: Mutex<()> = Mutex::new(());

/// Devolve o que o ffmpeg disse: um disco que falha a meio dá um som cortado, com ele a acabar como se corresse bem.
fn passo(mut args: Vec<std::ffi::OsString>, saida: &Path, cancelar: &AtomicBool) -> Result<String, String> {
    let mut c = ferramentas::comando("ffmpeg");
    c.args(["-v", "error", "-y"]).args(args.drain(..)).args(["-map_metadata", "-1"]).arg(saida);
    let (bem, erros) = correr(c, cancelar, &|_| {})?;
    if bem { Ok(erros) } else { Err(format!("não consegui tratar o som: {}", erros.lines().last().unwrap_or("?"))) }
}

/// Um MP3 traz às vezes restos (uma etiqueta, zeros) depois do último som, e o ffmpeg queixa-se deles sempre que lá chega: são do ficheiro, e lê-lo
/// outra vez não muda nada. De um buraco no meio queixa-se com as mesmas palavras, mas aí falta som: só não contam se veio todo (`inteiro`). Quando é
/// o disco que falha, quem se queixa é o demuxer, e isso conta sempre.
pub(super) fn sem_restos(erros: &str, inteiro: impl FnOnce() -> bool) -> String {
    let resto = |l: &str| (l.contains("/mp3 @") || l.contains("mp3float @")) && !l.contains("demux");
    if !erros.lines().any(resto) || !inteiro() {
        return erros.into();
    }
    erros.lines().filter(|l| !resto(l)).collect::<Vec<_>>().join("\n")
}
/// Este ficheiro dá `dura_ms` de som?
pub(super) fn da_o_som_todo(f: &Path, dura_ms: i64) -> bool {
    momentos(f).is_ok_and(|v| chegam(&v, dura_ms))
}
fn chegam(v: &[f64], dura_ms: i64) -> bool {
    v.len() as i64 * 100 + 300 >= dura_ms
}

/// Do som deste bruto falta só o fim, e depois de `ate_ms`? Quando a leitura falha, o demuxer é o primeiro a queixar-se e o som acaba ali. Se a
/// primeira queixa é de quem descodifica, ou se dura o mesmo que o bruto, falta um bocado no meio, e não se sabe onde.
fn so_falta_o_fim(f: &Path, b: &Bruto, ate_ms: i64) -> bool {
    receita::mal_lido(f).is_some_and(|q| q.contains("partial file") || q.contains("demux")) && musica::duracao(f).is_ok_and(|d| d >= ate_ms && d + 300 < b.media.duracao_ms)
}
/// O que o ffmpeg disse deste som tratado, se se leu mal e pode faltar som antes de `ate_ms`.
pub fn falta_som(f: &Path, b: &Bruto, ate_ms: i64) -> Option<String> {
    receita::mal_lido(f).filter(|_| !so_falta_o_fim(f, b, ate_ms))
}

/// O som tratado de um bruto (48 kHz, estéreo, sem perdas, com os tempos do original). `None` = nada a tratar.
pub fn tratado(pasta: &Path, b: &Bruto, s: &Som, palavras: &[Palavra], cancelar: &AtomicBool) -> Result<Option<PathBuf>, String> {
    tratado_ate(pasta, b, s, palavras, i64::MAX, cancelar)
}

/// O mesmo, quando só se vai usar até `ate_ms`: um estrago mais à frente no ficheiro não obriga a tratá-lo todo outra vez.
pub fn tratado_ate(pasta: &Path, b: &Bruto, s: &Som, palavras: &[Palavra], ate_ms: i64, cancelar: &AtomicBool) -> Result<Option<PathBuf>, String> {
    if !trata(s) || b.media.audio.is_none() {
        return Ok(None);
    }
    let so_a_voz = so_a_voz(b, palavras);
    let final_ = destino(pasta, b, s, so_a_voz.as_deref());
    let _guarda = TRANCA.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(f) = receita::ja_feito(&final_, |f| so_falta_o_fim(f, b, ate_ms)) {
        // A data de um mal lido diz quando se leu, e é por ela que se volta a tentar.
        if receita::mal_lido(&f).is_none() {
            copias::marcar_uso(&f);
        }
        return Ok(Some(f));
    }
    std::fs::create_dir_all(pasta).map_err(|e| format!("não consegui criar a cache: {e}"))?;
    let os = |v: &[&str]| v.iter().map(std::ffi::OsString::from).collect::<Vec<_>>();
    // 1. Tira-se o som uma só vez (o bruto pode ter gigabytes e estar num disco lento), já no tempo do ficheiro.
    let cru = Parcial(final_.with_extension("cru.parcial.mp4"));
    let fonte = match arquivo::fonte(b) {
        Ok(f) => f.caminho(),
        // Com o disco desligado, vale o que se tratou antes de a voz se acertar pelas palavras.
        Err(e) => {
            let de_antes = destino(pasta, b, s, None);
            return if de_antes.is_file() { copias::marcar_uso(&de_antes); Ok(Some(de_antes)) } else { Err(e) };
        }
    };
    let mut a = os(&["-i"]);
    a.push(fonte.into());
    a.extend(os(&["-map", "0:a:0", "-af", "aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo", "-c:a", "alac"]));
    let erros = passo(a, &cru.0, cancelar)?;
    // 2. Mede-se a sala e a voz.
    let antes = momentos(&cru.0)?;
    let queixa = receita::queixa(&sem_restos(&erros, || chegam(&antes, b.media.duracao_ms)));
    let erro = |e: std::io::Error| format!("não consegui guardar o som tratado: {e}");
    // Do que se leu mal não se sabe se não havia o que tratar: fica como está, para se voltar a tentar.
    let nada_a_tratar = |queixa: Option<String>| if queixa.is_none() { Ok(None) } else { receita::acabar(&cru.0, &final_, queixa).map(Some).map_err(erro) };
    let Some(sala) = ruido(&antes) else { return nada_a_tratar(queixa) }; // silêncio digital
    let fala: Vec<usize> = (0..antes.len()).filter(|i| db(antes[*i]) > sala + 10.0).collect();
    // Sem fala não há voz a realçar: o ganho do realce só levantava a sala (de −57 para −23 dB, 22/12/2026).
    let sem_fala = fala.is_empty();
    let pista = if sem_fala { Pista { comp: 0.0, ess: 0.0, ..s.voz } } else { s.voz };
    let s = &Som { realcar: s.realcar && !sem_fala, voz: pista, ..s.clone() };
    // Com palavras ouvidas acerta-se na mesma o volume: é com ele que a música conta (`volume_da_voz`).
    if !trata(s) && so_a_voz.is_none() {
        return nada_a_tratar(queixa);
    }
    let voz = nivel(&antes, &fala).unwrap_or(sala);
    // 3. Trata-se, e acerta-se o volume da voz (`volume_certo`).
    let meio = Parcial(final_.with_extension("meio.parcial.mp4"));
    let mut a = os(&["-i"]);
    a.push(cru.0.clone().into());
    // Em vírgula flutuante até ao fim, para nada cortar nos picos pelo caminho.
    let f = ["aformat=sample_fmts=fltp".to_string(), filtros(s, sala, voz, if s.limpar == Limpeza::Nao { 0 } else { atraso() })];
    let f = f.iter().filter(|x| !x.is_empty()).map(String::as_str).collect::<Vec<_>>().join(",");
    a.extend(os(&["-af", &f, "-c:a", "alac", "-sample_fmt", "s32p"]));
    passo(a, &meio.0, cancelar)?;
    // A voz fica ao volume da dos outros brutos; sem palavras, ao que tinha.
    let lufs = |f: &Path| so_a_voz.as_ref().and_then(|v| musica::e_voz(musica::medir(f, &format!("[0:a]{v}loudnorm=print_format=json[aout]"))));
    let acerto = match lufs(&cru.0).zip(lufs(&meio.0)) {
        Some((era, ficou)) => volume_certo(era) - ficou,
        None => nivel(&momentos(&meio.0)?, &fala).map_or(0.0, |d| voz - d),
    }
    .clamp(-40.0, 40.0);
    // A subir, uma porta a bater não pode rebentar.
    let tecto = if acerto > 0.0 { ",alimiter=limit=0.95:level=false:latency=true" } else { "" };
    let parcial = Parcial(final_.with_extension("parcial.mp4"));
    let mut a = os(&["-i"]);
    a.push(meio.0.clone().into());
    a.extend(os(&["-af", &format!("aformat=sample_fmts=fltp,volume={acerto:.2}dB{tecto}"), "-c:a", "alac", "-sample_fmt", "s32p", "-movflags", "+faststart"]));
    passo(a, &parcial.0, cancelar)?;
    receita::acabar(&parcial.0, &final_, queixa).map(Some).map_err(erro)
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
    if let Some(f) = receita::ja_feito(&final_, |_| false) {
        copias::marcar_uso(&f);
        return Ok(Some(f));
    }
    std::fs::create_dir_all(pasta).map_err(|e| format!("não consegui criar a cache: {e}"))?;
    let original = &super::sitios::deste_som(&m.caminho, m.duracao_ms);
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
    let queixa = receita::queixa(&sem_restos(&passo(a, &parcial.0, cancelar)?, || da_o_som_todo(&parcial.0, m.duracao_ms)));
    receita::acabar(&parcial.0, &final_, queixa).map(Some).map_err(|e| format!("não consegui guardar a música tratada: {e}"))
}

/// A cópia leve do visor com o som tratado no lugar do original. A imagem não se volta a codificar.
pub fn copia_do_visor(pasta: &Path, b: &Bruto, s: &Som, palavras: &[Palavra], cancelar: &AtomicBool) -> Result<Option<PathBuf>, String> {
    let Some(som) = tratado(pasta, b, s, palavras, cancelar)? else { return Ok(None) };
    let copia = copias::fazer(pasta, b, &|_| {})?;
    let nome = |f: &Path| f.file_stem().unwrap_or_default().to_string_lossy().into_owned();
    // A imagem é a da cópia: se ela mudou de conversão de cor, este também se refaz.
    let cor = nome(Path::new(&copia.caminho)).replacen(&copias::chave_do_bruto(b).0, "", 1);
    let final_ = pasta.join(format!("visor-{}{cor}.mp4", receita::assinatura(&som)));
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
pub async fn som_no_visor(app: tauri::AppHandle, bruto: Bruto, som: Som, palavras: Vec<Palavra>) -> Result<Option<String>, String> {
    let pasta = copias::pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        copia_do_visor(&pasta, &bruto, &som, &palavras, &AtomicBool::new(false)).map(|c| c.map(|c| c.to_string_lossy().into_owned()))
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
            original: Original { caminho: f.to_string_lossy().into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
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
        assert_eq!(tratado(&cache, &b, &Som::default(), &[], &nao).unwrap(), None, "desligado por omissão");
        for (limpar, realcar, minimo, maximo) in
            [(Limpeza::Pouco, false, 7.0, 15.0), (Limpeza::Muito, false, 12.0, 26.0), (Limpeza::Nao, true, -8.0, 4.0), (Limpeza::Muito, true, 6.0, 26.0)]
        {
            let s = Som { limpar, realcar, ..Default::default() };
            let f = tratado(&cache, &b, &s, &[], &nao).unwrap().unwrap();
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
            assert_eq!(tratado(&cache, &b, &s, &[], &nao).unwrap().unwrap(), f, "reaproveita");
        }
        // O visor toca a mesma imagem com este som.
        let s = Som { limpar: Limpeza::Muito, ..Default::default() };
        let v = copia_do_visor(&cache, &b, &s, &[], &nao).unwrap().unwrap();
        assert!(v.starts_with(&cache));
        assert!(desvio(&pcm(&v), &antes).abs() <= 96);
        assert!(std::fs::read_dir(&cache).unwrap().flatten().all(|e| !e.file_name().to_string_lossy().contains("parcial")));
        std::fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn a_voz_fica_a_mesma_altura_em_todos_os_brutos() {
        let pasta = std::env::temp_dir().join(format!("hn-som-{}", crate::projecto::novo_id()));
        let b = bruto_com_ruido(&pasta);
        let (nao, cache) = (AtomicBool::new(false), pasta.join("copias"));
        let s = Som { limpar: Limpeza::Pouco, realcar: true, ..Default::default() };
        let w = |i, f| Palavra { texto: "olá".into(), inicio_ms: i, fim_ms: f, confianca: None };
        let palavras = [w(2000, 4000), w(5000, 7000)];
        let filtro = format!("[0:a]{}loudnorm=print_format=json[aout]", so_a_voz(&b, &palavras).unwrap());
        // O mesmo som gravado perto, longe, e tão longe que não chega lá sem levantar a sala.
        let mut lidos = vec![];
        for (k, db) in [("perto", 0.0), ("longe", -9.0), ("muito-longe", -20.0)] {
            let f = pasta.join(format!("{k}.mov"));
            ffmpeg(&["-i", &b.original.caminho, "-c:v", "copy", "-af", &format!("volume={db}dB"), "-c:a", "pcm_s16le", f.to_str().unwrap()]);
            let mut b = b.clone();
            b.original.caminho = f.to_string_lossy().into();
            let era = musica::medir(&f, &filtro).unwrap();
            let t = tratado(&cache, &b, &s, &palavras, &nao).unwrap().unwrap();
            let ficou = musica::medir(&t, &filtro).unwrap();
            assert!((ficou - volume_da_voz(&s, &b, &palavras, era)).abs() < 0.6, "{k}: o visor conta com {:.1} e ficou {ficou:.1}", volume_da_voz(&s, &b, &palavras, era));
            assert!(desvio(&pcm(&t), &pcm(&f)).abs() <= 96, "{k}: não se descola dos lábios");
            assert!(pcm(&t).iter().all(|x| x.abs() < 0.99), "{k}: não rebenta");
            lidos.push((era, ficou, t));
        }
        assert!((lidos[0].1 - lidos[1].1).abs() < 0.6, "9 dB de diferença ficam em nada: {lidos:?}");
        assert!((lidos[2].1 - lidos[2].0 - ACERTO_DB.1).abs() < 0.6, "não sobe mais do que o tecto: {lidos:?}");
        // Sem palavras que cheguem, ou sem tratamento, fica ao volume que tinha.
        for pouco in [&[][..], &[w(2000, 2500)][..]] {
            assert_eq!(volume_da_voz(&s, &b, pouco, -30.0), -30.0);
            assert_ne!(tratado(&cache, &b, &s, pouco, &nao).unwrap().unwrap(), lidos[0].2);
        }
        assert_eq!(volume_da_voz(&Som::default(), &b, &palavras, -30.0), -30.0);
        // Só se ouve a sala por cima de quem fala: não se realça, mas o volume acerta-se na mesma, porque é com ele que a música conta.
        let sala = pasta.join("sala.mov");
        ffmpeg(&["-f", "lavfi", "-i", "anoisesrc=color=pink:amplitude=0.05:seed=3:duration=8:sample_rate=48000", "-i", &b.original.caminho, "-map", "1:v", "-map", "0:a", "-c:v", "copy", "-c:a", "pcm_s16le", sala.to_str().unwrap()]);
        let mut so_sala = b.clone();
        so_sala.original.caminho = sala.to_string_lossy().into();
        let realcar = Som { realcar: true, ..Default::default() };
        let era = musica::medir(&sala, &filtro).unwrap();
        let ficou = musica::medir(&tratado(&cache, &so_sala, &realcar, &palavras, &nao).unwrap().unwrap(), &filtro).unwrap();
        assert!((ficou - volume_da_voz(&realcar, &so_sala, &palavras, era)).abs() < 0.6 && (ficou - era).abs() > 1.0, "{era:.1} → {ficou:.1}");
        // Com o disco desligado, vale o que se tratou antes de haver palavras.
        let fora = Bruto { original: crate::projecto::Original { caminho: pasta.join("nao-ha.mov").to_string_lossy().into(), ..b.original.clone() }, ..b.clone() };
        assert!(tratado(&cache, &fora, &s, &palavras, &nao).is_err());
        let de_antes = destino(&cache, &fora, &s, None);
        std::fs::copy(&lidos[0].2, &de_antes).unwrap();
        assert_eq!(tratado(&cache, &fora, &s, &palavras, &nao).unwrap(), Some(de_antes));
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
        assert_eq!(tratado(&pasta.join("c"), &b, &s, &[], &nao).unwrap(), None);
        b.media.audio = None;
        assert_eq!(tratado(&pasta.join("c"), &b, &s, &[], &nao).unwrap(), None);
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
            let f = tratado(&pasta.join("c"), &b, &s, &[], &nao).unwrap().unwrap_or(sala.clone());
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

    /// O ffmpeg queixa-se dos restos no fim de um MP3 com as palavras com que se queixa de som que falta: só se avisa quando falta.
    #[test]
    fn restos_no_fim_de_um_mp3_nao_sao_som_que_falta() {
        let pasta = std::env::temp_dir().join(format!("hn-som-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let f = pasta.join("m.mp3");
        ffmpeg(&["-f", "lavfi", "-i", "sine=f=300:d=6", "-b:a", "128k", f.to_str().unwrap()]);
        std::fs::write(&f, [std::fs::read(&f).unwrap(), vec![0; 2048]].concat()).unwrap();
        let p = Pista { eq: [3.0, 0.0, 0.0, 0.0], ..Default::default() };
        let mal = |m: &Musica, chave: &str| receita::mal_lido(&musica_tratada(&pasta, m, chave, &p, &AtomicBool::new(false)).unwrap().unwrap());
        assert_eq!(mal(&musica(&f), "x"), None);
        // O gravador da sala também pode gravar em MP3.
        let mut b = bruto_com_ruido(&pasta);
        (b.original.caminho, b.media.duracao_ms) = (f.to_string_lossy().into(), 6000);
        let so_eq = Som { voz: Pista { eq: [3.0, 0.0, 0.0, 0.0], ..Default::default() }, ..Default::default() };
        assert_eq!(receita::mal_lido(&tratado(&pasta, &b, &so_eq, &[], &AtomicBool::new(false)).unwrap().unwrap()), None);
        let visor = |m: &Musica| receita::mal_lido(&musica::copia(&pasta, m, &Pista::default()).unwrap());
        assert_eq!(visor(&musica(&f)), None);
        // Um bocado estragado no meio dá as mesmas queixas, e o som sai mais curto: tudo o que vem a seguir ficava adiantado.
        let furado = pasta.join("furado.mp3");
        let mut bytes = std::fs::read(&f).unwrap();
        bytes[40_000..64_000].fill(0);
        std::fs::write(&furado, bytes).unwrap();
        let m = Musica { duracao_ms: 6000, ..musica(&furado) };
        assert!(mal(&m, "y").is_some());
        assert!(visor(&m).is_some());
        b.original.caminho = furado.to_string_lossy().into();
        let t = tratado(&pasta, &b, &so_eq, &[], &AtomicBool::new(false)).unwrap().unwrap();
        assert!(falta_som(&t, &b, 1000).is_some(), "não é só o fim que falta");
        // O disco que falha a meio diz-se, também num MP3.
        for de_disco in ["[in#0/mp3 @ 0x1] Error during demuxing: Input/output error", "[in#0/mp4 @ 0x1] Error retrieving a packet from demuxer: Input/output error"] {
            assert_eq!(sem_restos(&format!("[aist#0:0/mp3 @ 0x2] Error submitting packet to decoder: Invalid data\n{de_disco}"), || true), de_disco);
        }
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Lido só até ao meio, e com esse meio em silêncio, não se sabe se não há o que tratar.
    #[test]
    fn um_som_mal_lido_e_calado_nao_fica_por_nao_ter_o_que_tratar() {
        let pasta = std::env::temp_dir().join(format!("hn-som-{}", crate::projecto::novo_id()));
        let mut b = bruto_com_ruido(&pasta);
        let f = pasta.join("calado.mp4");
        ffmpeg(&["-f", "lavfi", "-i", "sine=f=300:d=12,volume='gt(t,8)':eval=frame", "-c:a", "pcm_s16le", "-f", "mov", "-movflags", "+faststart", f.to_str().unwrap()]);
        (b.original.caminho, b.media.duracao_ms) = (f.to_string_lossy().into(), 12_000);
        let bytes = std::fs::read(&f).unwrap();
        std::fs::write(&f, &bytes[..bytes.len() / 2]).unwrap();
        let tratar = |ate_ms: i64| tratado_ate(&pasta, &b, &Som { limpar: Limpeza::Pouco, ..Default::default() }, &[], ate_ms, &AtomicBool::new(false)).unwrap();
        let mal = tratar(i64::MAX).expect("o que se leu guarda-se como mal lido");
        assert!(receita::mal_lido(&mal).is_some());
        // Quem só precisa do princípio usa-o assim, e a data dele não muda: é por ela que se sabe que ainda não se voltou a tentar.
        let quando = || std::fs::metadata(&mal).unwrap().modified().unwrap();
        let antes = quando();
        assert_eq!((tratar(3000).as_ref(), quando()), (Some(&mal), antes));
        // O disco voltou.
        std::fs::write(&f, &bytes).unwrap();
        receita::tentar_os_maus();
        let bom = tratar(i64::MAX).unwrap();
        assert_eq!(receita::mal_lido(&bom), None);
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
            let g = tratado(&cache, &b, &com(p), &[], &nao).unwrap().expect("há o que tratar");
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
        assert_eq!(tratado(&pasta.join("c"), &b, &so_comp, &[], &nao).unwrap(), None);
        let com_eq = Som { voz: Pista { eq: [0.0, 0.0, 0.0, -6.0], comp: 100.0, ..Default::default() }, ..Default::default() };
        let g = tratado(&pasta.join("c"), &b, &com_eq, &[], &nao).unwrap().unwrap();
        assert!(rms(&pcm(&g), 1.0, 5.0) < rms(&pcm(&sala), 1.0, 5.0) + 1.0);
        std::fs::remove_dir_all(pasta).unwrap();
    }
}
