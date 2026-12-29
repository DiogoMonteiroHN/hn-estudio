//! Subir ficheiros grandes: o Hub abre a subida no Google (`marketing-subida-grande`), os bocados vão daqui directos para lá,
//! e o Hub confirma no fim o tamanho e o conteúdo. Cair a rede ou fechar o editor não perde o que já subiu.
//!
//! 🔴 O endereço da subida vale como uma chave durante uma semana. Vive no cofre do sistema, como a sessão do Hub; nunca vai
//! para o projecto, para um registo nem para uma mensagem de erro. Apaga-se no fim e ao cancelar.
//!
//! O que cabe num só pedido continua a ir por `drive::enviar_ficheiro`.

use std::collections::HashSet;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use md5::{Digest, Md5};
use reqwest::header::{CONTENT_LENGTH, CONTENT_RANGE, RANGE};
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::Emitter;
use tokio::io::{AsyncReadExt, AsyncSeekExt};

use super::cliente::ClienteDoHub;
use super::drive::{para_o_lixo, Acesso, FicheiroNoDrive, ProgressoDaSubida};

const FUNCAO: &str = "marketing-subida-grande";
/// O Google quer múltiplos de 256 KB. Uma falha só repete isto.
const BOCADO: u64 = if cfg!(test) { 256 << 10 } else { 16 << 20 };
const SEGUIDAS_SEM_AVANCAR: u32 = 7;
/// Espera entre falhas: 2, 4, 8… segundos, até um minuto.
fn espera(falhas: u32) -> Duration {
    if cfg!(test) { Duration::from_millis(5) } else { Duration::from_secs((1u64 << falhas.min(6)).min(60)) }
}
const CONTINUA: &str = "A subida parou a meio. Tenta outra vez: continua de onde ficou.";

/// O que está a subir e o que se mandou cancelar, por chave da subida.
#[derive(Default)]
pub struct Subidas {
    activas: Mutex<HashSet<String>>,
    canceladas: Mutex<HashSet<String>>,
    /// Nos testes, em vez do cofre do sistema.
    #[cfg(test)]
    pub(super) cofre: Mutex<std::collections::HashMap<String, String>>,
}

/// Uma subida a meio: o endereço no Google e o nome com que ficou.
#[derive(Clone, Serialize, Deserialize)]
pub(super) struct AMeio {
    endereco: String,
    pub(super) nome: String,
}

// ─── O cofre ────────────────────────────────────────────────────────────────

#[cfg(not(test))]
fn entrada(chave: &str) -> Option<keyring::Entry> {
    keyring::Entry::new(&crate::ensaio::no_cofre("subida"), chave).ok()
}
/// Se o cofre não deixar guardar, a subida segue na mesma; só não continua depois de fechar o editor.
fn guardar(_hub: &ClienteDoHub, chave: &str, a: &AMeio) {
    let texto = serde_json::to_string(a).unwrap_or_default();
    #[cfg(not(test))]
    let _ = entrada(chave).map(|e| e.set_password(&texto));
    #[cfg(test)]
    _hub.subidas.cofre.lock().unwrap().insert(chave.into(), texto);
}
fn guardada(_hub: &ClienteDoHub, chave: &str) -> Option<AMeio> {
    #[cfg(not(test))]
    let texto = entrada(chave)?.get_password().ok()?;
    #[cfg(test)]
    let texto = _hub.subidas.cofre.lock().unwrap().get(chave)?.clone();
    serde_json::from_str(&texto).ok()
}
fn esquecer(_hub: &ClienteDoHub, chave: &str) {
    #[cfg(not(test))]
    let _ = entrada(chave).map(|e| e.delete_credential());
    #[cfg(test)]
    _hub.subidas.cofre.lock().unwrap().remove(chave);
}

/// O mesmo ficheiro (tamanho e data), para a mesma pasta, pela mesma pessoa.
async fn chave_de(hub: &ClienteDoHub, pasta: &str, caminho: &Path) -> Result<String, String> {
    let m = tokio::fs::metadata(caminho).await.map_err(|e| format!("Não consegui ler {}: {e}", caminho.display()))?;
    let data = m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis()).unwrap_or(0);
    let quem = hub.sessao_valida().await?.utilizador_id;
    Ok(format!("{:x}", Md5::digest(format!("{quem}|{pasta}|{}|{}|{data}", caminho.display(), m.len()))))
}

/// A subida deste ficheiro que ficou a meio, se houver.
pub(super) async fn a_meio(hub: &ClienteDoHub, pasta: &str, caminho: &Path) -> Option<AMeio> {
    guardada(hub, &chave_de(hub, pasta, caminho).await.ok()?)
}

// ─── Falar com o Hub ────────────────────────────────────────────────────────

#[derive(Deserialize)]
struct Livre {
    livre: Option<u64>,
}
#[derive(Deserialize)]
struct Existe {
    ficheiro: String,
    tamanho: u64,
    md5: Option<String>,
    /// Subiu por aqui, para esta peça.
    daqui: bool,
}
#[derive(Deserialize)]
struct Aberta {
    endereco: Option<String>,
    existe: Option<Existe>,
}

/// Quanto cabe no Drive: `Some(None)` = sem limite conhecido; `None` = este Hub ainda não tem a função.
pub(super) async fn livre(hub: &ClienteDoHub) -> Result<Option<Option<u64>>, String> {
    match hub.funcao_com_estado::<Livre>(FUNCAO, json!({ "accao": "livre" })).await {
        Ok(l) => Ok(Some(l.livre)),
        Err((404, _)) => Ok(None),
        Err((_, e)) => Err(e),
    }
}

/// Só o sítio do Google onde se sobe (nos testes, também este computador).
fn endereco_certo(e: &str) -> bool {
    e.starts_with("https://www.googleapis.com/upload/drive/") || (cfg!(test) && e.starts_with("http://127.0.0.1:"))
}

// ─── Subir ──────────────────────────────────────────────────────────────────

pub(super) struct Pedido<'a> {
    pub app: Option<&'a tauri::AppHandle>,
    pub subida_id: &'a str,
    pub peca_id: &'a str,
    pub caminho: &'a Path,
    pub total: u64,
    pub pasta: &'a str,
    pub nome: &'a str,
    pub mime: &'a str,
    pub acesso: Acesso,
}

enum Resposta {
    /// O Google tem os bytes até aqui.
    Ate(u64),
    Acabou(String),
    /// O endereço já não serve.
    Caducou,
}
/// Rede ou Google em baixo: volta-se a tentar.
struct Passageira;

/// Um `PUT` no endereço da subida. Nunca se mostra o erro do `reqwest`: traz o endereço.
async fn mandar(http: &reqwest::Client, endereco: &str, intervalo: String, corpo: Vec<u8>) -> Result<Resposta, Passageira> {
    #[derive(Deserialize)]
    struct Feito {
        id: String,
    }
    let r = http
        .put(endereco)
        .header(CONTENT_LENGTH, corpo.len())
        .header(CONTENT_RANGE, intervalo)
        .body(corpo)
        .send()
        .await
        .map_err(|_| Passageira)?;
    match r.status() {
        s if s.is_success() => r.json::<Feito>().await.map(|f| Resposta::Acabou(f.id)).map_err(|_| Passageira),
        // «Resume Incomplete»: sem `Range`, ainda não tem nada.
        StatusCode::PERMANENT_REDIRECT => {
            let ate = r.headers().get(RANGE).and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("bytes=0-")?.parse::<u64>().ok());
            Ok(Resposta::Ate(ate.map_or(0, |a| a + 1)))
        }
        StatusCode::REQUEST_TIMEOUT | StatusCode::TOO_MANY_REQUESTS => Err(Passageira),
        s if s.is_server_error() => Err(Passageira),
        _ => Ok(Resposta::Caducou),
    }
}

/// Tira a subida da lista das activas, acabe como acabar.
struct Activa<'a>(&'a Subidas, String, String);
impl Drop for Activa<'_> {
    fn drop(&mut self) {
        self.0.activas.lock().unwrap().remove(&self.1);
        self.0.canceladas.lock().unwrap().remove(&self.2);
    }
}

pub fn cancelar(hub: &ClienteDoHub, subida_id: &str) {
    hub.subidas.canceladas.lock().unwrap().insert(subida_id.into());
}

async fn md5_do_ficheiro(caminho: &Path) -> Result<String, String> {
    let c = caminho.to_path_buf();
    tauri::async_runtime::spawn_blocking(move || {
        let mut soma = Md5::new();
        std::io::copy(&mut std::io::BufReader::with_capacity(1 << 20, std::fs::File::open(&c)?), &mut soma)?;
        Ok(format!("{:x}", soma.finalize()))
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e: std::io::Error| format!("Não consegui ler {}: {e}", caminho.display()))
}

pub(super) async fn subir(hub: &ClienteDoHub, p: Pedido<'_>) -> Result<FicheiroNoDrive, String> {
    let chave = chave_de(hub, p.pasta, p.caminho).await?;
    if !hub.subidas.activas.lock().unwrap().insert(chave.clone()) {
        return Err("Este ficheiro já está a subir.".into());
    }
    let _activa = Activa(&hub.subidas, chave.clone(), p.subida_id.into());

    let id = levar(hub, &p, &chave).await?;
    if chave_de(hub, p.pasta, p.caminho).await? != chave {
        esquecer(hub, &chave);
        para_o_lixo(hub, &id).await;
        return Err("O ficheiro mudou enquanto subia. Sobe outra vez.".into());
    }
    let md5 = md5_do_ficheiro(p.caminho).await?;
    let corpo = json!({ "accao": "confirmar", "peca": p.peca_id, "ficheiro": id, "md5": md5 });
    match hub.funcao_com_estado::<FicheiroNoDrive>(FUNCAO, corpo).await {
        Ok(f) => {
            esquecer(hub, &chave);
            Ok(f)
        }
        Err((409, e)) => {
            // Só o que acabou de subir, e só porque chegou estragado.
            esquecer(hub, &chave);
            para_o_lixo(hub, &id).await;
            Err(e)
        }
        // Já lá está tudo: na próxima vez só falta confirmar.
        Err((_, e)) => Err(e),
    }
}

/// Leva os bytes que faltam; devolve o id do ficheiro no Drive.
async fn levar(hub: &ClienteDoHub, p: &Pedido<'_>, chave: &str) -> Result<String, String> {
    let http = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(300))
        // O 308 do Google não é um desvio, e o endereço não se manda a mais ninguém.
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| e.to_string())?;
    let mut f = tokio::fs::File::open(p.caminho).await.map_err(|e| format!("Não consegui abrir {}: {e}", p.caminho.display()))?;
    let inicio = Instant::now();
    let (mut falhas, mut recomecos) = (0, 0);
    // `None` = perguntar ao Google até onde chegou.
    let (mut tenho, mut comecou_em): (Option<u64>, Option<u64>) = (None, None);
    let mut actual = guardada(hub, chave).filter(|a| endereco_certo(&a.endereco));

    loop {
        if hub.subidas.canceladas.lock().unwrap().contains(p.subida_id) {
            esquecer(hub, chave);
            if let Some(a) = &actual {
                let _ = http.delete(&a.endereco).header(CONTENT_LENGTH, 0).timeout(Duration::from_secs(15)).send().await;
            }
            return Err("Subida cancelada.".into());
        }
        let Some(a) = &actual else {
            match abrir(hub, p).await? {
                Ok(a) => {
                    guardar(hub, chave, &a);
                    actual = Some(a);
                    tenho = Some(0);
                    continue;
                }
                Err(id) => return Ok(id),
            }
        };
        let r = match tenho {
            None => mandar(&http, &a.endereco, format!("bytes */{}", p.total), vec![]).await,
            Some(t) => {
                let n = BOCADO.min(p.total - t);
                let mut b = vec![0; n as usize];
                let ler = async {
                    f.seek(std::io::SeekFrom::Start(t)).await?;
                    f.read_exact(&mut b).await
                };
                ler.await.map_err(|e| format!("Não consegui ler {}: {e}", p.caminho.display()))?;
                mandar(&http, &a.endereco, format!("bytes {t}-{}/{}", t + n - 1, p.total), b).await
            }
        };
        match r {
            Ok(Resposta::Acabou(id)) => return Ok(id),
            // Nunca além do ficheiro: um `Range` impossível é um endereço que não serve.
            Ok(Resposta::Ate(ate)) if ate < p.total => {
                let desde = *comecou_em.get_or_insert(ate);
                if tenho.is_some_and(|t| ate > t) {
                    falhas = 0;
                } else if tenho.is_some() {
                    falhas += 1; // respondeu, mas não ficou com nada
                }
                tenho = Some(ate);
                avisar(p, ate, ate.saturating_sub(desde), inicio);
            }
            Ok(_) => {
                // Caducou (uma semana) ou o Google largou-a: começa-se outra, mas não para sempre.
                esquecer(hub, chave);
                (actual, tenho, comecou_em) = (None, None, None);
                recomecos += 1;
                if recomecos > 2 {
                    return Err("O Google recusou a subida. Tenta outra vez daqui a pouco.".into());
                }
                continue;
            }
            Err(Passageira) => {
                falhas += 1;
                tenho = None;
            }
        }
        if falhas >= SEGUIDAS_SEM_AVANCAR {
            return Err(CONTINUA.into());
        }
        if falhas > 0 {
            tokio::time::sleep(espera(falhas)).await;
        }
    }
}

/// Abre uma subida nova. `Err(id)`: o ficheiro já lá está inteiro.
async fn abrir(hub: &ClienteDoHub, p: &Pedido<'_>) -> Result<Result<AMeio, String>, String> {
    let r: Aberta = hub
        .funcao(
            FUNCAO,
            json!({
                "accao": "abrir", "peca": p.peca_id, "pasta": p.pasta, "nome": p.nome, "tipo": p.mime, "tamanho": p.total,
                "acesso": if p.acesso == Acesso::Equipa { "equipa" } else { "link" },
            }),
        )
        .await?;
    if let Some(e) = r.existe {
        // O mesmo ficheiro, que subiu por aqui e cuja resposta se perdeu.
        if e.daqui && e.tamanho == p.total && e.md5.as_deref() == Some(md5_do_ficheiro(p.caminho).await?.as_str()) {
            return Ok(Err(e.ficheiro));
        }
        return Err(format!("Na pasta da peça já há outro ficheiro chamado «{}». Não lhe mexi, e este não subiu.", p.nome));
    }
    match r.endereco.filter(|e| endereco_certo(e)) {
        Some(endereco) => Ok(Ok(AMeio { endereco, nome: p.nome.into() })),
        None => Err("O Hub não abriu a subida. Tenta outra vez.".into()),
    }
}

/// `feitos`: os bytes desta vez, para o tempo que falta não contar com os que já lá estavam.
fn avisar(p: &Pedido<'_>, enviados: u64, feitos: u64, inicio: Instant) {
    let Some(app) = p.app else { return };
    let segundos_restantes = (feitos > 0).then(|| ((p.total - enviados) as f64 * inicio.elapsed().as_secs_f64() / feitos as f64) as u64);
    let _ = app.emit("hub://subida", ProgressoDaSubida { subida_id: p.subida_id.into(), enviados, total: p.total, segundos_restantes });
}

#[cfg(test)]
mod testes;
