//! Pode-se usar a IA agora? Por enquanto só conta a chave deste computador; quando o Hub tiver as chaves, é ele que diz.

use serde::Serialize;

use crate::corte::chaves::{self, Servico};

/// Porque é que não se pode usar cada serviço; `null` = pode.
#[derive(Debug, Serialize)]
pub struct Disponivel {
    pub ia: Option<String>,
    pub ouvir: Option<String>,
}

#[tauri::command]
pub async fn ia_disponivel() -> Result<Disponivel, String> {
    let falta = |s: Servico, nome: &str| {
        (!chaves::existe(s)).then(|| format!("Falta a chave {nome}: mete-a em «Definições da transcrição»."))
    };
    Ok(Disponivel { ia: falta(Servico::Anthropic, "da Anthropic"), ouvir: falta(Servico::Elevenlabs, "do ElevenLabs") })
}
