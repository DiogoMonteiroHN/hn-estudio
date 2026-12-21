//! Chaves das APIs pagas (ElevenLabs, Anthropic) no cofre de credenciais do sistema (no Windows, o Gestor de
//! Credenciais). 🔴 O repositório é público: as chaves nunca vão para o código, para ficheiros do projecto nem para
//! os registos. O ecrã só pode guardar, apagar e perguntar se existe — nunca ler o valor.

use serde::{Deserialize, Serialize};

const SERVICO: &str = "HN Estúdio · Corte";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Servico {
    Elevenlabs,
    Anthropic,
}

impl Servico {
    fn conta(self) -> &'static str {
        match self {
            Servico::Elevenlabs => "elevenlabs",
            Servico::Anthropic => "anthropic",
        }
    }
    pub fn nome(self) -> &'static str {
        match self {
            Servico::Elevenlabs => "ElevenLabs",
            Servico::Anthropic => "Anthropic (Claude)",
        }
    }
}

fn entrada(s: Servico) -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICO, s.conta()).map_err(|e| format!("não consegui abrir o cofre de credenciais: {e}"))
}

pub fn guardar(s: Servico, valor: &str) -> Result<(), String> {
    let v = valor.trim();
    if v.len() < 10 {
        return Err(format!("a chave do {} parece incompleta", s.nome()));
    }
    entrada(s)?.set_password(v).map_err(|e| format!("não consegui guardar a chave no cofre: {e}"))
}

pub fn apagar(s: Servico) -> Result<(), String> {
    match entrada(s)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("não consegui apagar a chave: {e}")),
    }
}

/// Só para uso interno da parte Rust (nunca devolvido ao ecrã).
pub fn ler(s: Servico) -> Option<String> {
    entrada(s).ok()?.get_password().ok().filter(|v| !v.is_empty())
}

pub fn existe(s: Servico) -> bool {
    ler(s).is_some()
}
