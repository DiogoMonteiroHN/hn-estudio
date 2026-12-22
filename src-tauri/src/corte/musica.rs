//! Faixa «Música»: um ficheiro escolhido pelo Davi, com volume, entrada e saída suaves, que baixa debaixo da voz.
//!
//! Regra (docs/regras-de-edicao.md): **a voz fica sempre por cima**. A música é comprimida pela voz
//! (`sidechaincompress`): quando há fala, desce cerca de `baixar_db`; nas pausas volta ao volume dela.
//! O volume final (−14 LUFS) aplica-se DEPOIS da mistura, por isso já conta com a música.
//!
//! Este módulo dá só o pedaço do grafo do ffmpeg; quem exporta junta-o (ver `mistura`).

use std::path::Path;

use super::ferramentas;
use crate::projecto::{Faixa, Musica, Projecto, TipoFaixa};

pub const ID_DA_FAIXA: &str = "m1";

/// Volume da voz (dBFS) para que se fazem as contas do `baixar_db`, e limiar a partir do qual a música desce.
const VOZ_TIPICA_DB: f64 = -20.0;
const LIMIAR_DB: f64 = -45.0;

/// A música que toca neste projecto (faixa de áudio, sem estar em mudo).
pub fn musica_do_projecto(p: &Projecto) -> Option<&Musica> {
    p.linha_do_tempo.faixas.iter().filter(|f| f.tipo == TipoFaixa::Audio && !f.mudo).find_map(|f| f.musica.as_ref())
}

/// Lê um ficheiro de música: confirma que tem som e mede a duração.
pub fn ler(caminho: &Path) -> Result<Musica, String> {
    if !caminho.is_file() {
        return Err("não encontro esse ficheiro de música".into());
    }
    let saida = ferramentas::comando("ffprobe")
        .args(["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_type:format=duration", "-of", "json"])
        .arg(caminho)
        .output()
        .map_err(|e| format!("não consegui correr o ffprobe: {e}"))?;
    let j: serde_json::Value =
        serde_json::from_slice(&saida.stdout).map_err(|_| "não consegui ler este ficheiro de música".to_string())?;
    if j["streams"].as_array().map(|s| s.is_empty()).unwrap_or(true) {
        return Err("este ficheiro não tem som".into());
    }
    let duracao = j["format"]["duration"].as_str().and_then(|d| d.parse::<f64>().ok()).filter(|d| *d > 0.0);
    let duracao_ms = (duracao.ok_or("não consegui medir a duração da música")? * 1000.0).round() as i64;
    // Os valores por omissão (volume, entrada, saída, quanto baixa) vivem só no modelo.
    serde_json::from_value(serde_json::json!({
        "caminho": caminho.to_string_lossy(),
        "nome": caminho.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(),
        "duracao_ms": duracao_ms,
    }))
    .map_err(|e| e.to_string())
}

/// Põe (ou tira, com `None`) a música do projecto, na faixa `m1`.
pub fn definir(p: &mut Projecto, musica: Option<Musica>) {
    let faixas = &mut p.linha_do_tempo.faixas;
    match (faixas.iter_mut().find(|f| f.id == ID_DA_FAIXA), musica) {
        (Some(f), Some(m)) => f.musica = Some(m),
        (None, Some(m)) => faixas.push(Faixa {
            id: ID_DA_FAIXA.into(),
            tipo: TipoFaixa::Audio,
            nome: "Música".into(),
            clips: vec![],
            mudo: false,
            musica: Some(m),
        }),
        (_, None) => faixas.retain(|f| f.id != ID_DA_FAIXA),
    }
}

/// O que impede a exportação com esta música (mensagens para o ecrã).
pub fn problemas(m: &Musica) -> Vec<String> {
    let mut v = Vec::new();
    if !Path::new(&m.caminho).is_file() {
        v.push(format!("Não encontro a música «{}» ({}): liga o disco ou escolhe outra.", m.nome, m.caminho));
    }
    if m.inicio_no_ficheiro_ms < 0 || m.inicio_no_ficheiro_ms >= m.duracao_ms {
        v.push(format!("A música «{}» começa depois do fim do ficheiro.", m.nome));
    }
    v
}

fn seg(ms: i64) -> String {
    format!("{:.3}", ms as f64 / 1000.0)
}

/// Pedaço do grafo: junta a música (entrada `k` do ffmpeg) à voz `[voz]` e devolve `[saida]`, com a duração da voz.
/// `duracao_ms` = duração da linha do tempo. O `loudnorm` do volume final vem a seguir a `[saida]`.
pub fn mistura(m: &Musica, k: usize, duracao_ms: i64, voz: &str, saida: &str) -> String {
    let inicio = m.inicio_no_ficheiro_ms.max(0);
    // Até onde a música toca: o fim da linha do tempo ou do ficheiro, o que vier primeiro.
    let toca = duracao_ms.min(m.duracao_ms - inicio).max(1);
    // Numa peça curta a entrada e a saída não se sobrepõem.
    let entrada = m.entrada_ms.clamp(0, toca / 2);
    let saida_suave = m.saida_ms.clamp(0, toca / 2);
    let mut f = format!(
        "[{k}:a]atrim=start={}:end={},asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo,volume={:.2}dB",
        seg(inicio),
        seg(inicio + toca),
        m.volume_db
    );
    if entrada > 0 {
        f.push_str(&format!(",afade=t=in:st=0:d={}", seg(entrada)));
    }
    if saida_suave > 0 {
        f.push_str(&format!(",afade=t=out:st={}:d={}", seg(toca - saida_suave), seg(saida_suave)));
    }
    // Silêncio até ao fim da linha do tempo, se o ficheiro acabar antes.
    f.push_str(&format!(",apad=whole_dur={}[mus]", seg(duracao_ms)));

    let baixar = m.baixar_db.clamp(0.0, 24.0);
    if baixar < 0.5 {
        return format!("{f};[{voz}][mus]amix=inputs=2:duration=first:normalize=0[{saida}]");
    }
    // Compressor: redução = (voz − limiar) × (1 − 1/ratio) ⇒ ratio que dá `baixar` com uma voz típica.
    let ratio = (1.0 / (1.0 - baixar / (VOZ_TIPICA_DB - LIMIAR_DB))).clamp(1.0, 20.0);
    let limiar = 10f64.powf(LIMIAR_DB / 20.0);
    format!(
        "{f};[{voz}]asplit=2[voz_m][voz_c];\
         [mus][voz_c]sidechaincompress=threshold={limiar:.5}:ratio={ratio:.2}:attack=20:release=400:detection=rms[mus_b];\
         [voz_m][mus_b]amix=inputs=2:duration=first:normalize=0[{saida}]"
    )
}

/// Lê o ficheiro escolhido pelo Davi (duração e valores por omissão).
#[tauri::command]
pub async fn musica_ler(caminho: String) -> Result<Musica, String> {
    tauri::async_runtime::spawn_blocking(move || ler(Path::new(&caminho))).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::path::PathBuf;
    use std::process::Command;

    fn musica(caminho: &Path, duracao_ms: i64) -> Musica {
        Musica {
            caminho: caminho.to_string_lossy().to_string(),
            nome: "teste.wav".into(),
            duracao_ms,
            inicio_no_ficheiro_ms: 0,
            volume_db: -10.0,
            entrada_ms: 1000,
            saida_ms: 2000,
            baixar_db: 12.0,
        }
    }

    fn ffmpeg(args: &[&str]) -> String {
        let r = Command::new("ffmpeg").args(["-hide_banner", "-nostats", "-y"]).args(args).output().unwrap();
        let t = String::from_utf8_lossy(&r.stderr).to_string();
        assert!(r.status.success(), "{t}");
        t
    }

    /// Volume médio (dB) de um trecho, só acima de 3 kHz (onde a «voz» de 300 Hz não tem nada: é só música).
    fn musica_em(f: &Path, de: f64, ate: f64) -> f64 {
        let filtro = format!("atrim={de}:{ate},highpass=f=3000:p=2,highpass=f=3000:p=2,volumedetect");
        let t = ffmpeg(&["-i", f.to_str().unwrap(), "-af", &filtro, "-f", "null", "-"]);
        t.split("mean_volume:").nth(1).unwrap().split_whitespace().next().unwrap().parse().unwrap()
    }

    fn lufs(f: &Path) -> f64 {
        let t = ffmpeg(&["-i", f.to_str().unwrap(), "-af", "ebur128", "-f", "null", "-"]);
        t.rsplit("I:").next().unwrap().split_whitespace().next().unwrap().parse().unwrap()
    }

    /// «Voz» = tom de 300 Hz aos 4–8 s de 12 s; «música» = ruído rosa.
    fn sons(nome: &str) -> (PathBuf, PathBuf, PathBuf) {
        let pasta = std::env::temp_dir().join(format!("hn-musica-{nome}-{}", std::process::id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let (voz, mus) = (pasta.join("voz.wav"), pasta.join("musica.wav"));
        ffmpeg(&["-f", "lavfi", "-i", "sine=f=300:d=12:r=48000,volume='if(between(t,4,8),1.13,0)':eval=frame", "-ac", "2", voz.to_str().unwrap()]);
        ffmpeg(&["-f", "lavfi", "-i", "anoisesrc=c=pink:a=0.5:d=20:r=48000:seed=7", "-ac", "2", mus.to_str().unwrap()]);
        (pasta, voz, mus)
    }

    #[test]
    fn baixa_debaixo_da_voz_e_entra_e_sai_suave() {
        let (pasta, voz, mus) = sons("baixar");
        let out = pasta.join("mistura.wav");
        let g = mistura(&musica(&mus, 20_000), 1, 12_000, "0:a", "s");
        ffmpeg(&["-i", voz.to_str().unwrap(), "-i", mus.to_str().unwrap(), "-filter_complex", &g, "-map", "[s]", out.to_str().unwrap()]);
        let (sozinha, com_voz, depois) = (musica_em(&out, 2.0, 3.8), musica_em(&out, 5.0, 7.8), musica_em(&out, 9.2, 9.9));
        let desceu = sozinha - com_voz;
        assert!((8.0..=16.0).contains(&desceu), "desceu {desceu:.1} dB (sozinha {sozinha}, com voz {com_voz})");
        assert!((sozinha - depois).abs() < 2.0, "volta ao volume depois da voz: {sozinha} / {depois}");
        assert!(musica_em(&out, 0.0, 0.2) < sozinha - 8.0, "entrada suave");
        assert!(musica_em(&out, 11.8, 12.0) < sozinha - 8.0, "saída suave");
        let dur = ler(&out).unwrap().duracao_ms;
        assert!((dur - 12_000).abs() < 60, "duração {dur}");
        std::fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn volume_final_a_menos_14_com_a_musica() {
        let (pasta, voz, mus) = sons("lufs");
        let out = pasta.join("final.wav");
        let base = mistura(&musica(&mus, 20_000), 1, 12_000, "0:a", "s");
        // As mesmas duas passagens do exportar.rs: medir e aplicar.
        let entradas = ["-i", voz.to_str().unwrap(), "-i", mus.to_str().unwrap(), "-filter_complex"];
        let g1 = format!("{base};[s]loudnorm=I=-14:TP=-1:LRA=11:print_format=json[o]");
        let t = ffmpeg(&[&entradas[..], &[&g1, "-map", "[o]", "-f", "null", "-"]].concat());
        let j: serde_json::Value = serde_json::from_str(&t[t.rfind('{').unwrap()..=t.rfind('}').unwrap()]).unwrap();
        let v = |c: &str| j[c].as_str().unwrap().to_string();
        let g2 = format!(
            "{base};[s]loudnorm=I=-14:TP=-1:LRA=11:measured_I={}:measured_TP={}:measured_LRA={}:measured_thresh={}:offset={}:linear=true,aresample=48000[o]",
            v("input_i"), v("input_tp"), v("input_lra"), v("input_thresh"), v("target_offset")
        );
        ffmpeg(&[&entradas[..], &[&g2, "-map", "[o]", out.to_str().unwrap()]].concat());
        let i = lufs(&out);
        assert!((i + 14.0).abs() < 1.0, "volume final {i} LUFS");
        std::fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn musica_mais_curta_do_que_o_video_nao_encurta_a_peca() {
        let (pasta, voz, mus) = sons("curta");
        let out = pasta.join("m.wav");
        let mut m = musica(&mus, 20_000);
        m.inicio_no_ficheiro_ms = 17_000; // só sobram 3 s de música para 12 s de vídeo
        let g = mistura(&m, 1, 12_000, "0:a", "s");
        ffmpeg(&["-i", voz.to_str().unwrap(), "-i", mus.to_str().unwrap(), "-filter_complex", &g, "-map", "[s]", out.to_str().unwrap()]);
        assert!((ler(&out).unwrap().duracao_ms - 12_000).abs() < 60);
        assert!(musica_em(&out, 9.0, 11.0) < -70.0, "a música já acabou");
        std::fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn por_e_tirar_a_faixa() {
        let mut p = crate::projecto::novo("Teste", None);
        assert!(musica_do_projecto(&p).is_none());
        definir(&mut p, Some(musica(Path::new("/m/a.mp3"), 1000)));
        definir(&mut p, Some(musica(Path::new("/m/b.mp3"), 1000)));
        assert_eq!(p.linha_do_tempo.faixas.iter().filter(|f| f.id == ID_DA_FAIXA).count(), 1);
        assert_eq!(musica_do_projecto(&p).unwrap().caminho, "/m/b.mp3");
        assert_eq!(problemas(musica_do_projecto(&p).unwrap()).len(), 1, "o ficheiro não existe");
        // grava e relê; um projecto antigo, sem o campo, continua a abrir
        let j = serde_json::to_value(&p).unwrap();
        assert_eq!(serde_json::from_value::<Projecto>(j).unwrap(), p);
        let antiga: Faixa = serde_json::from_str(r#"{"id":"a1","tipo":"audio","nome":"Voz"}"#).unwrap();
        assert!(antiga.musica.is_none());
        p.linha_do_tempo.faixas.iter_mut().find(|f| f.id == ID_DA_FAIXA).unwrap().mudo = true;
        assert!(musica_do_projecto(&p).is_none(), "em mudo não toca");
        definir(&mut p, None);
        assert_eq!(p.linha_do_tempo.faixas.len(), 2);
    }

    #[test]
    fn recusa_ficheiros_que_nao_servem() {
        assert!(ler(Path::new("/nao/existe.mp3")).is_err());
        let f = std::env::temp_dir().join(format!("hn-nao-e-musica-{}.mp3", std::process::id()));
        std::fs::write(&f, "isto não é música").unwrap();
        assert!(ler(&f).is_err());
        std::fs::remove_file(f).unwrap();
    }
}
