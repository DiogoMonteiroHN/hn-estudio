//! Movimento de câmara dentro de um plano: aproximar devagar, um golpe numa palavra, recuar, acompanhar o assunto; ou quieta, com o
//! assunto posto num sítio certo (`fixar`), para vários planos terem o mesmo enquadramento (`ia/enquadrar.rs`); ou um recorte apertado que
//! recua devagar (`abrir`), só para o vídeo abrir na textura (`textura.rs`). Aqui diz-se, em cada instante, quanto se aproxima e para onde;
//! quem desenha é a mesma base do zoom (`efeitos.rs`).
//!
//! Os planos chegam aqui como se vêem (`camaras::imagens`): com várias câmaras, já a apontar para o ficheiro da imagem.
//!
//! Duas coisas mandam sempre: não se aproxima além do que o bruto tem (`limite`), e o assunto que a IA viu nunca sai do quadro
//! (a não ser num andar muito pequeno, `DEVAGAR`).

use serde::Serialize;

use super::efeitos::bezier;
use crate::projecto::{Clip, Movimento, Projecto, Seguimento};

/// Quanto se pode ampliar para lá dos píxeis do bruto sem ficar mole.
const MOLE: f64 = 1.15;
/// Por muito que o bruto tenha, mais do que isto já é outro plano.
const MAXIMO: f64 = 1.6;
/// Abaixo disto não se nota: fica parado.
const MINIMO: f64 = 1.05;
/// Um andar tão pequeno, à volta do próprio assunto, não o corta de forma que se note: num plano muito de perto, que já o corta, a câmara
/// ficava parada e era logo esse o que mais parecia uma fotografia.
const DEVAGAR: f64 = 1.1;
/// Um recorte para abrir o vídeo é outro enquadramento, dura segundo e meio e está sempre a andar: aguenta mais ampliação do que um plano
/// inteiro. Quanto se amplia, no máximo, cada píxel do bruto; quanto se recorta, por muito que ele tenha; e quanto recua.
const MOLE_AO_ABRIR: f64 = 2.3;
pub const MAXIMO_AO_ABRIR: f64 = 3.5;
pub const RECUA_AO_ABRIR: f64 = 1.07;
/// Folga entre o assunto e a borda do quadro.
const FOLGA: f64 = 0.96;
/// Arranque e paragem longos, com o meio a andar sempre igual.
const SUAVE: [f64; 4] = [0.45, 0.05, 0.55, 0.95];
/// O golpe chega depressa e assenta.
const GOLPE: [f64; 4] = [0.2, 0.9, 0.3, 1.0];
/// Alisamento do caminho do assunto, para a câmara não tremer com ele.
const ALISAR_MS: f64 = 450.0;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Limite {
    /// O maior `quanto` que se usa neste plano (1 = não dá para mexer).
    pub maximo: f64,
    /// `bruto` (não tem mais píxeis), `assunto` (cortava-o) ou `gosto` (é bastante).
    pub porque: &'static str,
    /// Quantos píxeis do bruto há por cada um do vídeo, sem aproximar.
    pub folga: f64,
}

/// Até onde os píxeis do bruto deixam ampliar este plano, com o que a estabilização já gasta.
pub fn dos_pixeis(p: &Projecto, clip: &Clip) -> f64 {
    let (_, k) = encher(p, clip);
    (MOLE / k / super::estabilizar::do_plano(p, clip).map_or(1.0, |e| e.escala)).min(MAXIMO)
}

/// Até onde se recorta este plano para abrir o vídeo com ele.
pub fn ao_abrir(p: &Projecto, clip: &Clip) -> f64 {
    let (_, k) = encher(p, clip);
    (MOLE_AO_ABRIR / k / super::estabilizar::do_plano(p, clip).map_or(1.0, |e| e.escala)).clamp(1.0, MAXIMO_AO_ABRIR)
}

/// Que parte do bruto se vê num plano: ele enche o quadro, e corta-se o que sobra à volta de `meio`. Todas as contas entre o bruto e o
/// quadro passam por aqui; as do visor, por `parteVista`, em `src/ecras/imagem/medidas.ts`, com os mesmos números nos testes.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ParteVista {
    /// Medidas do bruto depois de encher, em píxeis do vídeo.
    pub bruto: (f64, f64),
    /// O ponto do bruto (0 a 1) que fica ao meio do quadro.
    pub meio: (f64, f64),
    /// Com um recorte: onde ele começa no bruto já cheio, em píxeis do vídeo. `None` = corta-se o mesmo dos dois lados.
    pub canto: Option<(u32, u32)>,
    quadro: (f64, f64),
}

impl ParteVista {
    /// Do fotograma do bruto (0 a 1) para píxeis do vídeo.
    pub fn no_quadro(&self, [x, y]: [f64; 2]) -> (f64, f64) {
        (self.quadro.0 / 2.0 + (x - self.meio.0) * self.bruto.0, self.quadro.1 / 2.0 + (y - self.meio.1) * self.bruto.1)
    }

    /// De píxeis do vídeo para o fotograma do bruto (0 a 1).
    pub fn no_bruto(&self, (x, y): (f64, f64)) -> [f64; 2] {
        [self.meio.0 + (x - self.quadro.0 / 2.0) / self.bruto.0, self.meio.1 + (y - self.quadro.1 / 2.0) / self.bruto.1]
    }

    /// Que parte do bruto se vê em cada eixo (1 = toda).
    pub fn parte(&self) -> (f64, f64) {
        (self.quadro.0 / self.bruto.0, self.quadro.1 / self.bruto.1)
    }
}

pub fn parte_vista(p: &Projecto, clip: &Clip) -> ParteVista {
    let (bruto, _) = encher(p, clip);
    let quadro = (p.destino.largura as f64, p.destino.altura as f64);
    let recorte = p.imagem.clips.iter().find(|i| i.clip_id == clip.id).and_then(|i| i.recorte.as_ref()).filter(|r| r.bruto_id == clip.bruto_id);
    let Some(centro) = recorte.map(|r| r.centro).filter(|c| c.iter().all(|x| x.is_finite())) else { return ParteVista { bruto, meio: (0.5, 0.5), canto: None, quadro } };
    // Nunca se vê para lá da borda do que se filmou. E corta-se de dois em dois píxeis, que é como o ffmpeg corta: senão o visor ficava ao lado.
    let canto = |centro: f64, bruto: f64, quadro: f64| {
        let ha = ((bruto - quadro) / 2.0 + 1e-6).floor().max(0.0);
        ((centro * bruto - quadro / 2.0) / 2.0).round().clamp(0.0, ha) * 2.0
    };
    let (x, y) = (canto(centro[0], bruto.0, quadro.0), canto(centro[1], bruto.1, quadro.1));
    let meio = |canto: f64, bruto: f64, quadro: f64| if bruto - quadro < 2.0 { 0.5 } else { (canto + quadro / 2.0) / bruto };
    ParteVista { bruto, meio: (meio(x, bruto.0, quadro.0), meio(y, bruto.1, quadro.1)), canto: Some((x as u32, y as u32)), quadro }
}

/// O bruto no quadro do vídeo: medidas dele depois de encher, e quanto se ampliou.
pub fn encher(p: &Projecto, clip: &Clip) -> ((f64, f64), f64) {
    encher_com(p, &clip.bruto_id)
}

fn encher_com(p: &Projecto, bruto_id: &str) -> ((f64, f64), f64) {
    let (w, h) = (p.destino.largura as f64, p.destino.altura as f64);
    let (bw, bh) = p.brutos.iter().find(|b| b.id == bruto_id).and_then(|b| b.media.medidas()).map_or((w, h), |(l, a)| (l as f64, a as f64));
    let k = (w / bw).max(h / bh);
    ((bw * k, bh * k), k)
}

/// Que parte do que interessa neste plano cabe no quadro do vídeo, a encher (0 a 1). Um grupo filmado ao comprido não cabe num vídeo ao alto.
pub fn quanto_cabe(p: &Projecto, x: &crate::projecto::ia::PlanoVisto) -> f64 {
    let Some([_, _, l, a]) = x.foco.filter(|f| f[2] > 0.0 && f[3] > 0.0) else { return 1.0 };
    let ((bw, bh), _) = encher_com(p, &x.bruto_id);
    (p.destino.largura as f64 / (l * bw)).min(p.destino.altura as f64 / (a * bh)).min(1.0)
}

/// A caixa do assunto no quadro do vídeo (centro e metade das medidas, em píxeis), se a IA a viu neste plano.
fn assunto(p: &Projecto, clip: &Clip) -> Option<Caixa> {
    let comum = |i: i64, f: i64| f.min(clip.saida_ms) - i.max(clip.entrada_ms);
    let v = p.ia.planos.iter().filter(|v| v.bruto_id == clip.bruto_id && comum(v.inicio_ms, v.fim_ms) > 0).max_by_key(|v| comum(v.inicio_ms, v.fim_ms))?;
    Some(caixa(p, clip, v.foco?))
}

/// Centro e metade das medidas, em píxeis do quadro do vídeo.
pub type Caixa = ((f64, f64), (f64, f64));

/// Uma caixa x, y, largura, altura (0 a 1 no fotograma do bruto) no quadro do vídeo.
pub fn caixa(p: &Projecto, clip: &Clip, [x, y, l, a]: [f64; 4]) -> Caixa {
    let v = parte_vista(p, clip);
    (v.no_quadro([x + l / 2.0, y + a / 2.0]), (l * v.bruto.0 / 2.0, a * v.bruto.1 / 2.0))
}

pub fn limite(p: &Projecto, clip: &Clip) -> Limite {
    let (_, k) = encher(p, clip);
    let folga = 1.0 / k;
    let (w, h) = (p.destino.largura as f64, p.destino.altura as f64);
    let mut l = Limite { maximo: MAXIMO, porque: "gosto", folga };
    // Estabilizar já amplia: o que resta para a câmara é menos.
    let resta = dos_pixeis(p, clip);
    if resta < l.maximo {
        l = Limite { maximo: resta, porque: "bruto", folga };
    }
    if let Some(((cx, cy), (ml, ma))) = assunto(p, clip) {
        // À volta do centro da caixa: até a borda mais próxima dela tocar na do quadro. Já cortado, não se aproxima mais.
        let cabe = [(cx, ml), (w - cx, ml), (cy, ma), (h - cy, ma)].iter().map(|(d, m)| d / m.max(1.0)).fold(f64::MAX, f64::min) * FOLGA;
        if cabe < l.maximo {
            l = Limite { maximo: cabe, porque: "assunto", folga };
        }
    }
    l.maximo = if l.maximo < MINIMO { 1.0 } else { (l.maximo * 100.0 + 1e-6).floor() / 100.0 };
    l
}

/// Quanto se aproxima, no máximo, este movimento: para se ler o bruto com os píxeis que faz falta. 1 = não há movimento.
pub fn tamanho(p: &Projecto, clip: &Clip, m: &Movimento) -> f64 {
    if m.tipo == "fixar" {
        // Parado, um pouco também conta. Se corta o assunto, vê-o quem escolhe o sítio (`ia/enquadrar.rs`).
        return m.quanto.clamp(1.0, dos_pixeis(p, clip).max(1.0));
    }
    if m.tipo == "abrir" {
        return m.quanto.clamp(1.0, ao_abrir(p, clip));
    }
    let devagar = m.por == "montagem" && m.quanto <= DEVAGAR && matches!(m.tipo.as_str(), "aproximar" | "recuar");
    let q = m.quanto.clamp(1.0, if devagar { dos_pixeis(p, clip).max(1.0) } else { limite(p, clip).maximo });
    if q < MINIMO || !matches!(m.tipo.as_str(), "aproximar" | "golpe" | "recuar" | "acompanhar") { 1.0 } else { q }
}

/// Os fotogramas grandes de que os movimentos e a estabilização precisam: medidas, e que imagens do vídeo (um intervalo por clip). `None` = o
/// bruto não tem mais píxeis do que o vídeo, ou ninguém se mexe.
pub fn grandes(p: &Projecto, clips: &[Clip], imagens: &[usize]) -> Option<((usize, usize), Vec<(usize, std::ops::Range<usize>)>)> {
    let (mut inicio, mut maior, mut quais) = (0, 1.0f64, vec![]);
    for (k, (c, n)) in clips.iter().zip(imagens).enumerate() {
        let camara = super::do_clip(p, c).and_then(|i| i.movimento).map_or(1.0, |m| tamanho(p, c, &m));
        let quer = camara * super::estabilizar::do_plano(p, c).map_or(1.0, |e| e.escala);
        if quer > 1.0 {
            let quer = quer.min(limite(p, c).folga);
            if quer > 1.02 {
                maior = maior.max(quer);
                quais.push((k, inicio..inicio + n));
            }
        }
        inicio += n;
    }
    let par = |v: u32| (v as f64 * maior / 2.0).round() as usize * 2;
    (!quais.is_empty()).then(|| ((par(p.destino.largura), par(p.destino.altura)), quais))
}

/// O movimento preparado para um plano: não se fazem contas do projecto em cada fotograma.
pub struct Camara<'a> {
    m: &'a Movimento,
    quanto: f64,
    medidas: (f64, f64),
    foco: (f64, f64),
    /// O caminho do assunto no quadro, já alisado: um ponto por cada um do seguimento.
    caminho: Vec<(f64, f64, f64)>,
    /// Só em `fixar`: o desvio, sempre o mesmo.
    fixo: Option<(f64, f64)>,
    /// Só em `abrir`: para onde vai o foco, e o que a estabilização já ampliou.
    abre: Option<((f64, f64), f64)>,
}

impl<'a> Camara<'a> {
    pub fn nova(p: &Projecto, clip: &Clip, m: &'a Movimento, seguir: Option<&Seguimento>) -> Option<Self> {
        let quanto = tamanho(p, clip, m);
        if quanto <= 1.0 {
            return None;
        }
        let vista = parte_vista(p, clip);
        let caminho = if m.tipo == "acompanhar" {
            let s = seguir?;
            let tempo = super::tempo::do_plano(p, clip);
            let no_clip = |ms: f64| { let t = (ms - clip.entrada_ms as f64) / clip.velocidade; tempo.as_ref().map_or(t, |x| x.quando(t)) };
            alisar(&s.pontos.iter().map(|q| { let (x, y) = vista.no_quadro([q[1], q[2]]); (no_clip(q[0]), x, y) }).collect::<Vec<_>>())
        } else {
            vec![]
        };
        // O centro do assunto que a IA viu vale mais do que um ponto solto: é à volta dele que se sabe que nada se corta.
        let foco = vista.no_quadro(m.foco);
        let medidas = (p.destino.largura as f64, p.destino.altura as f64);
        let firme = super::estabilizar::do_plano(p, clip).map_or(1.0, |e| e.escala);
        let alvo = |sem: (f64, f64)| m.alvo.map_or(sem, |[x, y]| (x * medidas.0, y * medidas.1));
        let fixo = (m.tipo == "fixar").then(|| fixado(foco, alvo(foco), quanto, firme, medidas));
        let abre = (m.tipo == "abrir").then(|| (alvo((medidas.0 / 2.0, medidas.1 / 2.0)), firme));
        Some(Camara { m, quanto, medidas, foco: (foco.0.clamp(0.0, medidas.0), foco.1.clamp(0.0, medidas.1)), caminho, fixo, abre })
    }

    /// Quantas vezes o plano está recortado do princípio ao fim. 1 = vê-se inteiro em algum momento.
    pub fn perto(&self) -> f64 {
        if self.abre.is_some() { (self.quanto / RECUA_AO_ABRIR).max(1.0) } else { 1.0 }
    }

    /// Escala e desvio (píxeis, a contar do centro) no instante `t` do clip.
    pub fn em(&self, t: f64) -> (f64, (f64, f64)) {
        if let Some(desvio) = self.fixo {
            return (self.quanto, desvio);
        }
        let (a, z) = (self.m.inicio_ms as f64, (self.m.fim_ms as f64).max(self.m.inicio_ms as f64 + 80.0));
        let curva = self.m.curva.unwrap_or(if self.m.tipo == "golpe" { GOLPE } else { SUAVE });
        let q = bezier(curva, ((t - a) / (z - a)).clamp(0.0, 1.0));
        if let Some((alvo, firme)) = self.abre {
            let escala = (self.quanto * RECUA_AO_ABRIR.powf(-q)).max(1.0);
            return (escala, fixado(self.foco, alvo, escala, firme, self.medidas));
        }
        // Pela razão e não pela diferença: a aproximação parece andar sempre à mesma velocidade.
        let escala = self.quanto.powf(if self.m.tipo == "recuar" { 1.0 - q } else { q });
        let (mw, mh) = (self.medidas.0 / 2.0, self.medidas.1 / 2.0);
        if self.caminho.is_empty() {
            // O assunto fica onde está e cresce ali.
            return (escala, ((self.foco.0 - mw) * (1.0 - escala), (self.foco.1 - mh) * (1.0 - escala)));
        }
        // Acompanhar: o assunto vai para o meio, até onde houver imagem. Perto do fim dela abranda, não bate na borda.
        let brando = |d: f64, fim: f64| if fim > 0.0 { fim * (d / fim).tanh() } else { 0.0 };
        let (x, y) = ponto(&self.caminho, t);
        let (dx, dy) = (-(x - mw) * escala * q, -(y - mh) * escala * q);
        (escala, (brando(dx, (escala - 1.0) * mw), brando(dy, (escala - 1.0) * mh)))
    }

    pub fn com_rasto(&self) -> bool {
        self.m.desfoque
    }
}

/// O desvio que põe `foco` em `alvo` (píxeis do quadro) com a imagem ampliada `quanto`, até onde houver imagem. `firme`: o que a
/// estabilização já ampliou, à volta do meio.
pub fn fixado(foco: (f64, f64), alvo: (f64, f64), quanto: f64, firme: f64, (w, h): (f64, f64)) -> (f64, f64) {
    let um = |f: f64, a: f64, meio: f64| {
        let ha = (quanto - 1.0) * meio;
        (a - meio - (f - meio) * firme * quanto).clamp(-ha, ha)
    };
    (um(foco.0, alvo.0, w / 2.0), um(foco.1, alvo.1, h / 2.0))
}

fn ponto(v: &[(f64, f64, f64)], t: f64) -> (f64, f64) {
    let i = v.partition_point(|p| p.0 <= t);
    match (i.checked_sub(1).map(|k| v[k]), v.get(i)) {
        (Some(a), Some(b)) => {
            let q = (t - a.0) / (b.0 - a.0).max(1e-9);
            (a.1 + (b.1 - a.1) * q, a.2 + (b.2 - a.2) * q)
        }
        (Some(a), None) => (a.1, a.2),
        (None, Some(b)) => (b.1, b.2),
        (None, None) => (0.0, 0.0),
    }
}

/// Média pesada à volta de cada ponto: uma câmara a sério tem peso, não treme com o que segue.
fn alisar(v: &[(f64, f64, f64)]) -> Vec<(f64, f64, f64)> {
    let mut de = 0;
    v.iter()
        .map(|p| {
            while p.0 - v[de].0 > 2.0 * ALISAR_MS {
                de += 1;
            }
            let (mut x, mut y, mut s) = (0.0, 0.0, 0.0);
            for q in v[de..].iter().take_while(|q| q.0 - p.0 <= 2.0 * ALISAR_MS) {
                let w = (-((q.0 - p.0) / ALISAR_MS).powi(2)).exp();
                (x, y, s) = (x + q.1 * w, y + q.2 * w, s + w);
            }
            (p.0, x / s, y / s)
        })
        .collect()
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::projecto::{ia::PlanoVisto, novo, Bruto, ImagemDoClip, Media, Original, Recorte};

    fn projecto(l: u32, a: u32, foco: Option<[f64; 4]>) -> (Projecto, Clip) {
        let mut p = novo("x", None);
        p.brutos.push(Bruto {
            id: "b".into(), nome: "b.mp4".into(), original: Original { caminho: "/b".into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
            comprimido: None, media: Media { duracao_ms: 9000, largura: Some(l), altura: Some(a), ..Default::default() }, claquete: None, ruido_da_sala: None,
        });
        p.ia.planos = foco.map(|f| PlanoVisto { bruto_id: "b".into(), inicio_ms: 0, fim_ms: 9000, foco: Some(f), ..Default::default() }).into_iter().collect();
        (p, serde_json::from_value(serde_json::json!({ "id": "c", "bruto_id": "b", "entrada_ms": 1000, "saida_ms": 5000, "posicao_ms": 0 })).unwrap())
    }
    fn mov(tipo: &str, quanto: f64) -> Movimento {
        Movimento { tipo: tipo.into(), inicio_ms: 0, fim_ms: 4000, quanto, foco: [0.5, 0.3], ..Default::default() }
    }

    /// Os mesmos casos e números que em `testes/imagem.test.ts`: o visor e o vídeo têm de mostrar a mesma parte.
    #[test]
    fn a_parte_do_bruto_que_se_ve() {
        let de = |(l, a): (u32, u32), (w, h): (u32, u32), centro: Option<[f64; 2]>| {
            let (mut p, c) = projecto(l, a, None);
            (p.destino.largura, p.destino.altura) = (w, h);
            p.imagem.clips.extend(centro.map(|centro| ImagemDoClip { clip_id: "c".into(), recorte: Some(Recorte { centro, bruto_id: "b".into(), por: "ia".into() }), ..Default::default() }));
            let v = parte_vista(&p, &c);
            let certo = |(x, y): (f64, f64)| [x, y].map(|x| (x * 1e4).round() / 1e4);
            // O canto de cima à esquerda do quadro, no bruto, e o caminho de volta.
            let canto = v.no_bruto((0.0, 0.0));
            let volta = v.no_quadro(canto);
            assert!(volta.0.abs() < 1e-6 && volta.1.abs() < 1e-6);
            assert!(canto.iter().all(|x| *x >= -1e-9) && v.no_bruto((w as f64, h as f64)).iter().all(|x| *x <= 1.0 + 1e-9), "saiu do bruto");
            (certo(v.parte()), certo(v.meio), v.canto)
        };
        let (deitado, ao_alto) = ((3840, 2160), (1080, 1920));
        assert_eq!(de(deitado, ao_alto, None), ([0.3164, 1.0], [0.5, 0.5], None));
        assert_eq!(de(deitado, ao_alto, Some([0.25, 0.9])), ([0.3164, 1.0], [0.2502, 0.5], Some((314, 0))));
        assert_eq!(de(deitado, ao_alto, Some([0.02, 0.5])), ([0.3164, 1.0], [0.1582, 0.5], Some((0, 0))));
        assert_eq!(de(deitado, ao_alto, Some([0.97, 0.5])), ([0.3164, 1.0], [0.8414, 0.5], Some((2332, 0))));
        assert_eq!(de(ao_alto, (1920, 1080), Some([0.1, 0.7])), ([1.0, 0.3164], [0.5, 0.7002], Some((0, 1850))));
        assert_eq!(de(ao_alto, ao_alto, Some([0.1, 0.1])), ([1.0, 1.0], [0.5, 0.5], Some((0, 0))));
        // Com outro bruto à vista, o recorte deste já não vale.
        let (mut p, c) = projecto(3840, 2160, None);
        p.imagem.clips.push(ImagemDoClip { clip_id: "c".into(), recorte: Some(Recorte { centro: [0.2, 0.5], bruto_id: "outro".into(), por: "davi".into() }), ..Default::default() });
        assert_eq!(parte_vista(&p, &c).meio, (0.5, 0.5));
    }

    #[test]
    fn so_se_aproxima_ate_onde_o_bruto_da_e_o_assunto_cabe() {
        let de = |l, a, f| { let (p, c) = projecto(l, a, f); limite(&p, &c) };
        assert_eq!((de(2160, 3840, None).maximo, de(2160, 3840, None).porque), (1.6, "gosto"));
        assert_eq!((de(1080, 1920, None).maximo, de(1080, 1920, None).porque), (1.15, "bruto"));
        // 4K deitado num vídeo em pé: já só há 1,125 píxeis por cada um.
        assert_eq!(de(3840, 2160, None).maximo, 1.29);
        assert_eq!(de(720, 1280, None).maximo, 1.0, "já está ampliado: parado");
        // A cara ocupa 70% da largura: a 1,37 tocava na borda.
        let l = de(2160, 3840, Some([0.15, 0.2, 0.7, 0.3]));
        assert_eq!((l.maximo, l.porque), (1.37, "assunto"));
        assert_eq!(de(2160, 3840, Some([0.0, 0.2, 0.5, 0.3])).maximo, 1.0, "encostada à borda, não se mexe");
    }

    /// Um plano muito de perto já corta o produto: sem isto era o único que ficava parado.
    #[test]
    fn um_andar_devagar_nao_para_por_o_produto_encher_o_quadro() {
        let (mut p, c) = projecto(2160, 3840, Some([0.0, 0.1, 1.0, 0.8]));
        let mov = |tipo, quanto| Movimento { por: "montagem".into(), ..mov(tipo, quanto) };
        assert_eq!([mov("aproximar", 1.07), mov("recuar", 1.07), mov("aproximar", 1.2), mov("golpe", 1.07)].map(|m| tamanho(&p, &c, &m)), [1.07, 1.07, 1.0, 1.0]);
        assert_eq!(tamanho(&p, &c, &Movimento { por: "davi".into(), ..mov("aproximar", 1.07) }), 1.0, "só o que a montagem de um anúncio põe");
        // O que o bruto não tem, não se inventa.
        (p.brutos[0].media.largura, p.brutos[0].media.altura) = (Some(720), Some(1280));
        assert_eq!(tamanho(&p, &c, &mov("aproximar", 1.07)), 1.0);
        // Um telemóvel grava deitado e pede que se rode: conta como se vê.
        (p.brutos[0].media.largura, p.brutos[0].media.altura, p.brutos[0].media.rotacao) = (Some(3840), Some(2160), -90);
        assert_eq!(encher(&p, &c), ((1080.0, 1920.0), 0.5));
    }

    #[test]
    fn fixar_poe_o_assunto_no_sitio_pedido_e_fica_quieta() {
        let (p, c) = projecto(2160, 3840, None);
        let com = |quanto, foco, alvo| Movimento { tipo: "fixar".into(), quanto, foco, alvo, ..Default::default() };
        let m = com(1.4, [0.4, 0.55], Some([0.5, 0.5]));
        let cam = Camara::nova(&p, &c, &m, None).unwrap();
        let (e, (dx, dy)) = cam.em(0.0);
        assert_eq!((e, (dx, dy)), cam.em(3000.0), "quieta do princípio ao fim");
        let onde = (540.0 + (0.4 * 1080.0 - 540.0) * e + dx, 960.0 + (0.55 * 1920.0 - 960.0) * e + dy);
        assert!((onde.0 - 540.0).abs() < 0.01 && (onde.1 - 960.0).abs() < 0.01, "{onde:?}");
        // Encostado à borda, vai até onde há imagem e não mostra o que não se filmou.
        let m = com(1.2, [0.05, 0.5], Some([0.5, 0.5]));
        assert!((Camara::nova(&p, &c, &m, None).unwrap().em(0.0).1 .0 - 108.0).abs() < 0.01);
        // Um 1080 num vídeo 1080 não dá para tanto; sem ampliar, não há movimento.
        let (p, c) = projecto(1080, 1920, None);
        assert_eq!(tamanho(&p, &c, &com(1.4, [0.4, 0.5], None)), 1.15);
        assert!(Camara::nova(&p, &c, &com(1.0, [0.4, 0.5], Some([0.5, 0.5])), None).is_none());
    }

    #[test]
    fn abrir_recorta_ate_onde_o_bruto_da_e_recua_devagar_sem_mostrar_bordas() {
        let com = |quanto, foco| Movimento { tipo: "abrir".into(), quanto, foco, alvo: Some([0.5, 0.45]), inicio_ms: 0, fim_ms: 4000, curva: Some([0.33, 0.33, 0.67, 0.67]), ..Default::default() };
        let de = |l, a, quanto| { let (p, c) = projecto(l, a, None); tamanho(&p, &c, &com(quanto, [0.5, 0.5])) };
        assert_eq!([de(1080, 1920, 9.0), de(2160, 3840, 9.0), de(2160, 3840, 2.0), de(720, 1280, 2.0)].map(|x| (x * 100.0).round() / 100.0), [2.3, 3.5, 2.0, 1.53]);
        for foco in [[0.4, 0.55], [0.02, 0.97]] {
            let (p, c) = projecto(1080, 1920, None);
            let m = com(2.2, foco);
            let cam = Camara::nova(&p, &c, &m, None).unwrap();
            let mut antes = cam.em(0.0);
            assert!((antes.0 - 2.2).abs() < 1e-9 && (cam.em(4000.0).0 - 2.2 / RECUA_AO_ABRIR).abs() < 1e-9 && (cam.perto() - 2.2 / RECUA_AO_ABRIR).abs() < 1e-9);
            for t in (40..=4000).step_by(40) {
                let (e, (dx, dy)) = cam.em(t as f64);
                assert!(e < antes.0 && dx.abs() <= (e - 1.0) * 540.0 + 1e-6 && dy.abs() <= (e - 1.0) * 960.0 + 1e-6, "{foco:?} {t}: {e} {dx} {dy}");
                if foco[0] > 0.1 {
                    let onde = (540.0 + (0.4 * 1080.0 - 540.0) * e + dx, 960.0 + (0.55 * 1920.0 - 960.0) * e + dy);
                    assert!((onde.0 - 540.0).abs() < 0.01 && (onde.1 - 864.0).abs() < 0.01, "o material não sai do sítio: {onde:?}");
                }
                antes = (e, (dx, dy));
            }
        }
        let (p, c) = projecto(1080, 1920, None);
        assert_eq!(Camara::nova(&p, &c, &mov("aproximar", 1.1), None).unwrap().perto(), 1.0, "os outros vêem o plano inteiro");
        // O que se lê do projecto também só deixa passar tanto neste.
        let lido = |tipo: &str| crate::projecto::ImagemDoClip { movimento: Some(mov(tipo, 9.0)), ..Default::default() }.limitada().movimento.unwrap().quanto;
        assert_eq!([lido("abrir"), lido("aproximar")], [MAXIMO_AO_ABRIR, 1.6]);
    }

    #[test]
    fn o_assunto_nao_sai_do_sitio_e_nunca_ha_bordas() {
        let (p, c) = projecto(2160, 3840, None);
        let s = Seguimento { pontos: (0..=120).map(|k| [1000.0 + k as f64 * 33.0, 0.5 + 0.4 * (k as f64 / 20.0).sin(), 0.5]).collect(), ..Default::default() };
        for tipo in ["aproximar", "golpe", "recuar", "acompanhar"] {
            let m = mov(tipo, 1.3);
            let cam = Camara::nova(&p, &c, &m, Some(&s)).unwrap();
            let (mut antes, mut passo) = (cam.em(0.0), 0.0f64);
            for t in (0..=4000).step_by(33) {
                let (e, (dx, dy)) = cam.em(t as f64);
                assert!((1.0..=1.3001).contains(&e) && dx.abs() <= (e - 1.0) * 540.0 + 1e-6 && dy.abs() <= (e - 1.0) * 960.0 + 1e-6, "{tipo} {t}: {e} {dx} {dy}");
                if tipo != "golpe" {
                    // O assunto deste teste anda a 28 píxeis por fotograma: a câmara nunca o ultrapassa, nem arranca ou pára a seco.
                    let agora = dx - antes.1 .0;
                    assert!(agora.abs() < 28.0 && (agora - passo).abs() < 3.0, "{tipo} salta aos {t}: {passo} → {agora}");
                    passo = agora;
                }
                antes = (e, (dx, dy));
            }
            let (e0, e1) = (cam.em(0.0).0, cam.em(4000.0).0);
            assert!(if tipo == "recuar" { e0 > 1.29 && e1 < 1.001 } else { e0 < 1.001 && e1 > 1.29 }, "{tipo}: {e0} {e1}");
        }
        // Dividido aos 1500: a segunda metade continua de onde a primeira ficou.
        let m = mov("aproximar", 1.3);
        let (a, b) = (Clip { saida_ms: 2500, ..c.clone() }, Clip { entrada_ms: 2500, ..c.clone() });
        let resto = Movimento { inicio_ms: -1500, fim_ms: 2500, ..m.clone() };
        let (x, y) = (Camara::nova(&p, &a, &m, None).unwrap().em(1500.0), Camara::nova(&p, &b, &resto, None).unwrap().em(0.0));
        assert!((x.0 - y.0).abs() < 1e-9 && x.0 > 1.05 && x.0 < 1.25, "{x:?} {y:?}");
        assert!(Camara::nova(&p, &c, &mov("acompanhar", 1.3), None).is_none(), "sem saber onde está, não se acompanha");
        assert!(Camara::nova(&p, &c, &mov("pirueta", 1.3), None).is_none() && Camara::nova(&p, &c, &mov("aproximar", 1.01), None).is_none());
    }
}
