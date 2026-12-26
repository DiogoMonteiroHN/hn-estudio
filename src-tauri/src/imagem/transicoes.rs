//! Transições entre dois planos. A linha do tempo não mexe: durante a passagem vê-se a imagem que SOBRA no bruto de cada
//! lado do corte (o que vem antes da entrada de um plano, o que vem depois da saída do outro). Se não sobra que chegue, a
//! passagem encolhe; se nem assim, é corte seco. Letras e som não passam por aqui: as legendas ficam por cima.
//!
//! As mesmas contas estão no programa do visor (`PASSAGEM`, em `src/ecras/imagem/motor.ts`): mudar aqui obriga a mudar lá.
//! A luz junta-se em valores ao quadrado (perto da luz a sério): os brilhos esticam-se e florescem como numa lente.

use std::ops::Range;

use serde::{Deserialize, Serialize};

use super::motor::Trecho;
use crate::corte::exportar::{a_partir_de, Conta};
use crate::projecto::{Clip, Projecto};

/// Abaixo disto não se percebe: mais vale o corte seco.
pub const MINIMA_MS: f64 = 240.0;
const MAXIMA_MS: i64 = 1200;
/// Obturador, em fotogramas: três vezes os 180° do cinema. É o rasto que esconde a troca.
const OBTURADOR: f32 = 1.5;
/// Quantos quadros anda a câmara no movimento, de ponta a ponta. Com um só, no corte ainda se percebiam os dois planos.
const ANDA: f32 = 2.0;
/// Na aproximação, quanto cresce o plano que sai até ao corte, e quanto falta ao outro para chegar. O que entra quase não mexe:
/// mais pequeno do que o quadro, viam-se as bordas dele ao espelho.
const MERGULHA: f32 = 1.9;
const CHEGA: f32 = 1.04;
/// O obturador de quem chega: aberto, para o travão se sentir com tão pouco caminho.
const OBTURADOR_A_CHEGAR: f32 = 8.0;
/// A troca de um plano pelo outro dura isto para cada lado do corte (parte da passagem): só no pico da velocidade.
const TROCA: f32 = 0.05;
const AMOSTRAS: f32 = 64.0;
/// Raio máximo do desfoque, em parte da largura: com menos, no corte viam-se os dois planos um por cima do outro. E quanto a
/// lente «respira» (cresce) ao desfocar.
const RAIO: f32 = 0.09;
const RESPIRA: f32 = 0.05;
/// A troca no desfoque, como `TROCA`.
const TROCA_NO_FOCO: f32 = 0.07;
/// A luz que passa: quanto ilumina a mais (o dobro da luz é 1), a cor dela em `gbr`, e a largura da faixa e da troca.
const ILUMINA: f32 = 1.6;
const TOM_DA_LUZ: [f32; 3] = [0.86, 0.7, 1.0];
const FAIXA: f32 = 0.42;
const TROCA_NA_LUZ: f32 = 0.34;
/// Quantos pontos do disco se lêem: com poucos num disco grande, cada contorno repetia-se em anéis (24/12/2026).
const BOLHAS: (f32, f32) = (64.0, 192.0);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[repr(u8)]
pub enum Codigo {
    /// O plano sai a acelerar numa direcção e o outro entra a travar na mesma. Fora do quadro a imagem continua ao espelho,
    /// para não haver borda; só se vê desfocada.
    Movimento = 0,
    /// Perde o foco, troca no ponto mais desfocado e volta a focar.
    Foco = 1,
    /// A câmara mergulha num plano, cada vez mais depressa, e no corte já está a travar no outro.
    Aproximacao = 2,
    /// Uma luz passa pelo cenário e, por onde passou, já é o plano novo. Ilumina o que lá está: nunca tapa a imagem de branco.
    Luz = 3,
}

impl Codigo {
    pub fn de(nome: &str) -> Option<Self> {
        Some(match nome {
            "movimento" => Codigo::Movimento,
            "foco" => Codigo::Foco,
            "aproximacao" => Codigo::Aproximacao,
            "luz" => Codigo::Luz,
            _ => return None,
        })
    }
}

/// Uma transição que sai mesmo, com a janela que coube. Tempos na linha do tempo.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Janela {
    /// O clip que entra, e o que sai.
    pub clip_id: String,
    pub sai_id: String,
    pub codigo: Codigo,
    pub inicio_ms: f64,
    pub corte_ms: f64,
    pub fim_ms: f64,
    /// Os mesmos em fotogramas do vídeo: `fim` já não é da passagem.
    pub inicio: usize,
    pub corte: usize,
    pub fim: usize,
    pub direcao: f64,
    pub centro: [f64; 2],
    pub aceleracao: f64,
}

fn fps_de(p: &Projecto) -> f64 {
    if p.destino.fps > 0.0 { p.destino.fps } else { 30.0 }
}

/// Até onde se pode usar o bruto antes da entrada e depois da saída de um clip, em ms do bruto: não se sai do plano que a
/// IA viu (do outro lado está outra cena, ou a câmara a ser pousada) nem do ficheiro.
pub(super) fn margens(p: &Projecto, c: &Clip) -> (f64, f64) {
    let dura = p.brutos.iter().find(|b| b.id == c.bruto_id).map_or(0, |b| b.media.duracao_ms) - 40;
    let plano = |ms: i64| p.ia.planos.iter().find(|v| v.bruto_id == c.bruto_id && v.inicio_ms <= ms && ms < v.fim_ms);
    let antes = plano(c.entrada_ms).map_or(0, |v| v.inicio_ms);
    let depois = plano(c.saida_ms - 1).map_or(dura, |v| v.fim_ms.min(dura));
    ((c.entrada_ms - antes).max(0) as f64, (depois - c.saida_ms).max(0) as f64)
}

/// As transições que saem, por ordem. Uma que não caiba (ou cujo clip já não existe, ou passou a ser o primeiro) não vem.
pub fn janelas(p: &Projecto) -> Vec<Janela> {
    // Cada um a apontar para o ficheiro que se vê: é dele que sobra imagem.
    let clips = crate::camaras::imagens(p);
    let fps = fps_de(p);
    let imagens = crate::corte::exportar::imagens_por_clip(&clips, fps);
    let mut v = Vec::new();
    let mut corte = 0;
    for (i, c) in clips.iter().enumerate() {
        // Um plano por cima de quem fala entra e sai em corte seco. A passagem fica guardada, para quando ele sair.
        let seco = |c: &Clip| c.por_cima.is_some();
        let t = p.imagem.transicoes.iter().find(|t| t.clip_id == c.id).filter(|_| i > 0 && !seco(c) && !seco(&clips[i - 1]));
        if let Some((t, codigo)) = t.and_then(|t| Some((t, Codigo::de(&t.codigo)?))) {
            let sai = &clips[i - 1];
            let vel = |c: &Clip| if c.velocidade > 0.0 { c.velocidade } else { 1.0 };
            let onde = if t.corte.is_finite() { t.corte.clamp(0.2, 0.8) } else { 0.5 };
            let total = t.duracao_ms.clamp(MINIMA_MS as i64, MAXIMA_MS) as f64 / 1000.0 * fps;
            let (antes, depois) = (total * onde, total * (1.0 - onde));
            // O que sobra de cada lado, e nunca mais de metade de um plano (a passagem seguinte também precisa dele).
            let ha_antes = (margens(p, c).0 / vel(c) / 1000.0 * fps).min(imagens[i - 1] as f64 / 2.0);
            // Com a velocidade mudada, o plano acaba noutro sítio do bruto.
            let a_mais = super::tempo::saida(p, sai) - sai.saida_ms as f64;
            let ha_depois = ((margens(p, sai).1 - a_mais) / vel(sai) / 1000.0 * fps).min(imagens[i] as f64 / 2.0);
            let k = (ha_antes / antes).min(ha_depois / depois).min(1.0);
            let (antes, depois) = ((antes * k + 1e-6).floor() as usize, (depois * k + 1e-6).floor() as usize);
            if (antes + depois) as f64 / fps * 1000.0 >= MINIMA_MS - 1.0 && antes > 0 && depois > 0 {
                let ms = |n: usize| n as f64 / fps * 1000.0;
                let numero = |x: f64, min: f64, max: f64, sem: f64| if x.is_finite() { x.clamp(min, max) } else { sem };
                v.push(Janela {
                    clip_id: c.id.clone(), sai_id: sai.id.clone(), codigo,
                    inicio_ms: ms(corte - antes), corte_ms: ms(corte), fim_ms: ms(corte + depois),
                    inicio: corte - antes, corte, fim: corte + depois,
                    direcao: numero(t.direcao, -360.0, 720.0, 180.0).rem_euclid(360.0),
                    centro: t.centro.map(|x| numero(x, 0.1, 0.9, 0.5)),
                    aceleracao: numero(t.aceleracao, 2.0, 6.0, 4.0),
                });
            }
        }
        corte += imagens[i];
    }
    v
}

/// O que se lê a mais nas imagens `quais` do vídeo, pela ordem em que faz falta, e quantos fotogramas de cada: antes do
/// corte, o plano que entra; depois, o que sai.
pub(crate) fn sobras(p: &Projecto, janelas: &[Janela], quais: Range<usize>) -> Vec<(Clip, Conta)> {
    let clips = crate::camaras::imagens(p);
    let fps = fps_de(p);
    let mut sai = vec![];
    for j in janelas {
        for (id, de, ate) in [(&j.clip_id, j.inicio, j.corte), (&j.sai_id, j.corte, j.fim)] {
            let (de, ate) = (de.max(quais.start), ate.min(quais.end));
            let Some(c) = clips.iter().find(|c| &c.id == id).filter(|_| de < ate) else { continue };
            let vel = if c.velocidade > 0.0 { c.velocidade } else { 1.0 };
            // O corte é a entrada de um e a saída do outro.
            let no_corte = if id == &j.clip_id { c.entrada_ms as f64 } else { super::tempo::saida(p, c) };
            let corte_ms: i64 = clips.iter().take_while(|c| c.id != j.clip_id).map(Clip::duracao_ms).sum();
            let ms = |n: usize| no_corte + (n as f64 / fps * 1000.0 - corte_ms as f64) * vel;
            sai.push(a_partir_de(c, ms(de), ms(ate).ceil() as i64, ate - de));
        }
    }
    sai
}

/// Uma transição com o que o motor precisa de saber dos dois planos.
#[derive(Debug, Clone)]
pub struct Passagem {
    pub janela: Janela,
    pub sai: Trecho,
    pub entra: Trecho,
}

/// `trechos` são os da linha do tempo inteira, um por clip.
pub fn com_trechos(janelas: &[Janela], clips: &[Clip], trechos: &[Trecho]) -> Vec<Passagem> {
    let de = |id: &str| clips.iter().position(|c| c.id == id).and_then(|k| trechos.get(k)).cloned();
    janelas.iter().filter_map(|j| Some(Passagem { janela: j.clone(), sai: de(&j.sai_id)?, entra: de(&j.clip_id)? })).collect()
}

/// Quantos fotogramas a mais são precisos de cada clip, antes do princípio e depois do fim, para os efeitos dele.
pub fn alcance(janelas: &[Janela], clip_id: &str, imagens: usize) -> Range<i64> {
    let antes = janelas.iter().find(|j| j.clip_id == clip_id).map_or(0, |j| j.corte - j.inicio);
    let depois = janelas.iter().find(|j| j.sai_id == clip_id).map_or(0, |j| j.fim - j.corte);
    -(antes as i64)..(imagens + depois) as i64
}

/// A direcção de uma passagem pelo movimento do fim de um plano e do princípio do outro (parte do quadro por fotograma).
/// Se vão para lados diferentes, manda o mais rápido. Abaixo de um nada, está tudo parado.
pub fn direcao(sai: (f64, f64), entra: (f64, f64)) -> Option<f64> {
    const PARADO: f64 = 0.002;
    let soma = (sai.0 + entra.0, sai.1 + entra.1);
    let forte = if sai.0.hypot(sai.1) >= entra.0.hypot(entra.1) { sai } else { entra };
    let (x, y) = if soma.0 * forte.0 + soma.1 * forte.1 > 0.0 { soma } else { forte };
    (forte.0.hypot(forte.1) > PARADO).then(|| (y.atan2(x).to_degrees().rem_euclid(360.0) / 90.0).round() * 90.0 % 360.0)
}

// ── As contas de cada fotograma ──

fn suave(a: f32, b: f32, x: f32) -> f32 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// O caminho feito em `q` (0 a 1): acelera até ao corte `c` e trava depois, sem saltos de velocidade.
fn caminho(q: f32, c: f32, forca: f32) -> f32 {
    let q = q.clamp(0.0, 1.0);
    if q < c { c * (q / c).powf(forca) } else { 1.0 - (1.0 - c) * ((1.0 - q) / (1.0 - c)).powf(forca) }
}

/// Um fotograma em `gbrp`, lido em valores ao quadrado.
struct Imagem<'a> {
    p: &'a [u8],
    l: usize,
    a: usize,
}

impl Imagem<'_> {
    #[inline]
    fn ler(&self, x: f32, y: f32, q: &[f32; 256]) -> [f32; 3] {
        let (x, y) = ((x - 0.5).clamp(0.0, (self.l - 1) as f32), (y - 0.5).clamp(0.0, (self.a - 1) as f32));
        let (i, j) = (x as usize, y as usize);
        let (fx, fy) = (x - i as f32, y - j as f32);
        let (i1, j1) = ((i + 1).min(self.l - 1), (j + 1).min(self.a - 1));
        let (k00, k10, k01, k11) = (j * self.l + i, j * self.l + i1, j1 * self.l + i, j1 * self.l + i1);
        let n = self.l * self.a;
        std::array::from_fn(|c| {
            let p = &self.p[c * n..];
            // Entre píxeis mistura-se como a placa gráfica (nos valores gravados); o quadrado faz-se a seguir.
            let cima = p[k00] as f32 + (p[k10] as f32 - p[k00] as f32) * fx;
            let baixo = p[k01] as f32 + (p[k11] as f32 - p[k01] as f32) * fx;
            let v = cima + (baixo - cima) * fy;
            let i = v as usize;
            q[i] + (q[(i + 1).min(255)] - q[i]) * (v - i as f32)
        })
    }
}

/// A ampliação na aproximação, em `q`: o plano que sai cresce até ao corte; o que entra acaba de chegar.
fn mergulho(q: f32, c: f32, entra: bool, forca: f32) -> f32 {
    if entra { CHEGA.powf(((1.0 - q.clamp(c, 1.0)) / (1.0 - c)).powf(2.2)) } else { MERGULHA.powf(-(q.clamp(0.0, c) / c).powf(forca)) }
}

/// Fora do quadro, a imagem continua ao espelho.
fn espelho(x: f32, lado: f32) -> f32 {
    let r = x.rem_euclid(2.0 * lado);
    if r > lado { 2.0 * lado - r } else { r }
}

fn metade(p: &[u8], l: usize, a: usize) -> Vec<u8> {
    let (ml, ma) = (l / 2, a / 2);
    let mut v = Vec::with_capacity(ml * ma * 3);
    for c in 0..3 {
        let p = &p[c * l * a..];
        for y in 0..ma {
            for x in 0..ml {
                let k = 2 * y * l + 2 * x;
                v.push(((p[k] as u32 + p[k + 1] as u32 + p[k + l] as u32 + p[k + l + 1] as u32 + 2) / 4) as u8);
            }
        }
    }
    v
}

/// Volta ao tamanho inteiro, entre os quatro píxeis mais próximos.
fn crescer(p: &[u8], ml: usize, ma: usize, sai: &mut [u8], l: usize, a: usize) {
    for c in 0..3 {
        let (p, sai) = (&p[c * ml * ma..(c + 1) * ml * ma], &mut sai[c * l * a..(c + 1) * l * a]);
        for (y, linha) in sai.chunks_exact_mut(l).enumerate() {
            let v = ((y as f32 + 0.5) / 2.0 - 0.5).clamp(0.0, (ma - 1) as f32);
            let (j, fy) = (v as usize, v.fract());
            let (cima, baixo) = (&p[j * ml..], &p[(j + 1).min(ma - 1) * ml..]);
            for (x, s) in linha.iter_mut().enumerate() {
                let u = ((x as f32 + 0.5) / 2.0 - 0.5).clamp(0.0, (ml - 1) as f32);
                let (i, fx) = (u as usize, u.fract());
                let i1 = (i + 1).min(ml - 1);
                let em = |q: &[u8]| q[i] as f32 + (q[i1] as f32 - q[i] as f32) * fx;
                *s = (em(cima) + (em(baixo) - em(cima)) * fy + 0.5) as u8;
            }
        }
    }
}

/// De onde vem cada ponto do quadro numa amostra: `escala` vezes o ponto, mais o desvio.
#[derive(Clone, Copy)]
struct Sitio {
    escala: f32,
    x: f32,
    y: f32,
}

/// A média das `amostras` dos dois planos, com `mistura` do segundo. Nenhuma roda: cada linha do quadro vem de uma altura só, e as
/// colunas são as mesmas em todas as linhas. Fazer as contas assim, e não ponto a ponto, é várias vezes mais depressa.
/// Desfocado não tem pormenor: lê-se de uma versão reduzida (`nivel`) e, se for muito, faz-se a metade do tamanho.
/// `ao_espelho`: fora do quadro a imagem continua ao contrário; senão repete-se a borda. `brilhos`: média das quartas potências.
#[allow(clippy::too_many_arguments)]
fn somar(fica: &mut [u8], (l, a): (usize, usize), (pa, pb): (&[u8], &[u8]), mistura: f32, nivel: u32, amostras: &[[Sitio; 2]], ao_espelho: bool, brilhos: bool) {
    let e = if nivel < 2 { 1 } else { 2 };
    let (ml, ma) = (l / e, a / e);
    // Entre que dois píxeis se lê, e quanto vale o segundo.
    let onde = |n: usize, lado: usize, escala: f32, desvio: f32, max: usize| -> Vec<(u32, u32, f32)> {
        (0..n)
            .map(|x| {
                let u = escala * (x as f32 + 0.5) * e as f32 + desvio;
                let u = ((if ao_espelho { espelho(u, lado as f32) } else { u }) * max as f32 / lado as f32 - 0.5).clamp(0.0, (max - 1) as f32);
                (u as u32, (u as u32 + 1).min(max as u32 - 1), u.fract())
            })
            .collect()
    };
    let mut planos = Vec::new();
    for (k, (p, peso)) in [(pa, 1.0 - mistura), (pb, mistura)].into_iter().enumerate().filter(|(_, x)| x.1 > 0.0) {
        let mut v = (std::borrow::Cow::Borrowed(p), l, a);
        for _ in 0..nivel {
            v = (metade(&v.0, v.1, v.2).into(), v.1 / 2, v.2 / 2);
        }
        let eixos: Vec<_> = amostras.iter().map(|s| (onde(ml, l, s[k].escala, s[k].x, v.1), onde(ma, a, s[k].escala, s[k].y, v.2))).collect();
        planos.push((v, peso / amostras.len() as f32, eixos));
    }
    let mut pequena = vec![0u8; if e == 1 { 0 } else { ml * ma * 3 }];
    let alvo: &mut [u8] = if e == 1 { &mut *fica } else { &mut pequena };
    let mut soma = vec![0.0f32; ml];
    let mut junta = vec![0.0f32; l];
    for (n, linha) in alvo.chunks_exact_mut(ml).enumerate() {
        let (c, y) = (n / ma, n % ma);
        soma.fill(0.0);
        for ((p, pl, pa), peso, eixos) in &planos {
            let p = &p[c * pl * pa..(c + 1) * pl * pa];
            let junta = &mut junta[..*pl];
            let mut feita = None;
            for (colunas, linhas) in eixos {
                let (j, j1, f) = linhas[y];
                if feita != Some((j, f)) {
                    feita = Some((j, f));
                    let (cima, baixo) = (&p[j as usize * pl..][..*pl], &p[j1 as usize * pl..][..*pl]);
                    for ((s, u), v) in junta.iter_mut().zip(cima).zip(baixo) {
                        *s = (*u as f32 + (*v as f32 - *u as f32) * f) / 255.0;
                    }
                }
                for (s, (i, i1, f)) in soma.iter_mut().zip(colunas) {
                    let (u, v) = (junta[*i as usize], junta[*i1 as usize]);
                    let v = u + (v - u) * f;
                    let v = v * v;
                    let v = if brilhos { v * v } else { v };
                    *s += v * peso;
                }
            }
        }
        for (sai, s) in linha.iter_mut().zip(&soma) {
            let v = if brilhos { s.sqrt() } else { *s };
            *sai = (v.clamp(0.0, 1.0).sqrt() * 255.0 + 0.5) as u8;
        }
    }
    if e == 2 {
        crescer(&pequena, ml, ma, fica, l, a);
    }
}

/// Junta os dois planos no fotograma `n`. `fica` traz o que está na linha do tempo e leva o resultado; `outro` é o que se
/// leu a mais.
pub fn juntar(fica: &mut [u8], outro: &[u8], l: usize, a: usize, j: &Janela, n: usize) {
    let quadrados: [f32; 256] = std::array::from_fn(|v| (v as f32 / 255.0).powi(2));
    let copia = fica.to_vec();
    let (pa, pb): (&[u8], &[u8]) = if n < j.corte { (&copia, outro) } else { (outro, &copia) };
    let total = (j.fim - j.inicio) as f32;
    let q = (n - j.inicio) as f32 / total + 0.5 / total;
    let c = (j.corte - j.inicio) as f32 / total;
    let meia = OBTURADOR / total / 2.0;
    let (fl, fa) = (l as f32, a as f32);
    // Os que andam: tantas amostras quantas o rasto pede, e a redução que apaga o espaço entre elas.
    let (s0, s1) = (caminho(q - meia, c, j.aceleracao as f32), caminho(q + meia, c, j.aceleracao as f32));
    let amostras = |rasto: f32| (rasto / 3.0).ceil().clamp(1.0, AMOSTRAS);
    let nivel_de = |rasto: f32, k: f32| if rasto < 6.0 { 0 } else if rasto / k < 3.5 { 1 } else if rasto / k < 8.0 { 2 } else { 3 };
    let mistura = suave(c - TROCA, c + TROCA, q);
    // Lê os dois planos ao longo do rasto, de `s0` a `s1`: `onde` diz, para cada passo, de onde vem cada um.
    let andar = |fica: &mut [u8], (s0, s1): (f32, f32), rasto: f32, mistura: f32, onde: &dyn Fn(f32) -> [Sitio; 2]| {
        let k = amostras(rasto);
        let passos: Vec<_> = (0..k as usize).map(|i| onde(s0 + (s1 - s0) * (i as f32 + 0.5) / k)).collect();
        somar(fica, (l, a), (pa, pb), mistura, nivel_de(rasto, k), &passos, true, false);
    };
    match j.codigo {
        Codigo::Movimento => {
            let (dx, dy) = eixo(j.direcao);
            let lado = if dx != 0.0 { fl } else { fa } * ANDA;
            andar(fica, (s0, s1), (s1 - s0) * lado, mistura, &|s| [s * lado, (s - 1.0) * lado].map(|d| Sitio { escala: 1.0, x: -dx * d, y: -dy * d }));
        }
        Codigo::Aproximacao => {
            let (px, py) = (j.centro[0] as f32 * fl, j.centro[1] as f32 * fa);
            let maior = (px.max(fl - px)).hypot(py.max(fa - py));
            let entra = q > c;
            let meia = if entra { OBTURADOR_A_CHEGAR } else { OBTURADOR } / total / 2.0;
            let em = |q: f32| mergulho(q, c, entra, j.aceleracao as f32);
            // Aqui é corte seco, sem mistura: a velocidade esconde-o.
            andar(fica, (q - meia, q + meia), maior * (em(q - meia) / em(q + meia)).ln(), f32::from(u8::from(entra)), &|q| {
                let e = em(q);
                [Sitio { escala: e, x: px * (1.0 - e), y: py * (1.0 - e) }; 2]
            });
        }
        Codigo::Foco => {
            let quanto = if q < c { suave(0.0, 1.0, q / c) } else { suave(0.0, 1.0, (1.0 - q) / (1.0 - c)) };
            let raio = RAIO * fl * quanto;
            let nivel = if raio < 3.0 { 0 } else if raio < 8.0 { 1 } else if raio < 24.0 { 2 } else if raio < 110.0 { 3 } else { 4 };
            let bolhas = (2.0 * raio).clamp(BOLHAS.0, BOLHAS.1).floor();
            let mistura = suave(c - TROCA_NO_FOCO, c + TROCA_NO_FOCO, q);
            let cresce = 1.0 / (1.0 + RESPIRA * quanto);
            let passos: Vec<_> = (0..bolhas as usize)
                .map(|i| {
                    let (dx, dy) = bolha(i, bolhas, raio);
                    [Sitio { escala: cresce, x: fl / 2.0 * (1.0 - cresce) + dx, y: fa / 2.0 * (1.0 - cresce) + dy }; 2]
                })
                .collect();
            // Mais um quadrado: os brilhos mandam, e abrem em bolhas.
            somar(fica, (l, a), (pa, pb), mistura, nivel, &passos, false, true);
        }
        Codigo::Luz => {
            let (dx, dy) = (j.direcao.to_radians().cos() as f32, j.direcao.to_radians().sin() as f32);
            let comprido = (dx * fl).abs() + (dy * fa).abs();
            // A faixa entra de fora do quadro, passa a meio no corte e sai do outro lado.
            let anda = -0.7 + 2.4 * if q < c { suave(0.0, 1.0, 0.5 * q / c) } else { 1.0 - suave(0.0, 1.0, 0.5 * (1.0 - q) / (1.0 - c)) };
            let forca = ILUMINA * suave(0.0, 0.2, q) * suave(0.0, 0.2, 1.0 - q);
            let (ia, ib) = (Imagem { p: pa, l, a }, Imagem { p: pb, l, a });
            let ponto = |x: f32, y: f32| -> [f32; 3] {
                let (u, v) = (x - fl / 2.0, y - fa / 2.0);
                let ao_lado = (v * dx - u * dy) / fl.max(fa);
                let p = (u * dx + v * dy) / comprido + 0.5 + 0.35 * ao_lado * ao_lado - anda;
                let m = 1.0 - suave(-TROCA_NA_LUZ, TROCA_NA_LUZ, p);
                let (za, zb) = (ia.ler(x, y, &quadrados), ib.ler(x, y, &quadrados));
                let f: [f32; 3] = std::array::from_fn(|k| za[k] + (zb[k] - za[k]) * m);
                let luz = forca * (-(p / FAIXA) * (p / FAIXA)).exp();
                let h: [f32; 3] = std::array::from_fn(|k| f[k] * (1.0 + luz * TOM_DA_LUZ[k]));
                // Mais luz no que lá está, como na película: o canal mais forte aproxima-se do branco sem lá chegar, e os outros
                // vão com ele, para a cor ficar.
                let maior = |v: &[f32; 3]| v[0].max(v[1]).max(v[2]);
                let chega = 1.0 - (1.0 - maior(&f)).max(0.0).powf(1.0 + luz);
                h.map(|x| x / maior(&h).max(1e-6) * chega)
            };
            for y in 0..a {
                for x in 0..l {
                    for (k, v) in ponto(x as f32 + 0.5, y as f32 + 0.5).into_iter().enumerate() {
                        fica[k * l * a + y * l + x] = (v.clamp(0.0, 1.0).sqrt() * 255.0 + 0.5) as u8;
                    }
                }
            }
        }
    }
}

/// As quatro direcções: numa diagonal os dois planos deixavam cantos vazios.
fn eixo(graus: f64) -> (f32, f32) {
    match ((graus / 90.0).round() as i64).rem_euclid(4) {
        0 => (1.0, 0.0),
        1 => (0.0, 1.0),
        2 => (-1.0, 0.0),
        _ => (0.0, -1.0),
    }
}

/// O ponto `i`, de `n`, do disco do desfoque (espiral de Fermat: enche o círculo por igual).
fn bolha(i: usize, n: f32, raio: f32) -> (f32, f32) {
    let r = raio * ((i as f32 + 0.5) / n).sqrt();
    let t = i as f32 * 2.399_963_2;
    (r * t.cos(), r * t.sin())
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::projecto::{ia::PlanoVisto, novo, Bruto, Media, Original, Transicao};

    fn projecto(entrada: i64, saida: i64) -> Projecto {
        let mut p = novo("x", None);
        p.brutos.push(Bruto {
            id: "b".into(), nome: "b.mp4".into(), original: Original { caminho: "/b".into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
            comprimido: None, media: Media { duracao_ms: 10_040, ..Default::default() }, claquete: None, ruido_da_sala: None,
        });
        let clip = |id: &str, posicao_ms| Clip { id: id.into(), bruto_id: "b".into(), entrada_ms: entrada, saida_ms: saida, posicao_ms, velocidade: 1.0, cor: None, camara: None, por_cima: None };
        p.linha_do_tempo.faixas[0].clips = vec![clip("a", 0), clip("c", saida - entrada)];
        p.imagem.transicoes = vec![Transicao { clip_id: "c".into(), codigo: "movimento".into(), ..Default::default() }];
        p
    }

    #[test]
    fn usa_so_a_imagem_que_sobra_e_a_linha_do_tempo_nao_mexe() {
        let p = projecto(1000, 3000);
        let j = janelas(&p);
        assert_eq!((j[0].inicio, j[0].corte, j[0].fim), (51, 60, 69));
        assert_eq!((j[0].inicio_ms, j[0].corte_ms, j[0].fim_ms), (1700.0, 2000.0, 2300.0));
        let ler = |quais| sobras(&p, &j, quais).iter().map(|(c, n)| (c.id.clone(), c.entrada_ms, c.saida_ms, n.imagens)).collect::<Vec<_>>();
        assert_eq!(ler(0..999), [("c".to_string(), 700, 1000, 9), ("a".to_string(), 3000, 3300, 9)]);
        // Partida em dois blocos no meio da passagem: cada um lê só a parte dele.
        assert_eq!(ler(0..54), [("c".to_string(), 700, 800, 3)]);
        assert_eq!(ler(54..999), [("c".to_string(), 800, 1000, 6), ("a".to_string(), 3000, 3300, 9)]);
        assert_eq!((alcance(&j, "a", 60), alcance(&j, "c", 60)), (0..69, -9..60));
        // Só há 200 ms antes da entrada: encolhe dos dois lados. Com 100, já não vale a pena: corte seco.
        assert_eq!(janelas(&projecto(200, 2200)).first().map(|j| (j.inicio, j.fim)), Some((54, 66)));
        assert!(janelas(&projecto(100, 2100)).is_empty());
        // Nada depois da saída: corte seco.
        assert!(janelas(&projecto(1000, 10_000)).is_empty());
    }

    #[test]
    fn nao_vai_buscar_imagem_a_outra_cena_nem_inventa() {
        let mut p = projecto(1000, 3000);
        p.ia.planos = vec![PlanoVisto { bruto_id: "b".into(), inicio_ms: 950, fim_ms: 6000, ..Default::default() }];
        assert!(janelas(&p).is_empty(), "antes do plano está outra cena");
        p.ia.planos.clear();
        let mudar = |f: &dyn Fn(&mut Transicao)| {
            let mut q = p.clone();
            f(&mut q.imagem.transicoes[0]);
            janelas(&q)
        };
        assert!(mudar(&|t| t.clip_id = "a".into()).is_empty(), "o primeiro plano não tem de onde vir");
        assert!(mudar(&|t| t.clip_id = "z".into()).is_empty() && mudar(&|t| t.codigo = "cubo".into()).is_empty());
        let torto = mudar(&|t| (t.direcao, t.corte, t.duracao_ms) = (f64::NAN, f64::NAN, 90_000));
        assert!(torto[0].direcao == 180.0 && torto[0].fim - torto[0].inicio == 36);
    }

    #[test]
    fn comeca_num_plano_acaba_no_outro_e_nao_salta() {
        let (l, a) = (36usize, 64usize);
        let (escuro, claro) = (vec![60u8; l * a * 3], vec![180u8; l * a * 3]);
        for codigo in [Codigo::Movimento, Codigo::Foco, Codigo::Aproximacao, Codigo::Luz] {
            let j = Janela { clip_id: "c".into(), sai_id: "a".into(), codigo, inicio_ms: 0.0, corte_ms: 0.0, fim_ms: 0.0, inicio: 0, corte: 12, fim: 24, direcao: 0.0, centro: [0.5, 0.5], aceleracao: 4.0 };
            let medias: Vec<f64> = (0..24)
                .map(|n| {
                    let (mut fica, outro) = if n < 12 { (escuro.clone(), &claro) } else { (claro.clone(), &escuro) };
                    juntar(&mut fica, outro, l, a, &j, n);
                    fica.iter().map(|&v| v as f64).sum::<f64>() / fica.len() as f64
                })
                .collect();
            assert!((medias[0] - 60.0).abs() < 4.0 && (medias[23] - 180.0).abs() < 4.0, "{codigo:?}: {medias:.0?}");
            // A aproximação é um corte seco escondido pela velocidade; as outras não saltam.
            assert!(codigo == Codigo::Aproximacao || medias.windows(2).all(|p| (p[1] - p[0]).abs() < 70.0), "{codigo:?}: {medias:.0?}");
        }
    }

    /// Desfocar é apagar: um risco claro abre numa mancha lisa, e não em várias cópias dele ao lado umas das outras.
    #[test]
    fn o_desfoque_nao_deixa_aneis() {
        let (l, a) = (1080usize, 96usize);
        let risco: Vec<u8> = (0..3).flat_map(|_| (0..l * a).map(|k| if (520..560).contains(&(k % l)) { 230u8 } else { 30 })).collect();
        let j = Janela { clip_id: "c".into(), sai_id: "a".into(), codigo: Codigo::Foco, inicio_ms: 0.0, corte_ms: 0.0, fim_ms: 0.0, inicio: 0, corte: 14, fim: 28, direcao: 0.0, centro: [0.5, 0.5], aceleracao: 4.0 };
        for n in [6, 9, 11, 13] {
            let mut fica = risco.clone();
            juntar(&mut fica, &risco, l, a, &j, n);
            let linha: Vec<f32> = fica[(a / 2) * l..][..l].iter().map(|v| f32::from(*v)).collect();
            // Do meio para fora só desce: uma cópia do risco voltava a subir.
            let sobe = |v: Vec<f32>| v.iter().scan(f32::MAX, |menor, x| { *menor = menor.min(*x); Some(x - *menor) }).fold(0.0, f32::max);
            let pior = sobe(linha[540..].to_vec()).max(sobe(linha[..540].iter().rev().copied().collect()));
            assert!(pior <= 3.0, "{n}: volta a subir {pior}");
        }
    }

    /// Uma luz que passa não pode ser um clarão: num cenário claro, o cor-de-rosa continua cor-de-rosa.
    #[test]
    fn a_luz_que_passa_nunca_deixa_o_quadro_branco() {
        let (l, a) = (36usize, 64usize);
        let rosa: Vec<u8> = [175u8, 200, 235].iter().flat_map(|v| vec![*v; l * a]).collect();
        let j = Janela { clip_id: "c".into(), sai_id: "a".into(), codigo: Codigo::Luz, inicio_ms: 0.0, corte_ms: 0.0, fim_ms: 0.0, inicio: 0, corte: 15, fim: 30, direcao: 20.0, centro: [0.5, 0.5], aceleracao: 4.0 };
        for n in 0..30 {
            let mut fica = rosa.clone();
            juntar(&mut fica, &rosa, l, a, &j, n);
            let claros = (0..l * a).filter(|k| fica[*k] > 235).count();
            assert!(claros == 0, "{n}: {claros} pontos sem cor");
        }
    }

    #[test]
    fn a_direcao_vai_atras_do_que_se_mexe() {
        assert_eq!(direcao((0.02, 0.003), (0.01, 0.0)), Some(0.0));
        assert_eq!(direcao((0.0, 0.0), (0.0, -0.02)), Some(270.0));
        assert_eq!(direcao((-0.03, 0.0), (0.01, 0.0)), Some(180.0), "manda o mais rápido");
        assert_eq!(direcao((0.0005, 0.0), (0.0, 0.0005)), None);
    }

    #[test]
    fn a_curva_acelera_ate_ao_corte_e_trava_sem_saltar() {
        let v: Vec<f32> = (0..=100).map(|i| caminho(i as f32 / 100.0, 0.4, 4.0)).collect();
        assert!(v[0] == 0.0 && (v[40] - 0.4).abs() < 1e-5 && v[100] == 1.0 && v.windows(2).all(|p| p[1] >= p[0]));
        assert!(((v[41] - v[40]) - (v[40] - v[39])).abs() < 0.004, "a velocidade é a mesma dos dois lados do corte");
        assert_eq!([0.0f32, 5.0, 12.0, 25.0, -3.0].map(|x| espelho(x, 10.0)), [0.0, 5.0, 8.0, 5.0, 3.0]);
    }
}
