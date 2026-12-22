//! O que se faz às camadas em cada fotograma de um clip: do projecto para números. O visor e a exportação só os aplicam
//! (`juntar.rs`, `src/ecras/camadas/motor.ts`).

use crate::corte::exportar;
use super::juntar::{FocoPosto, LuzPosta, MascaraPosta, NoQuadro, LUZES};
use crate::imagem::efeitos::{valor_em, Plana, Quadro};
use crate::projecto::{Chave, Clip, Foco, ImagemDoClip, LuzDaCamada, MascaraDoEfeito, Projecto};

/// Quanto a cor da luz, a 100, puxa cada canal (os mesmos números de `imagem/luz.rs`).
const QUENTE: f64 = 0.15;
const TINTA: f64 = 0.1;

fn cor_da_luz(l: &LuzDaCamada) -> [f32; 3] {
    let (q, g) = (l.temperatura / 100.0 * QUENTE, l.tinta / 100.0 * TINTA);
    let c = [1.0 + q, 1.0 - g, 1.0 - q];
    let y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    c.map(|v| (v / y) as f32)
}

/// `#RRGGBB`, com o canal mais forte a 1.
fn da_cor(cor: &str) -> [f32; 3] {
    let n = u32::from_str_radix(cor.trim_start_matches('#'), 16).ok().filter(|_| cor.len() == 7).unwrap_or(0xE60F7D);
    let c = [n >> 16 & 255, n >> 8 & 255, n & 255].map(|x| x as f32 / 255.0);
    let m = c[0].max(c[1]).max(c[2]).max(1e-3);
    c.map(|x| x / m)
}

fn numero(camada: &str) -> Option<u8> {
    ["fundo", "pessoa", "frente"].iter().position(|c| *c == camada).map(|n| n as u8)
}

/// Onde se vê um efeito. Uma camada que esta versão não conhece não esconde nada.
pub fn mascara(m: &MascaraDoEfeito) -> Option<MascaraPosta> {
    Some(MascaraPosta { camada: numero(&m.camada)?, inverter: m.inverter, suavizar: (m.suavizar / 100.0) as f32 })
}

fn posta(l: &LuzDaCamada, forca: f64, (w, h): (f64, f64)) -> Option<LuzPosta> {
    let camada = numero(&l.camada)?;
    let tipo = match l.tipo.as_str() {
        "principal" => 0,
        "contraluz" => 1,
        "cor" => 2,
        _ => return None,
    };
    let m: Plana = if l.tamanho <= 0.0 {
        [0.0; 6]
    } else {
        let r = l.tamanho / 200.0 * w;
        let (x, y) = (w * (0.5 + l.x / 100.0), h * (0.5 + l.y / 100.0));
        [1.0 / r, 0.0, -x / r, 0.0, 1.0 / r, -y / r].map(|v| v as f32)
    };
    let (s, c) = l.angulo.to_radians().sin_cos();
    // A cor da luz também baixa com a força de todas.
    let cor = if tipo == 2 { da_cor(&l.cor) } else { cor_da_luz(l).map(|v| 1.0 + (v - 1.0) * forca as f32) };
    Some(LuzPosta {
        camada, tipo, cor, m,
        forca: (l.forca / 100.0 * forca) as f32,
        suavidade: (0.05 + 0.9 * l.suavidade / 100.0) as f32,
        para: [c as f32, s as f32],
        relevo: (l.relevo / 100.0) as f32,
    })
}

/// O foco em `t` ms do clip. Um keyframe sem distância é «na pessoa», esteja ela onde estiver.
fn foco(f: &Foco, t: f64, onde_esta: f32) -> FocoPosto {
    let em = |valor: &dyn Fn(Option<f64>) -> f64, normal: f64| {
        let v: Vec<Chave> = f.chaves.iter().map(|k| Chave { propriedade: "foco".into(), tempo_ms: k.tempo_ms, valor: valor(k.onde), curva: k.curva }).collect();
        valor_em(&v, "foco", normal, t) as f32
    };
    FocoPosto {
        onde: em(&|x| x.unwrap_or(onde_esta as f64), onde_esta as f64),
        abertura: (f.abertura / 100.0) as f32,
        na_pessoa: em(&|x| if x.is_none() { 1.0 } else { 0.0 }, 1.0).clamp(0.0, 1.0),
    }
}

/// Põe as camadas nos fotogramas de um clip (`imagens`, como em `efeitos::do_clip`; `desvio_ms`, como em `exportar::Conta`). Sem análise feita não faz nada.
pub fn por(p: &Projecto, clip: &Clip, imagem: &ImagemDoClip, imagens: std::ops::Range<i64>, desvio_ms: f64, quadros: &mut Vec<Quadro>) {
    let Some(s) = imagem.camadas_separadas().filter(|s| s.bruto_id == clip.bruto_id) else { return };
    let Some(bruto) = p.brutos.iter().find(|b| b.id == clip.bruto_id) else { return };
    let Ok(ficheiro) = super::guardado(bruto, s) else { return };
    if quadros.is_empty() {
        quadros.resize_with(imagens.clone().count(), Quadro::default);
    }
    let tempo = crate::imagem::tempo::do_plano(p, clip);
    let d = &p.destino;
    let (w, h) = (d.largura as f64, d.altura as f64);
    let (bw, bh) = match (bruto.media.largura, bruto.media.altura) {
        (Some(l), Some(a)) if l > 0 && a > 0 => (l as f64, a as f64),
        _ => (w, h),
    };
    let encher = (w / bw).max(h / bh);
    let fps = if d.fps > 0.0 { d.fps } else { 30.0 };
    let do_bruto = super::fps_do_bruto(bruto);
    let forca = s.forca / 100.0;
    let luzes: Vec<LuzPosta> = s.luzes.iter().filter(|l| l.ligada && forca > 0.0).filter_map(|l| posta(l, forca, (w, h))).filter(|z| z.forca != 0.0 || (z.tipo != 2 && z.cor.iter().any(|c| (c - 1.0).abs() > 1e-4))).take(LUZES).collect();
    for (i, q) in imagens.zip(quadros.iter_mut()) {
        // O último fotograma do bruto que já passou, como na exportação e no visor.
        let ms = exportar::no_bruto(clip, tempo.as_ref(), i, desvio_ms, fps);
        let k = ((ms + exportar::FOLGA_DO_INSTANTE_MS) * do_bruto / 1000.0).floor().max(0.0);
        let (n, analisado) = ficheiro.qual(k * 1000.0 / do_bruto + 0.1);
        let foto = &ficheiro.c.fotogramas[n];
        let b = q.base.unwrap_or([1.0, 0.0, 0.0, 0.0, 1.0, 0.0]).map(|x| x as f64);
        // Do vídeo para o fotograma do bruto, que enche o quadro e se corta ao centro.
        let (kx, ky) = (1.0 / (bw * encher), 1.0 / (bh * encher));
        let m = [b[0] * kx, b[1] * kx, (b[2] - w / 2.0) * kx + 0.5, b[3] * ky, b[4] * ky, (b[5] - h / 2.0) * ky + 0.5].map(|x| x as f32);
        q.separacao = Some(NoQuadro {
            ficheiro: ficheiro.clone(),
            n,
            ms,
            m,
            quanto: if analisado { foto.confianca } else { 0.0 },
            desfocar: if s.foco.as_ref().is_some_and(|f| f.ligado) { 0.0 } else { (s.desfocar / 100.0) as f32 },
            foco: s.foco.as_ref().filter(|f| f.ligado).map(|f| foco(f, i as f64 * 1000.0 / fps + desvio_ms, foto.onde_esta)),
            onde_esta: foto.onde_esta,
            luzes: luzes.clone(),
        });
    }
}
