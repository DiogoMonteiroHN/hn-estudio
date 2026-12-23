//! A luz de cena do acabamento «Publicidade»: o produto fica com a luz toda, o que está à volta cai para escuro, e uma faixa de luz
//! larga e suave atravessa o plano devagar, como quando se anda com um candeeiro à frente dele.
//!
//! **A cor do produto não muda.** Dentro da oval os três canais multiplicam-se pelo mesmo número, e nenhum queima antes dos outros (as
//! contas de `luz.rs`). Só cá fora, a cair, a cor que lá está fica mais viva e um pouco mais fria: um fundo rosa claro cai para bordeaux
//! e não para castanho.
//!
//! O produto é o que `produto` encontra: o que não é da cor do fundo, ou tem desenho. Vale para um frasco, para seis e para um pormenor.
//!
//! As contas de `aplicar` estão também no programa do visor (`FORMA`, em `motor.ts`): mudar aqui obriga a mudar lá.

use std::path::Path;

use super::efeitos::Plana;
use crate::corte::ferramentas;

/// Onde a luz começa a cair e onde já caiu toda, em raios da oval.
const CAI: (f32, f32) = (0.85, 1.85);
/// Quanto se perde de luz onde já caiu, até onde sobe a saturação do que lá está, e quanto o azul se chega ao canal mais forte.
const ESCURO: f32 = 0.68;
const VIVO: f32 = 0.70;
const FRIO: f32 = 0.28;
/// Entre estas saturações é que um fundo passa a ter cor que se aviva: um cinzento fica cinzento, e o ruído dele não ganha manchas.
const TEM_COR: (f32, f32) = (0.03, 0.12);
/// A faixa: quanto soma no meio dela, quanto falta fora, a largura (em larguras do vídeo) e quanto se inclina.
const FAIXA: f32 = 0.30;
const SEM_FAIXA: f32 = 0.06;
const LARGURA_DA_FAIXA: f32 = 0.28;
const INCLINADA: f32 = 0.35;
/// Folga da oval à volta do produto, e entre que medidas fica (partes do quadro, meia largura e meia altura).
const FOLGA: f64 = 1.12;
const RAIOS: [(f64, f64); 2] = [(0.40, 0.62), (0.26, 0.47)];

/// A luz de cena num fotograma.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct CenaNoQuadro {
    /// Do píxel do vídeo para a oval: o centro é (0, 0) e o contorno está à distância 1.
    pub m: Plana,
    /// 0 a 1.
    pub forca: f32,
    /// Por onde vai a faixa, em larguras do vídeo.
    pub onde: f32,
    /// Quanto já acendeu: no princípio do vídeo a luz sobe do preto.
    pub acesa: f32,
}

/// Onde se supõe o produto quando não se mediu.
pub const NO_MEIO: [f64; 4] = [0.2, 0.25, 0.6, 0.5];
/// Quanto demora a luz a acender no princípio do vídeo.
const ACENDE_MS: f64 = 700.0;

/// `centro` e `meias` do produto, em píxeis do quadro sem câmara; `base` leva do vídeo para esse quadro. `quando`: em que
/// parte do plano (0 a 1) e em que instante do vídeo, em ms.
pub fn no_quadro(forca: f64, (centro, meias): ((f64, f64), (f64, f64)), base: Option<Plana>, (u, ms): (f64, f64), (w, h): (f64, f64)) -> CenaNoQuadro {
    let rx = (meias.0 * FOLGA).clamp(RAIOS[0].0 * w, RAIOS[0].1 * w);
    let ry = (meias.1 * FOLGA).clamp(RAIOS[1].0 * h, RAIOS[1].1 * h);
    let b = base.unwrap_or([1.0, 0.0, 0.0, 0.0, 1.0, 0.0]).map(f64::from);
    let m = [b[0] / rx, b[1] / rx, (b[2] - centro.0) / rx, b[3] / ry, b[4] / ry, (b[5] - centro.1) / ry].map(|v| v as f32);
    // Entra de um lado e sai do outro, com folga: nunca se vê nascer nem morrer.
    let (de, ate) = (-0.46, 1.0 + 0.35 * h / w + 0.3);
    let forca = (forca / 100.0).clamp(0.0, 1.0);
    let q = (ms / ACENDE_MS).clamp(0.0, 1.0);
    CenaNoQuadro { m, forca: forca as f32, onde: (de + (ate - de) * u.clamp(-0.1, 1.1)) as f32, acesa: (1.0 - forca * (1.0 - q * q * (3.0 - 2.0 * q))) as f32 }
}

/// Um ponto, de 0 a 1. `dentro` é 1 no produto; `faixa`, quanto apanha dela.
fn ponto(c: [f32; 3], dentro: f32, faixa: f32, forca: f32) -> [f32; 3] {
    let maior = c[0].max(c[1]).max(c[2]);
    if maior <= 0.0 {
        return c;
    }
    let fora = (1.0 - dentro) * forca;
    let luz = 1.0 - ESCURO * fora;
    let s = 1.0 - c[0].min(c[1]).min(c[2]) / maior;
    let t = ((s - TEM_COR.0) / (TEM_COR.1 - TEM_COR.0)).clamp(0.0, 1.0);
    let viva = s + (s.max(VIVO) - s) * t * t * (3.0 - 2.0 * t);
    let mais = 1.0 + (viva / s.max(1e-3) - 1.0) * fora;
    let mut c = c.map(|v| maior - (maior - v) * mais);
    c[2] += (maior - c[2]) * FRIO * fora;
    let c = c.map(|v| v * luz);
    let g = (FAIXA * faixa - SEM_FAIXA) * forca;
    let maior = maior * luz;
    let k = if g > 0.0 { ((1.0 + g) / (1.0 + g * maior)).min(1.0 / maior.max(1e-4)) } else { 1.0 + g };
    c.map(|v| v * k)
}

/// Põe a luz num fotograma `gbrp`.
pub fn aplicar(imagem: &mut [u8], l: usize, a: usize, z: &CenaNoQuadro) {
    let (g, resto) = imagem.split_at_mut(l * a);
    let (b, r) = resto.split_at_mut(l * a);
    let linhas = r.chunks_exact_mut(l).zip(g.chunks_exact_mut(l)).zip(b.chunks_exact_mut(l));
    for (y, ((r, g), b)) in linhas.enumerate() {
        let py = y as f32 + 0.5;
        for x in 0..l {
            let px = x as f32 + 0.5;
            let (u, v) = (z.m[0] * px + z.m[1] * py + z.m[2], z.m[3] * px + z.m[4] * py + z.m[5]);
            let q = (((u * u + v * v).sqrt() - CAI.0) / (CAI.1 - CAI.0)).clamp(0.0, 1.0);
            let longe = ((px + INCLINADA * py) / l as f32 - z.onde) / LARGURA_DA_FAIXA;
            let c = ponto([r[x], g[x], b[x]].map(|v| v as f32 / 255.0), 1.0 - q * q * (3.0 - 2.0 * q), (-longe * longe).exp(), z.forca);
            [r[x], g[x], b[x]] = c.map(|v| (v * z.acesa * 255.0 + 0.5) as u8);
        }
    }
}

// ───────────────────────── Onde está o produto ─────────────────────────

/// A imagem em que se procura.
const PEQUENA: (usize, usize) = (90, 160);
/// Que parte da imagem, a contar da borda, conta como fundo.
const BORDA: (usize, usize) = (4, 14);
/// Que parte do que se encontrou pode ficar fora da caixa, de cada lado: um reflexo perdido não a estica.
const PERDIDO: f32 = 0.03;

/// Verde-vermelho e azul-amarelo, sem a luz: o fundo é o mesmo à sombra e ao sol.
fn cor(c: &[u8]) -> [f32; 2] {
    let [r, g, b] = [c[0], c[1], c[2]].map(|v| crate::corte::cor::linear_709(v as f64 / 255.0));
    let f = |t: f64| if t > 0.008856 { t.cbrt() } else { 7.787 * t + 16.0 / 116.0 };
    let (x, y, z) = (f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), f(0.2126 * r + 0.7152 * g + 0.0722 * b), f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089));
    [500.0 * (x - y), 200.0 * (y - z)].map(|v| v as f32)
}

/// A caixa do que não é fundo num fotograma RGB pequeno: x e y do canto, largura e altura, de 0 a 1. `None` se não se distingue nada.
fn caixa(rgb: &[u8], (l, a): (usize, usize)) -> Option<[f64; 4]> {
    let cores: Vec<[f32; 2]> = rgb.chunks_exact(3).map(cor).collect();
    let na_borda = |k: usize| { let (x, y) = (k % l, k / l); x < BORDA.0 || x >= l - BORDA.0 || y < BORDA.1 || y >= a - BORDA.1 };
    let fundo: [f32; 2] = std::array::from_fn(|c| {
        let mut v: Vec<f32> = (0..l * a).filter(|&k| na_borda(k)).map(|k| cores[k][c]).collect();
        let meio = v.len() / 2;
        *v.select_nth_unstable_by(meio, f32::total_cmp).1
    });
    let luz: Vec<f32> = rgb.chunks_exact(3).map(|c| (0.2126 * c[0] as f32 + 0.7152 * c[1] as f32 + 0.0722 * c[2] as f32) / 255.0).collect();
    let em = |x: isize, y: isize| luz[y.clamp(0, a as isize - 1) as usize * l + x.clamp(0, l as isize - 1) as usize];
    let ha: Vec<f32> = (0..l * a)
        .map(|k| {
            let (x, y) = ((k % l) as isize, (k / l) as isize);
            let anda = |dx: isize, dy: isize| (-1..=1).map(|s: isize| (2 - s.abs()) as f32 * (em(x + dx + s * dy, y + dy + s * dx) - em(x - dx + s * dy, y - dy + s * dx))).sum::<f32>().abs();
            let desenho = anda(1, 0) + anda(0, 1);
            let outra = (cores[k][0] - fundo[0]).hypot(cores[k][1] - fundo[1]);
            ((outra - 5.0) / 12.0).clamp(0.0, 1.0) + ((desenho - 0.10) / 0.35).clamp(0.0, 1.0)
        })
        .collect();
    // Um ponto sozinho é pó ou um brilho: conta com os vizinhos.
    let junto = |k: usize| {
        let (x, y) = ((k % l) as isize, (k / l) as isize);
        let v = (-1..=1).flat_map(|j| (-1..=1).map(move |i| (x + i, y + j))).filter(|&(x, y)| x >= 0 && y >= 0 && x < l as isize && y < a as isize);
        let (s, n) = v.fold((0.0, 0.0), |(s, n), (x, y)| (s + ha[y as usize * l + x as usize], n + 1.0));
        let m = s / n;
        if m < 0.18 { 0.0 } else { m }
    };
    let (mut nas_colunas, mut nas_linhas) = (vec![0.0f32; l], vec![0.0f32; a]);
    for k in 0..l * a {
        let q = junto(k);
        nas_colunas[k % l] += q;
        nas_linhas[k / l] += q;
    }
    let total: f32 = nas_linhas.iter().sum();
    if total < 0.02 * (l * a) as f32 {
        return None;
    }
    let entre = |v: &[f32]| {
        let ate = |v: &mut dyn Iterator<Item = &f32>| { let mut s = 0.0; v.take_while(|x| { s += **x; s <= total * PERDIDO }).count() };
        (ate(&mut v.iter()) as f64 / v.len() as f64, 1.0 - ate(&mut v.iter().rev()) as f64 / v.len() as f64)
    };
    let ((x0, x1), (y0, y1)) = (entre(&nas_colunas), entre(&nas_linhas));
    Some([x0, y0, x1 - x0, y1 - y0])
}

/// A caixa do produto neste trecho do bruto (x, y, largura e altura, de 0 a 1 no fotograma): a do meio de três instantes.
pub fn produto(video: &Path, de_ms: i64, ate_ms: i64, de_pe: bool) -> Result<Option<[f64; 4]>, String> {
    let (l, a) = if de_pe { PEQUENA } else { (PEQUENA.1, PEQUENA.0) };
    let mut caixas = Vec::new();
    for n in 0..3 {
        let ms = de_ms as f64 + (ate_ms - de_ms) as f64 * (n as f64 + 0.5) / 3.0;
        let o = ferramentas::comando("ffmpeg")
            .args(["-v", "error", "-ss", &format!("{:.3}", ms.max(0.0) / 1000.0), "-i"])
            .arg(video)
            .args(["-an", "-frames:v", "1", "-vf", &format!("scale={l}:{a}:flags=area:in_color_matrix=bt709:in_range=tv:out_range=pc,format=gbrp,format=rgb24"), "-f", "rawvideo", "-"])
            .output()
            .map_err(|e| format!("não consegui ver o plano: {e}"))?;
        if o.stdout.len() == l * a * 3 {
            caixas.extend(caixa(&o.stdout, (l, a)));
        }
    }
    if caixas.is_empty() {
        return Ok(None);
    }
    Ok(Some(std::array::from_fn(|k| {
        let mut v: Vec<f64> = caixas.iter().map(|c| c[k]).collect();
        v.sort_unstable_by(f64::total_cmp);
        v[v.len() / 2]
    })))
}

#[cfg(test)]
mod testes {
    use super::*;

    fn quadro(forca: f64, u: f64) -> CenaNoQuadro {
        no_quadro(forca, ((540.0, 960.0), (400.0, 500.0)), None, (u, 5000.0), (1080.0, 1920.0))
    }

    /// O tom é a proporção entre os canais: dentro da oval fica igual, com a faixa em cima ou longe.
    #[test]
    fn no_produto_a_cor_e_a_mesma_e_nada_queima() {
        for c in [[0.9, 0.05, 0.3], [0.98, 0.7, 0.75], [0.3, 0.02, 0.1], [0.2, 0.5, 0.9], [1.0, 1.0, 1.0], [0.0, 0.0, 0.0]] {
            for faixa in [0.0, 0.4, 1.0] {
                let s = ponto(c, 1.0, faixa, 1.0);
                let (m, n) = (c.iter().fold(0f32, |a, &b| a.max(b)), s.iter().fold(0f32, |a, &b| a.max(b)));
                assert!(n <= 1.0 + 1e-6, "{s:?} queimou");
                assert!(c.iter().zip(s).all(|(a, b)| m == 0.0 || (a / m - b / n).abs() < 1e-5), "{c:?} → {s:?}");
                assert!(m == 0.0 || (n / m > 0.93 && n / m < 1.3), "{c:?} → {s:?}");
            }
        }
    }

    #[test]
    fn a_volta_cai_para_escuro_no_tom_que_la_esta() {
        // Um fundo rosa claro cai para bordeaux: muito mais escuro, mais vivo e com o azul acima do verde.
        let c = ponto([0.88, 0.70, 0.72], 0.0, 0.0, 1.0);
        assert!(c[0] < 0.29 && c[1] / c[0] < 0.40 && c[2] > c[1] * 1.2, "{c:?}");
        // Um fundo cinzento não ganha cor que se note, e a zero nada muda.
        let c = ponto([0.6; 3], 0.0, 0.0, 1.0);
        assert!(c[0] == c[1] && c[2] == c[0], "{c:?}");
        assert_eq!(ponto([0.88, 0.70, 0.72], 0.0, 1.0, 0.0), [0.88, 0.70, 0.72]);
    }

    #[test]
    fn a_faixa_atravessa_e_a_oval_vai_com_a_camara() {
        let (l, a) = (108, 192);
        let em = |u: f64, x: usize| {
            let mut f = vec![140u8; l * a * 3];
            aplicar(&mut f, l, a, &no_quadro(100.0, ((54.0, 96.0), (40.0, 50.0)), None, (u, 5000.0), (108.0, 192.0)));
            f[96 * l + x]
        };
        assert!(em(0.4, 30) > em(0.4, 78) && em(0.65, 78) > em(0.65, 30), "vai da esquerda para a direita");
        // Com a câmara a 2×, o meio da oval continua no produto, e a oval tem o dobro do tamanho.
        let parada = quadro(100.0, 0.5);
        let perto = no_quadro(100.0, ((540.0, 960.0), (400.0, 500.0)), Some([0.5, 0.0, 270.0, 0.0, 0.5, 480.0]), (0.5, 5000.0), (1080.0, 1920.0));
        let onde = |z: &CenaNoQuadro, x: f32, y: f32| (z.m[0] * x + z.m[2], z.m[4] * y + z.m[5]);
        assert!(onde(&perto, 540.0, 960.0).0.abs() < 1e-4 && onde(&perto, 540.0, 960.0).1.abs() < 1e-4);
        assert!((perto.m[0] * 2.0 - parada.m[0]).abs() < 1e-6);
    }

    #[test]
    fn encontra_o_produto_pelo_que_nao_e_fundo() {
        let (l, a) = PEQUENA;
        // Fundo rosa com a luz a cair para um lado, e uma caixa branca com desenho entre 20–70 e 60–120.
        let cena = |com: bool| -> Vec<u8> {
            (0..l * a)
                .flat_map(|k| {
                    let (x, y) = (k % l, k / l);
                    let luz = 0.75 + 0.25 * x as f64 / l as f64;
                    let c = if com && (20..70).contains(&x) && (60..120).contains(&y) { if (x / 5 + y / 5) % 3 == 0 { [200, 90, 130] } else { [235, 236, 238] } } else { [232, 180, 190] };
                    c.map(|v| (v as f64 * luz) as u8)
                })
                .collect()
        };
        let c = caixa(&cena(true), PEQUENA).unwrap();
        for (v, certo) in c.iter().zip([20.0 / 90.0, 60.0 / 160.0, 50.0 / 90.0, 60.0 / 160.0]) {
            assert!((v - certo).abs() < 0.05, "{c:?}");
        }
        assert_eq!(caixa(&cena(false), PEQUENA), None);
    }
}
