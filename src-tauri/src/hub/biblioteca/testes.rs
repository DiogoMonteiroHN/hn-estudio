//! Contra um Hub e um Drive a fingir, com pastas inventadas. Nunca fala com os verdadeiros.
use super::super::descargas::a_correr;
use super::*;
use axum::extract::{Query, State};
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{json, Value};
use std::sync::Arc;

/// Cada teste tem os seus ids (`<t>raiz`, `<t>a`…): o que já se listou é comum ao programa todo.
struct AFingir {
    t: &'static str,
    /// pasta → o que tem dentro
    drive: Mutex<HashMap<String, Vec<Value>>>,
    /// pasta (ou `*`) → o que a função responde em vez da lista
    falhas: Mutex<HashMap<String, (u16, &'static str)>>,
    ligacao: Value,
    acesso: bool,
    pedidos: Mutex<Vec<String>>,
    endereco: Mutex<String>,
}

fn f(id: &str, nome: &str, mime: &str) -> Value {
    json!({ "id": id, "name": nome, "mimeType": mime, "webViewLink": format!("https://drive.google.com/file/d/{id}/view"), "size": "6", "createdTime": "2026-01-02T10:00:00.000Z", "modifiedTime": "2026-03-04T10:00:00.500Z" })
}
fn d(id: &str, nome: &str) -> Value {
    json!({ "id": id, "name": nome, "mimeType": TIPO_PASTA, "webViewLink": "https://outro.exemplo/x" })
}

fn normal(t: &'static str) -> AFingir {
    let i = |x: &str| format!("{t}{x}");
    AFingir {
        t,
        drive: Mutex::new(HashMap::from([
            (i("raiz"), vec![d(&i("a"), "Campanha: Verão?"), d(&i("crv"), "Criativos"), d(&i("vazia"), "Vazia"), f(&i("logo"), "Logo.PNG", "image/png"), f(&i("doc"), "Plano", "application/vnd.google-apps.document")]),
            (i("a"), vec![d(&i("b"), "Fotos"), f(&i("um"), "um.jpg", "image/jpeg"), f(&i("dois"), "um.jpg", "image/jpeg")]),
            (i("b"), vec![f(&i("sem"), "Sem extensão", "video/mp4"), f(&i("at"), "Atalho", TIPO_ATALHO)]),
            (i("crv"), vec![f(&i("segredo"), "peca.mp4", "video/mp4")]),
        ])),
        falhas: Default::default(),
        ligacao: json!([{ "root_folder_id": i("raiz"), "has_access_token": true }]),
        acesso: true,
        pedidos: Default::default(),
        endereco: Default::default(),
    }
}

async fn hub_a_fingir(x: AFingir) -> (ClienteDoHub, Arc<AFingir>) {
    let x = Arc::new(x);
    type S = State<Arc<AFingir>>;
    let r = Router::new()
        .route("/rest/v1/department_drive_status", get(|State(x): S, Query(q): Query<HashMap<String, String>>| async move {
            assert_eq!(q["department_code"], "eq.marketing");
            Json(x.ligacao.clone())
        }))
        .route("/rest/v1/rpc/has_module_permission", get(|State(x): S| async move { Json(json!(x.acesso)) }))
        .route("/functions/v1/google-drive-list", post(|State(x): S, Json(c): Json<Value>| async move {
            assert_eq!(c["department_code"], "marketing");
            let (pasta, tipo) = (c["folderId"].as_str().unwrap().to_string(), c["type"].as_str().unwrap().to_string());
            x.pedidos.lock().unwrap().push(format!("{tipo} {}", pasta.trim_start_matches(x.t)));
            let falha = { let f = x.falhas.lock().unwrap(); f.get(&pasta).or(f.get(&format!("{tipo} {pasta}"))).or(f.get("*")).copied() };
            if let Some((estado, texto)) = falha {
                if estado == 0 { std::future::pending::<()>().await }
                return (StatusCode::from_u16(estado).unwrap(), Json(json!({ "error": texto }))).into_response();
            }
            let dentro = x.drive.lock().unwrap().get(&pasta).cloned().unwrap_or_default();
            // Como a do Hub: no máximo 100, sem dizer que há mais.
            let files: Vec<Value> = dentro.into_iter().filter(|i| (i["mimeType"] == TIPO_PASTA) == (tipo == "folders")).take(100).collect();
            Json(json!({ "files": files })).into_response()
        }))
        .route("/uc", get(|State(x): S, Query(q): Query<HashMap<String, String>>| async move { do_drive(&x, &q["id"]) }))
        .route("/thumbnail", get(|State(x): S, Query(q): Query<HashMap<String, String>>| async move {
            if q["id"].ends_with("sem") { return StatusCode::NOT_FOUND.into_response() }
            x.pedidos.lock().unwrap().push(format!("mini {}", q["sz"]));
            ([(header::CONTENT_TYPE, "image/png")], "pelo id").into_response()
        }))
        .route("/lh3/:que", get(|axum::extract::Path(que): axum::extract::Path<String>, h: axum::http::HeaderMap| async move {
            assert!(h.get(header::AUTHORIZATION).is_none(), "a sessão do Hub nunca vai para o Google");
            if que.starts_with("velha") { StatusCode::FORBIDDEN.into_response() } else { ([(header::CONTENT_TYPE, "image/png")], que).into_response() }
        }))
        .with_state(x.clone());
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    *x.endereco.lock().unwrap() = base.clone();
    tokio::spawn(async move { axum::serve(l, r).await.unwrap() });
    (ClienteDoHub::de_teste(&base), x)
}

fn do_drive(x: &AFingir, id: &str) -> Response {
    let id = id.trim_start_matches(x.t);
    x.pedidos.lock().unwrap().push(format!("uc {id}"));
    match id {
        "privado" => ([(header::CONTENT_TYPE, "text/html")], "<title>Sign in</title>").into_response(),
        "lento" => {
            let fluxo = futures_util::stream::unfold((), |_| async {
                tokio::time::sleep(Duration::from_millis(20)).await;
                Some((Ok::<_, std::io::Error>("xxxxx"), ()))
            });
            axum::body::Body::from_stream(fluxo).into_response()
        }
        "vazio" => ([(header::CONTENT_TYPE, "text/plain")], "").into_response(),
        _ => ([(header::CONTENT_TYPE, "application/octet-stream")], "bytes!").into_response(),
    }
}

struct Sitio(PathBuf);
impl Sitio {
    fn novo() -> Self {
        let p = std::env::temp_dir().join(format!("hn-biblioteca-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(p.join("pasta")).unwrap();
        Self(p)
    }
    fn pasta(&self) -> PathBuf {
        self.0.join("pasta")
    }
    fn registos(&self) -> PathBuf {
        self.0.join("registos")
    }
    /// Os ficheiros que lá estão, por ordem, com `/`.
    fn tudo(&self) -> Vec<String> {
        fn ver(p: &Path, raiz: &Path, v: &mut Vec<String>) {
            for e in std::fs::read_dir(p).unwrap().flatten() {
                if e.path().is_dir() { ver(&e.path(), raiz, v) } else { v.push(e.path().strip_prefix(raiz).unwrap().to_string_lossy().replace('\\', "/")) }
            }
        }
        let mut v = vec![];
        ver(&self.pasta(), &self.pasta(), &mut v);
        v.sort();
        v
    }
}
impl Drop for Sitio {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn pedido(s: &Sitio, itens: &[(&str, &str)], se_existir: Option<SeExistir>) -> Pedido {
    let itens = itens.iter().map(|(id, dentro)| Pedido1 { id: id.to_string(), dentro: dentro.to_string() }).collect();
    Pedido { descarga_id: uuid::Uuid::new_v4().to_string(), itens, ocupados: vec![], pasta: s.pasta(), se_existir }
}
async fn correr(hub: &ClienteDoHub, s: &Sitio, p: &Pedido) -> FimDaDescarga {
    let fim = descarregar(hub, p, &s.registos(), &|_| {}).await.unwrap();
    assert_eq!(std::fs::read_dir(s.registos()).map_or(0, |d| d.count()), 0, "o registo do que ia a meio ficou por apagar");
    fim
}
fn acabou(f: &FimDaDescarga) -> &[Resultado] {
    match &f.fim { Fim::Acabou { ficheiros, .. } => ficheiros, x => panic!("{x:?}") }
}
fn nomes(v: &[Item]) -> Vec<&str> {
    v.iter().map(|i| i.nome.as_str()).collect()
}

#[tokio::test]
async fn a_primeira_pasta_e_uma_de_dentro() {
    let (hub, x) = hub_a_fingir(normal("p1")).await;
    let p = abrir_pasta(&hub, None).await.unwrap();
    assert_eq!((nomes(&p.pastas), nomes(&p.ficheiros)), (vec!["Campanha: Verão?", "Vazia"], vec!["Logo.PNG", "Plano"]), "sem «Criativos»");
    assert_eq!((p.pastas_cortadas, p.ficheiros_cortados), (false, false));
    let (logo, doc) = (&p.ficheiros[0], &p.ficheiros[1]);
    assert_eq!((logo.formato.as_str(), logo.tamanho, logo.especie), ("PNG", Some(6), Especie::Ficheiro));
    assert_eq!((doc.formato.as_str(), doc.especie), ("?", Especie::DoGoogle));
    assert_eq!(p.pastas[0].no_drive, "https://drive.google.com/drive/folders/p1a", "só se abre um endereço do Google");
    let a = abrir_pasta(&hub, Some("p1a")).await.unwrap();
    assert_eq!(nomes(&a.ficheiros), ["um.jpg", "um.jpg"]);
    x.pedidos.lock().unwrap().clear();
    for id in ["nunca-visto", "p1logo", "p1crv", "x' in parents or '1' = '1"] {
        assert_eq!(abrir_pasta(&hub, Some(id)).await.unwrap_err().codigo, "nao_existe", "{id}");
    }
    assert!(x.pedidos.lock().unwrap().is_empty(), "um id que não veio de uma lista nunca chega ao Hub");
}

#[tokio::test]
async fn cada_falha_tem_o_seu_codigo() {
    for (estado, texto, codigo) in [
        (401, "Invalid token", "sem_sessao"),
        (403, "Sem permissão para consultar este Drive departamental", "sem_permissao"),
        (400, "Department Drive (marketing) not connected", "drive_desligado"),
        (500, "Failed to refresh token: Token has been expired or revoked.", "drive_desligado"),
        (500, "Failed to list files from Drive", "hub"),
    ] {
        let (hub, x) = hub_a_fingir(normal("p2")).await;
        x.falhas.lock().unwrap().insert("*".into(), (estado, texto));
        assert_eq!(abrir_pasta(&hub, None).await.unwrap_err().codigo, codigo, "{estado} {texto}");
    }
    for (ligacao, acesso, codigo) in [
        (json!([]), false, "sem_permissao"),
        (json!([]), true, "drive_desligado"),
        (json!([{ "root_folder_id": "x", "has_access_token": false }]), true, "drive_desligado"),
        (json!([{ "root_folder_id": null, "has_access_token": true }]), true, "sem_raiz"),
    ] {
        let (hub, _) = hub_a_fingir(AFingir { ligacao, acesso, ..normal("p2") }).await;
        assert_eq!(abrir_pasta(&hub, None).await.unwrap_err().codigo, codigo);
    }
    assert_eq!(abrir_pasta(&ClienteDoHub::de_teste("http://127.0.0.1:1"), None).await.unwrap_err().codigo, "sem_rede");
    assert_eq!(abrir_pasta(&ClienteDoHub::default(), None).await.unwrap_err().codigo, "sem_sessao");
}

#[tokio::test]
async fn vazia_nao_e_o_mesmo_que_ja_nao_estar_la() {
    let (hub, x) = hub_a_fingir(normal("p3")).await;
    abrir_pasta(&hub, None).await.unwrap();
    let v = abrir_pasta(&hub, Some("p3vazia")).await.unwrap();
    assert!(v.pastas.is_empty() && v.ficheiros.is_empty());
    x.drive.lock().unwrap().get_mut("p3raiz").unwrap().retain(|i| i["id"] != "p3vazia");
    assert_eq!(abrir_pasta(&hub, Some("p3vazia")).await.unwrap_err().codigo, "nao_existe");
}

#[tokio::test]
async fn uma_lista_cheia_diz_se_cortada() {
    let x = normal("p4");
    x.drive.lock().unwrap().insert("p4a".into(), (0..130).map(|n| f(&format!("p4n{n}"), &format!("{n:03}.jpg"), "image/jpeg")).collect());
    let (hub, _) = hub_a_fingir(x).await;
    abrir_pasta(&hub, None).await.unwrap();
    let p = abrir_pasta(&hub, Some("p4a")).await.unwrap();
    assert_eq!((p.ficheiros.len(), p.ficheiros_cortados, p.pastas_cortadas), (100, true, false));
    let r = percorrer(&hub, "p4raiz", &Lidas::default(), &CancellationToken::new(), &|_, _| {}).await.unwrap();
    assert_eq!(r.por_ver, [PorVer { id: "p4a".into(), caminho: vec!["Campanha: Verão?".into()], codigo: "cortada" }]);
}

#[tokio::test]
async fn percorrer_da_tudo_com_o_caminho_e_diz_o_que_falhou() {
    let (hub, x) = hub_a_fingir(normal("p5")).await;
    let avisos = Mutex::new(vec![]);
    abrir_pasta(&hub, None).await.unwrap();
    let r = percorrer(&hub, "p5raiz", &Lidas::default(), &CancellationToken::new(), &|p, f| avisos.lock().unwrap().push((p, f))).await.unwrap();
    assert_eq!(nomes(&r.pastas), ["Campanha: Verão?", "Vazia", "Fotos"]);
    assert_eq!(nomes(&r.ficheiros), ["Logo.PNG", "Plano", "um.jpg", "um.jpg", "Atalho", "Sem extensão"]);
    assert_eq!(r.ficheiros[5].caminho, ["Campanha: Verão?", "Fotos"]);
    assert_eq!(avisos.lock().unwrap().last(), Some(&(3, 6)));
    assert!(!r.parado && r.por_ver.is_empty());
    assert!(!x.pedidos.lock().unwrap().iter().any(|p| p.contains("crv")), "«Criativos» nem se lê");

    x.falhas.lock().unwrap().insert("p5b".into(), (500, "Failed to list files from Drive"));
    let r = percorrer(&hub, "p5raiz", &Lidas::default(), &CancellationToken::new(), &|_, _| {}).await.unwrap();
    assert_eq!(r.por_ver.iter().map(|v| (v.caminho.join("/"), v.codigo)).collect::<Vec<_>>(), [("Campanha: Verão?/Fotos".to_string(), "hub")]);
    x.falhas.lock().unwrap().insert("p5b".into(), (403, "Sem permissão"));
    assert_eq!(percorrer(&hub, "p5raiz", &Lidas::default(), &CancellationToken::new(), &|_, _| {}).await.unwrap_err().codigo, "sem_permissao");
}

#[tokio::test]
async fn percorrer_tem_limite_nao_anda_em_circulo_e_para() {
    let x = normal("p6");
    x.drive.lock().unwrap().insert("p6raiz".into(), (0..12).map(|n| d(&format!("p6s{n:02}"), &format!("{n:02}"))).collect());
    x.drive.lock().unwrap().insert("p6s00".into(), vec![d("p6raiz", "Volta"), f("p6x", "x.png", "image/png")]);
    let (hub, x) = hub_a_fingir(x).await;
    let r = percorrer(&hub, "p6raiz", &Lidas::default(), &CancellationToken::new(), &|_, _| {}).await.unwrap();
    assert_eq!((r.pastas.len(), r.por_ver.len()), (12, 12 + 1 - PASTAS_NO_MAXIMO));
    assert!(r.por_ver.iter().all(|v| v.codigo == "limite"));
    x.falhas.lock().unwrap().insert("p6s03".into(), (0, "nunca responde"));
    let parar = CancellationToken::new();
    let r = tokio::time::timeout(Duration::from_secs(5), percorrer(&hub, "p6raiz", &Lidas::default(), &parar, &|_, f| if f == 1 { parar.cancel() })).await.expect("não parou").unwrap();
    assert!(r.parado && nomes(&r.ficheiros) == ["x.png"], "o que já se tinha lido fica: {r:?}");
}

#[tokio::test]
async fn descarregar_ficheiros_e_uma_pasta_inteira() {
    let (hub, _) = hub_a_fingir(normal("p7")).await;
    abrir_pasta(&hub, None).await.unwrap();
    let s = Sitio::novo();
    let fim = correr(&hub, &s, &pedido(&s, &[("p7logo", ""), ("p7a", ""), ("p7doc", ""), ("nunca", "")], None)).await;
    assert_eq!(s.tudo(), ["Campanha- Verão-/Fotos/Sem extensão.mp4", "Campanha- Verão-/um (2).jpg", "Campanha- Verão-/um.jpg", "Logo.png"]);
    let falhas: Vec<_> = acabou(&fim).iter().filter_map(|r| Some((r.nome.replace('\\', "/"), r.erro.as_ref()?.codigo))).collect();
    assert_eq!(falhas, [("Campanha- Verão-/Fotos/Atalho".into(), "so_no_drive"), ("Plano".into(), "so_no_drive"), (String::new(), "nao_existe")]);
    assert!(fim.por_ver.is_empty());
}

#[tokio::test]
async fn a_pasta_que_nao_se_leu_diz_se_e_repete_se_no_mesmo_sitio() {
    let (hub, x) = hub_a_fingir(normal("p8")).await;
    abrir_pasta(&hub, None).await.unwrap();
    x.falhas.lock().unwrap().insert("p8b".into(), (500, "Failed to list files from Drive"));
    let s = Sitio::novo();
    let fim = correr(&hub, &s, &pedido(&s, &[("p8a", "")], None)).await;
    assert_eq!(fim.por_ver, [PorVer { id: "p8b".into(), caminho: vec!["Campanha- Verão-".into(), "Fotos".into()], codigo: "hub" }]);
    assert_eq!(s.tudo(), ["Campanha- Verão-/um (2).jpg", "Campanha- Verão-/um.jpg"]);
    x.falhas.lock().unwrap().clear();
    correr(&hub, &s, &pedido(&s, &[("p8b", "Campanha- Verão-")], None)).await;
    assert_eq!(s.tudo()[0], "Campanha- Verão-/Fotos/Sem extensão.mp4");
    // Um caminho vindo do ecrã nunca sai da pasta escolhida.
    correr(&hub, &s, &pedido(&s, &[("p8logo", "../../fora"), ("p8logo", "C:\\x")], None)).await;
    assert_eq!(s.tudo().iter().filter(|n| n.ends_with("Logo.png")).count(), 2, "{:?}", s.tudo());
}

#[tokio::test]
async fn pergunta_antes_de_escrever_por_cima_e_nao_percorre_outra_vez() {
    let (hub, x) = hub_a_fingir(normal("p9")).await;
    abrir_pasta(&hub, None).await.unwrap();
    let s = Sitio::novo();
    std::fs::create_dir_all(s.pasta().join("Campanha- Verão-")).unwrap();
    let meu = s.pasta().join("Campanha- Verão-/um.jpg");
    std::fs::write(&meu, "meu").unwrap();
    let fim = correr(&hub, &s, &pedido(&s, &[("p9a", "")], None)).await;
    let Fim::JaExistem { nomes } = fim.fim else { panic!() };
    assert_eq!(nomes.iter().map(|n| n.replace('\\', "/")).collect::<Vec<_>>(), ["Campanha- Verão-/um.jpg"]);
    assert!(!x.pedidos.lock().unwrap().iter().any(|p| p.starts_with("uc")), "perguntar vem antes de descarregar");
    correr(&hub, &s, &pedido(&s, &[("p9a", "")], Some(SeExistir::OutroNome))).await;
    assert_eq!(std::fs::read(&meu).unwrap(), b"meu");
    assert_eq!(s.tudo().len(), 4);
    let listas = |x: &AFingir| x.pedidos.lock().unwrap().iter().filter(|p| *p == "files b").count();
    assert!(listas(&x) <= 2, "o plano devia ter ficado guardado"); // outro teste a correr ao lado pode ter-lhe ficado com o lugar
    correr(&hub, &s, &pedido(&s, &[("p9a", "")], Some(SeExistir::Substituir))).await;
    assert_eq!(std::fs::read(&meu).unwrap(), b"bytes!");
}

#[tokio::test]
async fn um_que_saiu_do_drive_ou_sem_acesso_nao_se_descarrega() {
    let (hub, x) = hub_a_fingir(normal("q1")).await;
    abrir_pasta(&hub, None).await.unwrap();
    x.drive.lock().unwrap().get_mut("q1raiz").unwrap().retain(|i| i["id"] != "q1logo");
    let s = Sitio::novo();
    assert_eq!(acabou(&correr(&hub, &s, &pedido(&s, &[("q1logo", "")], None)).await)[0].erro.as_ref().unwrap().codigo, "nao_existe");
    x.falhas.lock().unwrap().insert("*".into(), (403, "Sem permissão"));
    for id in ["q1logo", "q1a"] {
        assert_eq!(descarregar(&hub, &pedido(&s, &[(id, "")], None), &s.registos(), &|_| {}).await.unwrap_err().codigo, "sem_permissao", "{id}");
    }
    assert!(s.tudo().is_empty());
}

#[tokio::test]
async fn parar_a_meio_e_enquanto_se_le_o_hub() {
    let x = normal("q2");
    x.drive.lock().unwrap().get_mut("q2raiz").unwrap().push(f("q2lento", "Lento.mov", "video/quicktime"));
    let (hub, x) = hub_a_fingir(x).await;
    abrir_pasta(&hub, None).await.unwrap();
    let s = Sitio::novo();
    let p = pedido(&s, &[("q2logo", ""), ("q2lento", "")], None);
    let reg = s.registos();
    let avisar = |a: Progresso| if a.feitos == 1 { parar(&p.descarga_id) };
    let fim = tokio::time::timeout(Duration::from_secs(5), descarregar(&hub, &p, &reg, &avisar)).await.expect("não parou").unwrap();
    assert_eq!(acabou(&fim).iter().map(|r| r.como.clone()).collect::<Vec<_>>(), [Como::Descarregado, Como::Parado]);
    assert_eq!(s.tudo(), ["Logo.png"]);
    assert!(!a_correr(&p.descarga_id));

    x.falhas.lock().unwrap().insert("*".into(), (0, "nunca responde"));
    let p = pedido(&s, &[("q2a", "")], None);
    let a_parar = async {
        tokio::time::sleep(Duration::from_millis(50)).await;
        parar(&p.descarga_id);
    };
    let (fim, _) = tokio::time::timeout(Duration::from_secs(5), async { tokio::join!(descarregar(&hub, &p, &reg, &|_| {}), a_parar) }).await.expect("não parou");
    let fim = fim.unwrap();
    assert_eq!((acabou(&fim)[0].como.clone(), acabou(&fim)[0].nome.as_str()), (Como::Parado, "Campanha- Verão-"));
}

#[tokio::test]
async fn a_copia_para_abrir_num_modulo() {
    let (hub, x) = hub_a_fingir(normal("q3")).await;
    abrir_pasta(&hub, None).await.unwrap();
    let s = Sitio::novo();
    let pasta = s.pasta().join("Biblioteca"); // ainda não existe
    let copia = || async { copiar(&hub, &uuid::Uuid::new_v4().to_string(), "q3logo", &pasta, &s.registos(), &|_| {}).await.unwrap().caminho.map(PathBuf::from).unwrap() };
    let c = copia().await;
    assert_eq!(c, pasta.join("Logo.png"));
    assert_eq!(copia().await, c, "a mesma cópia serve outra vez");
    let descidas = || x.pedidos.lock().unwrap().iter().filter(|p| *p == "uc logo").count();
    assert_eq!(descidas(), 1);
    // Mexida, mesmo com o mesmo tamanho: fica como está, e faz-se outra.
    std::fs::write(&c, "minha!").unwrap();
    assert_eq!(copia().await, pasta.join("Logo (2).png"));
    assert_eq!((std::fs::read(&c).unwrap(), descidas()), (b"minha!".to_vec(), 2));
    // O que não se pode abrir diz porquê, e parar não deixa nada.
    for (id, codigo) in [("q3doc", "so_no_drive"), ("nunca", "nao_existe")] {
        assert_eq!(copiar(&hub, "c", id, &pasta, &s.registos(), &|_| {}).await.unwrap_err().codigo, codigo);
    }
    parar("cedo-b");
    assert_eq!(copiar(&hub, "cedo-b", "q3logo", &pasta, &s.registos(), &|_| {}).await.unwrap(), Copia { caminho: None });
    x.drive.lock().unwrap().get_mut("q3raiz").unwrap().push(f("q3privado", "p.png", "image/png"));
    abrir_pasta(&hub, None).await.unwrap();
    assert_eq!(copiar(&hub, "d", "q3privado", &pasta, &s.registos(), &|_| {}).await.unwrap_err().codigo, "nao_partilhado");
    assert_eq!(s.tudo(), ["Biblioteca/Logo (2).png", "Biblioteca/Logo.png"]);
}

#[tokio::test]
async fn amostras() {
    let (hub, x) = hub_a_fingir(normal("q4")).await;
    let base = x.endereco.lock().unwrap().clone();
    let com = |id: &str, nome: &str, tamanho: &str, mini: Option<String>| {
        let mut v = f(&format!("q4{id}"), nome, "image/png");
        v["size"] = json!(tamanho);
        v["thumbnailLink"] = json!(mini);
        v
    };
    x.drive.lock().unwrap().get_mut("q4raiz").unwrap().extend([
        com("grande", "g.png", "5000", Some(format!("{base}/lh3/nova=s220"))),
        com("velha", "v.jpg", "10", Some(format!("{base}/lh3/velha=s220"))),
        com("fora", "f.jpg", "10", Some("https://outro.exemplo/x=s220".into())),
        com("privado", "p.png", "10", Some(format!("{base}/lh3/privada=s220"))),
        com("sem", "s.mp4", "10", None),
    ]);
    abrir_pasta(&hub, None).await.unwrap();
    for (id, grande, esperado) in [
        ("logo", false, Ok("bytes!")),           // pequeno e com transparência: inteiro
        ("grande", false, Ok("nova=s480")),
        ("grande", true, Ok("nova=s1600")),
        ("velha", false, Ok("pelo id")),         // o endereço caducou
        ("fora", false, Ok("pelo id")),          // só dos servidores do Google
        ("privado", false, Ok("privada=s480")),  // sem partilha por ligação ainda há miniatura
        ("sem", false, Err("sem_miniatura")),
        ("a", false, Err("sem_miniatura")),
        ("nunca", false, Err("nao_existe")),
    ] {
        let r = amostra(&hub, &format!("q4{id}"), grande).await;
        assert_eq!(r.map(|b| String::from_utf8(b).unwrap()).map_err(|e| e.codigo), esperado.map(String::from), "{id}");
    }
    assert!(endereco_da_miniatura(&hub, "https://lh3.googleusercontent.com/abc=s220", 480).unwrap().ends_with("abc=s480"));
    for mau in ["http://lh3.googleusercontent.com/a=s220", "https://googleusercontent.com.exemplo.pt/a", "https://exemplo.pt/.googleusercontent.com", "x"] {
        assert_eq!(endereco_da_miniatura(&hub, mau, 480), None, "{mau}");
    }
}

#[test]
fn a_extensao_e_a_que_se_reconhece_ou_a_do_drive() {
    for (nome, mime, base, ext, formato) in [
        ("Campanha 30.12", "image/jpeg", "Campanha 30.12", ".jpg", "JPG"),
        ("Contrato v1.2", "application/pdf", "Contrato v1.2", ".pdf", "PDF"),
        ("Locução final", "audio/flac", "Locução final", ".flac", "FLAC"),
        ("logo.ai", "application/pdf", "logo", ".ai", "AI"),
        ("Foto.JPEG", "image/jpeg", "Foto", ".jpeg", "JPEG"),
        ("Título.mogrt", "application/zip", "Título", ".mogrt", "MOGRT"),
        ("Legendas.srt", "text/plain", "Legendas", ".srt", "SRT"),
        ("Pausa.pps", "application/vnd.ms-powerpoint", "Pausa", ".pps", "PPS"),
        ("00012.m2ts", "video/mp2t", "00012.m2ts", ".mts", "MTS"),
        ("Logo.final", "image/png", "Logo.final", ".png", "PNG"),
        ("Cartaz.final", "application/illustrator", "Cartaz.final", ".ai", "AI"),
        ("Orçamento.v2", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Orçamento.v2", ".xlsx", "XLSX"),
        ("Logo.ps", "application/postscript", "Logo.ps", ".eps", "EPS"),
        ("SLog3.3dl", "text/plain", "SLog3", ".3dl", "3DL"),
        ("Letras.7z.001", "application/x-7z-compressed", "Letras.7z", ".001", "001"),
        ("Suplemento.xla", "application/vnd.ms-excel", "Suplemento", ".xla", "XLA"),
        ("Notas 30.12", "text/plain", "Notas 30.12", ".txt", "TXT"),
        ("Orçamento 2.0", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Orçamento 2.0", ".xlsx", "XLSX"),
        ("Foto.heif", "image/heif", "Foto", ".heif", "HEIF"),
        ("pagina.indd", "application/octet-stream", "pagina", ".indd", "INDD"),
        ("sem nada", "application/octet-stream", "sem nada", "", "?"),
    ] {
        let i = Item::novo(serde_json::from_value(f("1", nome, mime)).unwrap(), "0").unwrap();
        assert_eq!((i.no_disco(), i.formato.as_str()), ((base.to_string(), ext.to_string()), formato), "{nome}");
    }
}

#[tokio::test]
async fn so_se_esconde_a_pasta_dos_criativos_que_esta_na_raiz() {
    let (hub, x) = hub_a_fingir(normal("q6")).await;
    x.drive.lock().unwrap().get_mut("q6a").unwrap().push(d("q6funda", "Criativos"));
    x.drive.lock().unwrap().insert("q6funda".into(), vec![f("q6x", "x.png", "image/png")]);
    let raiz = abrir_pasta(&hub, None).await.unwrap();
    assert!(!nomes(&raiz.pastas).contains(&"Criativos"));
    assert!(nomes(&abrir_pasta(&hub, Some("q6a")).await.unwrap().pastas).contains(&"Criativos"));
    assert_eq!(nomes(&abrir_pasta(&hub, Some("q6funda")).await.unwrap().ficheiros), ["x.png"]);
}

#[tokio::test]
async fn o_que_vai_numa_pasta_escolhida_nao_vai_tambem_solto() {
    let (hub, x) = hub_a_fingir(normal("q7")).await;
    abrir_pasta(&hub, None).await.unwrap();
    percorrer(&hub, "q7a", &Lidas::default(), &CancellationToken::new(), &|_, _| {}).await.unwrap();
    let s = Sitio::novo();
    correr(&hub, &s, &pedido(&s, &[("q7a", "")], None)).await;
    let so_a_pasta = s.tudo();
    let s = Sitio::novo();
    correr(&hub, &s, &pedido(&s, &[("q7um", ""), ("q7b", ""), ("q7a", "")], None)).await;
    assert_eq!(s.tudo(), so_a_pasta);
    let listas = |x: &AFingir| x.pedidos.lock().unwrap().iter().filter(|p| *p == "files b").count();
    let antes = listas(&x);
    let s = Sitio::novo();
    correr(&hub, &s, &pedido(&s, &[("q7a", "")], None)).await;
    let com_uma = listas(&x) - antes;
    let s = Sitio::novo();
    correr(&hub, &s, &pedido(&s, &[("q7a", ""), ("q7b", "")], None)).await;
    assert!(com_uma > 0);
    assert_eq!(listas(&x) - antes - com_uma, com_uma, "a de dentro só se lê uma vez");
    // Entretanto o ficheiro saiu da pasta: já não vai dentro dela, e não pode ficar por trazer.
    {
        let mut drive = x.drive.lock().unwrap();
        let a = drive.get_mut("q7a").unwrap();
        let onde = a.iter().position(|i| i["id"] == "q7um").unwrap();
        let um = a.remove(onde);
        drive.get_mut("q7raiz").unwrap().push(um);
    }
    abrir_pasta(&hub, None).await.unwrap();
    let s = Sitio::novo();
    correr(&hub, &s, &pedido(&s, &[("q7um", ""), ("q7a", "")], None)).await;
    assert!(s.tudo().contains(&"um.jpg".to_string()), "{:?}", s.tudo());
}

#[tokio::test]
async fn um_escolhido_debaixo_de_uma_pasta_por_ler_espera_por_ela() {
    for (estado, codigo) in [(500, "hub"), (404, "hub")] {
        let (hub, x) = hub_a_fingir(normal("q8")).await;
        {
            let mut drive = x.drive.lock().unwrap();
            drive.get_mut("q8b").unwrap().push(d("q8c", "Dia 1"));
            drive.insert("q8c".into(), vec![f("q8x", "x.jpg", "image/jpeg")]);
        }
        abrir_pasta(&hub, None).await.unwrap();
        percorrer(&hub, "q8a", &Lidas::default(), &CancellationToken::new(), &|_, _| {}).await.unwrap();
        x.falhas.lock().unwrap().insert("q8b".into(), (estado, "Failed to list files from Drive"));
        let s = Sitio::novo();
        let itens = [("q8x", ""), ("q8sem", ""), ("q8c", ""), ("q8a", "")];
        let fim = correr(&hub, &s, &pedido(&s, &itens, None)).await;
        assert_eq!(fim.por_ver.iter().map(|v| (v.id.as_str(), v.codigo)).collect::<Vec<_>>(), [("q8b", codigo)]);
        assert_eq!(s.tudo(), ["Campanha- Verão-/um (2).jpg", "Campanha- Verão-/um.jpg"]);
        x.falhas.lock().unwrap().clear();
        correr(&hub, &s, &pedido(&s, &[("q8b", "Campanha- Verão-")], None)).await;
        assert_eq!(s.tudo(), ["Campanha- Verão-/Fotos/Dia 1/x.jpg", "Campanha- Verão-/Fotos/Sem extensão.mp4", "Campanha- Verão-/um (2).jpg", "Campanha- Verão-/um.jpg"]);
    }
}

#[tokio::test]
async fn para_la_do_que_a_pasta_mostra_vai_na_mesma_para_o_lugar_dela() {
    let (hub, x) = hub_a_fingir(normal("q9")).await;
    abrir_pasta(&hub, None).await.unwrap();
    percorrer(&hub, "q9a", &Lidas::default(), &CancellationToken::new(), &|_, _| {}).await.unwrap();
    // A pasta «a» enche: «Fotos» e «um.jpg», já escolhidos, passam para depois dos 100 que o Hub dá.
    {
        let mut drive = x.drive.lock().unwrap();
        let a = drive.get_mut("q9a").unwrap();
        let mut cheia: Vec<Value> = (0..100).flat_map(|n| [d(&format!("q9d{n}"), &format!("P{n}")), f(&format!("q9f{n}"), &format!("{n}.jpg"), "image/jpeg")]).collect();
        cheia.append(a);
        *a = cheia;
    }
    let s = Sitio::novo();
    correr(&hub, &s, &pedido(&s, &[("q9um", ""), ("q9b", ""), ("q9a", "")], None)).await;
    let tudo = s.tudo();
    assert!(tudo.iter().all(|n| n.starts_with("Campanha- Verão-/")), "{tudo:?}");
    assert!(tudo.contains(&"Campanha- Verão-/Fotos/Sem extensão.mp4".to_string()) && tudo.contains(&"Campanha- Verão-/um.jpg".to_string()), "{tudo:?}");
}

#[tokio::test]
async fn uma_que_mudou_de_sitio_vem_mesmo_que_a_antiga_ja_nao_exista() {
    let (hub, x) = hub_a_fingir(normal("r1")).await;
    abrir_pasta(&hub, None).await.unwrap();
    percorrer(&hub, "r1a", &Lidas::default(), &CancellationToken::new(), &|_, _| {}).await.unwrap();
    {
        let mut drive = x.drive.lock().unwrap();
        drive.insert("r1a".into(), vec![]);
        drive.get_mut("r1raiz").unwrap().retain(|i| i["id"] != "r1a");
    }
    let s = Sitio::novo();
    let fim = correr(&hub, &s, &pedido(&s, &[("r1a", ""), ("r1b", "")], None)).await;
    assert_eq!(fim.por_ver.iter().map(|v| v.codigo).collect::<Vec<_>>(), ["nao_existe"]);
    assert!(s.tudo()[0].ends_with("Fotos/Sem extensão.mp4"), "{:?}", s.tudo());
}

#[tokio::test]
async fn um_ficheiro_vazio_no_drive_tambem_se_descarrega() {
    let (hub, x) = hub_a_fingir(normal("q5")).await;
    let mut vazio = f("q5vazio", "notas.txt", "text/plain");
    vazio["size"] = json!("0");
    x.drive.lock().unwrap().get_mut("q5raiz").unwrap().push(vazio);
    abrir_pasta(&hub, None).await.unwrap();
    let s = Sitio::novo();
    let fim = correr(&hub, &s, &pedido(&s, &[("q5vazio", "")], None)).await;
    assert_eq!(acabou(&fim)[0].como, Como::Descarregado);
    assert_eq!(s.tudo(), ["notas.txt"]);
}

/// O ecrã (src/ecras/biblioteca/api.ts) manda e lê exactamente isto.
#[test]
fn o_que_se_troca_com_o_ecra() {
    let p: Pedido = serde_json::from_value(json!({ "descarga_id": "d", "itens": [{ "id": "1", "dentro": "A/B" }], "ocupados": ["a.png"], "pasta": "/x", "se_existir": "saltar" })).unwrap();
    assert_eq!((p.itens[0].dentro.as_str(), p.se_existir), ("A/B", Some(SeExistir::Saltar)));
    let fim = FimDaDescarga { fim: Fim::Acabou { pasta: "/x".into(), ficheiros: vec![] }, por_ver: vec![PorVer { id: "1".into(), caminho: vec!["A".into()], codigo: "cortada" }] };
    assert_eq!(serde_json::to_value(fim).unwrap(), json!({ "tipo": "acabou", "pasta": "/x", "ficheiros": [], "por_ver": [{ "id": "1", "caminho": ["A"], "codigo": "cortada" }] }));
    let i = Item::novo(serde_json::from_value(f("1", "a.PNG", "image/png")).unwrap(), "0").unwrap();
    assert_eq!(serde_json::to_value(i).unwrap(), json!({ "id": "1", "nome": "a.PNG", "especie": "ficheiro", "mime": "image/png", "formato": "PNG", "tamanho": 6, "criado": "2026-01-02T10:00:00.000Z",
        "modificado": "2026-03-04T10:00:00.500Z", "no_drive": "https://drive.google.com/file/d/1/view", "caminho": [], "pai": "0" }));
    assert_eq!(serde_json::to_value([Especie::Pasta, Especie::DoGoogle, Especie::Atalho]).unwrap(), json!(["pasta", "do_google", "atalho"]));
    assert_eq!(serde_json::to_value(Copia { caminho: None }).unwrap(), json!({ "caminho": null }));
}
