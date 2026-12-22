//! O halo e a profundidade do acabamento do vídeo todo, já com a imagem feita e antes do grão. O visor faz as mesmas
//! contas (`GRELHA`, `BORRA` e `FIM` em `src/ecras/imagem/motor.ts`): **mudar aqui obriga a mudar lá**.
//!
//! - **Halo:** à volta do que está quase branco passa um pouco de luz quente, como na película.
//! - **Profundidade:** o que já é mais escuro do que está à volta escurece mais um pouco: o que interessa sai do fundo.
//!
//! **O verniz e a pele não mudam:** só se mexe em pontos quase sem cor (`livre`). Um verniz branco, preto ou cinzento não
//! se distingue do fundo, e por isso as forças são pequenas (ver os testes).

const LUMA: [f32; 3] = [0.2126, 0.7152, 0.0722];
/// A partir de que luz (0–1) um ponto espalha halo.
const BRANCO: f32 = 0.78;
/// A cor do halo e quanto soma a 100.
const HALO: [f32; 3] = [0.48, 0.36, 0.29];
/// Quanto a profundidade escurece a 100, por cada parte de luz a menos do que à volta, e até que diferença conta.
const PROFUNDIDADE: f32 = 0.6;
const DIFERENCA: f32 = 0.25;
/// Quanta cor (0–1) um ponto pode ter para o acabamento lhe tocar por inteiro, e a partir de quanta não lhe toca.
const COR: (f32, f32) = (0.06, 0.115);
/// Até onde se mistura, em quadrados da grelha, e o desvio da luz à volta e o do halo.
const RAIO: isize = 14;
const DESVIOS: (f32, f32) = (6.0, 2.6);

#[derive(Default)]
pub struct Grelha {
    /// Por quadrado: a luz média e quanto há de quase branco.
    v: Vec<[f32; 2]>,
    outra: Vec<[f32; 2]>,
    linha: Vec<[f32; 2]>,
}

/// O lado de cada quadrado da grelha: 8 píxeis em 1080.
fn lado(l: usize, a: usize) -> usize {
    2 * ((l.min(a) as f32 / 270.0).round() as usize).max(1)
}

/// Quanto o acabamento pode mexer neste ponto: 1 num cinzento, 0 em tudo o que tem cor.
fn livre(c: [f32; 3]) -> f32 {
    let (max, min) = (c[0].max(c[1]).max(c[2]), c[0].min(c[1]).min(c[2]));
    let t = (((max - min) / (max + 0.4) - COR.0) / (COR.1 - COR.0)).clamp(0.0, 1.0);
    1.0 - t * t * (3.0 - 2.0 * t)
}

fn pesos(desvio: f32) -> Vec<f32> {
    let p: Vec<f32> = (-RAIO..=RAIO).map(|k| (-(k * k) as f32 / (2.0 * desvio * desvio)).exp()).collect();
    let soma: f32 = p.iter().sum();
    p.iter().map(|x| x / soma).collect()
}

/// `imagem` em planos G, B, R. `halo` e `profundidade` de 0 a 1.
pub fn aplicar(imagem: &mut [u8], l: usize, a: usize, halo: f32, profundidade: f32, r: &mut Grelha) {
    let lado = lado(l, a);
    let (gl, ga) = (l.div_ceil(lado), a.div_ceil(lado));
    let (g, resto) = imagem.split_at_mut(l * a);
    let (b, v) = resto.split_at_mut(l * a);

    // Cada quadrado é a média de grupos de 2×2 píxeis: é o que a placa gráfica lê de uma vez.
    let grupos = lado / 2;
    r.v.clear();
    for gy in 0..ga {
        for gx in 0..gl {
            let mut soma = [0.0f32; 2];
            for y in 0..grupos {
                let y0 = (gy * lado + 2 * y).min(a - 1) * l;
                let y1 = (gy * lado + 2 * y + 1).min(a - 1) * l;
                for x in 0..grupos {
                    let x0 = (gx * lado + 2 * x).min(l - 1);
                    let x1 = (gx * lado + 2 * x + 1).min(l - 1);
                    let media = |c: &[u8]| (c[y0 + x0] as u32 + c[y0 + x1] as u32 + c[y1 + x0] as u32 + c[y1 + x1] as u32) as f32 / 1020.0;
                    let luz = LUMA[0] * media(v) + LUMA[1] * media(g) + LUMA[2] * media(b);
                    soma[0] += luz;
                    soma[1] += ((luz - BRANCO) / (1.0 - BRANCO)).clamp(0.0, 1.0);
                }
            }
            r.v.push(soma.map(|s| s / (grupos * grupos) as f32));
        }
    }

    // Mistura-se cada quadrado com os vizinhos, primeiro ao longo das linhas e depois das colunas.
    let (pl, ph) = (pesos(DESVIOS.0), pesos(DESVIOS.1));
    let misturar = |de: &[[f32; 2]], para: &mut Vec<[f32; 2]>, vizinho: &dyn Fn(isize, isize, isize) -> usize| {
        para.clear();
        for y in 0..ga as isize {
            for x in 0..gl as isize {
                let mut s = [0.0f32; 2];
                for k in 0..pl.len() {
                    let q = de[vizinho(x, y, k as isize - RAIO)];
                    s[0] += q[0] * pl[k];
                    s[1] += q[1] * ph[k];
                }
                para.push(s);
            }
        }
    };
    misturar(&r.v, &mut r.outra, &|x, y, k| y as usize * gl + (x + k).clamp(0, gl as isize - 1) as usize);
    misturar(&r.outra, &mut r.v, &|x, y, k| (y + k).clamp(0, ga as isize - 1) as usize * gl + x as usize);

    // Entre que dois quadrados cai cada ponto, e quanto vale o segundo.
    let onde = |p: usize, n: usize| {
        let u = ((p as f32 + 0.5) / lado as f32 - 0.5).clamp(0.0, (n - 1) as f32);
        (u as usize, (u as usize + 1).min(n - 1), u.fract())
    };
    let colunas: Vec<_> = (0..l).map(|x| onde(x, gl)).collect();
    for y in 0..a {
        let (j0, j1, f) = onde(y, ga);
        r.linha.clear();
        r.linha.extend((0..gl).map(|x| std::array::from_fn(|c| r.v[j0 * gl + x][c] + (r.v[j1 * gl + x][c] - r.v[j0 * gl + x][c]) * f)));
        let k = y * l..(y + 1) * l;
        for (((v, g), b), &(i0, i1, f)) in v[k.clone()].iter_mut().zip(&mut g[k.clone()]).zip(&mut b[k]).zip(&colunas) {
            let c = [*v, *g, *b].map(|z| z as f32 / 255.0);
            let q = livre(c);
            if q <= 0.0 {
                continue;
            }
            let [volta, branco]: [f32; 2] = std::array::from_fn(|c| r.linha[i0][c] + (r.linha[i1][c] - r.linha[i0][c]) * f);
            let luz = LUMA[0] * c[0] + LUMA[1] * c[1] + LUMA[2] * c[2];
            let escuro = 1.0 - profundidade * PROFUNDIDADE * (volta - luz).clamp(0.0, DIFERENCA) * q;
            let soma = halo * branco * (1.0 - luz) * q;
            [*v, *g, *b] = std::array::from_fn(|k| ((c[k] * escuro + HALO[k] * soma) * 255.0 + 0.5) as u8);
        }
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    const L: usize = 270;
    const A: usize = 480;

    /// Fundo de uma cor, um quadrado de outra e um brilho branco no meio dele.
    fn cena(fundo: [u8; 3], quadrado: [u8; 3]) -> Vec<u8> {
        let em = |x: usize, y: usize| {
            if (125..145).contains(&x) && (230..250).contains(&y) { [252; 3] } else if (85..185).contains(&x) && (190..290).contains(&y) { quadrado } else { fundo }
        };
        [1, 2, 0].iter().flat_map(|&c| (0..L * A).map(move |k| em(k % L, k / L)[c])).collect()
    }
    fn com(v: &[u8], halo: f32, profundidade: f32) -> Vec<u8> {
        let mut v = v.to_vec();
        aplicar(&mut v, L, A, halo, profundidade, &mut Grelha::default());
        v
    }
    fn ponto(v: &[u8], x: usize, y: usize) -> [i32; 3] {
        [2, 0, 1].map(|c| v[c * L * A + y * L + x] as i32)
    }

    #[test]
    fn o_verniz_e_a_pele_ficam_iguais_ponto_por_ponto() {
        // Vernizes com cor (o rosa-pele também), e peles da mais clara à mais escura, mesmo encostados ao brilho.
        for cor in [[200, 20, 40], [120, 10, 30], [235, 170, 165], [30, 60, 160], [240, 200, 120], [238, 205, 188], [240, 215, 200], [40, 27, 22], [50, 12, 20], [198, 150, 122], [120, 82, 62], [72, 48, 38]] {
            let antes = cena([90, 90, 92], cor);
            let depois = com(&antes, 1.0, 1.0);
            for y in 190..290 {
                for x in 85..185 {
                    if !((125..145).contains(&x) && (230..250).contains(&y)) {
                        assert_eq!(ponto(&antes, x, y), ponto(&depois, x, y), "{cor:?} em {x},{y}");
                    }
                }
            }
            assert_ne!(antes, depois, "mas no fundo nota-se");
        }
    }

    #[test]
    fn um_verniz_sem_cor_quase_nao_muda() {
        // Branco, preto e cinzento não se distinguem do fundo: com a força «discreta» a média muda menos de 3 em 255.
        for cor in [[238, 238, 236], [24, 24, 26], [128, 128, 130]] {
            let antes = cena([110, 108, 106], cor);
            let depois = com(&antes, 0.4, 0.4);
            let media = |v: &[u8]| -> [f64; 3] {
                let mut s = [0.0; 3];
                for y in 190..290 {
                    for x in 85..185 {
                        ponto(v, x, y).iter().zip(&mut s).for_each(|(p, s)| *s += *p as f64 / 1e4);
                    }
                }
                s
            };
            let (m, n) = (media(&antes), media(&depois));
            assert!(m.iter().zip(n).all(|(m, n)| (m - n).abs() < 3.0), "{cor:?}: {m:?} {n:?}");
        }
    }

    #[test]
    fn halo_so_a_volta_do_branco_e_profundidade_so_escurece() {
        let escuro = cena([60, 60, 60], [60, 60, 60]);
        let v = com(&escuro, 1.0, 0.0);
        let [r, g, b] = ponto(&v, 146, 240);
        assert!(r > 72 && r > g && g > b && b > 64, "quente, junto ao brilho: {r} {g} {b}");
        // Um fundo preto puxado ao azul, como os de verdade, também o recebe.
        let azulado = cena([25, 35, 35], [25, 35, 35]);
        assert!(ponto(&com(&azulado, 1.0, 0.0), 146, 240)[0] > 35);
        assert_eq!(ponto(&v, 20, 40), [60; 3], "longe não chega");
        // Fundo escuro à volta de um quadrado claro: escurece junto dele, e o quadrado não mexe.
        let claro = cena([90, 90, 90], [170, 170, 170]);
        let v = com(&claro, 0.0, 1.0);
        assert!(ponto(&v, 80, 240)[0] <= 85 && ponto(&v, 100, 240)[0] == 170 && ponto(&v, 10, 20)[0] == 90, "{:?}", ponto(&v, 80, 240));
        assert_eq!(com(&claro, 0.0, 0.0), claro);
    }
}
