//! A sessão do Hub: entrar com a conta do Hub (Supabase Auth, e-mail e palavra-passe — o
//! mesmo que o ecrã de entrada do Hub, `Auth.tsx`), renovar e sair.
//!
//! Só a chave de renovação (refresh token) fica guardada fora da memória, no cofre do
//! sistema (Gestor de Credenciais no Windows, Porta-chaves no Mac). A palavra-passe nunca
//! se guarda.

use serde::{Deserialize, Serialize};

use super::config::{CHAVE_PUBLICA, URL_DO_HUB};

#[derive(Clone, Debug)]
pub struct Sessao {
    pub token: String,
    pub renovacao: String,
    /// Segundos desde 1970 em que o token deixa de valer.
    pub expira_em: i64,
    pub utilizador_id: String,
    pub email: String,
}

impl Sessao {
    /// O token precisa de ser renovado (falta menos de um minuto, ou já passou)?
    pub fn precisa_de_renovar(&self, agora: i64) -> bool {
        self.expira_em - agora < 60
    }
}

/// O que o ecrã vê da sessão (sem tokens).
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct QuemEntrou {
    pub utilizador_id: String,
    pub email: String,
    pub nome: Option<String>,
    /// `profiles.idioma`: pt, en, fr, it ou es; `Some(None)` se nunca a escolheu no Hub. `None` (nem vai para o ecrã) se não
    /// se conseguiu ler: aí o ecrã fica com a que já sabia.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub idioma: Option<Option<String>>,
}

#[derive(Deserialize)]
struct RespostaDoToken {
    access_token: String,
    refresh_token: String,
    expires_in: Option<i64>,
    expires_at: Option<i64>,
    user: UtilizadorDoToken,
}

#[derive(Deserialize)]
struct UtilizadorDoToken {
    id: String,
    email: Option<String>,
}

#[derive(Deserialize)]
struct ErroDoAuth {
    error_description: Option<String>,
    msg: Option<String>,
    message: Option<String>,
    error_code: Option<String>,
    error: Option<String>,
}

/// Porque falhou entrar ou renovar. Só uma recusa do Hub faz esquecer a sessão guardada;
/// sem rede, a chave fica no cofre e o editor tenta outra vez mais tarde.
#[derive(Debug, Clone, PartialEq)]
pub enum FalhaDeSessao {
    Recusada(String),
    SemRede(String),
}

impl std::fmt::Display for FalhaDeSessao {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            FalhaDeSessao::Recusada(m) | FalhaDeSessao::SemRede(m) => f.write_str(m),
        }
    }
}

impl From<FalhaDeSessao> for String {
    fn from(f: FalhaDeSessao) -> String {
        f.to_string()
    }
}

pub fn agora() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Lê a resposta do `/auth/v1/token`.
pub fn ler_resposta_do_token(corpo: &str, agora: i64) -> Result<Sessao, String> {
    let r: RespostaDoToken =
        serde_json::from_str(corpo).map_err(|e| format!("Resposta do Hub inesperada ao entrar: {e}"))?;
    let expira_em = r
        .expires_at
        .or_else(|| r.expires_in.map(|s| agora + s))
        .unwrap_or(agora + 3600);
    Ok(Sessao {
        token: r.access_token,
        renovacao: r.refresh_token,
        expira_em,
        utilizador_id: r.user.id,
        email: r.user.email.unwrap_or_default(),
    })
}

/// Traduz a recusa do Supabase Auth para português de Portugal.
pub fn explicar_recusa(estado: u16, corpo: &str) -> String {
    let e: Option<ErroDoAuth> = serde_json::from_str(corpo).ok();
    let codigo = e
        .as_ref()
        .and_then(|e| e.error_code.clone().or_else(|| e.error.clone()))
        .unwrap_or_default();
    let texto = e
        .as_ref()
        .and_then(|e| e.error_description.clone().or(e.msg.clone()).or(e.message.clone()))
        .unwrap_or_default();
    match codigo.as_str() {
        "invalid_credentials" | "invalid_grant" if texto.to_lowercase().contains("refresh") => {
            "A sessão expirou. Entra outra vez com a conta do Hub.".into()
        }
        "invalid_credentials" | "invalid_grant" => "E-mail ou palavra-passe errados.".into(),
        "email_not_confirmed" => "Esta conta ainda não confirmou o e-mail no Hub.".into(),
        "user_banned" => "Esta conta está bloqueada no Hub.".into(),
        "over_request_rate_limit" | "over_email_send_rate_limit" => {
            "Demasiadas tentativas. Espera um minuto e tenta outra vez.".into()
        }
        _ if estado == 429 => "Demasiadas tentativas. Espera um minuto e tenta outra vez.".into(),
        _ if texto.is_empty() => format!("O Hub recusou a entrada (erro {estado})."),
        _ => format!("O Hub recusou a entrada (erro {estado}): {texto}"),
    }
}

async fn pedir_token(
    http: &reqwest::Client,
    tipo: &str,
    corpo: serde_json::Value,
) -> Result<Sessao, FalhaDeSessao> {
    let resposta = http
        .post(format!("{URL_DO_HUB}/auth/v1/token?grant_type={tipo}"))
        .header("apikey", CHAVE_PUBLICA)
        .timeout(std::time::Duration::from_secs(30))
        .json(&corpo)
        .send()
        .await
        .map_err(|e| FalhaDeSessao::SemRede(super::cliente::sem_resposta(&e)))?;
    let estado = resposta.status().as_u16();
    let texto = resposta.text().await.unwrap_or_default();
    if estado >= 500 || estado == 429 {
        // O Hub está em baixo ou ocupado: não é motivo para esquecer a sessão.
        return Err(FalhaDeSessao::SemRede(if estado == 429 {
            explicar_recusa(estado, &texto)
        } else {
            super::cliente::hub_em_baixo(estado)
        }));
    }
    if !(200..300).contains(&estado) {
        return Err(FalhaDeSessao::Recusada(explicar_recusa(estado, &texto)));
    }
    ler_resposta_do_token(&texto, agora()).map_err(FalhaDeSessao::SemRede)
}

pub async fn entrar(http: &reqwest::Client, email: &str, palavra_passe: &str) -> Result<Sessao, FalhaDeSessao> {
    let email = email.trim();
    if email.is_empty() || palavra_passe.is_empty() {
        return Err(FalhaDeSessao::Recusada("Escreve o e-mail e a palavra-passe da conta do Hub.".into()));
    }
    pedir_token(
        http,
        "password",
        serde_json::json!({ "email": email, "password": palavra_passe }),
    )
    .await
}

pub async fn renovar(http: &reqwest::Client, renovacao: &str) -> Result<Sessao, FalhaDeSessao> {
    pedir_token(
        http,
        "refresh_token",
        serde_json::json!({ "refresh_token": renovacao }),
    )
    .await
}

/// Termina a sessão no Hub (o token deixa de valer). Falhar aqui não impede sair do editor.
pub async fn terminar(http: &reqwest::Client, token: &str) {
    let _ = http
        .post(format!("{URL_DO_HUB}/auth/v1/logout"))
        .header("apikey", CHAVE_PUBLICA)
        .bearer_auth(token)
        .send()
        .await;
}

// ---- Cofre do sistema (só a chave de renovação) ----

const CONTA_DO_COFRE: &str = "sessao";

fn entrada_do_cofre() -> Option<keyring::Entry> {
    keyring::Entry::new(&crate::ensaio::no_cofre("Hub"), CONTA_DO_COFRE).ok()
}

pub fn guardar_renovacao(renovacao: &str) {
    if let Some(e) = entrada_do_cofre() {
        let _ = e.set_password(renovacao);
    }
}

pub fn ler_renovacao() -> Option<String> {
    entrada_do_cofre().and_then(|e| e.get_password().ok())
}

pub fn apagar_renovacao() {
    if let Some(e) = entrada_do_cofre() {
        let _ = e.delete_credential();
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn a_lingua_que_nao_se_leu_nao_e_o_mesmo_que_nao_ter() {
        let com = |idioma| serde_json::to_value(QuemEntrou { utilizador_id: "u".into(), email: "e".into(), nome: None, idioma }).unwrap();
        assert!(com(None).get("idioma").is_none()); // o ecrã fica com a que já sabia
        assert!(com(Some(None))["idioma"].is_null()); // nunca escolheu: português
        assert_eq!(com(Some(Some("fr".into())))["idioma"], "fr");
    }

    #[test]
    fn le_a_resposta_do_token_com_expires_at() {
        let corpo = r#"{"access_token":"a","refresh_token":"r","expires_in":3600,"expires_at":2000,
            "token_type":"bearer","user":{"id":"u1","email":"davi@exemplo.pt"}}"#;
        let s = ler_resposta_do_token(corpo, 1000).unwrap();
        assert_eq!(s.token, "a");
        assert_eq!(s.renovacao, "r");
        assert_eq!(s.expira_em, 2000);
        assert_eq!(s.utilizador_id, "u1");
        assert_eq!(s.email, "davi@exemplo.pt");
    }

    #[test]
    fn sem_expires_at_conta_a_partir_de_agora() {
        let corpo = r#"{"access_token":"a","refresh_token":"r","expires_in":3600,"user":{"id":"u1"}}"#;
        let s = ler_resposta_do_token(corpo, 1000).unwrap();
        assert_eq!(s.expira_em, 4600);
        assert_eq!(s.email, "");
    }

    #[test]
    fn renova_no_ultimo_minuto() {
        let s = Sessao {
            token: "a".into(),
            renovacao: "r".into(),
            expira_em: 1000,
            utilizador_id: "u".into(),
            email: "".into(),
        };
        assert!(!s.precisa_de_renovar(900));
        assert!(s.precisa_de_renovar(941));
        assert!(s.precisa_de_renovar(2000));
    }

    #[test]
    fn explica_as_recusas_em_portugues() {
        assert_eq!(
            explicar_recusa(400, r#"{"code":400,"error_code":"invalid_credentials","msg":"Invalid login credentials"}"#),
            "E-mail ou palavra-passe errados."
        );
        assert_eq!(
            explicar_recusa(400, r#"{"error":"invalid_grant","error_description":"Invalid Refresh Token: Already Used"}"#),
            "A sessão expirou. Entra outra vez com a conta do Hub."
        );
        assert_eq!(
            explicar_recusa(429, "{}"),
            "Demasiadas tentativas. Espera um minuto e tenta outra vez."
        );
        assert_eq!(explicar_recusa(500, "lixo"), "O Hub recusou a entrada (erro 500).");
    }
}
