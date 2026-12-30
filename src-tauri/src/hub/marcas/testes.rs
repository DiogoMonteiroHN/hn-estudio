//! Contra um Hub e um Drive a fingir, com marcas inventadas. Nunca fala com os verdadeiros.
use super::super::descargas::{a_correr, anotar, limpar, trazer, FIM_DO_PARCIAL};
use super::*;
use axum::extract::{Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use serde_json::{json, Value};
use std::sync::Arc;
use std::time::Duration;

const ID: &str = "00000000-0000-4000-8000-0000000000";

struct AFingir {
    marcas: bool,
    acesso: bool,
    estado: u16,
    ficheiros: Value,
    pedidos: Mutex<Vec<String>>,
}

fn linha(n: u8, seccao: &str, nome: &str, original: &str, drive: Option<&str>) -> Value {
    json!({ "id": format!("{ID}{n:02}"), "seccao": seccao, "nome": nome, "uso": null, "drive_file_id": drive,
        "link_url": if drive.is_none() { Some("https://exemplo.pt/modelo") } else { None }, "mime_type": null, "tamanho": 5,
        "ficheiro_original": original, "formato": null, "licenca_url": null, "licenca_valida_ate": null, "licenca_nota": null })
}

fn normal() -> AFingir {
    AFingir {
        marcas: true,
        acesso: true,
        estado: 200,
        ficheiros: json!([
            linha(1, "logotipos", "Principal", "a.png", Some("png")),
            linha(2, "logotipos", "Principal", "a.svg", Some("svg")),
            linha(3, "logotipos", "principal", "b.PNG", Some("png")),
            linha(4, "fontes", "Letra: Uma?", "letra.ttf", Some("ttf")),
            linha(5, "modelos", "Só ligação", "", None),
            linha(6, "videos", "Intro", "intro.mp4", Some("grande")),
        ]),
        pedidos: Default::default(),
    }
}

async fn hub_a_fingir(f: AFingir) -> (ClienteDoHub, Arc<AFingir>) {
    let f = Arc::new(f);
    type S = State<Arc<AFingir>>;
    let com_estado = |f: &AFingir, v: Value| (StatusCode::from_u16(f.estado).unwrap(), Json(v)).into_response();
    let r = Router::new()
        .route("/rest/v1/rpc/marketing_marcas_resumo", get(move |State(f): S| async move {
            let m = json!({ "codigo": "marca_um", "nome": "Marca Um", "sigla": "M1", "cor_fundo": "#112233", "cor_letra": null, "ordem": 1, "contas": null,
                "cores": ["#112233"], "seccoes_com_ficheiros": ["logotipos", "cores"], "licencas_a_caducar": 1, "licencas_caducadas": 0 });
            com_estado(&f, if f.marcas { json!([m]) } else { json!([]) })
        }))
        .route("/rest/v1/rpc/has_module_permission", get(|State(f): S, Query(q): Query<HashMap<String, String>>| async move {
            assert_eq!((q["_module_name"].as_str(), q["_user_id"].as_str()), ("marketing", "00000000-0000-4000-8000-0000000000aa"));
            Json(json!(f.acesso))
        }))
        .route("/rest/v1/rpc/marketing_marca_voz_campos", get(|| async { Json(json!([{ "codigo": "temas", "nome": "Temas", "ajuda": "" }, { "codigo": "como_fala", "nome": "Como fala", "ajuda": "" }])) }))
        .route("/rest/v1/marketing_marcas", get(|State(f): S| async move {
            Json(if f.marcas { json!([{ "codigo": "marca_um", "nome": "Marca Um", "sigla": null, "cor_fundo": null, "cor_letra": null, "tom_de_voz": "antigo",
                "voz": { "como_fala": " Por tu. ", "temas": "", "novo_campo": "Texto" } }]) } else { json!([]) })
        }))
        .route("/rest/v1/marketing_marca_cores", get(|State(f): S| async move {
            Json(if f.marcas { json!([{ "id": "1", "nome": "Azul", "grupo": "principal", "hex": "#112233", "rgb": null, "cmyk": null, "pantone": null }]) } else { json!([]) })
        }))
        .route("/rest/v1/marketing_marca_ficheiros", get(|State(f): S, Query(q): Query<HashMap<String, String>>| async move {
            let (de, n): (usize, usize) = (q["offset"].parse().unwrap(), q["limit"].parse().unwrap());
            Json(f.ficheiros.as_array().unwrap().iter().skip(de).take(n.min(1000)).cloned().collect::<Vec<_>>())
        }))
        .route("/uc", get(|State(f): S, Query(q): Query<HashMap<String, String>>| async move { do_drive(&f, &q["id"]).await }))
        .route("/download", get(|State(f): S, Query(q): Query<HashMap<String, String>>| async move {
            f.pedidos.lock().unwrap().push(format!("confirmado {} {}", q["confirm"], q["uuid"]));
            ([(header::CONTENT_TYPE, "video/mp4")], "video").into_response()
        }))
        .route("/thumbnail", get(|Query(q): Query<HashMap<String, String>>| async move {
            if q["id"] == "grande" { ([(header::CONTENT_TYPE, "image/png")], "mini").into_response() } else { StatusCode::NOT_FOUND.into_response() }
        }))
        .with_state(f.clone());
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(l, r).await.unwrap() });
    (ClienteDoHub::de_teste(&base), f)
}

async fn do_drive(f: &AFingir, id: &str) -> Response {
    f.pedidos.lock().unwrap().push(id.into());
    let html = |t: &'static str| ([(header::CONTENT_TYPE, "text/html; charset=utf-8")], t).into_response();
    match id {
        "grande" => html(r#"<form id="download-form" action="https://outro.exemplo/x"><input type="hidden" name="confirm" value="t"><input type="hidden" name="uuid" value="ab-12"></form>"#),
        "privado" => html("<title>Sign in</title>"),
        "quota" => html("Too many users have viewed or downloaded this file recently"),
        "sumiu" => StatusCode::NOT_FOUND.into_response(),
        "soluca" if f.pedidos.lock().unwrap().iter().filter(|p| *p == "soluca").count() < 3 => StatusCode::SERVICE_UNAVAILABLE.into_response(),
        "vazio" => ([(header::CONTENT_TYPE, "image/png")], "").into_response(),
        "lento" => {
            let fluxo = futures_util::stream::unfold(0, |n| async move {
                tokio::time::sleep(Duration::from_millis(if n == 0 { 0 } else { 30 })).await;
                Some((Ok::<_, std::io::Error>("xxxxx"), n + 1))
            });
            axum::body::Body::from_stream(fluxo).into_response()
        }
        "pagina" => ([(header::CONTENT_TYPE, "text/html"), (header::CONTENT_DISPOSITION, "attachment; filename=\"m.html\"")], "<p>modelo</p>").into_response(),
        "enorme" => vec![0u8; 5000].into_response(),
        outro => {
            let mut h = HeaderMap::new();
            h.insert(header::CONTENT_TYPE, "application/octet-stream".parse().unwrap());
            (h, format!("{outro}..")).into_response()
        }
    }
}

struct Pasta(PathBuf);
impl Pasta {
    fn nova() -> Self {
        let p = std::env::temp_dir().join(format!("hn-marcas-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&p).unwrap();
        Self(p)
    }
    /// Tudo o que lá está, por ordem, com `/`.
    fn tudo(&self) -> Vec<String> {
        fn ver(p: &Path, raiz: &Path, v: &mut Vec<String>) {
            for e in std::fs::read_dir(p).unwrap().flatten() {
                if e.path().is_dir() { ver(&e.path(), raiz, v) }
                v.push(e.path().strip_prefix(raiz).unwrap().to_string_lossy().replace('\\', "/"));
            }
        }
        let mut v = vec![];
        ver(&self.0, &self.0, &mut v);
        v.sort();
        v
    }
}
impl Drop for Pasta {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn pedido(pasta: &Pasta, ids: &[u8], se_existir: Option<SeExistir>) -> Pedido {
    Pedido {
        descarga_id: uuid::Uuid::new_v4().to_string(),
        codigo: "marca_um".into(),
        ids: ids.iter().map(|n| format!("{ID}{n:02}")).collect(),
        ocupados: vec![],
        pasta: pasta.0.clone(),
        subpasta: (ids.len() > 1).then(|| "Marca Um".into()),
        seccoes: HashMap::from([("logotipos".into(), "Logótipos".into()), ("fontes".into(), "Letras".into())]),
        se_existir,
    }
}
fn registos_de_teste() -> PathBuf {
    std::env::temp_dir().join(format!("hn-marcas-registos-{}", uuid::Uuid::new_v4()))
}
async fn correr(hub: &ClienteDoHub, p: &Pedido) -> Fim {
    let r = registos_de_teste();
    let fim = descarregar(hub, p, &r, &|_| {}).await.unwrap();
    assert_eq!(std::fs::read_dir(&r).map_or(0, |d| d.count()), 0, "o registo do que ia a meio ficou por apagar");
    let _ = std::fs::remove_dir_all(r);
    fim
}
fn acabou(f: Fim) -> Vec<Resultado> {
    match f {
        Fim::Acabou { ficheiros, .. } => ficheiros,
        x => panic!("{x:?}"),
    }
}
fn um_ficheiro(drive: &str) -> AFingir {
    AFingir { ficheiros: json!([linha(1, "logotipos", "Um", "um.png", Some(drive))]), ..normal() }
}

#[tokio::test]
async fn lista_e_ficha() {
    let (hub, _) = hub_a_fingir(normal()).await;
    let l = listar(&hub).await.unwrap();
    assert_eq!((l.len(), l[0].nome.as_str(), l[0].licencas_a_caducar), (1, "Marca Um", 1));
    let f = ler_ficha(&hub, "marca_um").await.unwrap();
    assert_eq!(f.cores[0].hex.as_deref(), Some("#112233"));
    assert_eq!((f.cores[0].rgb.clone(), f.cores[0].cmyk.clone(), f.cores[0].pantone.clone()), (None, None, None), "o que falta não se inventa");
    assert_eq!(f.voz.iter().map(|v| (v.codigo.as_str(), v.texto.as_str())).collect::<Vec<_>>(), [("como_fala", "Por tu."), ("novo_campo", "Texto")]);
    let so_link = f.ficheiros.iter().find(|x| x.seccao == "modelos").unwrap();
    assert_eq!((so_link.no_drive.clone(), so_link.ligacao.as_deref()), (None, Some("https://exemplo.pt/modelo")));
    assert_eq!(f.ficheiros[0].formato, "PNG");
}

#[test]
fn a_voz_antiga_so_sem_campos_escritos() {
    let m = |voz: Value| LinhaDaMarca { codigo: "x".into(), nome: "X".into(), sigla: None, cor_fundo: None, cor_letra: None, tom_de_voz: Some("Antigo".into()), voz: voz.as_object().cloned() };
    assert_eq!(montar_voz(&m(json!({})), &[])[0].texto, "Antigo");
    assert_eq!(montar_voz(&m(json!({ "temas": " " })), &[])[0].codigo, "tom_de_voz");
    assert_eq!(montar_voz(&m(json!({ "temas": "Cor" })), &[]).len(), 1);
}

#[tokio::test]
async fn sem_acesso_nao_e_nao_haver() {
    let (hub, _) = hub_a_fingir(AFingir { marcas: false, acesso: false, ..normal() }).await;
    assert_eq!(listar(&hub).await.unwrap_err().codigo, "sem_permissao");
    assert_eq!(ler_ficha(&hub, "marca_um").await.unwrap_err().codigo, "sem_permissao");
    let (hub, _) = hub_a_fingir(AFingir { marcas: false, ..normal() }).await;
    assert_eq!(listar(&hub).await.unwrap(), []);
    assert_eq!(ler_ficha(&hub, "marca_um").await.unwrap_err().codigo, "nao_existe");
    assert_eq!(ler_ficha(&hub, "x&select=*").await.unwrap_err().codigo, "nao_existe");
}

#[tokio::test]
async fn cada_falha_do_hub_tem_o_seu_codigo() {
    for (estado, codigo) in [(401, "sem_sessao"), (403, "sem_permissao"), (500, "hub"), (503, "hub")] {
        let (hub, _) = hub_a_fingir(AFingir { estado, ..normal() }).await;
        assert_eq!(listar(&hub).await.unwrap_err().codigo, codigo, "{estado}");
    }
    assert_eq!(listar(&ClienteDoHub::de_teste("http://127.0.0.1:1")).await.unwrap_err().codigo, "sem_rede");
    assert_eq!(listar(&ClienteDoHub::default()).await.unwrap_err().codigo, "sem_sessao");
}

#[tokio::test]
async fn um_so_vai_directo_e_varios_vao_por_seccao() {
    let (hub, f) = hub_a_fingir(normal()).await;
    let p = Pasta::nova();
    let r = acabou(correr(&hub, &pedido(&p, &[1], None)).await);
    assert_eq!((r[0].nome.as_str(), r[0].como.clone()), ("Principal.png", Como::Descarregado));
    assert_eq!(p.tudo(), ["Principal.png"]);
    let p = Pasta::nova();
    let r = acabou(correr(&hub, &pedido(&p, &[1, 2, 3, 4, 5, 6], None)).await);
    assert_eq!(p.tudo(), ["Marca Um", "Marca Um/Letras", "Marca Um/Letras/Letra- Uma-.ttf", "Marca Um/Logótipos", "Marca Um/Logótipos/Principal.png",
        "Marca Um/Logótipos/Principal.svg", "Marca Um/Logótipos/principal (2).png", "Marca Um/videos", "Marca Um/videos/Intro.mp4"]);
    assert_eq!(std::fs::read(p.0.join("Marca Um/videos/Intro.mp4")).unwrap(), b"video");
    assert_eq!(r.iter().filter(|x| x.como == Como::Descarregado).count(), 5);
    assert_eq!(r.iter().find(|x| x.como == Como::Falhou).unwrap().erro.as_ref().unwrap().codigo, "so_ligacao");
    assert!(f.pedidos.lock().unwrap().contains(&"confirmado t ab-12".to_string()), "a página de aviso dos ficheiros grandes");
}

#[tokio::test]
async fn nunca_escreve_por_cima_sem_perguntar() {
    let (hub, f) = hub_a_fingir(normal()).await;
    let p = Pasta::nova();
    let meu = p.0.join("Principal.png");
    std::fs::write(&meu, "meu").unwrap();
    let Fim::JaExistem { nomes } = correr(&hub, &pedido(&p, &[1], None)).await else { panic!() };
    assert_eq!(nomes, ["Principal.png"]);
    assert!(f.pedidos.lock().unwrap().is_empty(), "perguntar vem antes de descarregar");
    assert_eq!(acabou(correr(&hub, &pedido(&p, &[1], Some(SeExistir::Saltar))).await)[0].como, Como::Saltado);
    assert!(f.pedidos.lock().unwrap().is_empty());
    assert_eq!(acabou(correr(&hub, &pedido(&p, &[1], Some(SeExistir::OutroNome))).await)[0].nome, "Principal (2).png");
    assert_eq!(std::fs::read(&meu).unwrap(), b"meu");
    assert_eq!(p.tudo(), ["Principal (2).png", "Principal.png"]);
    acabou(correr(&hub, &pedido(&p, &[1], Some(SeExistir::Substituir))).await);
    assert_eq!(std::fs::read(&meu).unwrap(), b"png..");
    assert_eq!(p.tudo().len(), 2);
}

#[tokio::test]
async fn um_ficheiro_que_aparece_a_meio_nao_se_perde() {
    let (hub, _) = hub_a_fingir(normal()).await;
    let p = Pasta::nova();
    let destino = p.0.join("Principal.png");
    let r = registos_de_teste();
    // Outro programa cria o ficheiro depois de se ter visto que não existia (o primeiro aviso vem a seguir à pergunta).
    let fim = descarregar(&hub, &pedido(&p, &[1], None), &r, &|x| if x.feitos == 0 { std::fs::write(&destino, "outro").unwrap() }).await.unwrap();
    let _ = std::fs::remove_dir_all(r);
    assert_eq!(acabou(fim)[0].erro.as_ref().unwrap().codigo, "ja_existe");
    assert_eq!(std::fs::read(&destino).unwrap(), b"outro");
    assert_eq!(p.tudo(), ["Principal.png"]);
}

#[tokio::test]
async fn cada_falha_do_drive_tem_o_seu_codigo_e_nao_deixa_nada() {
    for (id, codigo) in [("privado", "nao_partilhado"), ("quota", "limite_do_drive"), ("sumiu", "nao_esta_no_drive"), ("vazio", "incompleto")] {
        let (hub, _) = hub_a_fingir(um_ficheiro(id)).await;
        let p = Pasta::nova();
        let mut pedido = pedido(&p, &[1], None);
        pedido.subpasta = Some("Marca Um".into());
        let r = acabou(correr(&hub, &pedido).await);
        assert_eq!(r[0].erro.as_ref().unwrap().codigo, codigo, "{id}");
        assert!(p.tudo().is_empty(), "{id}: {:?}", p.tudo());
    }
    let (hub, _) = hub_a_fingir(um_ficheiro("soluca")).await;
    let p = Pasta::nova();
    assert_eq!(acabou(correr(&hub, &pedido(&p, &[1], None)).await)[0].como, Como::Descarregado, "uma falha passageira repete-se");
}

#[tokio::test]
async fn uma_falha_nao_pára_os_outros_e_um_retirado_diz_se() {
    let mut a = normal();
    a.ficheiros[0]["drive_file_id"] = json!("privado");
    let (hub, _) = hub_a_fingir(a).await;
    let p = Pasta::nova();
    let r = acabou(correr(&hub, &pedido(&p, &[1, 2, 99], None)).await);
    assert_eq!(r.iter().map(|x| (x.como.clone(), x.erro.as_ref().map(|e| e.codigo))).collect::<Vec<_>>(),
        [(Como::Falhou, Some("nao_existe")), (Como::Falhou, Some("nao_partilhado")), (Como::Descarregado, None)]);
}

#[tokio::test]
async fn parar_deixa_os_completos_e_apaga_o_que_ia_a_meio() {
    let mut a = normal();
    a.ficheiros[1]["drive_file_id"] = json!("lento");
    let (hub, _) = hub_a_fingir(a).await;
    let p = Pasta::nova();
    let mut ped = pedido(&p, &[1, 2], None);
    ped.descarga_id = "a-parar".into();
    let r = registos_de_teste();
    let avisos = Mutex::new(Vec::new());
    let avisar = |x: Progresso| {
        if x.feitos == 1 { parar("a-parar") }
        avisos.lock().unwrap().push(x);
    };
    let fim = tokio::time::timeout(Duration::from_secs(5), descarregar(&hub, &ped, &r, &avisar)).await.expect("não parou").unwrap();
    let _ = std::fs::remove_dir_all(r);
    assert_eq!(acabou(fim).iter().map(|x| x.como.clone()).collect::<Vec<_>>(), [Como::Descarregado, Como::Parado]);
    assert_eq!(p.tudo(), ["Marca Um", "Marca Um/Logótipos", "Marca Um/Logótipos/Principal.png"]);
    assert_eq!(avisos.lock().unwrap()[0].bytes_total, Some(10));
    assert!(!a_correr("a-parar"));
}

#[tokio::test]
async fn pasta_que_nao_existe_ou_sem_espaco() {
    let (hub, f) = hub_a_fingir({ let mut a = normal(); a.ficheiros[0]["tamanho"] = json!(1u64 << 60); a }).await;
    let p = Pasta::nova();
    let r = registos_de_teste();
    assert_eq!(descarregar(&hub, &pedido(&p, &[1], None), &r, &|_| {}).await.unwrap_err().codigo, "sem_espaco");
    let mut outra = pedido(&p, &[2], None);
    outra.pasta = p.0.join("não há");
    assert_eq!(descarregar(&hub, &outra, &r, &|_| {}).await.unwrap_err().codigo, "pasta");
    assert!(f.pedidos.lock().unwrap().is_empty() && p.tudo().is_empty());
}

#[test]
fn o_que_ficou_a_meio_limpa_se_e_so_isso() {
    let (p, r) = (Pasta::nova(), Pasta::nova());
    let (meio, meu) = (p.0.join(format!(".x-0{FIM_DO_PARCIAL}")), p.0.join("meu.png"));
    for c in [&meio, &meu] { std::fs::write(c, "x").unwrap() }
    std::fs::write(r.0.join("lote.txt"), format!("{}\n{}", meio.display(), meu.display())).unwrap();
    limpar(&r.0);
    assert_eq!(p.tudo(), ["meu.png"]);
    assert!(r.tudo().is_empty());
}

#[test]
fn nomes_que_o_windows_aceita() {
    for (de, para) in [("a/b\\c:d", "a-b-c-d"), ("fim. ", "fim"), ("..", "Ficheiro"), ("", "Ficheiro"), ("con", "_con"), ("COM1.x", "_COM1.x"), ("Comum", "Comum"), ("../../x", "-..-x")] {
        assert_eq!(nome_seguro(de), para, "{de}");
    }
    let f = |nome: &str, original: &str| { let l: Linha = serde_json::from_value(linha(1, "x", nome, original, None)).unwrap(); let (b, e) = nome_do_ficheiro(&l); format!("{b}{e}") };
    assert_eq!(f("Logo.PNG", "x.png"), "Logo.png");
    assert_eq!(f("Versão 2.0", "x.svg"), "Versão 2.0.svg");
    assert_eq!(f("", "Só o ficheiro.pdf"), "Só o ficheiro.pdf");
    assert_eq!(f("Sem extensão", "x"), "Sem extensão");
    assert_eq!(f("ção", "x.ai"), "ção.ai");
}

#[tokio::test]
async fn amostras() {
    let mut a = normal();
    let ligar = |v: &mut Value, n: u8, i: usize| v[i]["id"] = json!(format!("11111111-0000-4000-8000-0000000000{n:02}"));
    for i in 0..6 { ligar(&mut a.ficheiros, i as u8 + 1, i) }
    a.ficheiros[1]["drive_file_id"] = json!("enorme");
    let (hub, _) = hub_a_fingir(a).await;
    let ver = |n: u8| format!("11111111-0000-4000-8000-0000000000{n:02}");
    ler_ficha(&hub, "marca_um").await.unwrap();
    // A ficha de outra marca lida a seguir (ou uma resposta atrasada) não tira as miniaturas desta.
    let (outro, _) = hub_a_fingir(um_ficheiro("png")).await;
    ler_ficha(&outro, "marca_um").await.unwrap();
    for (n, esperado) in [(1, Ok(b"png..".to_vec())), (4, Ok(b"ttf..".to_vec())), (6, Ok(b"mini".to_vec())), (5, Err("so_ligacao")), (2, Err("grande_de_mais"))] {
        assert_eq!(amostra(&hub, &ver(n)).await.map_err(|e| e.codigo), esperado, "{n}");
    }
    assert_eq!(amostra(&hub, "x").await.unwrap_err().codigo, "nao_existe");
}

#[tokio::test]
async fn um_ficheiro_que_e_ele_proprio_uma_pagina() {
    let (hub, _) = hub_a_fingir(um_ficheiro("pagina")).await;
    let p = Pasta::nova();
    assert_eq!(acabou(correr(&hub, &pedido(&p, &[1], None)).await)[0].como, Como::Descarregado);
    assert_eq!(std::fs::read(p.0.join("Um.png")).unwrap(), b"<p>modelo</p>");
}

#[tokio::test]
async fn repetir_os_que_faltaram_da_lhes_o_mesmo_nome() {
    let (hub, _) = hub_a_fingir(normal()).await;
    let p = Pasta::nova();
    std::fs::create_dir_all(p.0.join("Marca Um/Logótipos")).unwrap();
    std::fs::write(p.0.join("Marca Um/Logótipos/Principal.png"), "o primeiro").unwrap();
    let mut ped = pedido(&p, &[3], None);
    ped.subpasta = Some("Marca Um".into());
    ped.ocupados = vec!["Marca Um/Logótipos/Principal.png".into()];
    let r = acabou(correr(&hub, &ped).await);
    assert_eq!((r.len(), r[0].como.clone()), (1, Como::Descarregado));
    assert_eq!(p.tudo()[2..], ["Marca Um/Logótipos/Principal.png", "Marca Um/Logótipos/principal (2).png"]);
    assert_eq!(std::fs::read(p.0.join("Marca Um/Logótipos/Principal.png")).unwrap(), b"o primeiro");
}

#[tokio::test]
async fn mais_de_mil_ficheiros_vem_todos() {
    let muitos: Vec<Value> = (0..2000).map(|n| { let mut l = linha(1, "logotipos", "Um", "um.png", Some("png")); l["id"] = json!(format!("22222222-0000-4000-8000-{n:012}")); l }).collect();
    let (hub, _) = hub_a_fingir(AFingir { ficheiros: json!(muitos), ..normal() }).await;
    assert_eq!(ler_ficha(&hub, "marca_um").await.unwrap().ficheiros.len(), 2000);
}

#[tokio::test]
async fn perder_o_acesso_nao_e_os_ficheiros_terem_saido() {
    let (hub, _) = hub_a_fingir(AFingir { ficheiros: json!([]), acesso: false, ..normal() }).await;
    let (p, r) = (Pasta::nova(), registos_de_teste());
    assert_eq!(descarregar(&hub, &pedido(&p, &[1], None), &r, &|_| {}).await.unwrap_err().codigo, "sem_permissao");
}

#[tokio::test]
async fn parar_antes_de_a_descarga_se_registar() {
    let (hub, f) = hub_a_fingir(normal()).await;
    let p = Pasta::nova();
    let mut ped = pedido(&p, &[1, 2], None);
    ped.descarga_id = "cedo".into();
    parar("cedo");
    assert!(acabou(correr(&hub, &ped).await).iter().all(|x| x.como == Como::Parado));
    assert!(f.pedidos.lock().unwrap().is_empty() && p.tudo().is_empty());
}

#[tokio::test]
async fn parar_enquanto_se_pergunta_ao_hub() {
    // Um Hub que aceita a ligação e nunca responde.
    let mudo = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let hub = ClienteDoHub::de_teste(&format!("http://{}", mudo.local_addr().unwrap()));
    let p = Pasta::nova();
    let mut ped = pedido(&p, &[1, 2], None);
    ped.descarga_id = "a-perguntar".into();
    let r = registos_de_teste();
    let a_parar = async {
        tokio::time::sleep(Duration::from_millis(50)).await;
        parar("a-perguntar");
    };
    let (fim, _) = tokio::time::timeout(Duration::from_secs(5), async { tokio::join!(descarregar(&hub, &ped, &r, &|_| {}), a_parar) }).await.expect("não parou");
    assert!(acabou(fim.unwrap()).iter().all(|x| x.como == Como::Parado));
    assert!(p.tudo().is_empty());
}

/// `/dev/full` aceita abrir e falha a escrever, como um disco cheio.
#[cfg(target_os = "linux")]
#[tokio::test]
async fn disco_cheio_na_ultima_escrita_nao_passa_por_descarregado() {
    let (hub, _) = hub_a_fingir(um_ficheiro("png")).await;
    let p = Pasta::nova();
    let parcial = p.0.join("cheio");
    std::os::unix::fs::symlink("/dev/full", &parcial).unwrap();
    let ped = pedido(&p, &[1], None);
    let a = planear(ler_ficheiros(&hub, "marca_um").await.unwrap(), &ped).remove(0);
    assert_eq!(trazer(&hub, &a, &parcial, &Lote { pasta: &ped.pasta, se_existir: None }, &|_| {}).await.unwrap_err().codigo, "disco");
    assert!(p.tudo().is_empty(), "{:?}", p.tudo());
}

#[test]
fn a_limpeza_nao_toca_no_que_outra_janela_esta_a_descarregar() {
    let (p, r) = (Pasta::nova(), Pasta::nova());
    let meio = p.0.join(format!(".x-0{FIM_DO_PARCIAL}"));
    std::fs::write(&meio, "x").unwrap();
    let preso = anotar(&r.0.join("lote.txt"), &[meio.clone()]).unwrap();
    limpar(&r.0);
    assert!(meio.exists() && r.tudo().len() == 1);
    drop(preso);
    limpar(&r.0);
    assert!(!meio.exists() && r.tudo().is_empty());
    // Disco desligado: a pasta não se vê, e o registo fica para a próxima.
    drop(anotar(&r.0.join("fora.txt"), &[p.0.join("disco").join(format!(".y-0{FIM_DO_PARCIAL}"))]).unwrap());
    limpar(&r.0);
    assert_eq!(r.tudo(), ["fora.txt"]);
}

/// O ecrã (src/ecras/marcas/api.ts) manda e lê exactamente isto.
#[test]
fn o_que_se_troca_com_o_ecra() {
    let p: Pedido = serde_json::from_value(json!({ "descarga_id": "d", "codigo": "marca_um", "ids": ["1"], "ocupados": ["Marca/a.png"], "pasta": "/x", "subpasta": null, "seccoes": { "fontes": "Letras" }, "se_existir": null })).unwrap();
    assert_eq!((p.se_existir, p.subpasta), (None, None));
    for (texto, valor) in [("substituir", SeExistir::Substituir), ("outro_nome", SeExistir::OutroNome), ("saltar", SeExistir::Saltar)] {
        assert_eq!(serde_json::from_value::<SeExistir>(json!(texto)).unwrap(), valor);
    }
    assert_eq!(serde_json::to_value(Fim::JaExistem { nomes: vec!["a".into()] }).unwrap(), json!({ "tipo": "ja_existem", "nomes": ["a"] }));
    let r = Resultado { id: "1".into(), nome: "a.png".into(), como: Como::Falhou, erro: Some(erro("disco", "cheio")) };
    assert_eq!(serde_json::to_value(Fim::Acabou { pasta: "/x".into(), ficheiros: vec![r] }).unwrap(),
        json!({ "tipo": "acabou", "pasta": "/x", "ficheiros": [{ "id": "1", "nome": "a.png", "como": "falhou", "erro": { "codigo": "disco", "detalhe": "cheio" } }] }));
    assert_eq!(serde_json::to_value(Progresso { descarga_id: "d".into(), feitos: 1, total: 2, bytes: 3, bytes_total: None }).unwrap(),
        json!({ "descarga_id": "d", "feitos": 1, "total": 2, "bytes": 3, "bytes_total": null }));
}
