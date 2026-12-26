//! O desenho de som do vídeo: o que se acrescenta à voz e à música para os cortes não se ouvirem como cortes.
//!
//! - **Ambiente**: a sala de cada plano prolonga-se um pouco por baixo do seguinte, e a do seguinte entra antes dele. Só se
//!   usa som do bruto onde se sabe que não há palavras: nunca volta ao vídeo uma palavra que se cortou.
//! - **Transições**: os sons de `sons.rs`, no sítio de cada uma, que descem quando alguém fala.
//! - **Momentos**: num vídeo de publicidade, a luz a acender, a gama a entrar e o logótipo (`momentos.rs`).
//!
//! São faixas à parte, do tamanho do vídeo. O ambiente junta-se ao som da câmara antes de se medir o volume; os sons das
//! transições depois dele, porque já vêm feitos para o volume final. O visor toca as duas num ficheiro só.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;

use super::encaixe::{encostar, protegido};
use super::momentos::{self, Plano};
use super::sons::{self, amostras, Amostra, Passagem, Pedaco, TAXA};
use crate::corte::receita::Falhas;
use crate::corte::{copias, exportar, ferramentas, legendas, musica, som, sons as soltos};
use crate::imagem::transicoes::{janelas, Codigo};
use crate::motion;
use crate::projecto::{Bruto, Clip, Projecto, SomDaTransicao};

/// Quanto a sala se prolonga para cada lado do corte. Menos do que isto não chega a coser nada.
const CAUDA_MS: i64 = 240;
const CAUDA_MINIMA_MS: i64 = 40;
/// Força da cauda no próprio corte (−3 dB): duas salas parecidas ficam ao mesmo nível dos dois lados, sem subir de mais.
const NO_CORTE: f32 = std::f32::consts::FRAC_1_SQRT_2;

/// Limites do volume de uma transição, dB.
const VOLUME: (f64, f64) = (-24.0, 6.0);
/// O silêncio antes do corte: quanto desce, em quanto tempo cala e em quanto volta.
const SILENCIO_DB: f64 = -30.0;
const CALAR_S: f64 = 0.03;
const VOLTAR_S: f64 = 0.005;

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
    // O que está por cima de quem fala não parte o som dele.
    let mut clips = crate::ia::por_cima::levantar(clips, |_| true).0;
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

/// Onde alguém fala no vídeo (ms): a voz dos brutos, as vozes postas por cima, e os planos ainda por ouvir, onde pode haver.
pub(super) fn onde_se_fala(p: &Projecto, clips: &[Clip], total_ms: i64) -> Vec<(i64, i64)> {
    // Quem fala nos planos cala-se com eles: a folga à volta da última palavra não entra pelo cartão da marca.
    let dos_planos: i64 = clips.iter().map(|c| c.duracao_ms()).sum();
    let mut v = musica::trechos_de_fala(&legendas::palavras_na_linha_do_tempo(p), total_ms.min(dos_planos));
    v.extend(soltos::vozes(p));
    let mut t = 0;
    for c in clips {
        let dura = c.duracao_ms();
        if p.brutos.iter().find(|b| b.id == c.bruto_id).is_some_and(|b| protegido(p, b).por_ouvir) {
            v.push((t, t + dura));
        }
        t += dura;
    }
    v
}

/// O volume que o Davi deu a um som, dentro dos limites.
pub(super) fn volume_do_som(som: &SomDaTransicao) -> f32 {
    if som.volume_db.is_finite() { som.volume_db.clamp(VOLUME.0, VOLUME.1) as f32 } else { 0.0 }
}

/// As transições com som, pelas janelas que saem mesmo (`imagem::transicoes`). Não se cala nada em cima de uma palavra.
fn passagens(p: &Projecto, fala: &[(i64, i64)]) -> Vec<Passagem> {
    janelas(p)
        .iter()
        .filter_map(|j| {
            let som = &p.imagem.transicoes.iter().find(|t| t.clip_id == j.clip_id)?.som;
            if !som.ligado {
                return None;
            }
            let (mistura, agudeza, silencio) = sons::receita(j.codigo);
            let corte = j.corte_ms.round() as i64;
            let calado = silencio > 0 && !fala.iter().any(|(i, f)| *i < corte && *f > corte - silencio);
            let anda = matches!(j.codigo, Codigo::Movimento | Codigo::Luz);
            Some(Passagem {
                corte_ms: corte,
                antes_ms: (j.corte_ms - j.inicio_ms).round() as i64,
                depois_ms: (j.fim_ms - j.corte_ms).round() as i64,
                lado: if anda { j.direcao.to_radians().cos() as f32 } else { 0.0 },
                agudeza,
                silencio_ms: if calado { silencio } else { 0 },
                mistura: mistura.com_volume(volume_do_som(som)),
            })
        })
        .collect()
}

/// De quando a quando se cala tudo, para o corte que vem a seguir se sentir.
fn silencios(v: &[Passagem]) -> Vec<(i64, i64)> {
    v.iter().filter(|p| p.silencio_ms > 0).map(|p| (p.corte_ms - p.silencio_ms, p.corte_ms)).collect()
}

/// O mesmo no grafo da exportação. Os tempos são os do visor (ecras/ritmo/desenhoNoVisor.ts).
fn calar(v: &[(i64, i64)]) -> String {
    if v.is_empty() {
        return String::new();
    }
    let x = v.iter().fold("0".to_string(), |x, (i, f)| {
        format!("max({x},clip(min((t-{:.3})/{CALAR_S},({:.3}-t)/{VOLTAR_S}),0,1))", *i as f64 / 1000.0, *f as f64 / 1000.0)
    });
    // Aos bocados de 5 ms: o volume muda uma vez por bocado, e com os de 20 ms o silêncio saía torto.
    format!("asetnsamples=n=240:p=0,volume='pow(10,{SILENCIO_DB}/20*{x})':eval=frame,")
}

fn seg(ms: i64) -> String {
    format!("{:.3}", ms as f64 / 1000.0)
}

fn ler_trecho(f: &Path, de_ms: i64, ate_ms: i64, falhas: &Falhas) -> Result<Vec<Amostra>, String> {
    descodificar(f, &["-ss", &seg(de_ms), "-t", &seg(ate_ms - de_ms)], "anull", falhas)
}

fn descodificar(f: &Path, antes: &[&str], filtro: &str, falhas: &Falhas) -> Result<Vec<Amostra>, String> {
    let r = ferramentas::comando("ffmpeg")
        .args(["-v", "error", "-nostdin"])
        .args(antes)
        .arg("-i")
        .arg(f)
        .args(["-map", "0:a:0", "-af", filtro, "-ac", "2", "-ar", "48000", "-f", "f32le", "-"])
        .output()
        .map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    if !r.status.success() {
        return Err(format!("não consegui ler o som deste vídeo: {}", String::from_utf8_lossy(&r.stderr).trim()));
    }
    falhas.ver(&r.stderr);
    let x = |b: &[u8]| f32::from_le_bytes([b[0], b[1], b[2], b[3]]);
    Ok(r.stdout.chunks_exact(8).map(|b| [x(&b[..4]), x(&b[4..])]).collect())
}

/// O som das caudas, a nascer e a apagar-se. `som_de` diz de que ficheiro se lê cada bruto (o tratado, se o houver).
fn pedacos_das_caudas(v: &[Cauda], som_de: &dyn Fn(&str) -> Option<PathBuf>, falhas: &Falhas, cancelar: &AtomicBool) -> Result<Vec<Pedaco>, String> {
    let mut r = Vec::new();
    for c in v {
        if cancelar.load(Ordering::Relaxed) {
            return Err(exportar::CANCELADA.into());
        }
        let Some(f) = som_de(&c.bruto_id) else { continue };
        let mut s = ler_trecho(&f, c.de_ms, c.ate_ms, falhas)?;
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

/// Os sons das transições e os momentos, já no volume final. `musica` = o ficheiro que toca neste vídeo.
fn sons_por_cima(p: &Projecto, passagens: &[Passagem], plano: &Plano, musica: Option<&Path>, fala: &[(i64, i64)], falhas: &Falhas) -> Result<Vec<Pedaco>, String> {
    if passagens.is_empty() && plano.vazio() {
        return Ok(vec![]);
    }
    let m = musica::musica_do_projecto(p).zip(musica);
    let ganho = match m {
        Some((m, f)) if plano.pela_musica => {
            let toca = plano.fecho_da_musica().unwrap_or(plano.total_ms);
            musica::volume_na_peca(m, musica::medir(f, &musica::grafo_da_medida(m, toca)), plano.com_voz, p.som.voz_db)
        }
        _ => 0.0,
    };
    // Lê-se como a exportação a corta: a contar do princípio do ficheiro, que num mp3 é a única maneira certa.
    let ler = |de: i64, ate: i64| match m {
        Some((m, f)) => {
            let inicio = m.inicio_no_ficheiro_ms.max(0);
            let mut s = descodificar(f, &[], &format!("atrim=start={}:end={},volume={ganho:.2}dB", seg(inicio + de), seg(inicio + ate)), falhas)?;
            let entra = amostras(m.entrada_ms).max(1) as f32;
            s.iter_mut().enumerate().for_each(|(i, x)| *x = x.map(|y| y * ((amostras(de) as f32 + i as f32) / entra).min(1.0)));
            Ok(s)
        }
        None => Ok(vec![]),
    };
    let mut v = Vec::new();
    for x in passagens {
        // Num vídeo só com música, os sons dos cortes seguem o volume dela; com voz, já vêm feitos para ficar por baixo.
        let acerto = if !plano.pela_musica { 0.0 } else { momentos::a_volta(&ler, plano.com_voz, x.corte_ms - 1000, x.corte_ms + 1000)? - momentos::VOZ_DBFS };
        v.extend(sons::da_passagem(&Passagem { mistura: x.mistura.com_volume(acerto), ..*x }));
    }
    v.extend(momentos::sons(plano, &ler)?);
    sons::debaixo_da_fala(&mut v, fala);
    Ok(v)
}

/// Os sons por cima, para a exportação.
pub struct Sons {
    /// `None` = não há nenhum.
    pub ficheiro: Option<PathBuf>,
    /// O que cala o resto antes de certos cortes, já escrito para o grafo: vai antes de se juntarem os sons.
    pub calar: String,
}

fn ha_palavras(p: &Projecto, total_ms: i64) -> bool {
    !musica::trechos_de_fala(&legendas::palavras_na_linha_do_tempo(p), total_ms).is_empty()
}

fn fazer(v: Vec<Pedaco>, total_ms: i64, f: PathBuf, cancelar: &AtomicBool) -> Result<Option<PathBuf>, String> {
    if v.is_empty() {
        return Ok(None);
    }
    gravar(&v, total_ms, &f, &SEM_PERDAS, cancelar).map(|_| Some(f))
}

/// O ambiente que passa de um plano para o outro. Faz-se antes dos sons por cima: a voz mede-se com ele.
pub fn ambiente_para_exportar(p: &Projecto, clips: &[Clip], total_ms: i64, pasta: &Path, som_de: &dyn Fn(&str) -> Option<PathBuf>, falhas: &Falhas, cancelar: &AtomicBool) -> Result<Option<PathBuf>, String> {
    fazer(pedacos_das_caudas(&caudas(p, clips), som_de, falhas, cancelar)?, total_ms, pasta.join("ambiente.flac"), cancelar)
}

/// `com_voz` = a música está por baixo de uma voz: diz-o a mistura, que a mediu. `None` = não há música, e vale haver palavras.
pub fn sons_para_exportar(p: &Projecto, clips: &[Clip], total_ms: i64, pasta: &Path, com_voz: Option<bool>, musica: Option<&Path>, falhas: &Falhas, cancelar: &AtomicBool) -> Result<Sons, String> {
    let fala = onde_se_fala(p, clips, total_ms);
    let passagens = passagens(p, &fala);
    let plano = momentos::plano(p, clips, &fala, com_voz.unwrap_or_else(|| ha_palavras(p, total_ms)));
    Ok(Sons {
        calar: calar(&silencios(&passagens)),
        ficheiro: fazer(sons_por_cima(p, &passagens, &plano, musica, &fala, falhas)?, total_ms, pasta.join("transicoes.flac"), cancelar)?,
    })
}

/// Junta a faixa da entrada `k` ao som que vem de trás no grafo. Têm as duas a duração do vídeo. `longest`
/// porque o ffmpeg 6.1 perde o fim com `first` (o 9.1, do instalador, não: medido a 22/12/2026).
pub fn juntar(k: usize, nome: &str) -> String {
    format!("anull[{nome}_a];[{nome}_a][{k}:a]amix=inputs=2:duration=longest:normalize=0,")
}

/// O que o visor toca por cima do som dos brutos, e onde cala o resto.
#[derive(Debug, Clone, Serialize)]
pub struct DesenhoNoVisor {
    pub caminho: String,
    pub silencios: Vec<(i64, i64)>,
}

/// `None` = nada a juntar.
pub(super) fn para_o_visor(pasta: &Path, p: &Projecto) -> Result<Option<DesenhoNoVisor>, String> {
    let clips = exportar::clips_de_video(p);
    let total: i64 = clips.iter().map(|c| c.duracao_ms()).sum();
    // Os momentos vão até ao fim do cartão da marca; o resto acaba com os planos.
    let com_cartao = total + motion::fecho_ms(p);
    // A mesma conta da música no visor: palavras que a transcrição inventou no ruído da sala não são uma voz.
    let com_voz = ha_palavras(p, com_cartao) && (!momentos::pela_musica(p) || musica::e_voz(musica::voz_nas_copias(pasta, p)?).is_some());
    let plano = momentos::plano(p, &clips, &onde_se_fala(p, &clips, com_cartao), com_voz);
    let total = if plano.vazio() { total } else { com_cartao };
    let fala = onde_se_fala(p, &clips, total);
    let (caudas, passagens) = (caudas(p, &clips), passagens(p, &fala));
    if total <= 0 || (caudas.is_empty() && passagens.is_empty() && plano.vazio()) {
        return Ok(None);
    }
    let pronto = |f: PathBuf| Ok(Some(DesenhoNoVisor { caminho: f.to_string_lossy().into_owned(), silencios: silencios(&passagens) }));
    let nao = AtomicBool::new(false);
    let bruto = |id: &str| p.brutos.iter().find(|b| b.id == id);
    let mut fontes: std::collections::BTreeMap<String, PathBuf> = Default::default();
    for c in &caudas {
        if let (false, Some(b)) = (fontes.contains_key(&c.bruto_id), bruto(&c.bruto_id)) {
            fontes.insert(c.bruto_id.clone(), som_do_bruto(pasta, b, p, &nao)?);
        }
    }
    // Os sons das transições acertam-se à voz como o visor a toca, que não mexe no volume dos brutos.
    let ha_sons = !passagens.is_empty() || !plano.vazio();
    let ganho = if ha_sons { musica::volume_no_visor(pasta, p)? - musica::REFERENCIA_LUFS } else { 0.0 };
    // Os momentos fazem-se com a própria música, a que se ouve no visor.
    let da_musica = musica::musica_do_projecto(p).filter(|_| plano.pela_musica && ha_sons);
    let ficheiro_da_musica = da_musica.map(|m| musica::copia(pasta, m, &p.som.musica)).transpose()?;
    let assinaturas: Vec<_> = fontes.values().chain(&ficheiro_da_musica).map(|f| crate::corte::receita::assinatura(f)).collect();
    let chave = serde_json::json!([3, total, caudas, fontes, assinaturas, format!("{passagens:?}"), (ganho * 10.0).round(), if ha_sons { fala.clone() } else { vec![] },
        format!("{plano:?}"), &ficheiro_da_musica, da_musica.map(|m| (m.inicio_no_ficheiro_ms, m.entrada_ms, m.volume_db, p.som.voz_db))]).to_string();
    let f = pasta.join(format!("cortes-{:016x}.mp4", copias::fnv1a(&chave)));
    static TRANCA: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guarda = TRANCA.lock().unwrap_or_else(|e| e.into_inner());
    if f.is_file() {
        copias::marcar_uso(&f);
        return pronto(f);
    }
    // Aqui lêem-se cópias, que estão neste computador, e não o disco dos brutos.
    let falhas = Falhas::default();
    let mut v = sons_por_cima(p, &passagens, &plano, ficheiro_da_musica.as_deref(), &fala, &falhas)?;
    let g = 10f64.powf(ganho / 20.0) as f32;
    v.iter_mut().flat_map(|x| &mut x.som).flatten().for_each(|x| *x *= g);
    v.extend(pedacos_das_caudas(&caudas, &|id| fontes.get(id).cloned(), &falhas, &nao)?);
    gravar(&v, total, &f, &PARA_O_VISOR, &nao)?;
    pronto(f)
}

/// O som de um bruto que se ouve no visor: o tratado, se o houver; senão o da cópia leve.
fn som_do_bruto(pasta: &Path, b: &Bruto, p: &Projecto, cancelar: &AtomicBool) -> Result<PathBuf, String> {
    match som::tratado(pasta, b, &p.som, som::voz_de(p, b), cancelar)? {
        Some(f) => Ok(f),
        None => Ok(copias::fazer(pasta, b, &|_| {})?.caminho.into()),
    }
}

#[tauri::command]
pub async fn desenho_no_visor(app: tauri::AppHandle, projecto: Projecto) -> Result<Option<DesenhoNoVisor>, String> {
    let pasta = copias::pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || para_o_visor(&pasta, &projecto)).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
#[path = "desenho_testes.rs"]
mod testes;
