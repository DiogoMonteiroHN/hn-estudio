//! A IA e a transcrição pelo Hub (`editor-ia`): a chave fica no cofre do Hub e nunca chega a este computador. O Hub diz
//! quem pode, guarda um limite de gasto por dia e só aceita os pedidos que conhece.
//!
//! Para a Anthropic usa-se o SDK oficial, com o endereço do Hub e a sessão de quem entrou. 🔴 Sem repetições
//! automáticas: repetir um pedido é pagá-lo outra vez.
//!
//! A chave guardada neste computador (`corte::chaves`) é só uma alternativa de teste: serve sem sessão, ou se o Hub não
//! tiver a IA ligada para esta conta.

use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use super::cliente::{sem_resposta, ClienteDoHub};
use super::config::CHAVE_PUBLICA;
use crate::corte::chaves::{self, Servico};

/// O Hub responde até aos 370 s e vai mantendo a ligação viva.
const TEMPO: Duration = Duration::from_secs(390);

/// O que se pede à IA; o Hub tem limites próprios para cada uma.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Operacao {
    /// Mostrar planos (a única com imagens).
    Ver,
    Montar,
    /// Ler a transcrição: takes, ortografia, legendas.
    Texto,
}

impl Operacao {
    fn nome(self) -> &'static str {
        match self {
            Operacao::Ver => "ver",
            Operacao::Montar => "montar",
            Operacao::Texto => "texto",
        }
    }
}

/// O que o Hub deixa esta conta fazer, e quanto se gastou hoje (de todos).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct EstadoDaIa {
    pub pode: bool,
    pub ligada: bool,
    pub ver_e_montar: bool,
    pub transcrever: bool,
    pub tecto_dolares_dia: f64,
    pub gasto_hoje: f64,
}

pub async fn estado(hub: &ClienteDoHub) -> Result<EstadoDaIa, String> {
    hub.chamar("editor_ia_estado", serde_json::json!({})).await
}

/// Por onde vai um pedido.
#[derive(Debug, PartialEq)]
enum Via {
    Hub,
    Local(String),
}

/// `estado`: o que o Hub respondeu, ou `None` sem sessão. A chave local nunca passa à frente do Hub nem do limite dele.
fn escolher(estado: Option<Result<EstadoDaIa, String>>, servico: Servico, local: Option<String>) -> Result<Via, String> {
    let porque = match estado {
        None => "Entra no Hub, no Início, para usar a IA.".to_string(),
        Some(Err(e)) => return Err(e),
        Some(Ok(e)) => {
            let ha_chave = if servico == Servico::Anthropic { e.ver_e_montar } else { e.transcrever };
            match (e.pode, e.ligada, ha_chave) {
                (true, true, true) => return Ok(Via::Hub),
                (true, false, _) => return Err("A IA do editor está desligada no Hub.".into()),
                (false, ..) => "A tua conta ainda não pode usar a IA do editor. Fala com o Diogo.".into(),
                _ if servico == Servico::Anthropic => "Falta ligar a IA no Hub.".into(),
                _ => "Falta ligar a transcrição no Hub.".into(),
            }
        }
    };
    local.map(Via::Local).ok_or(porque)
}

async fn via(hub: &ClienteDoHub, servico: Servico) -> Result<Via, String> {
    let com_sessao = hub.tem_sessao().await;
    let estado = if com_sessao { Some(estado(hub).await) } else { None };
    escolher(estado, servico, chaves::ler(servico))
}

/// Pode-se usar este serviço agora? `Err` traz a frase que diz porque não (para o ecrã, antes de se carregar no botão).
pub async fn disponivel(hub: &ClienteDoHub, servico: Servico) -> Result<(), String> {
    via(hub, servico).await.map(|_| ())
}

/// O cliente da Anthropic para esta operação: pelo Hub ou, só em teste, com a chave deste computador.
pub async fn cliente(hub: &ClienteDoHub, operacao: Operacao) -> Result<anthropic::Client, String> {
    match via(hub, Servico::Anthropic).await? {
        Via::Hub => cliente_do_hub(hub, operacao).await,
        Via::Local(chave) => anthropic::Client::new(chave).map_err(|e| format!("não consegui preparar a IA: {e}")),
    }
}

async fn cliente_do_hub(hub: &ClienteDoHub, operacao: Operacao) -> Result<anthropic::Client, String> {
    let s = hub.sessao_valida().await?;
    anthropic::Client::builder()
        .auth_token(s.token)
        .base_url(format!("{}/functions/v1/editor-ia", hub.base))
        .default_header("apikey", CHAVE_PUBLICA)
        .default_header("x-operacao", operacao.nome())
        .max_retries(0)
        .timeout(TEMPO)
        .build()
        .map_err(|e| format!("não consegui preparar a IA: {e}"))
}

#[derive(Deserialize)]
struct Falha {
    error: DentroDaFalha,
}
#[derive(Deserialize)]
struct DentroDaFalha {
    message: String,
}

/// Transcrito pelo Hub (o JSON do Scribe), ou a chave deste computador para o chamador usar.
pub enum Transcricao {
    DoHub(String),
    ComChaveLocal(String),
}

pub async fn transcrever(hub: &ClienteDoHub, audio: &Path) -> Result<Transcricao, String> {
    match via(hub, Servico::Elevenlabs).await? {
        Via::Local(chave) => Ok(Transcricao::ComChaveLocal(chave)),
        Via::Hub => transcrever_no_hub(hub, audio).await.map(Transcricao::DoHub),
    }
}

async fn transcrever_no_hub(hub: &ClienteDoHub, audio: &Path) -> Result<String, String> {
    let bytes = tokio::fs::read(audio).await.map_err(|e| format!("não consegui ler o som extraído: {e}"))?;
    let s = hub.sessao_valida().await?;
    let r = hub
        .http
        .post(format!("{}/functions/v1/editor-ia/transcrever", hub.base))
        .header("apikey", CHAVE_PUBLICA)
        .bearer_auth(&s.token)
        .header(reqwest::header::CONTENT_TYPE, "audio/flac")
        .timeout(TEMPO)
        .body(bytes)
        .send()
        .await
        .map_err(|e| sem_resposta(&e))?;
    let estado = r.status();
    let texto = r.text().await.map_err(|e| sem_resposta(&e))?;
    // Um erro que chega tarde vem com estado 200 e o erro no corpo.
    if let Ok(f) = serde_json::from_str::<Falha>(&texto) {
        return Err(f.error.message);
    }
    if !estado.is_success() {
        return Err(super::cliente::hub_em_baixo(estado.as_u16()));
    }
    Ok(texto)
}

#[cfg(test)]
mod testes {
    use super::*;
    use axum::{extract::State, http::HeaderMap, http::StatusCode, response::IntoResponse, routing::post, Json, Router};
    use std::sync::{Arc, Mutex};

    #[test]
    fn a_chave_local_nunca_passa_a_frente_do_hub() {
        let e = |pode, ligada, ha| EstadoDaIa { pode, ligada, ver_e_montar: ha, transcrever: ha, ..Default::default() };
        let local = || Some("chave".to_string());
        let a = Servico::Anthropic;
        assert_eq!(escolher(Some(Ok(e(true, true, true))), a, local()), Ok(Via::Hub));
        assert_eq!(escolher(None, a, local()), Ok(Via::Local("chave".into())));
        assert_eq!(escolher(Some(Ok(e(true, true, false))), a, local()), Ok(Via::Local("chave".into())));
        // Desligada no Hub, ou o Hub sem responder: a chave local não serve para dar a volta.
        assert!(escolher(Some(Ok(e(true, false, true))), a, local()).is_err());
        assert!(escolher(Some(Err("sem rede".into())), a, local()).is_err());
        assert_eq!(escolher(Some(Ok(e(true, true, false))), a, None).unwrap_err(), "Falta ligar a IA no Hub.");
        assert!(escolher(None, a, None).unwrap_err().contains("Entra no Hub"));
    }

    type Pedidos = Arc<Mutex<Vec<(HeaderMap, usize)>>>;
    const LIMITE: &str = "Hoje já se gastou o limite da IA. Volta a haver amanhã.";

    async fn hub_a_fingir(estado: StatusCode, corpo: String) -> (ClienteDoHub, Pedidos) {
        let p: Pedidos = Default::default();
        let tratar = move |State(p): State<Pedidos>, h: HeaderMap, b: axum::body::Bytes| async move {
            p.lock().unwrap().push((h, b.len()));
            (estado, [("content-type", "application/json")], corpo).into_response()
        };
        let app = Router::new()
            .route("/functions/v1/editor-ia/v1/messages", post(tratar.clone()))
            .route("/functions/v1/editor-ia/transcrever", post(tratar))
            .route("/rest/v1/rpc/editor_ia_estado", post(|| async { Json(serde_json::json!({"pode": true, "ligada": true, "ver_e_montar": true, "gasto_hoje": 1.25})) }))
            .with_state(p.clone());
        let porta = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", porta.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(porta, app).await.unwrap() });
        (ClienteDoHub::de_teste(&base), p)
    }

    /// O SDK oficial fala com o Hub: endereço, sessão, operação e resposta que começa por espaços (as demoradas).
    #[tokio::test]
    async fn o_sdk_fala_com_o_hub_e_nao_repete() {
        use anthropic::types::beta::messages::{BetaMessageParam, MessageCreateParams};
        let m = serde_json::json!({"id": "m", "type": "message", "role": "assistant", "model": "claude-opus-5-5", "stop_reason": "end_turn",
            "stop_sequence": null, "content": [{"type": "text", "text": "olá"}], "usage": {"input_tokens": 3, "output_tokens": 1}});
        let pedido = || MessageCreateParams::new("claude-opus-5-5", [BetaMessageParam::user("x")], 100);
        let (hub, p) = hub_a_fingir(StatusCode::OK, format!("     {m}")).await;
        let r = cliente(&hub, Operacao::Ver).await.unwrap().beta().messages().create(pedido()).await.unwrap();
        assert_eq!(r.usage.input_tokens, 3);
        let h = p.lock().unwrap()[0].0.clone();
        assert_eq!((h["authorization"].to_str().unwrap(), h["x-operacao"].to_str().unwrap()), ("Bearer t", "ver"));
        assert!(!h.contains_key("x-api-key"));

        for estado in [StatusCode::FORBIDDEN, StatusCode::TOO_MANY_REQUESTS, StatusCode::BAD_GATEWAY] {
            let f = serde_json::json!({"type": "error", "error": {"type": "permission_error", "message": LIMITE}});
            let (hub, p) = hub_a_fingir(estado, f.to_string()).await;
            let e = cliente_do_hub(&hub, Operacao::Texto).await.unwrap().beta().messages().create(pedido()).await.unwrap_err();
            assert!(e.to_string().contains(LIMITE), "{e}");
            assert_eq!(p.lock().unwrap().len(), 1, "{estado}: um pedido, um pagamento");
        }
    }

    #[tokio::test]
    async fn transcrever_pelo_hub() {
        let som = std::env::temp_dir().join(format!("hn-ia-{}.flac", crate::projecto::novo_id()));
        std::fs::write(&som, b"fLaC...").unwrap();
        let (hub, p) = hub_a_fingir(StatusCode::OK, r#"  {"language_code":"por","words":[]}"#.into()).await;
        let t = transcrever_no_hub(&hub, &som).await.unwrap();
        assert!(crate::corte::scribe::interpretar(&t).unwrap().0.is_empty());
        assert_eq!(p.lock().unwrap()[0].1, 7);
        let f = serde_json::json!({"type": "error", "error": {"type": "x", "message": LIMITE}}).to_string();
        for estado in [StatusCode::OK, StatusCode::FORBIDDEN] {
            let (hub, _) = hub_a_fingir(estado, f.clone()).await;
            assert_eq!(transcrever_no_hub(&hub, &som).await.unwrap_err(), LIMITE);
        }
        std::fs::remove_file(som).unwrap();
    }
}
