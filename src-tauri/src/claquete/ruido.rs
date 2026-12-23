//! Silêncio da sala: a regra de gravação pede 5 s de silêncio no início de cada bloco. Se o bruto começa assim,
//! esse trecho fica marcado como amostra de ruído, para o áudio o usar mais tarde a limpar o ruído de fundo.
//!
//! Usa o detector de silêncios da F1 (`corte::audio::silencios`: limiar = volume médio − 18 dB), não outro.

use std::path::Path;

use serde::{Deserialize, Serialize};

/// Trecho do bruto, em milissegundos (como o resto do projecto).
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub struct Trecho {
    pub inicio_ms: i64,
    pub fim_ms: i64,
}

/// O silêncio tem de começar no primeiro segundo e durar pelo menos isto.
const COMECO_MAXIMO_MS: i64 = 1_000;
const DURACAO_MINIMA_MS: i64 = 4_500;
/// Sem fim conhecido (o silêncio vai até ao fim do ficheiro), marca-se só o que se sabe que existe.
const SEM_FIM: i64 = i64::MAX / 4;

/// Escolhe a amostra entre os silêncios encontrados.
pub fn escolher(silencios: &[(i64, i64)]) -> Option<Trecho> {
    let &(i, f) = silencios.iter().find(|(i, f)| *i <= COMECO_MAXIMO_MS && f - i >= DURACAO_MINIMA_MS)?;
    let fim = if f >= SEM_FIM { i + DURACAO_MINIMA_MS } else { f };
    Some(Trecho { inicio_ms: i, fim_ms: fim })
}

/// O que se ouve: chega para o silêncio e o princípio da fala. Antes ouvia-se o bruto inteiro, duas vezes, e numa aula ou num
/// disco de rede isso era quase todo o tempo da importação.
const A_OUVIR_S: &str = "20";

/// Amostra de ruído no início do bruto, se houver. Erros do ffmpeg = sem amostra (não impede a importação).
pub fn amostra_de_ruido(bruto: &Path) -> Option<Trecho> {
    // Um bocado de som neste computador: o detector passa por ele duas vezes, o bruto só se lê uma.
    let som = std::env::temp_dir().join(format!("hn-sala-{}.wav", crate::projecto::novo_id()));
    let r = crate::corte::ferramentas::comando("ffmpeg")
        .args(["-v", "error", "-y", "-nostdin", "-t", A_OUVIR_S, "-i"])
        .arg(bruto)
        .args(["-vn", "-c:a", "pcm_s16le"])
        .arg(&som)
        .output();
    let s = match r {
        Ok(r) if r.status.success() => crate::corte::audio::silencios(&som, SEM_FIM, DURACAO_MINIMA_MS).ok(),
        _ => None,
    };
    let _ = std::fs::remove_file(&som);
    escolher(&s?)
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::process::Command;

    #[test]
    fn escolhe_so_o_silencio_do_inicio() {
        assert_eq!(escolher(&[(0, 5200), (9000, 15000)]), Some(Trecho { inicio_ms: 0, fim_ms: 5200 }));
        assert_eq!(escolher(&[(300, 6000)]), Some(Trecho { inicio_ms: 300, fim_ms: 6000 }));
        assert_eq!(escolher(&[(2000, 9000)]), None, "começa tarde demais");
        assert_eq!(escolher(&[(0, 3000)]), None, "curto demais");
        assert_eq!(escolher(&[(0, SEM_FIM)]), Some(Trecho { inicio_ms: 0, fim_ms: 4500 }), "ficheiro só de silêncio");
        assert_eq!(escolher(&[]), None);
    }

    /// Com o ffmpeg verdadeiro: 5,5 s de ruído baixo e depois «fala» (tom forte) → amostra; tom logo no início → nada.
    #[test]
    fn com_ffmpeg() {
        let ffmpeg = crate::corte::ferramentas::caminho("ffmpeg");
        if Command::new(&ffmpeg).arg("-version").output().is_err() {
            eprintln!("sem ffmpeg: teste saltado");
            return;
        }
        let pasta = std::env::temp_dir().join(format!("hn-ruido-{}", std::process::id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let com = pasta.join("com.wav");
        let sem = pasta.join("sem.wav");
        let feito = Command::new(&ffmpeg)
            .args(["-y", "-loglevel", "error", "-f", "lavfi", "-i", "anoisesrc=a=0.002:d=5.5:r=48000", "-f", "lavfi", "-i"])
            .arg("sine=f=220:d=3:r=48000,volume=0.5")
            .args(["-filter_complex", "[0:a][1:a]concat=n=2:v=0:a=1[a]", "-map", "[a]"])
            .arg(&com)
            .status()
            .unwrap();
        assert!(feito.success());
        let feito = Command::new(&ffmpeg)
            .args(["-y", "-loglevel", "error", "-f", "lavfi", "-i", "sine=f=220:d=6:r=48000,volume=0.5"])
            .arg(&sem)
            .status()
            .unwrap();
        assert!(feito.success());
        let a = amostra_de_ruido(&com).expect("tinha de achar o silêncio da sala");
        assert!(a.inicio_ms <= 100 && (5_300..=5_700).contains(&a.fim_ms), "{a:?}");
        assert_eq!(amostra_de_ruido(&sem), None);
        let _ = std::fs::remove_dir_all(pasta);
    }
}
