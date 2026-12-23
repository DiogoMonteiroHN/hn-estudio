//! Efeitos por cima de um clip: brilho na unha, nome do produto, zoom, pó de brilho e flash. Aqui calcula-se, fotograma a
//! fotograma, ONDE e COMO se desenha cada coisa; quem desenha é o visor (`motor.ts`) e a exportação (`motor.rs`), a partir
//! da mesma lista. Os desenhos (estrela, nome…) também nascem aqui, uma vez (`folhas.rs`).

use super::luz::{self, LuzNoQuadro};
use super::realizar::Camara;
use crate::projecto::{Camada, Chave, Clip, ImagemDoClip, Projecto, Seguimento};

/// Uma transformação plana: `x' = a·x + b·y + c`, `y' = d·x + e·y + f`.
pub type Plana = [f32; 6];

#[derive(Debug, Clone, PartialEq)]
pub struct Desenho {
    /// De que camada é (a ordem em `ImagemDoClip::camadas`): o ecrã usa-a para se poder arrastar no vídeo.
    pub camada: usize,
    /// Índice na lista de folhas.
    pub folha: usize,
    pub opacidade: f32,
    pub mistura: Mistura,
    /// Redução da folha a usar (0 = inteira, 1 = metade…).
    pub nivel: usize,
    /// Quantas posições se juntam entre `de` e `ate` (desfoque de movimento); 1 = parado.
    pub amostras: usize,
    /// Do píxel do vídeo para a folha (0 a 1), no princípio e no fim do movimento.
    pub de: Plana,
    pub ate: Plana,
    /// Só se vê numa das camadas do plano; `None` = por cima de tudo.
    pub mascara: Option<crate::camadas::juntar::MascaraPosta>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum Mistura {
    Normal = 0,
    Somar = 1,
    Ecra = 2,
    Escurecer = 3,
    Sobrepor = 4,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Quadro {
    /// Do píxel do vídeo para o píxel do plano (zoom); `None` = o plano como está.
    pub base: Option<Plana>,
    /// Num movimento rápido: a base no princípio do obturador, e quantas posições se juntam até `base`.
    pub rasto: Option<(Plana, usize)>,
    pub luz: Option<LuzNoQuadro>,
    /// Pessoa e fundo tratados à parte (`crate::camadas`).
    pub separacao: Option<crate::camadas::juntar::NoQuadro>,
    pub desenhos: Vec<Desenho>,
}

const PARTICULAS: usize = 38;
/// Mais do que isto de posições no desfoque não se nota.
const AMOSTRAS: usize = 24;

// ── Keyframes ──

/// `y` da curva cubic-bezier (0,0)–(b0,b1)–(b2,b3)–(1,1) em `x`.
pub(super) fn bezier(b: [f64; 4], x: f64) -> f64 {
    if x <= 0.0 || x >= 1.0 {
        return x.clamp(0.0, 1.0);
    }
    let em = |p: f64, q: f64, u: f64| 3.0 * u * (1.0 - u) * (1.0 - u) * p + 3.0 * u * u * (1.0 - u) * q + u * u * u;
    let (mut a, mut z, mut u) = (0.0, 1.0, x);
    for _ in 0..24 {
        u = (a + z) / 2.0;
        if em(b[0], b[2], u) < x { a = u } else { z = u }
    }
    em(b[1], b[3], u)
}

/// O valor de uma propriedade em `t` ms do clip.
fn valor(c: &Camada, propriedade: &str, normal: f64, t: f64) -> f64 {
    valor_em(&c.chaves, propriedade, normal, t)
}

pub(crate) fn valor_em(chaves: &[Chave], propriedade: &str, normal: f64, t: f64) -> f64 {
    let mut chaves = chaves.iter().filter(|k| k.propriedade == propriedade);
    let Some(mut antes) = chaves.next() else { return normal };
    if t <= antes.tempo_ms as f64 {
        return antes.valor;
    }
    for k in chaves {
        if t < k.tempo_ms as f64 {
            let x = (t - antes.tempo_ms as f64) / (k.tempo_ms - antes.tempo_ms) as f64;
            return antes.valor + (k.valor - antes.valor) * antes.curva.map_or(x, |b| bezier(b, x));
        }
        antes = k;
    }
    antes.valor
}

// ── O que é preciso saber do projecto ──

struct Cena<'a> {
    /// Medidas do vídeo final.
    w: f64,
    h: f64,
    /// Do fotograma do bruto (0 a 1) para o vídeo: encher o quadro e cortar ao centro.
    bruto: (f64, f64),
    clip: &'a Clip,
    tempo: Option<super::tempo::Tempo>,
    inicio_ms: f64,
    seguir: Option<&'a Seguimento>,
    batidas: Vec<f64>,
}

impl Cena<'_> {
    fn no_bruto(&self, t: f64) -> f64 {
        self.clip.entrada_ms as f64 + self.tempo.as_ref().map_or(t, |x| x.mostra(t)) * self.clip.velocidade
    }

    /// 1 na maior parte do tempo; salta em cada batida e volta devagar.
    fn pulso(&self, quanto: f64, t: f64) -> f64 {
        let agora = self.inicio_ms + t;
        // Meia imagem de folga: a batida cai entre dois fotogramas.
        let ultima = self.batidas.iter().rev().find(|b| **b <= agora + 8.0);
        ultima.map_or(1.0, |b| 1.0 + quanto / 100.0 * (-(agora - b).max(0.0) / 1000.0 * 6.0).exp())
    }

    /// Onde a camada se prende, em píxeis do vídeo sem zoom: a unha, ou o centro.
    fn ancora(&self, segue: bool, t: f64) -> (f64, f64) {
        let centro = (self.w / 2.0, self.h / 2.0);
        let Some(p) = self.seguir.filter(|_| segue).map(|s| &s.pontos).filter(|p| !p.is_empty()) else { return centro };
        let ms = self.no_bruto(t);
        let i = p.partition_point(|x| x[0] <= ms);
        let (x, y) = match (i.checked_sub(1).map(|k| p[k]), p.get(i)) {
            (Some(a), Some(b)) => {
                let q = (ms - a[0]) / (b[0] - a[0]).max(1e-9);
                (a[1] + (b[1] - a[1]) * q, a[2] + (b[2] - a[2]) * q)
            }
            (Some(a), None) => (a[1], a[2]),
            (None, Some(b)) => (b[1], b[2]),
            (None, None) => unreachable!(),
        };
        (centro.0 + (x - 0.5) * self.bruto.0, centro.1 + (y - 0.5) * self.bruto.1)
    }
}

/// Zoom: do plano para o vídeo, à volta do centro.
#[derive(Clone, Copy)]
struct Zoom {
    escala: f64,
    seno: f64,
    cosseno: f64,
    desvio: (f64, f64),
}

impl Zoom {
    fn novo(cena: &Cena, c: &Camada, t: f64) -> Self {
        let (seno, cosseno) = valor(c, "rotacao", 0.0, t).to_radians().sin_cos();
        let desvio = (valor(c, "x", 0.0, t) / 100.0 * cena.w, valor(c, "y", 0.0, t) / 100.0 * cena.h);
        let pedida = valor(c, "escala", 100.0, t) / 100.0 * cena.pulso(c.pulsar, t);
        // Nunca se vê para lá do plano: cresce o que for preciso para tapar o quadro, também rodado ou desviado.
        let (mw, mh) = (cena.w / 2.0, cena.h / 2.0);
        let (dx, dy) = (cosseno * desvio.0 + seno * desvio.1, -seno * desvio.0 + cosseno * desvio.1);
        let tapa_w = (mw * cosseno.abs() + mh * seno.abs() + dx.abs()) / mw;
        let tapa_h = (mw * seno.abs() + mh * cosseno.abs() + dy.abs()) / mh;
        Zoom { escala: pedida.max(tapa_w).max(tapa_h), seno, cosseno, desvio }
    }

    /// Este por cima de `dentro`: primeiro mexe a câmara, depois o efeito.
    fn por_cima_de(self, dentro: Zoom) -> Zoom {
        let (x, y) = (dentro.desvio.0 * self.escala, dentro.desvio.1 * self.escala);
        let desvio = (self.desvio.0 + self.cosseno * x - self.seno * y, self.desvio.1 + self.seno * x + self.cosseno * y);
        let (seno, cosseno) = (self.seno * dentro.cosseno + self.cosseno * dentro.seno, self.cosseno * dentro.cosseno - self.seno * dentro.seno);
        Zoom { escala: self.escala * dentro.escala, desvio, seno, cosseno }
    }

    fn da_camara(c: &Camara, t: f64) -> Zoom {
        let (escala, desvio) = c.em(t);
        Zoom { escala, seno: 0.0, cosseno: 1.0, desvio }
    }

    /// Tirar o tremor: conta antes de tudo o resto.
    fn do_estavel(escala: f64, (roda, desvio): (f64, (f64, f64))) -> Zoom {
        let (seno, cosseno) = roda.sin_cos();
        Zoom { escala, seno, cosseno, desvio }
    }

    fn para_o_video(&self, cena: &Cena, (x, y): (f64, f64)) -> (f64, f64) {
        let (x, y) = ((x - cena.w / 2.0) * self.escala, (y - cena.h / 2.0) * self.escala);
        (
            cena.w / 2.0 + self.desvio.0 + self.cosseno * x - self.seno * y,
            cena.h / 2.0 + self.desvio.1 + self.seno * x + self.cosseno * y,
        )
    }

    /// Do vídeo para o plano, em píxeis.
    fn inversa(&self, cena: &Cena) -> Plana {
        self.inversa_em((cena.w, cena.h)).map(|v| v as f32)
    }

    fn inversa_em(&self, (w, h): (f64, f64)) -> [f64; 6] {
        let (c, s) = (self.cosseno / self.escala, self.seno / self.escala);
        let (ox, oy) = (w / 2.0 + self.desvio.0, h / 2.0 + self.desvio.1);
        [c, s, w / 2.0 - c * ox - s * oy, -s, c, h / 2.0 + s * ox - c * oy]
    }

    fn parado(&self) -> bool {
        (self.escala - 1.0).abs() < 1e-5 && self.seno.abs() < 1e-6 && self.desvio.0.abs() + self.desvio.1.abs() < 1e-3
    }
}

// ── A lista de desenhos ──

/// Uma folha posta no vídeo: centro, medidas (px) e rotação (seno, cosseno).
#[derive(Clone, Copy)]
struct Posta {
    centro: (f64, f64),
    medidas: (f64, f64),
    rotacao: (f64, f64),
}

impl Posta {
    /// Do píxel do vídeo para a folha, de 0 a 1.
    fn inversa(&self) -> Plana {
        let ((s, c), (w, h), (x, y)) = (self.rotacao, self.medidas, self.centro);
        [c / w, s / w, 0.5 - (c * x + s * y) / w, -s / h, c / h, 0.5 - (-s * x + c * y) / h].map(|v| v as f32)
    }

    /// Quanto andam os cantos entre as duas, em píxeis.
    fn distancia(&self, o: &Posta) -> f64 {
        let canto = |p: &Posta, sx: f64, sy: f64| {
            let (x, y) = (sx * p.medidas.0 / 2.0, sy * p.medidas.1 / 2.0);
            let (s, c) = p.rotacao;
            (p.centro.0 + c * x - s * y, p.centro.1 + s * x + c * y)
        };
        [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)]
            .iter()
            .map(|&(sx, sy)| {
                let (a, b) = (canto(self, sx, sy), canto(o, sx, sy));
                (a.0 - b.0).hypot(a.1 - b.1)
            })
            .fold(0.0, f64::max)
    }
}

/// Número sempre igual entre 0 e 1 para a partícula `n`.
fn acaso(n: usize, k: f64) -> f64 {
    ((n as f64 * k).sin() * 43_758.5).abs().fract()
}

fn mistura(nome: &str) -> Mistura {
    match nome {
        "somar" => Mistura::Somar,
        "ecra" => Mistura::Ecra,
        "escurecer" => Mistura::Escurecer,
        "sobrepor" => Mistura::Sobrepor,
        _ => Mistura::Normal,
    }
}

/// Medidas de uma folha (px da folha e do vídeo a 100%), pela chave dela.
pub trait Folhas {
    /// Índice da folha, as medidas dela em píxeis e as que tem no vídeo a 100%.
    fn folha(&mut self, chave: &str, largura_do_video: u32) -> (usize, (f64, f64), (f64, f64));
}

/// A primeira imagem do plano quase nunca calha no princípio dele (ver `exportar::Conta`).
fn desvio_do_inicio(inicio_ms: i64, fps: f64) -> f64 {
    (inicio_ms as f64 / 1000.0 * fps).round() / fps * 1000.0 - inicio_ms as f64
}

/// A correcção de cada fotograma do bruto num plano estabilizado, e qual delas vai em cada uma das `imagens`
/// (`CabecalhoDosQuadros::estavel` e `corrigido`).
pub(super) fn correccoes(p: &Projecto, clip: &Clip, inicio_ms: i64, imagens: std::ops::Range<i64>) -> (Vec<[f64; 7]>, Vec<usize>) {
    let Some(e) = super::estabilizar::do_plano(p, clip) else { return (vec![], vec![]) };
    let fps = if p.destino.fps > 0.0 { p.destino.fps } else { 30.0 };
    let (tempo, desvio) = (super::tempo::do_plano(p, clip), desvio_do_inicio(inicio_ms, fps));
    let mostra: Vec<f64> = imagens.map(|i| crate::corte::exportar::no_bruto(clip, tempo.as_ref(), i, desvio, fps)).collect();
    let (de, ate) = mostra.iter().fold((clip.entrada_ms as f64, clip.saida_ms as f64), |(a, b), t| (a.min(*t), b.max(*t)));
    let mapas: Vec<[f64; 7]> = e.instantes(de, ate)
        .map(|t| {
            let m = Zoom::do_estavel(e.escala, e.do_fotograma(t)).inversa_em((p.destino.largura as f64, p.destino.altura as f64));
            [t, m[0], m[1], m[2], m[3], m[4], m[5]].map(|v| (v * 1e6).round() / 1e6)
        })
        .collect();
    let quais = mostra.iter().map(|ms| mapas.partition_point(|m| m[0] <= ms + crate::corte::exportar::FOLGA_DO_INSTANTE_MS).saturating_sub(1)).collect();
    (mapas, quais)
}

/// O que se desenha em cada fotograma de um clip. `inicio_ms` é onde o clip começa na linha do tempo. `imagens` pode começar
/// antes do clip e acabar depois (numa passagem): aí só contam o zoom e a luz, os efeitos são dos instantes dele.
pub fn do_clip(p: &Projecto, clip: &Clip, imagem: &ImagemDoClip, inicio_ms: i64, imagens: std::ops::Range<i64>, folhas: &mut dyn Folhas) -> Vec<Quadro> {
    let ligadas: Vec<(usize, &Camada)> = imagem.camadas.iter().enumerate().filter(|(_, c)| c.ligada).collect();
    let seguir = imagem.seguir.as_ref().filter(|s| s.serve(&clip.bruto_id));
    let luz = imagem.luz_da_unha().zip(seguir);
    let camara = imagem.movimento.as_ref().and_then(|m| Camara::nova(p, clip, m, seguir));
    let estavel = super::estabilizar::do_plano(p, clip);
    if ligadas.is_empty() && luz.is_none() && camara.is_none() && estavel.is_none() {
        return Vec::new();
    }
    let d = &p.destino;
    let (w, h) = (d.largura as f64, d.altura as f64);
    let media = p.brutos.iter().find(|b| b.id == clip.bruto_id).map(|b| &b.media);
    let (bw, bh) = media.and_then(|m| Some((m.largura? as f64, m.altura? as f64))).filter(|m| m.0 > 0.0 && m.1 > 0.0).unwrap_or((w, h));
    let encher = (w / bw).max(h / bh);
    let cena = Cena {
        w,
        h,
        bruto: (bw * encher, bh * encher),
        clip,
        tempo: super::tempo::do_plano(p, clip),
        inicio_ms: inicio_ms as f64,
        seguir,
        batidas: crate::ritmo::encaixe::batidas_na_linha(p).iter().map(|b| b.0 as f64).collect(),
    };
    let fps = if d.fps > 0.0 { d.fps } else { 30.0 };
    let quadro_ms = 1000.0 / fps;
    let dura = clip.duracao_ms() as f64;
    let desvio_ms = desvio_do_inicio(inicio_ms, fps);
    imagens
        .map(|i| {
            let t = i as f64 * quadro_ms;
            let mut q = Quadro::default();
            // O zoom é do plano inteiro: conta antes de tudo, e leva consigo o que está preso à unha.
            let zooms = |t: f64| {
                let efeito = ligadas.iter().filter(|(_, c)| c.tipo == "zoom").map(|(_, c)| Zoom::novo(&cena, c, t)).filter(|z| !z.parado()).last();
                let camara = camara.as_ref().map(|c| Zoom::da_camara(c, t)).filter(|z| !z.parado());
                match (efeito, camara) {
                    (Some(e), Some(c)) => Some(e.por_cima_de(c)),
                    (e, c) => e.or(c),
                }
            };
            let no_bruto = crate::corte::exportar::no_bruto(clip, cena.tempo.as_ref(), i, desvio_ms, fps);
            let firme = estavel.as_ref().map(|e| Zoom::do_estavel(e.escala, e.do_fotograma(no_bruto)));
            let com = |firme: Option<Zoom>, z: Option<Zoom>| match (z, firme) {
                (Some(z), Some(f)) => Some(z.por_cima_de(f)),
                (z, f) => z.or(f),
            };
            let zoom = com(firme, zooms(t));
            q.base = zoom.map(|z| z.inversa(&cena));
            if let (Some(z), true) = (zoom, camara.as_ref().is_some_and(Camara::com_rasto)) {
                // Obturador a 180°. Conta-se o canto que mais anda; num movimento lento não há rasto nenhum.
                let antes = com(firme, zooms(t - quadro_ms / 2.0)).unwrap_or(Zoom { escala: 1.0, seno: 0.0, cosseno: 1.0, desvio: (0.0, 0.0) });
                let anda = [(0.0, 0.0), (w, 0.0), (0.0, h), (w, h)].map(|c| { let (a, b) = (z.para_o_video(&cena, c), antes.para_o_video(&cena, c)); (a.0 - b.0).hypot(a.1 - b.1) }).into_iter().fold(0.0, f64::max);
                if anda > 2.0 {
                    q.rasto = Some((antes.inversa(&cena), ((anda / 2.0).ceil() as usize).clamp(2, 16)));
                }
            }
            q.luz = luz.map(|(l, s)| {
                let unha = cena.ancora(true, t);
                let (unha, escala, roda) = zoom.map_or((unha, 1.0, 0.0), |z| (z.para_o_video(&cena, unha), z.escala, z.seno.atan2(z.cosseno)));
                luz::no_quadro(l, luz::visivel(s, cena.no_bruto(t)), t, (w, h), unha, escala, roda)
            });
            for &(n, c) in ligadas.iter().filter(|(_, c)| c.tipo != "zoom" && i >= 0 && t < dura + quadro_ms) {
                desenhar(&cena, n, c, t, quadro_ms, &|t| com(estavel.as_ref().map(|e| Zoom::do_estavel(e.escala, e.entre(cena.no_bruto(t)))), zooms(t)), folhas, &mut q.desenhos);
            }
            q
        })
        .collect()
}

#[allow(clippy::too_many_arguments)]
fn desenhar(cena: &Cena, camada: usize, c: &Camada, t: f64, quadro_ms: f64, zooms: &dyn Fn(f64) -> Option<Zoom>, folhas: &mut dyn Folhas, sai: &mut Vec<Desenho>) {
    let opacidade = (valor(c, "opacidade", 100.0, t) / 100.0).clamp(0.0, 1.0);
    if opacidade < 0.002 {
        return;
    }
    let como = mistura(&c.mistura);
    let mascara = c.mascara.as_ref().and_then(crate::camadas::quadro::mascara);
    let largura = cena.w as u32;
    let posta = |t: f64, medidas: (f64, f64)| {
        let ancora = cena.ancora(c.segue, t);
        let (x, y) = zooms(t).map_or(ancora, |z| z.para_o_video(cena, ancora));
        let escala = valor(c, "escala", 100.0, t) / 100.0 * cena.pulso(c.pulsar, t);
        let mut centro = (x + valor(c, "x", 0.0, t) / 100.0 * cena.w, y + valor(c, "y", 0.0, t) / 100.0 * cena.h);
        if c.tipo == "nome" && c.segue {
            // Preso a uma unha junto à borda, o nome encosta e não sai do vídeo: tem de se ler.
            let dentro = |v: f64, meio: f64, max: f64| if 2.0 * meio < max { v.clamp(meio, max - meio) } else { max / 2.0 };
            centro = (dentro(centro.0, medidas.0 * escala / 2.0, cena.w), dentro(centro.1, medidas.1 * escala / 2.0, cena.h));
        }
        Posta {
            centro,
            medidas: (medidas.0 * escala, medidas.1 * escala),
            rotacao: valor(c, "rotacao", 0.0, t).to_radians().sin_cos(),
        }
    };
    let mut por = |folha: usize, px: (f64, f64), a: Posta, antes: Option<Posta>, opacidade: f64| {
        if a.medidas.0 < 0.5 || a.medidas.1 < 0.5 {
            return;
        }
        // Encolhida, lê-se de uma versão mais pequena da folha: sem isto cintilava.
        let nivel = (px.0 / a.medidas.0).log2().max(0.0).round() as usize;
        // Quem cresce do nada começa por não ter tamanho: aí não há movimento para desfocar.
        let antes = antes.filter(|b| b.medidas.0 >= 0.5 && b.medidas.1 >= 0.5).unwrap_or(a);
        let amostras = ((antes.distancia(&a) / 1.5).ceil() as usize).clamp(1, AMOSTRAS);
        sai.push(Desenho { camada, folha, opacidade: opacidade as f32, mistura: como, nivel, amostras, de: antes.inversa(), ate: a.inversa(), mascara });
    };
    let chave = match c.tipo.as_str() {
        "brilho" => "estrela".to_string(),
        "nome" if !c.texto.trim().is_empty() => format!("nome|{}|{}", c.cor.as_deref().unwrap_or("#E60F7D"), c.texto.trim()),
        "titulo" if !c.texto.trim().is_empty() => format!("titulo|{}|{}", c.cor.as_deref().unwrap_or("#FFFFFF"), c.texto.trim()),
        "flash" => {
            let (folha, px, _) = folhas.folha("branco", largura);
            por(folha, px, Posta { centro: (cena.w / 2.0, cena.h / 2.0), medidas: (cena.w * 2.0, cena.h * 2.0), rotacao: (0.0, 1.0) }, None, opacidade);
            return;
        }
        "po" => {
            let (folha, px, _) = folhas.folha("po", largura);
            let (s, dx, dy) = (posta(t, (1.0, 1.0)).medidas.0, valor(c, "x", 0.0, t) / 100.0 * cena.w, valor(c, "y", 0.0, t) / 100.0 * cena.h);
            // As medidas do desenho são as de um quadro de 90 × 160.
            let (u, seg) = (cena.w / 90.0, t / 1000.0);
            let alto = cena.h / u;
            for n in 0..PARTICULAS {
                let cai = |seg: f64| (acaso(n, 3.1) * (alto + 10.0) + seg * (5.0 + acaso(n, 7.7) * 9.0)).rem_euclid(alto + 10.0) - 5.0;
                let em = |seg: f64| ((acaso(n, 12.9) * 90.0 + (seg + n as f64).sin() * 2.0) * u + dx, cai(seg) * u + dy);
                let raio = (0.3 + acaso(n, 5.3) * 0.9) * s * u;
                // A folha tem um halo à volta do ponto: é 3 vezes maior do que ele.
                let a = Posta { centro: em(seg), medidas: (raio * 6.0, raio * 6.0), rotacao: (0.0, 1.0) };
                por(folha, px, a, None, opacidade * (0.35 + 0.65 * (seg * 3.0 + n as f64).sin().abs()));
            }
            return;
        }
        _ => return,
    };
    let (folha, px, medidas) = folhas.folha(&chave, largura);
    // Obturador a 180°: o movimento de meia imagem.
    let antes = c.desfoque.then(|| posta((t - quadro_ms / 2.0).max(0.0), medidas));
    por(folha, px, posta(t, medidas), antes, opacidade);
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::projecto::{novo, Bruto, Chave, Media, Original};

    struct Simples(Vec<String>);
    impl Folhas for Simples {
        fn folha(&mut self, chave: &str, _: u32) -> (usize, (f64, f64), (f64, f64)) {
            let i = self.0.iter().position(|c| c == chave).unwrap_or_else(|| {
                self.0.push(chave.into());
                self.0.len() - 1
            });
            (i, (512.0, 512.0), (200.0, 200.0))
        }
    }

    fn chave(propriedade: &str, tempo_ms: i64, valor: f64, curva: Option<[f64; 4]>) -> Chave {
        Chave { propriedade: propriedade.into(), tempo_ms, valor, curva }
    }
    fn camada(tipo: &str, chaves: Vec<Chave>) -> Camada {
        Camada { id: tipo.into(), tipo: tipo.into(), ligada: true, chaves, ..Default::default() }
    }
    fn clip() -> Clip {
        Clip { id: "c".into(), bruto_id: "b".into(), entrada_ms: 1000, saida_ms: 3000, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None }
    }
    fn projecto() -> Projecto {
        let mut p = novo("x", None);
        p.brutos.push(Bruto {
            id: "b".into(), nome: "b.mp4".into(), original: Original { caminho: "/b".into(), disco: None, tamanho_bytes: 0, modificado_em: None },
            comprimido: None, media: Media { duracao_ms: 5000, largura: Some(3840), altura: Some(2160), ..Default::default() }, claquete: None, ruido_da_sala: None,
        });
        p
    }
    fn fazer(p: &Projecto, i: ImagemDoClip) -> Vec<Quadro> {
        do_clip(p, &clip(), &i.limitada(), 0, 0..60, &mut Simples(vec![]))
    }
    /// Onde, no vídeo, está o centro da folha.
    fn centro(d: &Desenho) -> (f64, f64) {
        let [a, b, c, e, f, g] = d.ate.map(f64::from);
        let det = a * f - b * e;
        ((f * (0.5 - c) - b * (0.5 - g)) / det, (-e * (0.5 - c) + a * (0.5 - g)) / det)
    }

    #[test]
    fn keyframes_com_curva_e_sem_ela() {
        let c = camada("brilho", vec![chave("x", 0, 0.0, None), chave("x", 1000, 10.0, Some([0.34, 1.56, 0.64, 1.0])), chave("x", 2000, 20.0, None)]);
        assert_eq!([-5.0, 0.0, 500.0, 1000.0, 9000.0].map(|t| valor(&c, "x", 7.0, t)), [0.0, 0.0, 5.0, 10.0, 20.0]);
        assert!(valor(&c, "x", 7.0, 1800.0) > 20.0, "o ressalto passa do fim e volta");
        assert_eq!(valor(&c, "y", 7.0, 500.0), 7.0);
        assert!((bezier([0.42, 0.0, 0.58, 1.0], 0.5) - 0.5).abs() < 1e-6 && bezier([0.42, 0.0, 0.58, 1.0], 0.2) < 0.1);
    }

    #[test]
    fn segue_a_unha_no_quadro_cortado() {
        let mut c = camada("brilho", vec![]);
        c.segue = true;
        // Bruto deitado 16:9 num vídeo em pé: o quadro só apanha o meio. A unha anda do centro para a direita.
        let seguir = Some(Seguimento { pontos: vec![[1000.0, 0.5, 0.5], [2000.0, 0.6, 0.25]], perdida_ms: vec![], ..Default::default() });
        let q = fazer(&projecto(), ImagemDoClip { camadas: vec![c.clone()], seguir: seguir.clone(), ..Default::default() });
        let (x, y) = centro(&q[0].desenhos[0]);
        assert!((x - 540.0).abs() < 0.1 && (y - 960.0).abs() < 0.1, "{x} {y}");
        // 1920 de altura → o bruto fica com 3413 de largura: 0,1 são 341 píxeis.
        let (x, y) = centro(&q[30].desenhos[0]);
        assert!((x - 881.3).abs() < 0.5 && (y - 480.0).abs() < 0.5, "{x} {y}");
        let (x, _) = centro(&q[59].desenhos[0]);
        assert!((x - 881.3).abs() < 0.5, "depois do último ponto fica lá");
        // O nome encosta à borda em vez de sair (a folha dos testes tem 200 píxeis).
        let nome = Camada { segue: true, texto: "x".into(), ..camada("nome", vec![]) };
        let longe = Some(Seguimento { pontos: vec![[1000.0, 0.3, 0.5]], perdida_ms: vec![], ..Default::default() });
        let q = fazer(&projecto(), ImagemDoClip { camadas: vec![nome], seguir: longe, ..Default::default() });
        assert!((centro(&q[0].desenhos[0]).0 - 100.0).abs() < 0.1);
        // Com zoom a 200%, a unha afasta-se do centro para o dobro e o brilho vai com ela.
        let zoom = camada("zoom", vec![chave("escala", 0, 200.0, None)]);
        let q = fazer(&projecto(), ImagemDoClip { camadas: vec![zoom, c], seguir, ..Default::default() });
        let (x, y) = centro(&q[30].desenhos[0]);
        assert!((x - (540.0 + 682.7)).abs() < 1.0 && (y - 0.0).abs() < 1.0, "{x} {y}");
    }

    #[test]
    fn zoom_na_batida_e_nunca_com_bordas() {
        let mut p = projecto();
        crate::corte::musica::definir(&mut p, Some(serde_json::from_value(serde_json::json!({ "caminho": "/m.mp3", "nome": "m", "duracao_ms": 9000 })).unwrap()));
        p.ritmo.ficheiro = Some("/m.mp3".into());
        p.ritmo.batidas_ms = vec![500, 1000];
        p.linha_do_tempo.faixas[0].clips = vec![clip()];
        let mut z = camada("zoom", vec![]);
        z.pulsar = 10.0;
        let q = fazer(&p, ImagemDoClip { camadas: vec![z], ..Default::default() });
        assert!(q[14].base.is_none(), "antes da primeira batida não mexe");
        let escala = |i: usize| q[i].base.map_or(1.0, |b| 1.0 / b[0]);
        assert!((escala(15) - 1.1).abs() < 1e-3 && escala(20) < escala(15) && (escala(30) - 1.1).abs() < 1e-3);
        // Encolher, rodar ou desviar: os quatro cantos do vídeo continuam dentro do plano.
        let q = fazer(&p, ImagemDoClip { camadas: vec![camada("zoom", vec![chave("escala", 0, 50.0, None), chave("rotacao", 0, 20.0, None), chave("x", 0, 15.0, None)])], ..Default::default() });
        let [a, b, c, d, e, f] = q[0].base.unwrap();
        for (x, y) in [(0.0, 0.0), (1080.0, 0.0), (0.0, 1920.0), (1080.0, 1920.0)] {
            let (u, v) = (a * x + b * y + c, d * x + e * y + f);
            assert!((-0.1..=1080.1).contains(&u) && (-0.1..=1920.1).contains(&v), "{u} {v}");
        }
    }

    #[test]
    fn desfoque_so_quando_anda_e_nada_invisivel() {
        let mut c = camada("brilho", vec![chave("x", 0, 0.0, None), chave("x", 200, 50.0, None), chave("opacidade", 1000, 100.0, None), chave("opacidade", 1100, 0.0, None)]);
        c.desfoque = true;
        let q = fazer(&projecto(), ImagemDoClip { camadas: vec![c.clone()], ..Default::default() });
        assert!(q[3].desenhos[0].amostras > 10 && q[12].desenhos[0].amostras == 1 && q[40].desenhos.is_empty());
        c.desfoque = false;
        assert_eq!(fazer(&projecto(), ImagemDoClip { camadas: vec![c.clone()], ..Default::default() })[3].desenhos[0].amostras, 1);
        c.ligada = false;
        assert!(fazer(&projecto(), ImagemDoClip { camadas: vec![c], ..Default::default() }).is_empty());
        let po = fazer(&projecto(), ImagemDoClip { camadas: vec![camada("po", vec![])], ..Default::default() });
        assert_eq!(po[0].desenhos.len(), PARTICULAS);
        assert_eq!(po, fazer(&projecto(), ImagemDoClip { camadas: vec![camada("po", vec![])], ..Default::default() }), "sempre igual");
    }
}
