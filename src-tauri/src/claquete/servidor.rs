//! Servidor pequeno, só na rede local, para o telemóvel do Davi: lista de planos,
//! «Gravei este take» e o QR da claquete.
//!
//! Segurança:
//! - só aceita ligações de endereços da rede local (192.168.x, 10.x, 172.16–31.x, link-local, o próprio PC);
//! - o telemóvel tem de mostrar o código de emparelhamento que está no ecrã do PC; à 5.ª tentativa
//!   errada o código muda; depois recebe uma senha aleatória que manda em cada pedido;
//! - nada sai para a internet: não há ligação ao Hub daqui.

use std::net::{IpAddr, SocketAddr, UdpSocket};
use std::sync::Arc;

use axum::extract::{ConnectInfo, Query, Request, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;
use tokio::net::TcpListener;
use tokio::sync::oneshot;

use super::codigo_qr::{svg_de, RefClaquete};
use super::Nucleo;

const PAGINA: &str = include_str!("../../../telemovel/index.html");
/// Portas tentadas por ordem (se a primeira estiver ocupada noutro programa).
pub const PORTAS: std::ops::RangeInclusive<u16> = 8737..=8746;

pub struct ServidorLigado {
    pub porta: u16,
    parar: Option<oneshot::Sender<()>>,
}

impl ServidorLigado {
    pub fn desligar(mut self) {
        if let Some(p) = self.parar.take() {
            let _ = p.send(());
        }
    }
}

/// Endereço do PC na rede local (o que o telemóvel usa). Não envia nada: o «connect» de UDP
/// só escolhe a placa de rede que seria usada.
pub fn ip_na_rede_local() -> Option<IpAddr> {
    let s = UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect("192.168.255.255:9").or_else(|_| s.connect("10.255.255.255:9")).ok()?;
    let ip = s.local_addr().ok()?.ip();
    (!ip.is_unspecified()).then_some(ip)
}

pub fn e_rede_local(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => v4.is_private() || v4.is_loopback() || v4.is_link_local(),
        IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return e_rede_local(IpAddr::V4(v4));
            }
            let s = v6.segments()[0];
            v6.is_loopback() || (s & 0xffc0) == 0xfe80 || (s & 0xfe00) == 0xfc00
        }
    }
}

pub async fn ligar(nucleo: Arc<Nucleo>) -> Result<ServidorLigado, String> {
    let mut ultimo_erro = String::new();
    for porta in PORTAS {
        match TcpListener::bind(("0.0.0.0", porta)).await {
            Ok(ouvinte) => {
                let (tx, rx) = oneshot::channel::<()>();
                let app = rotas(nucleo);
                tokio::spawn(async move {
                    let _ = axum::serve(ouvinte, app.into_make_service_with_connect_info::<SocketAddr>())
                        .with_graceful_shutdown(async {
                            let _ = rx.await;
                        })
                        .await;
                });
                return Ok(ServidorLigado { porta, parar: Some(tx) });
            }
            Err(e) => ultimo_erro = e.to_string(),
        }
    }
    Err(format!("nenhuma porta livre entre {} e {}: {ultimo_erro}", PORTAS.start(), PORTAS.end()))
}

pub fn rotas(nucleo: Arc<Nucleo>) -> Router {
    Router::new()
        .route("/", get(|| async { Html(PAGINA) }))
        .route("/api/emparelhar", post(emparelhar))
        .route("/api/estado", get(estado))
        .route("/api/take", post(marcar_take))
        .route("/api/desfazer", post(desfazer_take))
        .route("/api/qr", get(qr))
        .route("/api/cena", post(nova_cena))
        .route("/api/plano", post(novo_plano))
        .layer(middleware::from_fn(so_rede_local))
        .with_state(nucleo)
}

async fn so_rede_local(ConnectInfo(quem): ConnectInfo<SocketAddr>, pedido: Request, seguinte: Next) -> Response {
    if !e_rede_local(quem.ip()) {
        return (StatusCode::FORBIDDEN, "Só na rede local.").into_response();
    }
    let mut r = seguinte.run(pedido).await;
    r.headers_mut().insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    r
}

fn erro(estado: StatusCode, msg: &str) -> Response {
    (estado, Json(json!({ "erro": msg }))).into_response()
}

fn autorizado(n: &Nucleo, h: &HeaderMap) -> bool {
    let senha = h.get("x-hn-senha").and_then(|v| v.to_str().ok()).unwrap_or("");
    n.emparelhamento.lock().unwrap().senha_valida(senha)
}

#[derive(Deserialize)]
struct PedidoEmparelhar {
    codigo: String,
}

async fn emparelhar(State(n): State<Arc<Nucleo>>, Json(p): Json<PedidoEmparelhar>) -> Response {
    let resultado = n.emparelhamento.lock().unwrap().tentar(&p.codigo);
    if resultado.is_some() {
        n.guardar_telemovel();
    }
    n.avisar("emparelhamento");
    match resultado {
        Some(senha) => Json(json!({ "senha": senha })).into_response(),
        None => erro(StatusCode::FORBIDDEN, "Código errado. Vê o código no ecrã do computador."),
    }
}

async fn estado(State(n): State<Arc<Nucleo>>, h: HeaderMap) -> Response {
    if !autorizado(&n, &h) {
        return erro(StatusCode::UNAUTHORIZED, "Por emparelhar");
    }
    let d = n.dados.lock().unwrap();
    let listas: Vec<_> = d.listas.iter().filter(|l| !l.fora_da_fila).collect();
    Json(json!({ "listas": listas, "falta_filmar": d.falta_filmar() })).into_response()
}

async fn marcar_take(State(n): State<Arc<Nucleo>>, h: HeaderMap, Json(r): Json<RefClaquete>) -> Response {
    if !autorizado(&n, &h) {
        return erro(StatusCode::UNAUTHORIZED, "Por emparelhar");
    }
    let res = n.dados.lock().unwrap().marcar_gravado(&r, super::agora());
    match res {
        Ok(()) => {
            n.mudou();
            Json(json!({ "ok": true })).into_response()
        }
        Err(e) => erro(StatusCode::BAD_REQUEST, &e.to_string()),
    }
}

async fn desfazer_take(State(n): State<Arc<Nucleo>>, h: HeaderMap, Json(r): Json<RefClaquete>) -> Response {
    if !autorizado(&n, &h) {
        return erro(StatusCode::UNAUTHORIZED, "Por emparelhar");
    }
    let res = n.dados.lock().unwrap().desmarcar(&r);
    match res {
        Ok(true) => {
            n.mudou();
            Json(json!({ "ok": true })).into_response()
        }
        Ok(false) => erro(StatusCode::CONFLICT, "Esse take já tem bruto importado; não se desfaz daqui."),
        Err(e) => erro(StatusCode::BAD_REQUEST, &e.to_string()),
    }
}

#[derive(Deserialize)]
struct PedidoCena {
    peca_id: String,
    titulo: String,
}

#[derive(Deserialize)]
struct PedidoPlano {
    peca_id: String,
    cena: u32,
    descricao: String,
}

/// O Davi também cria cenas e planos no telemóvel (decisão do Diogo, 21/12: as cenas vivem só no editor).
async fn nova_cena(State(n): State<Arc<Nucleo>>, h: HeaderMap, Json(p): Json<PedidoCena>) -> Response {
    if !autorizado(&n, &h) {
        return erro(StatusCode::UNAUTHORIZED, "Por emparelhar");
    }
    let r = n.dados.lock().unwrap().adicionar_cena(&p.peca_id, &p.titulo);
    match r {
        Ok(numero) => {
            n.mudou();
            Json(json!({ "cena": numero })).into_response()
        }
        Err(e) => erro(StatusCode::BAD_REQUEST, &e.to_string()),
    }
}

async fn novo_plano(State(n): State<Arc<Nucleo>>, h: HeaderMap, Json(p): Json<PedidoPlano>) -> Response {
    if !autorizado(&n, &h) {
        return erro(StatusCode::UNAUTHORIZED, "Por emparelhar");
    }
    let r = n.dados.lock().unwrap().adicionar_plano(&p.peca_id, p.cena, &p.descricao);
    match r {
        Ok(numero) => {
            n.mudou();
            Json(json!({ "plano": numero })).into_response()
        }
        Err(e) => erro(StatusCode::BAD_REQUEST, &e.to_string()),
    }
}

async fn qr(State(n): State<Arc<Nucleo>>, h: HeaderMap, Query(r): Query<RefClaquete>) -> Response {
    if !autorizado(&n, &h) {
        return erro(StatusCode::UNAUTHORIZED, "Por emparelhar");
    }
    match svg_de(&r.texto()) {
        Ok(svg) => ([(header::CONTENT_TYPE, "image/svg+xml")], svg).into_response(),
        Err(e) => erro(StatusCode::INTERNAL_SERVER_ERROR, &e),
    }
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::net::{Ipv4Addr, Ipv6Addr};

    #[test]
    fn rede_local() {
        assert!(e_rede_local(IpAddr::V4(Ipv4Addr::new(192, 168, 1, 20))));
        assert!(e_rede_local(IpAddr::V4(Ipv4Addr::new(10, 0, 0, 5))));
        assert!(e_rede_local(IpAddr::V4(Ipv4Addr::new(172, 20, 0, 5))));
        assert!(e_rede_local(IpAddr::V4(Ipv4Addr::LOCALHOST)));
        assert!(!e_rede_local(IpAddr::V4(Ipv4Addr::new(8, 8, 8, 8))));
        assert!(!e_rede_local(IpAddr::V4(Ipv4Addr::new(172, 32, 0, 1))));
        assert!(e_rede_local(IpAddr::V6("fe80::1".parse::<Ipv6Addr>().unwrap())));
        assert!(e_rede_local(IpAddr::V6("::ffff:192.168.0.3".parse::<Ipv6Addr>().unwrap())));
        assert!(!e_rede_local(IpAddr::V6("2001:4860::8888".parse::<Ipv6Addr>().unwrap())));
    }

    /// Liga o servidor de verdade e faz o percurso do telemóvel por HTTP.
    #[tokio::test]
    async fn percurso_do_telemovel() {
        let nucleo = Arc::new(Nucleo::em_memoria(super::super::modelo::dados_de_exemplo()));
        let s = ligar(nucleo.clone()).await.unwrap();
        let base = format!("http://127.0.0.1:{}", s.porta);
        let codigo = nucleo.emparelhamento.lock().unwrap().codigo.clone();

        let (st, pagina) = http("GET", &format!("{base}/"), None, None).await;
        assert_eq!(st, 200);
        assert!(pagina.contains("HN Estúdio"));

        let (st, _) = http("GET", &format!("{base}/api/estado"), None, None).await;
        assert_eq!(st, 401);
        let (st, _) = http("POST", &format!("{base}/api/emparelhar"), None, Some(r#"{"codigo":"000000x"}"#)).await;
        assert_eq!(st, 403);
        let (st, corpo) =
            http("POST", &format!("{base}/api/emparelhar"), None, Some(&format!(r#"{{"codigo":"{codigo}"}}"#))).await;
        assert_eq!(st, 200);
        let senha = serde_json::from_str::<serde_json::Value>(&corpo).unwrap()["senha"].as_str().unwrap().to_string();

        let take = r#"{"peca_id":"exemplo-1","cena":1,"plano":2,"take":1}"#;
        let (st, _) = http("POST", &format!("{base}/api/take"), Some(&senha), Some(take)).await;
        assert_eq!(st, 200);
        assert_eq!(nucleo.dados.lock().unwrap().listas[0].cenas[0].planos[1].takes.len(), 1);

        let (st, svg) =
            http("GET", &format!("{base}/api/qr?peca_id=exemplo-1&cena=1&plano=2&take=2"), Some(&senha), None).await;
        assert_eq!(st, 200);
        assert!(svg.contains("<svg"));

        let (st, _) = http("POST", &format!("{base}/api/desfazer"), Some(&senha), Some(take)).await;
        assert_eq!(st, 200);
        assert!(nucleo.dados.lock().unwrap().listas[0].cenas[0].planos[1].takes.is_empty());

        let (st, c) = http("POST", &format!("{base}/api/cena"), Some(&senha), Some(r#"{"peca_id":"exemplo-1","titulo":"Extra"}"#)).await;
        assert_eq!((st, c.as_str()), (200, r#"{"cena":5}"#));
        let (st, _) =
            http("POST", &format!("{base}/api/plano"), Some(&senha), Some(r#"{"peca_id":"exemplo-1","cena":5,"descricao":"De lado"}"#)).await;
        assert_eq!(st, 200);
        assert_eq!(nucleo.dados.lock().unwrap().listas[0].cenas[4].planos.len(), 2);
        let (st, _) = http("POST", &format!("{base}/api/cena"), None, Some(r#"{"peca_id":"exemplo-1","titulo":"X"}"#)).await;
        assert_eq!(st, 401);
        s.desligar();
    }

    /// Para ver a página do telemóvel num browser sem abrir o editor:
    /// `cargo test servidor_para_ver -- --ignored --nocapture` (fica ligado 5 minutos).
    #[tokio::test]
    #[ignore]
    async fn servidor_para_ver() {
        let mut dados = super::super::modelo::dados_de_exemplo();
        dados.listas[0].prazo = Some("2026-12-28".into());
        dados.listas[1].prazo = Some("2026-12-20".into()); // atrasada: aparece primeiro em «Falta filmar»
        let nucleo = Arc::new(Nucleo::em_memoria(dados));
        let s = ligar(nucleo.clone()).await.unwrap();
        let codigo = nucleo.emparelhamento.lock().unwrap().codigo.clone();
        println!("http://127.0.0.1:{}/#codigo={codigo}", s.porta);
        tokio::time::sleep(std::time::Duration::from_secs(300)).await;
        s.desligar();
    }

    /// Cliente HTTP mínimo (HTTP/1.0, sem bibliotecas a mais só para os testes).
    async fn http(metodo: &str, url: &str, senha: Option<&str>, corpo: Option<&str>) -> (u16, String) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let sem = url.trim_start_matches("http://");
        let (anfitriao, caminho) = sem.split_at(sem.find('/').unwrap());
        let mut c = tokio::net::TcpStream::connect(anfitriao).await.unwrap();
        let corpo = corpo.unwrap_or("");
        let mut pedido = format!("{metodo} {caminho} HTTP/1.0\r\nHost: {anfitriao}\r\nContent-Length: {}\r\n", corpo.len());
        if !corpo.is_empty() {
            pedido.push_str("Content-Type: application/json\r\n");
        }
        if let Some(s) = senha {
            pedido.push_str(&format!("x-hn-senha: {s}\r\n"));
        }
        pedido.push_str("\r\n");
        pedido.push_str(corpo);
        c.write_all(pedido.as_bytes()).await.unwrap();
        let mut resp = String::new();
        c.read_to_string(&mut resp).await.unwrap();
        let estado = resp.split_whitespace().nth(1).unwrap().parse().unwrap();
        let corpo = resp.split_once("\r\n\r\n").map(|x| x.1.to_string()).unwrap_or_default();
        (estado, corpo)
    }
}
