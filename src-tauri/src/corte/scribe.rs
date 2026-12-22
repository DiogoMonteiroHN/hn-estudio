//! Transcrição com o ElevenLabs Scribe (decisão do Diogo, 21/12/2026): tempos por palavra certos e as repetições
//! mantidas, que é o que deixa encontrar takes falhados. ⚠️ O áudio da voz SAI do computador para o ElevenLabs.
//! Quem o chama é o Hub (`hub::ia`), com a chave do cofre dele; aqui só se lê a resposta.

use serde::Deserialize;

use crate::projecto::Palavra;

#[derive(Deserialize)]
struct Resposta {
    #[serde(default)]
    language_code: Option<String>,
    #[serde(default)]
    words: Vec<PalavraScribe>,
}

#[derive(Deserialize)]
struct PalavraScribe {
    text: String,
    #[serde(default)]
    start: Option<f64>,
    #[serde(default)]
    end: Option<f64>,
    #[serde(rename = "type", default)]
    tipo: Option<String>,
    #[serde(default)]
    logprob: Option<f64>,
}

/// Palavras e língua a partir do JSON do Scribe (só os elementos `type: "word"`; espaços e sons ficam de fora).
pub fn interpretar(json: &str) -> Result<(Vec<Palavra>, Option<String>), String> {
    let r: Resposta = serde_json::from_str(json).map_err(|e| format!("resposta do ElevenLabs ilegível: {e}"))?;
    let palavras = r
        .words
        .into_iter()
        .filter(|w| w.tipo.as_deref().unwrap_or("word") == "word" && !w.text.trim().is_empty())
        .filter_map(|w| {
            let (i, f) = (w.start?, w.end?);
            Some(Palavra {
                texto: w.text.trim().to_string(),
                inicio_ms: (i * 1000.0).round() as i64,
                fim_ms: (f * 1000.0).round() as i64,
                confianca: w.logprob.map(|p| p.exp() as f32),
            })
        })
        .collect();
    Ok((super::fala::sem_etiquetas(palavras), r.language_code))
}

#[cfg(test)]
mod testes {
    use super::*;

    /// Pedimos sem etiquetas de som; se ainda assim vierem escritas como palavras, não entram.
    #[test]
    fn etiqueta_escrita_como_palavra_nao_entra() {
        let json = r#"{"words":[{"text":"(música","start":0.1,"end":0.4,"type":"word"},{"text":"de","start":0.4,"end":0.5,"type":"word"},
          {"text":"fundo)","start":0.5,"end":0.9,"type":"word"},{"text":"Olá","start":1.0,"end":1.4,"type":"word"}]}"#;
        let p = interpretar(json).unwrap().0;
        assert_eq!(p.iter().map(|w| w.texto.as_str()).collect::<Vec<_>>(), vec!["Olá"]);
    }

    #[test]
    fn le_a_resposta_do_scribe() {
        // Forma real, vista a 21/12/2026 (teste em docs/transcricao-medicao.md).
        let json = r#"{"language_code":"por","text":"Gostaria de ter um-- de ter","words":[
          {"text":"Gostaria","start":2.28,"end":2.8,"type":"word","logprob":-0.1},
          {"text":" ","start":2.8,"end":2.84,"type":"spacing"},
          {"text":"um--","start":3.18,"end":3.26,"type":"word","logprob":0.0},
          {"text":"(risos)","start":3.3,"end":3.4,"type":"audio_event"}]}"#;
        let (p, l) = interpretar(json).unwrap();
        assert_eq!(l.as_deref(), Some("por"));
        assert_eq!(p.len(), 2);
        assert_eq!((p[0].inicio_ms, p[0].fim_ms), (2280, 2800));
        assert_eq!(p[1].texto, "um--");
        assert!((p[1].confianca.unwrap() - 1.0).abs() < 1e-6);
    }
}
