//! O cliente HTTP do Hub: guarda a sessão, renova-a antes de expirar e fala com a API do
//! Supabase (PostgREST e funções do servidor) com a sessão de quem entrou. Tudo o que se lê
//! e escreve passa pelas regras do Hub (RLS e funções `security definer`), nunca por fora.

use serde::de::DeserializeOwned;
use serde::Deserialize;
use tokio::sync::Mutex;

use super::config::{CHAVE_PUBLICA, URL_DO_HUB};
use super::sessao::{self, Sessao};

pub struct ClienteDoHub {
    pub http: reqwest::Client,
    sessao: Mutex<Option<Sessao>>,
}

impl Default for ClienteDoHub {
    fn default() -> Self {
        let http = reqwest::Client::builder()
            .connect_timeout(std::time::Duration::from_secs(15))
            .user_agent(concat!("HN-Estudio/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("cliente HTTP");
        Self { http, sessao: Mutex::new(None) }
    }
}

#[derive(Deserialize)]
struct ErroDoPostgrest {
    code: Option<String>,
    message: Option<String>,
}

/// Traduz um erro da API do Hub. As funções do Hub já escrevem a razão em português
/// (`raise exception '...'`); essa frase passa tal e qual.
pub fn explicar_erro(estado: u16, corpo: &str) -> String {
    let e: Option<ErroDoPostgrest> = serde_json::from_str(corpo).ok();
    let mensagem = e.as_ref().and_then(|e| e.message.clone()).unwrap_or_default();
    let codigo = e.as_ref().and_then(|e| e.code.clone()).unwrap_or_default();
    match (estado, codigo.as_str()) {
        (401, _) | (_, "PGRST301") | (_, "PGRST303") => {
            "A sessão do Hub expirou. Entra outra vez.".into()
        }
        (_, "42501") if !mensagem.is_empty() && !mensagem.contains("permission denied") => mensagem,
        (403, _) | (_, "42501") => "A tua conta do Hub não tem permissão para isto.".into(),
        _ if !mensagem.is_empty() => mensagem,
        _ => format!("O Hub respondeu com erro {estado}."),
    }
}

impl ClienteDoHub {
    pub async fn guardar_sessao(&self, s: Sessao) {
        sessao::guardar_renovacao(&s.renovacao);
        *self.sessao.lock().await = Some(s);
    }

    pub async fn esquecer_sessao(&self) -> Option<Sessao> {
        sessao::apagar_renovacao();
        self.sessao.lock().await.take()
    }

    /// A sessão válida (renovada se faltar menos de um minuto). Sem sessão: erro.
    pub async fn sessao_valida(&self) -> Result<Sessao, String> {
        let mut guarda = self.sessao.lock().await;
        let actual = guarda.clone().ok_or("Entra primeiro com a conta do Hub.")?;
        if !actual.precisa_de_renovar(sessao::agora()) {
            return Ok(actual);
        }
        match sessao::renovar(&self.http, &actual.renovacao).await {
            Ok(nova) => {
                sessao::guardar_renovacao(&nova.renovacao);
                *guarda = Some(nova.clone());
                Ok(nova)
            }
            Err(e) => {
                *guarda = None;
                sessao::apagar_renovacao();
                Err(e)
            }
        }
    }

    fn pedido(&self, metodo: reqwest::Method, caminho: &str, token: &str) -> reqwest::RequestBuilder {
        self.http
            .request(metodo, format!("{URL_DO_HUB}{caminho}"))
            .header("apikey", CHAVE_PUBLICA)
            .bearer_auth(token)
            .timeout(std::time::Duration::from_secs(60))
    }

    async fn ler<T: DeserializeOwned>(resposta: reqwest::Response) -> Result<T, String> {
        let estado = resposta.status().as_u16();
        let texto = resposta.text().await.map_err(|e| format!("Resposta do Hub cortada: {e}"))?;
        if !(200..300).contains(&estado) {
            return Err(explicar_erro(estado, &texto));
        }
        serde_json::from_str(&texto).map_err(|e| format!("Resposta do Hub inesperada: {e}"))
    }

    /// `GET /rest/v1/<caminho>` — lê uma tabela ou vista, com as regras do Hub.
    pub async fn ler_tabela<T: DeserializeOwned>(&self, caminho: &str) -> Result<T, String> {
        let s = self.sessao_valida().await?;
        let r = self
            .pedido(reqwest::Method::GET, &format!("/rest/v1/{caminho}"), &s.token)
            .send()
            .await
            .map_err(|e| format!("Sem ligação ao Hub: {e}"))?;
        Self::ler(r).await
    }

    /// `POST /rest/v1/rpc/<funcao>` — chama uma função do Hub.
    pub async fn chamar<T: DeserializeOwned>(&self, funcao: &str, args: serde_json::Value) -> Result<T, String> {
        let s = self.sessao_valida().await?;
        let r = self
            .pedido(reqwest::Method::POST, &format!("/rest/v1/rpc/{funcao}"), &s.token)
            .json(&args)
            .send()
            .await
            .map_err(|e| format!("Sem ligação ao Hub: {e}"))?;
        Self::ler(r).await
    }

    /// Escreve numa tabela (`POST` insere, `PATCH` altera) e devolve as linhas escritas.
    /// Zero linhas escritas é FALHA (regra do Hub: «não encontrei» nunca é «feito»).
    pub async fn escrever<T: DeserializeOwned>(
        &self,
        metodo: reqwest::Method,
        caminho: &str,
        corpo: serde_json::Value,
    ) -> Result<Vec<T>, String> {
        let s = self.sessao_valida().await?;
        let r = self
            .pedido(metodo, &format!("/rest/v1/{caminho}"), &s.token)
            .header("Prefer", "return=representation")
            .json(&corpo)
            .send()
            .await
            .map_err(|e| format!("Sem ligação ao Hub: {e}"))?;
        let linhas: Vec<T> = Self::ler(r).await?;
        if linhas.is_empty() {
            return Err("O Hub não gravou nada (a peça não existe ou a tua conta não a pode mudar).".into());
        }
        Ok(linhas)
    }

    /// Chama uma função do servidor do Hub (`/functions/v1/<nome>`) com corpo JSON.
    pub async fn funcao<T: DeserializeOwned>(&self, nome: &str, corpo: serde_json::Value) -> Result<T, String> {
        let s = self.sessao_valida().await?;
        let r = self
            .pedido(reqwest::Method::POST, &format!("/functions/v1/{nome}"), &s.token)
            .json(&corpo)
            .send()
            .await
            .map_err(|e| format!("Sem ligação ao Hub: {e}"))?;
        let estado = r.status().as_u16();
        let texto = r.text().await.unwrap_or_default();
        if !(200..300).contains(&estado) {
            return Err(erro_da_funcao(estado, &texto));
        }
        serde_json::from_str(&texto).map_err(|e| format!("Resposta do Hub inesperada: {e}"))
    }
}

/// As funções do Drive do Hub respondem `{ "error": "..." }`.
pub fn erro_da_funcao(estado: u16, corpo: &str) -> String {
    let msg = serde_json::from_str::<serde_json::Value>(corpo)
        .ok()
        .and_then(|v| v.get("error").and_then(|e| e.as_str()).map(String::from));
    match (estado, msg) {
        (401, _) => "A sessão do Hub expirou. Entra outra vez.".into(),
        (_, Some(m)) if m.contains("not connected") || m.contains("not configured") => {
            "O Drive do Marketing não está ligado no Hub.".into()
        }
        (_, Some(m)) => m,
        (e, None) => format!("O Hub respondeu com erro {e}."),
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn passa_a_frase_das_funcoes_do_hub() {
        let corpo = r#"{"code":"22023","message":"So se entrega uma peca por fazer ou com alteracoes pedidas (esta em approved)."}"#;
        assert_eq!(
            explicar_erro(400, corpo),
            "So se entrega uma peca por fazer ou com alteracoes pedidas (esta em approved)."
        );
        let corpo = r#"{"code":"42501","message":"Esta peca nao esta em seu nome."}"#;
        assert_eq!(explicar_erro(403, corpo), "Esta peca nao esta em seu nome.");
    }

    #[test]
    fn traduz_permissao_e_sessao() {
        let corpo = r#"{"code":"42501","message":"permission denied for table marketing_creatives"}"#;
        assert_eq!(explicar_erro(403, corpo), "A tua conta do Hub não tem permissão para isto.");
        assert_eq!(
            explicar_erro(401, r#"{"code":"PGRST301","message":"JWT expired"}"#),
            "A sessão do Hub expirou. Entra outra vez."
        );
        assert_eq!(explicar_erro(502, "<html>"), "O Hub respondeu com erro 502.");
    }

    #[test]
    fn erros_do_drive() {
        assert_eq!(
            erro_da_funcao(400, r#"{"error":"Department Drive (marketing) not connected"}"#),
            "O Drive do Marketing não está ligado no Hub."
        );
        assert_eq!(
            erro_da_funcao(403, r#"{"error":"Sem permissão para carregar ficheiros neste Drive departamental"}"#),
            "Sem permissão para carregar ficheiros neste Drive departamental"
        );
    }
}
