//! As folhas: os desenhos dos efeitos (estrela, ponto de brilho, nome do produto, branco), feitos uma vez aqui e usados
//! pelo visor e pela exportação. RGBA de 8 bits já multiplicado pela transparência, com versões cada vez mais pequenas
//! para o que se vê encolhido não cintilar. A chave diz o que é: `estrela`, `po`, `branco` `nome|#RRGGBB|texto` ou
//! `titulo|#RRGGBB|texto`.

use super::efeitos::Folhas;

const LETRA: &[u8] = include_bytes!("../../recursos/legendas/Montserrat_700Bold.ttf");
/// A letra do nome desenha-se ao dobro do tamanho a que se vê, para aguentar a escala.
const DOBRO: f32 = 2.0;
/// Tamanho da letra do nome, em parte da largura do vídeo.
const LETRA_DO_NOME: f32 = 0.06;
/// A do título, que é grande para se ver por trás de uma pessoa; um texto comprido encolhe até caber.
const LETRA_DO_TITULO: f32 = 0.24;
const LARGO_NO_MAXIMO: f32 = 0.92;

#[derive(Debug, Clone, PartialEq)]
pub struct Folha {
    pub largura: usize,
    pub altura: usize,
    /// O primeiro é o inteiro; cada um tem metade do anterior.
    pub niveis: Vec<Vec<u8>>,
}

impl Folha {
    /// `ponto(x, y)` dá RGBA de 0 a 1, com a cor por multiplicar. Largura e altura têm de dar para dividir ao meio.
    fn nova(largura: usize, altura: usize, niveis: u32, ponto: impl Fn(usize, usize) -> [f32; 4]) -> Self {
        let mut n = vec![Vec::with_capacity(largura * altura * 4)];
        for y in 0..altura {
            for x in 0..largura {
                let [r, g, b, a] = ponto(x, y);
                n[0].extend([r * a, g * a, b * a, a].map(|v| (v.clamp(0.0, 1.0) * 255.0).round() as u8));
            }
        }
        for k in 1..niveis {
            let (l, a) = (largura >> k, altura >> k);
            let maior = &n[k as usize - 1];
            let em = |x: usize, y: usize, c: usize| maior[(y * l * 2 + x) * 4 + c] as u32;
            let mut m = Vec::with_capacity(l * a * 4);
            for y in 0..a {
                for x in 0..l {
                    m.extend((0..4).map(|c| ((em(2 * x, 2 * y, c) + em(2 * x + 1, 2 * y, c) + em(2 * x, 2 * y + 1, c) + em(2 * x + 1, 2 * y + 1, c) + 2) / 4) as u8));
                }
            }
            n.push(m);
        }
        Folha { largura, altura, niveis: n }
    }
}

/// Estrela de quatro pontas com um halo suave, branca.
fn estrela() -> Folha {
    const L: usize = 512;
    Folha::nova(L, L, 7, |x, y| {
        let mut dentro = 0.0;
        for k in 0..16 {
            let em = |v: usize, s: usize| ((v as f32 + (s as f32 + 0.5) / 4.0) / L as f32 - 0.5).abs() * 2.04;
            let (u, v) = (em(x, k % 4), em(y, k / 4));
            dentro += f32::from(u.powf(0.45) + v.powf(0.45) < 1.0) / 16.0;
        }
        let r = ((x as f32 + 0.5) / L as f32 - 0.5).hypot((y as f32 + 0.5) / L as f32 - 0.5) * 2.0;
        let halo = 0.45 * (-(r / 0.34).powi(2)).exp() * (1.0 - r).max(0.0);
        [1.0, 1.0, 1.0, 1.0 - (1.0 - dentro) * (1.0 - halo)]
    })
}

/// Um grão de pó de brilho dourado: um ponto nítido de um terço da folha, com halo.
fn po() -> Folha {
    const L: usize = 64;
    Folha::nova(L, L, 5, |x, y| {
        let r = ((x as f32 + 0.5) / L as f32 - 0.5).hypot((y as f32 + 0.5) / L as f32 - 0.5) * 6.0;
        let ponto = (1.2 - r).clamp(0.0, 0.4) / 0.4;
        [1.0, 0.914, 0.722, (ponto + 0.35 * (-(r / 1.3).powi(2)).exp() * (1.0 - r / 3.0).max(0.0)).min(1.0)]
    })
}

fn cor(hex: &str) -> [f32; 3] {
    let v = u32::from_str_radix(hex.trim_start_matches('#'), 16).ok().filter(|_| hex.len() == 7).unwrap_or(0x00E6_0F7D);
    [16, 8, 0].map(|s| ((v >> s) & 255) as f32 / 255.0)
}

/// Um texto numa linha, com uma margem à volta: as medidas da folha, a largura das letras e quanta tinta há em cada ponto.
struct Escrito {
    l: usize,
    a: usize,
    largura: f32,
    tinta: Vec<f32>,
}
const NIVEIS_DO_TEXTO: u32 = 5;

fn letra_da_marca() -> fontdue::Font {
    fontdue::Font::from_bytes(LETRA, fontdue::FontSettings::default()).expect("letra incluída no programa")
}

/// `letra` é o tamanho da letra em píxeis; `borda` o que sobra de cada lado, `linha` a altura.
fn escrever(fonte: &fontdue::Font, texto: &str, letra: f32, borda: f32, linha: f32) -> Escrito {
    // As letras seguidas, com o aperto entre pares (kerning) que a letra pede.
    let mut x = 0.0;
    let mut antes = None;
    let letras: Vec<_> = texto
        .chars()
        .take(60)
        .map(|c| {
            x += antes.and_then(|a| fonte.horizontal_kern(a, c, letra)).unwrap_or(0.0);
            antes = Some(c);
            let (m, pontos) = fonte.rasterize(c, letra);
            let onde = x;
            x += m.advance_width;
            (onde, m, pontos)
        })
        .collect();
    let inteiro = |v: f32| (v.ceil() as usize).next_multiple_of(1 << (NIVEIS_DO_TEXTO - 1));
    let (l, a) = (inteiro(x + 2.0 * borda), inteiro(linha));
    let comeco = l as f32 / 2.0 - x / 2.0;
    // A linha de base que põe as maiúsculas ao centro.
    let base = a as f32 / 2.0 + fonte.metrics('H', letra).height as f32 / 2.0;
    let mut tinta = vec![0f32; l * a];
    for (onde, m, pontos) in &letras {
        let (x0, y0) = ((comeco + onde + m.xmin as f32).round() as i32, (base - m.ymin as f32 - m.height as f32).round() as i32);
        for (k, v) in pontos.iter().enumerate() {
            let (px, py) = (x0 + (k % m.width) as i32, y0 + (k / m.width) as i32);
            if (0..l as i32).contains(&px) && (0..a as i32).contains(&py) {
                let t = &mut tinta[py as usize * l + px as usize];
                *t = t.max(f32::from(*v) / 255.0);
            }
        }
    }
    Escrito { l, a, largura: x, tinta }
}

/// Letras grandes, sem nada à volta. `largura` é a do vídeo.
fn titulo(de_que_cor: &str, texto: &str, largura: f32) -> Folha {
    let fonte = letra_da_marca();
    let cem = escrever(&fonte, texto, 100.0, 0.0, 16.0).largura.max(1.0);
    let letra = (largura * LETRA_DO_TITULO).min(largura * LARGO_NO_MAXIMO * 0.96 * 100.0 / cem) * DOBRO;
    let e = escrever(&fonte, texto, letra, 16.0, letra * 1.45);
    let c = cor(de_que_cor);
    Folha::nova(e.l, e.a, NIVEIS_DO_TEXTO, |x, y| [c[0], c[1], c[2], e.tinta[y * e.l + x]])
}

/// O nome do produto numa pastilha da cor da marca. `letra` é o tamanho da letra em píxeis.
fn nome(fundo: &str, texto: &str, letra: f32) -> Folha {
    let (borda, entrelinha) = (letra * 0.8, letra * 1.7);
    // Uma margem transparente à volta: a borda da pastilha fica suave também encolhida.
    let margem = 16.0;
    let Escrito { l, a, largura: x, tinta } = escrever(&letra_da_marca(), texto, letra, borda + margem, entrelinha + 2.0 * margem);
    let (meio_l, meio_a, raio) = (l as f32 / 2.0, a as f32 / 2.0, entrelinha / 2.0);
    let f = cor(fundo);
    // Letra branca, ou escura se a cor da marca for clara.
    let clara = 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2] > 0.62;
    let letra_cor = if clara { cor("#17171C") } else { [1.0; 3] };
    Folha::nova(l, a, NIVEIS_DO_TEXTO, |px, py| {
        let dx = ((px as f32 + 0.5 - meio_l).abs() - (x / 2.0 + borda - raio)).max(0.0);
        let dy = py as f32 + 0.5 - meio_a;
        let pastilha = (raio - dx.hypot(dy) + 0.5).clamp(0.0, 1.0);
        let t = tinta[py * l + px];
        let c = std::array::from_fn::<f32, 3, _>(|i| f[i] + (letra_cor[i] - f[i]) * t);
        [c[0], c[1], c[2], pastilha]
    })
}

/// As folhas de uma exportação, ou de um pedido do visor. Cada chave desenha-se uma vez.
#[derive(Debug, Default)]
pub struct Caderno {
    pub chaves: Vec<String>,
    pub folhas: Vec<Folha>,
}

pub fn folha(chave: &str, largura_do_video: u32) -> Folha {
    match chave.split('|').next() {
        Some("estrela") => estrela(),
        Some("po") => po(),
        Some("nome") => {
            let mut partes = chave.splitn(3, '|').skip(1);
            let (fundo, texto) = (partes.next().unwrap_or_default(), partes.next().unwrap_or_default());
            nome(fundo, texto, largura_do_video as f32 * LETRA_DO_NOME * DOBRO)
        }
        Some("titulo") => {
            let mut partes = chave.splitn(3, '|').skip(1);
            let (cor, texto) = (partes.next().unwrap_or_default(), partes.next().unwrap_or_default());
            titulo(cor, texto, largura_do_video as f32)
        }
        _ => Folha::nova(4, 4, 1, |_, _| [1.0; 4]),
    }
}

impl Folhas for Caderno {
    fn folha(&mut self, chave: &str, largura_do_video: u32) -> (usize, (f64, f64), (f64, f64)) {
        let i = self.chaves.iter().position(|c| c == chave).unwrap_or_else(|| {
            self.chaves.push(chave.to_string());
            self.folhas.push(folha(chave, largura_do_video));
            self.chaves.len() - 1
        });
        let (l, a) = (self.folhas[i].largura as f64, self.folhas[i].altura as f64);
        let w = largura_do_video as f64;
        let no_video = if chave == "estrela" {
            (w * 0.22, w * 0.22)
        } else {
            // Um nome comprido encolhe até caber no quadro.
            let k = (1.0 / DOBRO as f64).min(w * LARGO_NO_MAXIMO as f64 / l);
            (l * k, a * k)
        };
        (i, (l, a), no_video)
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn estrela_ponto_e_branco() {
        let e = folha("estrela", 1080);
        let alfa = |x: usize, y: usize| e.niveis[0][(y * 512 + x) * 4 + 3];
        assert!(alfa(256, 256) > 250 && alfa(256, 40) > 100 && alfa(80, 80) < 10 && alfa(0, 0) == 0);
        assert_eq!((e.niveis.len(), e.niveis[6].len()), (7, 8 * 8 * 4));
        let p = folha("po", 1080);
        assert!(p.niveis[0][(32 * 64 + 32) * 4 + 3] == 255 && p.niveis[0][3] == 0);
        assert_eq!(folha("branco", 1080).niveis, vec![vec![255u8; 64]]);
    }

    #[test]
    fn titulo_grande_que_cabe_sempre() {
        let curto = folha("titulo|#FFFFFF|NOVO", 1080);
        let comprido = folha("titulo|#E60F7D|Um título mesmo muito comprido para um vídeo ao alto", 1080);
        assert!(curto.altura > 2 * comprido.altura && curto.largura <= 2160 && comprido.largura <= 2160, "{} {} {}", curto.altura, comprido.altura, comprido.largura);
        assert!(curto.niveis[0].chunks_exact(4).any(|p| p[3] == 255) && curto.niveis[0][3] == 0);
    }

    #[test]
    fn nome_com_acentos_na_cor_da_marca() {
        let f = folha("nome|#E60F7D|Verniz Açaí", 1080);
        let ponto = |x: usize, y: usize| &f.niveis[0][(y * f.largura + x) * 4..][..4];
        let meio = f.altura / 2;
        assert_eq!(ponto(f.largura / 2, 22), [230, 15, 125, 255], "a pastilha tem a cor da marca");
        assert_eq!(ponto(0, 0), [0; 4]);
        assert!((0..f.largura).any(|x| ponto(x, meio)[..3] == [255; 3]), "a letra é branca");
        // Numa cor clara a letra fica escura.
        let c = folha("nome|#FFE3EC|Rosa", 1080);
        assert!(c.niveis[0].chunks(4).any(|p| p == [23, 23, 28, 255]));
        // Um nome comprido cabe no quadro; uma cor estragada não rebenta.
        let mut k = Caderno::default();
        let (_, _, (l, _)) = k.folha("nome|xpto|Um nome de produto mesmo muito comprido para um vídeo ao alto", 1080);
        assert!(l <= 1080.0 * 0.921);
        assert_eq!(k.folha("estrela", 1080).0, 1);
        assert_eq!(k.folha("estrela", 1080).0, 1);
    }
}
