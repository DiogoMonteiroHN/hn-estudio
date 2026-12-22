//! Contra um Hub e um Google a fingir (axum), com a subida retomável do Drive: 308 com `Range`, endereços que caducam, quedas.
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{Path as Rota, State};
use axum::http::{HeaderMap, Method};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, post};
use axum::{Json, Router};
use serde_json::Value;

use super::*;

const PECA: &str = "11111111-1111-4111-8111-111111111111";

#[derive(Default)]
struct Dentro {
    base: String,
    /// Por endereço: total e o que já chegou.
    sessoes: HashMap<String, (u64, Vec<u8>)>,
    /// Acabados: id → bytes.
    ficheiros: HashMap<String, Vec<u8>>,
    abertas: u32,
    /// Bytes que chegaram ao Google, contando repetidos.
    bytes_recebidos: usize,
    puts: usize,
    /// Falhar os PUT com estes números (a contar de 1): o Google guarda metade do bocado e responde 503.
    falhar: Vec<usize>,
    sempre_em_baixo: bool,
    apagadas: u32,
    lixo: Vec<String>,
    livre: Option<Value>,
    existe: Option<Value>,
    /// Troca um byte ao que chegou.
    estragar: bool,
    sem_confirmar: bool,
    pedidos: Vec<String>,
}
type M = Arc<Mutex<Dentro>>;

async fn hub_(State(m): State<M>, Json(c): Json<Value>) -> Response {
    let mut d = m.lock().unwrap();
    let accao = c["accao"].as_str().unwrap().to_string();
    d.pedidos.push(accao.clone());
    let erro = |s: u16, e: &str| (StatusCode::from_u16(s).unwrap(), Json(json!({ "error": e }))).into_response();
    match accao.as_str() {
        "livre" => match &d.livre {
            Some(l) => Json(json!({ "livre": l })).into_response(),
            None => (StatusCode::NOT_FOUND, "").into_response(),
        },
        "abrir" => {
            assert_eq!((c["peca"].as_str(), c["tipo"].as_str(), c["acesso"].as_str()), (Some(PECA), Some("video/mp4"), Some("equipa")));
            if let Some(e) = &d.existe {
                return Json(json!({ "existe": e })).into_response();
            }
            d.abertas += 1;
            let s = format!("s{}", d.abertas);
            d.sessoes.insert(s.clone(), (c["tamanho"].as_u64().unwrap(), vec![]));
            Json(json!({ "endereco": format!("{}/google/{s}", d.base) })).into_response()
        }
        _ => {
            if d.sem_confirmar {
                return erro(502, "O Drive não respondeu.");
            }
            let id = c["ficheiro"].as_str().unwrap();
            let b = &d.ficheiros[id];
            if c["md5"] != format!("{:x}", Md5::digest(b)) {
                return erro(409, "O que chegou ao Drive não é igual ao ficheiro do computador. Sobe outra vez.");
            }
            Json(json!({ "fileId": id, "size": b.len().to_string(), "aberto_com_link": false })).into_response()
        }
    }
}

async fn google(State(m): State<M>, Rota(s): Rota<String>, metodo: Method, h: HeaderMap, corpo: Bytes) -> Response {
    let mut d = m.lock().unwrap();
    assert!(h.get("authorization").is_none() && h.get("apikey").is_none(), "a sessão do Hub não vai para o Google");
    if metodo == Method::DELETE {
        d.apagadas += 1;
        d.sessoes.remove(&s);
        return StatusCode::from_u16(499).unwrap().into_response();
    }
    d.puts += 1;
    d.bytes_recebidos += corpo.len();
    if d.sempre_em_baixo {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    if let Some(b) = d.ficheiros.get(&format!("f-{s}")) {
        return Json(json!({ "id": format!("f-{s}"), "size": b.len() })).into_response();
    }
    let falha = d.falhar.contains(&d.puts);
    let estragar = d.estragar;
    let Some((total, tem)) = d.sessoes.get_mut(&s) else { return StatusCode::NOT_FOUND.into_response() };
    let r = h["content-range"].to_str().unwrap().strip_prefix("bytes ").unwrap().to_string();
    let (intervalo, t) = r.split_once('/').unwrap();
    assert_eq!(t, total.to_string());
    if intervalo != "*" {
        let (a, b) = intervalo.split_once('-').unwrap();
        let (a, b): (usize, usize) = (a.parse().unwrap(), b.parse().unwrap());
        assert_eq!((a, b + 1 - a), (tem.len(), corpo.len()), "continua onde o Google ficou");
        assert!(corpo.len() % (256 << 10) == 0 || b as u64 + 1 == *total);
        tem.extend_from_slice(if falha { &corpo[..corpo.len() / 2] } else { &corpo });
    }
    if falha {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    if tem.len() as u64 == *total {
        let mut b = std::mem::take(tem);
        if estragar {
            b[0] ^= 1;
        }
        d.ficheiros.insert(format!("f-{s}"), b);
        return Json(json!({ "id": format!("f-{s}") })).into_response();
    }
    let n = tem.len();
    let mut r = StatusCode::PERMANENT_REDIRECT.into_response();
    if n > 0 {
        r.headers_mut().insert("range", format!("bytes=0-{}", n - 1).parse().unwrap());
    }
    r
}

struct Cena {
    hub: ClienteDoHub,
    m: M,
    video: PathBuf,
    bytes: Vec<u8>,
}
async fn cena() -> Cena {
    let m = M::default();
    let app = Router::new()
        .route("/functions/v1/marketing-subida-grande", post(hub_))
        .route("/functions/v1/google-drive-delete", post(|State(m): State<M>, Json(c): Json<Value>| async move {
            assert_eq!(c["trash"], true);
            m.lock().unwrap().lixo.push(c["fileId"].as_str().unwrap().into());
            Json(json!({}))
        }))
        .route("/google/:s", any(google))
        .layer(axum::extract::DefaultBodyLimit::disable())
        .with_state(m.clone());
    let porta = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", porta.local_addr().unwrap());
    m.lock().unwrap().base = base.clone();
    tokio::spawn(async move { axum::serve(porta, app).await.unwrap() });
    let video = std::env::temp_dir().join(format!("hn-grande-{}.mp4", crate::projecto::novo_id()));
    let bytes: Vec<u8> = (0..1_400_000u32).map(|i| (i.wrapping_mul(2_654_435_761) >> 13) as u8).collect();
    std::fs::write(&video, &bytes).unwrap();
    Cena { hub: ClienteDoHub::de_teste(&base), m, video, bytes }
}
impl Cena {
    async fn subir_com(&self, hub: &ClienteDoHub) -> Result<FicheiroNoDrive, String> {
        let p = Pedido { app: None, subida_id: "x", peca_id: PECA, caminho: &self.video, total: self.bytes.len() as u64, pasta: "pasta-dos-brutos", nome: "C1.mp4", mime: "video/mp4", acesso: Acesso::Equipa };
        let r = subir(hub, p).await;
        if let Err(e) = &r {
            assert!(!e.contains("http"), "o endereço saiu na mensagem: {e}");
        }
        r
    }
    async fn subir(&self) -> Result<FicheiroNoDrive, String> {
        self.subir_com(&self.hub).await
    }
    fn cofre(&self) -> usize {
        self.hub.subidas.cofre.lock().unwrap().len()
    }
}
impl Drop for Cena {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.video);
    }
}

#[tokio::test]
async fn sobe_aos_bocados_confere_e_esquece_o_endereco() {
    let c = cena().await;
    assert_eq!(c.subir().await.unwrap().file_id, "f-s1");
    let d = c.m.lock().unwrap();
    assert!(d.ficheiros["f-s1"] == c.bytes);
    assert_eq!((d.bytes_recebidos, d.puts, c.cofre()), (c.bytes.len(), 6, 0));
}

#[tokio::test]
async fn cai_a_meio_e_continua_onde_o_google_ficou() {
    let c = cena().await;
    c.m.lock().unwrap().falhar = vec![2, 5];
    c.subir().await.unwrap();
    let d = c.m.lock().unwrap();
    assert!(d.ficheiros["f-s1"] == c.bytes && d.abertas == 1);
}

#[tokio::test]
async fn fecha_o_editor_e_continua_noutro_dia() {
    let c = cena().await;
    c.m.lock().unwrap().falhar = vec![4];
    // O 4.º bocado falha e o Google fica em baixo: desiste, mas guarda o sítio.
    let m = c.m.clone();
    let vigia = tokio::spawn(async move {
        while m.lock().unwrap().puts < 4 {
            tokio::task::yield_now().await;
        }
        m.lock().unwrap().sempre_em_baixo = true;
    });
    assert_eq!(c.subir().await.unwrap_err(), CONTINUA);
    vigia.await.unwrap();
    assert_eq!(c.cofre(), 1);
    // Outro editor, o mesmo cofre.
    let outro = ClienteDoHub::de_teste(&c.hub.base);
    *outro.subidas.cofre.lock().unwrap() = c.hub.subidas.cofre.lock().unwrap().clone();
    let antes = {
        let mut d = c.m.lock().unwrap();
        (d.sempre_em_baixo, d.falhar) = (false, vec![]);
        std::mem::take(&mut d.bytes_recebidos)
    };
    assert!(antes > 3 * (256 << 10));
    c.subir_com(&outro).await.unwrap();
    let d = c.m.lock().unwrap();
    assert!(d.ficheiros["f-s1"] == c.bytes && d.abertas == 1);
    assert!(d.bytes_recebidos < c.bytes.len() - 3 * (256 << 10) + 1, "não repete o que lá está");
    assert!(outro.subidas.cofre.lock().unwrap().is_empty());
}

#[tokio::test]
async fn endereco_caducado_comeca_outra() {
    let c = cena().await;
    let chave = chave_de(&c.hub, "pasta-dos-brutos", &c.video).await.unwrap();
    guardar(&c.hub, &chave, &AMeio { endereco: format!("{}/google/velho", c.hub.base), nome: "C1.mp4".into() });
    c.subir().await.unwrap();
    assert_eq!(c.m.lock().unwrap().abertas, 1);
    // Um endereço de outro sítio, no cofre, nem se experimenta.
    guardar(&c.hub, &chave, &AMeio { endereco: "https://mau.exemplo/x".into(), nome: "C1.mp4".into() });
    c.subir().await.unwrap();
    assert_eq!(c.m.lock().unwrap().abertas, 2);
}

#[tokio::test]
async fn falha_so_a_confirmacao_nao_volta_a_subir() {
    let c = cena().await;
    c.m.lock().unwrap().sem_confirmar = true;
    assert!(c.subir().await.is_err());
    assert!(c.m.lock().unwrap().lixo.is_empty());
    let antes = {
        let mut d = c.m.lock().unwrap();
        d.sem_confirmar = false;
        d.bytes_recebidos
    };
    c.subir().await.unwrap();
    let d = c.m.lock().unwrap();
    assert_eq!((d.bytes_recebidos, d.abertas), (antes, 1));
}

#[tokio::test]
async fn o_que_chega_estragado_vai_para_o_lixo() {
    let c = cena().await;
    c.m.lock().unwrap().estragar = true;
    assert!(c.subir().await.unwrap_err().contains("não é igual"));
    assert_eq!((c.m.lock().unwrap().lixo.clone(), c.cofre()), (vec!["f-s1".to_string()], 0));
}

#[tokio::test]
async fn nao_sobe_a_dobrar_nem_por_cima() {
    let c = cena().await;
    c.m.lock().unwrap().ficheiros.insert("ja".into(), c.bytes.clone());
    let e = |md5: &str, daqui| json!({ "ficheiro": "ja", "tamanho": c.bytes.len(), "md5": md5, "daqui": daqui });
    let certo = format!("{:x}", Md5::digest(&c.bytes));
    c.m.lock().unwrap().existe = Some(e(&certo, true));
    assert_eq!(c.subir().await.unwrap().file_id, "ja");
    for x in [e("0", true), e(&certo, false)] {
        c.m.lock().unwrap().existe = Some(x);
        assert!(c.subir().await.unwrap_err().contains("já há outro ficheiro"));
    }
    let d = c.m.lock().unwrap();
    assert!(d.puts == 0 && d.lixo.is_empty());
}

#[tokio::test]
async fn cancelar_larga_a_subida_e_apaga_o_endereco() {
    let c = cena().await;
    c.m.lock().unwrap().falhar = vec![2];
    let m = c.m.clone();
    let (r, _) = tokio::join!(c.subir(), async {
        while m.lock().unwrap().puts < 2 {
            tokio::task::yield_now().await;
        }
        cancelar(&c.hub, "x");
    });
    assert_eq!(r.unwrap_err(), "Subida cancelada.");
    assert_eq!((c.m.lock().unwrap().apagadas, c.cofre()), (1, 0));
    c.subir().await.unwrap(); // o cancelamento não fica para a próxima
}

#[tokio::test]
async fn espaco_no_drive_e_hub_sem_a_funcao() {
    use super::super::drive::{maior_subida, recusar_se_nao_cabe};
    let c = cena().await;
    // Hub antigo: o limite de sempre, dito antes de começar.
    let e = recusar_se_nao_cabe(&c.hub, 9_000_000_000).await.unwrap_err();
    assert!(e.contains("9,0 GB") && e.contains("Não comecei"), "{e}");
    c.m.lock().unwrap().livre = Some(json!(2_500_000_000u64));
    let e = recusar_se_nao_cabe(&c.hub, 9_000_000_000).await.unwrap_err();
    assert!(e.contains("só tem 2,5 GB livres"), "{e}");
    assert_eq!((recusar_se_nao_cabe(&c.hub, 2_000_000_000).await, maior_subida(&c.hub).await), (Ok(()), Ok(Some(2_500_000_000))));
    c.m.lock().unwrap().livre = Some(Value::Null);
    assert_eq!((recusar_se_nao_cabe(&c.hub, 9_000_000_000).await, maior_subida(&c.hub).await), (Ok(()), Ok(None)));
}

#[test]
fn so_se_sobe_para_o_google() {
    assert!(endereco_certo("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=x"));
    for mau in ["https://www.googleapis.com.mau.pt/upload/drive/", "http://www.googleapis.com/upload/drive/", "https://www.googleapis.com/drive/v3/files"] {
        assert!(!endereco_certo(mau), "{mau}");
    }
}
