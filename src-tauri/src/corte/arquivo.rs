//! Cópias comprimidas dos brutos, para subirem ao Drive com a peça (decisão de 21/12/2026: os brutos pesam demais).
//!
//! - Só os brutos que estão na linha do tempo, **completos**, para se poder fazer outro corte mais tarde.
//! - Reduzidos só até onde o recorte do destino ainda chega à medida dele (um 4K deitado fica com 1920 de altura para
//!   um reels). Nunca se aumenta.
//! - Sempre em **10 bits**: um log em 8 bits parte-se em degraus quando se converte. Se o computador não tiver
//!   codificador de 10 bits, um bruto em log dá erro; os outros vão em 8 bits e o resultado di-lo.
//! - A cor **não se converte**: os códigos do log ficam como vieram e a curva continua em `bruto.media.cor`.
//! - As imagens guardam os tempos do original, para um corte cair no mesmo fotograma.
//!
//! Cada cópia é relida no fim (bits, medidas, duração, número de imagens) antes de ser aceite. Os originais só se lêem.

use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex, OnceLock};

use serde::Serialize;
use tauri::{Emitter, Manager};

use super::exportar::{codificador as codificador_h264, correr, Parcial};
use super::{pesado, placa, ferramentas, sondar};
use crate::projecto::{Bruto, Comprimido, Destino, Projecto, TipoFaixa};

/// Versão da receita: muda-se quando a cópia passa a sair diferente (as antigas deixam de se reaproveitar).
const RECEITA: &str = "a1";
/// HEVC em 10 bits pela placa gráfica; sem ela, por software (o x265 só existe em desenvolvimento, é GPL).
const DE_10_BITS: [&str; 5] = ["hevc_nvenc", "hevc_qsv", "hevc_amf", "libx265", "libsvtav1"];

/// De onde se lê um bruto neste momento.
#[derive(Debug, Clone, PartialEq)]
pub enum Fonte {
    Original(PathBuf),
    Copia(PathBuf),
}

impl Fonte {
    pub fn caminho(self) -> PathBuf {
        match self {
            Fonte::Original(c) | Fonte::Copia(c) => c,
        }
    }
}

/// Onde está o original neste computador: no sítio em que se achou, se mudou, ou no que o projecto diz. Quem lê um original pergunta aqui.
pub fn original(b: &Bruto) -> PathBuf {
    super::sitios::de(&b.original.caminho, b.original.tamanho_bytes).unwrap_or_else(|| PathBuf::from(&b.original.caminho))
}

/// O ficheiro no caminho do original é outro? As câmaras repetem os nomes (C0001…): com outro disco ligado na mesma
/// letra, o caminho existe e o vídeo é outro. Reconhece-se pelo tamanho.
fn trocado(b: &Bruto) -> bool {
    let guardado = b.original.tamanho_bytes;
    guardado > 0 && std::fs::metadata(original(b)).is_ok_and(|m| m.is_file() && m.len() != guardado)
}

/// A regra única para ler um bruto (visor, análise, exportação): o original, se estiver acessível; senão a cópia
/// comprimida. Decide-se de cada vez, por isso o original volta a usar-se mal o disco se ligue.
pub fn fonte(b: &Bruto) -> Result<Fonte, String> {
    let original = original(b);
    let copia = b.comprimido.as_ref().and_then(|c| c.caminho.as_ref()).map(PathBuf::from).filter(|c| c.is_file());
    match copia {
        Some(c) if !original.is_file() || trocado(b) => Ok(Fonte::Copia(c)),
        // Sem cópia, mostrar o outro era fazer o vídeo com o que não se escolheu.
        _ if trocado(b) => Err(format!("no sítio do bruto {} está outro vídeo com o mesmo nome ({}): liga o disco certo, ou procura-o numa pasta", b.nome, b.original.caminho)),
        _ if original.is_file() => Ok(Fonte::Original(original)),
        _ => Err(format!(
            "não encontro o bruto {} ({}){}",
            b.nome,
            b.original.caminho,
            b.original.disco.as_ref().map(|d| format!(" — liga o disco {d}")).unwrap_or_default()
        )),
    }
}

/// O que o ecrã diz de cada bruto.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct EstadoDaFonte {
    pub bruto_id: String,
    /// `original`, `copia` ou `nenhuma`.
    pub de: &'static str,
    /// No caminho do original está outro vídeo.
    pub trocado: bool,
    /// Está a usar-se a cópia e ela tem menos resolução do que o destino de agora pede.
    pub curta: bool,
}

pub fn estado_da_fonte(b: &Bruto, destino: &Destino) -> EstadoDaFonte {
    let de = match fonte(b) {
        Ok(Fonte::Original(_)) => "original",
        Ok(Fonte::Copia(_)) => "copia",
        Err(_) => "nenhuma",
    };
    let c = b.comprimido.as_ref();
    let curta = de == "copia" && medidas(b, destino).zip(c.and_then(|c| c.largura.zip(c.altura))).is_some_and(|(pede, tem)| tem.0 < pede.0 || tem.1 < pede.1);
    EstadoDaFonte { bruto_id: b.id.clone(), de, trocado: trocado(b), curta }
}

#[cfg(test)]
pub fn estado_das_fontes(p: &Projecto) -> Vec<EstadoDaFonte> {
    p.brutos.iter().map(|b| estado_da_fonte(b, &p.destino)).collect()
}

/// Os brutos que estão na linha do tempo, pela ordem em que aparecem no projecto.
pub fn brutos_usados(p: &Projecto) -> Vec<&Bruto> {
    let usados: std::collections::HashSet<String> = p
        .linha_do_tempo
        .faixas
        .iter()
        .filter(|f| f.tipo == TipoFaixa::Video)
        .flat_map(|f| &f.clips)
        // O ficheiro do som e, com várias câmaras, o da imagem que se vê.
        .flat_map(|c| [c.bruto_id.clone(), crate::camaras::imagem(p, c).bruto_id])
        .collect();
    p.brutos.iter().filter(|b| usados.contains(&b.id)).collect()
}

/// Medidas da cópia (já com a rotação aplicada, como o ffmpeg a entrega): o suficiente para encher o destino depois de
/// recortar, sem aumentar. Pares, como o 4:2:0 pede.
pub fn medidas(b: &Bruto, d: &Destino) -> Option<(u32, u32)> {
    let (l, a) = b.media.medidas()?;
    let escala = (d.largura as f64 / l as f64).max(d.altura as f64 / a as f64).min(1.0);
    let par = |v: u32| (((v as f64 * escala / 2.0) - 1e-6).ceil() as u32 * 2).max(2);
    Some((par(l), par(a)))
}

/// O bruto precisa mesmo de 10 bits? (log, ou uma curva que não se conhece)
fn exige_10_bits(b: &Bruto) -> bool {
    !matches!(b.media.cor.curva.as_deref(), Some("rec709" | "s-cinetone"))
}

/// Nome da cópia: o do bruto e uma chave do ficheiro original e das medidas. Não leva o caminho, para ser o mesmo se o
/// disco mudar de letra ou noutro computador.
pub fn nome_da_copia(b: &Bruto, (l, a): (u32, u32)) -> String {
    let o = &b.original;
    let base = format!("{RECEITA}|{}|{}|{}|{l}x{a}", b.nome, o.tamanho_bytes, o.modificado_em.as_deref().unwrap_or("-"));
    let limpo: String = Path::new(&b.nome)
        .file_stem()
        .map(|n| n.to_string_lossy().chars().map(|c| if c.is_alphanumeric() || "-_ ".contains(c) { c } else { '_' }).collect())
        .unwrap_or_else(|| "bruto".into());
    format!("{}-{:016x}.mp4", limpo.trim(), super::copias::fnv1a(&base))
}

/// Filtro: só reduzir. Nada de matriz nem de LUT; no log os códigos passam tal e qual (ver `exportar::grafo`, que os lê
/// sempre em gama legal).
fn filtro(b: &Bruto, (l, a): (u32, u32), pix_fmt: &str) -> String {
    let log = b.media.cor.curva.as_deref() == Some("s-log3");
    let (antes, gama) = if log { (super::cor::codigos_do_log(b.media.bits), ":in_range=tv") } else { ("", "") };
    format!("{antes}scale={l}:{a}:flags=lanczos:in_color_matrix=bt709:out_color_matrix=bt709{gama}:out_range=tv,setsar=1,format={pix_fmt}")
}

/// (argumentos, formato de imagem) de cada codificador. Qualidade constante com tecto: o log tem muito grão.
/// Medido a 22/12/2026 com um 4K artificial em gama de log e com grão, 4 núcleos, sem placa gráfica: o SVT-AV1 dá 70 a
/// 160 MB por minuto e demora ~4× a duração do bruto. As placas gráficas e os brutos reais estão por medir.
fn args_codificador(c: &str) -> (&'static [&'static str], &'static str) {
    match c {
        "hevc_nvenc" => (
            &["-c:v", "hevc_nvenc", "-profile:v", "main10", "-preset", "p5", "-rc", "vbr", "-cq", "22", "-b:v", "0", "-maxrate", "40M", "-bufsize", "80M", "-tag:v", "hvc1"],
            "p010le",
        ),
        "hevc_qsv" => (&["-c:v", "hevc_qsv", "-profile:v", "main10", "-preset", "medium", "-global_quality", "21", "-tag:v", "hvc1"], "p010le"),
        "hevc_amf" => (
            &["-c:v", "hevc_amf", "-profile:v", "main10", "-quality", "quality", "-rc", "vbr_peak", "-b:v", "20M", "-maxrate", "40M", "-tag:v", "hvc1"],
            "p010le",
        ),
        "libx265" => (&["-c:v", "libx265", "-preset", "fast", "-crf", "21", "-x265-params", "log-level=error", "-tag:v", "hvc1"], "yuv420p10le"),
        // 8 e não 10: nas versões novas o 10 é só para automatismos («pode deixar artefactos») e demora o mesmo.
        _ => (&["-c:v", "libsvtav1", "-preset", "8", "-crf", "27"], "yuv420p10le"),
    }
}

/// Os codificadores que dão mesmo 10 bits neste computador, por ordem. Experimenta-se cada um e lê-se o que saiu:
/// há placas que aceitam o pedido e devolvem 8.
pub fn codificadores_de_10_bits() -> &'static [&'static str] {
    static BONS: OnceLock<Vec<&'static str>> = OnceLock::new();
    BONS.get_or_init(|| {
        let pasta = std::env::temp_dir();
        super::placa::ordenar(&DE_10_BITS)
            .into_iter()
            .filter(|c| {
                let f = pasta.join(format!("hn-10bits-{c}-{}.mp4", std::process::id()));
                let (args, pix) = args_codificador(c);
                let ok = ferramentas::comando("ffmpeg")
                    .args(["-v", "error", "-nostdin", "-y", "-f", "lavfi", "-i", "testsrc2=s=1920x1080:r=25:d=0.2", "-vf", &format!("format={pix}")])
                    .args(args)
                    .arg(&f)
                    .output()
                    .is_ok_and(|r| r.status.success())
                    && sondar::sondar(&f).is_ok_and(|m| m.bits == Some(10));
                let _ = std::fs::remove_file(&f);
                ok
            })
            .collect()
    })
}

/// As linhas de erro que dizem a causa. As últimas do ffmpeg são sempre «Error opening output file…»: só servem se não
/// houver mais nenhuma. O SVT-AV1 escreve a configuração toda no mesmo sítio, que também não é a causa.
fn razao(erros: &str) -> String {
    let uteis = |vazias: bool| -> Vec<&str> {
        let v = erros.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with("Svt["));
        let mut v: Vec<&str> = v.filter(|l| vazias || !(l.starts_with("Error opening output") || l.starts_with("Conversion failed"))).collect();
        v.drain(..v.len().saturating_sub(2));
        v
    };
    let v = uteis(false);
    if v.is_empty() { uteis(true) } else { v }.join(" / ")
}

/// Número de imagens de um ficheiro (conta os pacotes: não descodifica, é rápido).
fn imagens(f: &Path) -> Option<u64> {
    let r = ferramentas::comando("ffprobe")
        .args(["-v", "error", "-select_streams", "v:0", "-count_packets", "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0"])
        .arg(f)
        .output()
        .ok()?;
    String::from_utf8_lossy(&r.stdout).trim().trim_end_matches(',').parse().ok()
}

/// A cópia está inteira e é o que se pediu?
fn conferir(copia: &Path, b: &Bruto, medidas: (u32, u32), bits: u32) -> Result<(), String> {
    let m = sondar::sondar(copia)?;
    if m.bits != Some(bits) {
        return Err(format!("saiu com {} bits em vez de {bits}", m.bits.unwrap_or(0)));
    }
    if (m.largura, m.altura) != (Some(medidas.0), Some(medidas.1)) {
        return Err(format!("saiu com {:?}×{:?} em vez de {}×{}", m.largura, m.altura, medidas.0, medidas.1));
    }
    if (m.duracao_ms - b.media.duracao_ms).abs() > 200 {
        return Err(format!("saiu com {} ms e o bruto tem {} ms", m.duracao_ms, b.media.duracao_ms));
    }
    if m.audio.is_some() != b.media.audio.is_some() {
        return Err("o som não ficou como no bruto".into());
    }
    let (de, para) = (imagens(&original(b)), imagens(copia));
    if de != para {
        return Err(format!("saiu com {para:?} imagens e o bruto tem {de:?}"));
    }
    Ok(())
}

fn comprimido(f: &Path, b: &Bruto) -> Result<Comprimido, String> {
    let m = sondar::sondar(f)?;
    let nome = f.file_name().map(|n| n.to_string_lossy().into_owned());
    // O id do Drive só vale para o mesmo ficheiro.
    let drive_id = b.comprimido.as_ref().filter(|c| c.nome == nome).and_then(|c| c.drive_id.clone());
    Ok(Comprimido {
        caminho: Some(f.to_string_lossy().into_owned()),
        nome,
        drive_id,
        largura: m.largura,
        altura: m.altura,
        tamanho_bytes: std::fs::metadata(f).ok().map(|x| x.len()),
        codec: m.codec_video,
        bits: m.bits,
    })
}

#[derive(Debug, Clone, Serialize)]
pub struct Copia {
    pub bruto_id: String,
    pub comprimido: Comprimido,
    /// Já existia, não foi preciso fazer.
    pub em_cache: bool,
    pub demorou_ms: u64,
}

/// Faz (ou reaproveita) a cópia comprimida de um bruto. `progresso` recebe 0..1.
pub fn fazer(pasta: &Path, b: &Bruto, d: &Destino, cancelar: &AtomicBool, progresso: &dyn Fn(f64)) -> Result<Copia, String> {
    let so_som = crate::camaras::de_som(b);
    let dim = if so_som { (0, 0) } else { medidas(b, d).ok_or("não se sabem as medidas deste bruto")? };
    let final_ = pasta.join(nome_da_copia(b, dim));
    if final_.is_file() {
        return Ok(Copia { bruto_id: b.id.clone(), comprimido: comprimido(&final_, b)?, em_cache: true, demorou_ms: 0 });
    }
    let original = &original(b);
    if trocado(b) {
        return Err(format!("o ficheiro que está em {} não é o bruto deste projecto (tem outro tamanho)", b.original.caminho));
    }
    if !original.is_file() {
        let disco = b.original.disco.as_ref().map(|d| format!(": liga o disco {d}")).unwrap_or_default();
        return Err(format!("não encontro o original ({}){disco}", b.original.caminho));
    }
    std::fs::create_dir_all(pasta).map_err(|e| format!("não consegui criar a pasta das cópias: {e}"))?;

    let vez = pesado::vez("Cópia para o Drive", &b.nome, pesado::Peso::Longo, Some(cancelar)).ok_or(super::exportar::CANCELADA)?;
    if so_som {
        let parcial = Parcial(final_.with_extension("parte.mp4"));
        let mut c = ferramentas::comando("ffmpeg");
        c.args(["-hide_banner", "-nostats", "-y", "-i"]).arg(original).args(["-map", "0:a:0", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart"]).arg(&parcial.0);
        let inicio = std::time::Instant::now();
        let (bem, erros) = correr(c, cancelar, &|_| {})?;
        if !bem {
            return Err(razao(&erros));
        }
        let m = sondar::sondar(&parcial.0)?;
        if m.audio.is_none() || (m.duracao_ms - b.media.duracao_ms).abs() > 200 {
            return Err("a cópia do som não ficou como o original".into());
        }
        std::fs::rename(&parcial.0, &final_).map_err(|e| format!("não consegui guardar a cópia: {e}"))?;
        progresso(1.0);
        return Ok(Copia { bruto_id: b.id.clone(), comprimido: comprimido(&final_, b)?, em_cache: false, demorou_ms: inicio.elapsed().as_millis() as u64 });
    }
    let mut tentativas: Vec<(&str, u32)> = codificadores_de_10_bits().iter().map(|c| (*c, 10)).collect();
    if !exige_10_bits(b) {
        tentativas.push((codificador_h264(), 8));
    }
    if tentativas.is_empty() {
        return Err("este computador não consegue gravar em 10 bits, e este bruto está em log: a cópia estragava a cor. O original fica como está".into());
    }
    let inicio = std::time::Instant::now();
    let duracao_ms = b.media.duracao_ms.max(1) as f64;
    let mut razoes = Vec::new();
    for (codec, bits) in tentativas {
        let parcial = Parcial(final_.with_extension("parte.mp4"));
        let fps = match (b.media.fps_num, b.media.fps_den) {
            (Some(n), Some(d)) if n > 0 && d > 0 => n as f64 / d as f64,
            _ => 25.0,
        };
        let gop = ((fps * 2.0).round() as u32).max(1).to_string();
        let r = placa::com_volta(&[original.to_path_buf()], super::exportar::CANCELADA, |leitores| {
            let mut c = ferramentas::comando("ffmpeg");
            c.args(["-hide_banner", "-nostats", "-y", "-progress", "pipe:1"]).args(leitores[0].iter().flat_map(|l| &l.args)).arg("-i").arg(original);
            c.args(["-map", "0:v:0", "-map", "0:a:0?"]);
            if bits == 10 {
                let (args, pix) = args_codificador(codec);
                c.args(["-vf", &filtro(b, dim, pix)]).args(args);
            } else {
                c.args(["-vf", &filtro(b, dim, "yuv420p")]).args(super::exportar::args_codificador(codec));
            }
            // Todas as imagens, cada uma no seu tempo: nem repetir nem saltar para acertar as imagens por segundo.
            c.args(["-g", &gop, "-fps_mode", "passthrough", "-enc_time_base:v", "demux"]); // «-1» deixou de existir no ffmpeg 8
            c.args(["-colorspace", "bt709", "-color_range", "tv", "-c:a", "aac", "-b:a", "256k"]);
            // A curva vai também escrita no ficheiro, para quem o encontrar no Drive sem o projecto.
            let cor = &b.media.cor;
            let nota = format!("HN Estudio; curva={}; gamut={}", cor.curva.as_deref().unwrap_or("?"), cor.gamut.as_deref().unwrap_or("?"));
            c.args(["-metadata", &format!("comment={nota}"), "-movflags", "+faststart"]).arg(&parcial.0);
            let (bem, erros) = correr(c, cancelar, &|l| {
                if let Some(us) = l.strip_prefix("out_time_us=").and_then(|v| v.parse::<f64>().ok()) {
                    let f = (us / 1000.0 / duracao_ms).clamp(0.0, 1.0);
                    vez.andar(f);
                    progresso(f);
                }
            })?;
            if !bem {
                return Err(razao(&erros));
            }
            conferir(&parcial.0, b, dim, bits)?;
            vez.nota(&format!("{}, gravado: {}", placa::como_se_leu(leitores), placa::nome_do_codificador(codec)));
            Ok(())
        });
        match r {
            Ok(()) => {
                std::fs::rename(&parcial.0, &final_).map_err(|e| format!("não consegui guardar a cópia: {e}"))?;
                progresso(1.0);
                return Ok(Copia {
                    bruto_id: b.id.clone(),
                    comprimido: comprimido(&final_, b)?,
                    em_cache: false,
                    demorou_ms: inicio.elapsed().as_millis() as u64,
                });
            }
            Err(e) if e == super::exportar::CANCELADA => return Err(e),
            Err(e) => razoes.push(format!("{codec}: {e}")),
        }
    }
    Err(format!("não consegui fazer a cópia ({})", razoes.join("; ")))
}

#[derive(Debug, Clone, Serialize)]
pub struct Falha {
    pub bruto_id: String,
    pub nome: String,
    pub mensagem: String,
}

#[derive(Debug, Default, Serialize)]
pub struct Resultado {
    pub copias: Vec<Copia>,
    /// Os brutos que não deram; os outros ficam feitos na mesma.
    pub erros: Vec<Falha>,
}

/// Todas as cópias de um projecto, uma de cada vez. `progresso(nome, i, n, fraccao)`. Cancelar deixa as já feitas.
pub fn fazer_todas(pasta: &Path, p: &Projecto, cancelar: &AtomicBool, progresso: &dyn Fn(&Bruto, usize, usize, f64)) -> Result<Resultado, String> {
    let usados = brutos_usados(p);
    if usados.is_empty() {
        return Err("a linha do tempo está vazia: só sobem os brutos que lá estão".into());
    }
    let mut r = Resultado::default();
    for (i, b) in usados.iter().enumerate() {
        progresso(b, i + 1, usados.len(), 0.0);
        match fazer(pasta, b, &p.destino, cancelar, &|f| progresso(b, i + 1, usados.len(), f)) {
            Ok(c) => r.copias.push(c),
            Err(e) if e == super::exportar::CANCELADA => return Err("cópias canceladas: as que já estavam prontas ficam".into()),
            Err(e) => r.erros.push(Falha { bruto_id: b.id.clone(), nome: b.nome.clone(), mensagem: e }),
        }
    }
    Ok(r)
}

/// Pasta das cópias neste computador. Fora da cache (o Windows pode limpá-la) e fora dos Documentos (o OneDrive subia-as).
pub fn pasta(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("brutos-comprimidos"))
}

#[derive(Clone, Serialize)]
struct Progresso {
    bruto_id: String,
    nome: String,
    numero: usize,
    total: usize,
    fraccao: f64,
}

static A_CORRER: Mutex<Option<Arc<AtomicBool>>> = Mutex::new(None);

/// Faz as cópias comprimidas dos brutos da linha do tempo. Evento `arquivo-progresso`. O ecrã grava cada `comprimido`.
#[tauri::command]
pub async fn arquivo_fazer(app: tauri::AppHandle, projecto: Projecto) -> Result<Resultado, String> {
    let pasta = pasta(&app)?;
    let cancelar = Arc::new(AtomicBool::new(false));
    {
        let mut a = A_CORRER.lock().unwrap();
        if a.is_some() {
            return Err("já se estão a fazer cópias: espera que acabem ou cancela".into());
        }
        *a = Some(cancelar.clone());
    }
    let r = tauri::async_runtime::spawn_blocking(move || {
        fazer_todas(&pasta, &projecto, &cancelar, &|b, numero, total, fraccao| {
            let _ = app.emit("arquivo-progresso", Progresso { bruto_id: b.id.clone(), nome: b.nome.clone(), numero, total, fraccao });
        })
    })
    .await;
    *A_CORRER.lock().unwrap() = None;
    r.map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn arquivo_cancelar() {
    if let Some(c) = A_CORRER.lock().unwrap().as_ref() {
        c.store(true, std::sync::atomic::Ordering::Relaxed);
    }
}

/// Onde ficam as cópias neste computador (é também para onde se descarregam as do Drive).
#[tauri::command]
pub fn arquivo_pasta(app: tauri::AppHandle) -> Result<String, String> {
    let p = pasta(&app)?;
    std::fs::create_dir_all(&p).map_err(|e| format!("não consegui criar a pasta das cópias: {e}"))?;
    Ok(p.to_string_lossy().into_owned())
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::projecto::{novo, Clip, Cor, Media, Original};
    use std::process::Command;

    fn bruto(l: u32, a: u32, curva: &str) -> Bruto {
        Bruto {
            id: "b".into(),
            nome: "C0012.MP4".into(),
            original: Original { caminho: "/x/C0012.MP4".into(), disco: None, tamanho_bytes: 10, modificado_em: None, resumo: None },
            comprimido: None,
            media: Media {
                duracao_ms: 1000,
                largura: Some(l),
                altura: Some(a),
                cor: Cor { curva: Some(curva.into()), gamut: Some("s-gamut3.cine".into()), fonte: None },
                ..Default::default()
            },
            claquete: None,
            ruido_da_sala: None,
        }
    }

    #[test]
    fn medidas_chegam_ao_destino_sem_aumentar() {
        let d = novo("t", None).destino; // 1080×1920
        assert_eq!(medidas(&bruto(3840, 2160, "s-log3"), &d), Some((3414, 1920)), "deitado: a altura chega ao destino");
        assert_eq!(medidas(&bruto(2160, 3840, "s-log3"), &d), Some((1080, 1920)));
        assert_eq!(medidas(&bruto(1920, 1080, "s-log3"), &d), Some((1920, 1080)), "nunca aumenta");
        let mut deitado = bruto(3840, 2160, "s-log3");
        deitado.media.rotacao = -90;
        assert_eq!(medidas(&deitado, &d), Some((1080, 1920)), "filmado ao alto com rotação");
        assert_eq!(medidas(&bruto(0, 0, "s-log3"), &d), None);
    }

    #[test]
    fn nome_nao_depende_do_caminho() {
        let a = bruto(3840, 2160, "s-log3");
        let mut b = a.clone();
        b.original.caminho = "F:/outro/C0012.MP4".into();
        assert_eq!(nome_da_copia(&a, (3414, 1920)), nome_da_copia(&b, (3414, 1920)));
        assert_ne!(nome_da_copia(&a, (3414, 1920)), nome_da_copia(&a, (1080, 1920)));
        b.original.tamanho_bytes = 11;
        assert_ne!(nome_da_copia(&a, (3414, 1920)), nome_da_copia(&b, (3414, 1920)), "outro ficheiro com o mesmo nome");
        assert!(nome_da_copia(&a, (2, 2)).starts_with("C0012-"));
    }

    fn ffmpeg(args: &[&str]) -> String {
        let r = Command::new("ffmpeg").args(["-hide_banner", "-nostats", "-y"]).args(args).output().unwrap();
        let t = String::from_utf8_lossy(&r.stderr).into_owned();
        assert!(r.status.success(), "{t}");
        t
    }

    /// Bruto «log» 10 bits 4:2:2 deitado, com som, imagens por segundo dadas e movimento em todas as imagens.
    fn gerar(pasta: &Path, taxa: &str, curva: &str) -> Bruto {
        std::fs::create_dir_all(pasta).unwrap();
        let f = pasta.join("C0012.MP4");
        ffmpeg(&["-f", "lavfi", "-i", &format!("testsrc2=s=1920x1080:r={taxa}:d=3"), "-f", "lavfi", "-i", "sine=f=300:d=3:r=48000",
                 "-c:v", "libx264", "-preset", "ultrafast", "-crf", "10", "-pix_fmt", "yuv422p10le", "-c:a", "aac", f.to_str().unwrap()]);
        let mut b = bruto(0, 0, curva);
        let cor = b.media.cor.clone();
        b.media = sondar::sondar(&f).unwrap();
        b.media.cor = cor;
        b.original.caminho = f.to_string_lossy().into();
        b.original.tamanho_bytes = std::fs::metadata(&f).unwrap().len();
        b
    }

    /// PSNR médio e mínimo entre dois vídeos, imagem a imagem.
    fn psnr(a: &Path, b: &Path) -> (f64, f64) {
        let t = ffmpeg(&["-i", a.to_str().unwrap(), "-i", b.to_str().unwrap(), "-lavfi", "[0:v][1:v]psnr", "-f", "null", "-"]);
        let l = t.lines().rev().find(|l| l.contains("average:")).unwrap();
        let v = |c: &str| l.split(c).nth(1).unwrap().split_whitespace().next().unwrap().parse::<f64>().unwrap_or(99.0);
        (v("average:"), v("min:"))
    }

    /// O que interessa: o vídeo exportado a partir da cópia é o mesmo, imagem a imagem, que o exportado do original.
    #[test]
    fn exportar_da_copia_da_as_mesmas_imagens_que_do_original() {
        if codificadores_de_10_bits().is_empty() {
            eprintln!("sem codificador de 10 bits: ignorado");
            return;
        }
        for taxa in ["25", "30000/1001"] {
            let pasta = std::env::temp_dir().join(format!("hn-arquivo-{}", crate::projecto::novo_id()));
            let mut p = novo("t", None);
            p.brutos.push(gerar(&pasta, taxa, "s-log3"));
            p.destino.fps = 25.0;
            (p.destino.largura, p.destino.altura) = (404, 720);
            let clip = |id: &str, i, f, pos| Clip { id: id.into(), bruto_id: "b".into(), entrada_ms: i, saida_ms: f, posicao_ms: pos, velocidade: 1.0, cor: None, camara: None, por_cima: None };
            p.linha_do_tempo.faixas[0].clips = vec![clip("1", 240, 960, 0), clip("2", 1517, 2483, 720)];
            let nao = AtomicBool::new(false);
            let exporta = |p: &Projecto, n: &str| {
                let f = pasta.join(n);
                super::super::exportar::exportar(p, &f, &pasta.join("tmp"), None, &nao, &|_| {}).unwrap();
                f
            };
            let do_original = exporta(&p, "original.mp4");

            let r = fazer_todas(&pasta.join("copias"), &p, &nao, &|_, _, _, _| {}).unwrap();
            assert!(r.erros.is_empty(), "{:?}", r.erros);
            let c = &r.copias[0].comprimido;
            assert_eq!((c.bits, c.altura), (Some(10), Some(720)));
            assert!(!r.copias[0].em_cache && c.drive_id.is_none());
            // Outra vez: reaproveita, e guarda o id do Drive se for o mesmo ficheiro.
            p.brutos[0].comprimido = Some(Comprimido { drive_id: Some("id".into()), ..c.clone() });
            let r2 = fazer_todas(&pasta.join("copias"), &p, &nao, &|_, _, _, _| {}).unwrap();
            assert!(r2.copias[0].em_cache);
            assert_eq!(r2.copias[0].comprimido.drive_id.as_deref(), Some("id"));

            // Sem o original (disco desligado), exporta-se da cópia.
            std::fs::rename(&p.brutos[0].original.caminho, pasta.join("guardado.MP4")).unwrap();
            let da_copia = exporta(&p, "copia.mp4");
            // O visor também vive da cópia, com a mesma cor (a LUT aplica-se na mesma).
            let v = super::super::copias::fazer(&pasta.join("visor"), &p.brutos[0], &|_| {}).unwrap();
            let v_o = {
                let mut b = p.brutos[0].clone();
                b.original.caminho = pasta.join("guardado.MP4").to_string_lossy().into();
                super::super::copias::fazer(&pasta.join("visor"), &b, &|_| {}).unwrap()
            };
            assert_ne!(v.caminho, v_o.caminho);
            let (m, pior_v) = psnr(Path::new(&v.caminho), Path::new(&v_o.caminho));
            assert!(pior_v > 28.0, "visor da cópia e do original: PSNR médio {m}, pior {pior_v}");
            let (media, pior) = psnr(&do_original, &da_copia);
            assert_eq!(imagens(&do_original), imagens(&da_copia));
            // Uma imagem ao lado neste vídeo dá ~20 dB.
            assert!(pior > 31.0 && media - pior < 3.0, "taxa {taxa}: PSNR médio {media}, pior {pior}");
            std::fs::remove_dir_all(pasta).unwrap();
        }
    }

    #[test]
    fn original_primeiro_copia_se_faltar_ou_se_for_outro_ficheiro() {
        let pasta = std::env::temp_dir().join(format!("hn-fonte-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let (o, c) = (pasta.join("C0012.MP4"), pasta.join("copia.mp4"));
        std::fs::write(&o, "0123456789").unwrap(); // 10 bytes, como o projecto diz
        std::fs::write(&c, "copia").unwrap();
        let mut b = bruto(3840, 2160, "s-log3");
        b.original.caminho = o.to_string_lossy().into();
        let mut p = novo("t", None);
        let estado = |p: &mut Projecto, b: &Bruto| {
            p.brutos = vec![b.clone()];
            let e = estado_das_fontes(p).remove(0);
            (e.de, e.trocado, e.curta)
        };
        assert_eq!(estado(&mut p, &b), ("original", false, false));
        b.comprimido = Some(Comprimido { caminho: Some(c.to_string_lossy().into()), largura: Some(3414), altura: Some(1920), ..Default::default() });
        assert_eq!(fonte(&b), Ok(Fonte::Original(o.clone())), "com os dois, o original");
        // Outro disco na mesma letra, com outro C0012.
        std::fs::write(&o, "outro video qualquer").unwrap();
        assert_eq!(fonte(&b), Ok(Fonte::Copia(c.clone())));
        assert_eq!(estado(&mut p, &b), ("copia", true, false));
        // Disco desligado; e com um destino maior do que a cópia.
        std::fs::remove_file(&o).unwrap();
        assert_eq!(estado(&mut p, &b), ("copia", false, false));
        (p.destino.largura, p.destino.altura) = (3840, 2160);
        assert_eq!(estado(&mut p, &b), ("copia", false, true));
        // O disco voltou.
        std::fs::write(&o, "0123456789").unwrap();
        assert_eq!(fonte(&b), Ok(Fonte::Original(o.clone())));
        std::fs::remove_file(&o).unwrap();
        std::fs::remove_file(&c).unwrap();
        assert!(fonte(&b).unwrap_err().contains("não encontro o bruto C0012.MP4"));
        assert_eq!(estado(&mut p, &b).0, "nenhuma");
        std::fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn o_erro_mostrado_e_a_causa() {
        let e = "Svt[info]: x\n[vost#0:0/libsvtav1 @ 0x1] Invalid time base: -1\nError opening output file a.mp4.\nError opening output files: Invalid argument\n";
        assert_eq!(razao(e), "[vost#0:0/libsvtav1 @ 0x1] Invalid time base: -1");
        assert_eq!(razao("Error opening output files: Invalid argument\n"), "Error opening output files: Invalid argument");
    }

    #[test]
    fn cancelar_nao_deixa_nada_a_meio_e_falta_do_original_explica() {
        let pasta = std::env::temp_dir().join(format!("hn-arquivo-{}", crate::projecto::novo_id()));
        let mut p = novo("t", None);
        p.brutos.push(gerar(&pasta, "25", "rec709"));
        assert!(fazer_todas(&pasta, &p, &AtomicBool::new(false), &|_, _, _, _| {}).unwrap_err().contains("vazia"));
        p.linha_do_tempo.faixas[0].clips =
            vec![Clip { id: "1".into(), bruto_id: "b".into(), entrada_ms: 0, saida_ms: 1000, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }];
        let copias = pasta.join("copias");
        assert!(fazer_todas(&copias, &p, &AtomicBool::new(true), &|_, _, _, _| {}).unwrap_err().contains("canceladas"));
        assert_eq!(std::fs::read_dir(&copias).unwrap().count(), 0, "ficou um ficheiro a meio");
        p.brutos[0].original.caminho = "/nao/existe.mp4".into();
        let r = fazer_todas(&copias, &p, &AtomicBool::new(false), &|_, _, _, _| {}).unwrap();
        assert!(r.copias.is_empty() && r.erros[0].mensagem.contains("não encontro o original"));
        std::fs::remove_dir_all(pasta).unwrap();
    }
}
