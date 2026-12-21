//! Transcrição local com o whisper.cpp (`whisper-cli`, licença MIT).
//!
//! Chama-se `whisper-cli -m <modelo> -l pt -ojf -of <saída> -f <wav>` e lê o JSON completo (`-ojf`), que traz os
//! tokens com tempos; juntam-se os tokens em palavras (um token que começa por espaço começa uma palavra nova).
//! Formato confirmado a 21/12/2026 com o whisper.cpp que vem no pywhispercpp 1.5.1.

use std::path::Path;

use serde::Deserialize;

use crate::projecto::Palavra;

#[derive(Deserialize)]
struct Saida {
    #[serde(default)]
    transcription: Vec<Segmento>,
    #[serde(default)]
    result: Option<Resultado>,
}

#[derive(Deserialize)]
struct Resultado {
    language: Option<String>,
}

#[derive(Deserialize)]
struct Segmento {
    #[serde(default)]
    tokens: Vec<Token>,
}

#[derive(Deserialize)]
struct Token {
    text: String,
    offsets: Offsets,
    #[serde(default)]
    p: Option<f32>,
}

#[derive(Deserialize)]
struct Offsets {
    from: i64,
    to: i64,
}

/// Palavras e língua a partir do JSON do `whisper-cli -ojf`.
pub fn interpretar(json: &str) -> Result<(Vec<Palavra>, Option<String>), String> {
    let s: Saida = serde_json::from_str(json).map_err(|e| format!("resposta do whisper ilegível: {e}"))?;
    let mut palavras: Vec<Palavra> = Vec::new();
    let mut probs: Vec<Vec<f32>> = Vec::new();
    for seg in &s.transcription {
        for t in &seg.tokens {
            // Tokens especiais: [_BEG_], [_TT_123], <|endoftext|>…
            if t.text.starts_with("[_") || t.text.starts_with("<|") || t.text.is_empty() {
                continue;
            }
            let novo = t.text.starts_with(' ') || palavras.is_empty();
            let so_pontuacao = t.text.trim().chars().all(|c| !c.is_alphanumeric());
            if novo && !(so_pontuacao && !palavras.is_empty()) {
                palavras.push(Palavra { texto: t.text.trim().to_string(), inicio_ms: t.offsets.from, fim_ms: t.offsets.to, confianca: None });
                probs.push(t.p.into_iter().collect());
            } else {
                let ultima = palavras.last_mut().unwrap();
                ultima.texto.push_str(t.text.trim());
                ultima.fim_ms = ultima.fim_ms.max(t.offsets.to);
                if let (Some(p), false) = (t.p, so_pontuacao) {
                    probs.last_mut().unwrap().push(p);
                }
            }
        }
    }
    for (w, ps) in palavras.iter_mut().zip(probs) {
        if !ps.is_empty() {
            w.confianca = Some(ps.iter().sum::<f32>() / ps.len() as f32);
        }
    }
    palavras.retain(|w| !w.texto.is_empty());
    Ok((palavras, s.result.and_then(|r| r.language)))
}

/// Corre o whisper-cli num WAV 16 kHz mono e devolve as palavras.
pub fn transcrever(modelo: &Path, wav: &Path, linhas: usize) -> Result<(Vec<Palavra>, Option<String>), String> {
    let base = wav.with_extension("");
    let saida = super::ferramentas::comando("whisper-cli")
        .arg("-m")
        .arg(modelo)
        .args(["-l", "pt", "-t", &linhas.max(1).to_string(), "-ojf", "-np", "-of"])
        .arg(&base)
        .arg("-f")
        .arg(wav)
        .output()
        .map_err(|e| format!("não consegui correr o whisper-cli: {e}"))?;
    if !saida.status.success() {
        return Err(format!("o whisper-cli falhou: {}", String::from_utf8_lossy(&saida.stderr).lines().last().unwrap_or("")));
    }
    let json_path = base.with_extension("json");
    let texto = std::fs::read_to_string(&json_path).map_err(|e| format!("o whisper-cli não deixou o resultado: {e}"))?;
    let _ = std::fs::remove_file(&json_path);
    interpretar(&texto)
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn junta_tokens_em_palavras() {
        let json = r#"{"result":{"language":"pt"},"transcription":[{"tokens":[
          {"text":"[_BEG_]","offsets":{"from":0,"to":0},"p":0.7},
          {"text":" Então","offsets":{"from":0,"to":2220},"p":0.5},
          {"text":",","offsets":{"from":2220,"to":2960},"p":0.5},
          {"text":" cart","offsets":{"from":6660,"to":8140},"p":0.9},
          {"text":"ão","offsets":{"from":8140,"to":8500},"p":0.7},
          {"text":"[_TT_1321]","offsets":{"from":26420,"to":26420},"p":0.1}]}]}"#;
        let (p, lingua) = interpretar(json).unwrap();
        assert_eq!(lingua.as_deref(), Some("pt"));
        let textos: Vec<&str> = p.iter().map(|w| w.texto.as_str()).collect();
        assert_eq!(textos, vec!["Então,", "cartão"]);
        assert_eq!((p[1].inicio_ms, p[1].fim_ms), (6660, 8500));
        assert!((p[1].confianca.unwrap() - 0.8).abs() < 1e-6);
        assert_eq!(p[0].fim_ms, 2960);
    }
}
