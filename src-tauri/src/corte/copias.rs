//! Cópias leves dos brutos para o visor do Corte (F4).
//!
//! O WebView2 lê H.264 8 bits 4:2:0; os brutos das Sony vêm muitas vezes em XAVC (H.264 4:2:2 10 bits) ou
//! XAVC HS (HEVC), que o WebView2 pode não abrir. Por isso o visor toca uma cópia leve feita pelo ffmpeg:
//! - H.264 8 bits 4:2:0, ~720 px no lado menor, imagem-chave a cada ~0,5 s (saltar depressa), som AAC estéreo;
//! - S-Log3 já convertido para Rec.709 com a LUT da F1 (`cor::lut_cube`), como no exportar;
//! - guardada na cache da app (`<cache>/copias/<chave>.mp4`), com a chave feita do caminho, tamanho e data do
//!   original: se o original mudar, faz-se outra; escrita em `.parcial.mp4` e renomeada no fim.
//! Os originais nunca se tocam (só se lêem).

use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::UNIX_EPOCH;

use serde::Serialize;
use tauri::{Emitter, Manager};

use super::{cor, exportar, ferramentas};
use crate::projecto::Bruto;

/// Lado menor da cópia, em píxeis.
pub const LADO_MENOR: u32 = 720;
/// Imagens-chave por segundo (aprox.): `-g` = fps / 2.
const CHAVES_POR_SEGUNDO: f64 = 2.0;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct CopiaLeve {
    pub bruto_id: String,
    /// Caminho local da cópia (o ecrã passa-o por `convertFileSrc`).
    pub caminho: String,
    /// Já existia (não foi preciso fazer).
    pub em_cache: bool,
    /// Quanto tempo levou a fazer, em ms (0 se veio da cache).
    pub demorou_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
struct Progresso {
    bruto_id: String,
    fraccao: f64,
}

/// FNV-1a de 64 bits: estável entre versões do Rust (o `DefaultHasher` não promete isso).
fn fnv1a(texto: &str) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in texto.as_bytes() {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    h
}

/// Chave da cópia: caminho + tamanho + data de modificação do original + o que muda a imagem (curva, gamut).
pub fn chave(caminho: &str, tamanho: u64, modificado_s: u64, curva: Option<&str>, gamut: Option<&str>) -> String {
    let base = format!(
        "v3|{caminho}|{tamanho}|{modificado_s}|{}|{}|{LADO_MENOR}",
        curva.unwrap_or("-"),
        gamut.unwrap_or("-")
    );
    format!("{:016x}", fnv1a(&base))
}

/// Filtro de vídeo da cópia: ~720 px no lado menor, LUT se for S-Log3, 4:2:0. Reduz-se ANTES da LUT (o exportar
/// faz ao contrário): num visor a diferença não se vê e a LUT corre em 9× menos píxeis a partir de 4K.
pub fn filtro(curva: Option<&str>, gamut: Option<&str>) -> String {
    // Lado menor a LADO_MENOR (sem aumentar o que já é mais pequeno), medidas pares.
    // Matriz BT.709 explícita à entrada e à saída, como no exportar: sem ela o ffmpeg usa a BT.601 e as cores do
    // visor não eram as do vídeo final.
    let mut f = format!(
        "scale='if(gt(iw,ih),-2,min({m},iw))':'if(gt(iw,ih),min({m},ih),-2)':flags=bicubic:in_color_matrix=bt709",
        m = LADO_MENOR
    );
    if curva == Some("s-log3") {
        let lut = if gamut == Some("s-gamut3") { "sgamut3.cube" } else { "sgamut3cine.cube" };
        // As Sony marcam por vezes o S-Log3 como gama completa; a LUT conta os códigos em gama legal (como no exportar).
        f.push_str(&format!(":in_range=tv,format=gbrp16le,lut3d=file={lut}:interp=tetrahedral,scale=out_color_matrix=bt709:out_range=tv"));
    } else {
        f.push_str(":out_color_matrix=bt709:out_range=tv");
    }
    f.push_str(",format=yuv420p");
    f
}

/// Argumentos do codificador para a cópia: leve e rápido, qualidade de visor.
pub fn args_codificador(c: &str, gop: u32) -> Vec<String> {
    let g = gop.to_string();
    let v: Vec<&str> = match c {
        "libx264" => vec!["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-g", &g, "-keyint_min", &g, "-sc_threshold", "0"],
        "h264_nvenc" => vec!["-c:v", "h264_nvenc", "-preset", "p2", "-b:v", "3M", "-g", &g],
        "h264_qsv" => vec!["-c:v", "h264_qsv", "-preset", "veryfast", "-b:v", "3M", "-g", &g],
        "h264_amf" => vec!["-c:v", "h264_amf", "-quality", "speed", "-b:v", "3M", "-g", &g],
        _ => vec!["-c:v", "h264_mf", "-b:v", "3M", "-g", &g],
    };
    v.into_iter().map(String::from).collect()
}

pub fn pasta(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_cache_dir().map_err(|e| e.to_string())?.join("copias"))
}

/// Uma tranca por chave: dois pedidos para o mesmo bruto não fazem a cópia duas vezes.
fn tranca(chave: &str) -> Arc<Mutex<()>> {
    static TRANCAS: OnceLock<Mutex<HashMap<String, Arc<Mutex<()>>>>> = OnceLock::new();
    let mapa = TRANCAS.get_or_init(Default::default);
    mapa.lock().unwrap().entry(chave.to_string()).or_default().clone()
}

/// Segundos desde 1970 de uma data RFC 3339 guardada no projecto (0 se não houver).
fn segundos_de(data: Option<&str>) -> u64 {
    data.and_then(|d| chrono::DateTime::parse_from_rfc3339(d).ok()).map(|d| d.timestamp().max(0) as u64).unwrap_or(0)
}

/// Faz (ou reaproveita) a cópia leve de um bruto. `progresso` recebe 0..1.
pub fn fazer(pasta_cache: &Path, b: &Bruto, progresso: &dyn Fn(f64)) -> Result<CopiaLeve, String> {
    let original = PathBuf::from(&b.original.caminho);
    // Com o disco desligado, a cópia que já existir ainda serve: a chave faz-se com o tamanho e a data guardados.
    let (tamanho, modificado, no_disco) = match fs::metadata(&original) {
        Ok(m) => {
            let s = m.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
            (m.len(), s, true)
        }
        Err(_) => (b.original.tamanho_bytes, segundos_de(b.original.modificado_em.as_deref()), false),
    };
    // Só o S-Log3 muda a imagem: escolher «Rec.709» num bruto por saber não obriga a refazer a cópia.
    let curva = b.media.cor.curva.as_deref().filter(|c| *c == "s-log3");
    let gamut = curva.and(b.media.cor.gamut.as_deref());
    let k = chave(&b.original.caminho, tamanho, modificado, curva, gamut);
    let final_ = pasta_cache.join(format!("{k}.mp4"));

    let t = tranca(&k);
    let _guarda = t.lock().unwrap();
    if final_.is_file() {
        return Ok(CopiaLeve { bruto_id: b.id.clone(), caminho: final_.display().to_string(), em_cache: true, demorou_ms: 0 });
    }
    if !no_disco {
        return Err(format!(
            "não encontro o bruto {} ({}){}",
            b.nome,
            b.original.caminho,
            b.original.disco.as_ref().map(|d| format!(" — liga o disco {d}")).unwrap_or_default()
        ));
    }
    fs::create_dir_all(pasta_cache).map_err(|e| format!("não consegui criar a cache: {e}"))?;
    if curva == Some("s-log3") {
        fs::write(pasta_cache.join("sgamut3cine.cube"), cor::lut_cube(Some("s-gamut3.cine"), 33)).map_err(|e| e.to_string())?;
        fs::write(pasta_cache.join("sgamut3.cube"), cor::lut_cube(Some("s-gamut3"), 33)).map_err(|e| e.to_string())?;
    }
    let parcial = pasta_cache.join(format!("{k}.parcial.mp4"));
    let _ = fs::remove_file(&parcial);

    let fps = match (b.media.fps_num, b.media.fps_den) {
        (Some(n), Some(d)) if n > 0 && d > 0 => n as f64 / d as f64,
        _ => 25.0,
    };
    let gop = ((fps / CHAVES_POR_SEGUNDO).round() as u32).max(1);
    let inicio = std::time::Instant::now();

    let mut c = ferramentas::comando("ffmpeg");
    // Corre dentro da cache: a LUT vai por nome relativo (evita escapar caminhos do Windows no filtro).
    c.current_dir(pasta_cache).args(["-hide_banner", "-nostats", "-y", "-progress", "pipe:1", "-i"]).arg(&original);
    c.args(["-map", "0:v:0", "-map", "0:a:0?", "-vf", &filtro(curva, gamut)]);
    c.args(args_codificador(exportar::codificador(), gop));
    c.args(["-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-color_range", "tv"]);
    c.args(["-c:a", "aac", "-b:a", "128k", "-ac", "2", "-ar", "48000", "-movflags", "+faststart"]);
    c.arg(&parcial);
    c.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut filho = c.spawn().map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    let stderr = filho.stderr.take().unwrap();
    let leitor = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = std::io::Read::read_to_string(&mut BufReader::new(stderr), &mut s);
        s
    });
    let duracao = b.media.duracao_ms.max(1) as f64;
    if let Some(out) = filho.stdout.take() {
        for linha in BufReader::new(out).lines().map_while(Result::ok) {
            if let Some(us) = linha.strip_prefix("out_time_us=").and_then(|v| v.parse::<f64>().ok()) {
                progresso((us / 1000.0 / duracao).clamp(0.0, 1.0));
            }
        }
    }
    let estado = filho.wait().map_err(|e| e.to_string())?;
    let erros = leitor.join().unwrap_or_default();
    if !estado.success() {
        let _ = fs::remove_file(&parcial);
        return Err(format!(
            "a cópia leve de {} falhou: {}",
            b.nome,
            erros.lines().rev().take(3).collect::<Vec<_>>().join(" / ")
        ));
    }
    fs::rename(&parcial, &final_).map_err(|e| format!("não consegui guardar a cópia: {e}"))?;
    progresso(1.0);
    Ok(CopiaLeve {
        bruto_id: b.id.clone(),
        caminho: final_.display().to_string(),
        em_cache: false,
        demorou_ms: inicio.elapsed().as_millis() as u64,
    })
}

/// Tamanho da cache e número de cópias.
pub fn medir(pasta_cache: &Path) -> (u64, usize) {
    let mut total = 0;
    let mut n = 0;
    if let Ok(lista) = fs::read_dir(pasta_cache) {
        for e in lista.flatten() {
            if e.path().extension().and_then(|x| x.to_str()) == Some("mp4") {
                total += e.metadata().map(|m| m.len()).unwrap_or(0);
                n += 1;
            }
        }
    }
    (total, n)
}

#[derive(Debug, Serialize)]
pub struct EstadoCache {
    pub pasta: String,
    pub bytes: u64,
    pub copias: usize,
}

/// Faz a cópia leve de um bruto (em segundo plano). Evento `copia-progresso` { bruto_id, fraccao }.
#[tauri::command]
pub async fn corte_copia_leve(app: tauri::AppHandle, bruto: Bruto) -> Result<CopiaLeve, String> {
    let pasta_cache = pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let id = bruto.id.clone();
        let emissor = app.clone();
        fazer(&pasta_cache, &bruto, &|f| {
            let _ = emissor.emit("copia-progresso", Progresso { bruto_id: id.clone(), fraccao: f });
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn corte_copias_estado(app: tauri::AppHandle) -> Result<EstadoCache, String> {
    let p = pasta(&app)?;
    let (bytes, copias) = medir(&p);
    Ok(EstadoCache { pasta: p.display().to_string(), bytes, copias })
}

/// Apaga as cópias leves (só a cache; os originais não se tocam). Devolve os bytes libertados.
#[tauri::command]
pub fn corte_copias_limpar(app: tauri::AppHandle) -> Result<u64, String> {
    let p = pasta(&app)?;
    let (bytes, _) = medir(&p);
    if p.is_dir() {
        fs::remove_dir_all(&p).map_err(|e| format!("não consegui limpar a cache: {e}"))?;
    }
    Ok(bytes)
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn chave_muda_com_o_original() {
        let a = chave("E:/C0001.MP4", 100, 1, Some("s-log3"), None);
        assert_eq!(a, chave("E:/C0001.MP4", 100, 1, Some("s-log3"), None));
        assert_ne!(a, chave("E:/C0001.MP4", 101, 1, Some("s-log3"), None));
        assert_ne!(a, chave("E:/C0001.MP4", 100, 2, Some("s-log3"), None));
        assert_ne!(a, chave("E:/C0001.MP4", 100, 1, Some("rec709"), None));
        assert_eq!(a.len(), 16);
    }

    #[test]
    fn filtro_converte_slog3_e_reduz() {
        let f = filtro(Some("s-log3"), Some("s-gamut3.cine"));
        assert!(f.starts_with("scale="));
        assert!(f.contains(":in_range=tv,format=gbrp16le,lut3d=file=sgamut3cine.cube"));
        assert!(f.ends_with("format=yuv420p"));
        assert!(!filtro(Some("rec709"), None).contains("lut3d"));
    }

    /// Com o ffmpeg a sério (salta se não houver): bruto 4K H.264 4:2:2 10 bits marcado S-Log3 → cópia 720p
    /// 4:2:0 8 bits, em cache à segunda vez. HN_MEDIR_COPIA=<segundos> mede com um bruto mais comprido.
    #[test]
    fn faz_a_copia_com_o_ffmpeg() {
        if ferramentas::versao("ffmpeg").is_err() {
            eprintln!("sem ffmpeg: teste saltado");
            return;
        }
        let pasta = std::env::temp_dir().join(format!("hn-copias-{}", std::process::id()));
        let _ = fs::remove_dir_all(&pasta);
        fs::create_dir_all(&pasta).unwrap();
        let segundos: u32 = std::env::var("HN_MEDIR_COPIA").ok().and_then(|v| v.parse().ok()).unwrap_or(2);
        let bruto = pasta.join("C0001.MP4");
        let ok = ferramentas::comando("ffmpeg")
            .args(["-v", "error", "-y", "-f", "lavfi", "-i", &format!("testsrc2=size=3840x2160:rate=25:duration={segundos}")])
            .args(["-f", "lavfi", "-i", &format!("sine=frequency=440:duration={segundos}")])
            .args(["-c:v", "libx264", "-pix_fmt", "yuv422p10le", "-preset", "ultrafast", "-c:a", "pcm_s16le"])
            .arg(&bruto)
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if !ok {
            eprintln!("este ffmpeg não gera H.264 10 bits: teste saltado");
            return;
        }
        let b: Bruto = serde_json::from_value(serde_json::json!({
            "id": "b1", "nome": "C0001.MP4",
            "original": { "caminho": bruto.display().to_string(), "tamanho_bytes": 1 },
            "media": { "duracao_ms": i64::from(segundos) * 1000, "fps_num": 25, "fps_den": 1,
                       "cor": { "curva": "s-log3", "gamut": "s-gamut3.cine" } }
        }))
        .unwrap();
        let cache = pasta.join("copias");
        let c = fazer(&cache, &b, &|_| {}).unwrap();
        assert!(!c.em_cache);
        eprintln!("cópia de {segundos} s de 4K 10 bits em {} ms ({:.1} s por minuto de bruto)", c.demorou_ms, c.demorou_ms as f64 / 1000.0 * 60.0 / f64::from(segundos));
        let medidas = ferramentas::comando("ffprobe")
            .args(["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,pix_fmt", "-of", "csv=p=0"])
            .arg(&c.caminho)
            .output()
            .unwrap();
        assert_eq!(String::from_utf8_lossy(&medidas.stdout).trim(), "1280,720,yuv420p");
        assert!(fazer(&cache, &b, &|_| {}).unwrap().em_cache);
        // Sem S-Log3, a curva escolhida não muda a cópia.
        let mut por_saber = b.clone();
        por_saber.media.cor.curva = None;
        assert!(!fazer(&cache, &por_saber, &|_| {}).unwrap().em_cache);
        por_saber.media.cor.curva = Some("rec709".into());
        assert!(fazer(&cache, &por_saber, &|_| {}).unwrap().em_cache);
        // Disco desligado: a cópia que já existe ainda serve; sem ela, diz que não encontra o bruto.
        let meta = fs::metadata(&bruto).unwrap();
        let mut desligado = b.clone();
        desligado.original.tamanho_bytes = meta.len();
        desligado.original.modificado_em = Some(chrono::DateTime::<chrono::Utc>::from(meta.modified().unwrap()).to_rfc3339());
        fs::remove_file(&bruto).unwrap();
        assert!(fazer(&cache, &desligado, &|_| {}).unwrap().em_cache);
        assert!(fazer(&pasta.join("outra"), &desligado, &|_| {}).unwrap_err().contains("não encontro o bruto"));
        assert!(!cache.join(format!("{}.parcial.mp4", Path::new(&c.caminho).file_stem().unwrap().to_string_lossy())).exists());
        fs::remove_dir_all(&pasta).unwrap();
    }

    /// A cor do visor tem de ser a do vídeo exportado: a mesma cor lisa em S-Log3 pelos dois filtros.
    #[test]
    fn cor_igual_a_do_exportar() {
        if ferramentas::versao("ffmpeg").is_err() {
            eprintln!("sem ffmpeg: teste saltado");
            return;
        }
        let pasta = std::env::temp_dir().join(format!("hn-copias-cor-{}", std::process::id()));
        fs::create_dir_all(&pasta).unwrap();
        fs::write(pasta.join("sgamut3cine.cube"), cor::lut_cube(Some("s-gamut3.cine"), 33)).unwrap();
        let ponto = |vf: &str| -> Vec<u8> {
            // Y=420, U=430, V=640 em 10 bits: um tom de pele quente em S-Log3.
            let entrada = "color=c=black:s=1920x1080:d=0.04,format=yuv422p10le,geq=lum=420:cb=430:cr=640";
            let r = ferramentas::comando("ffmpeg")
                .current_dir(&pasta)
                .args(["-v", "error", "-f", "lavfi", "-i", entrada, "-vf", vf, "-frames:v", "1", "-f", "rawvideo", "-"])
                .output()
                .unwrap();
            assert!(r.status.success(), "{}", String::from_utf8_lossy(&r.stderr));
            let n = r.stdout.len() * 2 / 3; // plano Y de um 4:2:0
            vec![r.stdout[n / 2], r.stdout[n + n / 8], r.stdout[n + n / 4 + n / 8]]
        };
        let visor = ponto(&filtro(Some("s-log3"), Some("s-gamut3.cine")));
        let exportar = ponto(
            "scale=in_color_matrix=bt709:in_range=tv,format=gbrp16le,lut3d=file=sgamut3cine.cube:interp=tetrahedral,\
             scale=1280:720:out_color_matrix=bt709:out_range=tv,format=yuv420p",
        );
        let _ = fs::remove_dir_all(&pasta);
        for (v, e) in visor.iter().zip(&exportar) {
            assert!(v.abs_diff(*e) <= 1, "visor {visor:?} · exportar {exportar:?}");
        }
        assert!(visor[2] > 135, "a cor perdeu-se: {visor:?}");
    }

    #[test]
    fn imagem_chave_frequente() {
        let a = args_codificador("libx264", 12);
        assert!(a.windows(2).any(|w| w[0] == "-g" && w[1] == "12"));
        assert!(args_codificador("h264_mf", 15).contains(&"15".to_string()));
    }
}
