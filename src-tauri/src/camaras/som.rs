//! Acertar dois ficheiros pelo som: a que instante de um começa o outro, e quanto se desviam os relógios.
//!
//! 1. **Por alto**: compara-se onde o som sobe, em quatro bandas, de 10 em 10 ms. É o que dois microfones em sítios diferentes
//!    têm em comum: o timbre e o eco mudam, o momento em que cada sílaba começa não.
//! 2. **Ao pormenor**: a partir daí, em janelas espalhadas pela aula, acha-se o atraso pela fase do som (GCC-PHAT), abaixo de
//!    1 ms. Uma recta por esses pontos dá o começo e o relógio. Pontos que não caiam na recta deitam-se fora.
//!
//! Sem pontos que concordem entre si, a resposta é «não sei» (`None`): nunca se inventa um acerto.

use crate::ritmo::batidas::fft;

pub const TAXA: usize = 8_000;
const PASSO: usize = 80;
const POR_S: usize = TAXA / PASSO;
/// Bandas da voz (Hz).
const BANDAS: [(f64, f64); 4] = [(200.0, 500.0), (500.0, 1100.0), (1100.0, 2200.0), (2200.0, 3800.0)];
/// Pedaço de um ficheiro que se procura no outro.
const PEDACO_S: usize = 240;
/// Quantas vezes acima do acaso tem de estar o melhor sítio. Num par sem nada em comum o melhor anda pelos 5.
const CERTEZA_MINIMA: f64 = 9.0;
/// O mesmo para o atraso de uma janela.
const JANELA_CERTA: f64 = 8.0;
/// Uma janela que concorda com a recta não se afasta dela mais do que isto.
const FORA_DA_RECTA_MS: f64 = 6.0;
/// Menos do que isto em comum não chega para ter a certeza.
pub const EM_COMUM_MINIMO_S: f64 = 8.0;

/// O som de um ficheiro, a 8 kHz e em mono, pronto a comparar.
pub struct Pista {
    pub som: Vec<f32>,
    /// Por banda, quanto o som sobe em cada 10 ms.
    subidas: Vec<Vec<f32>>,
}

/// `tempo de a = inicio_ms + ms de b × relogio`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Acerto {
    pub inicio_ms: f64,
    pub relogio: f64,
    /// Quantas janelas concordam, e o maior desvio de uma delas à recta.
    pub janelas: usize,
    pub desvio_ms: f64,
}

fn passa_banda(x: &[f32], (de, ate): (f64, f64)) -> Vec<f32> {
    let centro = (de * ate).sqrt();
    let w = std::f64::consts::TAU * centro / TAXA as f64;
    let a = w.sin() * (ate - de) / centro / 2.0;
    let (b0, a0, a1, a2) = (a, 1.0 + a, -2.0 * w.cos(), 1.0 - a);
    let (mut x1, mut x2, mut y1, mut y2) = (0.0, 0.0, 0.0, 0.0);
    x.iter()
        .map(|&v| {
            let v = f64::from(v);
            let y = (b0 * v - b0 * x2 - a1 * y1 - a2 * y2) / a0;
            (x2, x1, y2, y1) = (x1, v, y1, y);
            y as f32
        })
        .collect()
}

impl Pista {
    pub fn nova(som: Vec<f32>) -> Self {
        let subidas = BANDAS
            .iter()
            .map(|&b| {
                let nivel: Vec<f32> = passa_banda(&som, b).chunks(PASSO).map(|c| (c.iter().map(|x| x * x).sum::<f32>() / c.len() as f32 + 1e-9).ln()).collect();
                let mut v: Vec<f32> = (0..nivel.len()).map(|i| (nivel[i] - nivel[i.saturating_sub(2)]).max(0.0)).collect();
                let n = v.len().max(1) as f32;
                let media = v.iter().sum::<f32>() / n;
                let desvio = (v.iter().map(|x| (x - media).powi(2)).sum::<f32>() / n).sqrt().max(1e-6);
                // Um estalo sozinho não pode valer mais do que a aula toda.
                v.iter_mut().for_each(|x| *x = ((*x - media) / desvio).min(4.0));
                v
            })
            .collect();
        Pista { som, subidas }
    }
    /// Sem som que se compare (microfone desligado): o que sobra são erros de contas, e esses também «acertam».
    pub fn muda(&self) -> bool {
        forca(&self.som) < 1e-5
    }
    pub fn dura_s(&self) -> f64 {
        self.som.len() as f64 / TAXA as f64
    }
    /// A que distância (dB) está a voz do ruído da sala: quanto maior, mais limpo.
    pub fn limpeza_db(&self) -> f64 {
        let mut v: Vec<f64> = self.som.chunks(TAXA / 10).map(|c| 10.0 * (c.iter().map(|x| f64::from(x * x)).sum::<f64>() / c.len() as f64).max(1e-10).log10()).collect();
        v.sort_by(f64::total_cmp);
        let em = |f: f64| v.get((v.len() as f64 * f) as usize).copied().unwrap_or(-100.0);
        em(0.8) - em(0.1)
    }
}

fn forca(x: &[f32]) -> f64 {
    (x.iter().map(|v| f64::from(v * v)).sum::<f64>() / x.len().max(1) as f64).sqrt()
}

fn tabela(n: usize) -> Vec<(f64, f64)> {
    (0..n / 2).map(|k| -std::f64::consts::TAU * k as f64 / n as f64).map(|a| (a.cos(), a.sin())).collect()
}

/// Soma, em todas as bandas, de `a[t + L]·b[t]` para cada `L` (índice circular, `n` posições).
fn cruzar(a: &[&[f32]], b: &[&[f32]], n: usize, cs: &[(f64, f64)]) -> Vec<f64> {
    let (mut sr, mut si) = (vec![0.0; n], vec![0.0; n]);
    for (a, b) in a.iter().zip(b) {
        // Dois sinais reais numa FFT só: um na parte real, outro na imaginária.
        let (mut re, mut im) = (vec![0.0; n], vec![0.0; n]);
        a.iter().zip(&mut re).for_each(|(x, r)| *r = f64::from(*x));
        b.iter().zip(&mut im).for_each(|(x, r)| *r = f64::from(*x));
        fft(&mut re, &mut im, cs);
        for k in 0..n {
            let j = (n - k) % n;
            let (ar, ai) = ((re[k] + re[j]) / 2.0, (im[k] - im[j]) / 2.0);
            let (br, bi) = ((im[k] + im[j]) / 2.0, (re[j] - re[k]) / 2.0);
            sr[k] += ar * br + ai * bi;
            si[k] += ai * br - ar * bi;
        }
    }
    // Inversa pela directa: conjuga-se à entrada (a saída é real).
    si.iter_mut().for_each(|x| *x = -*x);
    fft(&mut sr, &mut si, cs);
    sr
}

/// O melhor sítio (em passos de 10 ms) para o pedaço `[de, ate)` de `b` dentro de `a`, e quantas vezes está acima do acaso.
fn por_alto(a: &Pista, b: &Pista, de: usize, ate: usize) -> Option<(i64, f64)> {
    let la = a.subidas[0].len();
    let lb = ate - de;
    let n = (la + lb).next_power_of_two();
    let va: Vec<&[f32]> = a.subidas.iter().map(Vec::as_slice).collect();
    let vb: Vec<&[f32]> = b.subidas.iter().map(|v| &v[de..ate]).collect();
    let c = cruzar(&va, &vb, n, &tabela(n));
    let minimo = (EM_COMUM_MINIMO_S * POR_S as f64) as i64;
    // Pelo tamanho do que se sobrepõe: senão ganhavam sempre os sítios onde há mais som em comum.
    let v: Vec<(i64, f64)> = (-(lb as i64)..la as i64)
        .filter_map(|l| {
            let comum = (la as i64).min(l + lb as i64) - l.max(0);
            (comum >= minimo).then(|| (l, c[l.rem_euclid(n as i64) as usize] / (comum as f64).sqrt()))
        })
        .collect();
    let espalha = (v.iter().map(|x| x.1 * x.1).sum::<f64>() / v.len().max(1) as f64).sqrt();
    let (l, m) = v.into_iter().max_by(|x, y| x.1.total_cmp(&y.1))?;
    (espalha > 0.0).then_some((l, m / espalha))
}

/// Atraso (amostras) de `a` em relação a `b`, os dois do mesmo tamanho, até `ate` para cada lado; e a certeza.
fn pela_fase(a: &[f32], b: &[f32], ate: usize) -> (f64, f64) {
    let n = (a.len() + b.len()).next_power_of_two();
    let cs = tabela(n);
    let (mut re, mut im) = (vec![0.0; n], vec![0.0; n]);
    let janela = |i: usize, l: usize| 0.5 - 0.5 * (std::f64::consts::TAU * i as f64 / l as f64).cos();
    a.iter().enumerate().for_each(|(i, x)| re[i] = f64::from(*x) * janela(i, a.len()));
    b.iter().enumerate().for_each(|(i, x)| im[i] = f64::from(*x) * janela(i, b.len()));
    fft(&mut re, &mut im, &cs);
    let (mut xr, mut xi) = (vec![0.0; n], vec![0.0; n]);
    let (de_hz, ate_hz) = (200 * n / TAXA, 3700 * n / TAXA);
    for k in 1..n {
        if !(de_hz..=ate_hz).contains(&k.min(n - k)) {
            continue;
        }
        let j = n - k;
        let (ar, ai) = ((re[k] + re[j]) / 2.0, (im[k] - im[j]) / 2.0);
        let (br, bi) = ((im[k] + im[j]) / 2.0, (re[j] - re[k]) / 2.0);
        let (r, i) = (ar * br + ai * bi, ai * br - ar * bi);
        // Só a fase, e um pouco do volume: com a fase toda, as frequências sem voz mandavam tanto como as outras.
        let m = (r * r + i * i).sqrt().powf(0.8).max(1e-12);
        (xr[k], xi[k]) = (r / m, -i / m);
    }
    fft(&mut xr, &mut xi, &cs);
    let em = |l: i64| xr[l.rem_euclid(n as i64) as usize];
    let ate = ate.min(n / 2 - 2) as i64;
    let melhor = (-ate..=ate).max_by(|x, y| em(*x).total_cmp(&em(*y))).unwrap_or(0);
    let (antes, no, depois) = (em(melhor - 1), em(melhor), em(melhor + 1));
    let curva = antes - 2.0 * no + depois;
    let fino = if curva < 0.0 { 0.5 * (antes - depois) / curva } else { 0.0 };
    let longe: Vec<f64> = (-ate..=ate).filter(|l| (l - melhor).abs() > 40).map(em).collect();
    let espalha = (longe.iter().map(|x| x * x).sum::<f64>() / longe.len().max(1) as f64).sqrt();
    (melhor as f64 + fino.clamp(-0.5, 0.5), if espalha > 0.0 { no / espalha } else { 0.0 })
}

fn mediana(mut v: Vec<f64>) -> f64 {
    v.sort_by(f64::total_cmp);
    v.get(v.len() / 2).copied().unwrap_or(0.0)
}

/// A recta pelos pontos (ms em b, atraso em ms), sem os que não concordam: (começo, inclinação, quantos, maior desvio).
fn recta(pontos: &[(f64, f64)]) -> Option<(f64, f64, usize, f64)> {
    let vao = pontos.iter().map(|p| p.0).fold(f64::MIN, f64::max) - pontos.iter().map(|p| p.0).fold(f64::MAX, f64::min);
    // Num minuto os relógios não se desviam nada que se veja: aí medir a inclinação só juntava erro.
    let inclina = vao >= 60_000.0;
    let mut declives = Vec::new();
    for (i, p) in pontos.iter().enumerate() {
        declives.extend(pontos[..i].iter().filter(|q| (p.0 - q.0).abs() > vao / 5.0).map(|q| (p.1 - q.1) / (p.0 - q.0)));
    }
    let k = if inclina { mediana(declives) } else { 0.0 };
    let a = mediana(pontos.iter().map(|p| p.1 - k * p.0).collect());
    let bons: Vec<_> = pontos.iter().filter(|p| (p.1 - a - k * p.0).abs() <= FORA_DA_RECTA_MS).collect();
    if bons.len() < 3 || bons.len() * 2 < pontos.len() {
        return None;
    }
    let n = bons.len() as f64;
    let (mx, my) = (bons.iter().map(|p| p.0).sum::<f64>() / n, bons.iter().map(|p| p.1).sum::<f64>() / n);
    let k = if inclina { bons.iter().map(|p| (p.0 - mx) * (p.1 - my)).sum::<f64>() / bons.iter().map(|p| (p.0 - mx).powi(2)).sum::<f64>() } else { 0.0 };
    let a = my - k * mx;
    let pior = bons.iter().map(|p| (p.1 - a - k * p.0).abs()).fold(0.0, f64::max);
    Some((a, k, bons.len(), pior))
}

/// Onde `b` cai no tempo de `a`. `None` = não são do mesmo momento, ou não há certeza.
pub fn acertar(a: &Pista, b: &Pista) -> Option<Acerto> {
    let lb = b.subidas[0].len();
    if a.dura_s().min(b.dura_s()) < EM_COMUM_MINIMO_S || a.muda() || b.muda() {
        return None;
    }
    // Vários pedaços de `b`: num deles a outra câmara podia estar parada, e com o ficheiro inteiro o desvio dos relógios borrava.
    let tam = (PEDACO_S * POR_S).min(lb);
    let vezes = if lb > tam { 5 } else { 1 };
    let mut melhor: Option<(usize, i64, f64)> = None;
    for k in 0..vezes {
        let de = (lb - tam) * k / (vezes - 1).max(1);
        if let Some((l, z)) = por_alto(a, b, de, de + tam) {
            if melhor.is_none_or(|m| z > m.2) {
                melhor = Some((de + tam / 2, l - de as i64, z));
            }
        }
    }
    let (ancora, l, z) = melhor?;
    if z < CERTEZA_MINIMA {
        return None;
    }
    // Do sítio certo para fora, em janelas: cada uma procura à volta de onde as vizinhas disseram.
    let atraso0 = l as f64 * PASSO as f64;
    let comum = (((-atraso0).max(0.0)) as usize, ((a.som.len() as f64 - atraso0).min(b.som.len() as f64)).max(0.0) as usize);
    let dura = comum.1.saturating_sub(comum.0);
    if (dura as f64) < EM_COMUM_MINIMO_S * TAXA as f64 * 0.9 {
        return None;
    }
    let janela = (8 * TAXA).min(dura / 4);
    let salto = (dura / 48).max(janela / 2);
    let sitios: Vec<usize> = (0..).map(|i| comum.0 + i * salto).take_while(|x| x + janela <= comum.1).collect();
    let meio = sitios.iter().position(|x| x + janela / 2 >= ancora * PASSO).unwrap_or(sitios.len().saturating_sub(1));
    let mut pontos: Vec<(f64, f64)> = Vec::new();
    for lado in [sitios[meio..].to_vec(), sitios[..meio].iter().rev().copied().collect()] {
        let mut perto = atraso0;
        for x in lado {
            let em_a = x as f64 + perto;
            if em_a < 0.0 || em_a as usize + janela > a.som.len() {
                continue;
            }
            let (ja, jb) = (&a.som[em_a as usize..em_a as usize + janela], &b.som[x..x + janela]);
            if forca(ja).min(forca(jb)) < 1e-5 {
                continue;
            }
            let (d, certeza) = pela_fase(ja, jb, TAXA / 4);
            if certeza >= JANELA_CERTA {
                let atraso = em_a.floor() + d - x as f64;
                pontos.push(((x + janela / 2) as f64 * 1000.0 / TAXA as f64, atraso * 1000.0 / TAXA as f64));
                perto = atraso;
            }
        }
    }
    let (inicio_ms, k, janelas, desvio_ms) = recta(&pontos)?;
    (k.abs() < 0.002).then_some(Acerto { inicio_ms, relogio: 1.0 + k, janelas, desvio_ms })
}

#[cfg(test)]
#[path = "som_testes.rs"]
pub(crate) mod testes;
