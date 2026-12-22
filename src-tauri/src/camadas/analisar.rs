//! A análise de um plano: quem é a pessoa, onde acaba e a que distância está cada coisa. Corre uma vez e fica guardada
//! (`ficheiro.rs`). Os modelos, as medidas e o porquê de cada escolha estão em `docs/camadas-ensaio.md`.
//!
//! - **PP-HumanSeg** diz onde está a pessoa e **MODNet** só desenha numa faixa à volta do bordo. Os dois alisam-se pelo movimento.
//! - **Video Depth Anything** vê 32 imagens de cada vez, uma em cada três; as do meio levam-se pelo movimento.
//! - No fim, mede-se se a separação aguentou: ver `julgar`.

use std::collections::VecDeque;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::process::Stdio;

use serde::{Deserialize, Serialize};

use super::contas::{fluxo, guiado, suave, Fluxo, Img};
use super::ficheiro::{Cabecalho, Escritor, Fotograma};
use super::modelos::Modelo;
use super::rede::Rede;
use super::Qualidade;
use crate::corte::ferramentas;

/// Lado maior da máscara.
const LADO: usize = 960;
/// Lado menor do que o modelo da distância vê, e quantas imagens de cada vez.
const LADO_DA_DISTANCIA: usize = 280;
const JANELA: usize = 32;
const REPETIDAS: usize = 8;
/// O modelo do bordo é o mais lento: vê uma imagem em cada duas e a outra leva-se pelo movimento.
const BORDO_EM: usize = 2;
/// Abaixo disto, os dois modelos vêem coisas diferentes e o bordo do MODNet não se usa (ensaio: 94 a 98 % nas cenas boas).
const ACORDO: f32 = 0.85;
/// Os dois modelos quase não vêem a mesma coisa: não há ninguém (ensaio: 0,1 num padrão desenhado, 0,59 numa aula com público).
const SEM_ACORDO: f32 = 0.4;
/// Imagem que troca de lado de um fotograma para o outro (ensaio: até 0,3 % nas boas, 0,7 a 2,5 % nas más).
const TROCA_BOA: f32 = 0.0045;
const TROCA_FRACA: f32 = 0.011;
/// Menos do que isto da imagem não é uma pessoa: é ruído.
const PESSOA_MINIMA: f32 = 0.006;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Trabalho {
    pub video: PathBuf,
    /// Medidas do vídeo (a cópia leve) e imagens por segundo.
    pub medidas: [usize; 2],
    pub fps: f64,
    pub de_ms: i64,
    pub ate_ms: i64,
    pub destino: PathBuf,
    pub modelos: PathBuf,
    /// Experimentar a placa gráfica.
    pub placa: bool,
}

/// Um fotograma pequeno, um canal por imagem, de 0 a 1.
pub(super) struct Foto {
    pub rgb: [Img; 3],
    pub luz: Img,
}

impl Foto {
    fn de(b: &[u8], l: usize, a: usize) -> Self {
        let canal = |c: usize| Img { l, a, v: b.iter().skip(c).step_by(3).map(|x| *x as f32 / 255.0).collect() };
        let rgb = [canal(0), canal(1), canal(2)];
        let mut luz = rgb[1].clone();
        luz.v.iter_mut().zip(rgb[0].v.iter().zip(&rgb[2].v)).for_each(|(g, (r, b))| *g = 0.2126 * r + 0.7152 * *g + 0.0722 * b);
        Foto { rgb, luz }
    }
    /// Os três canais seguidos, no tamanho pedido, com `(x − media) / desvio`.
    fn entrada(&self, l: usize, a: usize, media: [f32; 3], desvio: [f32; 3]) -> Vec<f32> {
        (0..3).flat_map(|c| self.rgb[c].mudar(l, a).v.into_iter().map(move |x| (x - media[c]) / desvio[c]).collect::<Vec<_>>()).collect()
    }
}

pub(super) struct Leitor {
    filho: std::process::Child,
    saida: std::process::ChildStdout,
    b: Vec<u8>,
    l: usize,
    a: usize,
}

impl Leitor {
    pub fn novo(t: &Trabalho, de_s: f64, segundos: f64, fps: f64, (l, a): (usize, usize)) -> Result<Self, String> {
        let mut filho = ferramentas::comando("ffmpeg")
            .args(["-v", "error", "-ss", &format!("{:.4}", de_s.max(0.0)), "-t", &format!("{segundos:.4}"), "-i"])
            .arg(&t.video)
            .args(["-an", "-vf", &format!("fps={fps:.6},scale={l}:{a}:flags=area,format=rgb24"), "-f", "rawvideo", "-"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
        let saida = filho.stdout.take().unwrap();
        Ok(Leitor { filho, saida, b: vec![0; l * a * 3], l, a })
    }
    pub fn seguinte(&mut self) -> Option<Foto> {
        self.saida.read_exact(&mut self.b).ok()?;
        Some(Foto::de(&self.b, self.l, self.a))
    }
}
impl Drop for Leitor {
    fn drop(&mut self) {
        let _ = self.filho.kill();
        let _ = self.filho.wait();
    }
}

fn multiplo(x: f64, m: usize) -> usize {
    ((x / m as f64).round() as usize * m).max(m)
}

/// Entre dois limites, com a passagem suave.
pub(super) fn curva(x: f32, de: f32, ate: f32) -> f32 {
    suave((x - de) / (ate - de))
}

struct Pessoa(Rede);
impl Pessoa {
    const LADO: usize = 192;
    fn ver(&mut self, f: &Foto) -> Result<Img, String> {
        let n = Self::LADO;
        let (m, v) = self.0.correr(vec![1, 3, n, n], f.entrada(n, n, [0.5; 3], [0.5; 3]))?;
        if m != [1, 2, n, n] {
            return Err("o modelo da pessoa respondeu com outras medidas".into());
        }
        let (fundo, pessoa) = v.split_at(n * n);
        let ja_feito = v.iter().all(|x| (-0.01..=1.01).contains(x));
        let mut m = Img { l: n, a: n, v: fundo.iter().zip(pessoa).map(|(f, p)| if ja_feito { *p } else { 1.0 / (1.0 + (f - p).exp()) }).collect() };
        // Nas últimas linhas o modelo perde força; quem sai do quadro por baixo continua até ao fim.
        let certa = n * 96 / 100;
        for y in certa..n {
            for x in 0..n {
                m.v[y * n + x] = m.v[y * n + x].max(m.v[(certa - 1) * n + x]);
            }
        }
        Ok(m)
    }
}

struct Bordo(Rede, usize, usize);
impl Bordo {
    fn medidas(l: usize, a: usize) -> (usize, usize) {
        let k = 512.0 / l.min(a) as f64;
        (multiplo(l as f64 * k, 32), multiplo(a as f64 * k, 32))
    }
    fn ver(&mut self, f: &Foto) -> Result<Img, String> {
        let (l, a) = (self.1, self.2);
        let (_, v) = self.0.correr(vec![1, 3, a, l], f.entrada(l, a, [0.5; 3], [0.5; 3]))?;
        if v.len() != l * a {
            return Err("o modelo do bordo respondeu com outras medidas".into());
        }
        Ok(Img { l, a, v }.mudar(f.luz.l, f.luz.a))
    }
}

/// A distância: junta as janelas de 32 e entrega as imagens que já não mudam.
struct Distancia {
    rede: Rede,
    l: usize,
    a: usize,
    entradas: VecDeque<Vec<f32>>,
    /// As últimas repetidas da janela anterior, já na escala de todas.
    antes: Vec<Img>,
    /// O que é o mais longe (0) e o mais perto (1): fixa-se na primeira janela.
    escala: Option<(f32, f32)>,
}

impl Distancia {
    fn medidas(l: usize, a: usize) -> (usize, usize) {
        let k = LADO_DA_DISTANCIA as f64 / l.min(a) as f64;
        // Um formato muito comprido encolhe: o tempo e a memória crescem com a área.
        let k = k.min((150_000.0 / (l as f64 * a as f64)).sqrt());
        (multiplo(l as f64 * k, 14), multiplo(a as f64 * k, 14))
    }
    fn por(&mut self, f: &Foto) {
        self.entradas.push_back(f.entrada(self.l, self.a, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]));
    }
    fn prontas(&mut self, acabou: bool) -> Result<Vec<Img>, String> {
        let mut saem = vec![];
        while self.entradas.len() >= JANELA || (acabou && self.entradas.len() > if self.escala.is_some() { REPETIDAS } else { 0 }) {
            let ha = self.entradas.len().min(JANELA);
            let mut x = Vec::with_capacity(JANELA * 3 * self.l * self.a);
            (0..JANELA).for_each(|i| x.extend(&self.entradas[i.min(ha - 1)]));
            let (_, v) = self.rede.correr(vec![1, JANELA, 3, self.a, self.l], x)?;
            let n = self.l * self.a;
            if v.len() != JANELA * n || !v.iter().all(|x| x.is_finite()) {
                return Err("o modelo da distância respondeu mal".into());
            }
            let mut d: Vec<Img> = v.chunks_exact(n).take(ha).map(|v| Img { l: self.l, a: self.a, v: v.to_vec() }.mudar(self.l / 2, self.a / 2)).collect();
            match self.escala {
                None => {
                    let mut t: Vec<f32> = d.iter().flat_map(|i| i.v.iter().step_by(7).copied()).collect();
                    t.sort_by(f32::total_cmp);
                    let em = |q: f64| t[((t.len() - 1) as f64 * q) as usize];
                    let (longe, perto) = (em(0.01), em(0.99));
                    self.escala = Some((longe, (perto - longe).max(1e-3)));
                    let (z, k) = self.escala.unwrap();
                    d.iter_mut().for_each(|i| i.v.iter_mut().for_each(|x| *x = (*x - z) / k));
                }
                Some(_) => {
                    let (k, z) = recta(d.iter().zip(&self.antes));
                    d.iter_mut().for_each(|i| i.v.iter_mut().for_each(|x| *x = *x * k + z));
                    let r = self.antes.len();
                    for (i, velha) in self.antes.iter().enumerate().take(d.len()) {
                        let q = (i as f32 + 0.5) / r as f32;
                        d[i] = velha.com(&d[i], |v, n| v + (n - v) * q);
                    }
                }
            }
            let fim = acabou && self.entradas.len() <= JANELA;
            let ficam = if fim { 0 } else { REPETIDAS };
            self.antes = d.split_off(d.len() - ficam);
            saem.extend(d);
            self.entradas.drain(..ha - ficam);
            if fim {
                self.entradas.clear();
            }
        }
        Ok(saem)
    }
}

/// A recta (multiplicar, somar) que melhor leva `nova` a `velha`. Em 64 bits: em 32, com milhões de pontos, saía torta.
fn recta<'a>(pares: impl Iterator<Item = (&'a Img, &'a Img)>) -> (f32, f32) {
    let (mut n, mut x, mut y, mut xx, mut xy) = (0f64, 0f64, 0f64, 0f64, 0f64);
    for (nova, velha) in pares {
        for (a, b) in nova.v.iter().zip(&velha.v) {
            let (a, b) = (*a as f64, *b as f64);
            (n, x, y, xx, xy) = (n + 1.0, x + a, y + b, xx + a * a, xy + a * b);
        }
    }
    let det = n * xx - x * x;
    if n == 0.0 || det.abs() < 1e-9 {
        return (1.0, 0.0);
    }
    let k = (n * xy - x * y) / det;
    if k <= 0.0 { (1.0, ((y - x) / n) as f32) } else { (k as f32, ((y - k * x) / n) as f32) }
}

/// Junta as duas máscaras: o pequeno decide a zona, o do bordo só manda à volta dele.
#[derive(Default)]
pub(super) struct Juntar {
    pessoa: Option<Img>,
    bordo: Option<Img>,
}
impl Juntar {
    /// Devolve a máscara e quanto da imagem trocou de lado.
    pub fn passo(&mut self, f: &Foto, nova: &Img, bordo: Option<Img>, usa_bordo: bool, mov: Option<&Fluxo>) -> (Img, f32) {
        let mut b = nova.cada(|x| curva(x, 0.1, 0.9));
        let mut troca = 0.0;
        if let (Some(m), Some(p)) = (mov, &self.pessoa) {
            let q = m.levar(p);
            troca = b.v.iter().zip(&q.v).filter(|(a, b)| (**a - **b).abs() > 0.5).count() as f32 / b.v.len() as f32;
            let longe = b.v.iter().zip(&q.v).map(|(a, b)| (a - b).abs()).sum::<f32>() / b.v.len() as f32;
            if longe < 0.05 {
                b = b.com(&q, |n, v| 0.35 * n + 0.65 * v);
            }
        }
        self.pessoa = Some(b.clone());
        let (l, a) = (f.luz.l, f.luz.a);
        if !usa_bordo {
            let g = guiado(&f.luz, &b.mudar(l, a), l.max(a) / 90, 4e-4);
            return (g.cada(|x| curva(x, 0.08, 0.92)), troca);
        }
        let m = match (bordo, mov, &self.bordo) {
            (Some(n), Some(m), Some(v)) => {
                let q = m.levar(v);
                let d = n.com(&q, |n, q| q - n).borrar(2.0);
                let mut s = n;
                s.v.iter_mut().zip(q.v.iter().zip(&d.v)).for_each(|(n, (q, d))| *n += (q - *n) * 0.55 * (1.0 - d.abs() * 2.5).clamp(0.0, 1.0));
                s
            }
            (Some(n), ..) => n,
            (None, Some(m), Some(v)) => m.levar(v),
            _ => b.mudar(l, a),
        };
        self.bordo = Some(m.clone());
        // A zona, desfocada: por fora acaba numa faixa larga, por dentro noutra mais curta.
        let zona = b.cada(|x| if x > 0.5 { 1.0 } else { 0.0 }).mudar(l / 4, a / 4);
        let fora = zona.borrar(l.max(a) as f32 * 0.0055).cada(|x| curva(x, 0.02, 0.35)).mudar(l, a);
        let dentro = zona.borrar(l.max(a) as f32 * 0.003).cada(|x| curva(x, 0.86, 1.0)).mudar(l, a);
        let mut s = m;
        s.v.iter_mut().zip(fora.v.iter().zip(&dentro.v)).for_each(|(m, (f, d))| *m = (*m * f).max(*d));
        (s, troca)
    }
}

/// Encosta a máscara ao contorno verdadeiro. À volta do bordo, a cor de cada ponto diz quanto é pessoa e quanto é fundo, por
/// comparação com a cor de cada um ali ao lado. Onde as duas cores se parecem, fica o que os modelos disseram.
/// Sem isto, a máscara sobrava uns pontos para fora e um fundo claro ficava como uma auréola à volta da cabeça.
pub(super) fn encostar(f: &Foto, m: Img) -> Img {
    let (l, a) = (m.l, m.a);
    let (pl, pa) = (l / 3, a / 3);
    let pequena = m.mudar(pl, pa);
    let (certa, fora) = (pequena.cada(|x| if x > 0.92 { 1.0 } else { 0.0 }), pequena.cada(|x| if x < 0.03 { 1.0 } else { 0.0 }));
    let desvio = l.max(a) as f32 / 210.0;
    let (peso_p, peso_f) = (certa.borrar(desvio), fora.borrar(desvio));
    let uma = |c: &Img| {
        let c = c.mudar(pl, pa);
        [(&certa, &peso_p), (&fora, &peso_f)].map(|(onde, peso)| c.com(onde, |x, w| x * w).borrar(desvio).com(peso, |x, w| x / w.max(1e-4)).mudar(l, a))
    };
    // Um canal em cada fio: enquanto isto corre, os modelos estão parados.
    let cores: Vec<[Img; 2]> = std::thread::scope(|s| f.rgb.each_ref().map(|c| s.spawn(|| uma(c))).into_iter().map(|h| h.join().unwrap()).collect());
    let (peso_p, peso_f) = (peso_p.mudar(l, a), peso_f.mudar(l, a));
    let mut s = m;
    for (i, x) in s.v.iter_mut().enumerate() {
        if !(0.004..=0.996).contains(x) || peso_p.v[i] < 0.01 || peso_f.v[i] < 0.01 {
            continue;
        }
        let (mut cima, mut baixo) = (0.0, 0.0);
        for (c, [p, q]) in f.rgb.iter().zip(&cores) {
            let d = p.v[i] - q.v[i];
            (cima, baixo) = (cima + (c.v[i] - q.v[i]) * d, baixo + d * d);
        }
        // Nunca vira o contrário do que os modelos viram: só afina a passagem.
        let pela_cor = (cima / baixo.max(1e-5)).clamp(curva(*x, 0.45, 1.0), curva(*x, 0.0, 0.55));
        *x += (pela_cor - *x) * curva(baixo, 0.004, 0.03);
    }
    s
}

/// Se a separação aguentou, em palavras, e a confiança em cada fotograma (0 a 1).
pub(super) fn julgar(trocas: &[f32], area: f32, acordo: Option<f32>, mesa: bool) -> (Qualidade, Vec<f32>) {
    let mediana = |v: &[f32]| {
        let mut v = v.to_vec();
        v.sort_by(f32::total_cmp);
        v.get(v.len() / 2).copied().unwrap_or(0.0)
    };
    // A mediana à volta: um corte ou um salto do próprio vídeo é um fotograma só e não conta como falha.
    let perto = |i: usize| mediana(&trocas[i.saturating_sub(10)..(i + 11).min(trocas.len())]);
    let crua: Vec<f32> = (0..trocas.len()).map(|i| 1.0 - suave((perto(i) - TROCA_FRACA) / TROCA_FRACA)).collect();
    // Apaga-se e acende-se devagar.
    let confianca: Vec<f32> = (0..crua.len()).map(|i| (i.saturating_sub(6)..(i + 7).min(crua.len())).map(|k| crua[k]).sum::<f32>() / ((i + 7).min(crua.len()) - i.saturating_sub(6)) as f32).collect();
    let media = trocas.iter().sum::<f32>() / trocas.len().max(1) as f32;
    let tremida = mediana(trocas).max(media * 0.5);
    let falham = confianca.iter().filter(|c| **c < 0.5).count() as f32 / confianca.len().max(1) as f32;
    let q = |estado: &str, porque: &str| Qualidade { estado: estado.into(), porque: porque.into(), troca: media, acordo: acordo.unwrap_or(1.0), area, tipo: if mesa { "mesa" } else { "pessoa" }.into(), frente: false };
    let q = if area < PESSOA_MINIMA || acordo.is_some_and(|a| a < SEM_ACORDO) {
        q("ma", "Não encontrei ninguém neste plano.")
    } else if tremida > TROCA_FRACA || falham > 0.4 {
        q("ma", if mesa { "Neste plano o recorte das mãos salta de imagem para imagem." } else { "Neste plano o recorte da pessoa salta de imagem para imagem." })
    } else if falham > 0.0 {
        q("fraca", "Em parte do plano o recorte não aguenta: aí as camadas apagam-se.")
    } else if tremida > TROCA_BOA {
        q("fraca", "O recorte treme um pouco nos bordos. Vê o plano a andar antes de aprovar.")
    } else if acordo.is_some_and(|a| a < 0.6) {
        q("fraca", "Não tenho a certeza do que é a pessoa neste plano. Vê o recorte antes de aprovar.")
    } else {
        q("boa", "")
    };
    (q, confianca)
}

fn iguais(a: &[f32], b: &[f32]) -> bool {
    let (mut min, mut max) = (f32::MAX, f32::MIN);
    a.iter().for_each(|x| (min, max) = (min.min(*x), max.max(*x)));
    a.len() == b.len() && b.iter().all(|x| x.is_finite()) && a.iter().zip(b).map(|(x, y)| (x - y).abs()).sum::<f32>() / a.len().max(1) as f32 <= 0.01 * (max - min).max(1e-3)
}

/// O modelo na placa, se ela existir e der o mesmo que o processador numa entrada de prova; senão, no processador.
fn escolher(t: &Trabalho, m: Modelo, medidas: &[(&str, usize)], prova: &[(&str, usize)], entrada: (Vec<usize>, Vec<f32>)) -> Result<(Rede, bool), String> {
    let f = m.caminho(&t.modelos);
    if t.placa && super::rede::ha_directml() {
        let na_placa = Rede::nova(&f, true, prova).and_then(|mut r| r.correr(entrada.0.clone(), entrada.1.clone()));
        if let Ok((_, p)) = na_placa {
            let (_, c) = Rede::nova(&f, false, prova)?.correr(entrada.0, entrada.1)?;
            if iguais(&c, &p) {
                if let Ok(r) = Rede::nova(&f, true, medidas) {
                    return Ok((r, true));
                }
            }
        }
    }
    Ok((Rede::nova(&f, false, medidas)?, false))
}

/// Faz a análise. `andar` recebe de 0 a 1.
pub fn analisar(t: &Trabalho, andar: &mut dyn FnMut(f64)) -> Result<Qualidade, String> {
    super::rede::ligar()?;
    let [vl, va] = t.medidas;
    let k = (LADO as f64 / vl.max(va) as f64).min(1.0);
    let (l, a) = (multiplo(vl as f64 * k, 4), multiplo(va as f64 * k, 4));
    // Acima de 30 por segundo basta uma imagem em cada duas.
    let passo = (t.fps / 30.5).floor() as usize + 1;
    let fps = t.fps / passo as f64;
    let primeiro = (t.de_ms.max(0) as f64 * t.fps / 1000.0 + 0.01).floor();
    let total = (((t.ate_ms - t.de_ms) as f64 / 1000.0 * fps).ceil() as usize).max(1);
    // Começa meio fotograma antes, para o primeiro ser mesmo este.
    let (inicio_s, dura_s) = ((primeiro - 0.5) / t.fps, (total as f64 + 0.5) / fps);

    let mut pessoa = Pessoa(Rede::nova(&Modelo::Pessoa.caminho(&t.modelos), false, &[])?);
    // Cinco imagens espalhadas dizem se há alguém e se vale a pena o modelo do bordo.
    let mut provas = vec![];
    for i in 0..5 {
        let s = (primeiro + 0.5) / t.fps + (i as f64 + 0.5) / 5.0 * (total as f64 - 1.0).max(0.0) / fps;
        provas.extend(Leitor::novo(t, s - 0.5 / t.fps, 2.0 / fps.min(t.fps), fps, (l, a))?.seguinte());
    }
    let prova = provas.first().ok_or("não consegui ler este plano")?;
    let (bl, ba) = Bordo::medidas(l, a);
    let entrada = (vec![1, 3, ba, bl], prova.entrada(bl, ba, [0.5; 3], [0.5; 3]));
    let (rede, bordo_na_placa) = escolher(t, Modelo::Bordo, &[], &[], entrada)?;
    let mut bordo = Bordo(rede, bl, ba);
    let (mut comum, mut juntos) = (0usize, 0usize);
    for f in &provas {
        let (p, b) = (pessoa.ver(f)?, bordo.ver(f)?.mudar(Pessoa::LADO, Pessoa::LADO));
        for (p, b) in p.v.iter().zip(&b.v) {
            (comum, juntos) = (comum + usize::from(*p > 0.5 && *b > 0.5), juntos + usize::from(*p > 0.5 || *b > 0.5));
        }
    }
    let acordo = comum as f32 / juntos.max(1) as f32;
    let usa_bordo = acordo >= ACORDO;
    andar(0.03);

    let (dl, da) = Distancia::medidas(l, a);
    let entrada = {
        // Uma prova pequena chega para saber se a placa faz as mesmas contas.
        let (pl, pa) = (multiplo(dl as f64 * 0.4, 14), multiplo(da as f64 * 0.4, 14));
        let x: Vec<f32> = (0..JANELA).flat_map(|i| provas[i * provas.len() / JANELA].entrada(pl, pa, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225])).collect();
        (vec![1, JANELA, 3, pa, pl], x)
    };
    let prova = [("height", entrada.0[3]), ("width", entrada.0[4])];
    let (rede, distancia_na_placa) = escolher(t, Modelo::Distancia, &[("height", da), ("width", dl)], &prova, entrada)?;
    drop(provas);
    let mut distancia = Distancia { rede, l: dl, a: da, entradas: VecDeque::new(), antes: vec![], escala: None };
    let de_quantos = ((fps / 8.0).round() as usize).max(1);

    let mut e = Escritor::novo(&t.destino)?;
    let mut leitor = Leitor::novo(t, inicio_s, dura_s, fps, (l, a))?;
    let mut juntar = Juntar::default();
    let (mut fotos, mut trocas): (Vec<Fotograma>, Vec<f32>) = (vec![], vec![]);
    let mut areas = 0f32;
    // À espera da distância: a imagem pequena (para o movimento) e a máscara, uma por fotograma a partir de `feitos`.
    let mut espera: VecDeque<(Img, Img)> = VecDeque::new();
    let mut chaves: VecDeque<Img> = VecDeque::new();
    let mut feitos = 0usize;
    let mut antes: Option<Img> = None;
    let mut ha_mais = true;
    while ha_mais {
        match leitor.seguinte().filter(|_| fotos.len() < total) {
            Some(f) => {
                let n = fotos.len();
                let pequena = f.luz.mudar(l / 4, a / 4);
                let mov = antes.as_ref().map(|v| fluxo(&pequena, v));
                let b = if usa_bordo && n % BORDO_EM == 0 { Some(bordo.ver(&f)?) } else { None };
                let (m, troca) = juntar.passo(&f, &pessoa.ver(&f)?, b, usa_bordo, mov.as_ref());
                let m = encostar(&f, m);
                areas += m.v.iter().sum::<f32>() / m.v.len() as f32;
                fotos.push(Fotograma { assunto: e.mascara(&m)?, ..Default::default() });
                trocas.push(troca);
                if n % de_quantos == 0 {
                    distancia.por(&f);
                }
                espera.push_back((pequena.clone(), m.mudar(dl / 2, da / 2)));
                antes = Some(pequena);
                andar(0.04 + 0.86 * n as f64 / total as f64);
            }
            None => ha_mais = false,
        }
        chaves.extend(distancia.prontas(!ha_mais)?);
        // De uma imagem vista à seguinte: cada uma do meio traz a distância das duas, pelo movimento.
        while !chaves.is_empty() && (chaves.len() >= 2 || !ha_mais) && !espera.is_empty() {
            let quantas = de_quantos.min(espera.len());
            let seguinte = espera.get(de_quantos).map(|x| x.0.clone()).filter(|_| chaves.len() >= 2);
            for i in 0..quantas {
                let d = if i == 0 {
                    chaves[0].clone()
                } else {
                    let x = fluxo(&espera[i].0, &espera[0].0).levar(&chaves[0]);
                    match &seguinte {
                        Some(s) => {
                            let q = i as f32 / de_quantos as f32;
                            x.com(&fluxo(&espera[i].0, s).levar(&chaves[1]), |p, s| p + (s - p) * q)
                        }
                        None => x,
                    }
                };
                let mut no_assunto: Vec<f32> = d.v.iter().zip(&espera[i].1.v).filter(|(_, m)| **m > 0.7).map(|(d, _)| *d).collect();
                no_assunto.sort_by(f32::total_cmp);
                let foto = &mut fotos[feitos + i];
                foto.distancia = e.distancia(&d)?;
                foto.onde_esta = no_assunto.get(no_assunto.len() / 2).copied().unwrap_or(f32::NAN);
            }
            espera.drain(..quantas);
            feitos += quantas;
            chaves.pop_front();
        }
    }
    if fotos.is_empty() || feitos < fotos.len() {
        return Err("não consegui ler este plano até ao fim".into());
    }
    let (mut qualidade, confianca) = julgar(&trocas, areas / fotos.len() as f32, Some(acordo), false);
    fotos.iter_mut().zip(confianca).for_each(|(f, c)| f.confianca = c);
    let na_distancia = (dl / 2, da / 2);
    if qualidade.estado == "ma" {
        // Sem ninguém: talvez sejam mãos numa mesa.
        let leitor = Leitor::novo(t, inicio_s, dura_s, fps, (l, a))?;
        if let Some(q) = super::mesa::separar(leitor, &mut e, &mut fotos, na_distancia, &mut |f| andar(0.9 + 0.09 * f))? {
            qualidade = q;
        }
    } else {
        qualidade.frente = super::mesa::quem_esta_a_frente(&mut e, &mut fotos, (l, a), na_distancia)?;
    }
    if qualidade.estado != "ma" {
        super::mesa::acertar_o_bordo(&mut e, &mut fotos, (l, a), na_distancia)?;
    }
    alisar_onde_esta(&mut fotos);
    let onde = |placa: bool| if placa { "placa gráfica" } else { "processador" };
    let bordo = if qualidade.tipo == "mesa" { "distância menos a mesa".into() } else if usa_bordo { format!("MODNet ({})", onde(bordo_na_placa)) } else { "pela imagem".to_string() };
    let nota = format!("bordo: {bordo} · distância: {}", onde(distancia_na_placa));
    let c = Cabecalho { inicio_ms: primeiro * 1000.0 / t.fps, fps, mascara: [l, a], distancia: [dl / 2, da / 2], fotogramas: fotos, qualidade: qualidade.clone(), nota };
    e.acabar(c)?;
    andar(1.0);
    Ok(qualidade)
}

/// A distância da pessoa muda devagar: média de meio segundo, e sem pessoa vale a do fotograma mais perto que a tenha.
pub(super) fn alisar_onde_esta(fotos: &mut [Fotograma]) {
    let mut v: Vec<f32> = fotos.iter().map(|f| f.onde_esta).collect();
    for ordem in [(1..v.len()).map(|i| (i, i - 1)).collect::<Vec<_>>(), (1..v.len()).rev().map(|i| (i - 1, i)).collect()] {
        for (i, k) in ordem {
            if v[i].is_nan() {
                v[i] = v[k];
            }
        }
    }
    for (i, f) in fotos.iter_mut().enumerate() {
        let r = i.saturating_sub(6)..(i + 7).min(v.len());
        let m = v[r.clone()].iter().sum::<f32>() / r.len() as f32;
        f.onde_esta = if m.is_nan() { 1.0 } else { m };
    }
}

/// O processo à parte (`hn-estudio --camadas <trabalho.json>`): uma linha por passo no stdout. Devolve o código de saída.
pub fn processo(ficheiro: &str) -> i32 {
    let diz = |linha: String| {
        let mut s = std::io::stdout().lock();
        writeln!(s, "{linha}").and_then(|_| s.flush()).is_ok()
    };
    let feito = std::fs::read(ficheiro)
        .map_err(|e| e.to_string())
        .and_then(|b| serde_json::from_slice::<Trabalho>(&b).map_err(|e| e.to_string()))
        .and_then(|t| {
            let mut dito = -1.0;
            analisar(&t, &mut |f| {
                if f - dito >= 0.01 {
                    dito = f;
                    // Quem pediu já não ouve: fechou-se ou cancelou.
                    if !diz(format!("andou {f:.3}")) {
                        std::process::exit(3);
                    }
                }
            })
        });
    match feito {
        Ok(q) => {
            diz(format!("feito {}", serde_json::to_string(&q).unwrap_or_default()));
            0
        }
        Err(e) => {
            diz(format!("erro {}", e.replace('\n', " ")));
            1
        }
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn julga_o_que_aguenta_e_o_que_nao_aguenta() {
        let com = |f: &dyn Fn(usize) -> f32| (0..100).map(f).collect::<Vec<_>>();
        let estado = |v: &[f32], area, acordo| julgar(v, area, Some(acordo), false).0.estado;
        assert_eq!(estado(&com(&|_| 0.001), 0.3, 0.95), "boa");
        // Um corte no próprio vídeo (um fotograma) não é uma falha.
        assert_eq!(estado(&com(&|i| if i == 50 { 0.4 } else { 0.001 }), 0.3, 0.95), "boa");
        assert_eq!(estado(&com(&|_| 0.007), 0.3, 0.7), "fraca");
        assert_eq!(estado(&com(&|_| 0.02), 0.3, 0.6), "ma");
        assert_eq!(estado(&com(&|_| 0.0), 0.001, 0.9), "ma");
        assert_eq!(estado(&com(&|_| 0.001), 0.03, 0.1), "ma");
        // Se só falha um bocado, é só aí que se apaga.
        let (q, c) = julgar(&com(&|i| if i >= 70 { 0.03 } else { 0.001 }), 0.3, Some(0.95), false);
        assert_eq!(q.estado, "fraca");
        assert!(c[20] == 1.0 && c[90] < 0.05 && c.windows(2).all(|p| (p[0] - p[1]).abs() < 0.2), "{c:?}");
    }

    #[test]
    fn a_recta_acerta_a_escala_de_uma_janela_com_a_outra() {
        let x = Img { l: 100, a: 100, v: (0..10_000).map(|i| (i as f32 * 0.37).sin() * 3.0 + 900.0).collect() };
        let y = x.cada(|v| v * 0.5 - 7.0);
        let (k, z) = recta([(&x, &y)].into_iter());
        assert!((k - 0.5).abs() < 1e-4 && (z + 7.0).abs() < 0.1, "{k} {z}");
    }
}
