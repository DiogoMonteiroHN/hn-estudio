//! Camadas de um plano: a pessoa, o fundo e a distância a que estão. A análise corre uma vez, num processo à parte, e fica
//! guardada; as luzes, o desfoque e o foco só a leem. O desenho está em `docs/camadas-ensaio.md`.
//!
//! - `modelos.rs`: descarregar e conferir os modelos. `rede.rs`: corrê-los.
//! - `analisar.rs`: de um plano às máscaras e à distância, e se a separação aguentou. `mesa.rs`: o que só a distância separa,
//!   as mãos da mesa e quem está à frente.
//! - `quadro.rs`: do projecto aos números de cada fotograma. `juntar.rs`: as contas em cada ponto, iguais às do visor.
//! - `ficheiro.rs`: como se guardam. `contas.rs`: reduzir, desfocar, movimento.

pub mod analisar;
pub mod contas;
#[cfg(test)]
mod ensaio;
pub mod ficheiro;
pub mod juntar;
pub mod mesa;
pub mod modelos;
pub mod quadro;
pub mod rede;

use serde::{Deserialize, Serialize};

/// Se a separação aguentou.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Qualidade {
    /// `boa`, `fraca` ou `ma`.
    pub estado: String,
    /// Uma frase para o Davi; vazia se está boa.
    pub porque: String,
    /// Parte da imagem que troca de lado por fotograma, acordo entre os dois modelos e parte do quadro que é pessoa.
    pub troca: f32,
    pub acordo: f32,
    pub area: f32,
    /// `pessoa`, ou `mesa` (mãos e objectos contra a mesa onde estão).
    pub tipo: String,
    /// Há um segundo grupo mais perto da câmara (o público de uma aula).
    pub frente: bool,
}

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use tauri::{Emitter, Manager};

use crate::corte::{copias, exportar::CANCELADA, pesado, placa};
use crate::projecto::{Bruto, Projecto, Separacao};
use ficheiro::Ficheiro;

/// Muda quando a análise muda: as antigas refazem-se.
const VERSAO: u32 = 3;
/// O que se analisa a mais de cada lado do plano: dá para o aparar um pouco e para as passagens.
const FOLGA_MS: i64 = 700;
/// Um plano maior do que isto demora demais (ver `docs/camadas-ensaio.md`).
pub const MAXIMO_MS: i64 = 180_000;
pub const CANCELADO: &str = "cancelado";

/// Onde vivem as cópias leves, as máscaras e os modelos. Diz-se uma vez, ao arrancar.
#[derive(Debug, Clone)]
pub struct Pastas {
    pub copias: PathBuf,
    pub camadas: PathBuf,
    pub modelos: PathBuf,
}
static PASTAS: OnceLock<Pastas> = OnceLock::new();

pub fn arrancar(app: &tauri::AppHandle) {
    let (Ok(cache), Ok(dados)) = (app.path().app_cache_dir(), app.path().app_data_dir()) else { return };
    let _ = PASTAS.set(Pastas { copias: cache.join("copias"), camadas: cache.join("camadas"), modelos: dados.join("modelos").join("camadas") });
}
/// Nos testes, uma pasta à escolha.
pub fn usar_pastas(p: Pastas) {
    let _ = PASTAS.set(p);
}
fn pastas() -> Result<&'static Pastas, String> {
    PASTAS.get().ok_or_else(|| "as camadas ainda não arrancaram".into())
}

pub fn fps_do_bruto(b: &Bruto) -> f64 {
    match (b.media.fps_num, b.media.fps_den) {
        (Some(n), Some(d)) if n > 0 && d > 0 => n as f64 / d as f64,
        _ => 25.0,
    }
}

fn caminho(pasta: &Path, b: &Bruto, de_ms: i64, ate_ms: i64) -> PathBuf {
    pasta.join(format!("{}-{de_ms}-{ate_ms}-v{VERSAO}.camadas", copias::chave_do_bruto(b).0))
}

/// As camadas já feitas de um plano. Os ficheiros abertos guardam-se: o visor pede-os muitas vezes.
pub fn guardado(b: &Bruto, s: &Separacao) -> Result<Arc<Ficheiro>, String> {
    static ABERTOS: Mutex<Vec<Arc<Ficheiro>>> = Mutex::new(Vec::new());
    let c = caminho(&pastas()?.camadas, b, s.de_ms, s.ate_ms);
    let mut v = ABERTOS.lock().unwrap_or_else(|e| e.into_inner());
    v.retain(|f| f.caminho.is_file());
    if let Some(i) = v.iter().position(|f| f.caminho == c) {
        let f = v.remove(i);
        v.push(f.clone());
        return Ok(f);
    }
    let f = Arc::new(Ficheiro::abrir(&c)?);
    copias::marcar_uso(&c);
    if v.len() >= 24 {
        v.remove(0);
    }
    v.push(f.clone());
    Ok(f)
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Feita {
    pub de_ms: i64,
    pub ate_ms: i64,
    pub qualidade: Qualidade,
    pub nota: String,
}

/// Para os testes, sem modelos: uma pessoa oval de bordo suave, a andar, e a distância a subir para baixo e para a direita.
#[cfg(test)]
pub fn de_prova(pasta: &Path, b: &Bruto, ate_ms: i64) -> Arc<Ficheiro> {
    use contas::{suave, Img};
    usar_pastas(Pastas { copias: std::env::temp_dir().join("hn-camadas-prova/copias"), camadas: std::env::temp_dir().join("hn-camadas-prova/camadas"), modelos: pasta.join("modelos") });
    let destino = caminho(&pastas().unwrap().camadas, b, 0, ate_ms);
    let (fps, l, a) = (fps_do_bruto(b), 180usize, 320usize);
    let mut e = ficheiro::Escritor::novo(&destino).unwrap();
    let fotogramas = (0..(ate_ms as f64 / 1000.0 * fps).ceil() as usize)
        .map(|n| {
            let cx = 70.0 + 4.0 * n as f32;
            let img = |l: usize, a: usize, f: &dyn Fn(f32, f32) -> f32| Img { l, a, v: (0..a).flat_map(|y| (0..l).map(move |x| (x, y))).map(|(x, y)| f(x as f32, y as f32)).collect() };
            let dentro = |x: f32, y: f32| suave((1.0 - (((x - cx) / 45.0).powi(2) + ((y - 170.0) / 100.0).powi(2)).sqrt()) * 6.0 + 0.5);
            let assunto = e.mascara(&img(l, a, &dentro)).unwrap();
            let distancia = e.distancia(&img(l / 2, a / 2, &|x, y| 0.2 + 0.3 * y / 160.0 + 0.1 * x / 90.0 + 0.4 * dentro(x * 2.0, y * 2.0) * (0.8 + 0.2 * (x * 0.2).sin()))).unwrap();
            let frente = e.mascara(&img(l / 2, a / 2, &|x, y| suave((x - 35.0) / 8.0 + (y - 100.0) / 60.0))).unwrap();
            ficheiro::Fotograma { assunto, frente, distancia, onde_esta: 0.75, confianca: 1.0, ..Default::default() }
        })
        .collect();
    let qualidade = Qualidade { estado: "boa".into(), ..Default::default() };
    e.acabar(ficheiro::Cabecalho { inicio_ms: 0.0, fps, mascara: [l, a], distancia: [l / 2, a / 2], fotogramas, qualidade, nota: String::new() }).unwrap();
    guardado(b, &Separacao { ate_ms, ..Default::default() }).unwrap()
}

/// Uma análise de cada vez. O que se cancela é a que está a correr.
static PARAR: AtomicBool = AtomicBool::new(false);
/// A placa rebentou ou falhou uma vez: até se fechar o editor, processador.
static SEM_PLACA: AtomicBool = AtomicBool::new(false);

/// Corre a análise noutro processo deste programa. `Err((mensagem, rebentou))`.
fn noutro_processo(t: &analisar::Trabalho, parar: &AtomicBool, andar: &dyn Fn(f64)) -> Result<Qualidade, (String, bool)> {
    let e = |e: &dyn std::fmt::Display| (format!("não consegui separar este plano: {e}"), false);
    let pedido = t.destino.with_extension("pedido.json");
    if let Some(p) = pedido.parent() {
        std::fs::create_dir_all(p).map_err(|x| e(&x))?;
    }
    std::fs::write(&pedido, serde_json::to_vec(t).map_err(|x| e(&x))?).map_err(|x| e(&x))?;
    let mut c = Command::new(std::env::current_exe().map_err(|x| e(&x))?);
    c.arg("--camadas").arg(&pedido).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
    crate::corte::ferramentas::em_fundo(&mut c);
    let mut filho = c.spawn().map_err(|x| e(&x))?;
    let saida = filho.stdout.take().unwrap();
    let filho = Mutex::new(filho);
    let acabou = AtomicBool::new(false);
    let r = std::thread::scope(|s| {
        s.spawn(|| {
            // Quem lê fica preso à espera da linha seguinte: o cancelar vem de outro fio.
            while !acabou.load(Ordering::Relaxed) {
                if parar.load(Ordering::Relaxed) {
                    let _ = filho.lock().unwrap().kill();
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(150));
            }
        });
        let mut r = None;
        for linha in std::io::BufRead::lines(std::io::BufReader::new(saida)).map_while(Result::ok) {
            match linha.split_once(' ') {
                Some(("andou", x)) => andar(x.parse().unwrap_or(0.0)),
                Some(("feito", x)) => r = Some(serde_json::from_str(x).map_err(|x| e(&x))),
                Some(("erro", x)) => r = Some(Err(e(&x))),
                _ => {}
            }
        }
        acabou.store(true, Ordering::Relaxed);
        r
    });
    let _ = filho.into_inner().unwrap().wait();
    let _ = std::fs::remove_file(&pedido);
    if parar.load(Ordering::Relaxed) {
        let _ = std::fs::remove_file(t.destino.with_extension("parcial"));
        return Err((CANCELADO.into(), false));
    }
    r.unwrap_or_else(|| Err(("não consegui separar este plano: a análise parou a meio".into(), true)))
}

/// Analisa um plano de um bruto, ou devolve o que já estiver feito. Demora: usar num fio à parte.
pub fn fazer(b: &Bruto, de_ms: i64, ate_ms: i64, exacto: bool, parar: &AtomicBool, andar: &dyn Fn(f64)) -> Result<Feita, String> {
    let p = pastas()?;
    let (de_ms, ate_ms) = if exacto {
        (de_ms, ate_ms)
    } else {
        ((de_ms - FOLGA_MS).max(0), if b.media.duracao_ms > 0 { (ate_ms + FOLGA_MS).min(b.media.duracao_ms) } else { ate_ms + FOLGA_MS })
    };
    if ate_ms - de_ms > MAXIMO_MS {
        return Err("Este plano é comprido demais para separar em camadas (mais de 3 minutos). Divide-o e separa só a parte que interessa.".into());
    }
    let ja = |s: &Separacao| guardado(b, s).ok().map(|f| Feita { de_ms, ate_ms, qualidade: f.c.qualidade.clone(), nota: f.c.nota.clone() });
    let s = Separacao { de_ms, ate_ms, ..Default::default() };
    if let Some(f) = ja(&s) {
        return Ok(f);
    }
    if !modelos::estado(&p.modelos).prontos {
        return Err("Faltam os ficheiros que separam a pessoa do fundo. Liga as camadas no separador Luz, com internet, e eles descarregam-se.".into());
    }
    let vez = pesado::vez("Separar a pessoa do fundo", &b.nome, pesado::Peso::Normal, Some(parar)).ok_or(CANCELADO)?;
    if let Some(f) = ja(&s) {
        return Ok(f);
    }
    let copia = copias::fazer(&p.copias, b, &|f| andar(f * 0.2))?;
    let video = PathBuf::from(copia.caminho);
    let medidas = medidas_da_copia(b);
    let destino = caminho(&p.camadas, b, de_ms, ate_ms);
    let com_placa = !SEM_PLACA.load(Ordering::Relaxed) && std::env::var("HN_PLACA").map_or(true, |v| v != "0") && placa::placas().iter().any(|x| x.dedicada());
    let mut t = analisar::Trabalho { video, medidas, fps: fps_do_bruto(b), de_ms, ate_ms, destino, modelos: p.modelos.clone(), placa: com_placa };
    let andou = |f: f64| {
        vez.andar(f);
        andar(0.2 + f * 0.8);
    };
    let mut r = noutro_processo(&t, parar, &andou);
    if t.placa && r.as_ref().is_err_and(|e| e.0 != CANCELADO) {
        SEM_PLACA.store(true, Ordering::Relaxed);
        t.placa = false;
        r = noutro_processo(&t, parar, &andou);
    }
    r.map_err(|e| e.0)?;
    let f = ja(&s).ok_or("a análise acabou mas não encontro o resultado")?;
    vez.nota(&f.nota);
    arrumar(&p.camadas);
    Ok(f)
}

/// As medidas da cópia leve (`copias::filtro`: 720 no lado menor, pares).
fn medidas_da_copia(b: &Bruto) -> [usize; 2] {
    let (l, a) = (b.media.largura.unwrap_or(1080).max(2) as f64, b.media.altura.unwrap_or(1920).max(2) as f64);
    let k = (720.0 / l.min(a)).min(1.0);
    [l, a].map(|x| ((x * k / 2.0).round() as usize * 2).max(2))
}

/// Mantém a pasta abaixo de 4 GB: saem as usadas há mais tempo. O que faltar refaz-se.
fn arrumar(pasta: &Path) {
    const TECTO: u64 = 4_000_000_000;
    let mut v: Vec<_> = std::fs::read_dir(pasta).into_iter().flatten().flatten()
        .filter(|e| e.path().extension().is_some_and(|x| x == "camadas"))
        .filter_map(|e| e.metadata().ok().map(|m| (m.modified().unwrap_or(std::time::UNIX_EPOCH), m.len(), e.path())))
        .collect();
    v.sort();
    let mut total: u64 = v.iter().map(|x| x.1).sum();
    for (_, n, f) in v {
        if total <= TECTO {
            break;
        }
        if std::fs::remove_file(f).is_ok() {
            total -= n;
        }
    }
}

/// Antes de exportar: refaz as análises que faltem (outro computador, cache limpa). Sem elas o vídeo sairia diferente do visor.
pub fn garantir(p: &Projecto, clips: &[crate::projecto::Clip], cancelar: &AtomicBool) -> Result<(), String> {
    for c in clips {
        let Some(i) = crate::imagem::do_clip(p, c) else { continue };
        let Some(s) = i.camadas_separadas().filter(|s| s.bruto_id == c.bruto_id) else { continue };
        let Some(b) = p.brutos.iter().find(|b| b.id == c.bruto_id) else { continue };
        if guardado(b, s).is_err() {
            fazer(b, s.de_ms, s.ate_ms, true, cancelar, &|_| {}).map_err(|e| if e == CANCELADO { CANCELADA.into() } else { e })?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn camadas_modelos() -> Result<modelos::Estado, String> {
    Ok(modelos::estado(&pastas()?.modelos))
}

/// Separa um plano; na primeira vez descarrega os modelos. Eventos `camadas-modelos` { bytes, total } e `camadas-andou`
/// { bruto_id, fraccao }.
#[tauri::command]
pub async fn camadas_analisar(app: tauri::AppHandle, bruto: Bruto, de_ms: i64, ate_ms: i64) -> Result<Feita, String> {
    PARAR.store(false, Ordering::Relaxed);
    tauri::async_runtime::spawn_blocking(move || {
        modelos::descarregar(&app, &pastas()?.modelos)?;
        fazer(&bruto, de_ms, ate_ms, false, &PARAR, &|f| {
            let _ = app.emit("camadas-andou", serde_json::json!({ "bruto_id": bruto.id, "fraccao": f }));
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn camadas_cancelar() {
    PARAR.store(true, Ordering::Relaxed);
}

/// As máscaras de alguns fotogramas, comprimidas, para o visor. Bytes: quatro u32 com as medidas (máscara e distância) e, por
/// fotograma pedido, o tamanho de cada um dos três blocos (u32) e os blocos. Lido em `src/ecras/camadas/mascaras.ts`.
#[tauri::command(async)]
pub fn camadas_fotogramas(bruto: Bruto, de_ms: i64, ate_ms: i64, quais: Vec<usize>) -> Result<tauri::ipc::Response, String> {
    let f = guardado(&bruto, &Separacao { de_ms, ate_ms, ..Default::default() })?;
    fotogramas_para_o_visor(&f, &quais).map(tauri::ipc::Response::new)
}

pub fn fotogramas_para_o_visor(f: &Ficheiro, quais: &[usize]) -> Result<Vec<u8>, String> {
    let [l, a] = f.c.mascara;
    let [dl, da] = f.c.distancia;
    let mut v: Vec<u8> = [l, a, dl, da].iter().flat_map(|x| (*x as u32).to_le_bytes()).collect();
    for n in quais {
        let x = f.c.fotogramas.get(*n).ok_or("esse fotograma não tem camadas")?;
        let blocos = [x.assunto, x.frente, x.distancia];
        blocos.iter().for_each(|b| v.extend(b.tamanho.to_le_bytes()));
        for b in blocos {
            v.extend(f.cru(b)?);
        }
    }
    Ok(v)
}

/// A distância, no instante `ms` do bruto, do que está em `ponto` (de 0 a 1 no fotograma do bruto) ou, sem ponto, do fundo.
#[tauri::command(async)]
pub fn camadas_distancia(bruto: Bruto, de_ms: i64, ate_ms: i64, ms: f64, ponto: Option<[f32; 2]>) -> Result<f32, String> {
    let f = guardado(&bruto, &Separacao { de_ms, ate_ms, ..Default::default() })?;
    let m = f.ler(f.qual(ms).0)?;
    Ok(distancia_em(&m, ponto))
}

fn distancia_em(m: &ficheiro::Mascaras, ponto: Option<[f32; 2]>) -> f32 {
    let d = &m.distancia;
    let recorte = m.assunto.mudar(d.l, d.a);
    let r = d.l.max(d.a) as f32 * 0.02;
    let mut v: Vec<f32> = (0..d.v.len())
        .filter(|i| match ponto {
            Some([x, y]) => ((i % d.l) as f32 + 0.5 - x * d.l as f32).hypot((i / d.l) as f32 + 0.5 - y * d.a as f32) <= r,
            None => recorte.v[*i] < 0.1,
        })
        .map(|i| d.v[i])
        .collect();
    v.sort_by(f32::total_cmp);
    v.get(v.len() / 2).copied().unwrap_or(0.0)
}

/// Quantas imagens por segundo e onde começam: o visor escolhe a máscara pelo instante do vídeo que está a mostrar.
#[derive(Debug, Serialize)]
pub struct Tempos {
    inicio_ms: f64,
    fps: f64,
    quantos: usize,
}
#[tauri::command(async)]
pub fn camadas_tempos(bruto: Bruto, de_ms: i64, ate_ms: i64) -> Result<Tempos, String> {
    let f = guardado(&bruto, &Separacao { de_ms, ate_ms, ..Default::default() })?;
    Ok(Tempos { inicio_ms: f.c.inicio_ms, fps: f.c.fps, quantos: f.c.fotogramas.len() })
}
