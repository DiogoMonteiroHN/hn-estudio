//! Contra um Hub e um Drive a fingir, com uma marca inventada. Nunca fala com os verdadeiros.
use super::*;
use axum::body::Bytes;
use axum::extract::{RawQuery, State};
use axum::http::{Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get, post};
use axum::{Json, Router};
use std::sync::{Arc, Mutex};

const LINHA: &str = "00000000-0000-4000-8000-000000000001";
const QUEM: &str = "00000000-0000-4000-8000-0000000000aa";

#[derive(Default)]
struct AFingir {
    sem_permissao: bool,
    sem_acesso: bool,
    /// A gravação da linha falha as primeiras N vezes.
    falha_a_gravar: Mutex<u32>,
    /// Grava, mas a resposta perde-se, as primeiras N vezes.
    perde_a_resposta: Mutex<u32>,
    linhas: Mutex<Vec<Value>>,
    subidos: Mutex<Vec<Vec<u8>>>,
    /// O que se pediu para escrever: método, filtro e corpo.
    escritas: Mutex<Vec<(String, String, Value)>>,
    pastas: Mutex<Vec<(String, Option<String>)>>,
}
type S = State<Arc<AFingir>>;

async fn ficheiros(State(f): S, metodo: Method, RawQuery(q): RawQuery, corpo: Bytes) -> Response {
    let q = q.unwrap_or_default();
    let valor = |k: &str| q.split('&').find_map(|p| p.strip_prefix(&format!("{k}=eq.")).map(str::to_owned));
    let serve = |l: &Value| ["id", "drive_file_id"].iter().all(|k| valor(k).is_none_or(|v| l[*k] == v.as_str())) && (!q.contains("retirado_em=is.null") || l["retirado_em"].is_null());
    let mut linhas = f.linhas.lock().unwrap();
    if metodo == Method::GET {
        return Json(linhas.iter().filter(|l| serve(l)).cloned().collect::<Vec<_>>()).into_response();
    }
    let corpo: Value = serde_json::from_slice(&corpo).unwrap();
    f.escritas.lock().unwrap().push((metodo.to_string(), q.clone(), corpo.clone()));
    let mut falhas = f.falha_a_gravar.lock().unwrap();
    if *falhas > 0 {
        *falhas -= 1;
        return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({"message": "falhou"}))).into_response();
    }
    let mut perdidas = f.perde_a_resposta.lock().unwrap();
    let perdeu = *perdidas > 0;
    *perdidas = perdidas.saturating_sub(1);
    let sem_resposta = || (StatusCode::BAD_GATEWAY, Json(json!({"message": "caiu"}))).into_response();
    if metodo == Method::POST {
        let mut l = corpo;
        assert!(validar_id(l["id"].as_str().unwrap()).is_ok());
        let id = l["id"].clone();
        l["criado_por"] = json!(QUEM);
        linhas.push(l);
        if perdeu {
            return sem_resposta();
        }
        return (StatusCode::CREATED, Json(json!([{ "id": id }]))).into_response();
    }
    let mut mudadas = vec![];
    for l in linhas.iter_mut().filter(|l| serve(l)) {
        for (k, v) in corpo.as_object().unwrap() {
            l[k] = v.clone();
        }
        mudadas.push(json!({ "id": l["id"] }));
    }
    if perdeu { sem_resposta() } else { Json(mudadas).into_response() }
}

async fn hub_a_fingir(f: AFingir) -> (ClienteDoHub, Arc<AFingir>) {
    let f = Arc::new(f);
    let r = Router::new()
        .route("/rest/v1/marketing_marca_ficheiros", any(ficheiros))
        .route("/rest/v1/marketing_marcas", get(|| async { Json(json!([{ "nome": "Marca Um" }])) }))
        .route("/rest/v1/profiles", get(|| async { Json(json!([{ "id": QUEM, "full_name": "Pessoa Um" }])) }))
        .route("/rest/v1/rpc/has_module_permission", get(|State(f): S| async move { Json(json!(!f.sem_acesso)) }))
        .route("/rest/v1/rpc/marketing_marcas_pode_gerir", post(|State(f): S| async move { Json(json!(!f.sem_permissao)) }))
        .route("/rest/v1/rpc/marketing_marcas_pode_retirar", post(|| async { Json(json!(false)) }))
        .route("/functions/v1/google-drive-find-or-create-folder", post(|State(f): S, Json(c): Json<Value>| async move {
            assert_eq!(c["department_code"], "marketing");
            let nome = c["name"].as_str().unwrap().to_owned();
            f.pastas.lock().unwrap().push((nome.clone(), c["parentId"].as_str().map(Into::into)));
            Json(json!({ "id": format!("pasta-{}", nome.replace(' ', "")), "folderId": format!("pasta-{}", nome.replace(' ', "")), "name": nome, "url": null }))
        }))
        .route("/functions/v1/google-drive-upload", post(|State(f): S, b: Bytes| async move {
            let mut s = f.subidos.lock().unwrap();
            s.push(b.to_vec());
            Json(json!({ "fileId": format!("drive{}", s.len()), "fileName": "m.hnmod", "fileUrl": "https://exemplo.pt/m", "mimeType": "application/octet-stream", "size": b.len().to_string() }))
        }))
        .route("/uc", get(|State(f): S| async move {
            ([("content-type", "application/octet-stream")], f.subidos.lock().unwrap().last().cloned().unwrap_or_default())
        }))
        .with_state(f.clone());
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(l, r).await.unwrap() });
    (ClienteDoHub::de_teste(&base), f)
}

struct Pasta(PathBuf);
impl Pasta {
    fn nova() -> Self {
        let p = std::env::temp_dir().join(format!("hn-modelos-hub-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(p.join("Equipa")).unwrap();
        Self(p)
    }
    fn equipa(&self) -> PathBuf {
        self.0.join("Equipa")
    }
    fn modelo(&self, nome: &str, conteudo: &str, mais: Value) -> PathBuf {
        let c = self.0.join(format!("{nome}.hnfoto"));
        std::fs::write(&c, conteudo).unwrap();
        let mut d = json!({ "nome": nome, "marca": "marca_um", "versao": 1, "medidas": ["story"], "partes": [{ "id": 1, "nome": "Título", "tipo": "texto", "muda": true }], "por": "Só aqui", "origem": "C:/privado", "miniatura": "data:image/png;base64,AA" });
        for (k, v) in mais.as_object().unwrap() {
            d[k] = v.clone();
        }
        trabalhos::escrever_dados(&c, &d).unwrap();
        c
    }
}
impl Drop for Pasta {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[tokio::test]
async fn partilhar_sobe_regista_e_outro_computador_traz_o_mesmo() {
    let (hub, f) = hub_a_fingir(AFingir::default()).await;
    let p = Pasta::nova();
    let m = p.modelo("Story", "documento", json!({}));
    let t = partilhar(&hub, None, "s", m.clone(), Some("Story"), p.equipa()).await.unwrap();
    assert_eq!(PathBuf::from(&t.caminho), p.equipa().join("drive1.hnfoto"));
    assert!(!m.exists() && !m.with_extension("json").exists(), "já é da equipa: não fica duas vezes na lista");
    assert_eq!(*f.pastas.lock().unwrap(), [("Marcas".into(), None), ("Marca Um".into(), Some("pasta-Marcas".into())), ("Modelos".into(), Some("pasta-MarcaUm".into()))]);
    let (metodo, _, corpo) = f.escritas.lock().unwrap()[0].clone();
    assert_eq!(metodo, "POST");
    assert_eq!((&corpo["marca_codigo"], &corpo["seccao"], &corpo["nome"], &corpo["ficheiro_original"], &corpo["drive_file_id"]), (&json!("marca_um"), &json!("modelos"), &json!("Story"), &json!("Story.hnmod"), &json!("drive1")));

    // Noutro computador.
    let q = Pasta::nova();
    let lista = listar(&hub, &q.equipa()).await.unwrap();
    assert_eq!((lista.len(), lista[0].por.as_deref(), lista[0].modelo.is_none()), (1, Some("Pessoa Um"), true));
    let veio = trazer(&hub, &lista[0].ficheiro, q.equipa()).await.unwrap();
    assert_eq!(std::fs::read_to_string(&veio.caminho).unwrap(), "documento");
    assert_eq!((&veio.dados["nome"], &veio.dados["ferramenta"]), (&json!("Story"), &json!("foto")));
    assert!(veio.dados.get("origem").is_none() && veio.dados.get("por").is_none(), "o que é só deste computador não sobe");
    assert!(listar(&hub, &q.equipa()).await.unwrap()[0].modelo.is_some());
}

#[tokio::test]
async fn se_o_registo_falhar_o_modelo_fica_e_nao_sobe_duas_vezes() {
    let (hub, f) = hub_a_fingir(AFingir { falha_a_gravar: Mutex::new(1), ..Default::default() }).await;
    let p = Pasta::nova();
    let m = p.modelo("Story", "documento", json!({}));
    assert_eq!(partilhar(&hub, None, "s", m.clone(), Some(""), p.equipa()).await.unwrap_err().codigo, "hub");
    assert!(m.exists());
    partilhar(&hub, None, "s", m, Some(""), p.equipa()).await.unwrap();
    assert_eq!((f.subidos.lock().unwrap().len(), f.linhas.lock().unwrap().len()), (1, 1));
}

#[tokio::test]
async fn registado_no_hub_e_por_arrumar_aqui_nao_se_regista_duas_vezes() {
    let (hub, f) = hub_a_fingir(AFingir::default()).await;
    let p = Pasta::nova();
    let m = p.modelo("Story", "documento", json!({}));
    // Uma pasta no lugar do ficheiro: é o que acontece quando outro programa o tem preso.
    let no_lugar = p.equipa().join("drive1.hnfoto");
    std::fs::create_dir(&no_lugar).unwrap();
    assert!(partilhar(&hub, None, "s", m.clone(), Some("Curso"), p.equipa()).await.is_err());
    assert!(m.exists());
    std::fs::remove_dir(&no_lugar).unwrap();
    partilhar(&hub, None, "s", m.clone(), Some("Curso"), p.equipa()).await.unwrap();
    assert_eq!((f.subidos.lock().unwrap().len(), f.linhas.lock().unwrap().len(), f.escritas.lock().unwrap().len()), (1, 1, 1));
    assert!(!m.exists() && no_lugar.is_file());
}

#[tokio::test]
async fn uma_versao_nova_depois_de_se_perder_a_resposta_fica_na_mesma_linha() {
    let (hub, f) = hub_a_fingir(AFingir { perde_a_resposta: Mutex::new(1), ..Default::default() }).await;
    let p = Pasta::nova();
    let m = p.modelo("Story", "um", json!({}));
    let ficha = m.with_extension("json");
    assert!(partilhar(&hub, None, "s", m, Some(""), p.equipa()).await.is_err());
    let pedido = serde_json::from_slice::<Value>(&std::fs::read(ficha).unwrap()).unwrap()["pedido"].clone();
    // Em vez de repetir, guardou-se a versão 2: o ficheiro que subiu fica por confirmar.
    let m = p.modelo("Story", "dois", json!({ "versao": 2, "pedido": pedido }));
    partilhar(&hub, None, "s", m, Some(""), p.equipa()).await.unwrap();
    let linhas = f.linhas.lock().unwrap().clone();
    assert_eq!((linhas.len(), &linhas[0]["drive_file_id"]), (1, &json!("drive2")));
}

#[tokio::test]
async fn repetir_uma_partilha_que_outra_pessoa_ja_mudou_ou_retirou_nao_cria_outra_linha() {
    for (mudou, codigo) in [(json!({ "drive_file_id": "de_outra_pessoa" }), "mudou_no_hub"), (json!({ "retirado_em": "2026-12-30T00:00:00Z" }), "ja_retirado")] {
        let (hub, f) = hub_a_fingir(AFingir { perde_a_resposta: Mutex::new(1), ..Default::default() }).await;
        let p = Pasta::nova();
        let m = p.modelo("Story", "um", json!({}));
        assert!(partilhar(&hub, None, "s", m.clone(), Some(""), p.equipa()).await.is_err());
        for (k, v) in mudou.as_object().unwrap() {
            f.linhas.lock().unwrap()[0][k] = v.clone();
        }
        for _ in 0..2 {
            assert_eq!(partilhar(&hub, None, "s", m.clone(), Some(""), p.equipa()).await.unwrap_err().codigo, codigo);
        }
        assert_eq!(f.linhas.lock().unwrap().len(), 1);
    }
}

#[tokio::test]
async fn com_a_resposta_perdida_o_nome_que_outra_pessoa_deu_fica_e_uma_versao_a_seguir_partilha_se() {
    let (hub, f) = hub_a_fingir(AFingir { perde_a_resposta: Mutex::new(1), ..Default::default() }).await;
    let p = Pasta::nova();
    let m = p.modelo("Promo", "um", json!({}));
    assert!(partilhar(&hub, None, "s", m.clone(), None, p.equipa()).await.is_err());
    f.linhas.lock().unwrap()[0]["nome"] = json!("Promo Verão");
    let la = partilhar(&hub, None, "s", m, None, p.equipa()).await.unwrap();
    assert_eq!((&f.linhas.lock().unwrap()[0]["nome"], &la.dados["nome"]), (&json!("Promo Verão"), &json!("Promo Verão")));
    assert!(la.dados.get("pedido").is_none());
    // A equipa tinha o drive1. A v2 chegou lá como drive9 sem se saber, e fez-se a v3: o drive9 é nosso, não é de outra pessoa.
    let id = f.linhas.lock().unwrap()[0]["id"].clone();
    f.linhas.lock().unwrap()[0]["drive_file_id"] = json!("drive9");
    let equipa = json!({ "id": id, "ficheiro": "drive1", "nome": "Promo Verão" });
    let m = p.modelo("Promo Verão", "três", json!({ "versao": 3, "equipa": equipa, "pedido": { "id": id, "ficheiro": "drive9", "nome": "Promo Verão" } }));
    partilhar(&hub, None, "s", m, None, p.equipa()).await.unwrap();
    let linhas = f.linhas.lock().unwrap().clone();
    assert_eq!((linhas.len(), &linhas[0]["drive_file_id"]), (1, &json!("drive2")));
    // Se o pedido não chegou, a versão a seguir compara-se com o que a equipa tem, e passa.
    *f.falha_a_gravar.lock().unwrap() = 1;
    let m = p.modelo("Promo Verão", "quatro", json!({ "versao": 4, "equipa": { "id": id, "ficheiro": "drive2", "nome": "Promo Verão" } }));
    assert!(partilhar(&hub, None, "s", m.clone(), None, p.equipa()).await.is_err());
    let pedido = trabalhos::ler(&m).unwrap().dados["pedido"].clone();
    assert_eq!(pedido["ficheiro"], "drive3");
    let m = p.modelo("Promo Verão", "cinco", json!({ "versao": 5, "equipa": { "id": id, "ficheiro": "drive2", "nome": "Promo Verão" }, "pedido": pedido }));
    partilhar(&hub, None, "s", m, None, p.equipa()).await.unwrap();
    assert_eq!(f.linhas.lock().unwrap()[0]["drive_file_id"], "drive4");
}

#[tokio::test]
async fn se_so_a_resposta_do_hub_se_perder_nao_ha_duas_linhas_nem_culpa_de_outra_pessoa() {
    let (hub, f) = hub_a_fingir(AFingir { perde_a_resposta: Mutex::new(1), ..Default::default() }).await;
    let p = Pasta::nova();
    let m = p.modelo("Story", "documento", json!({}));
    assert_eq!(partilhar(&hub, None, "s", m.clone(), Some(""), p.equipa()).await.unwrap_err().codigo, "hub");
    // Entretanto corrigiu-se a frase: a que fica no Hub é a nova.
    partilhar(&hub, None, "s", m, Some("Workshop"), p.equipa()).await.unwrap();
    assert_eq!((f.subidos.lock().unwrap().len(), f.linhas.lock().unwrap().len()), (1, 1));
    assert_eq!(f.linhas.lock().unwrap()[0]["uso"], "Workshop");
    // O mesmo numa versão nova.
    let id = f.linhas.lock().unwrap()[0]["id"].clone();
    *f.perde_a_resposta.lock().unwrap() = 1;
    let m = p.modelo("Story", "dois", json!({ "versao": 2, "equipa": { "id": id, "ficheiro": "drive1" } }));
    partilhar(&hub, None, "s", m, Some(""), p.equipa()).await.unwrap();
    let linhas = f.linhas.lock().unwrap().clone();
    assert_eq!((linhas.len(), &linhas[0]["drive_file_id"]), (1, &json!("drive2")));
}

#[tokio::test]
async fn so_se_diz_partilhado_quando_o_hub_tem_mesmo_o_que_se_pediu() {
    let (hub, f) = hub_a_fingir(AFingir::default()).await;
    let p = Pasta::nova();
    let a_meio = |ficheiro: &str| json!({ "equipa": { "id": LINHA, "ficheiro": ficheiro }, "subido": { "fileId": "drive1", "fileName": "m.hnmod", "fileUrl": "https://exemplo.pt/m", "mimeType": "x", "size": "1" } });
    f.linhas.lock().unwrap().push(json!({ "id": LINHA, "seccao": "modelos", "nome": "Antigo", "drive_file_id": "drive1", "uso": "Curso" }));
    // O Hub não gravou o nome novo: o ficheiro ser o mesmo não chega para se dizer que sim.
    *f.falha_a_gravar.lock().unwrap() = 1;
    let m = p.modelo("Novo", "documento", a_meio("drive1"));
    assert_eq!(partilhar(&hub, None, "s", m.clone(), Some("Curso"), p.equipa()).await.unwrap_err().codigo, "hub");
    // Outra vez a falhar, e só à terceira grava: nunca se diz partilhado com o nome antigo lá.
    *f.falha_a_gravar.lock().unwrap() = 1;
    assert_eq!(partilhar(&hub, None, "s", m.clone(), Some("Curso"), p.equipa()).await.unwrap_err().codigo, "hub");
    partilhar(&hub, None, "s", m, Some("Curso"), p.equipa()).await.unwrap();
    assert_eq!(f.linhas.lock().unwrap()[0]["nome"], "Novo");
    f.linhas.lock().unwrap()[0]["nome"] = json!("Antigo");
    let m = p.modelo("Novo", "documento", a_meio("drive1"));
    // Alguém pôs uma versão mais nova por cima: diz-se, e o modelo continua nos da pessoa.
    f.linhas.lock().unwrap()[0]["drive_file_id"] = json!("drive7");
    assert_eq!(partilhar(&hub, None, "s", m.clone(), Some("Curso"), p.equipa()).await.unwrap_err().codigo, "mudou_no_hub");
    assert!(m.exists());
    // A linha já tem este ficheiro e a ficha daqui não sabe: acaba, com a frase corrigida.
    f.linhas.lock().unwrap()[0]["drive_file_id"] = json!("drive1");
    let v2 = p.modelo("Dois", "documento", a_meio("drive0"));
    partilhar(&hub, None, "s", v2.clone(), Some("Workshop"), p.equipa()).await.unwrap();
    assert!(!v2.exists());
    assert_eq!(f.linhas.lock().unwrap()[0]["uso"], "Workshop");
    // Sem frase no Hub, a que se escreve agora chega lá.
    f.linhas.lock().unwrap()[0]["uso"] = Value::Null;
    let c = p.modelo("Dois", "documento", a_meio("drive1"));
    partilhar(&hub, None, "s", c, Some("Curso"), p.equipa()).await.unwrap();
    assert_eq!(f.linhas.lock().unwrap()[0]["uso"], "Curso");
    f.linhas.lock().unwrap()[0]["drive_file_id"] = json!("drive7");
    // Retirado por alguém: não se diz que está partilhado, e o ficheiro fica nos da pessoa.
    let m = p.modelo("Retirado", "documento", a_meio("drive1"));
    f.linhas.lock().unwrap()[0]["retirado_em"] = json!("2026-01-01");
    assert_eq!(partilhar(&hub, None, "s", m.clone(), Some("Curso"), p.equipa()).await.unwrap_err().codigo, "ja_retirado");
    assert!(m.exists());
    f.linhas.lock().unwrap()[0]["retirado_em"] = Value::Null;
    // Retirar com o Hub a falhar não passa por retirado.
    *f.falha_a_gravar.lock().unwrap() = 1;
    assert_eq!(alterar(&hub, LINHA, "drive7", json!({ "retirado_em": "2026-01-01" })).await.unwrap_err().codigo, "hub");
    // Uma que nunca lá esteve não passa por cima da de outra pessoa.
    let m = p.modelo("Outro", "documento", a_meio("drive5"));
    assert_eq!(partilhar(&hub, None, "s", m, Some("Curso"), p.equipa()).await.unwrap_err().codigo, "mudou_no_hub");
}

#[tokio::test]
async fn sem_se_saber_a_frase_da_equipa_nao_se_lhe_mexe() {
    let (hub, f) = hub_a_fingir(AFingir::default()).await;
    f.linhas.lock().unwrap().push(json!({ "id": LINHA, "marca_codigo": "marca_um", "nome": "Story", "drive_file_id": "velho", "uso": "Anúncio de curso" }));
    let p = Pasta::nova();
    let m = p.modelo("Story", "dois", json!({ "equipa": { "id": LINHA, "ficheiro": "velho" } }));
    partilhar(&hub, None, "s", m, None, p.equipa()).await.unwrap();
    assert_eq!(f.linhas.lock().unwrap()[0]["uso"], "Anúncio de curso");
}

#[tokio::test]
async fn sem_permissao_ou_sem_marca_nada_sobe() {
    let (hub, f) = hub_a_fingir(AFingir { sem_permissao: true, ..Default::default() }).await;
    let p = Pasta::nova();
    let m = p.modelo("Story", "documento", json!({}));
    assert_eq!(partilhar(&hub, None, "s", m.clone(), Some(""), p.equipa()).await.unwrap_err().codigo, "sem_permissao_no_hub");
    let s = p.modelo("Sem marca", "documento", json!({ "marca": null }));
    assert_eq!(partilhar(&hub, None, "s", s.clone(), Some(""), p.equipa()).await.unwrap_err().codigo, "sem_marca");
    assert!(m.exists() && s.exists());
    assert!(f.subidos.lock().unwrap().is_empty() && f.pastas.lock().unwrap().is_empty() && f.escritas.lock().unwrap().is_empty());
}

#[tokio::test]
async fn uma_versao_nova_muda_a_mesma_linha_e_nunca_por_cima_da_de_outra_pessoa() {
    let (hub, f) = hub_a_fingir(AFingir::default()).await;
    let linha = json!({ "id": LINHA, "marca_codigo": "marca_um", "nome": "Story", "drive_file_id": "velho", "criado_por": null, "uso": null, "criado_em": null });
    f.linhas.lock().unwrap().push(linha);
    let p = Pasta::nova();
    let da_equipa = |ficheiro: &str| json!({ "versao": 2, "equipa": { "id": LINHA, "ficheiro": ficheiro } });
    // Alguém já partilhou outra versão desde que se abriu esta.
    let m = p.modelo("Story", "dois", da_equipa("mais-velho"));
    assert_eq!(partilhar(&hub, None, "s", m.clone(), Some(""), p.equipa()).await.unwrap_err().codigo, "mudou_no_hub");
    assert!(m.exists());
    assert!(f.subidos.lock().unwrap().is_empty(), "subiu um ficheiro que depois se recusou");
    assert_eq!(f.linhas.lock().unwrap()[0]["drive_file_id"], "velho");

    partilhar(&hub, None, "s", p.modelo("Story", "dois", da_equipa("velho")), Some(""), p.equipa()).await.unwrap();
    let linhas = f.linhas.lock().unwrap().clone();
    assert_eq!((linhas.len(), &linhas[0]["drive_file_id"]), (1, &json!("drive1")));
}

#[tokio::test]
async fn uma_versao_nova_nao_repoe_o_nome_que_outra_pessoa_mudou() {
    let (hub, f) = hub_a_fingir(AFingir::default()).await;
    f.linhas.lock().unwrap().push(json!({ "id": LINHA, "marca_codigo": "marca_um", "nome": "Story Julho", "drive_file_id": "velho", "uso": "Curso" }));
    let p = Pasta::nova();
    let versao = |ficheiro: &str| json!({ "versao": 2, "equipa": { "id": LINHA, "ficheiro": ficheiro, "nome": "Story verão" } });
    let t = partilhar(&hub, None, "s", p.modelo("Story verão", "dois", versao("velho")), None, p.equipa()).await.unwrap();
    assert_eq!((&f.linhas.lock().unwrap()[0]["nome"], &t.dados["nome"]), (&json!("Story Julho"), &json!("Story Julho")));
    // Mudado aqui de propósito: é esse que fica.
    let agora = f.linhas.lock().unwrap()[0]["drive_file_id"].as_str().unwrap().to_owned();
    partilhar(&hub, None, "s", p.modelo("Story Outono", "três", versao(&agora)), None, p.equipa()).await.unwrap();
    assert_eq!(f.linhas.lock().unwrap()[0]["nome"], "Story Outono");
}

#[tokio::test]
async fn sem_ligacao_e_sem_sessao_nao_sao_culpa_do_hub() {
    let p = Pasta::nova();
    let m = p.modelo("Story", "documento", json!({}));
    let hub = ClienteDoHub::de_teste("http://127.0.0.1:9");
    assert_eq!(partilhar(&hub, None, "s", m, None, p.equipa()).await.unwrap_err().codigo, "sem_rede");
    assert_eq!(do_hub(crate::hub::cliente::explicar_erro(401, "")).codigo, "sem_sessao");
    let recusada = crate::hub::sessao::explicar_recusa(400, r#"{"error_code":"invalid_grant","msg":"Invalid Refresh Token"}"#);
    assert_eq!(do_hub(recusada).codigo, "sem_sessao");
    assert_eq!(permissoes(&ClienteDoHub::default()).await.unwrap_err().codigo, "sem_sessao");
    let e = do_hub(crate::hub::cliente::explicar_erro(400, r#"{"message":"A marca não existe."}"#));
    assert_eq!((e.codigo.as_str(), e.detalhe.as_str()), ("hub", "A marca não existe."));
}

#[tokio::test]
async fn retirar_e_mudar_o_nome_so_tocam_na_linha_que_se_ve() {
    let (hub, f) = hub_a_fingir(AFingir::default()).await;
    f.linhas.lock().unwrap().push(json!({ "id": LINHA, "marca_codigo": "marca_um", "nome": "Story", "drive_file_id": "d1" }));
    alterar(&hub, LINHA, "d1", json!({ "nome": "Outro" })).await.unwrap();
    assert_eq!(f.linhas.lock().unwrap()[0]["nome"], "Outro");
    for (_, q, _) in f.escritas.lock().unwrap().iter() {
        for filtro in [format!("id=eq.{LINHA}"), "seccao=eq.modelos".into(), "retirado_em=is.null".into(), "drive_file_id=eq.d1".into()] {
            assert!(q.contains(&filtro), "{q}");
        }
    }
    alterar(&hub, LINHA, "d1", json!({ "retirado_em": "2026-12-30T00:00:00Z" })).await.unwrap();
    assert_eq!(alterar(&hub, LINHA, "d1", json!({ "nome": "x" })).await.unwrap_err().codigo, "ja_retirado");
    assert_eq!(alterar(&hub, "eq.tudo", "d1", json!({})).await.unwrap_err().codigo, "pedido_invalido");
    assert_eq!(alterar(&hub, LINHA, "d1&id=neq.x", json!({})).await.unwrap_err().codigo, "pedido_invalido");
}

#[tokio::test]
async fn sem_rede_veem_se_os_da_ultima_lista_que_ja_ca_estao() {
    let (hub, f) = hub_a_fingir(AFingir::default()).await;
    let p = Pasta::nova();
    assert!(guardados(&p.equipa()).is_empty());
    // Acabado de partilhar, mesmo que a lista não se volte a ler.
    partilhar(&hub, None, "s", p.modelo("Story", "documento", json!({})), Some("Curso"), p.equipa()).await.unwrap();
    let ver = || guardados(&p.equipa()).iter().map(|m| (m["nome"].clone(), m["uso"].clone(), m["modelo"]["dados"]["nome"].clone())).collect::<Vec<_>>();
    assert_eq!(ver(), [(json!("Story"), json!("Curso"), json!("Story"))]);
    // Um da equipa que ainda não se trouxe não se pode usar, e uma versão antiga no disco não conta.
    f.linhas.lock().unwrap().push(json!({ "id": "00000000-0000-4000-8000-000000000002", "marca_codigo": "marca_um", "nome": "Por trazer", "drive_file_id": "longe" }));
    std::fs::write(p.equipa().join("velha.hnfoto"), "x").unwrap();
    std::fs::write(p.equipa().join("velha.json"), "{}").unwrap();
    assert_eq!(listar(&hub, &p.equipa()).await.unwrap().len(), 2);
    assert_eq!(ver(), [(json!("Story"), json!("Curso"), json!("Story"))]);
    let id = f.linhas.lock().unwrap()[0]["id"].as_str().unwrap().to_owned();
    lembrar_um(&p.equipa(), &id, |_| None);
    assert!(ver().is_empty(), "retirado");
    // A quem o Hub deixou de deixar ver, não se mostra o que ficou.
    listar(&hub, &p.equipa()).await.unwrap();
    assert_eq!(ver().len(), 1);
    let (sem, _) = hub_a_fingir(AFingir { sem_acesso: true, ..Default::default() }).await;
    assert!(listar(&sem, &p.equipa()).await.is_err());
    assert!(ver().is_empty());
}

#[tokio::test]
async fn retirar_com_a_resposta_perdida_esta_retirado() {
    let (hub, f) = hub_a_fingir(AFingir::default()).await;
    let p = Pasta::nova();
    partilhar(&hub, None, "s", p.modelo("Story", "documento", json!({})), Some(""), p.equipa()).await.unwrap();
    assert_eq!(guardados(&p.equipa()).len(), 1);
    let id = f.linhas.lock().unwrap()[0]["id"].as_str().unwrap().to_owned();
    *f.falha_a_gravar.lock().unwrap() = 1;
    assert!(retirar(&hub, &id, "drive1", &p.equipa()).await.is_err(), "o Hub não gravou: não se diz que saiu");
    assert_eq!(guardados(&p.equipa()).len(), 1);
    *f.perde_a_resposta.lock().unwrap() = 1;
    retirar(&hub, &id, "drive1", &p.equipa()).await.unwrap();
    assert!(!f.linhas.lock().unwrap()[0]["retirado_em"].is_null() && guardados(&p.equipa()).is_empty());
}

#[tokio::test]
async fn sem_acesso_nao_se_diz_que_nao_ha_modelos() {
    let p = Pasta::nova();
    let (hub, _) = hub_a_fingir(AFingir { sem_acesso: true, ..Default::default() }).await;
    assert_eq!(listar(&hub, &p.equipa()).await.unwrap_err().codigo, "sem_permissao_no_hub");
    let (hub, _) = hub_a_fingir(AFingir::default()).await;
    assert!(listar(&hub, &p.equipa()).await.unwrap().is_empty());
}

#[test]
fn um_ficheiro_estragado_ou_enorme_nao_deixa_nada_para_tras() {
    let p = Pasta::nova();
    let zip_com = |partes: &[(&str, &str)]| {
        let c = p.0.join("z.hnmod");
        let mut z = zip::ZipWriter::new(std::fs::File::create(&c).unwrap());
        for (n, t) in partes {
            z.start_file(*n, zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(t.as_bytes()).unwrap();
        }
        z.finish().unwrap();
        c
    };
    let ficha = r#"{"nome":"N","versao":1,"medidas":["story"],"partes":[{"id":1,"nome":"T","tipo":"texto","muda":true}],"miniatura":"https://exemplo.pt/x.png","equipa":{"id":"x"}}"#;
    let abre = |c: &Path| desembrulhar(c, &p.equipa(), "n");
    // Uma ficha a meio não entra: rebentava a lista a toda a gente.
    assert_eq!(abre(&zip_com(&[("modelo.json", r#"{"nome":"N","versao":1,"partes":[]}"#), ("documento.hnfoto", "x")])).unwrap_err().codigo, "modelo_estragado");
    std::fs::write(p.0.join("lixo"), "não é zip").unwrap();
    assert_eq!(abre(&p.0.join("lixo")).unwrap_err().codigo, "modelo_estragado");
    assert_eq!(abre(&zip_com(&[("modelo.json", "{}"), ("documento.hnfoto", "x")])).unwrap_err().codigo, "modelo_estragado");
    assert_eq!(abre(&zip_com(&[("modelo.json", ficha), ("../fora.hnfoto", "x")])).unwrap_err().codigo, "modelo_estragado");
    assert_eq!(abre(&zip_com(&[("modelo.json", ficha), ("documento.hnfoto", &"x".repeat(1001))])).unwrap_err().codigo, "grande_de_mais");
    assert_eq!(std::fs::read_dir(p.equipa()).unwrap().count(), 0);
    let bom = abre(&zip_com(&[("modelo.json", ficha), ("documento.hnvetor", "x")])).unwrap();
    assert_eq!((&bom.dados["miniatura"], &bom.dados["ferramenta"], bom.dados.get("equipa")), (&Value::Null, &json!("vetor"), None));
}
