//! O único sítio por onde se chama a IA: pelo Hub, com a sessão de quem entrou (`hub::ia`).

use std::future::Future;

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

/// O que o Hub responde quando o pedido já não cabe no que resta do dia. ⚠️ A mesma em `src/ecras/ia/limite.ts`.
const RECUSA_DO_DIA: &str = "já se gastou o limite da IA";

/// O pedido falhou por se ter gastado o limite do dia? No motor, só aqui se reconhece.
pub fn acabou_o_dia(erro: &str) -> bool {
    erro.contains(RECUSA_DO_DIA)
}

/// Os pedidos que estão à espera da resposta.
static A_ESPERA: tokio::sync::RwLock<()> = tokio::sync::RwLock::const_new(());

/// Por aqui passam todos os pedidos que se pagam. O Hub reserva o máximo que cada um pode custar e só acerta contas quando ele acaba: um podia
/// ser recusado por causa de dinheiro que os outros, desta ou doutra peça, não iam gastar. Esse espera que eles acabem e tenta uma vez mais,
/// sozinho. Um pedido recusado não se paga. ⚠️ Nunca um dentro de outro: ficavam os dois à espera para sempre.
pub async fn com_segunda_vez<T, F: Future<Output = Result<T, String>>>(pedir: impl Fn() -> F) -> Result<T, String> {
    let r = {
        let _um = A_ESPERA.read().await;
        pedir().await
    };
    match r {
        Err(e) if acabou_o_dia(&e) => {
            let _sozinho = A_ESPERA.write().await;
            pedir().await
        }
        r => r,
    }
}

/// A frase para o ecrã quando um pedido não chegou a ter resposta.
pub fn frase(e: anthropic::CallError) -> String {
    use anthropic::ApiErrorKind as K;
    match e {
        anthropic::CallError::Api(e) => match (e.kind(), e.message()) {
            // O Hub responde já com a frase: sem permissão, limite do dia gasto, IA desligada.
            (K::PermissionDenied | K::PaymentRequired, Some(m)) => m.trim_end_matches('.').to_string(),
            (K::Authentication, _) => "a sessão do Hub ou a chave já não serve: volta a entrar no Hub".into(),
            (K::RateLimit, Some(m)) if acabou_o_dia(m) => m.trim_end_matches('.').to_string(),
            (K::RateLimit, _) => "há pedidos a mais à IA: tenta daqui a pouco".into(),
            // Só a frase: o caminho e o tipo do erro não dizem nada a quem lê, e repetiam-se em cada aviso.
            (_, Some(m)) => format!("não consegui falar com a IA: {}", m.trim_end_matches('.')),
            _ => format!("não consegui falar com a IA: {e}"),
        },
        outro => format!("não consegui falar com a IA: {outro}"),
    }
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::sync::atomic::{AtomicI64, AtomicUsize, Ordering::SeqCst};

    /// 28/12/2026: com três leituras ao mesmo tempo, a terceira era recusada pelo que as outras duas tinham reservado e não gastaram.
    #[tokio::test]
    async fn um_recusado_espera_que_os_outros_acertem_contas_e_tenta_outra_vez() {
        // Em cêntimos: cada leitura reserva 45 e gasta 19.
        let (resta, pedidos) = (AtomicI64::new(100), AtomicUsize::new(0));
        let ler = || {
            com_segunda_vez(|| async {
                pedidos.fetch_add(1, SeqCst);
                if resta.load(SeqCst) < 45 {
                    return Err("Hoje já se gastou o limite da IA. Volta a haver amanhã.".to_string());
                }
                resta.fetch_sub(45, SeqCst);
                tokio::time::sleep(std::time::Duration::from_millis(20)).await;
                resta.fetch_add(45 - 19, SeqCst);
                Ok(())
            })
        };
        let r = futures_util::future::join_all([ler(), ler(), ler()]).await;
        assert!(r.iter().all(Result::is_ok), "{r:?}");
        assert_eq!((pedidos.swap(0, SeqCst), resta.load(SeqCst)), (4, 43));
        // Com o dia mesmo gasto não se insiste mais do que uma vez.
        assert!(acabou_o_dia(&ler().await.unwrap_err()));
        assert_eq!(pedidos.load(SeqCst), 2);
        // As outras falhas não se repetem: podiam já estar pagas.
        let vezes = AtomicUsize::new(0);
        let cai = com_segunda_vez(|| async {
            vezes.fetch_add(1, SeqCst);
            Err::<(), _>("não consegui falar com a IA".to_string())
        });
        assert!(cai.await.is_err());
        assert_eq!(vezes.load(SeqCst), 1);
        // O Hub não ter conseguido confirmar não é o dia ter acabado.
        assert!(!acabou_o_dia("O Hub não conseguiu confirmar o limite da IA. Tenta outra vez."));
    }
}
