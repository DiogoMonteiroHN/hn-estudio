//! A cor de um clip em tabelas, sempre por esta ordem:
//! 1. `curva` + `matriz`: o ajuste simples de sempre (as contas de `corte/cor.rs`);
//! 2. `acerto`: rodas e curvas, um canal de cada vez;
//! 3. `cubo`: mudar só uma cor (mistura os três canais, por isso precisa de três dimensões).
//!
//! O ffmpeg e o visor aplicam-nas da mesma maneira: entre dois pontos em linha recta (`lut1d` linear) e, no cubo, por
//! tetraedros (`lut3d` tetrahedral). Os testes estão aqui (contas e ffmpeg) e em `scripts/comparar-imagem` (visor).

use std::collections::hash_map::DefaultHasher;
use std::fmt::Write as _;
use std::hash::{Hash, Hasher};
use std::path::Path;

use crate::corte::cor;
use crate::projecto::{AjusteDeCor, ImagemDoClip, Rodas, UmaCor};

/// Pontos das tabelas de uma dimensão e de cada lado do cubo.
pub const PONTOS: usize = 1024;
pub const LADO: usize = 33;

const LUMA: [f64; 3] = [0.2126, 0.7152, 0.0722];

#[derive(Debug, Clone, PartialEq)]
pub struct Tabelas {
    pub curva: Vec<[f32; 3]>,
    /// Linhas = canal de saída.
    pub matriz: [[f32; 3]; 3],
    pub acerto: Option<Vec<[f32; 3]>>,
    /// `LADO`³ pontos, com o vermelho a mudar mais depressa (a ordem do `.cube`).
    pub cubo: Option<Vec<[f32; 3]>>,
}

/// As tabelas de um clip; `None` se a cor não muda.
pub fn do_clip(ajuste: Option<&AjusteDeCor>, imagem: Option<&ImagemDoClip>) -> Option<Tabelas> {
    let tem_imagem = imagem.is_some_and(ImagemDoClip::muda_a_cor);
    (ajuste.is_some() || tem_imagem).then(|| fazer(&ajuste.copied().unwrap_or_default(), imagem, false))
}

fn fazer(ajuste: &AjusteDeCor, imagem: Option<&ImagemDoClip>, isolar: bool) -> Tabelas {
    let f = |c: [f64; 3]| c.map(|v| v as f32);
    let ponto = |i: usize| i as f64 / (PONTOS - 1) as f64;
    let acerto = imagem.filter(|i| i.rodas.is_some() || i.curvas.iter().any(|c| !c.is_empty())).map(|i| {
        let curvas: [Curva; 4] = std::array::from_fn(|k| Curva::nova(&i.curvas[k]));
        let rodas = i.rodas.unwrap_or_default();
        (0..PONTOS).map(|k| f(acertar(&rodas, &curvas, ponto(k)))).collect()
    });
    let cubo = imagem.and_then(|i| i.uma_cor).filter(|u| isolar || u.muda()).map(|u| {
        let n = (LADO - 1) as f64;
        (0..LADO * LADO * LADO)
            .map(|k| f(uma_cor(&u, [(k % LADO) as f64 / n, (k / LADO % LADO) as f64 / n, (k / LADO / LADO) as f64 / n], isolar)))
            .collect()
    });
    Tabelas {
        curva: (0..PONTOS).map(|k| f(cor::curva_do_ajuste(ajuste, ponto(k)))).collect(),
        matriz: cor::matriz_da_saturacao(ajuste).map(f),
        acerto,
        cubo,
    }
}

// ── Rodas e curvas ──

/// Rodas (sombras, meios-tons, luzes) e depois as curvas: a de todos e a do canal.
fn acertar(r: &Rodas, curvas: &[Curva; 4], v: f64) -> [f64; 3] {
    std::array::from_fn(|c| {
        let com = |z: &[f64; 4], cor: f64, brilho: f64| z[c] * cor + z[3] * brilho;
        // Luzes: ganho (o preto não mexe). Sombras: sobe ou desce o preto (o branco não mexe). Meios: gama.
        let mut x = v * (1.0 + com(&r.luzes, 0.4, 0.3));
        x += com(&r.sombras, 0.2, 0.125) * (1.0 - x);
        x = x.clamp(0.0, 1.0).powf(2f64.powf(-com(&r.meios, 0.7, 0.55)));
        curvas[c + 1].em(curvas[0].em(x)).clamp(0.0, 1.0)
    })
}

/// Curva por pontos que nunca passa além deles (interpolação cúbica de Fritsch–Butland): arrastar um ponto não faz
/// ondas nos outros. Fora dos pontos fica o valor da ponta. Menos de dois pontos = recta.
struct Curva {
    p: Vec<[f64; 2]>,
    declive: Vec<f64>,
}

impl Curva {
    fn nova(pontos: &[[f64; 2]]) -> Self {
        let mut p: Vec<[f64; 2]> = pontos.to_vec();
        p.sort_by(|a, b| a[0].total_cmp(&b[0]));
        p.dedup_by(|a, b| (a[0] - b[0]).abs() < 1e-6);
        if p.len() < 2 {
            return Curva { p: vec![], declive: vec![] };
        }
        let n = p.len();
        let h: Vec<f64> = p.windows(2).map(|w| w[1][0] - w[0][0]).collect();
        let d: Vec<f64> = p.windows(2).map(|w| (w[1][1] - w[0][1]) / (w[1][0] - w[0][0])).collect();
        let declive = (0..n)
            .map(|i| {
                if i == 0 {
                    d[0]
                } else if i == n - 1 {
                    d[n - 2]
                } else if d[i - 1] * d[i] <= 0.0 {
                    0.0
                } else {
                    let (a, b) = (2.0 * h[i] + h[i - 1], h[i] + 2.0 * h[i - 1]);
                    (a + b) / (a / d[i - 1] + b / d[i])
                }
            })
            .collect();
        Curva { p, declive }
    }

    fn em(&self, x: f64) -> f64 {
        let n = self.p.len();
        if n == 0 {
            return x;
        }
        if x <= self.p[0][0] {
            return self.p[0][1];
        }
        if x >= self.p[n - 1][0] {
            return self.p[n - 1][1];
        }
        let i = self.p.windows(2).position(|w| x < w[1][0]).unwrap_or(n - 2);
        let ([x0, y0], [x1, y1]) = (self.p[i], self.p[i + 1]);
        let h = x1 - x0;
        let t = (x - x0) / h;
        let (t2, t3) = (t * t, t * t * t);
        (2.0 * t3 - 3.0 * t2 + 1.0) * y0 + (t3 - 2.0 * t2 + t) * h * self.declive[i] + (3.0 * t2 - 2.0 * t3) * y1 + (t3 - t2) * h * self.declive[i + 1]
    }
}

// ── Mudar só uma cor ──

fn suave(a: f64, b: f64, x: f64) -> f64 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Quanto desta cor é «a» cor escolhida, de 0 a 1. Cinzentos, brancos e pretos não têm tom: nunca são apanhados.
fn apanha(u: &UmaCor, [r, g, b]: [f64; 3]) -> f64 {
    let (max, min) = (r.max(g).max(b), r.min(g).min(b));
    let croma = max - min;
    if croma < 1e-6 {
        return 0.0;
    }
    let tom = 60.0
        * if max == r {
            (g - b) / croma
        } else if max == g {
            2.0 + (b - r) / croma
        } else {
            4.0 + (r - g) / croma
        };
    let distancia = ((tom - u.centro + 540.0).rem_euclid(360.0) - 180.0).abs();
    (1.0 - suave(u.largura * 0.7, u.largura * 1.3, distancia)) * suave(u.minimo * 0.6, u.minimo * 1.4 + 0.02, croma / max) * suave(0.03, 0.12, max)
}

fn uma_cor(u: &UmaCor, c: [f64; 3], isolar: bool) -> [f64; 3] {
    let w = apanha(u, c);
    let luma = |c: [f64; 3]| c.iter().zip(LUMA).map(|(v, l)| v * l).sum::<f64>();
    if isolar {
        let cinza = luma(c) * 0.35;
        return c.map(|v| cinza + (v - cinza) * w);
    }
    // Roda o tom à volta do eixo dos cinzentos; depois a força e a luz, sempre na medida em que a cor foi apanhada.
    let (s, k) = ((u.tom * w).to_radians().sin() / 3f64.sqrt(), (1.0 - (u.tom * w).to_radians().cos()) / 3.0);
    let [r, g, b] = c;
    let rodada = [r + k * (g + b - 2.0 * r) + s * (b - g), g + k * (b + r - 2.0 * g) + s * (r - b), b + k * (r + g - 2.0 * b) + s * (g - r)];
    let y = luma(rodada);
    let (forca, luz) = (1.0 + u.forca / 100.0 * w, 1.0 + u.luz / 100.0 * w * 0.7);
    rodada.map(|v| ((y + (v - y) * forca) * luz).clamp(0.0, 1.0))
}

// ── Para o ffmpeg ──

fn cube(pontos: &[[f32; 3]], cabecalho: &str) -> String {
    let mut s = String::with_capacity(pontos.len() * 32 + 32);
    let _ = writeln!(s, "{cabecalho}");
    for c in pontos {
        let _ = writeln!(s, "{:.7} {:.7} {:.7}", c[0], c[1], c[2]);
    }
    s
}

impl Tabelas {
    /// Nome pelo conteúdo: clips com a mesma cor partilham os ficheiros.
    fn nome(&self) -> String {
        let mut h = DefaultHasher::new();
        let mut junta = |t: &[[f32; 3]]| t.iter().flatten().for_each(|v| v.to_bits().hash(&mut h));
        junta(&self.curva);
        junta(&self.matriz);
        junta(self.acerto.as_deref().unwrap_or(&[]));
        junta(self.cubo.as_deref().unwrap_or(&[]));
        format!("cor-{:016x}", h.finish())
    }

    /// Grava os `.cube` na pasta onde o ffmpeg corre.
    pub fn gravar(&self, pasta: &Path) -> std::io::Result<()> {
        let nome = self.nome();
        std::fs::write(pasta.join(format!("{nome}-1.cube")), cube(&self.curva, &format!("LUT_1D_SIZE {PONTOS}")))?;
        if let Some(t) = &self.acerto {
            std::fs::write(pasta.join(format!("{nome}-2.cube")), cube(t, &format!("LUT_1D_SIZE {PONTOS}")))?;
        }
        if let Some(t) = &self.cubo {
            std::fs::write(pasta.join(format!("{nome}-3.cube")), cube(t, &format!("LUT_3D_SIZE {LADO}")))?;
        }
        Ok(())
    }

    /// Filtro do ffmpeg (entra e sai em `gbrp16le`).
    pub fn filtro(&self) -> String {
        let nome = self.nome();
        let canais = ['r', 'g', 'b'];
        let m: Vec<String> = (0..9).map(|k| format!("{}{}={:.6}", canais[k / 3], canais[k % 3], self.matriz[k / 3][k % 3])).collect();
        let mut f = format!("lut1d=file={nome}-1.cube:interp=linear,colorchannelmixer={}", m.join(":"));
        if self.acerto.is_some() {
            let _ = write!(f, ",lut1d=file={nome}-2.cube:interp=linear");
        }
        if self.cubo.is_some() {
            let _ = write!(f, ",lut3d=file={nome}-3.cube:interp=tetrahedral");
        }
        f
    }
}

// ── Para o visor ──

/// Números de 32 bits (little-endian). Cabeçalho de 18: versão, pontos, lado do cubo (0 = não há), há `acerto` (0/1),
/// nitidez, cantos, grão, a matriz (9 números, por linhas), halo e profundidade. Depois `curva`, `acerto` e `cubo`, três números por ponto.
/// Lido em `src/ecras/imagem/motor.ts`.
pub fn para_o_visor(ajuste: Option<AjusteDeCor>, imagem: Option<ImagemDoClip>, isolar: bool) -> Vec<u8> {
    let imagem = imagem.map(ImagemDoClip::limitada).unwrap_or_default();
    let t = fazer(&ajuste.map(AjusteDeCor::limitado).unwrap_or_default(), Some(&imagem), isolar);
    let mut v: Vec<f32> = vec![2.0, PONTOS as f32, if t.cubo.is_some() { LADO as f32 } else { 0.0 }, if t.acerto.is_some() { 1.0 } else { 0.0 }];
    v.extend([imagem.nitidez, imagem.cantos, imagem.grao].map(|x| x as f32));
    v.extend(t.matriz.iter().flatten());
    v.extend([imagem.halo, imagem.profundidade].map(|x| x as f32));
    for tabela in [Some(&t.curva), t.acerto.as_ref(), t.cubo.as_ref()].into_iter().flatten() {
        v.extend(tabela.iter().flatten());
    }
    v.iter().flat_map(|x| x.to_le_bytes()).collect()
}

#[cfg(test)]
mod testes {
    use super::*;

    fn igual(a: [f64; 3], b: [f64; 3], tolerancia: f64) -> bool {
        a.iter().zip(b).all(|(x, y)| (x - y).abs() <= tolerancia)
    }
    fn acerto(r: Rodas, curvas: [Vec<[f64; 2]>; 4], v: f64) -> [f64; 3] {
        acertar(&r, &curvas.map(|c| Curva::nova(&c)), v)
    }
    const VERMELHO: UmaCor = UmaCor { centro: 352.0, largura: 16.0, minimo: 0.35, tom: 0.0, forca: 0.0, luz: 0.0 };

    #[test]
    fn sem_mexer_em_nada_nada_muda() {
        for i in 0..=100 {
            let v = i as f64 / 100.0;
            assert!(igual(acerto(Rodas::default(), Default::default(), v), [v; 3], 1e-12));
        }
        assert!(do_clip(None, Some(&ImagemDoClip::default())).is_none());
        assert!(igual(uma_cor(&VERMELHO, [0.8, 0.1, 0.2], false), [0.8, 0.1, 0.2], 1e-12));
    }

    #[test]
    fn cada_roda_mexe_na_sua_zona() {
        let r = |z: usize, v: [f64; 4]| {
            let mut r = Rodas::default();
            *[&mut r.sombras, &mut r.meios, &mut r.luzes][z] = v;
            r
        };
        let em = |z, v, x| acerto(r(z, v), Default::default(), x)[0];
        // Sombras: o preto sobe, o branco não mexe. Luzes: o contrário. Meios: as duas pontas ficam no sítio.
        assert!(em(0, [0.0, 0.0, 0.0, 1.0], 0.0) > 0.1 && (em(0, [0.0, 0.0, 0.0, 1.0], 1.0) - 1.0).abs() < 1e-9);
        assert!(em(2, [0.0, 0.0, 0.0, -1.0], 1.0) < 0.75 && em(2, [0.0, 0.0, 0.0, -1.0], 0.0).abs() < 1e-9);
        assert!(em(1, [0.0, 0.0, 0.0, 1.0], 0.5) > 0.6 && em(1, [0.0, 0.0, 0.0, 1.0], 0.0) == 0.0 && em(1, [0.0, 0.0, 0.0, 1.0], 1.0) == 1.0);
        // Uma cor só mexe no canal dela.
        let c = acerto(r(1, [0.5, 0.0, 0.0, 0.0]), Default::default(), 0.5);
        assert!(c[0] > 0.55 && c[1] == 0.5 && c[2] == 0.5);
    }

    #[test]
    fn curvas_passam_pelos_pontos_e_nunca_alem_deles() {
        let p = [[0.0, 0.0], [0.25, 0.1], [0.5, 0.9], [0.75, 0.9], [1.0, 1.0]];
        let c = Curva::nova(&p);
        for [x, y] in p {
            assert!((c.em(x) - y).abs() < 1e-12);
        }
        let v: Vec<f64> = (0..=1000).map(|i| c.em(i as f64 / 1000.0)).collect();
        assert!(v.windows(2).all(|w| w[1] >= w[0] - 1e-9) && v.iter().all(|x| (0.0..=1.0).contains(x)));
        // A do canal só mexe nesse canal; a de todos aplica-se antes.
        let t = acerto(Rodas::default(), [vec![[0.0, 0.0], [1.0, 0.5]], vec![], vec![[0.0, 0.0], [0.5, 1.0]], vec![]], 1.0);
        assert!(igual(t, [0.5, 1.0, 0.5], 1e-9), "{t:?}");
    }

    /// Os mesmos valores estão em testes/imagem.test.ts: a curva que o Davi vê desenhada é a que se aplica.
    #[test]
    fn curva_igual_a_que_o_ecra_desenha() {
        let c = Curva::nova(&[[0.0, 0.03], [0.25, 0.2], [0.5, 0.55], [0.75, 0.84], [1.0, 0.97]]);
        for (x, y) in [(0.0, 0.03), (0.1, 0.092_35), (0.33, 0.296_36), (0.6, 0.680_52), (0.9, 0.922_75), (1.0, 0.97)] {
            assert!((c.em(x) - y).abs() < 2e-5, "{x}: {} em vez de {y}", c.em(x));
        }
    }

    #[test]
    fn mudar_so_uma_cor_deixa_as_outras_em_paz() {
        let u = UmaCor { tom: 40.0, forca: -50.0, luz: 30.0, ..VERMELHO };
        for fora in [[0.2, 0.7, 0.3], [0.2, 0.3, 0.8], [0.5, 0.5, 0.5], [1.0, 1.0, 1.0], [0.0, 0.0, 0.0], [0.85, 0.68, 0.6]] {
            assert!(igual(uma_cor(&u, fora, false), fora, 1e-9), "{fora:?}");
        }
        let v = [0.75, 0.08, 0.16];
        assert!(apanha(&u, v) > 0.95);
        // Um tom de +40° leva o vermelho para laranja; a força a −100 tira a cor.
        let laranja = uma_cor(&UmaCor { tom: 40.0, ..VERMELHO }, v, false);
        assert!(laranja[1] > laranja[2] + 0.1, "{laranja:?}");
        let cinza = uma_cor(&UmaCor { forca: -100.0, ..VERMELHO }, v, false);
        assert!((cinza[0] - cinza[2]).abs() < 0.05, "{cinza:?}");
        // «Ver o que apanha»: o vermelho fica, o verde passa a cinzento escuro.
        assert!(igual(uma_cor(&VERMELHO, v, true), v, 0.02));
        let g = uma_cor(&VERMELHO, [0.2, 0.7, 0.3], true);
        assert!((g[0] - g[1]).abs() < 1e-9 && g[1] < 0.25);
    }

    /// O que o visor lê: o cabeçalho e os tamanhos têm de bater com `motor.ts`.
    #[test]
    fn bytes_para_o_visor() {
        let i = ImagemDoClip { rodas: Some(Rodas { meios: [0.1; 4], ..Default::default() }), uma_cor: Some(UmaCor { tom: 10.0, ..VERMELHO }), cantos: 40.0, ..Default::default() };
        let b = para_o_visor(None, Some(i), false);
        let n = |k: usize| f32::from_le_bytes(b[4 * k..4 * k + 4].try_into().unwrap());
        assert_eq!((n(0), n(1), n(2), n(3), n(5)), (2.0, 1024.0, 33.0, 1.0, 40.0));
        assert_eq!(b.len(), 4 * (18 + 3 * (2 * PONTOS + LADO * LADO * LADO)));
        assert_eq!(para_o_visor(None, None, false).len(), 4 * (18 + 3 * PONTOS));
    }
}
