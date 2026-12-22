//! A Envato pelo Hub: cada pessoa liga a SUA conta, e o Hub é que fala com a Envato (função `editor-envato`). O editor abre
//! o navegador, recebe a volta neste computador e entrega-a ao Hub; nunca vê nem guarda a autorização.
//!
//! Escondido (`VITE_ENVATO`) e desligado no Hub até a Envato aceitar por escrito uma aplicação nossa.
//!
//! Licenciar e gerar gastam: só com `confirmado`, uma vez, e nunca se repetem sozinhos. Guardar o ficheiro é outro passo, e
//! esse pode repetir-se sem voltar a pagar.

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
use crate::ritmo::biblioteca::{self, Item as NaBiblioteca, Tipo};

/// As mesmas portas de `_shared/editorEnvato.ts` no Hub.
const PORTAS: [u16; 3] = [47811, 47812, 47813];
const ESPERAR_PELO_NAVEGADOR: Duration = Duration::from_secs(300);
/// Gerar um vídeo leva minutos; o Hub desiste antes disto.
const TEMPO: Duration = Duration::from_secs(390);
const MAXIMO_BYTES: u64 = 4 << 30;
const TALVEZ_FEITO: &str = "A ligação ao Hub caiu e a Envato pode ter feito o pedido. Vê na tua conta Envato antes de o repetires.";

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
}

/// O que se licenciou ou gerou, por descarregar.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct FicheiroDaEnvato {
    pub url: String,
    pub nome: String,
    pub licenca: Option<String>,
    pub creditos: Option<f64>,
    pub feito_com_ia: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Guardado {
    pub caminho: String,
    /// `musica` ou `video`: entrou na biblioteca. `None`: ficou só na pasta.
    pub tipo: Option<Tipo>,
}

async fn pedir<T: DeserializeOwned>(hub: &ClienteDoHub, corpo: Value) -> Result<T, String> {
    let gasta = corpo.get("confirmado").is_some();
    let caiu = |e: reqwest::Error| if gasta && !e.is_connect() { TALVEZ_FEITO.to_string() } else { sem_resposta(&e) };
    let s = hub.sessao_valida().await?;
    let r = hub
        .http
        .post(format!("{}/functions/v1/editor-envato", hub.base))
        .header("apikey", CHAVE_PUBLICA)
        .bearer_auth(&s.token)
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
        return Err(erro_da_funcao(estado.as_u16(), &texto));
    }
    serde_json::from_value(v).map_err(|_| if gasta { TALVEZ_FEITO.into() } else { "Resposta do Hub inesperada.".into() })
}

/// Só https e só nos domínios da Envato (o Hub já o conferiu; aqui abre-se ou descarrega-se neste computador).
fn da_envato(url: &Url) -> bool {
    let casa = url.host_str().unwrap_or_default();
    url.scheme() == "https" && url.port().is_none() && ["envato.com", "envatousercontent.com"].iter().any(|d| casa == *d || casa.strip_suffix(d).is_some_and(|r| r.ends_with('.')))
}
fn endereco(url: &str) -> Result<Url, String> {
    Url::parse(url).ok().filter(da_envato).ok_or_else(|| "Esse endereço não é da Envato.".into())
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

async fn ligar(hub: &ClienteDoHub, portas: &[u16], abrir: impl FnOnce(&Url) -> Result<(), String>) -> Result<(), String> {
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

async fn descarregar(http: &reqwest::Client, url: Url, destino: &Path) -> Result<(), String> {
    const CAIU: &str = "Não consegui descarregar da Envato. Carrega em «Guardar» outra vez: não volta a gastar.";
    let mut r = http.get(url).send().await.and_then(|r| r.error_for_status()).map_err(|_| CAIU)?;
    let no_disco = |e: std::io::Error| format!("Não consegui escrever no disco (cheio?): {e}");
    let parcial = destino.with_extension("parcial");
    let escrever = async {
        let mut f = tokio::fs::File::create(&parcial).await.map_err(no_disco)?;
        let (total, mut tenho) = (r.content_length(), 0u64);
        while let Some(b) = tokio::time::timeout(Duration::from_secs(60), r.chunk()).await.map_err(|_| CAIU)?.map_err(|_| CAIU)? {
            tenho += b.len() as u64;
            if tenho > MAXIMO_BYTES {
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
fn juntar_a_biblioteca(lista: &Path, caminho: &Path, f: &FicheiroDaEnvato) -> Result<Option<Tipo>, String> {
    let Some(tipo) = biblioteca::tipo_de(caminho) else { return Ok(None) };
    let item = biblioteca::ler_item(caminho)?;
    let origem = Some("envato".to_string());
    biblioteca::juntar(lista, vec![NaBiblioteca { origem, licenca: f.licenca.clone(), feito_com_ia: f.feito_com_ia, ..item }])?;
    if tipo == Tipo::Musica {
        let _ = biblioteca::contagem(lista, caminho); // sem batidas conta-se ao usar
    }
    Ok(Some(tipo))
}

// ─── Comandos ───────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn hub_envato_estado(hub: tauri::State<'_, ClienteDoHub>) -> Result<EstadoDaEnvato, String> {
    pedir(&hub, json!({ "accao": "estado" })).await
}

/// Abre a página da Envato no navegador e espera por ela (até 5 minutos). Chamado outra vez, larga a espera anterior.
#[tauri::command]
pub async fn hub_envato_ligar(app: tauri::AppHandle, hub: tauri::State<'_, ClienteDoHub>) -> Result<(), String> {
    static ANTERIOR: Mutex<Option<oneshot::Sender<()>>> = Mutex::new(None);
    let (larga, largada) = oneshot::channel();
    // Substituir o anterior deita-o fora, e a espera dele acaba.
    *ANTERIOR.lock().unwrap_or_else(|e| e.into_inner()) = Some(larga);
    use tauri_plugin_opener::OpenerExt;
    tokio::select! {
        r = ligar(&hub, &PORTAS, |u| app.opener().open_url(u.as_str(), None::<&str>).map_err(|e| format!("Não consegui abrir o navegador: {e}"))) => r,
        _ = largada => Err("Começaste outra ligação.".into()),
    }
}

/// `true`: a Envato também anulou a autorização. `false`: apagou-se do Hub, e na Envato acaba por si.
#[tauri::command]
pub async fn hub_envato_desligar(hub: tauri::State<'_, ClienteDoHub>) -> Result<bool, String> {
    #[derive(Deserialize)]
    struct R {
        revogada: bool,
    }
    pedir::<R>(&hub, json!({ "accao": "desligar" })).await.map(|r| r.revogada)
}

#[tauri::command]
pub async fn hub_envato_procurar(hub: tauri::State<'_, ClienteDoHub>, texto: String, tipo: String) -> Result<Vec<ItemDaEnvato>, String> {
    #[derive(Deserialize)]
    struct R {
        itens: Vec<ItemDaEnvato>,
    }
    pedir::<R>(&hub, json!({ "accao": "procurar", "texto": texto, "tipo": tipo })).await.map(|r| r.itens)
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
) -> Result<FicheiroDaEnvato, String> {
    pedir(&hub, json!({ "accao": "licenciar", "pedido": pedido, "confirmado": confirmado, "item": item, "projecto": projecto, "peca": peca })).await
}

#[tauri::command]
pub async fn hub_envato_gerar(
    hub: tauri::State<'_, ClienteDoHub>,
    pedido: String,
    confirmado: bool,
    tipo: String,
    texto: String,
    peca: Option<String>,
) -> Result<FicheiroDaEnvato, String> {
    pedir(&hub, json!({ "accao": "gerar", "pedido": pedido, "confirmado": confirmado, "tipo": tipo, "texto": texto, "peca": peca })).await
}

/// Descarrega o que já se licenciou ou gerou para «Documentos/HN Estúdio/Envato» (pasta permanente: os projectos guardam o
/// caminho). Pode repetir-se: não gasta.
#[tauri::command]
pub async fn hub_envato_guardar(app: tauri::AppHandle, ficheiro: FicheiroDaEnvato) -> Result<Guardado, String> {
    let pasta = app.path().document_dir().map_err(|e| e.to_string())?.join("HN Estúdio").join("Envato");
    let url = endereco(&ficheiro.url)?;
    tokio::fs::create_dir_all(&pasta).await.map_err(|e| format!("Não consegui criar {}: {e}", pasta.display()))?;
    let destino = caminho_livre(&pasta, &ficheiro)?;
    let desvios = reqwest::redirect::Policy::custom(|a| if a.previous().len() < 5 && da_envato(a.url()) { a.follow() } else { a.stop() });
    let http = reqwest::Client::builder().redirect(desvios).connect_timeout(Duration::from_secs(15)).build().map_err(|e| e.to_string())?;
    descarregar(&http, url, &destino).await?;
    let lista = biblioteca::ficheiro(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let tipo = juntar_a_biblioteca(&lista, &destino, &ficheiro)?;
        Ok(Guardado { caminho: destino.to_string_lossy().into_owned(), tipo })
    })
    .await
    .map_err(|e| e.to_string())?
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
        FicheiroDaEnvato { url: "https://download.envatousercontent.com/x".into(), nome: nome.into(), licenca: Some("LIC/1".into()), creditos: None, feito_com_ia: true }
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
            assert!(endereco(mau).is_err(), "{mau}");
        }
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
        let r = Router::new().route("/functions/v1/editor-envato", post(|Json(c): Json<Value>| async move { if c["accao"] == "gerar" { "   lixo" } else { "   {\"error\":\"A Envato recusou o pedido.\"}" } }));
        let hub = ClienteDoHub::de_teste(&servir(r).await);
        assert_eq!(pedir::<Qualquer>(&hub, json!({ "accao": "prever" })).await.err().unwrap(), "A Envato recusou o pedido.");
        assert_eq!(pedir::<Qualquer>(&hub, json!({ "accao": "gerar", "confirmado": true })).await.err().unwrap(), TALVEZ_FEITO);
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
        assert!(descarregar(&http, Url::parse(&format!("{base}/vazio")).unwrap(), &destino).await.unwrap_err().contains("não volta a gastar"));
        assert!(!destino.exists() && !destino.with_extension("parcial").exists());
        descarregar(&http, Url::parse(&format!("{base}/x")).unwrap(), &destino).await.unwrap();
        let lista = p.join("biblioteca.json");
        assert_eq!(juntar_a_biblioteca(&lista, &destino, &f).unwrap(), Some(Tipo::Musica));
        let v = biblioteca::juntar(&lista, vec![]).unwrap();
        assert_eq!((v[0].origem.as_deref(), v[0].licenca.as_deref(), v[0].feito_com_ia, v[0].por_perguntar), (Some("envato"), Some("LIC/1"), true, false));
        std::fs::remove_dir_all(p).unwrap();
    }
}
