//! Seguir a unha entre fotogramas, no computador e com código nosso (sem modelos nem licenças de terceiros).
//!
//! Parte-se de uma caixa num instante (o `foco` que a IA viu, ou o sítio onde o Davi carregou) e anda-se para a frente e
//! para trás. Em cada fotograma: segue-se uma grelha de pontos (Lucas–Kanade em pirâmide), confirma-se cada um a voltar
//! atrás, e a caixa anda o que andou a MEDIANA dos pontos bons — um pincel que passe à frente leva só alguns. Depois
//! acerta-se pela parecença com a imagem de partida, para não escorregar aos poucos. Se de repente deixa de se parecer
//! (tapada, ou fora do quadro), pára-se e procura-se até voltar a aparecer; o caminho entre os dois sítios faz-se a
//! direito. Se demora ou não volta, diz-se ao Davi em que instante foi.

use std::io::Read;
use std::path::Path;
use std::process::Stdio;

use crate::corte::ferramentas;
use crate::projecto::Seguimento;

/// Imagens por segundo e lado menor da imagem em que se segue.
const FPS: f64 = 30.0;
const LADO: u32 = 360;
const NIVEIS: usize = 4;
const JANELA: i32 = 5;
/// Pontos por lado da grelha.
const GRELHA: usize = 9;
/// Lado do recorte com que se compara a parecença.
const RECORTE: usize = 24;
/// Parecença (−1 a 1) para acertar pela imagem de partida; abaixo da qual se dá por tapada; e para a dar por encontrada.
const ACERTA: f32 = 0.75;
const PERDE: f32 = 0.6;
const REENCONTRA: f32 = 0.75;
/// Diferença de cor (0 a 255, média das nove partes da caixa) até à qual ainda pode ser a mesma unha.
const MESMA_COR: f32 = 9.0;
/// Tapada até este tempo não se avisa: um pincel a passar é normal.
const TAPADA_MS: f64 = 700.0;

/// Imagem a cinzento.
pub(super) struct Cinza {
    l: usize,
    a: usize,
    p: Vec<f32>,
}

impl Cinza {
    pub(super) fn medidas(&self) -> (usize, usize) {
        (self.l, self.a)
    }

    fn em(&self, x: f32, y: f32) -> f32 {
        let (x, y) = (x.clamp(0.0, (self.l - 1) as f32), y.clamp(0.0, (self.a - 1) as f32));
        let (i, j) = (x as usize, y as usize);
        let (fx, fy) = (x - i as f32, y - j as f32);
        let (i1, j1) = ((i + 1).min(self.l - 1), (j + 1).min(self.a - 1));
        let (a, b) = (self.p[j * self.l + i], self.p[j * self.l + i1]);
        let (c, d) = (self.p[j1 * self.l + i], self.p[j1 * self.l + i1]);
        let cima = a + (b - a) * fx;
        cima + (c + (d - c) * fx - cima) * fy
    }

    fn metade(&self) -> Cinza {
        let (l, a) = ((self.l / 2).max(1), (self.a / 2).max(1));
        let p = (0..l * a).map(|k| self.em((k % l * 2) as f32 + 0.5, (k / l * 2) as f32 + 0.5)).collect();
        Cinza { l, a, p }
    }
}

/// A imagem e as reduções dela, da maior para a mais pequena.
pub(super) fn piramide(l: usize, a: usize, bytes: &[u8]) -> Vec<Cinza> {
    let mut v = vec![Cinza { l, a, p: bytes[..l * a].iter().map(|&b| f32::from(b)).collect() }];
    for _ in 1..NIVEIS {
        v.push(v.last().unwrap().metade());
    }
    v
}

#[derive(Debug, Clone, Copy)]
struct Caixa {
    x: f32,
    y: f32,
    l: f32,
    a: f32,
}

/// Para onde foi o ponto `p` de uma imagem para a outra. `None` se ali não há nada que se distinga.
pub(super) fn seguir_ponto(de: &[Cinza], para: &[Cinza], p: (f32, f32)) -> Option<(f32, f32)> {
    let (mut dx, mut dy) = (0.0f32, 0.0f32);
    for n in (0..de.len()).rev() {
        let e = (1 << n) as f32;
        let (i0, i1) = (&de[n], &para[n]);
        let (x, y) = ((p.0 + 0.5) / e - 0.5, (p.1 + 0.5) / e - 0.5);
        let (mut gxx, mut gyy, mut gxy) = (0.0, 0.0, 0.0);
        let mut j = [(0.0f32, 0.0f32, 0.0f32); ((2 * JANELA + 1) * (2 * JANELA + 1)) as usize];
        for (k, z) in j.iter_mut().enumerate() {
            let (u, v) = (x + (k as i32 % (2 * JANELA + 1) - JANELA) as f32, y + (k as i32 / (2 * JANELA + 1) - JANELA) as f32);
            let (gx, gy) = ((i0.em(u + 1.0, v) - i0.em(u - 1.0, v)) / 2.0, (i0.em(u, v + 1.0) - i0.em(u, v - 1.0)) / 2.0);
            *z = (gx, gy, i0.em(u, v));
            gxx += gx * gx;
            gyy += gy * gy;
            gxy += gx * gy;
        }
        let det = gxx * gyy - gxy * gxy;
        let menor = (gxx + gyy - ((gxx - gyy).powi(2) + 4.0 * gxy * gxy).sqrt()) / 2.0;
        if n == 0 && menor < 60.0 {
            return None;
        }
        if det > 1e-3 && menor > 1.0 {
            for _ in 0..8 {
                let (mut bx, mut by) = (0.0, 0.0);
                for (k, (gx, gy, v0)) in j.iter().enumerate() {
                    let (u, v) = (x + (k as i32 % (2 * JANELA + 1) - JANELA) as f32 + dx, y + (k as i32 / (2 * JANELA + 1) - JANELA) as f32 + dy);
                    let d = v0 - i1.em(u, v);
                    bx += d * gx;
                    by += d * gy;
                }
                let (ax, ay) = ((gyy * bx - gxy * by) / det, (gxx * by - gxy * bx) / det);
                dx += ax;
                dy += ay;
                if ax.abs() + ay.abs() < 0.02 {
                    break;
                }
            }
        }
        if n > 0 {
            (dx, dy) = (dx * 2.0, dy * 2.0);
        }
    }
    let q = (p.0 + dx, p.1 + dy);
    let dentro = q.0 >= 0.0 && q.1 >= 0.0 && q.0 < de[0].l as f32 && q.1 < de[0].a as f32;
    (dentro && dx.is_finite() && dy.is_finite()).then_some(q)
}

fn mediana(v: &mut [f32]) -> f32 {
    v.sort_by(f32::total_cmp);
    v[v.len() / 2]
}

/// O que está na caixa, em `RECORTE`² pontos, sem a luz média nem o contraste (a luz pode mudar).
fn recorte(i: &Cinza, c: &Caixa) -> Vec<f32> {
    let passo = |k: usize| (k as f32 + 0.5) / RECORTE as f32 - 0.5;
    let mut v: Vec<f32> = (0..RECORTE * RECORTE).map(|k| i.em(c.x + passo(k % RECORTE) * c.l, c.y + passo(k / RECORTE) * c.a)).collect();
    let media = v.iter().sum::<f32>() / v.len() as f32;
    v.iter_mut().for_each(|x| *x -= media);
    let norma = v.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-3);
    v.iter_mut().for_each(|x| *x /= norma);
    v
}

/// A cor (sem a luz) em nove partes da caixa. `b` é um fotograma `yuv420p`: a cor vem com metade das medidas.
fn cores(b: &[u8], (l, a): (usize, usize), c: &Caixa) -> [f32; 18] {
    let (cl, ca) = (l / 2, a / 2);
    let mut soma = [0.0; 18];
    for k in 0..81 {
        let (i, j) = (k % 9, k / 9);
        let em = |k: usize| (k as f32 + 0.5) / 9.0 - 0.5;
        let x = ((c.x + em(i) * c.l * 0.8) / 2.0).clamp(0.0, (cl - 1) as f32) as usize;
        let y = ((c.y + em(j) * c.a * 0.8) / 2.0).clamp(0.0, (ca - 1) as f32) as usize;
        let parte = (j / 3 * 3 + i / 3) * 2;
        soma[parte] += b[l * a + y * cl + x] as f32 / 9.0;
        soma[parte + 1] += b[l * a + cl * ca + y * cl + x] as f32 / 9.0;
    }
    soma
}

fn outra_cor(a: &[f32; 18], b: &[f32; 18]) -> f32 {
    a.chunks(2).zip(b.chunks(2)).map(|(p, q)| (p[0] - q[0]).hypot(p[1] - q[1])).sum::<f32>() / 9.0
}

fn parecenca(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

/// Procura a unha perdida no fotograma, até `raio` do último sítio. Só conta onde a cor é a dela: em tons de cinzento há
/// sempre um bocado de fundo parecido, e a luz ia parar-lhe em cima.
fn reencontrar(b: &[u8], i: &Cinza, c: &Caixa, modelo: &[f32], cor: &[f32; 18], raio: f32) -> Option<(Caixa, Vec<f32>)> {
    let medidas = (i.l, i.a);
    let passo = (c.l.min(c.a) / 10.0).max(3.0);
    let n = (raio / passo).ceil() as i32;
    let mut melhor: Option<(Caixa, f32)> = None;
    for k in 0..(2 * n + 1).pow(2) {
        let x = Caixa { x: c.x + (k % (2 * n + 1) - n) as f32 * passo, y: c.y + (k / (2 * n + 1) - n) as f32 * passo, ..*c };
        if x.x < 0.0 || x.y < 0.0 || x.x > i.l as f32 || x.y > i.a as f32 || outra_cor(&cores(b, medidas, &x), cor) > MESMA_COR * 1.5 {
            continue;
        }
        let s = parecenca(&recorte(i, &x), modelo);
        if melhor.is_none_or(|m| s > m.1) {
            melhor = Some((x, s));
        }
    }
    let (fina, s) = procurar(i, &melhor?.0, modelo, passo, 1.0, &[0.95, 1.0, 1.05]);
    let d = outra_cor(&cores(b, medidas, &fina), cor);
    (s >= REENCONTRA && d <= MESMA_COR).then(|| (fina, recorte(i, &fina)))
}

/// Procura à volta da caixa o sítio (e o tamanho) mais parecido com `modelo`.
fn procurar(i: &Cinza, c: &Caixa, modelo: &[f32], raio: f32, passo: f32, tamanhos: &[f32]) -> (Caixa, f32) {
    let n = (raio / passo).round() as i32;
    let mut melhor = (*c, parecenca(&recorte(i, c), modelo));
    for t in tamanhos {
        for k in 0..(2 * n + 1).pow(2) {
            let x = Caixa { x: c.x + (k % (2 * n + 1) - n) as f32 * passo, y: c.y + (k / (2 * n + 1) - n) as f32 * passo, l: c.l * t, a: c.a * t };
            let s = parecenca(&recorte(i, &x), modelo);
            if s > melhor.1 {
                melhor = (x, s);
            }
        }
    }
    melhor
}

/// A caixa no fotograma seguinte, ou `None` se os pontos não chegam para dizer.
fn andar(de: &[Cinza], para: &[Cinza], c: &Caixa) -> Option<Caixa> {
    let pontos = (0..GRELHA * GRELHA).map(|k| {
        let em = |k: usize| (k as f32 + 0.5) / GRELHA as f32 - 0.5;
        (c.x + em(k % GRELHA) * c.l, c.y + em(k / GRELHA) * c.a)
    });
    let mut pares: Vec<((f32, f32), (f32, f32), f32)> = pontos
        .filter_map(|p| {
            let q = seguir_ponto(de, para, p)?;
            let volta = seguir_ponto(para, de, q)?;
            Some((p, q, (volta.0 - p.0).hypot(volta.1 - p.1)))
        })
        .collect();
    // Só os que, ao voltar atrás, dão ao mesmo sítio.
    pares.retain(|x| x.2 < 1.5);
    if pares.len() < 6 {
        return None;
    }
    let dx = mediana(&mut pares.iter().map(|(p, q, _)| q.0 - p.0).collect::<Vec<_>>());
    let dy = mediana(&mut pares.iter().map(|(p, q, _)| q.1 - p.1).collect::<Vec<_>>());
    let mut razoes = Vec::new();
    for (i, a) in pares.iter().enumerate() {
        for b in &pares[i + 1..] {
            let antes = (a.0 .0 - b.0 .0).hypot(a.0 .1 - b.0 .1);
            if antes > c.l.min(c.a) * 0.25 {
                razoes.push((a.1 .0 - b.1 .0).hypot(a.1 .1 - b.1 .1) / antes);
            }
        }
    }
    let escala = if razoes.len() > 10 { mediana(&mut razoes).clamp(0.95, 1.05) } else { 1.0 };
    Some(Caixa { x: c.x + dx, y: c.y + dy, l: c.l * escala, a: c.a * escala })
}

/// Onde está em cada fotograma (0 a 1), ou `None` se não se vê. O primeiro de `ordem` é o de partida.
fn percorrer(imagens: &[Vec<u8>], (l, a): (usize, usize), ordem: impl Iterator<Item = usize>, partida: Caixa) -> Vec<(usize, Option<(f64, f64)>)> {
    let mut sai = Vec::new();
    let mut c = partida;
    // As reduções fazem-se à medida: guardadas todas, um minuto de vídeo ocupava 2 GB.
    let mut antes: Option<Vec<Cinza>> = None;
    // A imagem de partida, e a última certa: o verniz muda a unha a meio do plano.
    let (mut modelo, mut ultimo) = (Vec::new(), Vec::new());
    let mut cor = [0.0; 18];
    let mut ha_quanto = 0;
    for n in ordem {
        let agora = piramide(l, a, &imagens[n]);
        let achada = match &antes {
            None => {
                modelo = recorte(&agora[0], &c);
                Some((c, modelo.clone()))
            }
            Some(k) if ha_quanto == 0 => andar(k, &agora, &c).and_then(|nova| {
                let (acertada, s) = procurar(&agora[0], &nova, &modelo, 2.0, 0.5, &[0.98, 1.0, 1.02]);
                let nova = if s >= ACERTA { acertada } else { nova };
                let r = recorte(&agora[0], &nova);
                (parecenca(&r, &ultimo).max(s) >= PERDE).then_some((nova, r))
            }),
            Some(_) => {
                // Cada vez mais longe: a mão pode ter andado enquanto não se via.
                let raio = c.l.max(c.a) * (0.5 + 0.15 * ha_quanto as f32).min(4.0);
                reencontrar(&imagens[n], &agora[0], &c, &ultimo, &cor, raio)
            }
        };
        let (l, a) = (agora[0].l as f32, agora[0].a as f32);
        // Com o centro fora do quadro já não se vê.
        let achada = achada.filter(|(c, _)| (0.0..=l).contains(&c.x) && (0.0..=a).contains(&c.y));
        ha_quanto = if achada.is_some() { 0 } else { ha_quanto + 1 };
        sai.push((n, achada.as_ref().map(|(c, _)| ((c.x / l) as f64, (c.y / a) as f64))));
        if let Some((nova, r)) = achada {
            (c, ultimo) = (nova, r);
            cor = cores(&imagens[n], (agora[0].l, agora[0].a), &c);
        }
        antes = Some(agora);
    }
    sai
}

/// Faz a direito o caminho dos fotogramas em que não se viu; nas pontas fica parada. Devolve também de onde a onde se
/// perdeu (o segundo é o primeiro fotograma em que voltou, ou o fim).
fn tapar_buracos(v: &[(usize, Option<(f64, f64)>)]) -> (Vec<(f64, f64)>, Vec<[usize; 2]>) {
    let vista = |i: &usize| v[*i].1.is_some();
    let mut perdidas = Vec::new();
    let caminho = (0..v.len())
        .map(|i| {
            let (a, b) = ((0..=i).rev().find(vista), (i..v.len()).find(vista));
            if v[i].1.is_none() && (i == 0 || v[i - 1].1.is_some()) {
                let dura = b.unwrap_or(v.len()) - a.map_or(0, |a| a + 1);
                if a.is_none() || b.is_none() || dura as f64 / FPS * 1000.0 > TAPADA_MS {
                    perdidas.push([i, b.unwrap_or(v.len())]);
                }
            }
            let em = |i: usize| v[i].1.unwrap_or((0.5, 0.5));
            match (a, b) {
                (Some(a), Some(b)) if a != b => {
                    let q = (i - a) as f64 / (b - a) as f64;
                    (em(a).0 + (em(b).0 - em(a).0) * q, em(a).1 + (em(b).1 - em(a).1) * q)
                }
                (Some(k), _) | (_, Some(k)) => em(k),
                _ => (0.5, 0.5),
            }
        })
        .collect();
    (caminho, perdidas)
}

/// Tira o tremor de um fotograma para o outro (médias pesadas de cinco) sem atrasar o movimento.
fn alisar(p: &[[f64; 3]]) -> Vec<[f64; 3]> {
    const PESOS: [f64; 5] = [1.0, 4.0, 6.0, 4.0, 1.0];
    (0..p.len())
        .map(|i| {
            // Nas pontas, tantos de um lado como do outro: senão o princípio e o fim puxavam para dentro.
            let r = i.min(p.len() - 1 - i).min(2);
            let (mut x, mut y, mut s) = (0.0, 0.0, 0.0);
            for k in i - r..=i + r {
                let w = PESOS[k + 2 - i];
                (x, y, s) = (x + p[k][1] * w, y + p[k][2] * w, s + w);
            }
            let curto = |v: f64| (v / s * 1e5).round() / 1e5;
            [p[i][0], curto(x), curto(y)]
        })
        .collect()
}

/// Segue o que está em `caixa` (x, y do canto, largura e altura, de 0 a 1 no fotograma) no instante `partida_ms`, de
/// `de_ms` a `ate_ms`. Tempos do ficheiro.
pub fn seguir(ficheiro: &Path, medidas: (u32, u32), de_ms: i64, ate_ms: i64, partida_ms: i64, caixa: [f64; 4]) -> Result<Seguimento, String> {
    // Quem pediu está a olhar para o botão: passa à frente das cópias (`corte::pesado`).
    let _vez = crate::corte::pesado::vez("Seguir o que se mexe", "", crate::corte::pesado::Peso::Urgente, None);
    let (bl, ba) = (medidas.0.max(1) as f64, medidas.1.max(1) as f64);
    let k = (LADO as f64 / bl.min(ba)).min(1.0);
    let par = |v: f64| ((v * k / 2.0).round() as usize * 2).max(16);
    let (l, a) = (par(bl), par(ba));
    let dura = (ate_ms - de_ms).max(1) as f64 / 1000.0;
    let mut filho = ferramentas::comando("ffmpeg")
        .args(["-v", "error", "-ss", &format!("{:.3}", de_ms.max(0) as f64 / 1000.0), "-t", &format!("{dura:.3}"), "-i"])
        .arg(ficheiro)
        .args(["-an", "-vf", &format!("fps={FPS},scale={l}:{a}:flags=area:out_range=pc,format=yuv420p"), "-f", "rawvideo", "-"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    let mut imagens = Vec::new();
    let mut b = vec![0u8; l * a * 3 / 2];
    let mut saida = filho.stdout.take().unwrap();
    while saida.read_exact(&mut b).is_ok() {
        imagens.push(b.clone());
    }
    drop(saida);
    let _ = filho.wait();
    if imagens.is_empty() {
        return Err("não consegui ler este plano para seguir a unha".into());
    }
    let [x, y, cl, ca] = caixa.map(|v| if v.is_finite() { v.clamp(0.0, 1.0) } else { 0.5 });
    let partida = Caixa {
        x: ((x + cl / 2.0) * l as f64) as f32,
        y: ((y + ca / 2.0) * a as f64) as f32,
        // Pequena demais não tem com que se distinguir; grande demais segue o fundo.
        l: (cl * l as f64).clamp(24.0, l as f64 * 0.5) as f32,
        a: (ca * a as f64).clamp(24.0, a as f64 * 0.5) as f32,
    };
    let n0 = (((partida_ms - de_ms) as f64 / 1000.0 * FPS).round().max(0.0) as usize).min(imagens.len() - 1);
    let mut todos = percorrer(&imagens, (l, a), (0..=n0).rev(), partida);
    todos.reverse();
    todos.extend(percorrer(&imagens, (l, a), n0..imagens.len(), partida).into_iter().skip(1));
    let ms = |n: usize| de_ms as f64 + (n as f64 / FPS * 1000.0).round();
    let (caminho, perdidas) = tapar_buracos(&todos);
    let pontos: Vec<[f64; 3]> = todos.iter().zip(caminho).map(|(&(n, _), (x, y))| [ms(n), x, y]).collect();
    let sem_ver_ms: Vec<[i64; 2]> = perdidas.into_iter().map(|p| p.map(|i| ms(i) as i64)).collect();
    Ok(Seguimento { pontos: alisar(&pontos), perdida_ms: sem_ver_ms.iter().map(|p| p[0]).collect(), sem_ver_ms, ..Default::default() })
}

/// Para onde anda a imagem entre `de_ms` e `ate_ms` (tempos do ficheiro): por fotograma, em parte da largura e da altura.
/// Conta mais o que mais anda: numa passagem o que se nota é a mão ou a câmara, não o fundo parado.
pub fn movimento(ficheiro: &Path, de_ms: i64, ate_ms: i64) -> Option<(f64, f64)> {
    let (l, a) = (180usize, 320usize);
    let sai = ferramentas::comando("ffmpeg")
        .args(["-v", "error", "-ss", &format!("{:.3}", de_ms.max(0) as f64 / 1000.0), "-t", &format!("{:.3}", (ate_ms - de_ms).max(1) as f64 / 1000.0), "-i"])
        .arg(ficheiro)
        .args(["-an", "-vf", &format!("fps={FPS},scale={l}:{a}:flags=area:out_range=pc,format=gray"), "-f", "rawvideo", "-"])
        .stdin(Stdio::null())
        .output()
        .ok()?;
    let imagens: Vec<_> = sai.stdout.chunks_exact(l * a).map(|b| piramide(l, a, b)).collect();
    let (mut x, mut y, mut peso) = (0.0f64, 0.0f64, 0.0f64);
    for par in imagens.windows(2) {
        for k in 0..12 * 20 {
            let p = ((k % 12) as f32 * 14.0 + 13.0, (k / 12) as f32 * 15.0 + 17.0);
            let Some(q) = seguir_ponto(&par[0], &par[1], p) else { continue };
            // Um ponto que não volta ao mesmo sítio não se seguiu bem.
            let Some(v) = seguir_ponto(&par[1], &par[0], q) else { continue };
            if (v.0 - p.0).hypot(v.1 - p.1) > 1.0 {
                continue;
            }
            let (dx, dy) = (f64::from(q.0 - p.0), f64::from(q.1 - p.1));
            let w = dx.hypot(dy);
            (x, y, peso) = (x + dx * w, y + dy * w, peso + w);
        }
    }
    (peso > 0.0).then(|| (x / peso / l as f64, y / peso / a as f64))
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::process::Command;

    /// Uma textura às manchas (senos de várias frequências): distingue-se em qualquer sítio.
    fn manchas(x: f64, y: f64, k: f64) -> f64 {
        128.0 + 35.0 * (x * 0.31 * k).sin() * (y * 0.23).cos() + 30.0 * (x * 0.11 + y * 0.17 * k).sin() + 25.0 * (y * 0.41 - x * 0.07).cos()
    }

    /// Vídeo de 2 s com uma «unha» de 60×80 a andar em curva e a crescer sobre um fundo que anda ao contrário.
    fn video(pasta: &Path, tapar: bool) -> Option<(std::path::PathBuf, impl Fn(f64) -> (f64, f64))> {
        let (l, a, n) = (360usize, 640usize, 60usize);
        let onde = |t: f64| (180.0 + 70.0 * (t * 2.2).sin(), 300.0 + 90.0 * (t * 1.4).sin());
        let mut b = Vec::with_capacity(l * a * n);
        for i in 0..n {
            let t = i as f64 / 30.0;
            let ((cx, cy), e) = (onde(t), 1.0 + 0.1 * t);
            for y in 0..a {
                for x in 0..l {
                    let (u, v) = ((x as f64 - cx) / e, (y as f64 - cy) / e);
                    let dentro = (u / 32.0).powi(2) + (v / 42.0).powi(2) < 1.0;
                    // Um «pincel» que atravessa a unha a meio do vídeo.
                    let pincel = tapar && (0.8..1.3).contains(&t) && ((x as f64 - (t - 0.8) * 700.0).abs() < 14.0);
                    let z = if pincel { 20.0 } else if dentro { manchas(u + 500.0, v, 1.7) + 25.0 } else { manchas(x as f64 + t * 40.0, y as f64, 1.0) - 20.0 };
                    b.push(z.clamp(0.0, 255.0) as u8);
                }
            }
        }
        std::fs::write(pasta.join("v.gray"), &b).ok()?;
        let f = pasta.join("v.mkv");
        let ok = Command::new("ffmpeg").args(["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-video_size", "360x640", "-framerate", "30", "-i"])
            .arg(pasta.join("v.gray")).args(["-c:v", "ffv1"]).arg(&f).status().ok()?;
        ok.success().then_some((f, onde))
    }

    #[test]
    fn segue_para_a_frente_e_para_tras_mesmo_com_o_pincel_a_frente() {
        let pasta = std::env::temp_dir().join(format!("hn-seguir-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        for tapar in [false, true] {
            let Some((f, onde)) = video(&pasta, tapar) else { eprintln!("sem ffmpeg: ignorado"); return };
            let (x, y) = onde(0.5);
            let s = seguir(&f, (360, 640), 0, 2000, 500, [(x - 30.0) / 360.0, (y - 40.0) / 640.0, 60.0 / 360.0, 80.0 / 640.0]).unwrap();
            assert!(s.pontos.len() >= 59 && s.perdida_ms.is_empty(), "{} {:?}", s.pontos.len(), s.perdida_ms);
            let erros: Vec<f64> = s.pontos.iter().map(|p| {
                let (x, y) = onde(p[0] / 1000.0);
                (p[1] * 360.0 - x).hypot(p[2] * 640.0 - y)
            }).collect();
            let pior = erros.iter().fold(0.0f64, |a, &b| a.max(b));
            eprintln!("tapar {tapar}: erro médio {:.2} px, pior {pior:.2} px (quadro de 360×640)", erros.iter().sum::<f64>() / erros.len() as f64);
            assert!(pior < if tapar { 12.0 } else { 2.0 }, "{erros:.1?}");
        }
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Tapada e reaparecida noutro sítio: encontra-se pela forma E pela cor. Um sítio igual em cinzento mas de outra cor não
    /// é a unha: fica perdida (a luz não pode ir parar ao fundo).
    #[test]
    fn so_se_reencontra_com_a_cor_dela() {
        let (l, a) = (200usize, 300usize);
        let quadro = |centro: Option<(f64, f64)>, cor: (u8, u8)| {
            let mut b = vec![128u8; l * a * 3 / 2];
            let Some((cx, cy)) = centro else { return b };
            let dentro = |x: f64, y: f64| ((x - cx) / 26.0).powi(2) + ((y - cy) / 34.0).powi(2) < 1.0;
            for (k, z) in b[..l * a].iter_mut().enumerate() {
                let (x, y) = ((k % l) as f64, (k / l) as f64);
                *z = if dentro(x, y) { manchas(x - cx, y - cy, 1.7) + 20.0 } else { manchas(x + 900.0, y, 1.0) - 20.0 }.clamp(0.0, 255.0) as u8;
            }
            for k in 0..l * a / 4 {
                if dentro((k % (l / 2) * 2) as f64, (k / (l / 2) * 2) as f64) {
                    (b[l * a + k], b[l * a * 5 / 4 + k]) = cor;
                }
            }
            b
        };
        let vermelho = (100, 190);
        for (cor, volta) in [(vermelho, true), ((150, 110), false)] {
            let mut v = vec![quadro(Some((70.0, 100.0)), vermelho); 6];
            v.extend(vec![quadro(None, vermelho); 6]);
            v.extend(vec![quadro(Some((130.0, 190.0)), cor); 8]);
            let s = percorrer(&v, (l, a), 0..v.len(), Caixa { x: 70.0, y: 100.0, l: 44.0, a: 56.0 });
            assert!(s[5].1.is_some() && s[6..12].iter().all(|x| x.1.is_none()));
            match s[19].1 {
                Some((x, y)) => assert!(volta && (x * 200.0 - 130.0).abs() < 2.0 && (y * 300.0 - 190.0).abs() < 2.0, "{x} {y}"),
                None => assert!(!volta),
            }
        }
    }

    /// Quando sai de vez, fica parada no último sítio e diz-se quando foi.
    #[test]
    fn se_sai_do_quadro_avisa() {
        let ver = |i: usize| (i < 40).then_some((0.2 + i as f64 * 0.01, 0.5));
        let v: Vec<_> = (0..60).map(|i| (i, ver(i))).collect();
        let (c, p) = tapar_buracos(&v);
        assert_eq!((c[59], p), ((0.2 + 39.0 * 0.01, 0.5), vec![[40, 60]]));
        // Um buraco curto liga-se a direito e não se avisa; um comprido liga-se e avisa-se.
        let v: Vec<_> = (0..60).map(|i| (i, ((i < 10) || i >= 15).then_some((i as f64 / 60.0, 0.5)))).collect();
        let (c, p) = tapar_buracos(&v);
        assert!((c[12].0 - 0.2).abs() < 1e-9 && p.is_empty());
        let v: Vec<_> = (0..60).map(|i| (i, ((i < 10) || i >= 45).then_some((i as f64 / 60.0, 0.5)))).collect();
        assert_eq!(tapar_buracos(&v).1, vec![[10, 45]]);
    }

    #[test]
    fn diz_para_onde_anda_a_imagem() {
        let pasta = std::env::temp_dir().join(format!("hn-anda-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        // Uma imagem com textura a passar da direita para a esquerda, 6 píxeis em 360 por fotograma.
        let f = pasta.join("v.mkv");
        let ok = Command::new("ffmpeg").args(["-v", "error", "-y", "-f", "lavfi", "-i", "mandelbrot=s=1080x640:rate=1:end_pts=1", "-vf", "loop=20:1,setpts=N/30/TB,fps=30,crop=360:640:6*n:0", "-frames:v", "12", "-c:v", "ffv1"]).arg(&f).status();
        if !ok.is_ok_and(|s| s.success()) { eprintln!("sem ffmpeg: ignorado"); return }
        let (x, y) = movimento(&f, 0, 400).unwrap();
        assert!((x + 6.0 / 360.0).abs() < 0.004 && y.abs() < 0.002, "{x} {y}");
        std::fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn ficheiro_que_nao_existe_diz_se() {
        assert!(seguir(Path::new("/nao/existe.mp4"), (360, 640), 0, 1000, 0, [0.4, 0.4, 0.2, 0.2]).is_err());
    }
}
