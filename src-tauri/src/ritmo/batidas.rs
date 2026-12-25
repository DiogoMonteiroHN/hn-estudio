//! Contar as batidas de uma música, só com contas nossas (sem biblioteca, sem rede). Recebe amostras mono a `TAXA`.
//!
//! 1. **Novidade:** de 5 em 5 ms, quanto som NOVO apareceu em cada banda (dos graves aos agudos).
//! 2. **Andamento:** a que distância a novidade se repete; os graves (bombo) pesam mais.
//! 3. **Batidas:** o caminho que melhor segue a novidade a esse andamento (programação dinâmica).
//! 4. **Contratempo:** entre as batidas e o meio delas ganha onde bate o bombo e muda a harmonia. Um prato forte no
//!    contratempo tem mais som novo do que a batida, e foi isso que enganou a contagem na maquete.
//! 5. **Grelha:** se o andamento é certo (quase todas as músicas de biblioteca), as batidas ficam numa recta e o erro de
//!    cada uma desaparece; se varia, cada batida acerta-se pelo som.
//! 6. **Batidas fortes:** a primeira de cada compasso (de 4 ou de 3), pelos graves e pela mudança de acorde.
//!
//! O erro medido em músicas geradas com a batida conhecida está em `docs/batidas-medicao.md`.

/// Taxa a que se analisa.
pub const TAXA: u32 = 22_050;
const PASSO: usize = 110;
const JANELA: usize = 1024;
/// Fotogramas da novidade por segundo.
const FPS: f64 = TAXA as f64 / PASSO as f64;
const BANDAS: usize = 36;
/// Até aqui são os graves (bombo e baixo).
const GRAVES_HZ: f64 = 160.0;
const BPM_MINIMO: f64 = 55.0;
const BPM_MAXIMO: f64 = 200.0;

#[derive(Debug, Clone, PartialEq)]
pub struct Batidas {
    pub bpm: f64,
    /// Segundos desde o início das amostras.
    pub batidas: Vec<f64>,
    /// Índices (em `batidas`) da primeira batida de cada compasso.
    pub fortes: Vec<usize>,
    /// Batidas por compasso (4 ou 3).
    pub compasso: usize,
    /// O andamento é certo do princípio ao fim.
    pub certo: bool,
    /// 0–1: quanto a novidade se repete a este andamento. Abaixo de `CONFIANCA_MINIMA` não há batida que se siga.
    pub confianca: f64,
}

/// Som sem batida (voz, ambiente) fica abaixo disto.
pub const CONFIANCA_MINIMA: f64 = 0.12;

// ───────────────────────── Espectro ─────────────────────────

/// FFT radix-2 no sítio. `re.len()` é potência de 2.
pub(crate) fn fft(re: &mut [f64], im: &mut [f64], cos_sen: &[(f64, f64)]) {
    let n = re.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j |= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut tam = 2;
    while tam <= n {
        let salto = n / tam;
        for i in (0..n).step_by(tam) {
            for k in 0..tam / 2 {
                let (c, s) = cos_sen[k * salto];
                let (a, b) = (i + k, i + k + tam / 2);
                let (tr, ti) = (re[b] * c - im[b] * s, re[b] * s + im[b] * c);
                re[b] = re[a] - tr;
                im[b] = im[a] - ti;
                re[a] += tr;
                im[a] += ti;
            }
        }
        tam <<= 1;
    }
}

struct Espectro {
    janela: Vec<f64>,
    cos_sen: Vec<(f64, f64)>,
    re: Vec<f64>,
    im: Vec<f64>,
}

impl Espectro {
    fn novo(n: usize) -> Self {
        let tau = std::f64::consts::TAU;
        Espectro {
            janela: (0..n).map(|i| 0.5 - 0.5 * (tau * i as f64 / n as f64).cos()).collect(),
            cos_sen: (0..n / 2).map(|k| -tau * k as f64 / n as f64).map(|a| (a.cos(), a.sin())).collect(),
            re: vec![0.0; n],
            im: vec![0.0; n],
        }
    }
    /// Potência por frequência da janela CENTRADA na amostra `centro` (fora do som conta como silêncio).
    fn potencia(&mut self, x: &[f32], centro: usize) -> impl Iterator<Item = f64> + '_ {
        let n = self.janela.len();
        for i in 0..n {
            let a = (centro + i).checked_sub(n / 2).and_then(|k| x.get(k)).copied().unwrap_or(0.0);
            self.re[i] = f64::from(a) * self.janela[i];
            self.im[i] = 0.0;
        }
        fft(&mut self.re, &mut self.im, &self.cos_sen);
        (0..n / 2).map(|k| self.re[k] * self.re[k] + self.im[k] * self.im[k])
    }
}

/// Limites (Hz) das bandas: largas nos graves (a janela não separa mais) e em escala logarítmica até 10 kHz.
fn limites() -> Vec<f64> {
    (0..=BANDAS).map(|b| 30.0 * (10_000.0f64 / 30.0).powf(b as f64 / BANDAS as f64)).collect()
}

struct Novidade {
    toda: Vec<f64>,
    graves: Vec<f64>,
    /// A subida como se mediu, sem lhe tirar a média nem a pôr à escala.
    crua: Vec<f64>,
    /// Quanto sobem os ataques mais fortes (1 % dos fotogramas), antes de normalizar.
    ataques: f64,
}

/// Abaixo disto não há ataques: é um som contínuo, e normalizá-lo inventava batidas (medido: 0,03 num acorde contínuo,
/// 0,7 em acordes suaves, 1,2 num piano).
const ATAQUES_MINIMOS: f64 = 0.15;

fn novidade(x: &[f32]) -> Novidade {
    let n = x.len() / PASSO;
    let hz = f64::from(TAXA) / JANELA as f64;
    let lim = limites();
    let mut e = Espectro::novo(JANELA);
    // Banda de cada frequência; as bandas dos graves sem nenhuma frequência ficam vazias.
    let banda: Vec<Option<usize>> = (0..JANELA / 2)
        .map(|k| lim.windows(2).position(|l| (l[0]..l[1]).contains(&(k as f64 * hz))))
        .collect();
    let graves: Vec<bool> = (0..BANDAS).map(|b| lim[b + 1] <= GRAVES_HZ).collect();
    let cheias = (0..BANDAS).filter(|b| banda.contains(&Some(*b))).count().max(1) as f64;
    let mut niveis: Vec<[f64; BANDAS]> = Vec::with_capacity(n);
    for f in 0..n {
        let mut v = [0.0; BANDAS];
        for (p, b) in e.potencia(x, f * PASSO).zip(&banda) {
            if let Some(b) = b {
                v[*b] += p;
            }
        }
        niveis.push(v.map(|p| (1.0 + 30.0 * p.sqrt()).ln()));
    }
    const ATRAS: usize = 3;
    let (mut toda, mut baixos) = (vec![0.0; n], vec![0.0; n]);
    for f in ATRAS..n {
        for b in 0..BANDAS {
            let d = (niveis[f][b] - niveis[f - ATRAS][b]).max(0.0);
            toda[f] += d / cheias;
            if graves[b] {
                baixos[f] += d;
            }
        }
    }
    // A subida entre `f - ATRAS` e `f` é a do meio.
    toda.rotate_left(ATRAS / 2);
    baixos.rotate_left(ATRAS / 2);
    let mut ordem = toda.clone();
    ordem.sort_by(f64::total_cmp);
    let ataques = ordem.get(n * 99 / 100).copied().unwrap_or(0.0);
    Novidade { graves: normalizar(&baixos), ataques, crua: toda.clone(), toda: normalizar(&toda) }
}

/// Tira a média de 1 s à volta (a música cresce e acalma), fica só o que sobe, e desvio-padrão 1.
fn normalizar(v: &[f64]) -> Vec<f64> {
    let meio = (FPS / 2.0) as usize;
    let mut soma = vec![0.0; v.len() + 1];
    for (i, x) in v.iter().enumerate() {
        soma[i + 1] = soma[i] + x;
    }
    let mut r: Vec<f64> = (0..v.len())
        .map(|i| {
            let (a, b) = (i.saturating_sub(meio), (i + meio + 1).min(v.len()));
            (v[i] - (soma[b] - soma[a]) / (b - a) as f64).max(0.0)
        })
        .collect();
    let desvio = (r.iter().map(|x| x * x).sum::<f64>() / r.len().max(1) as f64).sqrt();
    if desvio > 1e-9 {
        r.iter_mut().for_each(|x| *x /= desvio);
    } else {
        r.iter_mut().for_each(|x| *x = 0.0);
    }
    r
}

/// Alisa com uma gaussiana (`sigma` em fotogramas).
fn alisar(v: &[f64], sigma: f64) -> Vec<f64> {
    let r = (3.0 * sigma).ceil() as i64;
    let g: Vec<f64> = (-r..=r).map(|i| (-0.5 * (i as f64 / sigma).powi(2)).exp()).collect();
    let total: f64 = g.iter().sum();
    (0..v.len() as i64)
        .map(|i| (-r..=r).zip(&g).filter_map(|(d, g)| v.get(usize::try_from(i + d).ok()?).map(|x| x * g)).sum::<f64>() / total)
        .collect()
}

/// Os ataques, um a um: quando (s) e com que força.
pub(super) fn ataques(x: &[f32]) -> Vec<(f64, f64)> {
    const LADO: usize = 12;
    // Com o volume que se ouve, e não o da janela: para as batidas, um toque leve e um golpe valem quase o mesmo; aqui não.
    let x: Vec<f32> = x.iter().map(|a| a / (JANELA / 4) as f32).collect();
    let v = alisar(&novidade(&x).crua, 2.0);
    (LADO..v.len().saturating_sub(LADO))
        .filter(|i| v[*i] > 0.01 && v[i - LADO..=i + LADO].iter().all(|x| *x <= v[*i]))
        .map(|i| (i as f64 / FPS, v[i]))
        .collect()
}

/// Valor entre dois fotogramas.
fn em(v: &[f64], f: f64) -> f64 {
    if f < 0.0 {
        return 0.0;
    }
    let i = f as usize;
    let r = f - i as f64;
    v.get(i).copied().unwrap_or(0.0) * (1.0 - r) + v.get(i + 1).copied().unwrap_or(0.0) * r
}

// ───────────────────────── Andamento ─────────────────────────

/// Quanto o sinal se parece consigo próprio `d` fotogramas depois (−1 a 1).
fn repeticao(v: &[f64], media: f64, potencia: f64, d: f64) -> f64 {
    let n = v.len().saturating_sub(d.ceil() as usize + 1);
    if n == 0 || potencia <= 0.0 {
        return 0.0;
    }
    (0..n).map(|i| (v[i] - media) * (em(v, i as f64 + d) - media)).sum::<f64>() / n as f64 / potencia
}

/// O período (fotogramas) mais provável e a força com que se repete.
fn periodo(n: &Novidade) -> Option<(f64, f64)> {
    let curvas: Vec<(Vec<f64>, f64)> = [(&n.toda, 1.0), (&n.graves, 0.9)].into_iter().map(|(v, peso)| (alisar(v, 2.0), peso)).collect();
    let (min, max) = (60.0 / BPM_MAXIMO * FPS, 60.0 / BPM_MINIMO * FPS);
    let forca: Vec<f64> = {
        let ate = (max * 4.0) as usize + 2;
        let mut soma = vec![0.0; ate];
        for (v, peso) in &curvas {
            let media = v.iter().sum::<f64>() / v.len().max(1) as f64;
            let pot = v.iter().map(|x| (x - media).powi(2)).sum::<f64>() / v.len().max(1) as f64;
            for (d, s) in soma.iter_mut().enumerate() {
                *s += peso * repeticao(v, media, pot, d as f64) / 1.9;
            }
        }
        soma
    };
    // Uma batida repete-se também a 2 tempos e, sobretudo, ao fim do compasso (4 ou 3): é o que a segura quando o bombo
    // anda fora do sítio.
    let pente = |p: f64| 0.3 * em(&forca, p) + 0.25 * em(&forca, 2.0 * p) + 0.45 * em(&forca, 4.0 * p).max(em(&forca, 3.0 * p));
    // A preferência pelos 109 por minuto só serve para desempatar o dobro e a metade.
    let nota = |p: f64| {
        let bpm = 60.0 * FPS / p;
        pente(p) * (-0.5 * ((bpm / 109.0).log2() / 0.75).powi(2)).exp()
    };
    let passos: Vec<f64> = (0..).map(|i| min + i as f64 * 0.25).take_while(|p| *p <= max).collect();
    let notas: Vec<f64> = passos.iter().map(|p| nota(*p)).collect();
    let picos: Vec<(f64, f64, f64)> = (0..passos.len())
        .filter(|&i| notas[i] > 0.0 && (i == 0 || notas[i] >= notas[i - 1]) && (i + 1 == notas.len() || notas[i] > notas[i + 1]))
        .map(|i| (passos[i], em(&forca, passos[i]), notas[i]))
        .collect();
    picos.into_iter().max_by(|a, b| a.2.total_cmp(&b.2)).map(|(p, f, _)| {
        // Com um som em cada meia batida, três meias também se repetem bem. Entre um período e os seus dois terços (ou
        // três meios) não há preferência que valha: fica o que se repete mesmo melhor.
        let vizinho = |q: f64| (-8..=8).map(|d| q + f64::from(d) * 0.25).filter(|q| (min..=max).contains(q)).max_by(|a, b| pente(*a).total_cmp(&pente(*b)));
        let outro = [p / 1.5, p * 1.5].into_iter().filter_map(vizinho).max_by(|a, b| pente(*a).total_cmp(&pente(*b)));
        match outro {
            Some(q) if pente(q) > 1.01 * pente(p) => (q, em(&forca, q)),
            _ => (p, f),
        }
    })
}

// ───────────────────────── Batidas ─────────────────────────

/// O caminho de batidas que apanha mais novidade sem fugir do período (Ellis, 2007).
fn seguir(v: &[f64], periodo: f64) -> Vec<f64> {
    const RIGIDEZ: f64 = 120.0;
    let n = v.len();
    let (de, ate) = ((periodo * 0.6).round().max(1.0) as usize, (periodo * 1.6).round() as usize);
    let custo: Vec<f64> = (de..=ate).map(|d| -RIGIDEZ * (d as f64 / periodo).ln().powi(2)).collect();
    let (mut nota, mut antes) = (v.to_vec(), vec![usize::MAX; n]);
    for i in de..n {
        let mut melhor = (0.0, usize::MAX); // começar aqui
        for (k, c) in custo.iter().enumerate() {
            let Some(j) = i.checked_sub(de + k) else { break };
            let s = nota[j] + c;
            if s > melhor.0 {
                melhor = (s, j);
            }
        }
        nota[i] = v[i] + melhor.0;
        antes[i] = melhor.1;
    }
    let cauda = n.saturating_sub(ate);
    let mut i = (cauda..n).max_by(|a, b| nota[*a].total_cmp(&nota[*b])).unwrap_or(0);
    let mut b = Vec::new();
    while i != usize::MAX && n > 0 {
        b.push(i as f64);
        i = antes[i];
    }
    b.reverse();
    b
}

/// Recta que passa pelas batidas: (primeira, período), largando as que fogem. Devolve também o desvio mediano.
fn recta(b: &[f64]) -> (f64, f64, f64) {
    let mut dentro: Vec<usize> = (0..b.len()).collect();
    let (mut a, mut p) = (b[0], (b[b.len() - 1] - b[0]) / (b.len() - 1) as f64);
    for _ in 0..5 {
        let n = dentro.len() as f64;
        let (mx, my) = (dentro.iter().sum::<usize>() as f64 / n, dentro.iter().map(|i| b[*i]).sum::<f64>() / n);
        let var: f64 = dentro.iter().map(|i| (*i as f64 - mx).powi(2)).sum();
        if var <= 0.0 {
            break;
        }
        p = dentro.iter().map(|i| (*i as f64 - mx) * (b[*i] - my)).sum::<f64>() / var;
        a = my - p * mx;
        let novo: Vec<usize> = (0..b.len()).filter(|i| (b[*i] - a - p * *i as f64).abs() < 0.12 * p).collect();
        if novo.len() < b.len() / 2 || novo == dentro {
            break;
        }
        dentro = novo;
    }
    let mut d: Vec<f64> = (0..b.len()).map(|i| (b[i] - a - p * i as f64).abs()).collect();
    d.sort_by(f64::total_cmp);
    (a, p, d[d.len() / 2])
}

/// Maior afastamento entre a recta e a mediana de cada oitavo da música: um andamento que varia foge aqui.
fn fuga(b: &[f64], a: f64, p: f64) -> f64 {
    let tam = (b.len() / 8).max(4);
    (0..b.len()).step_by(tam).filter(|i| i + tam <= b.len()).map(|i| {
        let mut d: Vec<f64> = (i..i + tam).map(|k| b[k] - a - p * k as f64).collect();
        d.sort_by(f64::total_cmp);
        d[d.len() / 2].abs()
    }).fold(0.0, f64::max)
}

/// Afina a recta procurando a primeira batida e o período que apanham mais novidade.
fn afinar(v: &[f64], a: f64, p: f64, n: usize) -> (f64, f64) {
    let meio = n as f64 / 2.0;
    // Roda-se à volta do meio da música: mexer no período não mexe na posição.
    let centro = a + p * meio;
    let soma = |c: f64, p: f64| (0..n).map(|k| em(v, c + (k as f64 - meio) * p)).sum::<f64>();
    // Se o caminho se baralhou a meio, a recta fica entre dois sons: a fase procura-se no período todo.
    let fases = (p / 0.5).ceil() as i32;
    let (mut c, mut per) = (centro, p);
    c = (-fases / 2..=fases / 2).map(|i| c + f64::from(i) * 0.5).max_by(|a, b| soma(*a, p).total_cmp(&soma(*b, p))).unwrap_or(c);
    for escala in [1.0, 0.25] {
        let dp = 6.0 * escala / meio.max(1.0);
        let mut melhor = (f64::MIN, c, per);
        for i in -8..=8 {
            for j in -8..=8 {
                let (x, y) = (c + f64::from(i) * escala, per + f64::from(j) * dp / 8.0);
                let s = soma(x, y);
                if s > melhor.0 {
                    melhor = (s, x, y);
                }
            }
        }
        (c, per) = (melhor.1, melhor.2);
    }
    (c - per * meio, per)
}

/// Mudança de harmonia em cada batida: distância entre as notas que soam no intervalo que acaba e no que começa.
fn mudanca_de_acorde(x: &[f32], batidas: &[f64]) -> Vec<f64> {
    const N: usize = 4096;
    let hz = f64::from(TAXA) / N as f64;
    let nota: Vec<Option<usize>> = (0..N / 2)
        .map(|k| {
            let f = k as f64 * hz;
            (100.0..2000.0).contains(&f).then(|| (12.0 * (f / 440.0).log2()).round().rem_euclid(12.0) as usize)
        })
        .collect();
    let mut e = Espectro::novo(N);
    let mut notas_em = |i: usize| -> [f64; 12] {
        let a = batidas[i];
        let b = batidas.get(i + 1).copied().unwrap_or(a + batidas.get(1).map_or(0.5, |s| s - batidas[0]));
        let mut c = [0.0; 12];
        for onde in [0.4, 0.7] {
            for (p, n) in e.potencia(x, ((a + (b - a) * onde).max(0.0) * f64::from(TAXA)) as usize).zip(&nota) {
                if let Some(n) = n {
                    c[*n] += p.sqrt();
                }
            }
        }
        // O que soa em todas as notas (ruído, pratos) não é harmonia.
        let base = c.iter().copied().fold(f64::MAX, f64::min);
        c.iter_mut().for_each(|x| *x -= base);
        let norma = c.iter().map(|x| x * x).sum::<f64>().sqrt();
        if norma > 1e-9 { c.map(|x| x / norma) } else { [0.0; 12] }
    };
    let todas: Vec<[f64; 12]> = (0..batidas.len()).map(&mut notas_em).collect();
    (0..batidas.len())
        .map(|i| if i == 0 { 0.0 } else { 1.0 - todas[i].iter().zip(&todas[i - 1]).map(|(a, b)| a * b).sum::<f64>().min(1.0) })
        .collect()
}

fn media(v: impl Iterator<Item = f64>) -> f64 {
    let (s, n) = v.fold((0.0, 0usize), |(s, n), x| (s + x, n + 1));
    if n == 0 { 0.0 } else { s / n as f64 }
}

fn padrao(v: &[f64]) -> Vec<f64> {
    let m = media(v.iter().copied());
    let d = media(v.iter().map(|x| (x - m).powi(2))).sqrt();
    v.iter().map(|x| if d > 1e-9 { (x - m) / d } else { 0.0 }).collect()
}

/// Maior valor a menos de 30 ms: a batida e o som raramente caem no mesmo fotograma.
fn perto(v: &[f64], f: f64) -> f64 {
    (-6..=6).map(|d| em(v, f + f64::from(d))).fold(0.0, f64::max)
}

/// O contratempo parece mais batida do que as batidas? Só os graves e a harmonia contam.
fn esta_no_contratempo(x: &[f32], n: &Novidade, b: &[f64], p: f64) -> bool {
    let forca = |quais: &[f64]| media(quais.iter().map(|f| perto(&n.graves, *f)));
    let meios: Vec<f64> = b.iter().map(|f| f + p / 2.0).filter(|f| *f < n.graves.len() as f64).collect();
    let (gb, gm) = (forca(b), forca(&meios));
    let seg = |v: &[f64]| v.iter().map(|f| f / FPS).collect::<Vec<_>>();
    let (hb, hm) = (media(mudanca_de_acorde(x, &seg(b)).into_iter()), media(mudanca_de_acorde(x, &seg(&meios)).into_iter()));
    let razao = |a: f64, b: f64| if a + b > 1e-9 { (b - a) / (a + b) } else { 0.0 };
    razao(gb, gm) + 0.7 * razao(hb, hm) > 0.08
}

/// O tamanho do compasso e a primeira batida forte.
fn compasso(x: &[f32], n: &Novidade, batidas_s: &[f64]) -> (usize, usize) {
    let g = padrao(&batidas_s.iter().map(|b| perto(&n.graves, b * FPS)).collect::<Vec<_>>());
    let t = padrao(&batidas_s.iter().map(|b| perto(&n.toda, b * FPS)).collect::<Vec<_>>());
    let h = padrao(&mudanca_de_acorde(x, batidas_s));
    let acento: Vec<f64> = (0..batidas_s.len()).map(|i| g[i] + 0.3 * t[i] + 1.5 * h[i]).collect();
    // Em cada tamanho, a fase em que os acentos caem mais. O de 3 só ganha com clareza: é raro.
    let melhor = |m: usize| {
        (0..m)
            .map(|f| (media(acento.iter().skip(f).step_by(m).copied()), f))
            .max_by(|a, b| a.0.total_cmp(&b.0))
            .unwrap_or((0.0, 0))
    };
    let (q, t) = (melhor(4), melhor(3));
    if t.0 > 1.35 * q.0.max(0.0) && t.0 > 0.4 { (3, t.1) } else { (4, q.1) }
}

/// Quanto (s) o som das batidas começa antes ou depois do sítio delas: a janela do espectro arredonda o ataque. Junta-se
/// o volume à volta de todas as batidas, de 1 em 1 ms, e vê-se onde sobe mais depressa.
fn acerto_do_ataque(x: &[f32], batidas_s: &[f64]) -> f64 {
    const AMOSTRAS: usize = 22; // 1 ms
    const LADO: i64 = 45;
    // A janela adianta a novidade uns 10 ms: só se procura aí à volta. Mais longe estão fins de notas, não ataques.
    const PROCURA: std::ops::RangeInclusive<i64> = -12..=30;
    let mut perfil = vec![0.0; (2 * LADO + 1) as usize];
    // Diferença entre amostras seguidas: o ataque tem agudos, a cauda dos graves não.
    let ms = |t: i64| -> f64 {
        let Ok(i) = usize::try_from(t * AMOSTRAS as i64) else { return 0.0 };
        let Some(v) = x.get(i..i + AMOSTRAS + 1) else { return 0.0 };
        v.windows(2).map(|p| f64::from(p[1] - p[0]).powi(2) + 0.02 * f64::from(p[1]).powi(2)).sum::<f64>()
    };
    let por_s = f64::from(TAXA) / AMOSTRAS as f64;
    for b in batidas_s {
        let c = (b * por_s).round() as i64;
        let v: Vec<f64> = (-LADO..=LADO).map(|d| ms(c + d)).collect();
        let total: f64 = v.iter().sum();
        if total > 1e-9 {
            perfil.iter_mut().zip(&v).for_each(|(p, x)| *p += x / total);
        }
    }
    let nivel: Vec<f64> = perfil.iter().map(|p| (p + 1e-3 * batidas_s.len() as f64).ln()).collect();
    // Subida entre os 4 ms de antes e os 4 de depois.
    let subida = |i: usize| nivel[i..i + 4].iter().sum::<f64>() - nivel[i - 4..i].iter().sum::<f64>();
    let melhor = PROCURA.map(|d| (d + LADO) as usize).max_by(|a, b| subida(*a).total_cmp(&subida(*b))).unwrap_or(LADO as usize);
    if subida(melhor) < 0.4 { 0.0 } else { (melhor as i64 - LADO) as f64 / por_s }
}

/// De quando a quando se ouve alguma coisa (s).
fn audivel(x: &[f32]) -> (f64, f64) {
    let bloco = TAXA as usize / 50;
    let v: Vec<f64> = x.chunks(bloco).map(|c| (c.iter().map(|a| f64::from(*a).powi(2)).sum::<f64>() / c.len() as f64).sqrt()).collect();
    let maximo = v.iter().copied().fold(0.0, f64::max);
    let ouve = |a: &f64| *a > maximo * 0.004;
    let s = bloco as f64 / f64::from(TAXA);
    (v.iter().position(ouve).unwrap_or(0) as f64 * s, v.iter().rposition(ouve).map_or(0, |i| i + 1) as f64 * s)
}

/// Conta as batidas. `None` se o som é curto demais (menos de 5 s) ou não tem batida que se siga.
pub fn contar(x: &[f32]) -> Option<Batidas> {
    if x.len() < 5 * TAXA as usize {
        return None;
    }
    let (de, ate) = audivel(x);
    let n = novidade(x);
    if n.ataques < ATAQUES_MINIMOS {
        return None;
    }
    let (periodo, confianca) = periodo(&n)?;
    if confianca < CONFIANCA_MINIMA {
        return None;
    }
    // Os graves contam a dobrar: é o bombo que marca a batida.
    let v = alisar(&n.toda.iter().zip(&n.graves).map(|(a, b)| a + 0.8 * b).collect::<Vec<_>>(), 1.5);
    let mut b = seguir(&v, periodo);
    if b.len() < 8 {
        return None;
    }
    let (a, p, desvio) = recta(&b);
    let ms = |f: f64| f / FPS * 1000.0;
    let certo = ms(desvio) < 14.0 && ms(fuga(&b, a, p)) < 18.0;
    let mut periodo_s;
    if certo {
        let (a, p) = afinar(&v, a, p, b.len());
        b = (0..b.len()).map(|k| a + p * k as f64).collect();
        periodo_s = p;
    } else {
        // Cada batida vai para o som mais forte a menos de 25 ms.
        for f in &mut b {
            let onde = (-10..=10).map(|d| *f + f64::from(d) * 0.5).max_by(|x, y| em(&v, *x).total_cmp(&em(&v, *y)));
            *f = onde.unwrap_or(*f);
        }
        let mut d: Vec<f64> = b.windows(2).map(|w| w[1] - w[0]).collect();
        d.sort_by(f64::total_cmp);
        periodo_s = d[d.len() / 2];
    }
    if esta_no_contratempo(x, &n, &b, periodo_s) {
        let meios: Vec<f64> = b.windows(2).map(|w| (w[0] + w[1]) / 2.0).collect();
        b = meios;
    }
    periodo_s /= FPS;
    let mut s: Vec<f64> = b.iter().map(|f| f / FPS).collect();
    let acerto = acerto_do_ataque(x, &s);
    s.iter_mut().for_each(|t| *t += acerto);
    if certo {
        // A grelha vai até às pontas do som, também onde a música entra sem bateria.
        while s[0] - periodo_s > de - 0.03 {
            s.insert(0, s[0] - periodo_s);
        }
        while s[s.len() - 1] + periodo_s < ate {
            s.push(s[s.len() - 1] + periodo_s);
        }
    }
    s.retain(|t| *t > de - 0.03 && *t < ate);
    s.iter_mut().for_each(|t| *t = t.max(0.0));
    if s.len() < 8 {
        return None;
    }
    let (compasso, primeira) = compasso(x, &n, &s);
    Some(Batidas {
        bpm: 60.0 / periodo_s,
        fortes: (primeira..s.len()).step_by(compasso).collect(),
        batidas: s,
        compasso,
        certo,
        confianca: confianca.min(1.0),
    })
}

#[cfg(test)]
#[path = "batidas_testes.rs"]
mod testes;
