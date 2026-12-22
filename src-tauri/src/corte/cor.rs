//! S-Log3 → Rec.709 por uma LUT 3D gerada AQUI, a partir das fórmulas publicadas pela Sony
//! («Technical Summary for S-Gamut3.Cine/S-Log3 and S-Gamut3/S-Log3»). Não se distribui nenhuma LUT de terceiros,
//! por isso não há licença a cumprir. O ffmpeg aplica-a com o filtro `lut3d` (interpolação tetraédrica).
//!
//! Passos por cor:
//! 1. o ffmpeg dá RGB 0–1 a partir do vídeo em gama legal; volta-se ao código de 10 bits: CV = 64 + x·876;
//! 2. S-Log3 → luz linear (fórmula da Sony, 18% cinzento = CV 420);
//! 3. S-Gamut3(.Cine) → primárias Rec.709 (matriz 3×3 da Sony, em luz linear);
//! 4. ombro suave nas altas luzes (o log guarda ~6 stops acima do cinzento que o Rec.709 não cabe);
//! 5. curva de transferência Rec.709 (BT.709 OETF): o cinzento 18% fica a ~41%.
//!
//! As matrizes calculam-se das primárias publicadas pela Sony (ver o teste `matrizes_batem_com_as_primarias`).
//! ⚠️ Falta comparar com um bruto real do Davi e com a LUT oficial da Sony («s709»/«LC-709»).
//! É a conversão técnica e NADA mais: nenhum filtro de estilo por omissão, porque a cor da unha tem de ser a real
//! (regra de edição; ver docs/regras-de-edicao.md). Qualquer «look» é uma escolha explícita, mais tarde, na Cor.

use std::fmt::Write as _;

/// S-Log3 (código 10 bits) → reflexão linear (0,18 = cinzento médio).
pub fn slog3_para_linear(cv: f64) -> f64 {
    if cv >= 171.210_294_692_9 {
        10f64.powf((cv - 420.0) / 261.5) * (0.18 + 0.01) - 0.01
    } else {
        (cv - 95.0) * 0.011_25 / (171.210_294_692_9 - 95.0)
    }
}

/// S-Gamut3.Cine → Rec.709 (linear).
pub const SGAMUT3_CINE_PARA_709: [[f64; 3]; 3] = [
    [1.626_947_4, -0.540_138_5, -0.086_808_9],
    [-0.178_515_5, 1.417_940_9, -0.239_425_4],
    [-0.044_436_1, -0.195_919_9, 1.240_356_0],
];

/// S-Gamut3 → Rec.709 (linear).
pub const SGAMUT3_PARA_709: [[f64; 3]; 3] = [
    [1.877_915_1, -0.794_168_8, -0.083_746_4],
    [-0.176_807_0, 1.350_999_6, -0.174_192_6],
    [-0.026_201_1, -0.148_422_3, 1.174_623_4],
];

/// Ombro: até `joelho` fica igual; acima, comprime suavemente até 1,0 (nunca passa).
fn ombro(v: f64) -> f64 {
    const JOELHO: f64 = 0.75;
    if v <= JOELHO {
        v.max(0.0)
    } else {
        // Escala o que está acima do joelho: aproxima-se de 1 sem lá chegar; derivada contínua no joelho.
        let resto = 1.0 - JOELHO;
        JOELHO + resto * (1.0 - (-(v - JOELHO) / resto).exp())
    }
}

/// BT.709 OETF.
pub fn oetf_709(l: f64) -> f64 {
    let l = l.clamp(0.0, 1.0);
    if l < 0.018 {
        4.5 * l
    } else {
        1.099 * l.powf(0.45) - 0.099
    }
}

/// Uma cor RGB (0–1, do vídeo S-Log3) → RGB Rec.709 (0–1).
pub fn converter(rgb: [f64; 3], matriz: &[[f64; 3]; 3]) -> [f64; 3] {
    let lin = rgb.map(|x| slog3_para_linear(64.0 + x * 876.0));
    let mut out = [0.0; 3];
    for (i, linha) in matriz.iter().enumerate() {
        let v = linha[0] * lin[0] + linha[1] * lin[1] + linha[2] * lin[2];
        out[i] = oetf_709(ombro(v));
    }
    out
}

/// Ficheiro `.cube` (LUT 3D, `tamanho`³ pontos) para o filtro `lut3d` do ffmpeg.
pub fn lut_cube(gamut: Option<&str>, tamanho: usize) -> String {
    let matriz = if gamut == Some("s-gamut3") { &SGAMUT3_PARA_709 } else { &SGAMUT3_CINE_PARA_709 };
    let mut s = String::with_capacity(tamanho * tamanho * tamanho * 28);
    let _ = writeln!(s, "TITLE \"HN Estudio S-Log3 para Rec.709\"");
    let _ = writeln!(s, "LUT_3D_SIZE {tamanho}");
    let n = (tamanho - 1) as f64;
    // Ordem do .cube: o vermelho muda mais depressa.
    for b in 0..tamanho {
        for g in 0..tamanho {
            for r in 0..tamanho {
                let c = converter([r as f64 / n, g as f64 / n, b as f64 / n], matriz);
                let _ = writeln!(s, "{:.6} {:.6} {:.6}", c[0], c[1], c[2]);
            }
        }
    }
    s
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn cinzento_medio_fica_a_41_por_cento() {
        // 18% cinzento em S-Log3 = CV 420 → linear 0,18.
        assert!((slog3_para_linear(420.0) - 0.18).abs() < 1e-9);
        let x = (420.0 - 64.0) / 876.0;
        let c = converter([x, x, x], &SGAMUT3_CINE_PARA_709);
        // Cinzento continua cinzento (as linhas da matriz somam 1) e fica a ~41%.
        for v in c {
            assert!((v - 0.409).abs() < 0.01, "{c:?}");
        }
    }

    #[test]
    fn linhas_das_matrizes_somam_um() {
        for m in [SGAMUT3_CINE_PARA_709, SGAMUT3_PARA_709] {
            for l in m {
                assert!((l.iter().sum::<f64>() - 1.0).abs() < 1e-4, "{l:?}");
            }
        }
    }

    type M3 = [[f64; 3]; 3];

    fn inversa(m: M3) -> M3 {
        let c = |a: usize, b: usize, d: usize, e: usize| m[a][b] * m[d][e] - m[a][e] * m[d][b];
        let det = m[0][0] * c(1, 1, 2, 2) - m[0][1] * c(1, 0, 2, 2) + m[0][2] * c(1, 0, 2, 1);
        [
            [c(1, 1, 2, 2), -c(0, 1, 2, 2), c(0, 1, 1, 2)],
            [-c(1, 0, 2, 2), c(0, 0, 2, 2), -c(0, 0, 1, 2)],
            [c(1, 0, 2, 1), -c(0, 0, 2, 1), c(0, 0, 1, 1)],
        ]
        .map(|l| l.map(|v| v / det))
    }

    /// RGB linear → XYZ, a partir das primárias (x, y) e do branco D65.
    fn para_xyz(primarias: [(f64, f64); 3]) -> M3 {
        let xyz = |(x, y): (f64, f64)| [x / y, 1.0, (1.0 - x - y) / y];
        let p = primarias.map(xyz);
        let m: M3 = std::array::from_fn(|i| std::array::from_fn(|j| p[j][i]));
        let (inv, branco) = (inversa(m), xyz((0.3127, 0.3290)));
        let s: [f64; 3] = std::array::from_fn(|i| (0..3).map(|k| inv[i][k] * branco[k]).sum());
        std::array::from_fn(|i| std::array::from_fn(|j| m[i][j] * s[j]))
    }

    /// Uma matriz mal transcrita também pode ter linhas que somam 1 (já aconteceu com a do S-Gamut3): só as
    /// primárias publicadas provam que está certa.
    #[test]
    fn matrizes_batem_com_as_primarias() {
        let de_xyz = inversa(para_xyz([(0.64, 0.33), (0.30, 0.60), (0.15, 0.06)]));
        for (nome, primarias, matriz) in [
            ("S-Gamut3.Cine", [(0.766, 0.275), (0.225, 0.800), (0.089, -0.087)], SGAMUT3_CINE_PARA_709),
            ("S-Gamut3", [(0.730, 0.280), (0.140, 0.855), (0.100, -0.050)], SGAMUT3_PARA_709),
        ] {
            let xyz = para_xyz(primarias);
            for i in 0..3 {
                for j in 0..3 {
                    let certo: f64 = (0..3).map(|k| de_xyz[i][k] * xyz[k][j]).sum();
                    assert!((matriz[i][j] - certo).abs() < 1e-5, "{nome} [{i}][{j}]: {} em vez de {certo}", matriz[i][j]);
                }
            }
        }
    }

    #[test]
    fn continuidade_e_limites() {
        // A fórmula da Sony é contínua no ponto de mudança.
        let a = slog3_para_linear(171.210_294_692_9 - 1e-7);
        let b = slog3_para_linear(171.210_294_692_9);
        assert!((a - b).abs() < 1e-6);
        // Branco do log (CV 940) não rebenta: fica abaixo de 1 e acima de 0,95.
        let c = converter([1.0, 1.0, 1.0], &SGAMUT3_CINE_PARA_709);
        assert!(c.iter().all(|v| *v <= 1.0 && *v > 0.95), "{c:?}");
        // Preto fica preto.
        let p = converter([0.0, 0.0, 0.0], &SGAMUT3_CINE_PARA_709);
        assert!(p.iter().all(|v| *v < 0.02), "{p:?}");
    }

    #[test]
    fn cube_tem_o_tamanho_certo() {
        let s = lut_cube(Some("s-gamut3.cine"), 5);
        assert_eq!(s.lines().count(), 2 + 125);
        assert!(s.contains("LUT_3D_SIZE 5"));
    }
}
