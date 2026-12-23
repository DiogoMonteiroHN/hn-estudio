//! Som dos brutos: extrair a voz para transcrever e encontrar os silêncios.
//!
//! As pausas saem do SOM (filtro `silencedetect` do ffmpeg), não dos tempos das palavras: medido a 21/12/2026, os
//! tempos por palavra do whisper.cpp chegam a pôr a primeira palavra a «durar» 2 s, o que daria cortes a comer fala.

use std::path::Path;

use super::ferramentas;

/// Extrai o som do bruto, mono 16 kHz: WAV para o whisper, FLAC (sem perdas, ~metade do tamanho) para o Scribe —
/// escolhido pela extensão do ficheiro de saída.
pub fn extrair_voz(bruto: &Path, wav: &Path) -> Result<(), String> {
    let codec = if wav.extension().and_then(|e| e.to_str()) == Some("flac") { "flac" } else { "pcm_s16le" };
    let saida = ferramentas::comando("ffmpeg")
        .args(["-v", "error", "-y", "-i"])
        .arg(bruto)
        // 16 bits: de um som comprimido, o FLAC saía a 24 e com o dobro do tamanho.
        // `async` e `first_pts`: o som fica com os tempos do ficheiro, mesmo que comece depois da imagem.
        // A primeira faixa, que é a do visor e a da exportação (sozinho, o ffmpeg escolhia a que tivesse mais canais).
        .args(["-map", "0:a:0", "-vn", "-af", "aresample=48000:async=1:first_pts=0,aresample=16000", "-ac", "1", "-c:a", codec, "-sample_fmt", "s16"])
        .arg(wav)
        .output()
        .map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    if !saida.status.success() {
        return Err(format!("o ffmpeg não conseguiu tirar o som: {}", String::from_utf8_lossy(&saida.stderr).trim()));
    }
    Ok(())
}

/// Volume médio (dB) do som, pelo filtro `volumedetect`.
fn volume_medio(ficheiro: &Path) -> Option<f64> {
    let saida = ferramentas::comando("ffmpeg")
        .args(["-hide_banner", "-nostats", "-i"])
        .arg(ficheiro)
        .args(["-vn", "-af", "volumedetect", "-f", "null", "-"])
        .output()
        .ok()?;
    let texto = String::from_utf8_lossy(&saida.stderr);
    texto.lines().find_map(|l| l.split("mean_volume:").nth(1)?.trim().trim_end_matches(" dB").parse().ok())
}

/// Lê as linhas `silence_start` / `silence_end` do `silencedetect`.
pub fn interpretar_silencios(texto: &str, duracao_ms: i64) -> Vec<(i64, i64)> {
    let num = |l: &str, chave: &str| -> Option<f64> {
        l.split(chave).nth(1)?.split_whitespace().next()?.trim_end_matches('|').parse().ok()
    };
    let mut v = Vec::new();
    let mut inicio: Option<i64> = None;
    for l in texto.lines() {
        if let Some(s) = num(l, "silence_start:") {
            inicio = Some((s.max(0.0) * 1000.0).round() as i64);
        } else if let Some(e) = num(l, "silence_end:") {
            if let Some(i) = inicio.take() {
                v.push((i, (e * 1000.0).round() as i64));
            }
        }
    }
    // Silêncio que vai até ao fim do ficheiro não tem `silence_end`.
    if let (Some(i), true) = (inicio, duracao_ms > 0) {
        v.push((i, duracao_ms));
    }
    v
}

/// Silêncios com pelo menos `minimo_ms`. O limiar acompanha o volume da gravação (médio − 18 dB, entre −60 e −30 dB),
/// para servir tanto a um microfone de lapela forte como a uma gravação baixa.
pub fn silencios(ficheiro: &Path, duracao_ms: i64, minimo_ms: i64) -> Result<Vec<(i64, i64)>, String> {
    let limiar = volume_medio(ficheiro).map(|m| (m - 18.0).clamp(-60.0, -30.0)).unwrap_or(-40.0);
    let filtro = format!("silencedetect=n={limiar:.1}dB:d={:.2}", minimo_ms as f64 / 1000.0);
    let saida = ferramentas::comando("ffmpeg")
        .args(["-hide_banner", "-nostats", "-i"])
        .arg(ficheiro)
        .args(["-vn", "-af", &filtro, "-f", "null", "-"])
        .output()
        .map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    if !saida.status.success() {
        return Err(format!("o ffmpeg não conseguiu ler o som: {}", String::from_utf8_lossy(&saida.stderr).trim()));
    }
    Ok(interpretar_silencios(&String::from_utf8_lossy(&saida.stderr), duracao_ms))
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn le_o_silencedetect() {
        let t = "[silencedetect @ 0x1] silence_start: 0\n[silencedetect @ 0x1] silence_end: 1.25 | silence_duration: 1.25\n\
                 [silencedetect @ 0x1] silence_start: 3.5\n[silencedetect @ 0x1] silence_end: 4.75 | silence_duration: 1.25\n\
                 [silencedetect @ 0x1] silence_start: 9.2\n";
        assert_eq!(interpretar_silencios(t, 10_000), vec![(0, 1250), (3500, 4750), (9200, 10_000)]);
    }

    /// Com o ffmpeg do PATH: tom 1 s, silêncio 1,5 s, tom 1 s.
    #[test]
    fn encontra_o_silencio_num_som_gerado() {
        let pasta = std::env::temp_dir().join(format!("hn-audio-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let wav = pasta.join("t.wav");
        let ok = std::process::Command::new("ffmpeg")
            .args(["-v", "error", "-f", "lavfi", "-i", "sine=f=300:d=1", "-f", "lavfi", "-i", "anullsrc=r=16000:cl=mono:d=1.5",
                   "-f", "lavfi", "-i", "sine=f=300:d=1", "-filter_complex", "[0]aresample=16000[a];[2]aresample=16000[c];[a][1][c]concat=n=3:v=0:a=1"])
            .arg(&wav)
            .status();
        if !matches!(ok, Ok(s) if s.success()) {
            eprintln!("ffmpeg indisponível: teste ignorado");
            return;
        }
        let s = silencios(&wav, 3500, 700).unwrap();
        assert_eq!(s.len(), 1, "{s:?}");
        assert!((s[0].0 - 1000).abs() < 60 && (s[0].1 - 2500).abs() < 60, "{s:?}");
        std::fs::remove_dir_all(pasta).unwrap();
    }
}
