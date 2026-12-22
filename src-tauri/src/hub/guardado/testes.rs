//! Contra um Hub simulado (axum): as mesmas funções, com pastas, ficheiros e uma peça em memória.
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::body::Bytes;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, Method, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get, post};
use axum::{Json, Router};
use serde_json::{json, Value};

use super::*;

const PECA: &str = "11111111-1111-4111-8111-111111111111";

struct F {
    id: String,
    pai: String,
    nome: String,
    pasta: bool,
    dados: Vec<u8>,
    ordem: u32,
    lixo: bool,
    acesso: String,
}

#[derive(Default)]
struct Dentro {
    ficheiros: Vec<F>,
    n: u32,
    status: String,
    arte: Option<(String, String)>,
    pasta_da_peca: Option<String>,
    /// Escritas na peça (o corpo de cada PATCH).
    escritas: Vec<Value>,
    pedidos: Vec<String>,
    /// A próxima subida chega ao Drive mas a resposta perde-se.
    perder_resposta: bool,
    /// Subidas de vídeo falham.
    recusar_video: bool,
    /// A gravação na peça falha (o Hub reinicia, a rede cai).
    recusar_gravar: bool,
    /// O que o Hub responde a «só para a equipa»: `None` = a função antiga (nem o diz).
    aberto_com_link: Option<Value>,
    /// Corta cada descarga ao fim destes bytes.
    cortar: Option<usize>,
    /// Estados com que as próximas descargas falham (por ordem).
    falhas: Vec<u16>,
    /// Bytes que o Hub diz a mais no tamanho total.
    a_mais: usize,
    base: String,
    /// Uma subida grande: (pasta, nome) e os bytes que já chegaram ao Google.
    grande: Option<(String, String, Vec<u8>)>,
    google_em_baixo: bool,
}

type M = Arc<Mutex<Dentro>>;

impl Dentro {
    fn criar(&mut self, pai: &str, nome: &str, pasta: bool, dados: Vec<u8>) -> String {
        self.n += 1;
        let id = format!("f{}", self.n);
        self.ficheiros.push(F { id: id.clone(), pai: pai.into(), nome: nome.into(), pasta, dados, ordem: self.n, lixo: false, acesso: String::new() });
        id
    }
    fn vivos(&self, nome_da_pasta: &str) -> Vec<String> {
        let Some(p) = self.ficheiros.iter().find(|f| f.pasta && f.nome == nome_da_pasta) else { return vec![] };
        self.ficheiros.iter().filter(|f| f.pai == p.id && !f.lixo).map(|f| f.nome.clone()).collect()
    }
}

async fn listar_(State(m): State<M>, Json(c): Json<Value>) -> Json<Value> {
    let mut d = m.lock().unwrap();
    d.pedidos.push("listar".into());
    let files: Vec<Value> = d
        .ficheiros
        .iter()
        .filter(|f| !f.lixo && f.pai == c["folderId"].as_str().unwrap() && f.pasta == (c["type"] == "folders"))
        .map(|f| json!({"id": f.id, "name": f.nome, "size": f.dados.len().to_string(), "createdTime": format!("2026-12-22T10:00:{:02}.000Z", f.ordem)}))
        .collect();
    Json(json!({ "files": files }))
}

async fn pasta_(State(m): State<M>, Json(c): Json<Value>) -> Json<Value> {
    let mut d = m.lock().unwrap();
    d.pedidos.push("pasta".into());
    let pai = c["parentId"].as_str().unwrap_or("raiz").to_string();
    let nome = c["name"].as_str().unwrap().to_string();
    let ha = d.ficheiros.iter().find(|f| f.pasta && f.pai == pai && f.nome == nome).map(|f| f.id.clone());
    let id = ha.unwrap_or_else(|| d.criar(&pai, &nome, true, vec![]));
    Json(json!({ "id": id, "webViewLink": null }))
}

async fn subir_(State(m): State<M>, h: HeaderMap, b: Bytes) -> Response {
    let mut d = m.lock().unwrap();
    d.pedidos.push("subir".into());
    let v = |n: &str| h.get(n).unwrap().to_str().unwrap().to_string();
    let nome = urlencoding::decode(&v("x-file-name")).unwrap().into_owned();
    let mime = v("x-file-type");
    if d.recusar_video && mime.starts_with("video") {
        return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({"error": "Drive cheio"}))).into_response();
    }
    let id = d.criar(&v("x-folder-id"), &nome, false, b.to_vec());
    let acesso = v("x-acesso");
    d.ficheiros.last_mut().unwrap().acesso = acesso.clone();
    if std::mem::take(&mut d.perder_resposta) {
        return (StatusCode::GATEWAY_TIMEOUT, "").into_response();
    }
    let mut r = json!({"fileId": id, "fileName": nome, "fileUrl": "u", "mimeType": mime, "size": b.len().to_string()});
    if let (Some(a), "equipa") = (&d.aberto_com_link, acesso.as_str()) {
        r["aberto_com_link"] = a.clone();
    }
    Json(r).into_response()
}

async fn lixo_(State(m): State<M>, Json(c): Json<Value>) -> Json<Value> {
    let mut d = m.lock().unwrap();
    assert_eq!(c["trash"], true, "nunca se apaga de vez");
    let id = c["fileId"].as_str().unwrap().to_string();
    d.ficheiros.iter_mut().find(|f| f.id == id).unwrap().lixo = true;
    Json(json!({"success": true}))
}

async fn peca_(State(m): State<M>, metodo: Method, corpo: Bytes) -> Response {
    let mut d = m.lock().unwrap();
    if metodo == Method::PATCH {
        let c: Value = serde_json::from_slice(&corpo).unwrap();
        if d.recusar_gravar {
            return (StatusCode::SERVICE_UNAVAILABLE, "").into_response();
        }
        if c.get("drive_file_id").is_some() && d.status == "approved" {
            return (StatusCode::BAD_REQUEST, Json(json!({"code": "42501", "message": "A peça está aprovada"}))).into_response();
        }
        if let Some(p) = c["drive_folder_id"].as_str() {
            d.pasta_da_peca = Some(p.into());
        }
        if let Some(a) = c["drive_file_id"].as_str() {
            d.arte = Some((a.into(), c["file_type"].as_str().unwrap().into()));
        }
        d.escritas.push(c);
        return Json(json!([{"id": PECA}])).into_response();
    }
    Json(json!([{
        "title": "Reel: teste", "status": d.status, "drive_folder_id": d.pasta_da_peca, "drive_folder_url": null,
        "drive_file_id": d.arte.as_ref().map(|a| &a.0), "file_type": d.arte.as_ref().map(|a| &a.1),
    }]))
    .into_response()
}

async fn descarga_(State(m): State<M>, Query(q): Query<HashMap<String, String>>, h: HeaderMap) -> Response {
    let mut d = m.lock().unwrap();
    d.pedidos.push("descarga".into());
    assert_eq!(h.get("authorization").unwrap(), "Bearer t");
    let pai_certo = |f: &F| {
        let pasta = d.pasta_da_peca.as_deref();
        Some(f.pai.as_str()) == pasta || d.ficheiros.iter().any(|p| p.id == f.pai && Some(p.pai.as_str()) == pasta)
    };
    let Some(f) = d.ficheiros.iter().find(|f| f.id == q["ficheiro"] && q["peca"] == PECA && !f.lixo && pai_certo(f)) else {
        return (StatusCode::NOT_FOUND, Json(json!({"error": "Ficheiro não encontrado"}))).into_response();
    };
    let dados = f.dados.clone();
    if !d.falhas.is_empty() {
        let e = d.falhas.remove(0);
        return (StatusCode::from_u16(e).unwrap(), Json(json!({"error": format!("falha {e}")}))).into_response();
    }
    let Some(r) = h.get("range") else { return dados.into_response() };
    let (a, b) = r.to_str().unwrap()[6..].split_once('-').unwrap();
    let (a, b): (usize, usize) = (a.parse().unwrap(), b.parse().unwrap());
    if a >= dados.len() {
        return (StatusCode::RANGE_NOT_SATISFIABLE, Json(json!({"error": "fora"}))).into_response();
    }
    let b = b.min(dados.len() - 1);
    let n = d.cortar.unwrap_or(usize::MAX).min(b + 1 - a);
    let intervalo = format!("bytes {a}-{b}/{}", dados.len() + d.a_mais);
    (StatusCode::PARTIAL_CONTENT, [("content-range", intervalo)], dados[a..a + n].to_vec()).into_response()
}

async fn grande_(State(m): State<M>, Json(c): Json<Value>) -> Response {
    let mut d = m.lock().unwrap();
    match c["accao"].as_str().unwrap() {
        "livre" => Json(json!({ "livre": null })).into_response(),
        "abrir" => {
            assert!(d.grande.is_none(), "abriu duas vezes");
            d.grande = Some((c["pasta"].as_str().unwrap().into(), c["nome"].as_str().unwrap().into(), vec![]));
            Json(json!({ "endereco": format!("{}/google", d.base) })).into_response()
        }
        _ => {
            let f = d.ficheiros.iter().find(|f| f.id == c["ficheiro"].as_str().unwrap()).unwrap();
            Json(json!({"fileId": f.id, "fileName": f.nome, "fileUrl": "u", "mimeType": "video/mp4", "size": f.dados.len().to_string()})).into_response()
        }
    }
}

async fn google_(State(m): State<M>, h: HeaderMap, b: Bytes) -> Response {
    let mut d = m.lock().unwrap();
    if d.google_em_baixo {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    let total: usize = h["content-range"].to_str().unwrap().rsplit('/').next().unwrap().parse().unwrap();
    let (pasta, nome, tem) = d.grande.as_mut().unwrap();
    tem.extend_from_slice(&b);
    if tem.len() == total {
        let (pasta, nome, dados) = (pasta.clone(), nome.clone(), std::mem::take(tem));
        let id = d.criar(&pasta, &nome, false, dados);
        return Json(json!({ "id": id })).into_response();
    }
    // A meio, a rede cai.
    d.google_em_baixo = !b.is_empty() && d.grande.as_ref().unwrap().2.len() == 1 << 20;
    let n = d.grande.as_ref().unwrap().2.len();
    let mut r = StatusCode::PERMANENT_REDIRECT.into_response();
    if n > 0 {
        r.headers_mut().insert("range", format!("bytes=0-{}", n - 1).parse().unwrap());
    }
    r
}

struct Cena {
    hub: ClienteDoHub,
    m: M,
    pasta: PathBuf,
}

async fn cena(status: &str) -> Cena {
    let m: M = Arc::new(Mutex::new(Dentro { status: status.into(), aberto_com_link: Some(json!(false)), ..Default::default() }));
    let app = Router::new()
        .route("/functions/v1/google-drive-list", post(listar_))
        .route("/functions/v1/google-drive-find-or-create-folder", post(pasta_))
        .route("/functions/v1/google-drive-upload", post(subir_))
        .route("/functions/v1/google-drive-delete", post(lixo_))
        .route("/rest/v1/marketing_creatives", any(peca_))
        .route("/rest/v1/profiles", get(|| async { Json(json!([{"full_name": "Ana · Teste"}])) }))
        .route("/functions/v1/marketing-ficheiro-da-peca", get(descarga_))
        .route("/functions/v1/marketing-subida-grande", post(grande_))
        .route("/google", any(google_))
        .fallback(|u: Uri| async move { (StatusCode::NOT_FOUND, format!("sem rota {u}")) })
        .layer(axum::extract::DefaultBodyLimit::disable())
        .with_state(m.clone());
    let porta = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", porta.local_addr().unwrap());
    m.lock().unwrap().base = base.clone();
    tokio::spawn(async move { axum::serve(porta, app).await.unwrap() });
    let pasta = std::env::temp_dir().join(format!("hn-guardado-{}", projecto::novo_id()));
    std::fs::create_dir_all(&pasta).unwrap();
    Cena { hub: ClienteDoHub::de_teste(&base), m, pasta }
}

impl Cena {
    fn novo(&self, titulo: &str) -> (PathBuf, Projecto) {
        let mut p = projecto::novo(titulo, None);
        p.peca.id_hub = Some(PECA.into());
        p.brutos.push(serde_json::from_value(json!({"id": "b1", "nome": "C1.MP4", "media": {"duracao_ms": 1000},
            "original": {"caminho": "E:/C1.MP4", "tamanho_bytes": 1}})).unwrap());
        let c = self.pasta.join(format!("{}.{EXTENSAO}", p.id));
        let p = projecto::gravar(&c, &p).unwrap();
        (c, p)
    }
    fn mudar(&self, c: &Path, titulo: &str) -> Projecto {
        let mut p = projecto::abrir(c).unwrap();
        p.peca.titulo = titulo.into();
        projecto::gravar(c, &p).unwrap()
    }
    async fn enviar(&self, c: &Path) -> Envio {
        enviar(&self.hub, PECA, c, None).await.unwrap()
    }
    /// O outro computador: outra pasta, o mesmo Hub.
    async fn trazer_para_outro(&self) -> (PathBuf, PathBuf) {
        let outra = self.pasta.join("outro computador");
        let Situacao::SoNoHub { hub } = situacao(&self.hub, PECA, None).await.unwrap() else { panic!() };
        let t = trazer(&self.hub, PECA, &hub.ficheiro_id, None, &outra).await.unwrap();
        (PathBuf::from(t.caminho), outra)
    }
    fn video(&self, bytes: &[u8]) -> PathBuf {
        let v = self.pasta.join("exportado.mp4");
        std::fs::write(&v, bytes).unwrap();
        v
    }
}

#[tokio::test]
async fn guarda_sozinho_e_so_quando_mudou() {
    let c = cena("draft").await;
    let (f, _) = c.novo("Um");
    assert!(matches!(c.enviar(&f).await, Envio::Guardado { enviado_agora: true, .. }));
    let antes = c.m.lock().unwrap().pedidos.len();
    assert!(matches!(c.enviar(&f).await, Envio::Guardado { enviado_agora: false, em: Some(_) }));
    assert_eq!(c.m.lock().unwrap().pedidos.len(), antes, "sem mudanças não fala com o Hub");
    for t in ["Dois", "Três"] {
        c.mudar(&f, t);
        assert!(matches!(c.enviar(&f).await, Envio::Guardado { enviado_agora: true, .. }));
    }
    // O que ele próprio lá tinha posto vai para o lixo: fica um só.
    let vivos = c.m.lock().unwrap().vivos("Projecto");
    assert!(vivos.len() == 1 && vivos[0].starts_with("projecto · r3 · Ana  Teste · "), "{vivos:?}");
}

#[tokio::test]
async fn projecto_vazio_nao_cria_nada_no_drive() {
    let c = cena("draft").await;
    let (f, mut p) = c.novo("Um");
    p.brutos.clear();
    projecto::gravar(&f, &p).unwrap();
    assert_eq!(c.enviar(&f).await, Envio::PorComecar);
    let d = c.m.lock().unwrap();
    assert!(d.pedidos.is_empty() && d.escritas.is_empty());
}

#[tokio::test]
async fn guardar_nao_escreve_na_peca_nem_aprovada() {
    for status in ["approved", "published", "pending_review"] {
        let c = cena(status).await;
        {
            let mut d = c.m.lock().unwrap();
            d.pasta_da_peca = Some("pp".into());
            d.arte = Some(("video-aprovado".into(), "video/mp4".into()));
        }
        let (f, _) = c.novo("Um");
        assert!(matches!(c.enviar(&f).await, Envio::Guardado { enviado_agora: true, .. }));
        let d = c.m.lock().unwrap();
        assert!(d.escritas.is_empty(), "{status}: {:?}", d.escritas);
        assert_eq!(d.arte.as_ref().unwrap().0, "video-aprovado");
        assert!(d.ficheiros.iter().filter(|f| f.pai == "pp").all(|f| f.pasta), "na pasta da peça só entram subpastas");
    }
}

#[tokio::test]
async fn abre_noutro_computador_e_volta() {
    let c = cena("draft").await;
    let (a, original) = c.novo("Um");
    c.enviar(&a).await;
    let (b, _) = c.trazer_para_outro().await;
    let trazido = projecto::abrir(&b).unwrap();
    assert_eq!((&trazido.id, &trazido.peca), (&original.id, &original.peca));
    // Acabado de trazer está certo e não há nada por enviar.
    assert!(matches!(situacao(&c.hub, PECA, Some(&b)).await.unwrap(), Situacao::Certo { por_enviar: false, .. }));
    // Edita-se no segundo; o primeiro, sem saber, também: nenhum passa por cima do outro.
    c.mudar(&b, "No segundo");
    assert!(matches!(c.enviar(&b).await, Envio::Guardado { enviado_agora: true, .. }));
    c.mudar(&a, "No primeiro");
    let Envio::Diferentes { hub, outro_projecto: false, .. } = c.enviar(&a).await else { panic!("tinha de perguntar") };
    assert_eq!(hub.quem.as_deref(), Some("Ana  Teste"));
    assert!(matches!(situacao(&c.hub, PECA, Some(&a)).await.unwrap(), Situacao::Diferentes { .. }));
    assert_eq!(descarregar_projecto(&c.hub, &hub.ficheiro_id, PECA).await.unwrap().peca.titulo, "No segundo");

    // Fica com o do Hub: o deste computador fica numa cópia.
    let t = trazer(&c.hub, PECA, &hub.ficheiro_id, Some(&a), &c.pasta).await.unwrap();
    assert_eq!(PathBuf::from(&t.caminho), a);
    assert_eq!(projecto::abrir(&a).unwrap().peca.titulo, "No segundo");
    assert_eq!(projecto::abrir(Path::new(&t.copia.unwrap())).unwrap().peca.titulo, "No primeiro");
    assert!(matches!(c.enviar(&a).await, Envio::Guardado { enviado_agora: false, .. }));
}

#[tokio::test]
async fn ficar_com_o_meu_deixa_o_outro_no_hub() {
    let c = cena("draft").await;
    let (a, _) = c.novo("Um");
    c.enviar(&a).await;
    let (b, _) = c.trazer_para_outro().await;
    c.mudar(&b, "No segundo");
    c.enviar(&b).await;
    c.mudar(&a, "No primeiro");
    let Envio::Diferentes { hub, .. } = c.enviar(&a).await else { panic!() };
    assert!(matches!(enviar(&c.hub, PECA, &a, Some(&hub.ficheiro_id)).await.unwrap(), Envio::Guardado { enviado_agora: true, .. }));
    assert!(c.m.lock().unwrap().ficheiros.iter().any(|f| f.id == hub.ficheiro_id && !f.lixo), "o que perdeu fica no Drive");
    // Entretanto mudou outra vez no Hub: a escolha antiga já não vale.
    c.mudar(&b, "Outra vez no segundo");
    let Envio::Diferentes { hub: h2, .. } = c.enviar(&b).await else { panic!() };
    c.mudar(&a, "Ainda no primeiro");
    c.enviar(&a).await;
    assert!(matches!(enviar(&c.hub, PECA, &b, Some(&h2.ficheiro_id)).await.unwrap(), Envio::Diferentes { .. }));
}

#[tokio::test]
async fn outro_projecto_da_mesma_peca_nao_se_substitui() {
    let c = cena("draft").await;
    let (a, _) = c.novo("O primeiro");
    c.enviar(&a).await;
    let (b, _) = c.novo("Começado sem rede");
    let Situacao::Diferentes { hub, outro_projecto: true, .. } = situacao(&c.hub, PECA, Some(&b)).await.unwrap() else { panic!() };
    let outra = c.pasta.join("vazia");
    let t = trazer(&c.hub, PECA, &hub.ficheiro_id, Some(&b), &outra).await.unwrap();
    assert_ne!(PathBuf::from(&t.caminho), b);
    assert_eq!(t.copia, None);
    assert_eq!(projecto::abrir(&b).unwrap().peca.titulo, "Começado sem rede");
    assert_eq!(projecto::abrir(Path::new(&t.caminho)).unwrap().peca.titulo, "O primeiro");
}

#[tokio::test]
async fn resposta_perdida_nao_e_outra_pessoa() {
    let c = cena("draft").await;
    let (a, _) = c.novo("Um");
    c.m.lock().unwrap().perder_resposta = true;
    assert!(enviar(&c.hub, PECA, &a, None).await.is_err());
    c.mudar(&a, "Continuou a editar");
    assert!(matches!(c.enviar(&a).await, Envio::Guardado { enviado_agora: true, .. }));
    assert_eq!(c.m.lock().unwrap().vivos("Projecto").len(), 1);
    // Sem o `.hub` ao lado, o mesmo conteúdo reconhece-se.
    std::fs::remove_file(caminho_da_ligacao(&a)).unwrap();
    assert!(matches!(c.enviar(&a).await, Envio::Guardado { enviado_agora: false, .. }));
    assert!(!c.m.lock().unwrap().pedidos.contains(&"descarga".into()), "comparar não descarrega nada");
}

#[tokio::test]
async fn sem_rede_da_erro_e_o_projecto_fica() {
    let c = cena("draft").await;
    let (a, p) = c.novo("Um");
    let morto = ClienteDoHub::de_teste("http://127.0.0.1:9");
    assert!(enviar(&morto, PECA, &a, None).await.is_err());
    assert!(situacao(&morto, PECA, Some(&a)).await.is_err());
    assert_eq!(projecto::abrir(&a).unwrap(), p);
    assert!(matches!(c.enviar(&a).await, Envio::Guardado { enviado_agora: true, .. }));
}

#[tokio::test]
async fn versoes_sobem_com_o_projecto_que_fez_o_video() {
    let c = cena("draft").await;
    let (a, p1) = c.novo("Reel: teste");
    let v = c.video(b"video-um");
    guardar_da_exportacao(&c.pasta, &v, &p1).unwrap();
    c.mudar(&a, "Editado depois de exportar");
    let usado = projecto_da_exportacao(&c.pasta, &v).unwrap();
    assert_eq!(usado, p1);
    let e1 = subir_versao(&c.hub, None, "s", PECA, &v, &usado).await.unwrap();
    assert_eq!((e1.numero, e1.video.file_name.as_deref()), (1, Some("Reel teste v1.mp4")));
    assert!(e1.avisos.is_empty());
    let v2 = c.video(b"video-dois!");
    assert!(projecto_da_exportacao(&c.pasta, &v2).is_none(), "outro vídeo com o mesmo nome não usa o registo antigo");
    let e2 = subir_versao(&c.hub, None, "s", PECA, &v2, &projecto::abrir(&a).unwrap()).await.unwrap();
    assert_eq!(e2.numero, 2);
    assert_eq!(c.m.lock().unwrap().arte.as_ref().unwrap().0, e2.video.file_id, "vídeo troca vídeo");

    let l = versoes(&c.hub, PECA).await.unwrap();
    assert_eq!(l.iter().map(|x| x.numero).collect::<Vec<_>>(), [2, 1]);
    assert_eq!(l[1].video_id.as_deref(), Some(e1.video.file_id.as_str()));
    let copia = PathBuf::from(copiar_versao(&c.hub, PECA, &l[1].ficheiro_id, &c.pasta).await.unwrap());
    let cp = projecto::abrir(&copia).unwrap();
    assert_eq!(cp.peca, p1.peca);
    assert_ne!(cp.id, p1.id);
    assert_eq!(projecto::abrir(&a).unwrap().peca.titulo, "Editado depois de exportar", "o actual não muda");

    // Enviado o projecto da peça, a cópia nunca o substitui sozinha; e voltar a ele não faz cópias nem perde nada.
    c.enviar(&a).await;
    c.mudar(&a, "Ainda por enviar");
    let Envio::Diferentes { hub, outro_projecto: true, .. } = c.enviar(&copia).await else { panic!() };
    let t = trazer(&c.hub, PECA, &hub.ficheiro_id, Some(&copia), &c.pasta).await.unwrap();
    assert_eq!(t, Trazido { caminho: texto(&a), copia: None });
    assert_eq!(projecto::abrir(&a).unwrap().peca.titulo, "Ainda por enviar");
}

#[tokio::test]
async fn peca_aprovada_recusa_a_versao_antes_de_subir() {
    for status in ["approved", "published", "cancelled"] {
        let c = cena(status).await;
        let (_, p) = c.novo("Um");
        let v = c.video(b"x");
        assert!(subir_versao(&c.hub, None, "s", PECA, &v, &p).await.is_err());
        let d = c.m.lock().unwrap();
        assert!(d.ficheiros.is_empty() && d.escritas.is_empty());
    }
}

#[tokio::test]
async fn video_que_nao_sobe_nao_deixa_versao() {
    let c = cena("changes_requested").await;
    let (_, p) = c.novo("Um");
    let v = c.video(b"x");
    c.m.lock().unwrap().recusar_video = true;
    assert_eq!(subir_versao(&c.hub, None, "s", PECA, &v, &p).await.unwrap_err(), "Drive cheio");
    assert!(versoes(&c.hub, PECA).await.unwrap().is_empty());
    c.m.lock().unwrap().recusar_video = false;
    assert_eq!(subir_versao(&c.hub, None, "s", PECA, &v, &p).await.unwrap().numero, 1);
}

#[tokio::test]
async fn copias_dos_brutos_sobem_uma_vez_e_descarregam_inteiras() {
    use crate::hub::brutos::{descarregar_copia, subir_copia};
    let c = cena("approved").await;
    {
        let mut d = c.m.lock().unwrap();
        d.pasta_da_peca = Some("pp".into());
        d.arte = Some(("video-aprovado".into(), "video/mp4".into()));
    }
    let bytes: Vec<u8> = (0..3_000_000u32).map(|i| (i % 251) as u8).collect();
    let f = c.video(&bytes);
    let id = subir_copia(&c.hub, None, "s", PECA, &f, "C1-abc.mp4").await.unwrap();
    // Perdeu-se o registo: reconhece a que já lá está em vez de subir outra.
    assert_eq!(subir_copia(&c.hub, None, "s", PECA, &f, "C1-abc.mp4").await.unwrap(), id);
    {
        let d = c.m.lock().unwrap();
        assert_eq!(d.vivos("Brutos"), ["C1-abc.mp4"]);
        assert!(d.escritas.is_empty(), "um bruto (vídeo) nunca passa a ser a arte");
        assert_eq!(d.arte.as_ref().unwrap().0, "video-aprovado");
    }
    let pasta = c.pasta.join("arquivo");
    let n = Some(bytes.len() as u64);
    let onde = descarregar_copia(&c.hub, None, "s", PECA, &id, &pasta, "C1-abc.mp4", n).await.unwrap();
    assert_eq!(std::fs::read(&onde).unwrap(), bytes);
    let descargas = || c.m.lock().unwrap().pedidos.iter().filter(|p| *p == "descarga").count();
    assert_eq!(descargas(), 3, "3 MB em pedaços de 1 MB");
    descarregar_copia(&c.hub, None, "s", PECA, &id, &pasta, "C1-abc.mp4", n).await.unwrap();
    assert_eq!(descargas(), 3, "já cá está");
    // Cortada ou inexistente: erro, e nada fica com ar de completo.
    assert!(descarregar_copia(&c.hub, None, "s", PECA, &id, &pasta, "C2.mp4", Some(9)).await.is_err());
    assert!(descarregar_copia(&c.hub, None, "s", PECA, "naoha", &pasta, "C3.mp4", None).await.is_err());
    assert!(descarregar_copia(&c.hub, None, "s", PECA, &id, &pasta, "../C4.mp4", None).await.is_err());
    assert_eq!(std::fs::read_dir(&pasta).unwrap().count(), 1);

    // O Hub corta cada pedido a meio e às vezes falha: continua de onde parou, até estar inteira.
    c.m.lock().unwrap().cortar = Some(700_000);
    c.m.lock().unwrap().falhas = vec![502, 500];
    let onde = descarregar_copia(&c.hub, None, "s", PECA, &id, &pasta, "C5.mp4", n).await.unwrap();
    assert_eq!(std::fs::read(&onde).unwrap(), bytes);

    // A rede cai de vez a meio: fica o parcial, e a próxima vez só pede o resto.
    c.m.lock().unwrap().cortar = None;
    std::fs::write(pasta.join("C6.mp4.parcial"), &bytes[..2_500_000]).unwrap();
    c.m.lock().unwrap().falhas = vec![502; 4];
    assert!(descarregar_copia(&c.hub, None, "s", PECA, &id, &pasta, "C6.mp4", n).await.is_err());
    assert_eq!(std::fs::metadata(pasta.join("C6.mp4.parcial")).unwrap().len(), 2_500_000);
    let antes = descargas();
    let onde = descarregar_copia(&c.hub, None, "s", PECA, &id, &pasta, "C6.mp4", n).await.unwrap();
    assert_eq!((descargas() - antes, std::fs::read(&onde).unwrap() == bytes), (1, true));

    // Sem permissão ou não existe: não insiste. Tamanho que não bate: não fica com ar de completo.
    for e in [403, 404] {
        c.m.lock().unwrap().falhas = vec![e];
        let antes = descargas();
        let m = descarregar_copia(&c.hub, None, "s", PECA, &id, &pasta, "C7.mp4", n).await.unwrap_err();
        assert_eq!((m, descargas() - antes), (format!("C7.mp4: falha {e}"), 1));
    }
    c.m.lock().unwrap().a_mais = 1;
    assert!(descarregar_copia(&c.hub, None, "s", PECA, &id, &pasta, "C7.mp4", n).await.unwrap_err().contains("não é a mesma"));
    let mut ficou: Vec<_> = std::fs::read_dir(&pasta).unwrap().map(|f| f.unwrap().file_name().into_string().unwrap()).collect();
    ficou.sort();
    assert_eq!(ficou, ["C1-abc.mp4", "C5.mp4", "C6.mp4"]);
}

/// As quatro respostas do Hub a «só para a equipa»: só `false` conta como fechado.
#[tokio::test]
async fn so_fica_no_hub_o_que_fica_fechado() {
    for (resposta, so_nesta_peca) in [(Some(json!(true)), true), (Some(Value::Null), false), (None, false)] {
        let c = cena("draft").await;
        c.m.lock().unwrap().aberto_com_link = resposta.clone();
        let (a, p) = c.novo("Um");
        let e = enviar(&c.hub, PECA, &a, None).await.unwrap_err();
        assert!(e.contains("quem tiver o link"), "{e}");
        assert!(c.m.lock().unwrap().vivos("Projecto").is_empty(), "o que ficou aberto vai para o lixo");
        // Não volta a tentar: nem o projecto, nem um bruto, nem uma versão.
        let v = c.video(b"bruto");
        assert_eq!(enviar(&c.hub, PECA, &a, None).await.unwrap_err(), e);
        assert_eq!(crate::hub::brutos::subir_copia(&c.hub, None, "s", PECA, &v, "C1.mp4").await.unwrap_err(), e);
        assert_eq!(subir_versao(&c.hub, None, "s", PECA, &v, &p).await.unwrap_err(), e);
        let subidas = || c.m.lock().unwrap().pedidos.iter().filter(|p| *p == "subir").count();
        assert_eq!(subidas(), 1, "{resposta:?}");
        let onde = c.hub.por_fechar.lock().unwrap()[0].0.clone();
        assert_eq!(onde.as_deref(), so_nesta_peca.then_some(PECA));
        // O vídeo final sai para as redes: continua a subir como sempre.
        drive::subir(&c.hub, None, "s", PECA, &v, TipoDeFicheiro::Final, None).await.unwrap();
        assert_eq!(c.m.lock().unwrap().ficheiros.last().unwrap().acesso, "link");
    }
    let c = cena("draft").await;
    let (a, p) = c.novo("Um");
    let v = c.video(b"x");
    c.enviar(&a).await;
    crate::hub::brutos::subir_copia(&c.hub, None, "s", PECA, &v, "C1.mp4").await.unwrap();
    subir_versao(&c.hub, None, "s", PECA, &v, &p).await.unwrap();
    let d = c.m.lock().unwrap();
    let acessos: Vec<_> = d.ficheiros.iter().filter(|f| !f.pasta).map(|f| (f.nome.rsplit('.').next().unwrap(), f.acesso.as_str())).collect();
    assert_eq!(acessos, [("hnestudio", "equipa"), ("mp4", "equipa"), ("hnestudio", "equipa"), ("mp4", "link")]);
}

#[tokio::test]
async fn video_final_numa_peca_fechada_nem_comeca_a_subir() {
    for status in ["approved", "published", "cancelled"] {
        let c = cena(status).await;
        let v = c.video(b"x");
        let r = drive::subir(&c.hub, None, "s", PECA, &v, TipoDeFicheiro::Final, None).await;
        assert!(r.is_err(), "{status}");
        assert!(c.m.lock().unwrap().ficheiros.is_empty());
    }
}

#[tokio::test]
async fn se_a_gravacao_falhar_repete_so_a_gravacao() {
    let c = cena("draft").await;
    c.m.lock().unwrap().pasta_da_peca = Some("pp".into());
    c.m.lock().unwrap().recusar_gravar = true;
    let v = c.video(b"video");
    let r = drive::subir(&c.hub, None, "s", PECA, &v, TipoDeFicheiro::Final, None).await.unwrap();
    assert!(r.erro_ao_gravar.is_some() && !r.passou_a_arte_da_peca);
    assert!(drive::gravar_video_na_peca(&c.hub, PECA, &r.ficheiro).await.is_err());
    c.m.lock().unwrap().recusar_gravar = false;
    for _ in 0..2 {
        assert!(drive::gravar_video_na_peca(&c.hub, PECA, &r.ficheiro).await.unwrap());
    }
    let d = c.m.lock().unwrap();
    assert_eq!(d.arte.as_ref().unwrap(), &(r.ficheiro.file_id.clone(), "video/mp4".into()));
    assert_eq!(d.pedidos.iter().filter(|p| *p == "subir").count(), 1);
    assert_eq!(d.escritas.len(), 1, "a segunda vez já lá está");
    assert_eq!(d.escritas[0]["file_size"], 5);
}

#[test]
fn nomes() {
    let mut p = projecto::novo("x", None);
    p.revisao = 42;
    let c = chave(&p.id, 42, &p.gravado_em);
    assert_eq!(ler_nome_do_projecto(&nome_do_projecto(&p, "Ana/B")), Some((42, Some("AnaB".into()), c.clone())));
    assert_ne!(c, chave(&p.id, 42, "outra hora"));
    assert_eq!(ler_nome_do_projecto("notas.hnestudio"), None);
    assert_eq!(ler_nome_da_versao(&nome_da_versao(3, "Ana")), Some((3, Some("Ana".into()))));
    assert_eq!(versao_do_video("O meu Reel v12.mp4"), Some(12));
    assert_eq!(versao_do_video("O meu Reel.mp4"), None);
    assert_eq!(titulo_para_ficheiro("a/b: \"c\"?"), "a b c");
    assert!(nome_seguro("../x").is_err());
}

#[tokio::test]
async fn um_video_grande_a_meio_continua_a_mesma_versao() {
    let c = cena("draft").await;
    let (_, p) = c.novo("Aula");
    let v = c.video(&vec![7; 6_000_000]);
    assert!(subir_versao(&c.hub, None, "s", PECA, &v, &p).await.unwrap_err().contains("continua de onde ficou"));
    {
        let mut d = c.m.lock().unwrap();
        assert!(d.vivos("Versões").is_empty(), "uma versão sem vídeo não é uma versão");
        // Se o editor se fechou em vez de falhar, o projecto da versão 1 ficou lá.
        let projecto = d.ficheiros.iter_mut().find(|f| f.nome.starts_with("v1 ")).unwrap();
        projecto.lixo = false;
        d.google_em_baixo = false;
    }
    let r = subir_versao(&c.hub, None, "s", PECA, &v, &p).await.unwrap();
    let d = c.m.lock().unwrap();
    assert_eq!((r.numero, d.vivos("Versões").len()), (1, 1));
    let video = d.ficheiros.iter().find(|f| f.id == r.video.file_id).unwrap();
    assert_eq!((video.nome.as_str(), video.dados.len()), ("Aula v1.mp4", 6_000_000));
    assert_eq!(d.arte.as_ref().unwrap().0, video.id);
}
