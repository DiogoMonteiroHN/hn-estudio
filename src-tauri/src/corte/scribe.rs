//! Transcrição com o ElevenLabs Scribe (decisão do Diogo, 21/12/2026): tempos por palavra certos e as repetições
//! mantidas, que é o que deixa encontrar takes falhados. ⚠️ O áudio da voz SAI do computador para o ElevenLabs.
//! A chave vem do cofre (`chaves.rs`); nunca aparece em mensagens de erro nem em registos.

use std::path::Path;
use std::time::Duration;

use serde::Deserialize;

use crate::projecto::Palavra;

const URL: &str = "https://api.elevenlabs.io/v1/speech-to-text";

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

/// Tempo para ligar e tempo total do pedido (enviar o som, transcrever e responder). O teste de 21/12/2026 deu ~0,6 s
/// por gravação de 18 s; 10 minutos chegam para brutos longos numa ligação lenta sem ficar à espera para sempre.
const LIGAR: Duration = Duration::from_secs(20);
const TOTAL: Duration = Duration::from_secs(600);

/// Envia o áudio (FLAC mono 16 kHz, feito pelo ffmpeg) e devolve as palavras.
pub async fn transcrever(chave: &str, audio: &Path) -> Result<(Vec<Palavra>, Option<String>), String> {
    transcrever_em(URL, chave, audio, TOTAL).await
}

async fn transcrever_em(url: &str, chave: &str, audio: &Path, total: Duration) -> Result<(Vec<Palavra>, Option<String>), String> {
    let bytes = tokio::fs::read(audio).await.map_err(|e| format!("não consegui ler o som extraído: {e}"))?;
    let ficheiro = reqwest::multipart::Part::bytes(bytes)
        .file_name("voz.flac")
        .mime_str("audio/flac")
        .map_err(|e| e.to_string())?;
    let form = reqwest::multipart::Form::new()
        .text("model_id", "scribe_v2")
        // As falsas partidas têm de vir: é por elas que se acham os takes falhados.
        .text("no_verbatim", "false")
        .text("language_code", "por")
        .text("timestamps_granularity", "word")
        .text("tag_audio_events", "false")
        .part("file", ficheiro);
    let resposta = reqwest::Client::builder()
        .connect_timeout(LIGAR)
        .timeout(total)
        .build()
        .map_err(|e| e.to_string())?
        .post(url)
        .header("xi-api-key", chave)
        .multipart(form)
        .send()
        .await
        .map_err(falha_de_rede)?;
    let estado = resposta.status();
    let texto = resposta.text().await.map_err(falha_de_rede)?;
    match estado.as_u16() {
        200 => interpretar(&texto),
        401 | 403 => Err("o ElevenLabs recusou a chave: confirma-a nas definições do Corte".into()),
        429 => Err("o ElevenLabs pede para esperar (limite de pedidos ou créditos): tenta daqui a pouco".into()),
        _ => Err(format!("o ElevenLabs respondeu {estado}")),
    }
}

fn falha_de_rede(e: reqwest::Error) -> String {
    if e.is_timeout() {
        "o ElevenLabs demorou demasiado a responder: tenta outra vez, ou usa o whisper neste computador".into()
    } else {
        format!("não consegui falar com o ElevenLabs (sem rede?): {}", e.without_url())
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    /// Defeito 14: um servidor que aceita a ligação e nunca responde não pode prender a análise.
    #[test]
    fn servidor_mudo_acaba_em_erro() {
        let servidor = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", servidor.local_addr().unwrap());
        let som = std::env::temp_dir().join(format!("hn-scribe-{}.flac", crate::projecto::novo_id()));
        std::fs::write(&som, b"som").unwrap();
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        let r = rt.block_on(transcrever_em(&url, "chave-de-teste", &som, Duration::from_millis(400)));
        std::fs::remove_file(&som).unwrap();
        assert!(r.unwrap_err().contains("demorou demasiado"));
    }

    /// Ao vivo: só corre com `HN_TESTE_SCRIBE=<ficheiro.flac>` e uma chave posta por fora (nunca no código).
    #[test]
    #[ignore]
    fn scribe_ao_vivo() {
        let Ok(f) = std::env::var("HN_TESTE_SCRIBE") else { return };
        let chave = std::env::var("HN_TESTE_SCRIBE_CHAVE").unwrap_or_else(|_| "posta-pelo-proxy".into());
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        let (p, l) = rt.block_on(transcrever(&chave, std::path::Path::new(&f))).unwrap();
        eprintln!("{l:?}: {}", p.iter().map(|w| format!("{}@{}", w.texto, w.inicio_ms)).collect::<Vec<_>>().join(" "));
        assert!(p.len() > 3);
    }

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
