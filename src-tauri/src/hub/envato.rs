//! A Envato pelo Hub: cada pessoa liga a SUA conta, e o Hub é que fala com a Envato (função `editor-envato`). O editor abre
//! o navegador, recebe a volta neste computador e entrega-a ao Hub; nunca vê nem guarda a autorização.
//!
//! Os instaladores trazem-na (`VITE_ENVATO`); só a vê quem o Hub deixar.
//!
//! Licenciar e gerar gastam: só com `confirmado`, uma vez, e nunca se repetem sozinhos. Guardar o ficheiro é outro passo, e
//! esse pode repetir-se sem voltar a pagar. Uma geração que demora fica no Hub e pergunta-se por ela (`acompanhar`).
//!
//! Experimentar descarrega só a amostra daquele item, quando a pessoa carrega: nunca a lista toda.
//!
//! `HN_TESTE_ENVATO=http://127.0.0.1:<porta>` (só nos testes automáticos) troca o Hub e a Envato por um servidor a fingir
//! neste computador. Só aceita este computador: não há maneira de chegar por aqui à Envato verdadeira.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use axum::extract::Query;
use axum::http::StatusCode;
use axum::response::Html;
use reqwest::Url;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::Manager;
use tokio::io::AsyncWriteExt;
use tokio::net::TcpListener;
use tokio::sync::{mpsc, oneshot};

use super::cliente::{erro_da_funcao, sem_resposta, ClienteDoHub};
use super::config::CHAVE_PUBLICA;
use crate::corte::{copias, cor, exportar, ferramentas, musica, sondar};
use crate::projecto::Musica;
use crate::ritmo::biblioteca::{self, Item as NaBiblioteca, Tipo};
use crate::ritmo::Contagem;

/// As mesmas portas de `_shared/editorEnvato.ts` no Hub.
const PORTAS: [u16; 3] = [47811, 47812, 47813];
const ESPERAR_PELO_NAVEGADOR: Duration = Duration::from_secs(300);
/// Gerar um vídeo leva minutos; o Hub desiste antes disto.
const TEMPO: Duration = Duration::from_secs(390);
const MAXIMO_BYTES: u64 = 4 << 30;
const MAXIMO_DA_AMOSTRA: u64 = 100 << 20;
/// Uma imagem entra no vídeo como um plano parado deste tamanho, que se apara.
const SEGUNDOS_DA_IMAGEM: &str = "6";
const TALVEZ_FEITO: &str = "A ligação ao Hub caiu e a Envato pode ter feito o pedido. Vê na tua conta Envato antes de o repetires.";

/// O que correu mal: a frase para a pessoa e, se o ecrã tiver um estado próprio para isso, qual (`por_ligar`, `caducada`,
/// `sem_creditos`, `impedido`, `sem_resposta`, `talvez_feito`, `sem_rede` ou `sem_sessao`).
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Falha {
    pub codigo: Option<String>,
    pub mensagem: String,
}
impl Falha {
    fn de(codigo: &str, mensagem: impl Into<String>) -> Self {
        Falha { codigo: Some(codigo.into()), mensagem: mensagem.into() }
    }
}
impl From<String> for Falha {
    fn from(mensagem: String) -> Self {
        Falha { codigo: None, mensagem }
    }
}
impl From<&str> for Falha {
    fn from(m: &str) -> Self {
        m.to_string().into()
    }
}

/// O servidor a fingir dos testes automáticos, se o houver.
fn a_fingir() -> Option<Url> {
    std::env::var("HN_TESTE_ENVATO").ok().as_deref().and_then(neste_computador)
}
fn neste_computador(t: &str) -> Option<Url> {
    Url::parse(t).ok().filter(|u| u.scheme() == "http" && u.host_str() == Some("127.0.0.1") && u.port().is_some() && u.username().is_empty())
}
/// A Envato pode aparecer nesta versão por estar a ser testada?
pub fn em_teste() -> bool {
    a_fingir().is_some()
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct EstadoDaEnvato {
    pub pode: bool,
    /// O Hub já deixa usar a Envato.
    pub disponivel: bool,
    /// Esta pessoa já ligou a conta dela.
    pub ligada: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ItemDaEnvato {
    pub id: String,
    pub nome: String,
    pub autor: Option<String>,
    pub duracao_s: Option<f64>,
    pub pagina: Option<String>,
    /// Amostra para experimentar, e miniatura.
    #[serde(default)]
    pub previa: Option<String>,
    #[serde(default)]
    pub miniatura: Option<String>,
    #[serde(default)]
    pub bpm: Option<f64>,
    /// Porque não se pode usar com esta conta.
    #[serde(default)]
    pub impedido: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Custo {
    /// `None` = a Envato não disse.
    pub creditos: Option<f64>,
    pub restam: Option<f64>,
}

/// O que uma geração devolve: o ficheiro, ou que ainda se está a fazer.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(untagged)]
pub enum Geracao {
    Pronta(FicheiroDaEnvato),
    AFazer { a_fazer: bool },
}

/// O que se licenciou ou gerou, por descarregar.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct FicheiroDaEnvato {
    pub url: String,
    pub nome: String,
    pub licenca: Option<String>,
    pub creditos: Option<f64>,
    #[serde(default)]
    pub certificado: Option<String>,
    pub feito_com_ia: bool,
}

/// Para que serve o que se descarregou.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Uso {
    Musica,
    Efeito,
    Voz,
    Video,
    Imagem,
}

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
pub struct Guardado {
    /// O que se põe no vídeo (de uma imagem, o plano parado feito dela).
    pub caminho: String,
    pub nome: String,
    pub duracao_ms: i64,
    /// Falso num ZIP: ficou na pasta, por abrir.
    pub serve: bool,
    pub certificado: Option<String>,
    /// Uma cópia leve que o ecrã pode mostrar.
    pub previa: Option<String>,
    pub aviso: Option<String>,
}

async fn pedir<T: DeserializeOwned>(hub: &ClienteDoHub, corpo: Value) -> Result<T, Falha> {
    let gasta = corpo.get("confirmado").is_some();
    let talvez = || Falha::de("talvez_feito", TALVEZ_FEITO);
    let caiu = |e: reqwest::Error| if gasta && !e.is_connect() { talvez() } else { Falha::de("sem_rede", sem_resposta(&e)) };
    let (base, token) = match a_fingir() {
        Some(u) => (u.as_str().trim_end_matches('/').to_string(), "teste".to_string()),
        None => match hub.sessao_valida().await {
            Ok(s) => (hub.base.clone(), s.token),
            // Sem rede a sessão fica; se já não há, é preciso entrar.
            Err(e) => return Err(Falha::de(if hub.tem_sessao().await { "sem_rede" } else { "sem_sessao" }, e)),
        },
    };
    let r = hub
        .http
        .post(format!("{base}/functions/v1/editor-envato"))
        .header("apikey", CHAVE_PUBLICA)
        .bearer_auth(&token)
        .timeout(TEMPO)
        .json(&corpo)
        .send()
        .await
        .map_err(caiu)?;
    let estado = r.status();
    let texto = r.text().await.map_err(caiu)?;
    let v: Value = serde_json::from_str(&texto).unwrap_or_default();
    // Um erro que chega tarde vem com estado 200 e o erro no corpo.
    if !estado.is_success() || v.get("error").is_some() {
        let codigo = if estado.as_u16() == 401 { Some("sem_sessao".into()) } else { v.get("codigo").and_then(|c| c.as_str()).map(String::from) };
        return Err(Falha { codigo, mensagem: erro_da_funcao(estado.as_u16(), &texto) });
    }
    serde_json::from_value(v).map_err(|_| if gasta { talvez() } else { "Resposta do Hub inesperada.".into() })
}

/// Só https e só nos domínios da Envato (o Hub já o conferiu; aqui abre-se ou descarrega-se neste computador).
fn da_envato(url: &Url) -> bool {
    em(url, &["envato.com", "envatousercontent.com"])
}
/// De onde se descarrega: a Envato, ou o armazém onde ela tem os ficheiros (o endereço assinado vem dela, pelo Hub, que tem a mesma lista).
fn do_armazem(url: &Url) -> bool {
    da_envato(url) || em(url, &["amazonaws.com", "cloudfront.net"])
}
fn em(url: &Url, dominios: &[&str]) -> bool {
    if let Some(f) = a_fingir() {
        return url.origin() == f.origin();
    }
    let casa = url.host_str().unwrap_or_default();
    url.scheme() == "https" && url.port().is_none() && dominios.iter().any(|d| casa == *d || casa.strip_suffix(*d).is_some_and(|r| r.ends_with('.')))
}
fn endereco(url: &str) -> Result<Url, String> {
    Url::parse(url).ok().filter(da_envato).ok_or_else(|| "Esse endereço não é da Envato.".into())
}
fn endereco_do_ficheiro(url: &str) -> Result<Url, String> {
    Url::parse(url).ok().filter(do_armazem).ok_or_else(|| "Esse endereço não é da Envato.".into())
}

// ─── Ligar a conta ──────────────────────────────────────────────────────────

#[derive(Deserialize)]
struct Volta {
    code: Option<String>,
    state: Option<String>,
}

const PAGINA: &str = "<!doctype html><html lang=\"pt\"><meta charset=\"utf-8\"><title>HN Estúdio</title><body style=\"font-family:sans-serif;margin:4rem auto;max-width:30rem\"><h1>Já podes voltar ao HN Estúdio</h1><p>Podes fechar esta página.</p>";

/// Espera que o navegador volte com o código. Só conta a volta com o `estado` desta ligação; o resto ignora-se.
async fn esperar_volta(porta: TcpListener, estado: String) -> Result<String, String> {
    let (diz, mut ouve) = mpsc::channel::<Option<String>>(1);
    let rota = axum::routing::get(move |Query(v): Query<Volta>| {
        let (diz, certo) = (diz.clone(), v.state.as_deref() == Some(estado.as_str()));
        async move {
            if !certo {
                return (StatusCode::BAD_REQUEST, Html(""));
            }
            let _ = diz.try_send(v.code);
            (StatusCode::OK, Html(PAGINA))
        }
    });
    let (parar, parou) = oneshot::channel::<()>();
    let servidor = tokio::spawn(async move {
        let fim = async move {
            let _ = parou.await;
        };
        axum::serve(porta, axum::Router::new().route("/envato", rota)).with_graceful_shutdown(fim).await
    });
    let r = tokio::time::timeout(ESPERAR_PELO_NAVEGADOR, ouve.recv()).await;
    drop(parar); // deixa acabar de mandar a página e fecha a porta
    let _ = tokio::time::timeout(Duration::from_secs(2), servidor).await;
    match r {
        Ok(Some(Some(codigo))) => Ok(codigo),
        Ok(_) => Err("Não autorizaste a ligação na página da Envato.".into()),
        Err(_) => Err("Passaram 5 minutos sem resposta do navegador. Carrega em «Ligar» outra vez.".into()),
    }
}

#[derive(Deserialize)]
struct Inicio {
    url: String,
    estado: String,
}
#[derive(Deserialize)]
struct Qualquer {}

async fn ligar(hub: &ClienteDoHub, portas: &[u16], abrir: impl FnOnce(&Url) -> Result<(), String>) -> Result<(), Falha> {
    let mut porta = None;
    for p in portas {
        porta = TcpListener::bind(("127.0.0.1", *p)).await.ok();
        if porta.is_some() {
            break;
        }
    }
    let porta = porta.ok_or("Outro programa está a usar as portas de que o editor precisa. Fecha-o e tenta outra vez.")?;
    let volta = format!("http://127.0.0.1:{}/envato", porta.local_addr().map_err(|e| e.to_string())?.port());
    let i: Inicio = pedir(hub, json!({ "accao": "iniciar", "volta": volta })).await?;
    abrir(&endereco(&i.url)?)?;
    let codigo = esperar_volta(porta, i.estado.clone()).await?;
    pedir::<Qualquer>(hub, json!({ "accao": "terminar", "codigo": codigo, "estado": i.estado })).await.map(|_| ())
}

// ─── Guardar o ficheiro ─────────────────────────────────────────────────────

/// Imagens e ZIP ficam na pasta; música e vídeo entram também na biblioteca. Mais nada se aceita.
const OUTROS: [&str; 5] = ["jpg", "jpeg", "png", "webp", "zip"];

/// Um caminho novo na pasta: o nome da Envato, limpo, mais a licença (a biblioteca conhece os ficheiros pelo caminho).
fn caminho_livre(pasta: &Path, f: &FicheiroDaEnvato) -> Result<PathBuf, String> {
    let nome = Path::new(&f.nome);
    let ext = nome.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    if !OUTROS.contains(&ext.as_str()) && biblioteca::tipo_de(nome).is_none() {
        return Err("A Envato deu um tipo de ficheiro que o editor não usa. Está na tua conta Envato.".into());
    }
    let limpo = |t: &str| -> String {
        let t: String = t.chars().map(|c| if c.is_alphanumeric() || "-_ ".contains(c) { c } else { ' ' }).take(80).collect();
        t.split_whitespace().collect::<Vec<_>>().join(" ")
    };
    let base = format!("Envato {} {}", limpo(&nome.file_stem().unwrap_or_default().to_string_lossy()), limpo(f.licenca.as_deref().unwrap_or_default()));
    let base = base.trim();
    (1..1000)
        .map(|n| pasta.join(if n == 1 { format!("{base}.{ext}") } else { format!("{base} ({n}).{ext}") }))
        .find(|c| !c.exists())
        .ok_or_else(|| "Já há demasiados ficheiros com este nome.".into())
}

/// Cliente que só segue desvios para dentro da Envato.
fn cliente() -> Result<reqwest::Client, String> {
    let desvios = reqwest::redirect::Policy::custom(|a| if a.previous().len() < 5 && do_armazem(a.url()) { a.follow() } else { a.stop() });
    reqwest::Client::builder().redirect(desvios).connect_timeout(Duration::from_secs(15)).build().map_err(|e| e.to_string())
}

async fn descarregar(http: &reqwest::Client, url: Url, destino: &Path, maximo: u64) -> Result<(), String> {
    const CAIU: &str = "Não consegui descarregar da Envato. Carrega em «Guardar» outra vez: não volta a gastar.";
    let mut r = http.get(url).send().await.and_then(|r| r.error_for_status()).map_err(|_| CAIU)?;
    let no_disco = |e: std::io::Error| format!("Não consegui escrever no disco (cheio?): {e}");
    let parcial = destino.with_extension("parcial");
    let escrever = async {
        let mut f = tokio::fs::File::create(&parcial).await.map_err(no_disco)?;
        let (total, mut tenho) = (r.content_length(), 0u64);
        while let Some(b) = tokio::time::timeout(Duration::from_secs(60), r.chunk()).await.map_err(|_| CAIU)?.map_err(|_| CAIU)? {
            tenho += b.len() as u64;
            if tenho > maximo {
                return Err("O ficheiro é grande demais.".to_string());
            }
            f.write_all(&b).await.map_err(no_disco)?;
        }
        f.flush().await.map_err(no_disco)?;
        if tenho == 0 || total.is_some_and(|t| t != tenho) {
            return Err(CAIU.into());
        }
        drop(f);
        tokio::fs::rename(&parcial, destino).await.map_err(no_disco)
    };
    let feito = escrever.await;
    if feito.is_err() {
        let _ = tokio::fs::remove_file(&parcial).await;
    }
    feito
}

/// Entra na biblioteca como o que vem da pasta vigiada, mas já com as respostas dadas.
fn juntar_a_biblioteca(lista: &Path, caminho: &Path, f: &FicheiroDaEnvato, certificado: Option<String>) -> Result<(), String> {
    crate::corte::sitios::e_este_agora(caminho)?;
    let item = biblioteca::ler_item(caminho)?;
    let musica = item.tipo == Tipo::Musica;
    let origem = Some("envato".to_string());
    biblioteca::juntar(lista, vec![NaBiblioteca { origem, licenca: f.licenca.clone(), certificado, feito_com_ia: f.feito_com_ia, ..item }])?;
    if musica {
        let _ = biblioteca::contagem(lista, caminho); // sem batidas conta-se ao usar
    }
    Ok(())
}

fn ffmpeg(args: impl FnOnce(&mut std::process::Command), destino: &Path, porque: &str) -> Result<(), String> {
    let parcial = destino.with_extension("parcial.mp4");
    let mut c = ferramentas::comando("ffmpeg");
    c.args(["-v", "error", "-nostdin", "-y"]);
    args(&mut c);
    let r = c.args(["-movflags", "+faststart"]).arg(&parcial).output().map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    if !r.status.success() {
        let _ = std::fs::remove_file(&parcial);
        return Err(porque.into());
    }
    std::fs::rename(&parcial, destino).map_err(|e| format!("{porque}: {e}"))
}

/// Um plano parado feito de uma imagem, ao lado dela, com as cores de ecrã (Rec.709).
fn plano_da_imagem(imagem: &Path) -> Result<PathBuf, String> {
    let destino = imagem.with_extension("mp4");
    ffmpeg(
        |c| {
            c.args(["-loop", "1", "-framerate", "30", "-t", SEGUNDOS_DA_IMAGEM, "-i"]).arg(imagem);
            let escala = "scale='trunc(min(iw,2160)/2)*2':-2:out_color_matrix=bt709:out_range=tv,format=yuv420p,setsar=1";
            c.args(["-vf", &format!("{escala},{}", cor::ETIQUETAS_709)]);
            c.args(exportar::args_codificador(exportar::codificador()));
            c.args(["-pix_fmt", "yuv420p", "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-color_range", "tv"]);
        },
        &destino,
        "Não consegui abrir esta imagem",
    )?;
    Ok(destino)
}

/// Uma cópia leve na cache das cópias, o único sítio que o ecrã abre.
fn copia_para_ver(pasta: &Path, de: &Path, som: bool) -> Result<PathBuf, String> {
    let meta = std::fs::metadata(de).map_err(|e| e.to_string())?;
    let destino = pasta.join(format!("envato-{:016x}.mp4", copias::fnv1a(&format!("{}|{}", de.display(), meta.len()))));
    if destino.is_file() {
        return Ok(destino);
    }
    std::fs::create_dir_all(pasta).map_err(|e| format!("não consegui criar a cache: {e}"))?;
    ffmpeg(
        |c| {
            c.arg("-i").arg(de);
            if som {
                c.args(["-map", "0:a:0"]);
            } else {
                c.args(["-vf", "scale='trunc(min(iw,540)/2)*2':-2,format=yuv420p"]).args(copias::args_codificador(exportar::codificador(), 30));
            }
            c.args(["-c:a", "aac", "-b:a", "128k", "-ac", "2", "-ar", "48000"]);
        },
        &destino,
        "A Envato deu um ficheiro que não se lê",
    )?;
    Ok(destino)
}

/// O ficheiro de dentro do ZIP que serve para isto: do género certo e, entre esses, o maior (o completo, e não o corte de 30 s
/// nem a miniatura). Fica ao lado do ZIP, com o nome dele. `None`: não há nenhum.
fn do_zip(zip: &Path, uso: Uso) -> Result<Option<PathBuf>, String> {
    const NAO_ABRIU: &str = "Não consegui abrir o ZIP da Envato";
    let extensoes: &[&str] = match uso {
        // O WAV e o MP3 da mesma música vêm muitas vezes juntos: o maior é o WAV, sem perdas.
        Uso::Musica | Uso::Efeito | Uso::Voz => &["wav", "aif", "aiff", "flac", "mp3", "m4a"],
        Uso::Video => &["mp4", "mov", "webm", "mxf"],
        Uso::Imagem => &["jpg", "jpeg", "png", "webp"],
    };
    let ext = |n: &str| Path::new(n).extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let mut z = zip::ZipArchive::new(std::fs::File::open(zip).map_err(|e| e.to_string())?).map_err(|_| NAO_ABRIU)?;
    let mut melhor: Option<(usize, u64, String)> = None;
    for i in 0..z.len() {
        let f = z.by_index(i).map_err(|_| NAO_ABRIU)?;
        let nome = f.name().replace('\\', "/");
        let (curto, e) = (nome.rsplit('/').next().unwrap_or_default(), ext(&nome));
        // O macOS mete lá cópias com «._» que não são nada.
        if !f.is_file() || curto.starts_with('.') || nome.contains("__MACOSX") || !extensoes.contains(&e.as_str()) || biblioteca_nao_le(uso, curto) {
            continue;
        }
        if melhor.as_ref().is_none_or(|m| f.size() > m.1) {
            melhor = Some((i, f.size(), e));
        }
    }
    let Some((i, _, e)) = melhor else { return Ok(None) };
    let (destino, parcial) = (zip.with_extension(&e), zip.with_extension("parcial"));
    let mut copiar = || -> std::io::Result<u64> {
        use std::io::Read;
        let mut de = z.by_index(i).map_err(std::io::Error::other)?.take(MAXIMO_BYTES);
        let n = std::io::copy(&mut de, &mut std::fs::File::create(&parcial)?)?;
        std::fs::rename(&parcial, &destino)?;
        Ok(n)
    };
    copiar().map_err(|e| {
        let _ = std::fs::remove_file(&parcial);
        format!("{NAO_ABRIU} (disco cheio?): {e}")
    })?;
    Ok(Some(destino))
}
/// Um som ou vídeo que a biblioteca não conheça não entraria no vídeo.
fn biblioteca_nao_le(uso: Uso, nome: &str) -> bool {
    uso != Uso::Imagem && biblioteca::tipo_de(Path::new(nome)).is_none()
}

/// O que se descarregou, pronto a pôr no vídeo.
fn preparar(lista: &Path, cache: &Path, caminho: &Path, uso: Uso, f: &FicheiroDaEnvato, certificado: Option<String>) -> Result<Guardado, String> {
    let nome = |c: &Path| c.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let e = |x: &str| caminho.extension().is_some_and(|e| e.eq_ignore_ascii_case(x));
    let base = Guardado { caminho: caminho.to_string_lossy().into_owned(), nome: nome(caminho), certificado: certificado.clone(), ..Default::default() };
    if e("zip") {
        if let Some(dentro) = do_zip(caminho, uso)? {
            return preparar(lista, cache, &dentro, uso, f, certificado);
        }
        let aviso = format!("Veio num ZIP sem nada que o editor saiba usar aqui. Está em {}.", caminho.display());
        return Ok(Guardado { aviso: Some(aviso), ..base });
    }
    let som = matches!(uso, Uso::Musica | Uso::Efeito | Uso::Voz);
    let fim = if som || biblioteca::tipo_de(caminho).is_some() { caminho.to_path_buf() } else { plano_da_imagem(caminho)? };
    let duracao_ms = if som { musica::ler(&fim)?.duracao_ms } else { sondar::sondar(&fim)?.duracao_ms };
    // Os efeitos e as vozes não são músicas: não entram na lista delas.
    if !matches!(uso, Uso::Efeito | Uso::Voz) {
        juntar_a_biblioteca(lista, &fim, f, certificado)?;
    }
    let previa = copia_para_ver(cache, &fim, som).ok().map(|c| c.to_string_lossy().into_owned());
    Ok(Guardado { caminho: fim.to_string_lossy().into_owned(), nome: nome(&fim), duracao_ms, serve: true, previa, ..base })
}

/// O certificado vai para «Certificados», com o nome do ficheiro a que pertence. Se falhar, o ficheiro serve na mesma.
async fn guardar_certificado(http: &reqwest::Client, url: &str, de: &Path) -> Option<PathBuf> {
    let url = endereco_do_ficheiro(url).ok()?;
    let ext = Path::new(url.path()).extension().map(|e| e.to_string_lossy().to_lowercase()).filter(|e| ["pdf", "txt"].contains(&e.as_str())).unwrap_or("pdf".into());
    let pasta = de.parent()?.join("Certificados");
    tokio::fs::create_dir_all(&pasta).await.ok()?;
    let destino = pasta.join(format!("{}.{ext}", de.file_stem()?.to_string_lossy()));
    descarregar(http, url, &destino, 20 << 20).await.ok()?;
    Some(destino)
}

// ─── Comandos ───────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn hub_envato_estado(hub: tauri::State<'_, ClienteDoHub>) -> Result<EstadoDaEnvato, Falha> {
    pedir(&hub, json!({ "accao": "estado" })).await
}

/// Abre a página da Envato no navegador e espera por ela (até 5 minutos). Chamado outra vez, larga a espera anterior.
#[tauri::command]
pub async fn hub_envato_ligar(app: tauri::AppHandle, hub: tauri::State<'_, ClienteDoHub>) -> Result<(), Falha> {
    static ANTERIOR: Mutex<Option<oneshot::Sender<()>>> = Mutex::new(None);
    let (larga, largada) = oneshot::channel();
    // Substituir o anterior deita-o fora, e a espera dele acaba.
    *ANTERIOR.lock().unwrap_or_else(|e| e.into_inner()) = Some(larga);
    use tauri_plugin_opener::OpenerExt;
    let abrir = |u: &Url| {
        if em_teste() {
            // A fazer de navegador: a página a fingir autoriza e volta logo.
            tauri::async_runtime::spawn(reqwest::get(u.clone()));
            return Ok(());
        }
        app.opener().open_url(u.as_str(), None::<&str>).map_err(|e| format!("Não consegui abrir o navegador: {e}"))
    };
    tokio::select! {
        r = ligar(&hub, &PORTAS, abrir) => r,
        _ = largada => Err("Começaste outra ligação.".into()),
    }
}

/// `true`: a Envato também anulou a autorização. `false`: apagou-se do Hub, e na Envato acaba por si.
#[tauri::command]
pub async fn hub_envato_desligar(hub: tauri::State<'_, ClienteDoHub>) -> Result<bool, Falha> {
    #[derive(Deserialize)]
    struct R {
        revogada: bool,
    }
    pedir::<R>(&hub, json!({ "accao": "desligar" })).await.map(|r| r.revogada)
}

#[tauri::command]
pub async fn hub_envato_procurar(hub: tauri::State<'_, ClienteDoHub>, texto: String, tipo: String) -> Result<Vec<ItemDaEnvato>, Falha> {
    #[derive(Deserialize)]
    struct R {
        itens: Vec<ItemDaEnvato>,
    }
    pedir::<R>(&hub, json!({ "accao": "procurar", "texto": texto, "tipo": tipo })).await.map(|r| r.itens)
}

#[derive(Debug, Clone, Serialize)]
pub struct Amostra {
    /// Cópia na cache, para o ecrã tocar ou mostrar.
    pub caminho: String,
    /// Do som: o que o visor precisa para o tocar com o vídeo, e as batidas (só de uma música).
    pub musica: Option<Musica>,
    pub contagem: Option<Contagem>,
}

/// A amostra de um item, para ouvir ou ver antes de licenciar. Um item de cada vez, quando a pessoa carrega.
#[tauri::command]
pub async fn hub_envato_amostra(app: tauri::AppHandle, url: String, uso: Uso) -> Result<Amostra, Falha> {
    let cache = copias::pasta(&app)?;
    amostra(&cache, &url, uso).await
}

async fn amostra(cache: &Path, url: &str, uso: Uso) -> Result<Amostra, Falha> {
    let url = endereco(url)?;
    tokio::fs::create_dir_all(cache).await.map_err(|e| format!("não consegui criar a cache: {e}"))?;
    // O nome não pode mudar com a parte que caduca do endereço.
    let chave = copias::fnv1a(&url.as_str()[..url.as_str().find('?').unwrap_or(url.as_str().len())]);
    let pronta = cache.join(format!("envato-amostra-{chave:016x}.mp4"));
    let som = matches!(uso, Uso::Musica | Uso::Efeito | Uso::Voz);
    if !pronta.is_file() {
        let bruta = cache.join(format!("envato-amostra-{chave:016x}.bruta"));
        descarregar(&cliente()?, url, &bruta, MAXIMO_DA_AMOSTRA).await.map_err(|_| Falha::de("sem_rede", "Não consegui ir buscar a amostra à Envato. Tenta outra vez."))?;
        let (b, p, c) = (bruta.clone(), pronta.clone(), cache.to_path_buf());
        let feita = tauri::async_runtime::spawn_blocking(move || copia_para_ver(&c, &b, som).and_then(|f| std::fs::rename(f, p).map_err(|e| e.to_string()))).await;
        let _ = tokio::fs::remove_file(&bruta).await;
        feita.map_err(|e| e.to_string())??;
    }
    tauri::async_runtime::spawn_blocking(move || {
        let musica = som.then(|| musica::ler(&pronta)).transpose()?;
        let contagem = (uso == Uso::Musica).then(|| crate::ritmo::contar(&pronta).ok()).flatten();
        Ok(Amostra { caminho: pronta.to_string_lossy().into_owned(), musica, contagem })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Quanto custa gerar isto. Não gasta.
#[tauri::command]
pub async fn hub_envato_custo(hub: tauri::State<'_, ClienteDoHub>, tipo: Uso, texto: String, formato: String) -> Result<Custo, Falha> {
    pedir(&hub, json!({ "accao": "custo", "tipo": tipo, "texto": texto, "formato": formato })).await
}

/// Como está uma geração que ficou a fazer-se. Não gasta.
#[tauri::command]
pub async fn hub_envato_acompanhar(hub: tauri::State<'_, ClienteDoHub>, pedido: String) -> Result<Geracao, Falha> {
    pedir(&hub, json!({ "accao": "acompanhar", "pedido": pedido })).await
}

/// A página de um item, no navegador, para ver ou ouvir antes de licenciar.
#[tauri::command]
pub async fn hub_envato_ver(app: tauri::AppHandle, pagina: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener().open_url(endereco(&pagina)?.as_str(), None::<&str>).map_err(|e| format!("Não consegui abrir o navegador: {e}"))
}

/// `pedido`: um número novo por cada confirmação da pessoa; o Hub nunca faz o mesmo duas vezes.
#[tauri::command]
pub async fn hub_envato_licenciar(
    hub: tauri::State<'_, ClienteDoHub>,
    pedido: String,
    confirmado: bool,
    item: String,
    projecto: String,
    peca: Option<String>,
) -> Result<FicheiroDaEnvato, Falha> {
    pedir(&hub, json!({ "accao": "licenciar", "pedido": pedido, "confirmado": confirmado, "item": item, "projecto": projecto, "peca": peca })).await
}

#[tauri::command]
pub async fn hub_envato_gerar(
    hub: tauri::State<'_, ClienteDoHub>,
    pedido: String,
    confirmado: bool,
    tipo: Uso,
    texto: String,
    peca: Option<String>,
    formato: String,
    maximo: Option<f64>,
) -> Result<Geracao, Falha> {
    // A Envato só aceita um máximo inteiro.
    let maximo = maximo.map(|m| m.ceil() as u64);
    pedir(&hub, json!({ "formato": formato, "maximo": maximo, "accao": "gerar", "pedido": pedido, "confirmado": confirmado, "tipo": tipo, "texto": texto, "peca": peca })).await
}

/// Descarrega o que já se licenciou ou gerou para «Documentos/HN Estúdio/Envato» (pasta permanente: os projectos guardam o
/// caminho). Pode repetir-se: não gasta.
#[tauri::command]
pub async fn hub_envato_guardar(app: tauri::AppHandle, ficheiro: FicheiroDaEnvato, uso: Uso) -> Result<Guardado, Falha> {
    let pasta = app.path().document_dir().map_err(|e| e.to_string())?.join("HN Estúdio").join("Envato");
    let url = endereco_do_ficheiro(&ficheiro.url)?;
    tokio::fs::create_dir_all(&pasta).await.map_err(|e| format!("Não consegui criar {}: {e}", pasta.display()))?;
    let destino = caminho_livre(&pasta, &ficheiro)?;
    let http = cliente()?;
    descarregar(&http, url, &destino, MAXIMO_BYTES).await?;
    let certificado = match &ficheiro.certificado {
        Some(u) => guardar_certificado(&http, u, &destino).await,
        None => None,
    };
    let faltou = ficheiro.certificado.is_some() && certificado.is_none();
    let (lista, cache) = (biblioteca::ficheiro(&app)?, copias::pasta(&app)?);
    let mut g = tauri::async_runtime::spawn_blocking(move || preparar(&lista, &cache, &destino, uso, &ficheiro, certificado.map(|c| c.to_string_lossy().into_owned())))
        .await
        .map_err(|e| e.to_string())??;
    if faltou {
        let aviso = "O certificado da licença não veio: está na tua conta Envato.";
        g.aviso = Some(g.aviso.map_or(aviso.into(), |a| format!("{a} {aviso}")));
    }
    Ok(g)
}

#[cfg(test)]
mod testes {
    use super::*;
    use axum::{extract::State, routing::post, Json, Router};
    use std::sync::Arc;

    type Pedidos = Arc<Mutex<Vec<Value>>>;
    async fn servir(r: Router) -> String {
        let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(l, r).await.unwrap() });
        base
    }
    fn ficheiro(nome: &str) -> FicheiroDaEnvato {
        FicheiroDaEnvato { url: "https://download.envatousercontent.com/x".into(), nome: nome.into(), licenca: Some("LIC/1".into()), creditos: None, certificado: None, feito_com_ia: true }
    }
    fn pasta() -> PathBuf {
        let p = std::env::temp_dir().join(format!("hn-envato-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn so_enderecos_da_envato() {
        for bom in ["https://app.envato.com/oauth?x=1", "https://envato.com/", "https://a.b.envatousercontent.com/f.wav"] {
            assert!(endereco(bom).is_ok(), "{bom}");
        }
        for mau in ["http://app.envato.com/", "https://mauenvato.com/", "https://envato.com.mau.pt/", "https://envato.com:8443/", "https://envato.com@mau.pt/", "file:///c:/x", "x"] {
            assert!(endereco(mau).is_err() && endereco_do_ficheiro(mau).is_err(), "{mau}");
        }
        // O armazém serve para descarregar, nunca para abrir no navegador.
        let s3 = "https://x.s3.us-east-1.amazonaws.com/f?X-Amz-Signature=1";
        assert!(endereco_do_ficheiro(s3).is_ok() && endereco(s3).is_err());
    }

    /// Volta com o `state` errado, depois com o certo; o Hub recebe o código e a mesma volta que se lhe disse.
    #[tokio::test]
    async fn liga_a_conta_pelo_navegador() {
        let pedidos = Pedidos::default();
        let r = Router::new()
            .route(
                "/functions/v1/editor-envato",
                post(|State(p): State<Pedidos>, Json(c): Json<Value>| async move {
                    p.lock().unwrap().push(c.clone());
                    Json(match c["accao"].as_str() {
                        Some("iniciar") => json!({ "url": "https://app.envato.com/oauth/authorize", "estado": "E1" }),
                        _ => json!({ "ligada": true }),
                    })
                }),
            )
            .with_state(pedidos.clone());
        let hub = ClienteDoHub::de_teste(&servir(r).await);
        let p = pedidos.clone();
        ligar(&hub, &[0], move |u| {
            assert_eq!(u.host_str(), Some("app.envato.com"));
            let volta = p.lock().unwrap()[0]["volta"].as_str().unwrap().to_string();
            tokio::spawn(async move {
                assert_eq!(reqwest::get(format!("{volta}?code=MAU&state=outro")).await.unwrap().status(), 400);
                let r = reqwest::get(format!("{volta}?code=C1&state=E1")).await.unwrap();
                assert!(r.text().await.unwrap().contains("voltar ao HN Estúdio"));
            });
            Ok(())
        })
        .await
        .unwrap();
        let p = pedidos.lock().unwrap();
        assert_eq!((p.len(), &p[1]), (2, &json!({ "accao": "terminar", "codigo": "C1", "estado": "E1" })));
    }

    #[tokio::test]
    async fn quem_nao_autoriza_le_porque() {
        let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let onde = l.local_addr().unwrap();
        let (r, _) = tokio::join!(esperar_volta(l, "E".into()), async { reqwest::get(format!("http://{onde}/envato?error=access_denied&state=E")).await.unwrap() });
        assert!(r.unwrap_err().contains("Não autorizaste"));
    }

    #[tokio::test]
    async fn o_erro_que_chega_tarde_e_o_pedido_que_pode_ter_gasto() {
        let r = Router::new().route("/functions/v1/editor-envato", post(|Json(c): Json<Value>| async move { if c["accao"] == "gerar" { "   lixo" } else { "   {\"error\":\"Já não tens créditos.\",\"codigo\":\"sem_creditos\"}" } }));
        let hub = ClienteDoHub::de_teste(&servir(r).await);
        assert_eq!(pedir::<Qualquer>(&hub, json!({ "accao": "prever" })).await.err().unwrap(), Falha::de("sem_creditos", "Já não tens créditos."));
        assert_eq!(pedir::<Qualquer>(&hub, json!({ "accao": "gerar", "confirmado": true })).await.err().unwrap(), Falha::de("talvez_feito", TALVEZ_FEITO));
        // Hub em baixo: sem ligação, nada se gastou.
        let sem = ClienteDoHub::de_teste("http://127.0.0.1:9");
        assert_eq!(pedir::<Qualquer>(&sem, json!({ "accao": "gerar", "confirmado": true })).await.err().unwrap().codigo.as_deref(), Some("sem_rede"));
        let ninguem = ClienteDoHub::default();
        assert_eq!(pedir::<Qualquer>(&ninguem, json!({ "accao": "estado" })).await.err().unwrap().codigo.as_deref(), Some("sem_sessao"));
    }

    #[test]
    fn o_servidor_a_fingir_so_pode_ser_este_computador() {
        assert!(neste_computador("http://127.0.0.1:4555").is_some());
        for mau in ["https://app.envato.com", "http://127.0.0.1", "http://127.0.0.1.mau.pt:80", "http://envato.com:4555", "http://127.0.0.1:1@envato.com:4555", ""] {
            assert!(neste_computador(mau).is_none(), "{mau}");
        }
        assert!(!em_teste(), "sem a variável, nada disto existe");
    }

    #[test]
    fn a_geracao_le_se_pronta_ou_a_fazer() {
        assert_eq!(serde_json::from_value::<Geracao>(json!({ "a_fazer": true })).unwrap(), Geracao::AFazer { a_fazer: true });
        let f = serde_json::to_value(ficheiro("x.wav")).unwrap();
        assert!(matches!(serde_json::from_value::<Geracao>(f).unwrap(), Geracao::Pronta(_)));
        assert!(serde_json::from_value::<Geracao>(json!({ "outra": 1 })).is_err());
    }

    /// Uma imagem entra como plano parado, um efeito não vai para a lista das músicas, um ZIP diz-se.
    #[test]
    fn cada_coisa_fica_pronta_para_o_sitio_dela() {
        let p = pasta();
        let gerar = |args: &[&str], nome: &str| {
            let f = p.join(nome);
            assert!(std::process::Command::new("ffmpeg").args(["-v", "error", "-y", "-f", "lavfi", "-i"]).args(args).arg(&f).status().unwrap().success());
            f
        };
        let (lista, cache) = (p.join("biblioteca.json"), p.join("cache"));
        let conhecidos = || biblioteca::juntar(&lista, vec![]).unwrap();
        let imagem = gerar(&["color=c=red:s=301x201:d=1", "-frames:v", "1"], "Neve.png");
        let g = preparar(&lista, &cache, &imagem, Uso::Imagem, &ficheiro("Neve.png"), Some("c.pdf".into())).unwrap();
        assert_eq!((g.nome.as_str(), g.serve, g.certificado.as_deref()), ("Neve.mp4", true, Some("c.pdf")));
        assert!((5900..=6100).contains(&g.duracao_ms), "{}", g.duracao_ms);
        assert!(Path::new(&g.previa.unwrap()).starts_with(&cache));
        assert_eq!(sondar::sondar(Path::new(&g.caminho)).unwrap().cor.curva.as_deref(), Some("rec709"));
        assert_eq!((conhecidos()[0].tipo, conhecidos()[0].certificado.clone()), (Tipo::Video, Some("c.pdf".into())));
        let efeito = gerar(&["sine=d=0.3"], "Sino.wav");
        assert!((250..=350).contains(&preparar(&lista, &cache, &efeito, Uso::Efeito, &ficheiro("Sino.wav"), None).unwrap().duracao_ms));
        assert_eq!(conhecidos().len(), 1);
        // O que se licencia vem num ZIP: tira-se o ficheiro completo, não o corte nem o lixo do macOS.
        let mut z = zip::ZipWriter::new(std::fs::File::create(p.join("Natal.zip")).unwrap());
        let curto = gerar(&["sine=d=0.2"], "curto.wav");
        let completo = gerar(&["sine=d=0.9"], "completo.wav");
        for (nome, de) in [("../Natal/curto.wav", &curto), ("Natal/completo.wav", &completo), ("__MACOSX/Natal/._completo.wav", &completo), ("Natal/licenca.txt", &completo)] {
            z.start_file(nome, zip::write::SimpleFileOptions::default()).unwrap();
            std::io::Write::write_all(&mut z, &std::fs::read(de).unwrap()).unwrap();
        }
        z.finish().unwrap();
        let g = preparar(&lista, &cache, &p.join("Natal.zip"), Uso::Efeito, &ficheiro("Natal.zip"), None).unwrap();
        assert_eq!((g.caminho.clone(), g.serve), (p.join("Natal.wav").to_string_lossy().into_owned(), true));
        assert!((850..=950).contains(&g.duracao_ms), "{}", g.duracao_ms);
        let mut z = zip::ZipWriter::new(std::fs::File::create(p.join("x.zip")).unwrap());
        z.start_file("fonte.psd", zip::write::SimpleFileOptions::default()).unwrap();
        z.finish().unwrap();
        let z = preparar(&lista, &cache, &p.join("x.zip"), Uso::Musica, &ficheiro("x.zip"), None).unwrap();
        assert!(!z.serve && z.aviso.unwrap().contains("ZIP"));
        std::fs::remove_dir_all(p).unwrap();
    }

    #[test]
    fn os_nomes_da_envato_nao_saem_da_pasta() {
        let p = pasta();
        let c = caminho_livre(&p, &ficheiro("../../Neve: leve.WAV")).unwrap();
        assert_eq!(c, p.join("Envato Neve leve LIC 1.wav"));
        std::fs::write(&c, b"x").unwrap();
        assert_eq!(caminho_livre(&p, &ficheiro("Neve leve.wav")).unwrap(), p.join("Envato Neve leve LIC 1 (2).wav"));
        for mau in ["x.exe", "x", "x.wav.lnk"] {
            assert!(caminho_livre(&p, &ficheiro(mau)).is_err(), "{mau}");
        }
        std::fs::remove_dir_all(p).unwrap();
    }

    #[tokio::test]
    async fn descarrega_e_entra_na_biblioteca_com_as_respostas_dadas() {
        let p = pasta();
        let som = p.join("fonte.wav");
        assert!(std::process::Command::new("ffmpeg").args(["-v", "error", "-y", "-f", "lavfi", "-i", "sine=d=1"]).arg(&som).status().unwrap().success());
        let bytes = std::fs::read(&som).unwrap();
        let base = servir(Router::new().route("/x", axum::routing::get(move || async move { bytes })).route("/vazio", axum::routing::get(|| async { "" }))).await;
        let http = reqwest::Client::new();
        let f = ficheiro("Leve.wav");
        let destino = caminho_livre(&p, &f).unwrap();
        assert!(descarregar(&http, Url::parse(&format!("{base}/vazio")).unwrap(), &destino, MAXIMO_BYTES).await.unwrap_err().contains("não volta a gastar"));
        assert!(!destino.exists() && !destino.with_extension("parcial").exists());
        descarregar(&http, Url::parse(&format!("{base}/x")).unwrap(), &destino, 10).await.unwrap_err();
        descarregar(&http, Url::parse(&format!("{base}/x")).unwrap(), &destino, MAXIMO_BYTES).await.unwrap();
        let lista = p.join("biblioteca.json");
        juntar_a_biblioteca(&lista, &destino, &f, None).unwrap();
        let v = biblioteca::juntar(&lista, vec![]).unwrap();
        assert_eq!((v[0].origem.as_deref(), v[0].licenca.as_deref(), v[0].feito_com_ia, v[0].por_perguntar), (Some("envato"), Some("LIC/1"), true, false));
        std::fs::remove_dir_all(p).unwrap();
    }
}
