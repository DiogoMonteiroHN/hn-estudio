//! Junta as camadas num fotograma: desfoca o fundo, ilumina cada camada e volta a pôr a pessoa por cima.
//!
//! As mesmas contas estão no programa do visor (`src/ecras/camadas/motor.ts`): **mudar aqui obriga a mudar lá**;
//! `scripts/comparar-imagem` compara os dois ponto a ponto.
//!
//! 1. Uma imagem com um quarto do lado, só com o fundo (o que está por baixo da pessoa não entra), em luz ao quadrado.
//! 2. Desfoca-se duas vezes: pouco, para saber que cor tem o fundo junto ao bordo; muito, para o fundo desfocado.
//! 3. Em cada ponto separa-se a cor da pessoa da do fundo, ilumina-se cada uma e juntam-se. Sem luzes nem desfoque, sai o que entrou.
//!
//! Um efeito com máscara (`mascarar`) só se vê numa das camadas. Por trás da pessoa desenha-se no fundo sozinho, já iluminado e
//! desfocado (`Placa`), e a pessoa fica por cima: assim o bordo não guarda a cor do que o texto tapou.

use std::sync::Arc;

use super::contas::suave;
use super::ficheiro::{Ficheiro, Mascaras};
use crate::imagem::efeitos::Plana;

const LUMA: [f32; 3] = [0.2126, 0.7152, 0.0722];
pub const LUZES: usize = 8;

/// Uma luz já em números, para um fotograma.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct LuzPosta {
    /// 0 fundo, 1 pessoa, 2 quem está à frente.
    pub camada: u8,
    /// 0 principal, 1 contraluz, 2 cor.
    pub tipo: u8,
    /// −1 a 1.
    pub forca: f32,
    /// Quanto multiplica cada canal; no tipo 2, a cor da luz (a mais forte vale 1).
    pub cor: [f32; 3],
    /// Do píxel do vídeo para a mancha: centro (0, 0), contorno à distância 1. Tudo zeros = a camada toda.
    pub m: Plana,
    pub suavidade: f32,
    /// Para onde está a luz (vector de lado 1).
    pub para: [f32; 2],
    pub relevo: f32,
}

/// Onde um efeito se vê: só numa camada ou, ao contrário, em tudo menos nela.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MascaraPosta {
    /// 0 fundo, 1 pessoa, 2 quem está à frente.
    pub camada: u8,
    pub inverter: bool,
    /// 0 a 1.
    pub suavizar: f32,
}
impl MascaraPosta {
    /// Vê-se no fundo e não na pessoa: desenha-se por trás dela.
    pub fn por_tras(&self) -> bool {
        matches!((self.camada, self.inverter), (0, false) | (1, true))
    }
}

/// O fundo sozinho, com a luz e o desfoque dele (`gbrp`), e quanto a pessoa tapa em cada ponto.
pub struct Placa(Vec<u8>, Vec<u8>);

/// O que se faz às camadas num fotograma.
#[derive(Debug, Clone, PartialEq)]
pub struct NoQuadro {
    pub ficheiro: Arc<Ficheiro>,
    /// Que fotograma das máscaras, e o instante no bruto (para o visor escolher o do vídeo que está a mostrar).
    pub n: usize,
    pub ms: f64,
    /// Do píxel do vídeo para a máscara, de 0 a 1.
    pub m: Plana,
    /// 0 a 1: quanto valem as camadas aqui.
    pub quanto: f32,
    /// 0 a 1.
    pub desfocar: f32,
    /// A distância da pessoa.
    pub onde_esta: f32,
    pub luzes: Vec<LuzPosta>,
    /// Com foco, cada ponto desfoca conforme a distância a que está; `desfocar` não conta.
    pub foco: Option<FocoPosto>,
}

/// O foco num fotograma.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FocoPosto {
    /// A distância que está nítida.
    pub onde: f32,
    /// 0 a 1: quanto desfoca o que está longe dela.
    pub abertura: f32,
    /// 0 a 1: o foco está na pessoa, e ela fica toda nítida, do ombro à ponta da unha.
    pub na_pessoa: f32,
}

impl NoQuadro {
    /// Há luzes ou desfoque. Sem isso, as camadas só servem de máscara aos efeitos.
    pub fn muda(&self) -> bool {
        self.desfocar > 0.0 || !self.luzes.is_empty() || self.foco.is_some_and(|f| f.abertura > 0.0)
    }
}

/// Desvio do desfoque, em pontos da imagem pequena, para um vídeo com 1080 de lado menor.
const POUCO: f32 = 2.4;
const MUITO: f32 = 8.0;
/// Com foco há mais um degrau, para o que desfoca só um pouco não parecer duas imagens.
const FINO: f32 = 0.9;
/// Os três desvios do foco.
pub fn desvios_do_foco(l: usize, a: usize) -> [f32; 3] {
    let [pouco, muito] = desvios(l, a, 1.0);
    [(FINO * l.min(a) as f32 / 1080.0).max(0.6), pouco, muito]
}
/// Da imagem nítida à mais desfocada, passando pelos degraus do meio.
fn degraus<const N: usize>(q: f32, v: [[f32; N]; 4]) -> [f32; N] {
    let (k, x) = if q < 0.2 { (0, q / 0.2) } else if q < 0.5 { (1, (q - 0.2) / 0.3) } else { (2, (q - 0.5) / 0.5) };
    std::array::from_fn(|c| v[k][c] + (v[k + 1][c] - v[k][c]) * x)
}
pub fn desvios(l: usize, a: usize, desfocar: f32) -> [f32; 2] {
    let k = l.min(a) as f32 / 1080.0;
    [(POUCO * k).max(0.6), (POUCO * k).max(0.6) + (MUITO - POUCO) * k * desfocar]
}

fn nucleo(desvio: f32) -> Vec<f32> {
    let r = (desvio * 2.5).ceil() as i32;
    let v: Vec<f32> = (-r..=r).map(|i| (-(i * i) as f32 / (2.0 * desvio * desvio)).exp()).collect();
    let s: f32 = v.iter().sum();
    v.into_iter().map(|x| x / s).collect()
}

/// Quatro números por ponto: cor vezes peso, e o peso.
struct Pequena {
    l: usize,
    a: usize,
    v: Vec<[f32; 4]>,
}

impl Pequena {
    fn desfocada(&self, desvio: f32) -> Pequena {
        let k = nucleo(desvio);
        let r = (k.len() / 2) as isize;
        let passo = |de: &[[f32; 4]], para: &mut [[f32; 4]], n: usize, salto: usize, linhas: usize, entre: usize| {
            for j in 0..linhas {
                for i in 0..n {
                    let mut s = [0f32; 4];
                    for (q, w) in k.iter().enumerate() {
                        let p = de[j * entre + (i as isize + q as isize - r).clamp(0, n as isize - 1) as usize * salto];
                        for c in 0..4 {
                            s[c] += w * p[c];
                        }
                    }
                    para[j * entre + i * salto] = s;
                }
            }
        };
        let mut meio = vec![[0f32; 4]; self.v.len()];
        let mut v = meio.clone();
        passo(&self.v, &mut meio, self.l, 1, self.a, self.l);
        passo(&meio, &mut v, self.a, self.l, self.l, 1);
        Pequena { l: self.l, a: self.a, v }
    }
    /// Lê em (u, v), de 0 a 1, entre os quatro pontos mais próximos.
    fn em(&self, u: f32, v: f32) -> [f32; 4] {
        let (x, y) = ((u * self.l as f32 - 0.5).clamp(0.0, (self.l - 1) as f32), (v * self.a as f32 - 0.5).clamp(0.0, (self.a - 1) as f32));
        let (i, j) = (x as usize, y as usize);
        let (fx, fy) = (x - i as f32, y - j as f32);
        let (i1, j1) = ((i + 1).min(self.l - 1), (j + 1).min(self.a - 1));
        let p = |i: usize, j: usize| self.v[j * self.l + i];
        let (a, b, c, d) = (p(i, j), p(i1, j), p(i, j1), p(i1, j1));
        std::array::from_fn(|k| {
            let cima = a[k] + (b[k] - a[k]) * fx;
            cima + (c[k] + (d[k] - c[k]) * fx - cima) * fy
        })
    }
}

fn curva(de: f32, ate: f32, x: f32) -> f32 {
    suave((x - de) / (ate - de))
}
fn entre(a: [f32; 3], b: [f32; 3], q: f32) -> [f32; 3] {
    std::array::from_fn(|k| a[k] + (b[k] - a[k]) * q)
}

/// Quanto de uma luz chega a este ponto, sem contar com o relevo.
fn mancha(z: &LuzPosta, px: f32, py: f32) -> f32 {
    if z.m == [0.0; 6] {
        return 1.0;
    }
    let (u, v) = (z.m[0] * px + z.m[1] * py + z.m[2], z.m[3] * px + z.m[4] * py + z.m[5]);
    1.0 - curva(1.0 - z.suavidade, 1.0 + z.suavidade, (u * u + v * v).sqrt())
}

/// As contas de uma camada num ponto: a cor (de 0 a 1, como no vídeo) com as luzes dela.
fn iluminar(mut c: [f32; 3], camada: u8, luzes: &[LuzPosta], px: f32, py: f32, relevo: [f32; 2], fora: impl Fn([f32; 2]) -> f32) -> [f32; 3] {
    let mut g = 0.0;
    for z in luzes.iter().filter(|z| z.camada == camada) {
        let s = mancha(z, px, py);
        match z.tipo {
            0 => {
                let virado = (relevo[0] * z.para[0] + relevo[1] * z.para[1]).clamp(-1.0, 1.0);
                let s = s * (1.0 + z.relevo * virado);
                c = std::array::from_fn(|k| c[k] * (1.0 + (z.cor[k] - 1.0) * s.min(1.0)));
                g += z.forca * s;
            }
            1 => {
                let r = s * curva(0.08, 0.9, fora(z.para));
                c = std::array::from_fn(|k| c[k] * (1.0 + (z.cor[k] - 1.0) * r));
                g += z.forca * 1.6 * r;
            }
            _ => {
                let y = c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];
                c = entre(c, z.cor.map(|k| (y * (0.25 + k)).min(1.0)), z.forca.clamp(0.0, 1.0) * s);
            }
        }
    }
    // O mesmo número nos três canais, que baixa perto do branco: o tom fica (`imagem/luz.rs`).
    let m = c[0].max(c[1]).max(c[2]);
    let k = if g >= 0.0 { ((1.0 + g) / (1.0 + g * m.min(1.0))).min(1.0 / m.max(1e-4)) } else { (1.0 + g).max(0.0) };
    c.map(|v| v * k)
}

/// Quanto se amacia uma máscara no máximo, em pontos da imagem pequena, para um vídeo com 1080 de lado menor.
const MACIO: f32 = 18.0;

/// Desenha só onde a máscara deixa. `desenhar` recebe a imagem onde pôr os efeitos.
#[allow(clippy::too_many_arguments)]
pub fn mascarar(imagem: &mut [u8], placa: &mut Option<Placa>, l: usize, a: usize, z: &NoQuadro, m: &Mascaras, onde: MascaraPosta, desenhar: impl FnOnce(&mut [u8])) {
    let n = l * a;
    let mut placa = placa.as_mut().filter(|_| onde.por_tras());
    let antes = placa.as_ref().map_or_else(|| imagem.to_vec(), |p| p.0.clone());
    let mut depois = antes.clone();
    desenhar(&mut depois);
    let (ml, ma) = (m.assunto.l as f32, m.assunto.a as f32);
    // `tapa`: quanto a pessoa tapa aqui, se já se souber (desfocada, tapa menos e mais longe).
    let quanto = |px: f32, py: f32, tapa: Option<f32>| {
        let (u, v) = (z.m[0] * px + z.m[1] * py + z.m[2], z.m[3] * px + z.m[4] * py + z.m[5]);
        let al = tapa.unwrap_or_else(|| m.assunto.em(u * ml - 0.5, v * ma - 0.5) * z.quanto);
        let f = m.frente.as_ref().map_or(0.0, |f| f.em(u * f.l as f32 - 0.5, v * f.a as f32 - 0.5));
        let w = match onde.camada {
            0 => 1.0 - al,
            1 => al * (1.0 - f),
            _ => al * f,
        };
        if onde.inverter { 1.0 - w } else { w }
    };
    let (sl, sa) = (l.div_ceil(4), a.div_ceil(4));
    let macia = (onde.suavizar > 0.0).then(|| {
        let v = (0..sl * sa).map(|k| {
            let (i, j) = ((k % sl * 4) as f32, (k / sl * 4) as f32);
            [(1.0, 1.0), (3.0, 1.0), (1.0, 3.0), (3.0, 3.0)].iter().map(|(x, y)| quanto(i + x, j + y, None)).sum::<f32>() * 0.25
        });
        Pequena { l: sl, a: sa, v: v.map(|w| [w; 4]).collect() }.desfocada((MACIO * l.min(a) as f32 / 1080.0 * onde.suavizar).max(0.6))
    });
    let (kl, ka) = (1.0 / (4 * sl) as f32, 1.0 / (4 * sa) as f32);
    let entra = (onde.suavizar * 6.0).min(1.0);
    for i in 0..n {
        let muda: [bool; 3] = std::array::from_fn(|c| antes[c * n + i] != depois[c * n + i]);
        if muda == [false; 3] {
            continue;
        }
        let (px, py) = ((i % l) as f32 + 0.5, (i / l) as f32 + 0.5);
        let mut w = quanto(px, py, placa.as_ref().map(|p| p.1[i] as f32 / 255.0));
        if let Some(g) = &macia {
            w += (g.em(px * kl, py * ka)[0] - w) * entra;
        }
        for c in (0..3).filter(|c| muda[*c]) {
            let q = |v: u8| (v as f32 / 255.0) * (v as f32 / 255.0);
            let k = c * n + i;
            imagem[k] = ((q(imagem[k]) + w * (q(depois[k]) - q(antes[k]))).clamp(0.0, 1.0).sqrt() * 255.0 + 0.5) as u8;
        }
    }
    if let Some(p) = &mut placa {
        p.0 = depois;
    }
}

/// Junta as camadas num fotograma `gbrp`. Com `quer_placa`, devolve também o fundo sozinho.
pub fn juntar(imagem: &mut [u8], l: usize, a: usize, z: &NoQuadro, m: &Mascaras, quer_placa: bool) -> Option<Placa> {
    let mut placa = quer_placa.then(|| Placa(imagem.to_vec(), vec![0; l * a]));
    if z.quanto <= 0.0 || (!z.muda() && !quer_placa) {
        return placa;
    }
    let n = l * a;
    // Onde o ponto do vídeo cai na máscara, em pontos dela.
    let (ml, ma) = (m.assunto.l as f32, m.assunto.a as f32);
    let (dl, da) = (m.distancia.l as f32, m.distancia.a as f32);
    let uv = |px: f32, py: f32| (z.m[0] * px + z.m[1] * py + z.m[2], z.m[3] * px + z.m[4] * py + z.m[5]);
    let alfa = |px: f32, py: f32| {
        let (u, v) = uv(px, py);
        m.assunto.em(u * ml - 0.5, v * ma - 0.5)
    };
    let longe = |px: f32, py: f32| {
        let (u, v) = uv(px, py);
        m.distancia.em(u * dl - 0.5, v * da - 0.5)
    };

    let (sl, sa) = (l.div_ceil(4), a.div_ceil(4));
    let foco = z.foco.filter(|f| f.abertura > 0.0);
    let nova = || Pequena { l: sl, a: sa, v: Vec::with_capacity(sl * sa) };
    let mut p = nova();
    // Com foco, também a pessoa sozinha, e a distância do fundo e da pessoa, cada uma com o seu peso.
    let (mut so_pessoa, mut longes) = (nova(), nova());
    let quatro = |c: usize, x: usize, y: usize| {
        // A média de 2×2 pontos: o que a placa gráfica lê no canto entre eles.
        let (x1, y1) = ((x + 1).min(l - 1), (y + 1).min(a - 1));
        let (x, y) = (x.min(l - 1), y.min(a - 1));
        let em = |x: usize, y: usize| imagem[c * n + y * l + x] as f32;
        (em(x, y) + em(x1, y) + em(x, y1) + em(x1, y1)) / 1020.0
    };
    for j in 0..sa {
        for i in 0..sl {
            let (mut s, mut t, mut d) = ([0f32; 4], [0f32; 4], [0f32; 4]);
            for (x, y) in [(4 * i, 4 * j), (4 * i + 2, 4 * j), (4 * i, 4 * j + 2), (4 * i + 2, 4 * j + 2)] {
                let w = 1.0 - alfa(x as f32 + 1.0, y as f32 + 1.0);
                // gbrp: verde, azul, vermelho.
                for (k, c) in [2, 0, 1].into_iter().enumerate() {
                    let v = quatro(c, x, y);
                    s[k] += v * v * w * 0.25;
                    t[k] += v * v * (1.0 - w) * 0.25;
                }
                s[3] += w * 0.25;
                t[3] += (1.0 - w) * 0.25;
                if foco.is_some() {
                    let g = longe(x as f32 + 1.0, y as f32 + 1.0) * 0.25;
                    d = [d[0] + g * w, d[1] + w * 0.25, d[2] + g * (1.0 - w), d[3] + (1.0 - w) * 0.25];
                }
            }
            p.v.push(s);
            if foco.is_some() {
                so_pessoa.v.push(t);
                longes.v.push(d);
            }
        }
    }
    let [pouco, muito] = desvios(l, a, z.desfocar);
    let perto = p.desfocada(pouco);
    let largo = (z.desfocar > 0.0).then(|| p.desfocada(muito));
    let com_foco = foco.map(|f| {
        let v = desvios_do_foco(l, a);
        (f, [p.desfocada(v[0]), p.desfocada(v[2])], v.map(|d| so_pessoa.desfocada(d)), longes.desfocada(v[1]))
    });
    drop((p, so_pessoa, longes));
    let (kl, ka) = (1.0 / (4 * sl) as f32, 1.0 / (4 * sa) as f32);
    let passo = l as f32 * 0.018;
    let larg = l.min(a) as f32 * 0.02;
    let ha = |camada: u8, tipo: u8| z.luzes.iter().any(|x| x.camada == camada && (x.tipo == tipo || tipo == 9));
    let com_relevo = z.luzes.iter().any(|x| x.camada > 0 && x.tipo == 0 && x.relevo > 0.0);
    let frente = m.frente.as_ref().filter(|_| ha(1, 9) || ha(2, 9));
    let (com_pessoa, com_fundo) = (ha(1, 9) || (frente.is_some() && ha(2, 9)), ha(0, 9));
    // Quanto o desfoque entra: com pouco, passa devagar da imagem nítida para a desfocada.
    let entra = (z.desfocar * 6.0).min(1.0);

    let (vg, resto) = imagem.split_at_mut(n);
    let (vb, vr) = resto.split_at_mut(n);
    for y in 0..a {
        let py = y as f32 + 0.5;
        for x in 0..l {
            let px = x as f32 + 0.5;
            let i = y * l + x;
            let al = alfa(px, py);
            if !quer_placa && com_foco.is_none() && (al >= 0.999 && !com_pessoa || al <= 0.001 && !com_fundo && largo.is_none()) {
                continue;
            }
            let v = [vr[i], vg[i], vb[i]].map(|c| c as f32 / 255.0);
            let q = v.map(|c| c * c);
            let b = perto.em(px * kl, py * ka);
            let limpo = std::array::from_fn(|k| b[k] / b[3].max(1e-3));
            // O fundo: a imagem, e junto ao bordo a cor do fundo ali ao lado.
            let mut fundo = entre(q, limpo, curva(0.0, 0.35, al) * curva(0.0, 0.02, b[3]));
            let pessoa: [f32; 3] = std::array::from_fn(|k| (fundo[k] + (q[k] - fundo[k]) / al.max(0.25)).clamp(0.0, 1.0));
            if let Some(g) = &largo {
                let g = g.em(px * kl, py * ka);
                // Mais longe da pessoa, mais desfocado.
                let f = 0.55 + 0.45 * curva(0.0, 0.5, z.onde_esta - longe(px, py));
                let g = entre(limpo, std::array::from_fn(|k| g[k] / g[3].max(1e-3)), f);
                fundo = entre(fundo, g, entra * curva(0.0, 0.01, b[3]));
            }
            // Quanto a pessoa tapa: o recorte ou, desfocada, o recorte desfocado com ela.
            let (mut al, mut pessoa) = (al, pessoa);
            if let Some((f, [fino, muito], da_pessoa, longes)) = &com_foco {
                let (u, v) = (px * kl, py * ka);
                let d = longes.em(u, v);
                let ao_pe = |soma: f32, peso: f32, senao: f32| senao + (soma / peso.max(1e-3) - senao) * curva(0.0, 0.02, peso);
                let quanto = |x: f32| f.abertura * curva(0.04, 0.5, (x - f.onde).abs());
                // Nos fios soltos a distância é a do fundo que se vê entre eles: vale a da pessoa.
                let ha_quem = curva(0.2, 0.8, d[3]);
                let longe_dela = z.onde_esta + (d[2] / d[3].max(1e-3) - z.onde_esta) * ha_quem;
                let (u2, v2) = uv(px, py);
                let a_frente = m.frente.as_ref().map_or(0.0, |f| f.em(u2 * dl - 0.5, v2 * da - 0.5));
                let desfoca = quanto(longe_dela) * (1.0 - f.na_pessoa * (1.0 - a_frente));
                // Com ela desfocada, os fios que o recorte não apanhou não podem ficar nítidos no fundo.
                fundo = entre(fundo, limpo, (desfoca * 5.0).min(1.0) * curva(0.01, 0.2, 1.0 - b[3]) * curva(0.0, 0.02, b[3]));
                let limpa = |g: [f32; 4]| entre(fundo, std::array::from_fn(|k| g[k] / g[3].max(1e-3)), curva(0.0, 0.01, g[3]));
                fundo = degraus(quanto(ao_pe(d[0], d[1], longe(px, py))), [fundo, limpa(fino.em(u, v)), limpa(b), limpa(muito.em(u, v))]);
                let p = degraus(desfoca, [[pessoa[0] * al, pessoa[1] * al, pessoa[2] * al, al], da_pessoa[0].em(u, v), da_pessoa[1].em(u, v), da_pessoa[2].em(u, v)]);
                al = p[3];
                pessoa = std::array::from_fn(|k| (p[k] / al.max(1e-3)).min(1.0));
            }
            if com_fundo {
                let c = iluminar(fundo.map(f32::sqrt), 0, &z.luzes, px, py, [0.0; 2], |_| 0.0);
                fundo = c.map(|c| c * c);
            }
            if let Some(p) = &mut placa {
                for (c, k) in [2usize, 0, 1].into_iter().enumerate() {
                    p.0[k * n + i] = ((v[c] + (fundo[c].max(0.0).sqrt() - v[c]) * z.quanto) * 255.0 + 0.5) as u8;
                }
                p.1[i] = (al * z.quanto * 255.0 + 0.5) as u8;
            }
            let mut de_cima = pessoa;
            if com_pessoa && al > 0.001 {
                let relevo = if com_relevo {
                    // A superfície vira-se para o lado em que se afasta.
                    [longe(px - passo, py) - longe(px + passo, py), longe(px, py - passo) - longe(px, py + passo)].map(|d| d * 5.0)
                } else {
                    [0.0; 2]
                };
                let fora = |d: [f32; 2]| perto.em((px + d[0] * larg) * kl, (py + d[1] * larg) * ka)[3];
                let mut c = iluminar(pessoa.map(f32::sqrt), 1, &z.luzes, px, py, relevo, fora);
                if let Some(f) = frente {
                    let (u, v) = uv(px, py);
                    let f = f.em(u * dl - 0.5, v * da - 0.5);
                    c = entre(c, iluminar(pessoa.map(f32::sqrt), 2, &z.luzes, px, py, relevo, fora), f);
                }
                de_cima = c.map(|c| c * c);
            }
            let s: [f32; 3] = std::array::from_fn(|k| {
                let c = (al * de_cima[k] + (1.0 - al) * fundo[k]).max(0.0).sqrt();
                v[k] + (c - v[k]) * z.quanto
            });
            [vr[i], vg[i], vb[i]] = s.map(|c| (c * 255.0 + 0.5) as u8);
        }
    }
    placa
}
