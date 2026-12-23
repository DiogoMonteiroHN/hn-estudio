//! Onde um brilho fica natural: em cima de um reflexo que a câmara já apanhou. Um brilho sem luz por baixo parece um autocolante.

use std::path::Path;
use std::process::Stdio;

use crate::corte::ferramentas;

/// Lado menor da imagem em que se procura.
const LADO: f64 = 540.0;
/// A que distância do ponto tem de já não haver luz, para todos os lados: a borda de uma tampa branca ou a perna de uma letra só
/// caem para alguns.
const PERTO: f64 = 14.0;
/// Quão perto do mais claro da imagem tem de estar, e quanto tem de cair à volta (0 a 1).
const CLARO: f32 = 0.85;
const CAI: f32 = 0.25;

/// O reflexo mais marcado dentro de `caixa` (x, y, largura e altura, de 0 a 1), num fotograma RGB. `None` = não há nenhum.
fn achar(rgb: &[u8], (l, a): (usize, usize), caixa: [f64; 4]) -> Option<[f64; 2]> {
    // O canal mais fraco: só o que é claro em todos é reflexo, e não cor.
    let menor: Vec<u8> = rgb.chunks_exact(3).map(|p| p[0].min(p[1]).min(p[2])).collect();
    // Medido pelo que a imagem tem: um bruto em Log não chega ao branco.
    let mut conta = [0usize; 256];
    menor.iter().for_each(|v| conta[*v as usize] += 1);
    let em = |parte: f64| {
        let ate = (menor.len() as f64 * parte) as usize;
        let mut n = 0;
        conta.iter().position(|c| { n += c; n > ate }).unwrap_or(255) as f32
    };
    let (escuro, claro) = (em(0.02), em(0.9998));
    if claro - escuro < 30.0 {
        return None;
    }
    let media = |x: usize, y: usize, r: usize| {
        let mut s = 0u32;
        for j in y - r..=y + r {
            s += menor[j * l + x - r..=j * l + x + r].iter().map(|v| *v as u32).sum::<u32>();
        }
        ((s as f32 / ((2 * r + 1) * (2 * r + 1)) as f32 - escuro) / (claro - escuro)).clamp(0.0, 1.0)
    };
    let a_volta: [(f64, f64); 8] = std::array::from_fn(|k| (k as f64 * std::f64::consts::FRAC_PI_4).sin_cos());
    let borda = PERTO as usize + 4;
    let entre = |de: f64, lado: f64, n: usize| {
        let ate = ((de + lado).clamp(0.0, 1.0) * n as f64) as usize;
        (de.clamp(0.0, 1.0) * n as f64) as usize..ate
    };
    let mut melhor = (CAI, None);
    for y in entre(caixa[1], caixa[3], a).filter(|y| (borda..a.saturating_sub(borda)).contains(y)) {
        for x in entre(caixa[0], caixa[2], l).filter(|x| (borda..l.saturating_sub(borda)).contains(x)) {
            let aqui = media(x, y, 1);
            if aqui < CLARO {
                continue;
            }
            let volta = a_volta.iter().map(|(s, c)| media((x as f64 + c * PERTO).round() as usize, (y as f64 + s * PERTO).round() as usize, 2)).fold(0.0, f32::max);
            if aqui - volta > melhor.0 {
                melhor = (aqui - volta, Some([(x as f64 + 0.5) / l as f64, (y as f64 + 0.5) / a as f64]));
            }
        }
    }
    melhor.1
}

/// O mesmo, no fotograma do ficheiro em `ms`.
pub fn reflexo(ficheiro: &Path, medidas: (u32, u32), ms: i64, caixa: [f64; 4]) -> Result<Option<[f64; 2]>, String> {
    let (bl, ba) = (medidas.0.max(1) as f64, medidas.1.max(1) as f64);
    let k = LADO / bl.min(ba);
    let (l, a) = ((bl * k).round() as usize, (ba * k).round() as usize);
    let sai = ferramentas::comando("ffmpeg")
        .args(["-v", "error", "-ss", &format!("{:.3}", ms.max(0) as f64 / 1000.0), "-i"])
        .arg(ficheiro)
        .args(["-frames:v", "1", "-an", "-vf", &format!("scale={l}:{a}:flags=area"), "-pix_fmt", "rgb24", "-f", "rawvideo", "-"])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    if sai.stdout.len() != l * a * 3 {
        return Err("não consegui ler este plano".into());
    }
    Ok(achar(&sai.stdout, (l, a), caixa))
}

#[cfg(test)]
mod testes {
    use super::*;

    const TUDO: [f64; 4] = [0.0, 0.0, 1.0, 1.0];
    /// Um fundo rosa com o que `mais` puser em cima.
    fn cena(mais: impl Fn(f64, f64) -> Option<[u8; 3]>) -> Vec<u8> {
        (0..300 * 200).flat_map(|i| {
            let (x, y) = ((i % 300) as f64, (i / 300) as f64);
            mais(x, y).unwrap_or([210, 110 + (y / 5.0) as u8, 160])
        }).collect()
    }
    fn onde(v: &[u8], caixa: [f64; 4]) -> Option<(i32, i32)> {
        achar(v, (300, 200), caixa).map(|[x, y]| ((x * 300.0) as i32, (y * 200.0) as i32))
    }

    #[test]
    fn acha_o_reflexo_e_nao_a_tampa_nem_a_letra() {
        let tampa = |x: f64, y: f64| (x - 90.0).hypot(y - 100.0) < 50.0;
        let letra = |x: f64, y: f64| (200.0..206.0).contains(&x) && (40.0..160.0).contains(&y);
        let sem = cena(|x, y| (tampa(x, y) || letra(x, y)).then_some([245; 3]));
        assert_eq!(onde(&sem, TUDO), None);
        let ponto = |x: f64, y: f64| (x - 250.0).hypot(y - 60.0) < 4.0;
        let com = cena(|x, y| (tampa(x, y) || letra(x, y) || ponto(x, y)).then_some([245; 3]));
        let (x, y) = onde(&com, TUDO).unwrap();
        assert!((x - 250).abs() < 4 && (y - 60).abs() < 4, "{x} {y}");
        // Só dentro da caixa pedida.
        assert_eq!(onde(&com, [0.0, 0.0, 0.7, 1.0]), None);
    }

    #[test]
    fn um_bruto_em_log_conta_pelo_mais_claro_que_tem_e_uma_parede_lisa_nao_tem_nada() {
        let ponto = |x: f64, y: f64| (x - 150.0).hypot(y - 100.0) < 4.0;
        let log: Vec<u8> = cena(|x, y| ponto(x, y).then_some([255; 3])).iter().map(|v| 60 + v / 3).collect();
        assert!(onde(&log, TUDO).is_some());
        assert_eq!(onde(&cena(|_, _| None), TUDO), None);
    }
}
