//! O cliente HTTP do Hub: guarda a sessão, renova-a antes de expirar e fala com a API do
//! Supabase (PostgREST e funções do servidor) com a sessão de quem entrou. Tudo o que se lê
//! e escreve passa pelas regras do Hub (RLS e funções `security definer`), nunca por fora.

use serde::de::DeserializeOwned;
use serde::Deserialize;
use tokio::sync::Mutex;

use super::config::{CHAVE_PUBLICA, URL_DO_HUB};
use super::sessao::{self, FalhaDeSessao, Sessao};

pub struct ClienteDoHub {
    pub http: reqwest::Client,
    sessao: Mutex<Option<Sessao>>,
    /// Onde fica o Hub (nos testes, um Hub simulado).
    pub(super) base: String,
    /// Uma subida «só para a equipa» que não ficou fechada: por peça (`Some`) ou em todas (`None`). Pára as seguintes.
    pub(super) por_fechar: std::sync::Mutex<Vec<(Option<String>, String)>>,
    /// A última subida medida (0 = ainda nenhuma): diz que tamanho cabe no tempo de um pedido (`drive::limite_da_subida`).
    pub(super) bytes_por_segundo: std::sync::atomic::AtomicU64,
    pub(super) subidas: super::grande::Subidas,
}

impl Default for ClienteDoHub {
    fn default() -> Self {
        let http = reqwest::Client::builder()
            .connect_timeout(std::time::Duration::from_secs(15))
            .user_agent(concat!("HN-Estudio/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("cliente HTTP");
        Self {
            http,
            sessao: Mutex::new(None),
            base: URL_DO_HUB.into(),
            por_fechar: Default::default(),
            bytes_por_segundo: Default::default(),
            subidas: Default::default(),
        }
    }
}

#[derive(Deserialize)]
struct ErroDoPostgrest {
    code: Option<String>,
    message: Option<String>,
}

/// Quando o pedido nem chegou a ter resposta (sem internet, DNS, o Hub não responde).
pub fn sem_resposta(e: &reqwest::Error) -> String {
    if e.is_timeout() {
        "O Hub demorou demasiado a responder. Verifica a internet e tenta outra vez.".into()
    } else if e.is_connect() {
        "Sem ligação ao Hub. Verifica se o computador tem internet; o editor tenta outra vez sozinho.".into()
    } else if e.is_body() || e.is_request() {
        "A ligação ao Hub caiu a meio. Tenta outra vez.".into()
    } else {
        "Sem ligação ao Hub. Tenta outra vez daqui a pouco.".into()
    }
}

/// O Hub respondeu com erro do servidor (5xx): está em baixo, a reiniciar ou sobrecarregado.
pub fn hub_em_baixo(estado: u16) -> String {
    match estado {
        502..=504 => format!("O Hub não está a responder (erro {estado}). Pode estar a reiniciar — tenta daqui a um minuto."),
        546 => "O Hub cortou o pedido por demorar demasiado (erro 546).".into(),
        _ => format!("O Hub teve um erro interno (erro {estado}). Tenta daqui a um minuto; se continuar, avisa o Diogo."),
    }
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
        (e, _) if e >= 500 && mensagem.is_empty() => hub_em_baixo(e),
        _ if !mensagem.is_empty() => mensagem,
        _ => format!("O Hub respondeu com erro {estado}."),
    }
}

impl ClienteDoHub {
    /// Cliente com sessão contra um Hub simulado (testes; nunca toca no cofre do sistema).
    #[cfg(test)]
    pub(super) fn de_teste(base: &str) -> Self {
        Self {
            base: base.into(),
            sessao: Mutex::new(Some(Sessao {
                token: "t".into(),
                renovacao: "r".into(),
                expira_em: i64::MAX,
                utilizador_id: "00000000-0000-4000-8000-0000000000aa".into(),
                email: "davi@exemplo.pt".into(),
            })),
            ..Default::default()
        }
    }

    pub async fn guardar_sessao(&self, s: Sessao) {
        sessao::guardar_renovacao(&s.renovacao);
        *self.sessao.lock().await = Some(s);
    }

    pub async fn esquecer_sessao(&self) -> Option<Sessao> {
        sessao::apagar_renovacao();
        self.sessao.lock().await.take()
    }

    pub async fn tem_sessao(&self) -> bool {
        self.sessao.lock().await.is_some()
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
            // O Hub recusou a renovação: a sessão acabou mesmo (ex.: palavra-passe mudada).
            Err(FalhaDeSessao::Recusada(m)) => {
                *guarda = None;
                sessao::apagar_renovacao();
                Err(m)
            }
            // Sem rede: a sessão fica; o próximo pedido tenta renovar outra vez.
            Err(FalhaDeSessao::SemRede(m)) => Err(m),
        }
    }

    fn pedido(&self, metodo: reqwest::Method, caminho: &str, token: &str) -> reqwest::RequestBuilder {
        self.http
            .request(metodo, format!("{}{caminho}", self.base))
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
    /// Uma leitura que falha sem resposta tenta mais uma vez (ler não muda nada no Hub).
    pub async fn ler_tabela<T: DeserializeOwned>(&self, caminho: &str) -> Result<T, String> {
        let s = self.sessao_valida().await?;
        let url = format!("/rest/v1/{caminho}");
        let r = match self.pedido(reqwest::Method::GET, &url, &s.token).send().await {
            Ok(r) => r,
            Err(_) => {
                tokio::time::sleep(std::time::Duration::from_secs(2)).await;
                self.pedido(reqwest::Method::GET, &url, &s.token)
                    .send()
                    .await
                    .map_err(|e| sem_resposta(&e))?
            }
        };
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
            .map_err(|e| sem_resposta(&e))?;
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
            .map_err(|e| sem_resposta(&e))?;
        let linhas: Vec<T> = Self::ler(r).await?;
        if linhas.is_empty() {
            return Err("O Hub não gravou nada (a peça não existe ou a tua conta não a pode mudar).".into());
        }
        Ok(linhas)
    }

    /// Abre um ficheiro da pasta de uma peça (`marketing-ficheiro-da-peca`: só leitura, com a sessão de quem entrou).
    /// `pedaco`: só os bytes de `.0` a `.1`, inclusive. Dá a resposta por ler. O erro traz o estado HTTP (0 sem resposta).
    pub(super) async fn abrir_ficheiro_da_peca(
        &self,
        peca_id: &str,
        ficheiro_id: &str,
        pedaco: Option<(u64, u64)>,
    ) -> Result<reqwest::Response, (u16, String)> {
        super::drive::validar_id(peca_id).map_err(|e| (400, e))?;
        if ficheiro_id.is_empty() || !ficheiro_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
            return Err((400, "Identificador de ficheiro do Drive inválido.".into()));
        }
        // A cada pedaço: uma descarga longa passa a validade da sessão.
        let s = self.sessao_valida().await.map_err(|e| (0, e))?;
        let mut pedido = self
            .http
            .get(format!("{}/functions/v1/marketing-ficheiro-da-peca?peca={peca_id}&ficheiro={ficheiro_id}", self.base))
            .header("apikey", CHAVE_PUBLICA)
            .bearer_auth(&s.token);
        if let Some((a, b)) = pedaco {
            pedido = pedido.header(reqwest::header::RANGE, format!("bytes={a}-{b}"));
        }
        let r = tokio::time::timeout(std::time::Duration::from_secs(60), pedido.send())
            .await
            .map_err(|_| (0, "O Hub demorou demasiado a dar o ficheiro. Tenta outra vez.".to_string()))?
            .map_err(|e| (0, sem_resposta(&e)))?;
        let estado = r.status().as_u16();
        if !r.status().is_success() {
            return Err((estado, erro_da_funcao(estado, &r.text().await.unwrap_or_default())));
        }
        Ok(r)
    }

    /// Chama uma função do servidor do Hub (`/functions/v1/<nome>`) com corpo JSON.
    pub async fn funcao<T: DeserializeOwned>(&self, nome: &str, corpo: serde_json::Value) -> Result<T, String> {
        self.funcao_com_estado(nome, corpo).await.map_err(|(_, e)| e)
    }

    /// Como `funcao`, mas o erro traz o estado HTTP (0 sem resposta).
    pub(super) async fn funcao_com_estado<T: DeserializeOwned>(&self, nome: &str, corpo: serde_json::Value) -> Result<T, (u16, String)> {
        let s = self.sessao_valida().await.map_err(|e| (0, e))?;
        let r = self
            .pedido(reqwest::Method::POST, &format!("/functions/v1/{nome}"), &s.token)
            .json(&corpo)
            .send()
            .await
            .map_err(|e| (0, sem_resposta(&e)))?;
        let estado = r.status().as_u16();
        let texto = r.text().await.unwrap_or_default();
        if !(200..300).contains(&estado) {
            return Err((estado, erro_da_funcao(estado, &texto)));
        }
        serde_json::from_str(&texto).map_err(|e| (estado, format!("Resposta do Hub inesperada: {e}")))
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
        (e, Some(m)) if e >= 500 && (m.is_empty() || m == "Unknown error") => hub_em_baixo(e),
        (_, Some(m)) => m,
        (e, None) if e >= 500 => hub_em_baixo(e),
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
        assert!(explicar_erro(502, "<html>").contains("não está a responder (erro 502)"));
        assert!(erro_da_funcao(546, "").contains("demorar demasiado"));
        assert!(erro_da_funcao(500, r#"{"error":"Unknown error"}"#).contains("erro interno"));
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
