//! Ler os metadados de um bruto: ffprobe (duração, resolução, fps, codec, áudio) e a curva de cor.
//!
//! A curva (S-Log3 ou não) lê-se, por esta ordem:
//! 1. o XML da Sony ao lado do ficheiro (`C0012.MP4` → `C0012M01.XML`), campo `CaptureGammaEquation`;
//! 2. o mesmo XML embutido dentro do MP4 (as Sony recentes guardam-no lá) — procura-se no início e no fim do ficheiro;
//! 3. as etiquetas de cor que o ffprobe vê (`color_transfer`), que nas Sony em S-Log3 normalmente não dizem nada.
//! 4. a própria imagem ([`cor_pela_imagem`]), que só sabe dizer que não é log.
//! Se nada disser, fica `null` e o Davi escolhe à mão no ecrã.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use serde::Deserialize;

use super::ferramentas;
use crate::projecto::{AudioInfo, Cor, Media};

#[derive(Debug, Deserialize)]
struct SaidaFfprobe {
    #[serde(default)]
    streams: Vec<StreamFfprobe>,
    format: Option<FormatoFfprobe>,
}

#[derive(Debug, Deserialize)]
struct FormatoFfprobe {
    duration: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
struct StreamFfprobe {
    codec_type: Option<String>,
    codec_name: Option<String>,
    width: Option<u32>,
    height: Option<u32>,
    avg_frame_rate: Option<String>,
    r_frame_rate: Option<String>,
    pix_fmt: Option<String>,
    bits_per_raw_sample: Option<String>,
    color_transfer: Option<String>,
    color_primaries: Option<String>,
    duration: Option<String>,
    channels: Option<u32>,
    sample_rate: Option<String>,
    #[serde(default)]
    tags: std::collections::HashMap<String, String>,
    #[serde(default)]
    side_data_list: Vec<serde_json::Value>,
    #[serde(default)]
    disposition: std::collections::HashMap<String, i64>,
}

/// Corre o ffprobe e devolve a `Media` do ficheiro.
pub fn sondar(caminho: &Path) -> Result<Media, String> {
    let saida = ferramentas::comando("ffprobe")
        .args(["-v", "error", "-print_format", "json", "-show_format", "-show_streams"])
        .arg(caminho)
        .output()
        .map_err(|e| format!("não consegui correr o ffprobe: {e}"))?;
    if !saida.status.success() {
        let erro = String::from_utf8_lossy(&saida.stderr);
        return Err(format!("o ffprobe não conseguiu ler o ficheiro: {}", erro.trim()));
    }
    let mut media = interpretar(&String::from_utf8_lossy(&saida.stdout))?;
    if let Some(cor) = cor_da_sony(caminho) {
        media.cor = cor;
    }
    Ok(media)
}

/// Um vídeo tirado da internet ou de um telemóvel muitas vezes não traz etiqueta nenhuma, e sem se saber a cor não se exporta. A imagem chega para
/// ver que não é log: o S-Log3 nunca desce do código 95 em 1023 (o preto fica cinzento), quase nunca passa de 180 em 255 e tem as cores
/// mortiças. Na dúvida fica por saber: um log dado como normal saía deslavado, e ninguém o dizia. Medido a 24/12/2026 em 27 vídeos sem etiqueta e
/// nos mesmos passados a S-Log3 pelas fórmulas da Sony: 25 reconhecidos, 2 por saber, e nenhum log dado como normal.
pub fn cor_pela_imagem(caminho: &Path, m: &Media) -> Option<Cor> {
    const MOMENTOS: [f64; 5] = [0.1, 0.3, 0.5, 0.7, 0.9];
    m.largura?;
    let mut pontos: Vec<[u8; 3]> = Vec::new();
    for x in MOMENTOS {
        let s = ferramentas::comando("ffmpeg")
            .args(["-v", "error", "-ss", &format!("{:.3}", m.duracao_ms as f64 * x / 1000.0), "-i"])
            .arg(caminho)
            .args(["-map", "0:v:0", "-frames:v", "1", "-vf", "scale=160:90,format=rgb24", "-f", "rawvideo", "-"])
            .output()
            .ok()?;
        pontos.extend(s.stdout.chunks_exact(3).map(|c| [c[0], c[1], c[2]]));
    }
    nao_e_log(&pontos).then(|| Cor { curva: Some("rec709".into()), gamut: Some("rec709".into()), fonte: Some("imagem".into()) })
}

/// Pretos abaixo do que o S-Log3 alcança, claros acima do que ele costuma ter, ou cores vivas de mais para ele.
fn nao_e_log(pontos: &[[u8; 3]]) -> bool {
    if pontos.is_empty() {
        return false;
    }
    let mut y: Vec<f64> = pontos.iter().map(|p| 16.0 + 219.0 / 255.0 * (0.2126 * p[0] as f64 + 0.7152 * p[1] as f64 + 0.0722 * p[2] as f64)).collect();
    y.sort_by(f64::total_cmp);
    let em = |x: f64| y[((y.len() - 1) as f64 * x) as usize];
    let vivas = pontos.iter().map(|p| (p.iter().max().unwrap() - p.iter().min().unwrap()) as f64).sum::<f64>() / 255.0 / pontos.len() as f64;
    em(0.01) < 22.0 || em(0.99) > 190.0 || vivas > 0.14
}

fn fraccao(texto: Option<&String>) -> Option<(u32, u32)> {
    let (n, d) = texto?.split_once('/')?;
    let (n, d): (u32, u32) = (n.parse().ok()?, d.parse().ok()?);
    (n > 0 && d > 0).then_some((n, d))
}

fn segundos_para_ms(texto: Option<&String>) -> Option<i64> {
    let s: f64 = texto?.parse().ok()?;
    s.is_finite().then(|| (s * 1000.0).round() as i64)
}

fn bits_do_pix_fmt(pix_fmt: &str) -> Option<u32> {
    // yuv420p10le, yuv422p10le, p010le, yuv420p12le…
    for b in [16, 14, 12, 10] {
        if pix_fmt.contains(&format!("p{b}")) || pix_fmt.starts_with(&format!("p0{b}")) || pix_fmt.contains(&format!("{b}le")) || pix_fmt.contains(&format!("{b}be")) {
            return Some(b);
        }
    }
    if pix_fmt.starts_with("yuv") || pix_fmt.starts_with("nv12") || pix_fmt.starts_with("rgb") || pix_fmt.starts_with("bgr") {
        return Some(8);
    }
    None
}

fn rotacao(s: &StreamFfprobe) -> i32 {
    for d in &s.side_data_list {
        if let Some(r) = d.get("rotation").and_then(|r| r.as_f64()) {
            return r.round() as i32;
        }
    }
    s.tags.get("rotate").and_then(|r| r.parse().ok()).unwrap_or(0)
}

/// Interpreta o JSON do ffprobe (separado de `sondar` para se poder testar sem ficheiros).
pub fn interpretar(json: &str) -> Result<Media, String> {
    let saida: SaidaFfprobe = serde_json::from_str(json).map_err(|e| format!("resposta do ffprobe ilegível: {e}"))?;
    // O primeiro stream de vídeo que não seja uma capa embutida.
    let video = saida.streams.iter().find(|s| {
        s.codec_type.as_deref() == Some("video") && s.disposition.get("attached_pic").copied().unwrap_or(0) == 0
    });
    let audio = saida.streams.iter().find(|s| s.codec_type.as_deref() == Some("audio"));
    if video.is_none() && audio.is_none() {
        return Err("o ficheiro não tem vídeo nem som".into());
    }
    let duracao_ms = saida
        .format
        .as_ref()
        .and_then(|f| segundos_para_ms(f.duration.as_ref()))
        .or_else(|| video.and_then(|v| segundos_para_ms(v.duration.as_ref())))
        .or_else(|| audio.and_then(|a| segundos_para_ms(a.duration.as_ref())))
        .unwrap_or(0);

    let mut media = Media { duracao_ms, ..Default::default() };
    if let Some(v) = video {
        media.largura = v.width;
        media.altura = v.height;
        if let Some((n, d)) = fraccao(v.avg_frame_rate.as_ref()).or_else(|| fraccao(v.r_frame_rate.as_ref())) {
            media.fps_num = Some(n);
            media.fps_den = Some(d);
        }
        media.codec_video = v.codec_name.clone();
        media.bits = v
            .bits_per_raw_sample
            .as_ref()
            .and_then(|b| b.parse().ok())
            .or_else(|| v.pix_fmt.as_deref().and_then(bits_do_pix_fmt));
        media.rotacao = rotacao(v);
        media.cor = cor_do_ffprobe(v.color_transfer.as_deref(), v.color_primaries.as_deref());
    }
    if let Some(a) = audio {
        media.audio = Some(AudioInfo {
            canais: a.channels.unwrap_or(0),
            taxa_hz: a.sample_rate.as_ref().and_then(|t| t.parse().ok()).unwrap_or(0),
            codec: a.codec_name.clone(),
        });
    }
    Ok(media)
}

fn cor_do_ffprobe(transfer: Option<&str>, primarias: Option<&str>) -> Cor {
    let curva = match transfer {
        Some("bt709") => Some("rec709"),
        Some("arib-std-b67") => Some("hlg"),
        Some("smpte2084") => Some("pq"),
        _ => None,
    };
    let gamut = match primarias {
        Some("bt709") => Some("rec709"),
        Some("bt2020") => Some("rec2020"),
        _ => None,
    };
    if curva.is_none() && gamut.is_none() {
        return Cor::default();
    }
    Cor { curva: curva.map(Into::into), gamut: gamut.map(Into::into), fonte: Some("ffprobe".into()) }
}

/// `C0012.MP4` → `C0012M01.XML` (convenção da Sony).
fn xml_ao_lado(caminho: &Path) -> Option<PathBuf> {
    let pasta = caminho.parent()?;
    let base = caminho.file_stem()?.to_string_lossy().into_owned();
    for nome in [format!("{base}M01.XML"), format!("{base}M01.xml")] {
        let p = pasta.join(nome);
        if p.is_file() {
            return Some(p);
        }
    }
    None
}

/// Valor de um campo do XML da Sony. Aceita a forma real, `<Item name="X" value="…"/>`, e a forma `<X value="…"/>`.
fn valor_do_atributo<'a>(texto: &'a str, campo: &str) -> Option<&'a str> {
    let inicio_tag = if let Some(i) = texto.find(&format!("name=\"{campo}\"")) {
        texto[..i].rfind('<')?
    } else {
        texto.find(&format!("<{campo}"))?
    };
    let resto = &texto[inicio_tag..];
    let tag = &resto[..resto.find('>')?];
    let j = tag.find("value=\"")? + 7;
    let k = tag[j..].find('"')?;
    Some(&tag[j..j + k])
}

/// Interpreta o XML da Sony (`NonRealTimeMeta`): curva e gamut.
pub fn cor_do_xml_sony(texto: &str, fonte: &str) -> Option<Cor> {
    let gama = valor_do_atributo(texto, "CaptureGammaEquation")?.to_ascii_lowercase();
    let primarias = valor_do_atributo(texto, "CaptureColorPrimaries").map(|p| p.to_ascii_lowercase());
    let (curva, gamut_da_curva) = match gama.as_str() {
        "s-log3-cine" => ("s-log3", Some("s-gamut3.cine")),
        "s-log3" => ("s-log3", Some("s-gamut3")),
        "s-log2" => ("s-log2", Some("s-gamut")),
        "hlg" | "hlg1" | "hlg2" | "hlg3" => ("hlg", Some("rec2020")),
        "rec709" | "rec709-xvycc" | "itu709" => ("rec709", Some("rec709")),
        "s-cinetone" => ("s-cinetone", Some("rec709")),
        _ => ("desconhecida", None),
    };
    let gamut = match primarias.as_deref() {
        Some(p) if p.contains("s-gamut3.cine") || p.contains("s-gamut3-cine") => Some("s-gamut3.cine".to_string()),
        Some(p) if p.contains("s-gamut3") => Some("s-gamut3".to_string()),
        Some(p) if p.contains("709") => Some("rec709".to_string()),
        Some(p) if p.contains("2020") => Some("rec2020".to_string()),
        _ => gamut_da_curva.map(Into::into),
    };
    let curva = if curva == "desconhecida" { gama } else { curva.to_string() };
    Some(Cor { curva: Some(curva), gamut, fonte: Some(fonte.into()) })
}

fn xml_em(buf: &[u8]) -> Option<String> {
    let i = encontrar(buf, b"<NonRealTimeMeta")?;
    let fim = encontrar(&buf[i..], b"</NonRealTimeMeta>").map(|j| i + j + 18).unwrap_or(buf.len().min(i + 64 * 1024));
    Some(String::from_utf8_lossy(&buf[i..fim]).into_owned())
}

/// As caixas de um MP4/MOV (posição e tamanho), menos a da imagem e do som. `None` se não for um, ou estiver a meio.
fn caixas_sem_a_imagem(f: &mut File, tamanho: u64) -> Option<Vec<(u64, u64)>> {
    let mut v = Vec::new();
    let mut pos = 0u64;
    while pos < tamanho {
        let mut c = [0u8; 16];
        f.seek(SeekFrom::Start(pos)).ok()?;
        f.read_exact(&mut c[..8]).ok()?;
        let n = match u32::from_be_bytes(c[..4].try_into().ok()?) {
            0 => tamanho - pos,
            1 => {
                f.read_exact(&mut c[8..]).ok()?;
                u64::from_be_bytes(c[8..].try_into().ok()?)
            }
            n => u64::from(n),
        };
        let fim = pos.checked_add(n).filter(|fim| n >= 8 && *fim <= tamanho)?;
        if !c[4..8].iter().all(|b| b.is_ascii_graphic() || *b == b' ' || *b == 0xa9) || v.len() > 200 {
            return None;
        }
        if &c[4..8] != b"mdat" {
            v.push((pos, n));
        }
        pos = fim;
    }
    v.sort_by_key(|(_, n)| *n); // o XML vem numa caixa pequena; o índice da imagem pode ter vários MB
    Some(v)
}

/// O XML embutido. Num MP4 vai-se direito às caixas onde pode estar; noutro ficheiro lêem-se 8 MB do início e do fim.
fn procurar_xml_embutido(caminho: &Path) -> Option<String> {
    const N: u64 = 8 * 1024 * 1024;
    let mut mp4 = File::open(caminho).ok()?;
    let inteiro = mp4.metadata().ok()?.len();
    if let Some(caixas) = caixas_sem_a_imagem(&mut mp4, inteiro) {
        return caixas.into_iter().find_map(|(pos, n)| {
            mp4.seek(SeekFrom::Start(pos)).ok()?;
            let mut buf = Vec::new();
            (&mut mp4).take(n.min(64 * 1024 * 1024)).read_to_end(&mut buf).ok()?;
            xml_em(&buf)
        });
    }
    let mut f = File::open(caminho).ok()?;
    let tamanho = f.metadata().ok()?.len();
    let mut pedacos = vec![0u64];
    if tamanho > N {
        pedacos.push(tamanho - N);
    }
    for inicio in pedacos {
        f.seek(SeekFrom::Start(inicio)).ok()?;
        let mut buf = Vec::with_capacity(N.min(tamanho) as usize);
        (&mut f).take(N).read_to_end(&mut buf).ok()?;
        if let Some(x) = xml_em(&buf) {
            return Some(x);
        }
    }
    None
}

fn encontrar(palheiro: &[u8], agulha: &[u8]) -> Option<usize> {
    palheiro.windows(agulha.len()).position(|w| w == agulha)
}

/// Cor lida dos metadados da Sony (XML ao lado ou embutido). `None` se não for Sony ou não disser.
pub fn cor_da_sony(caminho: &Path) -> Option<Cor> {
    if let Some(xml) = xml_ao_lado(caminho) {
        if let Ok(texto) = std::fs::read_to_string(&xml) {
            if let Some(cor) = cor_do_xml_sony(&texto, "xml-sony") {
                return Some(cor);
            }
        }
    }
    let texto = procurar_xml_embutido(caminho)?;
    cor_do_xml_sony(&texto, "xml-sony-embutido")
}

#[cfg(test)]
mod testes {
    use super::*;

    const XML_SONY: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<NonRealTimeMeta xmlns="urn:schemas-professionalDisc:nonRealTimeMeta:ver.2.20">
  <AcquisitionRecord>
    <Group name="CameraUnitMetadataSet">
      <Item name="CaptureGammaEquation" value="s-log3-cine"/>
      <Item name="CaptureColorPrimaries" value="S-Gamut3.Cine"/>
    </Group>
  </AcquisitionRecord>
</NonRealTimeMeta>"#;

    #[test]
    fn xml_sony_com_item_name() {
        // O formato real usa <Item name="CaptureGammaEquation" value="…"/>; o leitor tem de o apanhar.
        let cor = cor_do_xml_sony(XML_SONY, "xml-sony").unwrap();
        assert_eq!(cor.curva.as_deref(), Some("s-log3"));
        assert_eq!(cor.gamut.as_deref(), Some("s-gamut3.cine"));
    }

    #[test]
    fn ffprobe_json_de_um_bruto() {
        let json = r#"{"streams":[
          {"codec_type":"video","codec_name":"h264","width":3840,"height":2160,"avg_frame_rate":"25/1",
           "r_frame_rate":"25/1","pix_fmt":"yuv420p10le","color_transfer":"bt709","color_primaries":"bt709",
           "side_data_list":[{"rotation":-90}]},
          {"codec_type":"audio","codec_name":"pcm_s16be","channels":2,"sample_rate":"48000"}],
          "format":{"duration":"48.040000"}}"#;
        let m = interpretar(json).unwrap();
        assert_eq!(m.duracao_ms, 48_040);
        assert_eq!((m.largura, m.altura), (Some(3840), Some(2160)));
        assert_eq!((m.fps_num, m.fps_den), (Some(25), Some(1)));
        assert_eq!(m.bits, Some(10));
        assert_eq!(m.rotacao, -90);
        assert_eq!(m.cor.curva.as_deref(), Some("rec709"));
        assert_eq!(m.audio.unwrap().taxa_hz, 48_000);
    }

    #[test]
    fn ficheiro_sem_streams_e_recusado() {
        assert!(interpretar(r#"{"streams":[],"format":{"duration":"1"}}"#).is_err());
    }

    #[test]
    fn bits_do_formato_de_pixel() {
        assert_eq!(bits_do_pix_fmt("yuv420p"), Some(8));
        assert_eq!(bits_do_pix_fmt("yuv422p10le"), Some(10));
        assert_eq!(bits_do_pix_fmt("p010le"), Some(10));
    }

    #[test]
    fn xml_ao_lado_e_embutido() {
        let pasta = std::env::temp_dir().join(format!("hn-sondar-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        // Ao lado
        let clip = pasta.join("C0012.MP4");
        std::fs::write(&clip, b"nada").unwrap();
        std::fs::write(pasta.join("C0012M01.XML"), XML_SONY).unwrap();
        assert_eq!(cor_da_sony(&clip).unwrap().fonte.as_deref(), Some("xml-sony"));
        // Embutido no meio de bytes binários
        let clip2 = pasta.join("C0013.MP4");
        let mut bytes = vec![0u8; 1000];
        bytes.extend_from_slice(XML_SONY.as_bytes());
        bytes.extend(vec![0u8; 1000]);
        std::fs::write(&clip2, bytes).unwrap();
        let cor = cor_da_sony(&clip2).unwrap();
        assert_eq!(cor.fonte.as_deref(), Some("xml-sony-embutido"));
        assert_eq!(cor.curva.as_deref(), Some("s-log3"));
        // Num MP4 a sério: a imagem não se lê, e o XML da caixa «meta» acha-se
        let caixa = |tipo: &[u8; 4], dentro: &[u8]| [&(dentro.len() as u32 + 8).to_be_bytes()[..], tipo, dentro].concat();
        let engodo = XML_SONY.replace("s-log3-cine", "s-log2");
        let clip4 = pasta.join("C0015.MP4");
        std::fs::write(&clip4, [caixa(b"ftyp", b"XAVC"), caixa(b"mdat", engodo.as_bytes()), caixa(b"moov", &[0; 500]), caixa(b"meta", XML_SONY.as_bytes())].concat()).unwrap();
        assert_eq!(cor_da_sony(&clip4).unwrap().curva.as_deref(), Some("s-log3"));
        // Sem nada
        let clip3 = pasta.join("C0014.MP4");
        std::fs::write(&clip3, b"nada").unwrap();
        assert!(cor_da_sony(&clip3).is_none());
        std::fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn sem_etiqueta_a_imagem_diz_que_nao_e_log() {
        let (preto, branco) = ([4, 4, 4], [250, 250, 248]);
        let so = |v: &[([u8; 3], usize)]| -> Vec<[u8; 3]> { v.iter().flat_map(|(c, n)| vec![*c; *n]).collect() };
        // Um dia de sol, uma cena escura e uma cara em luz de estúdio.
        assert!(nao_e_log(&so(&[([120, 130, 140], 90), (branco, 10)])));
        assert!(nao_e_log(&so(&[([60, 60, 64], 90), (preto, 10)])));
        assert!(nao_e_log(&so(&[([170, 120, 100], 100)])));
        // O mesmo cinzento sem preto, sem branco e sem cor: pode ser log, e pergunta-se.
        assert!(!nao_e_log(&so(&[([95, 95, 92], 50), ([150, 148, 142], 50)])));
        assert!(!nao_e_log(&[]));
    }

    #[test]
    fn xml_sony_forma_curta_e_outras_curvas() {
        let cor = cor_do_xml_sony(r#"<CaptureGammaEquation value="s-log3"/>"#, "xml-sony").unwrap();
        assert_eq!((cor.curva.as_deref(), cor.gamut.as_deref()), (Some("s-log3"), Some("s-gamut3")));
        let cor = cor_do_xml_sony(r#"<Item name="CaptureGammaEquation" value="rec709"/>"#, "x").unwrap();
        assert_eq!(cor.curva.as_deref(), Some("rec709"));
        assert!(cor_do_xml_sony("<Outro/>", "x").is_none());
    }
}
