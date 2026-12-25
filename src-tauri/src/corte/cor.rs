//! S-Log3 → Rec.709 por uma LUT 3D gerada AQUI, a partir das fórmulas publicadas pela Sony
//! («Technical Summary for S-Gamut3.Cine/S-Log3 and S-Gamut3/S-Log3»). Não se distribui nenhuma LUT de terceiros,
//! por isso não há licença a cumprir. O ffmpeg aplica-a com o filtro `lut3d` (interpolação tetraédrica).
//!
//! Passos por cor:
//! 1. o ffmpeg dá RGB 0–1 a partir do vídeo em gama legal; volta-se ao código de 10 bits: CV = 64 + x·876;
//! 2. S-Log3 → luz linear (fórmula da Sony, 18% cinzento = CV 420);
//! 3. S-Gamut3(.Cine) → primárias Rec.709 (matriz 3×3 da Sony, em luz linear);
//! 4. ombro suave nas altas luzes (o log guarda ~6 stops acima do cinzento que o Rec.709 não cabe), sem mudar o tom (`nas_altas_luzes`);
//! 5. curva de transferência Rec.709 (BT.709 OETF): o cinzento 18% fica a ~41%.
//!
//! As matrizes calculam-se das primárias publicadas pela Sony (ver o teste `matrizes_batem_com_as_primarias`).
//! ⚠️ Falta comparar com um bruto real do Davi e com a LUT oficial da Sony («s709»/«LC-709»).
//! É a conversão técnica e NADA mais: nenhum filtro de estilo por omissão, porque a cor da unha tem de ser a real
//! (regra de edição; ver docs/regras-de-edicao.md). Qualquer «look» é uma escolha explícita, mais tarde, na Cor.

use std::fmt::Write as _;

/// Sobe quando a conversão do S-Log3 muda: é por aqui que se sabe que uma cópia do visor ou um bloco já exportado têm a cor de antes.
pub const VERSAO: &str = "2";

/// Um log de 8 bits marcado como gama completa chega do ffmpeg num formato antigo (`yuvj…`) em que, da versão 9 em
/// diante, `in_range=tv` já não manda: a imagem saía ~3 valores mais clara. Isto muda a etiqueta sem mexer nos códigos.
/// Põe-se antes do `scale` que lê o log; em 10 bits não faz falta (os formatos
/// de 10 estão na lista porque a cópia comprimida de um bruto de 8 bits tem 10). (Medido a 22/12/2026.)
pub fn codigos_do_log(bits: Option<u32>) -> &'static str {
    if bits == Some(8) { "zscale=rangein=limited:range=limited,format=yuv420p|yuv422p|yuv444p|yuv420p10le|yuv422p10le," } else { "" }
}

/// Etiquetas de cor do ficheiro, no fim do grafo de filtros. As opções `-color_primaries` e `-color_trc` do ffmpeg já não
/// chegam: na versão do instalador (9.1) o ficheiro saía só com a matriz e o resto «unknown», e o visor e os leitores
/// adivinhavam pelo tamanho (medido a 22/12/2026 num vídeo de 720×640: um encarnado 204,32,48 via-se 189,13,50).
pub const ETIQUETAS_709: &str = "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv";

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

/// O ombro nas altas luzes, sem mudar a cor de tom. Com a curva em cada canal sozinha, os três encostavam ao topo cada um na sua altura e a cor
/// fugia: uma pele com mais uma abertura de luz ia para amarelo, e um rosa vivo para lilás. Aqui o canal mais forte e o mais fraco levam a curva
/// e o do meio fica entre os dois como estava. Quanto mais luz, mais perto do branco (só o topo, com a cor toda, parecia plástico). Abaixo do
/// joelho não muda nada.
fn nas_altas_luzes(rgb: [f64; 3]) -> [f64; 3] {
    let v = rgb.map(|x| x.max(0.0));
    let (maior, menor) = (v[0].max(v[1]).max(v[2]), v[0].min(v[1]).min(v[2]));
    if maior - menor < 1e-12 {
        return v.map(ombro);
    }
    let (cima, baixo) = (ombro(maior), ombro(menor));
    v.map(|x| baixo + (cima - baixo) * (x - menor) / (maior - menor))
}

/// Uma cor RGB (0–1, do vídeo S-Log3) → RGB Rec.709 (0–1).
pub fn converter(rgb: [f64; 3], matriz: &[[f64; 3]; 3]) -> [f64; 3] {
    let lin = rgb.map(|x| slog3_para_linear(64.0 + x * 876.0));
    nas_altas_luzes(matriz.map(|l| l[0] * lin[0] + l[1] * lin[1] + l[2] * lin[2])).map(oetf_709)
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

// ── Ajuste de cor de um clip (ecrã Cor) ──
//
// Trabalha sobre o sinal Rec.709 já convertido, porque é o que o visor tem (as cópias leves). São dois passos, os mesmos
// que o visor faz com um filtro SVG (src/ecras/corte/corDoClip.ts): uma curva por canal e uma matriz de saturação.
// Mudar a conta aqui obriga a mudá-la lá; os dois lados testam os mesmos valores. As tabelas para o ffmpeg fazem-se em
// `imagem/tabelas.rs`, que junta a isto a cor profissional.

use crate::projecto::AjusteDeCor;

/// Pesos da luminância BT.709.
const LUMA: [f64; 3] = [0.2126, 0.7152, 0.0722];
/// 18% de cinzento em sinal Rec.709: o contraste roda à volta daqui.
const PIVO: f64 = 0.409_007_728_9;
/// Quanto a temperatura e a tinta mexem nos canais no extremo do cursor, em stops.
pub const TEMPERATURA_STOPS: f64 = 0.35;
pub const TINTA_STOPS: f64 = 0.25;
/// Onde a exposição para cima começa a comprimir, para o branco nunca estoirar.
const JOELHO_EXPOSICAO: f64 = 0.6;

pub fn linear_709(v: f64) -> f64 {
    if v < 0.081 {
        v / 4.5
    } else {
        ((v + 0.099) / 1.099).powf(1.0 / 0.45)
    }
}

/// Ganho de cada canal em luz linear: exposição, temperatura e tinta. Um cinzento mantém a luminância quando só se mexe na
/// temperatura ou na tinta.
pub fn ganhos(a: &AjusteDeCor) -> [f64; 3] {
    let t = a.temperatura / 100.0 * TEMPERATURA_STOPS;
    let g = [2f64.powf(t), 2f64.powf(-a.tinta / 100.0 * TINTA_STOPS), 2f64.powf(-t)];
    let luma: f64 = g.iter().zip(LUMA).map(|(g, l)| g * l).sum();
    g.map(|x| x * 2f64.powf(a.exposicao) / luma)
}

/// Luz linear vezes o ganho. Acima do joelho comprime para o branco ficar em 1 (com ganho ≤ 1 é só a multiplicação).
fn expor(l: f64, g: f64) -> f64 {
    let y = l * g;
    if g <= 1.0 || y <= JOELHO_EXPOSICAO {
        return y;
    }
    let (sobra, topo) = (y - JOELHO_EXPOSICAO, g - JOELHO_EXPOSICAO);
    JOELHO_EXPOSICAO + sobra / (1.0 + sobra * (1.0 / (1.0 - JOELHO_EXPOSICAO) - 1.0 / topo))
}

/// Curva em S à volta do cinzento médio: preto e branco ficam onde estão.
fn contrastar(v: f64, c: f64) -> f64 {
    if v <= PIVO {
        PIVO * (v / PIVO).powf(c)
    } else {
        1.0 - (1.0 - PIVO) * ((1.0 - v) / (1.0 - PIVO)).powf(c)
    }
}

/// A curva dos três canais, para um valor de sinal 0–1.
pub fn curva_do_ajuste(a: &AjusteDeCor, v: f64) -> [f64; 3] {
    ganhos(a).map(|g| contrastar(oetf_709(expor(linear_709(v.clamp(0.0, 1.0)), g)).clamp(0.0, 1.0), a.contraste))
}

/// Matriz da saturação (linhas = canal de saída), sobre o sinal.
pub fn matriz_da_saturacao(a: &AjusteDeCor) -> [[f64; 3]; 3] {
    let s = a.saturacao;
    std::array::from_fn(|i| std::array::from_fn(|j| (1.0 - s) * LUMA[j] + if i == j { s } else { 0.0 }))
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

    /// O tom (graus) de uma cor em luz linear.
    fn tom(c: [f64; 3]) -> f64 {
        let (a, b) = (c[0] - 0.5 * (c[1] + c[2]), 3f64.sqrt() / 2.0 * (c[1] - c[2]));
        b.atan2(a).to_degrees()
    }

    #[test]
    fn mais_luz_clareia_a_cor_sem_lhe_mudar_o_tom() {
        for cor in [[0.55, 0.32, 0.22], [0.85, 0.12, 0.45], [0.8, 0.3, 0.08], [0.3, 0.5, 0.9], [0.7, 0.05, 0.08]] {
            let mut vivas = vec![];
            for abertura in 0..=5 {
                let c = nas_altas_luzes(cor.map(|x: f64| x * 2f64.powi(abertura)));
                assert!(c.iter().all(|x| (0.0..=1.0).contains(x)), "{c:?}");
                let (maior, menor) = (c.iter().copied().fold(0.0, f64::max), c.iter().copied().fold(1.0, f64::min));
                let fuga = (tom(c) - tom(cor)).abs();
                // Já branco, não tem tom.
                assert!(maior - menor < 1e-6 || fuga.min(360.0 - fuga) < 0.01, "{cor:?} com {abertura} aberturas a mais fugiu {fuga:.1} graus: {c:?}");
                vivas.push((maior - menor) / maior);
            }
            // Vai para o branco, sempre: nunca fica uma luz com a cor toda.
            assert!(vivas.windows(2).all(|w| w[1] <= w[0] + 1e-9) && vivas[5] < 0.2, "{cor:?}: {vivas:?}");
        }
        // Até ao joelho a cor é a que foi filmada.
        let unha = [0.7, 0.05, 0.2];
        assert!(nas_altas_luzes(unha).iter().zip(unha).all(|(a, b)| (a - b).abs() < 1e-12));
    }

    #[test]
    fn cube_tem_o_tamanho_certo() {
        let s = lut_cube(Some("s-gamut3.cine"), 5);
        assert_eq!(s.lines().count(), 2 + 125);
        assert!(s.contains("LUT_3D_SIZE 5"));
    }

    fn aplicar(a: &AjusteDeCor, rgb: [f64; 3]) -> [f64; 3] {
        let c: [f64; 3] = std::array::from_fn(|i| curva_do_ajuste(a, rgb[i])[i]);
        matriz_da_saturacao(a).map(|l| (0..3).map(|j| l[j] * c[j]).sum::<f64>().clamp(0.0, 1.0))
    }

    #[test]
    fn ajuste_neutro_nao_muda_nada() {
        for i in 0..=255 {
            let v = i as f64 / 255.0;
            assert!(curva_do_ajuste(&AjusteDeCor::default(), v).iter().all(|x| (x - v).abs() < 1e-4), "{v}");
        }
        let m = matriz_da_saturacao(&AjusteDeCor::default());
        assert!((0..3).all(|i| (0..3).all(|j| (m[i][j] - if i == j { 1.0 } else { 0.0 }).abs() < 1e-12)));
    }

    /// Os mesmos valores estão em testes/cor.test.ts: o visor e a exportação têm de fazer a mesma conta.
    #[test]
    fn valores_iguais_aos_do_visor() {
        let a = AjusteDeCor { exposicao: 0.7, contraste: 1.2, temperatura: 40.0, tinta: -30.0, saturacao: 1.3 };
        let b = AjusteDeCor { exposicao: -1.0, contraste: 0.8, temperatura: -60.0, tinta: 20.0, saturacao: 0.6 };
        for (x, rgb, espera) in [
            (&a, [0.8, 0.35, 0.5], [1.0, 0.434_54, 0.640_59]),
            (&b, [0.8, 0.35, 0.5], [0.432_76, 0.283_62, 0.358_84]),
            (&a, [0.02, 0.5, 0.98], [0.0, 0.715_98, 1.0]),
        ] {
            let v = aplicar(x, rgb);
            assert!(v.iter().zip(espera).all(|(p, q): (&f64, f64)| (p - q).abs() < 2e-5), "{v:?} em vez de {espera:?}");
        }
    }

    #[test]
    fn cada_controlo_faz_o_que_diz() {
        let base = AjusteDeCor::default();
        let cinza = [0.45; 3];
        let luz = |c: [f64; 3]| c.iter().zip(LUMA).map(|(v, l)| linear_709(*v) * l).sum::<f64>();
        // +1 stop dobra a luz do cinzento médio; −1 corta-a a metade.
        assert!((luz(aplicar(&AjusteDeCor { exposicao: 1.0, ..base }, cinza)) / luz(cinza) - 2.0).abs() < 0.01);
        assert!((luz(aplicar(&AjusteDeCor { exposicao: -1.0, ..base }, cinza)) / luz(cinza) - 0.5).abs() < 0.01);
        // Mais quente: mais vermelho e menos azul, com a mesma luz. Tinta positiva: menos verde.
        let q = aplicar(&AjusteDeCor { temperatura: 60.0, ..base }, cinza);
        assert!(q[0] > q[1] && q[1] > q[2] && (luz(q) / luz(cinza) - 1.0).abs() < 0.01, "{q:?}");
        let m = aplicar(&AjusteDeCor { tinta: 60.0, ..base }, cinza);
        assert!(m[1] < m[0] && (m[0] - m[2]).abs() < 1e-9 && (luz(m) / luz(cinza) - 1.0).abs() < 0.01, "{m:?}");
        // Contraste: claros mais claros, escuros mais escuros, o cinzento médio no sítio.
        let c = AjusteDeCor { contraste: 1.4, ..base };
        assert!(aplicar(&c, [0.7; 3])[0] > 0.7 && aplicar(&c, [0.2; 3])[0] < 0.2 && (aplicar(&c, [PIVO; 3])[0] - PIVO).abs() < 1e-3);
        let pb = aplicar(&AjusteDeCor { saturacao: 0.0, ..base }, [0.8, 0.3, 0.5]);
        assert!((pb[0] - pb[1]).abs() < 1e-9 && (pb[1] - pb[2]).abs() < 1e-9);
        // Nos extremos: sempre a subir, e o branco e o preto não saem do sítio com exposição e contraste.
        for e in [-2.0, 2.0] {
            for k in [0.5, 1.5] {
                let x = AjusteDeCor { exposicao: e, contraste: k, temperatura: 100.0, tinta: -100.0, ..base };
                let v: Vec<f64> = (0..=1000).map(|i| curva_do_ajuste(&x, i as f64 / 1000.0)[0]).collect();
                assert!(v.windows(2).all(|w| w[1] >= w[0] - 1e-12) && v[0].abs() < 1e-9 && v[1000] <= 1.0);
            }
        }
        assert!((aplicar(&AjusteDeCor { exposicao: 2.0, ..base }, [1.0; 3])[0] - 1.0).abs() < 1e-6);
    }
}
