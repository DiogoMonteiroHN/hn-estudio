//! O que uma tabela de cor não faz, fotograma a fotograma, na exportação: nitidez, cantos e grão. O visor faz as mesmas
//! contas num programa da placa gráfica (`src/ecras/imagem/motor.ts`): **mudar aqui obriga a mudar lá**, e
//! `scripts/comparar-imagem` compara os dois ponto a ponto.
//!
//! O fotograma vem em RGB de 8 bits, um plano por canal (G, B, R: o `gbrp` do ffmpeg), já com a cor feita e no tamanho
//! do destino.

use crate::projecto::ImagemDoClip;

const LUMA: [f32; 3] = [0.2126, 0.7152, 0.0722];
/// Quanto do detalhe se soma com a nitidez a 100.
const NITIDEZ: f32 = 1.5;
/// Quanto os cantos perdem de luz a 100, e a distância ao centro (0–1, 1 = canto) onde começa.
const CANTOS: f32 = 0.75;
const CANTOS_DESDE: f32 = 0.35;
/// Desvio do grão a 100 nos meios-tons (parte da escala); nos pretos e nos brancos fica com `GRAO_NAS_PONTAS` disso.
const GRAO: f32 = 0.06;
const GRAO_NAS_PONTAS: f32 = 0.35;

/// Um trecho seguido de fotogramas com o mesmo acabamento.
#[derive(Debug, Clone, PartialEq)]
pub struct Trecho {
    pub imagens: usize,
    pub nitidez: f32,
    pub cantos: f32,
    pub grao: f32,
}

impl Trecho {
    pub fn novo(imagens: usize, i: Option<&ImagemDoClip>) -> Self {
        let de = |f: fn(&ImagemDoClip) -> f64| i.map_or(0.0, |i| f(i) as f32 / 100.0);
        Trecho { imagens, nitidez: de(|i| i.nitidez), cantos: de(|i| i.cantos), grao: de(|i| i.grao) }
    }

    fn vazio(&self) -> bool {
        self.nitidez <= 0.0 && self.cantos <= 0.0 && self.grao <= 0.0
    }
}

pub struct Motor {
    largura: usize,
    altura: usize,
    trechos: Vec<Trecho>,
    /// 0 no centro, 1 nos cantos; só um quarto da imagem seria preciso, mas assim lê-se a direito.
    escuro: Vec<f32>,
}

/// Espaço de trabalho de cada fio, para não pedir memória a cada fotograma.
#[derive(Default)]
pub struct Rascunho {
    luma: Vec<f32>,
    linhas: Vec<f32>,
    grao: [Vec<f32>; 2],
}

/// Ruído de um ponto, igual no visor: só contas de inteiros de 32 bits.
fn ruido(x: u32, y: u32, n: u32) -> f32 {
    let mut v = x.wrapping_mul(0x8da6_b343) ^ y.wrapping_mul(0xd816_3841) ^ n.wrapping_mul(0xcb1a_b31f);
    v = (v ^ (v >> 15)).wrapping_mul(0x2c1b_3c6d);
    v = (v ^ (v >> 12)).wrapping_mul(0x297a_2d39);
    ((v ^ (v >> 15)) >> 16) as f32 / 65535.0
}

impl Motor {
    pub fn novo(largura: usize, altura: usize, trechos: Vec<Trecho>) -> Self {
        let mut escuro = Vec::new();
        if trechos.iter().any(|t| t.cantos > 0.0) {
            escuro.reserve(largura * altura);
            for y in 0..altura {
                let v = ((y as f32 + 0.5) / altura as f32 - 0.5) * 2.0;
                for x in 0..largura {
                    let u = ((x as f32 + 0.5) / largura as f32 - 0.5) * 2.0;
                    let r = ((u * u + v * v) * 0.5).sqrt();
                    let t = ((r - CANTOS_DESDE) / (1.0 - CANTOS_DESDE)).clamp(0.0, 1.0);
                    escuro.push(t * t * (3.0 - 2.0 * t));
                }
            }
        }
        Motor { largura, altura, trechos, escuro }
    }

    pub fn bytes_por_imagem(&self) -> usize {
        self.largura * self.altura * 3
    }

    /// Trata o fotograma `n` (contado desde o início do vídeo). Fora dos trechos não mexe.
    pub fn tratar(&self, n: usize, imagem: &mut [u8], r: &mut Rascunho) {
        let mut inicio = 0;
        let Some(t) = self.trechos.iter().find(|t| {
            inicio += t.imagens;
            n < inicio
        }) else {
            return;
        };
        if t.vazio() {
            return;
        }
        let (l, a) = (self.largura, self.altura);
        let (g, resto) = imagem.split_at_mut(l * a);
        let (b, v) = resto.split_at_mut(l * a);
        if t.nitidez > 0.0 {
            r.luma.clear();
            r.luma.extend(v.iter().zip(&*g).zip(&*b).map(|((&v, &g), &b)| LUMA[0] * v as f32 + LUMA[1] * g as f32 + LUMA[2] * b as f32));
        }
        for y in 0..a {
            let k = y * l..(y + 1) * l;
            let (v, g, b) = (&mut v[k.clone()], &mut g[k.clone()], &mut b[k.clone()]);
            // O detalhe da linha: a luz menos a luz desfocada (binomial 5×5). Fora da imagem repete-se a borda.
            let detalhe = (t.nitidez > 0.0).then(|| {
                let linha = |d: isize| {
                    let y = (y as isize + d).clamp(0, a as isize - 1) as usize;
                    &r.luma[y * l..(y + 1) * l]
                };
                let (c0, c1, c2, c3, c4) = (linha(-2), linha(-1), linha(0), linha(1), linha(2));
                r.linhas.resize(2 * l, 0.0);
                let (coluna, saida) = r.linhas.split_at_mut(l);
                for x in 0..l {
                    coluna[x] = (c0[x] + c4[x] + 4.0 * (c1[x] + c3[x]) + 6.0 * c2[x]) / 16.0;
                }
                let em = |x: isize| coluna[x.clamp(0, l as isize - 1) as usize];
                let borra = |x: usize| {
                    let x = x as isize;
                    (em(x - 2) + em(x + 2) + 4.0 * (em(x - 1) + em(x + 1)) + 6.0 * em(x)) / 16.0
                };
                for x in (0..l.min(2)).chain(l.saturating_sub(2).max(2)..l) {
                    saida[x] = borra(x);
                }
                if l > 4 {
                    for (s, j) in saida[2..l - 2].iter_mut().zip(coluna.windows(5)) {
                        *s = (j[0] + j[4] + 4.0 * (j[1] + j[3]) + 6.0 * j[2]) / 16.0;
                    }
                }
                for (s, c) in saida.iter_mut().zip(c2) {
                    *s = (c - *s) * t.nitidez * NITIDEZ;
                }
                &*saida
            });
            let escuro = (t.cantos > 0.0).then(|| &self.escuro[k]);
            // O grão é a soma de quatro ruídos vizinhos (fica com ~2 píxeis, que a compressão não apaga logo).
            if t.grao > 0.0 {
                let fila = |y: usize, em: &mut Vec<f32>| {
                    em.clear();
                    em.extend((0..=l).map(|x| ruido(x as u32, y as u32, n as u32)));
                };
                if y == 0 {
                    fila(0, &mut r.grao[1]);
                }
                r.grao.swap(0, 1);
                let [_, depois] = &mut r.grao;
                fila(y + 1, depois);
            }
            for x in 0..l {
                let mut c = [v[x] as f32, g[x] as f32, b[x] as f32];
                if let Some(d) = detalhe {
                    c = c.map(|z| (z + d[x]).clamp(0.0, 255.0));
                }
                if let Some(e) = escuro {
                    let f = 1.0 - t.cantos * CANTOS * e[x];
                    c = c.map(|z| z * f);
                }
                if t.grao > 0.0 {
                    let luz = (LUMA[0] * c[0] + LUMA[1] * c[1] + LUMA[2] * c[2]) / 255.0;
                    let [p, q] = &r.grao;
                    let soma = (p[x] + p[x + 1] + q[x] + q[x + 1] - 2.0) * 3f32.sqrt();
                    let s = soma * t.grao * GRAO * 255.0 * (GRAO_NAS_PONTAS + (1.0 - GRAO_NAS_PONTAS) * 4.0 * luz * (1.0 - luz));
                    c = c.map(|z| z + s);
                }
                let [cv, cg, cb] = c.map(|z| (z + 0.5) as u8);
                (v[x], g[x], b[x]) = (cv, cg, cb);
            }
        }
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    fn tratar(t: Trecho, l: usize, a: usize, n: usize, imagem: &[u8]) -> Vec<u8> {
        let mut v = imagem.to_vec();
        Motor::novo(l, a, vec![t]).tratar(n, &mut v, &mut Rascunho::default());
        v
    }
    const NADA: Trecho = Trecho { imagens: 100, nitidez: 0.0, cantos: 0.0, grao: 0.0 };

    #[test]
    fn liso_fica_liso_e_a_nitidez_so_mexe_nos_contornos() {
        let (l, a) = (40, 30);
        let liso = vec![90u8; l * a * 3];
        assert_eq!(tratar(Trecho { nitidez: 1.0, ..NADA }, l, a, 0, &liso), liso);
        // Metade escura, metade clara: o contorno ganha contraste e longe dele nada muda.
        let mut degrau = vec![60u8; l * a * 3];
        degrau.iter_mut().enumerate().filter(|(i, _)| i % l >= l / 2).for_each(|(_, v)| *v = 180);
        let s = tratar(Trecho { nitidez: 1.0, ..NADA }, l, a, 0, &degrau);
        let meio = 15 * l;
        assert!(s[meio + 19] < 60 && s[meio + 20] > 180 && s[meio + 5] == 60 && s[meio + 35] == 180, "{:?}", &s[meio..meio + l]);
    }

    #[test]
    fn cantos_escurecem_e_o_centro_nao() {
        let (l, a) = (90, 160);
        let s = tratar(Trecho { cantos: 1.0, ..NADA }, l, a, 0, &vec![200u8; l * a * 3]);
        assert_eq!(s[80 * l + 45], 200);
        assert!((s[0] as f32 - 200.0 * 0.25).abs() < 4.0, "{}", s[0]);
    }

    #[test]
    fn grao_nao_muda_a_cor_media_e_e_sempre_o_mesmo() {
        let (l, a) = (200, 200);
        let liso: Vec<u8> = [120u8, 80, 160].iter().flat_map(|&v| vec![v; l * a]).collect();
        let t = Trecho { grao: 1.0, ..NADA };
        let s = tratar(t.clone(), l, a, 7, &liso);
        assert_eq!(s, tratar(t.clone(), l, a, 7, &liso));
        assert_ne!(s, tratar(t, l, a, 8, &liso));
        for (k, v) in [120.0, 80.0, 160.0].into_iter().enumerate() {
            let p = &s[k * l * a..(k + 1) * l * a];
            let media = p.iter().map(|&x| x as f64).sum::<f64>() / p.len() as f64;
            let desvio = (p.iter().map(|&x| (x as f64 - media).powi(2)).sum::<f64>() / p.len() as f64).sqrt();
            assert!((media - v).abs() < 0.4 && (8.0..18.0).contains(&desvio), "{media} {desvio}");
        }
    }

    #[test]
    fn cada_trecho_com_o_seu() {
        let m = Motor::novo(8, 8, vec![Trecho { imagens: 2, ..NADA }, Trecho { imagens: 3, cantos: 1.0, ..NADA }]);
        let muda = |n| {
            let mut v = vec![200u8; 8 * 8 * 3];
            m.tratar(n, &mut v, &mut Rascunho::default());
            v[0] != 200
        };
        assert_eq!([0, 1, 2, 4, 5].map(muda), [false, false, true, true, false]);
    }
}
