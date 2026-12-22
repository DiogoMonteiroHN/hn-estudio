//! O desenho de som do vídeo: o que se acrescenta à voz e à música para os cortes não se ouvirem como cortes.
//!
//! - **Ambiente**: a sala de cada plano prolonga-se um pouco por baixo do seguinte, e a do seguinte entra antes dele. Só se
//!   usa som do bruto onde se sabe que não há palavras: nunca volta ao vídeo uma palavra que se cortou.
//! - **Transições**: os sons de `sons.rs`, no sítio de cada uma, que descem quando alguém fala.
//!
//! São faixas à parte, do tamanho do vídeo. O ambiente junta-se ao som da câmara antes de se medir o volume; os sons das
//! transições depois dele, porque já vêm feitos para o volume final. O visor toca as duas num ficheiro só.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;

use super::encaixe::{encostar, protegido};
use super::sons::{self, amostras, Amostra, Passagem, Pedaco, TAXA};
use crate::corte::{copias, exportar, ferramentas, legendas, musica, som};
use crate::projecto::{Bruto, Clip, Projecto};

/// Quanto a sala se prolonga para cada lado do corte. Menos do que isto não chega a coser nada.
const CAUDA_MS: i64 = 240;
const CAUDA_MINIMA_MS: i64 = 40;
/// Força da cauda no próprio corte (−3 dB): duas salas parecidas ficam ao mesmo nível dos dois lados, sem subir de mais.
const NO_CORTE: f32 = std::f32::consts::FRAC_1_SQRT_2;

/// Um bocado de som de um bruto a tocar por baixo do plano do lado.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Cauda {
    pub bruto_id: String,
    /// No bruto.
    pub de_ms: i64,
    pub ate_ms: i64,
    /// Onde começa na linha do tempo.
    pub posicao_ms: i64,
    /// Depois do corte (apaga-se) ou antes dele (nasce).
    pub apaga: bool,
}

/// As caudas de cada corte. Sem o bruto ouvido não se sabe onde há palavras: aí não há cauda.
pub fn caudas(p: &Projecto, clips: &[Clip]) -> Vec<Cauda> {
    if !p.som.ambiente {
        return vec![];
    }
    let mut clips = clips.to_vec();
    encostar(&mut clips);
    let bruto = |c: &Clip| p.brutos.iter().find(|b| b.id == c.bruto_id).filter(|b| b.media.audio.is_some() && (c.velocidade - 1.0).abs() < 1e-6);
    let mut v = Vec::new();
    for par in clips.windows(2) {
        let (a, b) = (&par[0], &par[1]);
        // O mesmo bruto a continuar não é um corte.
        if a.bruto_id == b.bruto_id && (b.entrada_ms - a.saida_ms).abs() <= 1 {
            continue;
        }
        let corte = b.posicao_ms;
        if let Some(x) = bruto(a) {
            let pr = protegido(p, x);
            let ate = pr.folga(a.saida_ms).1.min(a.saida_ms + CAUDA_MS.min(b.duracao_ms() / 2)).min(x.media.duracao_ms);
            if !pr.por_ouvir && ate - a.saida_ms >= CAUDA_MINIMA_MS {
                v.push(Cauda { bruto_id: x.id.clone(), de_ms: a.saida_ms, ate_ms: ate, posicao_ms: corte, apaga: true });
            }
        }
        if let Some(x) = bruto(b) {
            let pr = protegido(p, x);
            let de = pr.folga(b.entrada_ms).0.max(b.entrada_ms - CAUDA_MS.min(a.duracao_ms() / 2)).max(0);
            if !pr.por_ouvir && b.entrada_ms - de >= CAUDA_MINIMA_MS {
                v.push(Cauda { bruto_id: x.id.clone(), de_ms: de, ate_ms: b.entrada_ms, posicao_ms: corte - (b.entrada_ms - de), apaga: false });
            }
        }
    }
    v
}

/// As transições com som. (O modelo delas é da frente «imagem».)
pub fn passagens(_p: &Projecto, _clips: &[Clip]) -> Vec<Passagem> {
    vec![]
}

fn ler_trecho(f: &Path, de_ms: i64, ate_ms: i64) -> Result<Vec<Amostra>, String> {
    let seg = |ms: i64| format!("{:.3}", ms as f64 / 1000.0);
    let r = ferramentas::comando("ffmpeg")
        .args(["-v", "error", "-nostdin", "-ss", &seg(de_ms), "-t", &seg(ate_ms - de_ms), "-i"])
        .arg(f)
        .args(["-map", "0:a:0", "-ac", "2", "-ar", "48000", "-f", "f32le", "-"])
        .output()
        .map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    if !r.status.success() {
        return Err(format!("não consegui ler o som para ligar os planos: {}", String::from_utf8_lossy(&r.stderr).trim()));
    }
    let x = |b: &[u8]| f32::from_le_bytes([b[0], b[1], b[2], b[3]]);
    Ok(r.stdout.chunks_exact(8).map(|b| [x(&b[..4]), x(&b[4..])]).collect())
}

/// O som das caudas, a nascer e a apagar-se. `som_de` diz de que ficheiro se lê cada bruto (o tratado, se o houver).
fn pedacos_das_caudas(v: &[Cauda], som_de: &dyn Fn(&str) -> Option<PathBuf>, cancelar: &AtomicBool) -> Result<Vec<Pedaco>, String> {
    let mut r = Vec::new();
    for c in v {
        if cancelar.load(Ordering::Relaxed) {
            return Err(exportar::CANCELADA.into());
        }
        let Some(f) = som_de(&c.bruto_id) else { continue };
        let mut s = ler_trecho(&f, c.de_ms, c.ate_ms)?;
        s.truncate(amostras(c.ate_ms - c.de_ms) as usize);
        let n = s.len().max(1) as f32;
        for (i, x) in s.iter_mut().enumerate() {
            let t = i as f32 / n;
            let g = (if c.apaga { 1.0 - t } else { t } * std::f32::consts::FRAC_PI_2).sin() * NO_CORTE;
            *x = x.map(|y| y * g);
        }
        r.push(Pedaco { inicio: amostras(c.posicao_ms), som: s });
    }
    Ok(r)
}

/// Escreve uma faixa com o tamanho do vídeo, aos bocados: numa aula de uma hora não cabia toda na memória.
fn gravar(pedacos: &[Pedaco], total_ms: i64, saida: &Path, formato: &[&str], cancelar: &AtomicBool) -> Result<(), String> {
    if let Some(d) = saida.parent() {
        std::fs::create_dir_all(d).map_err(|e| format!("não consegui criar a cache: {e}"))?;
    }
    let extensao = saida.extension().unwrap_or_default().to_string_lossy();
    let parcial = exportar::Parcial(saida.with_extension(format!("parcial.{extensao}")));
    let mut filho = ferramentas::comando("ffmpeg")
        .args(["-v", "error", "-y", "-f", "f32le", "-ar", "48000", "-ac", "2", "-i", "pipe:0"])
        .args(formato)
        .arg(&parcial.0)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    let total = amostras(total_ms);
    let mut tubo = filho.stdin.take().ok_or("o ffmpeg não aceitou o som")?;
    let mut de = 0i64;
    let mut escreveu = Ok(());
    while de < total && escreveu.is_ok() {
        if cancelar.load(Ordering::Relaxed) {
            let _ = filho.kill();
            let _ = filho.wait();
            return Err(exportar::CANCELADA.into());
        }
        let ate = (de + TAXA as i64).min(total);
        let mut bloco = vec![[0f32; 2]; (ate - de) as usize];
        for p in pedacos.iter().filter(|p| p.inicio < ate && p.inicio + p.som.len() as i64 > de) {
            for x in de.max(p.inicio)..ate.min(p.inicio + p.som.len() as i64) {
                let (b, s) = (&mut bloco[(x - de) as usize], p.som[(x - p.inicio) as usize]);
                *b = [b[0] + s[0], b[1] + s[1]];
            }
        }
        let bytes: Vec<u8> = bloco.iter().flatten().flat_map(|x| x.to_le_bytes()).collect();
        escreveu = tubo.write_all(&bytes);
        de = ate;
    }
    drop(tubo);
    let bem = filho.wait().map_err(|e| e.to_string())?.success();
    if !bem || escreveu.is_err() {
        return Err("não consegui preparar o som dos cortes".into());
    }
    std::fs::rename(&parcial.0, saida).map_err(|e| format!("não consegui guardar o som dos cortes: {e}"))
}

const SEM_PERDAS: [&str; 4] = ["-c:a", "flac", "-sample_fmt", "s32"];
const PARA_O_VISOR: [&str; 6] = ["-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart"];

fn sons_das_passagens(p: &Projecto, clips: &[Clip], total_ms: i64) -> Vec<Pedaco> {
    let mut v: Vec<Pedaco> = passagens(p, clips).iter().flat_map(sons::da_passagem).collect();
    if !v.is_empty() {
        sons::debaixo_da_fala(&mut v, &musica::trechos_de_fala(&legendas::palavras_na_linha_do_tempo(p), total_ms));
    }
    v
}

/// As faixas para a exportação, escritas em `pasta`: o ambiente e os sons das transições. `None` = não há nada a juntar.
pub struct Faixas {
    pub ambiente: Option<PathBuf>,
    pub sons: Option<PathBuf>,
}

pub fn para_exportar(p: &Projecto, clips: &[Clip], total_ms: i64, pasta: &Path, som_de: &dyn Fn(&str) -> Option<PathBuf>, cancelar: &AtomicBool) -> Result<Faixas, String> {
    let fazer = |v: Vec<Pedaco>, nome: &str| -> Result<Option<PathBuf>, String> {
        if v.is_empty() {
            return Ok(None);
        }
        let f = pasta.join(nome);
        gravar(&v, total_ms, &f, &SEM_PERDAS, cancelar).map(|_| Some(f))
    };
    Ok(Faixas {
        ambiente: fazer(pedacos_das_caudas(&caudas(p, clips), som_de, cancelar)?, "ambiente.flac")?,
        sons: fazer(sons_das_passagens(p, clips, total_ms), "transicoes.flac")?,
    })
}

/// Junta a faixa da entrada `k` ao som que vem de trás no grafo. Têm as duas a duração do vídeo. `longest`
/// porque o ffmpeg 6.1 perde o fim com `first` (o 9.1, do instalador, não: medido a 22/12/2026).
pub fn juntar(k: usize, nome: &str) -> String {
    format!("anull[{nome}_a];[{nome}_a][{k}:a]amix=inputs=2:duration=longest:normalize=0,")
}

/// O ficheiro que o visor toca por cima do som dos brutos. `null` = nada a juntar.
fn para_o_visor(pasta: &Path, p: &Projecto) -> Result<Option<PathBuf>, String> {
    let clips = exportar::clips_de_video(p);
    let total: i64 = clips.iter().map(|c| c.duracao_ms()).sum();
    let (caudas, passagens) = (caudas(p, &clips), passagens(p, &clips));
    if total <= 0 || (caudas.is_empty() && passagens.is_empty()) {
        return Ok(None);
    }
    let nao = AtomicBool::new(false);
    let bruto = |id: &str| p.brutos.iter().find(|b| b.id == id);
    let mut fontes: std::collections::BTreeMap<String, PathBuf> = Default::default();
    for c in &caudas {
        if let (false, Some(b)) = (fontes.contains_key(&c.bruto_id), bruto(&c.bruto_id)) {
            fontes.insert(c.bruto_id.clone(), som_do_bruto(pasta, b, p, &nao)?);
        }
    }
    // O visor toca a câmara como foi gravada: os sons das transições é que se acertam à voz dela.
    let ganho = if passagens.is_empty() { 0.0 } else { musica::volume_no_visor(pasta, p)? - musica::REFERENCIA_LUFS };
    let chave = serde_json::json!([1, total, caudas, fontes, format!("{passagens:?}"), (ganho * 10.0).round(), legendas::palavras_na_linha_do_tempo(p).len()]).to_string();
    let f = pasta.join(format!("cortes-{:016x}.mp4", copias::fnv1a(&chave)));
    static TRANCA: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guarda = TRANCA.lock().unwrap_or_else(|e| e.into_inner());
    if f.is_file() {
        copias::marcar_uso(&f);
        return Ok(Some(f));
    }
    let mut v = sons_das_passagens(p, &clips, total);
    let g = 10f64.powf(ganho / 20.0) as f32;
    v.iter_mut().flat_map(|x| &mut x.som).flatten().for_each(|x| *x *= g);
    v.extend(pedacos_das_caudas(&caudas, &|id| fontes.get(id).cloned(), &nao)?);
    gravar(&v, total, &f, &PARA_O_VISOR, &nao)?;
    Ok(Some(f))
}

/// O som de um bruto que se ouve no visor: o tratado, se o houver; senão o da cópia leve.
fn som_do_bruto(pasta: &Path, b: &Bruto, p: &Projecto, cancelar: &AtomicBool) -> Result<PathBuf, String> {
    match som::tratado(pasta, b, &p.som, cancelar)? {
        Some(f) => Ok(f),
        None => Ok(copias::fazer(pasta, b, &|_| {})?.caminho.into()),
    }
}

#[tauri::command]
pub async fn desenho_no_visor(app: tauri::AppHandle, projecto: Projecto) -> Result<Option<String>, String> {
    let pasta = copias::pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || Ok(para_o_visor(&pasta, &projecto)?.map(|f| f.to_string_lossy().into_owned()))).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
#[path = "desenho_testes.rs"]
mod testes;
