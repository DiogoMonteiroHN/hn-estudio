//! O que uma tabela de cor não faz, fotograma a fotograma, na exportação: zoom, nitidez, cantos, luz (`luz.rs` e `cena.rs`), efeitos (a lista de
//! desenhos vem de `efeitos.rs`), halo e profundidade (`pelicula.rs`) e grão, por esta ordem. O visor faz as mesmas
//! contas num programa da placa gráfica (`src/ecras/imagem/motor.ts`): **mudar aqui obriga a mudar lá**, e
//! `scripts/comparar-imagem` compara os dois ponto a ponto.
//!
//! O fotograma vem em RGB de 8 bits, um plano por canal (G, B, R: o `gbrp` do ffmpeg), já com a cor feita e no tamanho
//! do destino.

use super::efeitos::{Desenho, Mistura, Plana, Quadro};
use super::cena;
use super::folhas::Folha;
use super::luz;
use super::pelicula;
use super::transicoes::{self, Passagem};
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

/// Um clip: um trecho seguido de fotogramas com o mesmo acabamento.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Trecho {
    pub imagens: usize,
    pub nitidez: f32,
    pub cantos: f32,
    pub grao: f32,
    pub halo: f32,
    pub profundidade: f32,
    /// Um por fotograma do trecho; vazio = sem efeitos. Os primeiros `antes` são de antes do princípio (numa passagem).
    pub quadros: Vec<Quadro>,
    pub antes: usize,
}

impl Trecho {
    pub fn novo(imagens: usize, i: Option<&ImagemDoClip>, quadros: Vec<Quadro>) -> Self {
        let de = |f: fn(&ImagemDoClip) -> f64| i.map_or(0.0, |i| f(i) as f32 / 100.0);
        Trecho { imagens, nitidez: de(|i| i.nitidez), cantos: de(|i| i.cantos), grao: de(|i| i.grao), halo: de(|i| i.halo), profundidade: de(|i| i.profundidade), quadros, antes: 0 }
    }

    fn sem_acabamento(&self) -> bool {
        self.nitidez <= 0.0 && self.cantos <= 0.0 && self.grao <= 0.0
    }
}

pub struct Motor {
    largura: usize,
    altura: usize,
    trechos: Vec<Trecho>,
    folhas: Vec<Folha>,
    passagens: Vec<Passagem>,
    /// Medidas dos fotogramas grandes, e em que imagens do vídeo os há (planos com movimento de câmara num bruto maior).
    grandes: ((usize, usize), Vec<std::ops::Range<usize>>),
    /// Imagens do vídeo que ficam antes do primeiro trecho (num bloco): as passagens contam-se pelo vídeo inteiro.
    desde: usize,
    /// 0 no centro, 1 nos cantos; só um quarto da imagem seria preciso, mas assim lê-se a direito.
    escuro: Vec<f32>,
    /// Um fotograma das camadas não se leu, e saiu sem elas.
    sem_camadas: std::sync::atomic::AtomicBool,
}

/// Espaço de trabalho de cada fio, para não pedir memória a cada fotograma.
#[derive(Default)]
pub struct Rascunho {
    luma: Vec<f32>,
    linhas: Vec<f32>,
    grao: [Vec<f32>; 2],
    copia: Vec<u8>,
    pelicula: pelicula::Grelha,
}

/// Ruído de um ponto, igual no visor: só contas de inteiros de 32 bits.
fn ruido(x: u32, y: u32, n: u32) -> f32 {
    let mut v = x.wrapping_mul(0x8da6_b343) ^ y.wrapping_mul(0xd816_3841) ^ n.wrapping_mul(0xcb1a_b31f);
    v = (v ^ (v >> 15)).wrapping_mul(0x2c1b_3c6d);
    v = (v ^ (v >> 12)).wrapping_mul(0x297a_2d39);
    ((v ^ (v >> 15)) >> 16) as f32 / 65535.0
}

/// Quanto cada ponto está perto de um canto (0 no centro).
fn escuros(largura: usize, altura: usize) -> Vec<f32> {
    let mut v = Vec::with_capacity(largura * altura);
    for y in 0..altura {
        let b = ((y as f32 + 0.5) / altura as f32 - 0.5) * 2.0;
        for x in 0..largura {
            let u = ((x as f32 + 0.5) / largura as f32 - 0.5) * 2.0;
            let r = ((u * u + b * b) * 0.5).sqrt();
            let t = ((r - CANTOS_DESDE) / (1.0 - CANTOS_DESDE)).clamp(0.0, 1.0);
            v.push(t * t * (3.0 - 2.0 * t));
        }
    }
    v
}

impl Motor {
    pub fn novo(largura: usize, altura: usize, trechos: Vec<Trecho>, folhas: Vec<Folha>) -> Self {
        let escuro = if trechos.iter().any(|t| t.cantos > 0.0) { escuros(largura, altura) } else { vec![] };
        Motor { largura, altura, trechos, folhas, passagens: vec![], grandes: ((0, 0), vec![]), desde: 0, escuro, sem_camadas: Default::default() }
    }

    pub fn com_passagens(self, passagens: Vec<Passagem>, desde: usize) -> Self {
        // Os planos das passagens podem ser de outro bloco: contam também para os cantos.
        let falta = self.escuro.is_empty() && passagens.iter().any(|x| x.sai.cantos > 0.0 || x.entra.cantos > 0.0);
        let escuro = if falta { escuros(self.largura, self.altura) } else { self.escuro };
        Motor { passagens, desde, escuro, ..self }
    }

    pub fn com_grandes(self, medidas: (usize, usize), quais: Vec<std::ops::Range<usize>>) -> Self {
        Motor { grandes: (medidas, quais), ..self }
    }

    /// Tudo o que decide as imagens que saem daqui, para dar nome ao que já está feito (`corte/receita.rs`). Sem `..` de propósito: um
    /// campo novo não compila até se dizer se conta.
    pub fn receita(&self) -> String {
        let Motor { largura, altura, trechos, folhas, passagens, grandes, desde, escuro: _, sem_camadas: _ } = self;
        let ate = desde + trechos.iter().map(|t| t.imagens).sum::<usize>();
        let trecho = |t: &Trecho| {
            // A posição da folha na lista muda quando outro plano põe ou tira uma: vale o que ela tem desenhado.
            let quais: std::collections::BTreeSet<usize> = t.quadros.iter().flat_map(|q| &q.desenhos).map(|d| d.folha).collect();
            let mut t = t.clone();
            t.quadros.iter_mut().flat_map(|q| &mut q.desenhos).for_each(|d| d.folha = quais.range(..d.folha).count());
            let desenhadas: Vec<u64> = quais.iter().map(|k| crate::corte::copias::fnv1a_bytes(&folhas[*k].niveis[0])).collect();
            format!("{t:?}{desenhadas:?}")
        };
        let mut v = vec![format!("{largura}x{altura} {desde}")];
        v.extend(trechos.iter().map(trecho));
        v.extend(passagens.iter().filter(|x| x.janela.inicio < ate && x.janela.fim > *desde).map(|x| format!("{:?}{}{}", x.janela, trecho(&x.sai), trecho(&x.entra))));
        if !grandes.1.is_empty() {
            v.push(format!("{grandes:?}"));
        }
        v.join("\n")
    }

    pub fn ficou_sem_camadas(&self) -> bool {
        self.sem_camadas.load(std::sync::atomic::Ordering::Relaxed)
    }

    /// Bytes do fotograma grande que é preciso ler para a imagem `n`; `None` = não há.
    pub fn grande(&self, n: usize) -> Option<usize> {
        let ((l, a), quais) = &self.grandes;
        quais.iter().any(|q| q.contains(&(n + self.desde))).then_some(l * a * 3)
    }

    /// A passagem em que o fotograma `n` está: é preciso ler também o outro plano.
    pub fn passagem(&self, n: usize) -> Option<&Passagem> {
        let n = n + self.desde;
        self.passagens.iter().find(|x| (x.janela.inicio..x.janela.fim).contains(&n))
    }

    /// Trata o fotograma `n`; numa passagem, `outro` é o fotograma do outro plano no mesmo instante.
    pub fn tratar_e_juntar(&self, n: usize, imagem: &mut [u8], outro: Option<&mut Vec<u8>>, grande: Option<&[u8]>, r: &mut Rascunho) {
        self.tratar_com(n, imagem, grande, r);
        let (Some(x), Some(outro)) = (self.passagem(n), outro) else { return };
        let no_video = n + self.desde;
        let do_corte = no_video as i64 - x.janela.corte as i64;
        // Antes do corte o outro é o que entra (ainda por começar); depois, o que sai (já acabado).
        let (t, no_clip) = if do_corte < 0 { (&x.entra, do_corte) } else { (&x.sai, x.sai.imagens as i64 + do_corte) };
        self.tratar_no_trecho(t, no_clip, no_video, outro, None, r);
        transicoes::juntar(imagem, outro, self.largura, self.altura, &x.janela, no_video);
    }

    pub fn bytes_por_imagem(&self) -> usize {
        self.largura * self.altura * 3
    }

    /// Trata o fotograma `n` (contado desde o início dos trechos). Fora deles não mexe.
    pub fn tratar(&self, n: usize, imagem: &mut [u8], r: &mut Rascunho) {
        self.tratar_com(n, imagem, None, r);
    }

    fn tratar_com(&self, n: usize, imagem: &mut [u8], grande: Option<&[u8]>, r: &mut Rascunho) {
        let mut inicio = 0;
        let Some(t) = self.trechos.iter().find(|t| {
            inicio += t.imagens;
            n < inicio
        }) else {
            return;
        };
        self.tratar_no_trecho(t, (n + t.imagens - inicio) as i64, n + self.desde, imagem, grande, r);
    }

    /// `no_clip` pode ser negativo ou passar do fim: são os fotogramas a mais de uma passagem. `n` conta desde o princípio do vídeo: é
    /// dele que sai o grão, que assim não recomeça em cada bloco.
    fn tratar_no_trecho(&self, t: &Trecho, no_clip: i64, n: usize, imagem: &mut [u8], grande: Option<&[u8]>, r: &mut Rascunho) {
        let (l, a) = (self.largura, self.altura);
        let quadro = usize::try_from(no_clip + t.antes as i64).ok().and_then(|k| t.quadros.get(k));
        let grande = grande.map(|g| (g, self.grandes.0 .0, self.grandes.0 .1));
        // Com o fotograma grande lê-se sempre dele, mesmo parado: senão notava-se a troca quando a câmara arranca.
        let parada = grande.map(|_| [1.0, 0.0, 0.0, 0.0, 1.0, 0.0]);
        if let Some(m) = quadro.and_then(|q| q.base).or(parada) {
            r.copia.clear();
            r.copia.extend_from_slice(imagem);
            let rasto = quadro.and_then(|q| q.rasto);
            let (de, dl, da) = grande.map_or((&r.copia[..], l, a), |g| (g.0, g.1, g.2));
            for (de, para) in de.chunks_exact(dl * da).zip(imagem.chunks_exact_mut(l * a)) {
                mover(de, (dl, da), para, (l, a), &m, rasto);
            }
        }
        let desenhos = quadro.map_or(&[][..], |q| &q.desenhos);
        let com_luz = quadro.and_then(|q| q.luz).filter(|z| z.muda());
        let com_cena = quadro.and_then(|q| q.cena);
        let camadas = quadro.and_then(|q| q.separacao.as_ref()).filter(|z| z.quanto > 0.0);
        let com_pelicula = t.halo > 0.0 || t.profundidade > 0.0;
        if desenhos.is_empty() && com_luz.is_none() && com_cena.is_none() && camadas.is_none() && !com_pelicula {
            return self.acabar(t, n, imagem, r, true, true);
        }
        // A luz e os efeitos ficam por cima da nitidez e dos cantos, e por baixo do grão.
        self.acabar(t, n, imagem, r, true, false);
        if let Some(z) = &com_luz {
            luz::iluminar(imagem, l, a, z);
        }
        if let Some(z) = &com_cena {
            cena::aplicar(imagem, l, a, z);
        }
        let mascaras = camadas.and_then(|z| {
            let m = z.ficheiro.ler(z.n).inspect_err(|_| self.sem_camadas.store(true, std::sync::atomic::Ordering::Relaxed));
            Some((z, m.ok()?))
        });
        let mut placa = mascaras.as_ref().and_then(|(z, m)| crate::camadas::juntar::juntar(imagem, l, a, z, m, desenhos.iter().any(|d| d.mascara.is_some_and(|k| k.por_tras()))));
        for juntos in desenhos.chunk_by(|x, y| x.mascara == y.mascara) {
            let por = |imagem: &mut [u8]| juntos.iter().for_each(|d| desenhar(imagem, l, a, d, &self.folhas[d.folha]));
            match (juntos[0].mascara, &mascaras) {
                (Some(onde), Some((z, m))) => crate::camadas::juntar::mascarar(imagem, &mut placa, l, a, z, m, onde, por),
                _ => por(imagem),
            }
        }
        if com_pelicula {
            pelicula::aplicar(imagem, l, a, t.halo, t.profundidade, &mut r.pelicula);
        }
        self.acabar(t, n, imagem, r, false, true);
    }

    fn acabar(&self, t: &Trecho, n: usize, imagem: &mut [u8], r: &mut Rascunho, com_forma: bool, com_grao: bool) {
        let t = &Trecho {
            nitidez: if com_forma { t.nitidez } else { 0.0 },
            cantos: if com_forma { t.cantos } else { 0.0 },
            grao: if com_grao { t.grao } else { 0.0 },
            ..Trecho::default()
        };
        if t.sem_acabamento() {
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

/// Copia um plano com a base aplicada: cada ponto do vídeo lê-se de onde a transformação diz, entre os quatro píxeis mais
/// próximos. Fora do plano repete-se a borda. `de` pode ser maior do que o vídeo (`medidas`): aí cada ponto é a média de
/// quatro. `rasto` junta as posições entre a base de há meio obturador e esta.
fn mover(de: &[u8], (dl, da): (usize, usize), para: &mut [u8], (l, a): (usize, usize), m: &Plana, rasto: Option<(Plana, usize)>) {
    let (ml, ma) = ((dl - 1) as f32, (da - 1) as f32);
    let (ex, ey) = (dl as f32 / l as f32, da as f32 / a as f32);
    let k = rasto.map_or(1, |r| r.1);
    let bases: Vec<Plana> = (0..k)
        .map(|i| rasto.map_or(*m, |(antes, _)| { let q = if k == 1 { 1.0 } else { i as f32 / (k - 1) as f32 }; std::array::from_fn(|c| antes[c] + (m[c] - antes[c]) * q) }))
        .collect();
    let miudo: &[(f32, f32)] = if ex * m[0].hypot(m[3]) > 1.1 { &[(-0.25, -0.25), (0.25, -0.25), (-0.25, 0.25), (0.25, 0.25)] } else { &[(0.0, 0.0)] };
    let peso = 1.0 / (bases.len() * miudo.len()) as f32;
    if bases.iter().all(|m| m[1] == 0.0 && m[3] == 0.0) {
        return mover_a_direito(de, (dl, da), para, (l, a), &bases, if miudo.len() == 4 { &[-0.25, 0.25] } else { &[0.0] });
    }
    for (y, linha) in para.chunks_exact_mut(l).enumerate() {
        for (x, sai) in linha.iter_mut().enumerate() {
            let mut soma = 0.0;
            for m in &bases {
                for (sx, sy) in miudo {
                    let (px, py) = (x as f32 + 0.5 + sx, y as f32 + 0.5 + sy);
                    let u = ((m[0] * px + m[1] * py + m[2]) * ex - 0.5).clamp(0.0, ml);
                    let v = ((m[3] * px + m[4] * py + m[5]) * ey - 0.5).clamp(0.0, ma);
                    let (i, j) = (u as usize, v as usize);
                    let (fu, fv) = (u - i as f32, v - j as f32);
                    let (i1, j1) = ((i + 1).min(dl - 1), (j + 1).min(da - 1));
                    let em = |i: usize, j: usize| de[j * dl + i] as f32;
                    let cima = em(i, j) + (em(i1, j) - em(i, j)) * fu;
                    let baixo = em(i, j1) + (em(i1, j1) - em(i, j1)) * fu;
                    soma += cima + (baixo - cima) * fv;
                }
            }
            *sai = (soma * peso + 0.5) as u8;
        }
    }
}

/// O mesmo que `mover` quando não há rotação (a câmara nunca roda): as linhas e as colunas fazem-se à parte, e sai igual em
/// muito menos contas.
fn mover_a_direito(de: &[u8], (dl, da): (usize, usize), para: &mut [u8], (l, a): (usize, usize), bases: &[Plana], miudo: &[f32]) {
    // Entre que dois píxeis se lê cada ponto, e quanto vale o segundo.
    let onde = |escala: f32, desvio: f32, razao: f32, n: usize, max: usize| -> Vec<(usize, usize, f32)> {
        (0..n)
            .flat_map(|x| miudo.iter().map(move |s| ((escala * (x as f32 + 0.5 + s) + desvio) * razao - 0.5).clamp(0.0, (max - 1) as f32)))
            .map(|u| (u as usize, (u as usize + 1).min(max - 1), u - u.floor()))
            .collect()
    };
    let (ex, ey) = (dl as f32 / l as f32, da as f32 / a as f32);
    let eixos: Vec<_> = bases.iter().map(|m| (onde(m[0], m[2], ex, l, dl), onde(m[4], m[5], ey, a, da))).collect();
    let q = miudo.len();
    let peso = 1.0 / (bases.len() * q * q) as f32;
    let (mut junta, mut soma) = (vec![0.0f32; dl], vec![0.0f32; l]);
    for (y, linha) in para.chunks_exact_mut(l).enumerate() {
        soma.fill(0.0);
        for (colunas, linhas) in &eixos {
            junta.fill(0.0);
            for (j, j1, f) in &linhas[y * q..(y + 1) * q] {
                for ((s, c), b) in junta.iter_mut().zip(&de[j * dl..(j + 1) * dl]).zip(&de[j1 * dl..(j1 + 1) * dl]) {
                    *s += *c as f32 * (1.0 - f) + *b as f32 * f;
                }
            }
            for (s, pontos) in soma.iter_mut().zip(colunas.chunks_exact(q)) {
                *s += pontos.iter().map(|(i, i1, f)| junta[*i] * (1.0 - f) + junta[*i1] * f).sum::<f32>();
            }
        }
        for (sai, s) in linha.iter_mut().zip(&soma) {
            *sai = (s * peso + 0.5) as u8;
        }
    }
}

/// Lê a folha em (u, v), de 0 a 1, entre os quatro píxeis mais próximos. Fora dela não há nada.
fn ler(p: &[u8], l: usize, a: usize, u: f32, v: f32) -> [f32; 4] {
    if !(0.0..1.0).contains(&u) || !(0.0..1.0).contains(&v) {
        return [0.0; 4];
    }
    let (x, y) = ((u * l as f32 - 0.5).clamp(0.0, (l - 1) as f32), (v * a as f32 - 0.5).clamp(0.0, (a - 1) as f32));
    let (i, j) = (x as usize, y as usize);
    let (fx, fy) = (x - i as f32, y - j as f32);
    let (i1, j1) = ((i + 1).min(l - 1), (j + 1).min(a - 1));
    std::array::from_fn(|c| {
        let em = |i: usize, j: usize| p[(j * l + i) * 4 + c] as f32;
        let cima = em(i, j) + (em(i1, j) - em(i, j)) * fx;
        let baixo = em(i, j1) + (em(i1, j1) - em(i, j1)) * fx;
        (cima + (baixo - cima) * fy) / 255.0
    })
}

/// A caixa do vídeo (x0, y0, x1, y1) onde a folha pode tocar.
fn caixa(d: &Desenho, l: usize, a: usize) -> (usize, usize, usize, usize) {
    let (mut x0, mut y0, mut x1, mut y1) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
    for m in [&d.de, &d.ate] {
        let det = m[0] * m[4] - m[1] * m[3];
        for (u, v) in [(0.0, 0.0), (1.0, 0.0), (0.0, 1.0), (1.0, 1.0)] {
            let (p, q) = (u - m[2], v - m[5]);
            let (x, y) = ((m[4] * p - m[1] * q) / det, (m[0] * q - m[3] * p) / det);
            (x0, y0, x1, y1) = (x0.min(x), y0.min(y), x1.max(x), y1.max(y));
        }
    }
    let em = |v: f32, max: usize| v.clamp(0.0, max as f32) as usize;
    (em(x0 - 1.0, l), em(y0 - 1.0, a), em(x1 + 2.0, l), em(y1 + 2.0, a))
}

/// Junta uma folha ao fotograma. As misturas são as da placa gráfica, sobre valores de 0 a 1.
fn desenhar(imagem: &mut [u8], l: usize, a: usize, d: &Desenho, folha: &Folha) {
    let nivel = d.nivel.min(folha.niveis.len() - 1);
    let (p, fl, fa) = (&folha.niveis[nivel], folha.largura >> nivel, folha.altura >> nivel);
    let (x0, y0, x1, y1) = caixa(d, l, a);
    let passos: Vec<Plana> = (0..d.amostras)
        .map(|k| {
            let q = if d.amostras == 1 { 1.0 } else { k as f32 / (d.amostras - 1) as f32 };
            std::array::from_fn(|i| d.de[i] + (d.ate[i] - d.de[i]) * q)
        })
        .collect();
    let peso = d.opacidade / d.amostras as f32;
    for y in y0..y1 {
        for x in x0..x1 {
            let (px, py) = (x as f32 + 0.5, y as f32 + 0.5);
            let mut s = [0f32; 4];
            for m in &passos {
                let c = ler(p, fl, fa, m[0] * px + m[1] * py + m[2], m[3] * px + m[4] * py + m[5]);
                for (s, c) in s.iter_mut().zip(c) {
                    *s += c * peso;
                }
            }
            if s[3] <= 0.0 {
                continue;
            }
            // Planos por ordem G, B, R.
            for (plano, c) in [(2, s[0]), (0, s[1]), (1, s[2])] {
                let z = &mut imagem[plano * l * a + y * l + x];
                let f = *z as f32 / 255.0;
                let v = match d.mistura {
                    Mistura::Normal => f * (1.0 - s[3]) + c,
                    Mistura::Somar => f + c,
                    Mistura::Ecra => f + c - f * c,
                    Mistura::Escurecer => f * (1.0 - s[3] + c),
                    Mistura::Sobrepor => {
                        let k = c / s[3];
                        f * (1.0 - s[3]) + s[3] * if f < 0.5 { 2.0 * f * k } else { 1.0 - 2.0 * (1.0 - f) * (1.0 - k) }
                    }
                };
                *z = (v * 255.0 + 0.5) as u8;
            }
        }
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    fn tratar(t: Trecho, l: usize, a: usize, n: usize, imagem: &[u8]) -> Vec<u8> {
        let mut v = imagem.to_vec();
        Motor::novo(l, a, vec![t], vec![]).tratar(n, &mut v, &mut Rascunho::default());
        v
    }
    const NADA: Trecho = Trecho { imagens: 100, nitidez: 0.0, cantos: 0.0, grao: 0.0, halo: 0.0, profundidade: 0.0, quadros: vec![], antes: 0 };

    /// O grão conta-se pelo vídeo inteiro: um bloco que começa na imagem 7 tem o grão da imagem 7, e não o da primeira.
    #[test]
    fn o_grao_nao_recomeca_em_cada_bloco() {
        let liso = vec![120u8; 40 * 30 * 3];
        let com = Trecho { grao: 1.0, ..NADA };
        let bloco = Motor::novo(40, 30, vec![com.clone()], vec![]).com_passagens(vec![], 7);
        let mut v = liso.clone();
        bloco.tratar(2, &mut v, &mut Rascunho::default());
        assert_eq!(v, tratar(com.clone(), 40, 30, 9, &liso));
        assert_ne!(v, tratar(com, 40, 30, 2, &liso));
    }

    /// Sem rotação vai pelo caminho curto: tem de dar o mesmo que o comprido (que se força com uma rotação que não se vê).
    #[test]
    fn o_caminho_curto_da_o_mesmo() {
        let ((dl, da), (l, a)) = ((61, 97), (40, 64));
        let de: Vec<u8> = (0..dl * da).map(|k| (k * 7919 % 251) as u8).collect();
        for (m, rasto) in [([0.8, 0.0, 3.3, 0.0, 0.8, 5.1], None), ([0.7, 0.0, 6.0, 0.0, 0.7, 9.0], Some(([0.95, 0.0, 1.0, 0.0, 0.95, 1.6], 5)))] {
            let (mut curto, mut comprido) = (vec![0; l * a], vec![0; l * a]);
            mover(&de, (dl, da), &mut curto, (l, a), &m, rasto);
            let roda = |mut m: Plana| { m[1] = 1e-7; m };
            mover(&de, (dl, da), &mut comprido, (l, a), &roda(m), rasto.map(|(r, k)| (roda(r), k)));
            assert!(curto.iter().zip(&comprido).all(|(x, y)| x.abs_diff(*y) <= 1), "{rasto:?}");
        }
    }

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
        let m = Motor::novo(8, 8, vec![Trecho { imagens: 2, ..NADA }, Trecho { imagens: 3, cantos: 1.0, ..NADA }], vec![]);
        let muda = |n| {
            let mut v = vec![200u8; 8 * 8 * 3];
            m.tratar(n, &mut v, &mut Rascunho::default());
            v[0] != 200
        };
        assert_eq!([0, 1, 2, 4, 5].map(muda), [false, false, true, true, false]);
    }

    #[test]
    fn zoom_e_desenho_por_cima() {
        let (l, a) = (64, 64);
        // Um ponto claro a 8 píxeis do centro: com zoom a 200% fica a 16.
        let mut f = vec![20u8; l * a * 3];
        for k in 0..3 {
            for (x, y) in [(39, 31), (40, 31), (39, 32), (40, 32)] {
                f[k * l * a + y * l + x] = 220;
            }
        }
        let quadro = |base, desenhos| Trecho { imagens: 1, quadros: vec![Quadro { base, desenhos, ..Default::default() }], ..Trecho::default() };
        let mut v = f.clone();
        Motor::novo(l, a, vec![quadro(Some([0.5, 0.0, 16.0, 0.0, 0.5, 16.0]), vec![])], vec![]).tratar(0, &mut v, &mut Rascunho::default());
        assert!(v[32 * l + 48] > 200 && v[32 * l + 40] < 40, "{:?}", &v[32 * l + 36..32 * l + 54]);
        // Um quadrado branco de 16 píxeis ao centro, a 50%: mistura-se com o que lá está e não toca no resto.
        let branco = super::super::folhas::folha("branco", 64);
        let m = [1.0 / 16.0, 0.0, -1.5, 0.0, 1.0 / 16.0, -1.5];
        for (mistura, espera) in [(Mistura::Normal, 138), (Mistura::Somar, 148), (Mistura::Ecra, 138), (Mistura::Escurecer, 20), (Mistura::Sobrepor, 30)] {
            let d = Desenho { camada: 0, folha: 0, opacidade: 0.5, mistura, nivel: 0, amostras: 1, de: m, ate: m, mascara: None };
            let mut v = f.clone();
            Motor::novo(l, a, vec![quadro(None, vec![d])], vec![branco.clone()]).tratar(0, &mut v, &mut Rascunho::default());
            assert!((v[30 * l + 30] as i32 - espera).abs() <= 1, "{mistura:?}: {}", v[30 * l + 30]);
            assert_eq!((v[30 * l + 23], v[23 * l + 30], v[30 * l + 40]), (20, 20, 20));
        }
    }
}
