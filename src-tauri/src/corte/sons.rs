//! Efeitos sonoros e vozes por cima do vídeo (`Projecto::sons`), presos a um instante de um plano.
//!
//! Juntam-se todos numa pista só, na cache das cópias: o visor toca-a e a exportação mistura-a, por isso ouve-se o mesmo.
//! Na pista, tudo está acertado para um fundo a `REFERENCIA_LUFS`; quem a usa soma a diferença para o fundo verdadeiro.
//! Debaixo de uma voz, o resto do som baixa `BAIXAR_DB`.

use std::path::{Path, PathBuf};

use serde::Serialize;

use super::musica::{self, REFERENCIA_LUFS};
use super::{copias, exportar, ferramentas, receita};
use crate::projecto::{Projecto, SomSolto};

/// Pico de um efeito na pista: ouve-se por cima do fundo sem o tapar.
const PICO_DO_EFEITO_DB: f64 = -6.0;
const BAIXAR_DB: f64 = 12.0;
const DESCER_S: f64 = 0.08;
const SUBIR_S: f64 = 0.4;
const VOLUME: (f64, f64) = (-30.0, 12.0);

/// Os sons que se ouvem e onde começam na linha do tempo. Um som cujo plano saiu do vídeo não toca.
pub fn a_tocar(p: &Projecto) -> Vec<(&SomSolto, i64)> {
    let mut inicio = 0;
    let planos: Vec<_> = exportar::clips_de_video(p)
        .into_iter()
        .map(|c| {
            let i = inicio;
            inicio += c.duracao_ms();
            (c, i)
        })
        .collect();
    p.sons
        .iter()
        .filter_map(|s| {
            // Com um plano por cima, o de quem fala fica partido, ou todo tapado: conta-se do primeiro pedaço.
            let (c, i) = planos.iter().find(|(c, _)| c.id == s.clip_id || c.por_cima.as_ref().is_some_and(|x| x.plano == s.clip_id))?;
            let vel = if c.velocidade > 0.0 { c.velocidade } else { 1.0 };
            let onde = i + ((s.no_bruto_ms - c.entrada_ms).max(0) as f64 / vel).round() as i64;
            (onde < inicio).then_some((s, onde))
        })
        .collect()
}

pub fn problemas(p: &Projecto) -> Vec<String> {
    a_tocar(p)
        .iter()
        .filter(|(s, _)| !super::sitios::deste_som(&s.caminho, s.duracao_ms).is_file())
        .map(|(s, _)| format!("Não encontro o som «{}» ({}): liga o disco ou tira-o, em Som.", s.nome, s.caminho))
        .collect()
}

/// De quando a quando se ouvem as vozes (ms).
pub fn vozes(p: &Projecto) -> Vec<(i64, i64)> {
    let mut v: Vec<_> = a_tocar(p).into_iter().filter(|(s, _)| s.tipo == "voz").map(|(s, i)| (i, i + s.duracao_ms)).collect();
    v.sort_unstable();
    v
}

/// O nome da pista na cache: muda com os ficheiros, os sítios e os volumes.
pub fn nome_da_pista(p: &Projecto) -> Option<String> {
    let v = a_tocar(p);
    if v.is_empty() {
        return None;
    }
    let que: Vec<String> = v
        .iter()
        .map(|(s, i)| {
            let m = std::fs::metadata(super::sitios::deste_som(&s.caminho, s.duracao_ms)).ok();
            let quando = m.as_ref().and_then(|m| m.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs());
            format!("{}|{:?}|{quando:?}|{i}|{}|{}", s.caminho, m.map(|m| m.len()), s.tipo, s.volume_db)
        })
        .collect();
    Some(format!("sons-{:016x}.mp4", copias::fnv1a(&que.join("\n"))))
}

/// Volume e pico do ficheiro (dB); `None` se for silêncio.
fn medidas(f: &Path) -> Result<(Option<f64>, Option<f64>), String> {
    let r = ferramentas::comando("ffmpeg")
        .args(["-hide_banner", "-nostats", "-nostdin", "-i"])
        .arg(f)
        .args(["-map", "0:a:0", "-af", "loudnorm=print_format=json", "-f", "null", "-"])
        .output()
        .map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    let t = String::from_utf8_lossy(&r.stderr);
    let j: serde_json::Value = t.rfind('{').zip(t.rfind('}')).and_then(|(i, f)| serde_json::from_str(t.get(i..=f)?).ok()).ok_or("este ficheiro não tem som que se leia")?;
    let v = |c: &str| j[c].as_str().and_then(|x| x.parse::<f64>().ok()).filter(|x| x.is_finite());
    Ok((v("input_i"), v("input_tp")))
}

/// Faz (ou reaproveita) a pista com todos os sons no sítio. `None` = não há sons.
pub fn pista(pasta: &Path, p: &Projecto) -> Result<Option<PathBuf>, String> {
    let Some(nome) = nome_da_pista(p) else { return Ok(None) };
    let final_ = pasta.join(&nome);
    static TRANCA: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guarda = TRANCA.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(f) = receita::ja_feito(&final_, |_| false) {
        return Ok(Some(f));
    }
    std::fs::create_dir_all(pasta).map_err(|e| format!("não consegui criar a cache: {e}"))?;
    let sons = a_tocar(p);
    let mut c = ferramentas::comando("ffmpeg");
    c.args(["-v", "error", "-nostdin", "-y"]);
    let (mut g, mut juntos) = (String::new(), String::new());
    for (k, (s, inicio)) in sons.iter().enumerate() {
        let ficheiro = super::sitios::deste_som(&s.caminho, s.duracao_ms);
        let (volume, pico) = medidas(&ficheiro).map_err(|e| format!("som «{}»: {e}", s.nome))?;
        let certo = match (s.tipo.as_str(), volume, pico) {
            ("voz", Some(v), _) => REFERENCIA_LUFS - v,
            (_, _, Some(t)) => PICO_DO_EFEITO_DB - t,
            _ => 0.0,
        };
        let ganho = certo.clamp(-40.0, 40.0) + if s.volume_db.is_finite() { s.volume_db.clamp(VOLUME.0, VOLUME.1) } else { 0.0 };
        c.arg("-i").arg(&ficheiro);
        g.push_str(&format!("[{k}:a:0]aformat=sample_rates=48000:channel_layouts=stereo,asetpts=PTS-STARTPTS,volume={ganho:.2}dB,adelay={inicio}:all=1[s{k}];"));
        juntos.push_str(&format!("[s{k}]"));
    }
    g.push_str(&format!("{juntos}amix=inputs={}:duration=longest:normalize=0[o]", sons.len()));
    let parcial = pasta.join(nome.replace(".mp4", ".parcial.mp4"));
    let r = c
        .args(["-filter_complex", &g, "-map", "[o]", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"])
        .arg(&parcial)
        .output()
        .map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    if !r.status.success() {
        let _ = std::fs::remove_file(&parcial);
        return Err("não consegui juntar os efeitos sonoros".into());
    }
    let queixa = receita::queixa(&super::som::sem_restos(&String::from_utf8_lossy(&r.stderr), || {
        sons.iter().all(|(s, _)| super::som::da_o_som_todo(&super::sitios::deste_som(&s.caminho, s.duracao_ms), s.duracao_ms))
    }));
    receita::acabar(&parcial, &final_, queixa).map(Some).map_err(|e| format!("não consegui guardar os efeitos sonoros: {e}"))
}

/// O que vai entre a voz com a música e o volume final. `fundo` = o volume medido disso; `k` = a entrada da pista no ffmpeg.
pub fn antes_do_volume(p: &Projecto, fundo: Option<f64>, k: usize, duracao_ms: i64) -> String {
    let ganho = fundo.filter(|f| f.is_finite()).map_or(0.0, |f| f - REFERENCIA_LUFS);
    let baixar = vozes(p).iter().fold("0".to_string(), |x, (i, f)| {
        let (i, f) = (*i as f64 / 1000.0, *f as f64 / 1000.0);
        format!("max({x},clip(min((t-{i:.3}+{DESCER_S})/{DESCER_S},({f:.3}+{SUBIR_S}-t)/{SUBIR_S}),0,1))")
    });
    let cama = if baixar == "0" { "anull".to_string() } else { format!("volume='pow(10,-{BAIXAR_DB}/20*{baixar})':eval=frame") };
    format!("{cama}[cama];[{k}:a]volume={ganho:.2}dB,apad=whole_dur={:.3}[efs];[cama][efs]amix=inputs=2:duration=longest:normalize=0,", duracao_ms as f64 / 1000.0)
}

/// O que o visor precisa para tocar os sons soltos com a linha do tempo.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct SonsNoVisor {
    pub caminho: String,
    /// Ganho a dar à pista para ficar certa ao lado do som da câmara, tratado ou não, que o visor toca sem lhe mexer no volume.
    pub ganho_db: f64,
    /// O que se junta a esse ganho enquanto o visor toca o som de origem (`musica::MusicaNoVisor::antes_db`).
    pub antes_db: f64,
    /// Trechos com voz por cima (ms), onde o resto baixa `baixar_db`.
    pub vozes: Vec<(i64, i64)>,
    pub baixar_db: f64,
}

pub fn para_o_visor(pasta: &Path, p: &Projecto) -> Result<Option<SonsNoVisor>, String> {
    let Some(f) = pista(pasta, p)? else { return Ok(None) };
    // Com fala, o fundo é a voz como se ouve no visor; sem fala, a música (que o visor põe à referência) ou o som da câmara.
    let fundo = match musica::e_voz(musica::voz_nas_copias(pasta, p)?) {
        Some(v) => v,
        None if musica::musica_do_projecto(p).is_some() => REFERENCIA_LUFS,
        None => camara(pasta, p)?.unwrap_or(REFERENCIA_LUFS),
    };
    Ok(Some(SonsNoVisor { caminho: f.display().to_string(), ganho_db: fundo - REFERENCIA_LUFS, antes_db: musica::antes_do_tratamento(pasta, p)?, vozes: vozes(p), baixar_db: BAIXAR_DB }))
}

/// Volume do som da câmara nas cópias dos brutos usados: o do mais alto.
fn camara(pasta: &Path, p: &Projecto) -> Result<Option<f64>, String> {
    let usados: std::collections::BTreeSet<String> = exportar::clips_de_video(p).into_iter().map(|c| c.bruto_id).collect();
    let mut maior: Option<f64> = None;
    for b in p.brutos.iter().filter(|b| usados.contains(&b.id) && b.media.audio.is_some()) {
        let c = copias::fazer(pasta, b, &|_| {})?;
        let v = musica::medir(Path::new(&c.caminho), "[0:a]loudnorm=print_format=json[aout]");
        maior = v.filter(|v| *v > -70.0).into_iter().chain(maior).reduce(f64::max);
    }
    Ok(maior)
}

#[tauri::command]
pub async fn sons_no_visor(app: tauri::AppHandle, projecto: Projecto) -> Result<Option<SonsNoVisor>, String> {
    let pasta = copias::pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || para_o_visor(&pasta, &projecto)).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod testes {
    use super::super::som::testes::{pcm, rms};
    use super::*;
    use crate::projecto::{novo, Clip};
    use std::process::Command;
    use std::sync::atomic::AtomicBool;

    fn ffmpeg(args: &[&str], f: &Path) {
        let r = Command::new("ffmpeg").args(["-v", "error", "-y"]).args(args).arg(f).output().unwrap();
        assert!(r.status.success(), "{}", String::from_utf8_lossy(&r.stderr));
    }
    fn som(tipo: &str, f: &Path, clip: &str, no_bruto_ms: i64, duracao_ms: i64) -> SomSolto {
        SomSolto { id: format!("{tipo}-{no_bruto_ms}"), tipo: tipo.into(), caminho: f.to_string_lossy().into(), nome: tipo.into(), duracao_ms, clip_id: clip.into(), no_bruto_ms, ..Default::default() }
    }
    /// Dois planos de 3 s do mesmo bruto de 6 s: o segundo é o princípio do bruto.
    fn projecto(pasta: &Path) -> Projecto {
        let f = pasta.join("bruto.mp4");
        ffmpeg(&["-f", "lavfi", "-i", "testsrc2=size=320x180:rate=30:d=6", "-f", "lavfi", "-i", "sine=f=300:r=48000:d=6,volume=-20dB", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-shortest"], &f);
        let mut p = novo("sons", None);
        (p.destino.largura, p.destino.altura) = (320, 180);
        let mut b = crate::corte::importar::importar_um(&f).unwrap();
        b.id = "b".into();
        b.media.cor.curva = Some("rec709".into());
        p.brutos.push(b);
        let c = |id: &str, e: i64, pos: i64| Clip { id: id.into(), bruto_id: "b".into(), entrada_ms: e, saida_ms: e + 3000, posicao_ms: pos, velocidade: 1.0, cor: None, camara: None, por_cima: None };
        p.linha_do_tempo.faixas[0].clips = vec![c("c1", 3000, 0), c("c2", 0, 3000)];
        p
    }
    fn pasta(nome: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("hn-sons-{nome}-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn o_som_anda_com_o_plano_e_cala_se_quando_ele_sai() {
        let d = pasta("sitio");
        let mut p = projecto(&d);
        p.sons = vec![som("efeito", &d.join("x.wav"), "c2", 1000, 500)];
        assert_eq!(a_tocar(&p)[0].1, 4000);
        p.linha_do_tempo.faixas[0].clips[0].saida_ms = 5000; // o plano antes dele encurtou 1 s
        assert_eq!(a_tocar(&p)[0].1, 3000);
        p.linha_do_tempo.faixas[0].clips[1].entrada_ms = 2000; // aparou-se o princípio, passado o instante do som
        assert_eq!(a_tocar(&p)[0].1, 2000);
        assert!(problemas(&p)[0].contains("Não encontro o som «efeito»"));
        p.linha_do_tempo.faixas[0].clips.pop();
        assert!(a_tocar(&p).is_empty() && problemas(&p).is_empty() && nome_da_pista(&p).is_none());
        std::fs::remove_dir_all(d).unwrap();
    }

    /// Exporta a sério: o efeito ouve-se no instante certo, debaixo da voz o resto baixa, e o visor usa a mesma pista.
    #[test]
    fn exporta_com_efeito_e_voz_no_sitio() {
        let d = pasta("exportar");
        let mut p = projecto(&d);
        let (agudo, voz) = (d.join("agudo.wav"), d.join("voz.wav"));
        ffmpeg(&["-f", "lavfi", "-i", "sine=f=6000:r=48000:d=0.4,volume=-30dB"], &agudo);
        ffmpeg(&["-f", "lavfi", "-i", "sine=f=2000:r=48000:d=1.5"], &voz);
        p.sons = vec![som("efeito", &agudo, "c1", 4000, 400), som("voz", &voz, "c2", 500, 1500)];
        let saida = d.join("final.mp4");
        exportar::exportar(&p, &saida, &d.join("tmp"), None, &AtomicBool::new(false), &|_| {}).unwrap();
        let so = |filtro: &str, nome: &str| {
            let f = d.join(nome);
            ffmpeg(&["-i", saida.to_str().unwrap(), "-af", filtro, "-ac", "1", "-ar", "48000"], &f);
            pcm(&f)
        };
        let agudos = so("highpass=f=5000:p=2,highpass=f=5000:p=2", "a.wav");
        assert!(rms(&agudos, 1.05, 1.35) > 25.0 + rms(&agudos, 0.2, 0.9), "o efeito toca ao 1.º segundo");
        assert!(rms(&agudos, 1.05, 1.35) > 25.0 + rms(&agudos, 1.6, 2.9), "e só aí");
        let graves = so("lowpass=f=500:p=2,lowpass=f=500:p=2,lowpass=f=500:p=2", "g.wav");
        let desceu = rms(&graves, 2.0, 2.9) - rms(&graves, 3.8, 4.8);
        assert!((9.0..=14.0).contains(&desceu), "debaixo da voz desceu {desceu:.1} dB");
        assert!((rms(&graves, 2.0, 2.9) - rms(&graves, 5.5, 5.9)).abs() < 1.5, "e volta");
        let v = para_o_visor(&d.join("tmp").join("som"), &p).unwrap().unwrap();
        assert!(v.caminho.ends_with(&nome_da_pista(&p).unwrap()));
        assert_eq!(v.vozes, [(3500, 5000)]);
        assert!((-32.0..=-24.0).contains(&v.ganho_db), "o fundo é o da câmara, baixo: {}", v.ganho_db);
        std::fs::remove_dir_all(d).unwrap();
    }

    /// Planos do mesmo bruto fora de ordem, com música: o som da câmara calava-se no primeiro corte.
    #[test]
    fn com_musica_e_planos_fora_de_ordem_a_camara_ouve_se_ate_ao_fim() {
        let d = pasta("musica");
        let mut p = projecto(&d);
        let m = d.join("musica.wav");
        ffmpeg(&["-f", "lavfi", "-i", "sine=f=6000:r=48000:d=8"], &m);
        musica::definir(&mut p, Some(musica::ler(&m).unwrap()));
        let (saida, graves) = (d.join("final.mp4"), d.join("g.wav"));
        exportar::exportar(&p, &saida, &d.join("tmp"), None, &AtomicBool::new(false), &|_| {}).unwrap();
        ffmpeg(&["-i", saida.to_str().unwrap(), "-af", "lowpass=f=500:p=2,lowpass=f=500:p=2,lowpass=f=500:p=2"], &graves);
        let v = pcm(&graves);
        assert!((rms(&v, 1.0, 2.8) - rms(&v, 3.3, 5.8)).abs() < 1.5, "antes do corte {:.1} dB, depois {:.1} dB", rms(&v, 1.0, 2.8), rms(&v, 3.3, 5.8));
        std::fs::remove_dir_all(d).unwrap();
    }
}
