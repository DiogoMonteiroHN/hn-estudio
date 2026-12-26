//! O único sítio por onde se chama a IA: pelo Hub, com a sessão de quem entrou (`hub::ia`).

use serde::Serialize;
use tauri::Manager;

use crate::corte::chaves::Servico;
use crate::hub::ia::{self, Operacao};
use crate::hub::ClienteDoHub;

/// Um cliente novo para cada pedido: a sessão do Hub acaba, e uma análise de muitos brutos demora mais do que ela.
pub async fn cliente(app: &tauri::AppHandle, operacao: Operacao) -> Result<anthropic::Client, String> {
    ia::cliente(&app.state::<ClienteDoHub>(), operacao).await
}

/// Porque é que não se pode usar cada serviço; `null` = pode.
#[derive(Debug, Serialize)]
pub struct Disponivel {
    pub ia: Option<String>,
    pub ouvir: Option<String>,
}

#[tauri::command]
pub async fn ia_disponivel(hub: tauri::State<'_, ClienteDoHub>) -> Result<Disponivel, String> {
    let (a, b) = tokio::join!(ia::disponivel(&hub, Servico::Anthropic), ia::disponivel(&hub, Servico::Elevenlabs));
    Ok(Disponivel { ia: a.err(), ouvir: b.err() })
}

/// A frase para o ecrã quando um pedido não chegou a ter resposta.
pub fn frase(e: anthropic::CallError) -> String {
    use anthropic::ApiErrorKind as K;
    match e {
        anthropic::CallError::Api(e) => match (e.kind(), e.message()) {
            // O Hub responde já com a frase: sem permissão, limite do dia gasto, IA desligada.
            (K::PermissionDenied | K::PaymentRequired, Some(m)) => m.trim_end_matches('.').to_string(),
            (K::Authentication, _) => "a sessão do Hub ou a chave já não serve: volta a entrar no Hub".into(),
            (K::RateLimit, Some(m)) if m.contains("limite da IA") => m.trim_end_matches('.').to_string(),
            (K::RateLimit, _) => "há pedidos a mais à IA: tenta daqui a pouco".into(),
            // Só a frase: o caminho e o tipo do erro não dizem nada a quem lê, e repetiam-se em cada aviso.
            (_, Some(m)) => format!("não consegui falar com a IA: {}", m.trim_end_matches('.')),
            _ => format!("não consegui falar com a IA: {e}"),
        },
        outro => format!("não consegui falar com a IA: {outro}"),
    }
}
