//! Cópias leves dos brutos para o visor do Corte (F4).
//!
//! O WebView2 lê H.264 8 bits 4:2:0; os brutos das Sony vêm muitas vezes em XAVC (H.264 4:2:2 10 bits) ou
//! XAVC HS (HEVC), que o WebView2 pode não abrir. Por isso o visor toca uma cópia leve feita pelo ffmpeg:
//! - H.264 8 bits 4:2:0, ~720 px no lado menor, imagem-chave a cada ~0,5 s (saltar depressa), som AAC estéreo;
//! - S-Log3 já convertido para Rec.709 com a LUT da F1 (`cor::lut_cube`), como no exportar;
//! - guardada na cache da app (`<cache>/copias/<chave>.mp4`), com a chave feita do caminho, tamanho e data do
//!   original: se o original mudar, faz-se outra; escrita em `.parcial.mp4` e renomeada no fim.
//! Os originais nunca se tocam (só se lêem).

use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{Emitter, Manager};

use super::{arquivo, cor, exportar, ferramentas, pesado, placa, receita, sitios};
use crate::projecto::{Bruto, Projecto};

/// Lado menor da cópia, em píxeis.
pub const LADO_MENOR: u32 = 720;
/// Imagens-chave por segundo (aprox.): `-g` = fps / 2.
const CHAVES_POR_SEGUNDO: f64 = 2.0;
/// Quanto disco podem ocupar as cópias (a ~3 Mbit/s, 20 GB dão umas 15 horas de brutos).
pub const TECTO_DA_CACHE: u64 = 20_000_000_000;
/// Um `.parcial.mp4` parado há mais do que isto ficou de um fecho a meio: já ninguém o está a escrever.
const PARCIAL_ABANDONADO: Duration = Duration::from_secs(10 * 60);
const FIM_PARCIAL: &str = ".parcial.mp4";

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
    /// Só num bruto comprido: o que já se pode ver enquanto a cópia não acaba.
    partes: Vec<Parte>,
}

/// Um bocado já pronto de uma cópia que ainda se está a fazer. Tempos no bruto.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Parte {
    pub inicio_ms: i64,
    pub fim_ms: i64,
    pub caminho: String,
}

/// A partir daqui a cópia vai deixando bocados para se ver logo; mais curto, acaba num instante.
const COMPRIDO_MS: i64 = 4 * 60_000;
const PARTE_S: u32 = 30;
const PASTA_DAS_PARTES: &str = "partes-";

/// Os bocados prontos, pela lista que o ffmpeg vai escrevendo (`nome,início,fim` em segundos). A última linha pode estar a
/// meio. Cada bocado começa numa imagem-chave; a lista conta mais um nada, que é o atraso do codificador: tira-se.
fn partes(pasta: &Path, chave_s: f64) -> Vec<Parte> {
    let texto = fs::read_to_string(pasta.join("lista.csv")).unwrap_or_default();
    let certo = |s: f64| (((s / chave_s + 1e-3).floor() * chave_s) * 1000.0).round() as i64;
    let mut v: Vec<Parte> = Vec::new();
    for l in texto.split_inclusive('\n').filter(|l| l.ends_with('\n')) {
        let mut c = l.trim().split(',');
        let (Some(nome), Some(Ok(a)), Some(Ok(b))) = (c.next(), c.next().map(str::parse::<f64>), c.next().map(str::parse::<f64>)) else { continue };
        v.push(Parte { inicio_ms: certo(a), fim_ms: certo(b), caminho: pasta.join(nome).display().to_string() });
    }
    v
}

/// Tira os bocados de cópias que já ninguém está a fazer (com a cópia inteira pronta já não servem).
fn arrumar_partes(pasta_cache: &Path) {
    for e in fs::read_dir(pasta_cache).into_iter().flatten().flatten() {
        let nome = e.file_name().to_string_lossy().into_owned();
        let Some(k) = nome.strip_prefix(PASTA_DAS_PARTES) else { continue };
        let t = tranca(k);
        let livre = t.try_lock();
        if livre.is_ok() {
            let _ = fs::remove_dir_all(e.path()); // no Windows, um bocado aberto no visor fica para a próxima
        }
    }
}

/// FNV-1a de 64 bits: estável entre versões do Rust (o `DefaultHasher` não promete isso).
pub(crate) fn fnv1a(texto: &str) -> u64 {
    fnv1a_bytes(texto.as_bytes())
}
pub(crate) fn fnv1a_bytes(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in bytes {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    h
}

/// Chave da cópia: caminho + tamanho + data de modificação do original + o que muda a imagem (curva, gamut).
pub fn chave(caminho: &str, tamanho: u64, modificado_s: u64, curva: Option<&str>, gamut: Option<&str>) -> String {
    let base = format!(
        "v5|{caminho}|{tamanho}|{modificado_s}|{}|{}|{LADO_MENOR}",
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

/// Tamanho e data (s) de um ficheiro. Com o disco desligado valem os que o projecto guardou: a cópia que já existir
/// ainda serve. O terceiro valor diz se o ficheiro está lá.
fn tamanho_e_data(caminho: &Path, guardado: (u64, u64)) -> (u64, u64, bool) {
    match fs::metadata(caminho) {
        Ok(m) => {
            let s = m.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
            (m.len(), s, true)
        }
        Err(_) => (guardado.0, guardado.1, false),
    }
}

/// Curva e gamut que mudam a imagem. Só o S-Log3 a muda: escolher «Rec.709» num bruto por saber não obriga a
/// refazer a cópia.
fn cor_do_bruto(b: &Bruto) -> (Option<&str>, Option<&str>) {
    let curva = b.media.cor.curva.as_deref().filter(|c| *c == "s-log3");
    (curva, curva.and(b.media.cor.gamut.as_deref()))
}

/// O tamanho e a data (s) de um bruto, sem ir ao disco dele. Num ficheiro que mudou de disco, a data é a do que se achou: é com ela que as cópias
/// dele se fizeram.
fn guardados(b: &Bruto) -> (u64, u64) {
    let data = sitios::data_de(&b.original.caminho, b.original.tamanho_bytes);
    (b.original.tamanho_bytes, data.unwrap_or_else(|| segundos_de(b.original.modificado_em.as_deref())))
}

/// Chave da cópia de um bruto, e se o original está no disco. A ler da cópia comprimida, a chave é a do original
/// guardado no projecto: no caminho dele pode estar outro vídeo.
pub(crate) fn chave_do_bruto(b: &Bruto) -> (String, bool) {
    let guardado = guardados(b);
    let (tamanho, modificado, no_disco) = match arquivo::fonte(b) {
        Ok(arquivo::Fonte::Original(f)) => tamanho_e_data(&f, guardado),
        _ => (guardado.0, guardado.1, false),
    };
    let (curva, gamut) = cor_do_bruto(b);
    (chave(&b.original.caminho, tamanho, modificado, curva, gamut), no_disco)
}

/// O nome (sem «.mp4») da cópia leve. A conversão do S-Log3 conta à parte da chave: quando muda, refaz-se a cópia, e não o que se tirou do bruto e
/// não depende dela (as camadas, o som).
fn nome(b: &Bruto) -> String {
    com_a_cor(b, chave_do_bruto(b).0)
}
fn com_a_cor(b: &Bruto, k: String) -> String {
    if cor_do_bruto(b).0.is_some() { format!("{k}-cor{}", cor::VERSAO) } else { k }
}

/// Os nomes que servem, por ordem. Com o disco desligado não há de onde fazer outra: vale a da conversão de antes.
fn nomes_que_servem(b: &Bruto) -> Vec<String> {
    let mut v = vec![nome(b)];
    if arquivo::fonte(b).is_err() {
        v.push(chave_do_bruto(b).0);
    }
    v.dedup();
    v.into_iter().map(|n| format!("{n}.mp4")).collect()
}

/// Faz (ou reaproveita) a cópia leve de um bruto. `progresso` recebe 0..1.
pub fn fazer(pasta_cache: &Path, b: &Bruto, progresso: &dyn Fn(f64)) -> Result<CopiaLeve, String> {
    fazer_mostrando(pasta_cache, b, &|f, _| progresso(f))
}

/// O mesmo, e `progresso` recebe também os bocados que já se podem ver (só num bruto comprido).
fn fazer_mostrando(pasta_cache: &Path, b: &Bruto, progresso: &dyn Fn(f64, Vec<Parte>)) -> Result<CopiaLeve, String> {
    let (curva, gamut) = cor_do_bruto(b);
    let k = nome(b);
    let final_ = pasta_cache.join(format!("{k}.mp4"));

    let pronta = || {
        ja_feita(pasta_cache, b).map(|c| {
            marcar_uso(&c);
            CopiaLeve { bruto_id: b.id.clone(), caminho: c.display().to_string(), em_cache: true, demorou_ms: 0 }
        })
    };
    if let Some(c) = pronta() {
        return Ok(c); // não espera pela vez para uma que já existe
    }
    // Primeiro a vez, depois a tranca (ver `pesado`).
    let vez = pesado::vez("Cópia leve para o visor", &b.nome, pesado::Peso::Normal, None).ok_or("cancelada")?;
    let t = tranca(&k);
    let _guarda = t.lock().unwrap();
    if let Some(c) = pronta() {
        return Ok(c);
    }
    // O original ou, sem ele, a cópia comprimida (a mesma regra do exportar).
    let original = arquivo::fonte(b)?.caminho();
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
    let nome_das_partes = format!("{PASTA_DAS_PARTES}{k}");
    let pasta_das_partes = pasta_cache.join(&nome_das_partes);
    // Um gravador de som não tem imagem: a cópia é só o som, e faz-se depressa.
    let so_som = !crate::camaras::tem_imagem(b) && crate::camaras::de_som(b);
    let comprido = b.media.duracao_ms >= COMPRIDO_MS && !so_som;

    let copiar = || placa::com_volta(std::slice::from_ref(&original), "", |leitores| {
        vez.nota(&placa::quem_le(leitores, &original));
        if comprido {
            let _ = fs::remove_dir_all(&pasta_das_partes);
            fs::create_dir_all(&pasta_das_partes).map_err(|e| format!("não consegui criar a cache: {e}"))?;
        }
        let mut c = ferramentas::comando("ffmpeg");
        // Corre dentro da cache: a LUT vai por nome relativo (evita escapar caminhos do Windows no filtro).
        c.current_dir(pasta_cache).args(["-hide_banner", "-nostats", "-y", "-progress", "pipe:1"]);
        c.args(leitores[0].iter().flat_map(|l| &l.args)).arg("-i").arg(&original);
        if so_som {
            c.args(["-map", "0:a:0", "-c:a", "aac", "-b:a", "128k", "-ac", "2", "-ar", "48000", "-movflags", "+faststart"]).arg(&parcial);
        } else {
        c.args(["-map", "0:v:0", "-map", "0:a:0?", "-vf"]);
        c.arg(format!("{}{},{}", if curva.is_some() { cor::codigos_do_log(b.media.bits) } else { "" }, filtro(curva, gamut), cor::ETIQUETAS_709));
        c.args(args_codificador(exportar::codificador(), gop));
        c.args(["-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-color_range", "tv"]);
        c.args(["-c:a", "aac", "-b:a", "128k", "-ac", "2", "-ar", "48000"]);
        if comprido {
            // Codifica-se uma vez e escreve-se em dois sítios: a cópia, igual à de sempre, e bocados para ver já.
            let p = &nome_das_partes;
            c.args(["-flags", "+global_header", "-f", "tee"]).arg(format!(
                "[f=mp4:movflags=+faststart]{k}{FIM_PARCIAL}|[f=segment:segment_format=mp4:segment_format_options=movflags=+faststart:segment_time={PARTE_S}:reset_timestamps=1:segment_list={p}/lista.csv:segment_list_type=csv]{p}/%05d.mp4"
            ));
        } else {
            c.args(["-movflags", "+faststart"]).arg(&parcial);
        }
        }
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
                    let f = (us / 1000.0 / duracao).clamp(0.0, 1.0);
                    vez.andar(f);
                    progresso(f, if comprido { partes(&pasta_das_partes, gop as f64 / fps) } else { vec![] });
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
        let mbps = fs::metadata(&original).map_or(0.0, |m| m.len() as f64 * 8e-6) / inicio.elapsed().as_secs_f64().max(0.001);
        vez.nota(&format!("{}, gravado: {}, bruto a {mbps:.0} Mbps", placa::como_se_leu(leitores), placa::nome_do_codificador(exportar::codificador())));
        Ok(receita::falhou_a_ler(&erros).is_some())
    });
    // Se a rede falhou a meio, a cópia ficava cortada para sempre: faz-se outra vez. Se falhar no mesmo sítio, é do disco, e serve até aí.
    if copiar()? {
        copiar()?;
    }
    fs::rename(&parcial, &final_).map_err(|e| format!("não consegui guardar a cópia: {e}"))?;
    progresso(1.0, vec![]);
    Ok(CopiaLeve {
        bruto_id: b.id.clone(),
        caminho: final_.display().to_string(),
        em_cache: false,
        demorou_ms: inicio.elapsed().as_millis() as u64,
    })
}

/// A cópia deste bruto, se já estiver feita (olhos: as imagens pequenas da lista não obrigam a fazê-la).
pub fn ja_feita(pasta_cache: &Path, b: &Bruto) -> Option<PathBuf> {
    nomes_que_servem(b).into_iter().map(|n| pasta_cache.join(n)).find(|c| c.is_file())
}

/// Já se sabe que este bruto não se encontra: há cópia dele? Não volta a perguntar ao disco, que pode levar muitos segundos a dizer que não está.
pub(super) fn ha_do_que_falta(pasta_cache: &Path, b: &Bruto) -> bool {
    let ((tamanho, data), (curva, gamut)) = (guardados(b), cor_do_bruto(b));
    let k = chave(&b.original.caminho, tamanho, data, curva, gamut);
    [com_a_cor(b, k.clone()), k].iter().any(|n| pasta_cache.join(format!("{n}.mp4")).is_file())
}

/// Um ficheiro .mp4 da pasta das cópias (nunca pastas nem atalhos).
struct Ficheiro {
    nome: String,
    caminho: PathBuf,
    bytes: u64,
    /// Última vez que serviu: a data do ficheiro, que `marcar_uso` actualiza.
    usado: SystemTime,
}

fn ficheiros(pasta_cache: &Path) -> Vec<Ficheiro> {
    let Ok(lista) = fs::read_dir(pasta_cache) else { return Vec::new() };
    lista
        .flatten()
        .filter_map(|e| {
            let nome = e.file_name().into_string().ok().filter(|n| n.ends_with(".mp4"))?;
            let m = fs::symlink_metadata(e.path()).ok().filter(|m| m.is_file())?;
            Some(Ficheiro { nome, caminho: e.path(), bytes: m.len(), usado: m.modified().unwrap_or(UNIX_EPOCH) })
        })
        .collect()
}

/// Tamanho da cache, com as partes guardadas das exportações, e número de cópias prontas.
pub fn medir(pasta_cache: &Path) -> (u64, usize) {
    let f = ficheiros(pasta_cache);
    let exportadas = fs::read_dir(pasta_cache.join(super::blocos::PASTA)).into_iter().flatten().flatten().flat_map(|e| ficheiros(&e.path())).map(|x| x.bytes);
    (f.iter().map(|x| x.bytes).chain(exportadas).sum(), f.iter().filter(|x| !x.nome.ends_with(FIM_PARCIAL)).count())
}

/// Dá a cópia por usada agora. Falhar não faz mal: só fica com a data antiga.
pub(crate) fn marcar_uso(ficheiro: &Path) {
    if let Ok(f) = fs::OpenOptions::new().append(true).open(ficheiro) {
        let _ = f.set_modified(SystemTime::now());
    }
}

/// Nomes das cópias que este projecto usa: as dos brutos e a da música (mesma fórmula de `musica.rs`).
pub fn nomes_do_projecto(p: &Projecto) -> HashSet<String> {
    let brutos = p.brutos.iter().flat_map(nomes_que_servem);
    let musicas = p.linha_do_tempo.faixas.iter().filter_map(|f| f.musica.as_ref()).map(|m| {
        let (tamanho, modificado, _) = tamanho_e_data(&sitios::deste_som(&m.caminho, m.duracao_ms), (0, 0));
        format!("musica-{}.mp4", chave(&m.caminho, tamanho, modificado, None, None))
    });
    brutos.chain(musicas).chain(super::sons::nome_da_pista(p)).collect()
}

#[derive(Debug, Default, Serialize, PartialEq)]
pub struct Arrumacao {
    pub apagadas: usize,
    pub libertados: u64,
}

/// Mantém a cache abaixo de `tecto`: apaga primeiro as cópias usadas há mais tempo, nunca uma de `em_uso` (mesmo que
/// sozinhas passem do tecto) nem uma que se esteja a fazer. Tira também os parciais abandonados. Só mexe em
/// ficheiros .mp4 directamente dentro da pasta da cache.
pub fn arrumar(pasta_cache: &Path, tecto: u64, em_uso: &HashSet<String>, agora: SystemTime) -> Arrumacao {
    let mut feito = Arrumacao::default();
    let mut apagar = |f: &Ficheiro| {
        // Com a tranca da chave: se alguém a tiver, a cópia está a ser feita ou entregue agora.
        let t = tranca(f.nome.trim_end_matches(".mp4").trim_end_matches(".parcial"));
        let livre = t.try_lock();
        if livre.is_err() || fs::remove_file(&f.caminho).is_err() {
            return false; // no Windows, um ficheiro aberto não se deixa apagar: fica para a próxima
        }
        let _ = fs::remove_file(f.caminho.with_extension("txt")); // o que o ffmpeg disse de um que se leu mal
        feito.apagadas += 1;
        feito.libertados += f.bytes;
        true
    };
    let (parciais, mut prontas): (Vec<_>, Vec<_>) =
        ficheiros(pasta_cache).into_iter().partition(|f| f.nome.ends_with(FIM_PARCIAL));
    let mut total: u64 = prontas.iter().map(|f| f.bytes).sum();
    for f in &parciais {
        let abandonado = agora.duration_since(f.usado).is_ok_and(|d| d > PARCIAL_ABANDONADO);
        if !abandonado || !apagar(f) {
            total += f.bytes;
        }
    }
    prontas.sort_by_key(|f| f.usado);
    for f in &prontas {
        if total <= tecto {
            break;
        }
        if !em_uso.contains(&f.nome) && apagar(f) {
            total -= f.bytes;
        }
    }
    feito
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
        fazer_mostrando(&pasta_cache, &bruto, &|f, partes| {
            let _ = emissor.emit("copia-progresso", Progresso { bruto_id: id.clone(), fraccao: f, partes });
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

/// Depois de as cópias de um projecto estarem prontas: dá-as por usadas e arruma a cache (ver `arrumar`).
#[tauri::command]
pub async fn corte_copias_arrumar(app: tauri::AppHandle, projecto: Projecto) -> Result<Arrumacao, String> {
    let p = pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let em_uso = nomes_do_projecto(&projecto);
        em_uso.iter().for_each(|n| marcar_uso(&p.join(n)));
        arrumar_partes(&p);
        super::comandos::sem_exportar(|| super::blocos::arrumar(&p.join(super::blocos::PASTA), None, SystemTime::now()));
        arrumar(&p, TECTO_DA_CACHE, &em_uso, SystemTime::now())
    })
    .await
    .map_err(|e| e.to_string())
}

/// Apaga as cópias leves (só a cache; os originais não se tocam). Devolve os bytes libertados.
#[tauri::command]
pub fn corte_copias_limpar(app: tauri::AppHandle) -> Result<u64, String> {
    let p = pasta(&app)?;
    // As partes do vídeo que está a exportar também estão aqui.
    super::comandos::sem_exportar(|| {
        let (bytes, _) = medir(&p);
        if p.is_dir() {
            fs::remove_dir_all(&p).map_err(|e| format!("não consegui limpar a cache: {e}"))?;
        }
        Ok(bytes)
    })
    .unwrap_or_else(|| Err("está um vídeo a exportar: espera que acabe, ou cancela-o".into()))
}

#[cfg(test)]
mod testes {
    use super::*;

    /// Num bruto comprido vêem-se bocados antes do fim, encostados e no sítio certo; a cópia fica igual e eles saem.
    #[test]
    fn um_bruto_comprido_ve_se_antes_de_acabar() {
        let raiz = std::env::temp_dir().join(format!("hn-partes-{}", crate::projecto::novo_id()));
        fs::create_dir_all(&raiz).unwrap();
        let f = raiz.join("comprido.mp4");
        // Cada segundo tem o seu tom de cinzento, para se saber que instante se está a ver.
        let ok = std::process::Command::new("ffmpeg")
            .args(["-v", "error", "-f", "lavfi", "-i", "color=c=black:s=64x64:r=25:d=250,geq=lum='16+2*mod(floor(T)\\,100)':cb=128:cr=128", "-f", "lavfi", "-i", "sine=f=300:d=250"])
            .args(["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"]).arg(&f).status();
        if !matches!(ok, Ok(s) if s.success()) {
            eprintln!("sem ffmpeg/libx264: ignorado");
            return;
        }
        let mut b = crate::corte::importar::importar_um(&f).unwrap();
        b.media.cor.curva = Some("rec709".into());
        let vistas = std::cell::RefCell::new(Vec::<Parte>::new());
        let cache = raiz.join("copias");
        let c = fazer_mostrando(&cache, &b, &|_, p| {
            if p.len() > vistas.borrow().len() {
                *vistas.borrow_mut() = p;
            }
        }).unwrap();
        let v = vistas.into_inner();
        assert!(v.len() >= 2, "{v:?}");
        assert_eq!(v[0].inicio_ms, 0);
        assert!(v.windows(2).all(|w| w[0].fim_ms == w[1].inicio_ms), "{v:?}");
        let cinzento = |f: &str, s: f64| {
            let o = std::process::Command::new("ffmpeg").args(["-v", "error", "-ss", &format!("{s:.3}"), "-i", f, "-frames:v", "1", "-pix_fmt", "gray", "-f", "rawvideo", "-"]).output().unwrap();
            o.stdout[2000]
        };
        let meio = v[1].inicio_ms as f64 / 1000.0 + 5.3;
        assert!(cinzento(&v[1].caminho, 5.3).abs_diff(cinzento(&c.caminho, meio)) <= 1, "o bocado está noutro instante");
        assert!((crate::corte::sondar::sondar(Path::new(&c.caminho)).unwrap().duracao_ms - 250_000).abs() < 100);
        arrumar_partes(&cache);
        assert_eq!(fs::read_dir(&cache).unwrap().count(), 1, "só fica a cópia");
        fs::remove_dir_all(raiz).unwrap();
    }

    #[test]
    fn chave_muda_com_o_original() {
        let a = chave("E:/C0001.MP4", 100, 1, Some("s-log3"), None);
        assert_eq!(a, chave("E:/C0001.MP4", 100, 1, Some("s-log3"), None));
        assert_ne!(a, chave("E:/C0001.MP4", 101, 1, Some("s-log3"), None));
        assert_ne!(a, chave("E:/C0001.MP4", 100, 2, Some("s-log3"), None));
        assert_ne!(a, chave("E:/C0001.MP4", 100, 1, Some("rec709"), None));
        assert_eq!(a.len(), 16);
    }

    /// A conversão do S-Log3 mudou: a cópia de antes só serve enquanto não houver de onde fazer outra, e o que não depende da cor fica.
    #[test]
    fn com_o_disco_desligado_serve_a_copia_da_conversao_de_antes() {
        let pasta = std::env::temp_dir().join(format!("hn-cor-de-antes-{}", crate::projecto::novo_id()));
        fs::create_dir_all(&pasta).unwrap();
        let original = pasta.join("C0001.MP4");
        let mut b: Bruto = serde_json::from_value(serde_json::json!({
            "id": "b", "nome": "C0001.MP4", "original": { "caminho": original, "tamanho_bytes": 3, "modificado_em": "2026-12-01T10:00:00Z" },
            "media": { "duracao_ms": 1000, "largura": 1920, "altura": 1080, "cor": { "curva": "s-log3", "gamut": "s-gamut3.cine", "fonte": "xml-sony" } }
        }))
        .unwrap();
        let de_antes = pasta.join(format!("{}.mp4", chave_do_bruto(&b).0));
        fs::write(&de_antes, "x").unwrap();
        assert_eq!(ja_feita(&pasta, &b), Some(de_antes.clone()));
        assert_eq!(fazer(&pasta, &b, &|_| {}).unwrap().caminho, de_antes.display().to_string());
        let mut p = crate::projecto::novo("x", None);
        p.brutos = vec![b.clone()];
        assert!(nomes_do_projecto(&p).contains(de_antes.file_name().unwrap().to_str().unwrap()), "e a arrumação não a leva");
        let nova = pasta.join(format!("{}.mp4", nome(&b)));
        fs::write(&nova, "x").unwrap();
        assert_eq!(ja_feita(&pasta, &b), Some(nova));
        // Ligado o disco, só serve a nova.
        fs::write(&original, "abc").unwrap();
        fs::write(pasta.join(format!("{}.mp4", chave_do_bruto(&b).0)), "x").unwrap();
        assert_eq!(ja_feita(&pasta, &b), None);
        b.media.cor.curva = Some("rec709".into());
        assert_eq!(nome(&b), chave_do_bruto(&b).0, "as outras cópias ficam as que estavam");
        fs::remove_dir_all(&pasta).unwrap();
    }

    fn ficheiro(pasta: &Path, nome: &str, bytes: usize, idade_min: u64, agora: SystemTime) {
        let f = fs::File::create(pasta.join(nome)).unwrap();
        f.set_len(bytes as u64).unwrap();
        f.set_modified(agora - Duration::from_secs(idade_min * 60)).unwrap();
    }

    fn nomes(pasta: &Path) -> Vec<String> {
        let mut v: Vec<String> = fs::read_dir(pasta).unwrap().flatten().map(|e| e.file_name().into_string().unwrap()).collect();
        v.sort();
        v
    }

    #[test]
    fn arrumar_apaga_as_mais_antigas_e_poupa_as_do_projecto() {
        let raiz = std::env::temp_dir().join(format!("hn-tecto-{}", std::process::id()));
        let _ = fs::remove_dir_all(&raiz);
        let pasta = raiz.join("copias");
        fs::create_dir_all(pasta.join("pasta.mp4")).unwrap();
        let agora = SystemTime::now();
        ficheiro(&raiz, "original.mp4", 500, 9999, agora); // fora da cache
        ficheiro(&pasta, "em-uso.mp4", 100, 900, agora); // a mais antiga, mas o projecto usa-a
        ficheiro(&pasta, "velha.mp4", 100, 800, agora);
        ficheiro(&pasta, "a-fazer-se.mp4", 100, 700, agora);
        ficheiro(&pasta, "musica-velha.mp4", 100, 600, agora);
        ficheiro(&pasta, "nova.mp4", 100, 5, agora);
        ficheiro(&pasta, "x.parcial.mp4", 100, 30, agora); // de um fecho a meio
        ficheiro(&pasta, "y.parcial.mp4", 100, 1, agora); // a fazer-se agora
        ficheiro(&pasta, "sgamut3.cube", 100, 9999, agora);
        let em_uso = HashSet::from(["em-uso.mp4".to_string()]);
        let t = tranca("a-fazer-se");
        let guarda = t.lock().unwrap();

        // Abaixo do tecto só sai o parcial abandonado.
        assert_eq!(arrumar(&pasta, 10_000, &em_uso, agora), Arrumacao { apagadas: 1, libertados: 100 });
        // 600 bytes para 400: saem a velha e a música velha (a que está a ser feita salta-se).
        assert_eq!(arrumar(&pasta, 400, &em_uso, agora), Arrumacao { apagadas: 2, libertados: 200 });
        assert_eq!(nomes(&pasta), ["a-fazer-se.mp4", "em-uso.mp4", "nova.mp4", "pasta.mp4", "sgamut3.cube", "y.parcial.mp4"]);
        drop(guarda);
        // Nem com tecto zero se apaga o que o projecto usa, o que se está a fazer, nem nada fora da cache.
        arrumar(&pasta, 0, &em_uso, agora);
        assert_eq!(nomes(&pasta), ["em-uso.mp4", "pasta.mp4", "sgamut3.cube", "y.parcial.mp4"]);
        assert!(raiz.join("original.mp4").is_file());

        // Usar uma cópia fá-la passar para o fim da fila.
        ficheiro(&pasta, "b.mp4", 100, 50, agora);
        marcar_uso(&pasta.join("em-uso.mp4"));
        arrumar(&pasta, 200, &HashSet::new(), agora);
        assert_eq!(nomes(&pasta), ["em-uso.mp4", "pasta.mp4", "sgamut3.cube", "y.parcial.mp4"]);
        fs::remove_dir_all(&raiz).unwrap();
    }

    /// O nome que se protege tem de ser o do ficheiro que `musica.rs` (F2) faz.
    #[test]
    fn protege_a_copia_da_musica_do_projecto() {
        if ferramentas::versao("ffmpeg").is_err() {
            eprintln!("sem ffmpeg: teste saltado");
            return;
        }
        let pasta = std::env::temp_dir().join(format!("hn-tecto-musica-{}", std::process::id()));
        let _ = fs::remove_dir_all(&pasta);
        fs::create_dir_all(&pasta).unwrap();
        let som = pasta.join("m.wav");
        assert!(ferramentas::comando("ffmpeg")
            .args(["-v", "error", "-y", "-f", "lavfi", "-i", "sine=duration=2"])
            .arg(&som)
            .status()
            .unwrap()
            .success());
        let mut p = crate::projecto::novo("música", None);
        super::super::musica::definir(&mut p, Some(super::super::musica::ler(&som).unwrap()));
        let v = p.linha_do_tempo.faixas.iter_mut().find(|f| f.tipo == crate::projecto::TipoFaixa::Video).unwrap();
        v.clips = vec![serde_json::from_value(serde_json::json!({
            "id": "c", "bruto_id": "b", "entrada_ms": 0, "saida_ms": 2000, "posicao_ms": 0, "velocidade": 1.0
        }))
        .unwrap()];
        let cache = pasta.join("copias");
        super::super::musica::para_o_visor(&cache, &p).unwrap().expect("cópia da música");
        let feitos: Vec<String> = nomes(&cache).into_iter().filter(|n| n.ends_with(".mp4")).collect();
        assert_eq!(feitos.len(), 1, "{feitos:?}");
        assert!(nomes_do_projecto(&p).contains(&feitos[0]), "{feitos:?}");
        fs::remove_dir_all(&pasta).unwrap();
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
            "original": { "caminho": bruto.display().to_string(), "tamanho_bytes": 0 },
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
        assert_eq!(exportar::etiquetas_de_cor(Path::new(&c.caminho)), "tv,bt709,bt709,bt709", "sem etiquetas o visor adivinha as cores");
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
