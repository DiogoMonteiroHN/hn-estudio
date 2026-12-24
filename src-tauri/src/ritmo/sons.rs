//! Os sons das transições, feitos aqui por contas: não há ficheiros nem licenças. O mesmo pedido dá sempre o mesmo som.
//!
//! Cada som é uma mistura de quatro ingredientes à volta do corte:
//! - **ar**: ruído que passa por um filtro que sobe até ao corte e desce depois, e anda para o lado da transição;
//! - **impacto**: uma pancada grave que começa no corte: o fundo sente-se, e o corpo (120 a 300 Hz) ouve-se num telemóvel;
//! - **subida**: cresce até ao corte e acaba nele;
//! - **brilho**: um agudo leve a apagar-se depois do corte.
//!
//! Os níveis são os do vídeo já no volume final (−14 LUFS, voz perto de −17 dBFS): quem mistura junta-os depois do ganho.

use std::f32::consts::{PI, TAU};

use crate::imagem::transicoes::Codigo;

pub const TAXA: usize = 48_000;
pub type Amostra = [f32; 2];

/// O som de cada transição: mistura, agudeza e silêncio antes do corte. Discreto de propósito: sente-se mais do que se ouve.
/// O impacto tem o corpo onde se ouve melhor: leva 1,5 dB a menos para uma transição continuar a soar ao mesmo volume.
pub fn receita(codigo: Codigo) -> (Mistura, f32, i64) {
    let nada = Mistura::default();
    match codigo {
        Codigo::Movimento => (Mistura { ar: Some(-22.0), impacto: Some(-26.5), ..nada }, 3.0, 0),
        Codigo::Foco => (Mistura { ar: Some(-31.0), ..nada }, 1.0, 0),
        Codigo::Aproximacao => (Mistura { ar: Some(-27.0), subida: Some(-26.0), impacto: Some(-20.5), ..nada }, 3.0, 90),
        Codigo::Luz => (Mistura { ar: Some(-32.0), brilho: Some(-33.0), ..nada }, 1.3, 0),
    }
}

/// Som a pôr na linha do tempo.
#[derive(Debug, Clone)]
pub struct Pedaco {
    /// Em amostras, a contar do princípio do vídeo; pode ser negativo (o que fica antes não se ouve).
    pub inicio: i64,
    pub som: Vec<Amostra>,
}

/// Quanto leva de cada ingrediente (dBFS na parte mais forte; `None` = não leva).
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Mistura {
    pub ar: Option<f32>,
    pub impacto: Option<f32>,
    pub subida: Option<f32>,
    pub brilho: Option<f32>,
}

impl Mistura {
    pub fn com_volume(self, db: f32) -> Self {
        let m = |x: Option<f32>| x.map(|x| x + db);
        Mistura { ar: m(self.ar), impacto: m(self.impacto), subida: m(self.subida), brilho: m(self.brilho) }
    }
}

/// Uma transição na linha do tempo.
#[derive(Debug, Clone, Copy)]
pub struct Passagem {
    pub corte_ms: i64,
    /// O que ocupa antes e depois do corte.
    pub antes_ms: i64,
    pub depois_ms: i64,
    /// −1 (vai para a esquerda) a 1 (para a direita).
    pub lado: f32,
    /// 1 = macio; mais do que isso, o ar concentra-se no corte, como a imagem quando passa num repente.
    pub agudeza: f32,
    /// Quanto tempo se cala tudo mesmo antes do corte. A subida acaba onde ele começa.
    pub silencio_ms: i64,
    pub mistura: Mistura,
}

pub fn amostras(ms: i64) -> i64 {
    ms * TAXA as i64 / 1000
}
fn db(x: f32) -> f32 {
    10f32.powf(x / 20.0)
}

/// Ruído branco sempre igual para a mesma semente.
struct Ruido(u32);
impl Ruido {
    fn seguinte(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 as f32 / u32::MAX as f32 * 2.0 - 1.0
    }
}

/// Filtro passa-banda de estado variável (Zavalishin): aguenta a frequência a mudar em cada amostra.
#[derive(Default)]
struct Banda {
    a: f32,
    b: f32,
}
impl Banda {
    fn passa(&mut self, x: f32, hz: f32, q: f32) -> f32 {
        let g = (PI * (hz / TAXA as f32).min(0.45)).tan();
        let k = 1.0 / q;
        let v1 = (self.a + g * (x - self.b)) / (1.0 + g * (g + k));
        let v2 = self.b + g * v1;
        self.a = 2.0 * v1 - self.a;
        self.b = 2.0 * v2 - self.b;
        v1 * k
    }
}

/// O volume dos 50 ms mais fortes, em amplitude.
pub(super) fn mais_alto(som: &[Amostra]) -> f32 {
    som.chunks(TAXA / 20).map(|c| c.iter().map(|s| s[0] * s[0] + s[1] * s[1]).sum::<f32>() / (2 * c.len()) as f32).fold(0f32, f32::max).sqrt()
}

/// Leva o momento mais forte (50 ms) ao nível pedido.
pub(super) fn ao_nivel(mut som: Vec<Amostra>, dbfs: f32) -> Vec<Amostra> {
    let forte = mais_alto(&som);
    if forte > 1e-9 {
        let g = db(dbfs) / forte;
        som.iter_mut().flatten().for_each(|x| *x *= g);
    }
    som
}

/// `x` de −1 a 1 → ganho de cada lado, com a mesma força no meio e nas pontas.
fn lados(x: f32) -> Amostra {
    let a = (x.clamp(-1.0, 1.0) + 1.0) * PI / 4.0;
    [a.cos(), a.sin()]
}

/// Força do ar: sobe devagar até ao corte e desce mais depressa. `t` de −1 (começo) a 0 (corte) a 1 (fim).
fn onda(t: f32) -> f32 {
    if t < 0.0 { (0.5 + 0.5 * (PI * t).cos()).powf(1.5) } else { 0.5 + 0.5 * (PI * t).cos() }
}

fn ar(antes: usize, depois: usize, lado: f32, agudeza: f32, semente: u32) -> Vec<Amostra> {
    let (mut comum, mut e, mut d) = (Ruido(semente | 1), Ruido(semente.wrapping_mul(31) | 1), Ruido(semente.wrapping_mul(57) | 1));
    let (mut fe, mut fd) = (Banda::default(), Banda::default());
    (0..antes + depois)
        .map(|i| {
            let t = if i < antes { i as f32 / antes.max(1) as f32 - 1.0 } else { (i - antes) as f32 / depois.max(1) as f32 };
            let f = onda(t).powf(agudeza);
            let hz = 260.0 * (2600f32 / 260.0).powf(f);
            // Um pouco diferente em cada ouvido, para ter largura; quase igual, para não desaparecer num telemóvel (mono).
            let c = comum.seguinte();
            let l = lados(lado * 0.7 * t);
            [fe.passa(0.85 * c + 0.3 * e.seguinte(), hz, 0.9) * f * l[0], fd.passa(0.85 * c + 0.3 * d.seguinte(), hz, 0.9) * f * l[1]]
        })
        .collect()
}

/// As vibrações de uma pele grande, como a de um tambor de cinema: frequência (Hz), força e depressa a que se apaga.
const PELE: [(f32, f32, f32); 8] = [(141.0, 1.0, 9.0), (190.0, 0.85, 11.0), (204.0, 0.6, 12.0), (235.0, 0.6, 14.0), (259.0, 0.55, 16.0), (311.0, 0.45, 19.0), (360.0, 0.3, 23.0), (409.0, 0.22, 27.0)];

/// Só com o grave, num telemóvel não se ouvia nada: acima de 250 Hz ficava 25 dB abaixo do som inteiro (medido a 24/12/2026), mesmo
/// com o segundo harmónico dos 46 Hz. O corpo está agora entre 120 e 300 Hz, e um toque curto e agudo dá-lhe o princípio.
pub(super) fn impacto(semente: u32) -> Vec<Amostra> {
    let (mut r, mut pancada, mut agudo) = (Ruido(semente | 1), [Banda::default(), Banda::default()], Banda::default());
    let mut fundo = 0f32;
    // Cada pancada sai um pouco diferente, como as de uma mão.
    let mut pele = PELE.map(|(hz, forca, apaga)| (hz * (1.0 + 0.015 * r.seguinte()), forca, apaga, 0f32));
    (0..TAXA / 2)
        .map(|i| {
            let t = i as f32 / TAXA as f32;
            fundo += TAU * (48.0 + 34.0 * (-t * 30.0).exp()) / TAXA as f32;
            let mut x = 0.9 * fundo.sin() * (-t * 8.0).exp();
            for (hz, forca, apaga, fase) in &mut pele {
                // A pele estica com a pancada e volta ao sítio.
                *fase += TAU * *hz * (1.0 + 0.1 * (-t * 40.0).exp()) / TAXA as f32;
                x += *forca * fase.sin() * (-t * *apaga).exp();
            }
            let sopro = r.seguinte();
            // A pancada passa duas vezes no filtro: com uma só, sobrava um «chhh» atrás dela.
            let bate = pancada.iter_mut().fold(sopro, |x, f| f.passa(x, 340.0, 0.7));
            x += 4.2 * bate * (-t * 34.0).exp() + 1.2 * agudo.passa(sopro, 2600.0, 0.7) * (-t * 110.0).exp();
            // Três milésimos a nascer: mais depressa do que isto é um clique.
            let x = x * (t / 0.003).min(1.0) * ((0.5 - t) / 0.05).min(1.0);
            [x, x]
        })
        .collect()
}

/// A cauda de uma sala grande atrás de um som curto: oito ecos que se misturam uns nos outros e perdem primeiro os agudos. `dura` em
/// amostras, a contar do princípio do som; acaba em silêncio. Vem sem o som de origem.
pub(super) fn sala(seco: &[Amostra], dura: usize) -> Vec<Amostra> {
    const ECOS: [usize; 8] = [1423, 1777, 2131, 2557, 2999, 3433, 3907, 4409];
    const ESPALHAR: [usize; 4] = [155, 211, 337, 491];
    // Ao fim de `dura` já desceu 60 dB por si; o resto fecha-se à mão.
    let guarda = ECOS.map(|n| 0.001f32.powf(n as f32 / dura.max(1) as f32));
    let mut linhas = ECOS.map(|n| vec![0f32; n]);
    let mut macio = [0f32; 8];
    let mut difusores: [[Vec<f32>; 4]; 2] = [0, 1].map(|l| ESPALHAR.map(|n| vec![0f32; n + 23 * l]));
    // Sem os graves: uma cauda com eles enrola-se por baixo de tudo.
    let mut fundo = [0f32; 2];
    (0..dura)
        .map(|i| {
            let mut entra = seco.get(i).copied().unwrap_or([0.0; 2]);
            for l in 0..2 {
                fundo[l] += 0.018 * (entra[l] - fundo[l]);
                entra[l] -= fundo[l];
                for d in &mut difusores[l] {
                    let k = i % d.len();
                    let velho = d[k];
                    d[k] = entra[l] + 0.6 * velho;
                    entra[l] = velho - 0.6 * d[k];
                }
            }
            let mut saem = [0f32; 8];
            for (j, linha) in linhas.iter().enumerate() {
                macio[j] += 0.42 * (linha[i % ECOS[j]] - macio[j]);
                saem[j] = macio[j] * guarda[j];
            }
            let meio = saem.iter().sum::<f32>() / 4.0;
            for (j, linha) in linhas.iter_mut().enumerate() {
                linha[i % ECOS[j]] = saem[j] - meio + entra[j % 2];
            }
            let fecha = ((dura - i) as f32 / (dura as f32 * 0.35)).min(1.0);
            let g = 0.5 - 0.5 * (PI * fecha).cos();
            [(saem[0] - saem[2] + saem[4] - saem[6]) * g, (saem[1] - saem[3] + saem[5] - saem[7]) * g]
        })
        .collect()
}

/// A luz a acender: um sopro grave e quente que cresce até a luz estar toda e se apaga devagar. Não sobe de tom, para não ser uma passagem.
pub(super) fn acender(antes: usize, depois: usize, semente: u32) -> Vec<Amostra> {
    let (mut comum, mut e, mut d) = (Ruido(semente | 1), Ruido(semente.wrapping_mul(31) | 1), Ruido(semente.wrapping_mul(57) | 1));
    // Duas vezes no filtro: com uma só ficava ar por cima, e parecia vento.
    let (mut fe, mut fd) = ([Banda::default(), Banda::default()], [Banda::default(), Banda::default()]);
    let passa = |v: &mut [Banda; 2], x: f32, hz: f32| v.iter_mut().fold(x, |x, f| f.passa(x, hz, 0.6));
    (0..antes + depois)
        .map(|i| {
            let f = if i < antes { (PI / 2.0 * i as f32 / antes.max(1) as f32).sin().powi(2) } else { (PI / 2.0 * (i - antes) as f32 / depois.max(1) as f32).cos().powi(3) };
            let hz = 240.0 + 380.0 * f;
            let c = comum.seguinte();
            [passa(&mut fe, 0.8 * c + 0.4 * e.seguinte(), hz) * f, passa(&mut fd, 0.8 * c + 0.4 * d.seguinte(), hz) * f]
        })
        .collect()
}

fn subida(antes: usize, semente: u32) -> Vec<Amostra> {
    let (mut e, mut d) = (Ruido(semente | 1), Ruido(semente.wrapping_mul(91) | 1));
    let (mut fe, mut fd, mut fase) = (Banda::default(), Banda::default(), 0f32);
    let fim = TAXA / 200; // 5 ms a fechar, para não estalar no corte
    (0..antes)
        .map(|i| {
            let t = i as f32 / antes.max(1) as f32;
            let hz = 400.0 * 12f32.powf(t);
            fase += TAU * 110.0 * 2f32.powf(t) / TAXA as f32;
            let f = t.powi(3) * ((antes - i) as f32 / fim as f32).min(1.0);
            let tom = 0.12 * (fase.sin() + 0.5 * (2.0 * fase).sin());
            [(fe.passa(e.seguinte(), hz, 1.4) + tom) * f, (fd.passa(d.seguinte(), hz, 1.4) + tom) * f]
        })
        .collect()
}

fn brilho(depois: usize, semente: u32) -> Vec<Amostra> {
    let mut r = Ruido(semente | 1);
    // Notas desafinadas de propósito umas das outras: um sino certo parecia um aviso do telemóvel.
    let notas: Vec<(f32, f32, f32)> = (0..7).map(|k| (3100.0 + 730.0 * k as f32 + 160.0 * r.seguinte(), r.seguinte(), 0.5 + 0.5 * r.seguinte().abs())).collect();
    (0..depois)
        .map(|i| {
            let (t, q) = (i as f32 / TAXA as f32, i as f32 / depois.max(1) as f32);
            let f = (t / 0.012).min(1.0) * (1.0 - q).powi(3);
            notas.iter().fold([0.0, 0.0], |s, (hz, onde, forca)| {
                let (x, l) = ((TAU * hz * t).sin() * f * forca, lados(*onde * 0.8));
                [s[0] + x * l[0], s[1] + x * l[1]]
            })
        })
        .collect()
}

/// Cada instante tem o seu ruído: o mesmo som repetido nota-se.
pub(super) fn semente(ms: i64) -> u32 {
    (ms as u32).wrapping_mul(2_654_435_761) ^ 0x5EED
}

/// Os sons de uma transição, já no sítio.
pub fn da_passagem(p: &Passagem) -> Vec<Pedaco> {
    let corte = amostras(p.corte_ms);
    let (antes, depois) = (amostras(p.antes_ms.clamp(60, 4000)) as usize, amostras(p.depois_ms.clamp(60, 4000)) as usize);
    let semente = semente(p.corte_ms);
    let m = p.mistura;
    let mut v = Vec::new();
    if let Some(n) = m.ar {
        let mut som = ao_nivel(ar(antes, depois, p.lado, p.agudeza.max(1.0), semente), n);
        // O silêncio é silêncio: o ar também se cala, e volta com o corte.
        let calado = (amostras(p.silencio_ms) as usize).min(antes);
        let some = (TAXA / 33).min(calado);
        for (i, s) in som[antes - calado..antes].iter_mut().enumerate() {
            *s = s.map(|x| x * (1.0 - i as f32 / some as f32).max(0.0));
        }
        v.push(Pedaco { inicio: corte - antes as i64, som });
    }
    if let Some(n) = m.impacto {
        v.push(Pedaco { inicio: corte, som: ao_nivel(impacto(semente), n) });
    }
    if let Some(n) = m.subida {
        // A subida precisa de tempo para se sentir: vai buscá-lo antes da transição.
        let dura = antes.max(amostras(700) as usize);
        v.push(Pedaco { inicio: corte - amostras(p.silencio_ms) - dura as i64, som: ao_nivel(subida(dura, semente), n) });
    }
    if let Some(n) = m.brilho {
        v.push(Pedaco { inicio: corte, som: ao_nivel(brilho(depois.max(amostras(600) as usize), semente), n) });
    }
    v
}

/// Quanto descem debaixo da fala, e em quanto tempo.
pub const DEBAIXO_DA_FALA_DB: f32 = -10.0;
const RAMPA_MS: i64 = 80;

/// Baixa o que calha em cima de fala (trechos em ms da linha do tempo). Nada tapa quem está a falar.
pub fn debaixo_da_fala(v: &mut [Pedaco], fala: &[(i64, i64)]) {
    let fala: Vec<(i64, i64)> = fala.iter().map(|(i, f)| (amostras(*i), amostras(*f))).collect();
    let rampa = amostras(RAMPA_MS) as f32;
    for p in v {
        let fim = p.inicio + p.som.len() as i64;
        let perto: Vec<_> = fala.iter().filter(|(i, f)| *i < fim + rampa as i64 && *f > p.inicio - rampa as i64).collect();
        if perto.is_empty() {
            continue;
        }
        for (k, s) in p.som.iter_mut().enumerate() {
            let x = p.inicio + k as i64;
            let dentro = perto.iter().map(|(i, f)| 1.0 - ((i - x).max(x - f).max(0) as f32 / rampa).min(1.0)).fold(0f32, f32::max);
            let g = db(DEBAIXO_DA_FALA_DB * dentro);
            *s = s.map(|y| y * g);
        }
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    fn passagem(corte_ms: i64, mistura: Mistura) -> Passagem {
        Passagem { corte_ms, antes_ms: 400, depois_ms: 300, lado: 1.0, agudeza: 1.0, silencio_ms: 0, mistura }
    }
    fn forca(s: &[Amostra], lado: usize) -> f32 {
        (s.iter().map(|x| x[lado] * x[lado]).sum::<f32>() / s.len().max(1) as f32).sqrt()
    }
    fn em_db(x: f32) -> f32 {
        20.0 * x.max(1e-9).log10()
    }
    fn mais_forte(s: &[Amostra]) -> usize {
        s.chunks(240).map(|c| forca(c, 0) + forca(c, 1)).enumerate().max_by(|a, b| a.1.total_cmp(&b.1)).unwrap().0 * 240
    }

    #[test]
    fn o_ar_tem_o_ponto_alto_no_corte_e_anda_para_o_lado_da_transicao() {
        let v = da_passagem(&passagem(2000, Mistura { ar: Some(-24.0), ..Default::default() }));
        let (p, corte) = (&v[0], amostras(400) as usize);
        assert_eq!((v.len(), p.inicio, p.som.len()), (1, amostras(1600), amostras(700) as usize));
        assert!((mais_forte(&p.som) as i64 - corte as i64).abs() < amostras(70), "{}", mais_forte(&p.som));
        let (antes, depois) = (&p.som[corte - 9600..corte - 4800], &p.som[corte + 4800..corte + 9600]);
        assert!(forca(antes, 0) > forca(antes, 1) && forca(depois, 1) > forca(depois, 0));
        assert!(p.som[0][0].abs() < 0.001 && p.som.last().unwrap()[0].abs() < 0.001, "não pode estalar nas pontas");
    }

    #[test]
    fn o_impacto_comeca_no_corte_e_a_subida_acaba_nele() {
        let v = da_passagem(&passagem(3000, Mistura { impacto: Some(-18.0), subida: Some(-24.0), ..Default::default() }));
        assert_eq!(v[0].inicio, amostras(3000));
        assert!(mais_forte(&v[0].som) < 2400);
        assert_eq!(v[1].inicio + v[1].som.len() as i64, amostras(3000));
        assert!(mais_forte(&v[1].som) > v[1].som.len() - 2400);
        for (p, nivel) in v.iter().zip([-18.0, -24.0]) {
            let forte = p.som.chunks(TAXA / 20).map(|c| (forca(c, 0).powi(2) + forca(c, 1).powi(2)) / 2.0).fold(0f32, f32::max).sqrt();
            assert!((em_db(forte) - nivel).abs() < 0.1);
            assert!(p.som.iter().flatten().all(|x| x.abs() < 0.7), "sem picos perigosos");
        }
    }

    #[test]
    fn no_silencio_antes_do_corte_nao_soa_nada() {
        let (mistura, agudeza, silencio_ms) = receita(Codigo::Aproximacao);
        let p = Passagem { silencio_ms, agudeza, ..passagem(3000, mistura) };
        let (de, ate) = (amostras(3000 - silencio_ms + 40), amostras(3000));
        for x in da_passagem(&p) {
            for (i, s) in x.som.iter().enumerate() {
                assert!(!(de..ate).contains(&(x.inicio + i as i64)) || *s == [0.0, 0.0]);
            }
        }
    }

    #[test]
    fn o_mesmo_corte_soa_sempre_igual_e_dois_cortes_nao() {
        let m = Mistura { ar: Some(-24.0), brilho: Some(-34.0), ..Default::default() };
        let som = |c| da_passagem(&passagem(c, m)).into_iter().map(|p| p.som).collect::<Vec<_>>();
        assert_eq!(som(1000), som(1000));
        assert_ne!(som(1000), som(1500));
    }

    #[test]
    fn debaixo_da_fala_desce_dez_db_sem_degrau() {
        let m = Mistura { ar: Some(-24.0), ..Default::default() };
        let antes = da_passagem(&passagem(2000, m));
        let mut v = antes.clone();
        debaixo_da_fala(&mut v, &[(1000, 5000)]);
        let dif = em_db(forca(&v[0].som, 0)) - em_db(forca(&antes[0].som, 0));
        assert!((dif - DEBAIXO_DA_FALA_DB).abs() < 0.1, "{dif}");
        // Fala longe: não se mexe.
        let mut w = antes.clone();
        debaixo_da_fala(&mut w, &[(5000, 6000)]);
        assert_eq!(w[0].som, antes[0].som);
        // A meio: o ganho anda aos poucos.
        let mut x = antes.clone();
        debaixo_da_fala(&mut x, &[(2100, 5000)]);
        let g: Vec<f32> = x[0].som.iter().zip(&antes[0].som).filter(|(_, a)| a[0].abs() > 1e-4).map(|(b, a)| b[0] / a[0]).collect();
        assert!(g.windows(2).all(|w| (w[0] - w[1]).abs() < 0.02));
    }

    /// Só o que passa acima de `hz`: dois filtros seguidos de 12 dB por oitava.
    fn acima_de(s: &[Amostra], hz: f64) -> Vec<Amostra> {
        let w = std::f64::consts::TAU * hz / TAXA as f64;
        let mut x: Vec<f64> = s.iter().map(|a| f64::from(a[0])).collect();
        for q in [0.541, 1.307] {
            let (alfa, c) = (w.sin() / (2.0 * q), w.cos());
            let (b0, b1, a0, a1, a2) = ((1.0 + c) / 2.0, -(1.0 + c), 1.0 + alfa, -2.0 * c, 1.0 - alfa);
            let (mut x1, mut x2, mut y1, mut y2) = (0.0, 0.0, 0.0, 0.0);
            for v in &mut x {
                let y = (b0 * *v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2) / a0;
                (x2, x1, y2, y1) = (x1, *v, y1, y);
                *v = y;
            }
        }
        x.into_iter().map(|v| [v as f32; 2]).collect()
    }

    #[test]
    fn o_impacto_ouve_se_num_telemovel() {
        for corte in [2000, 10_250, 12_550] {
            let s = impacto(semente(corte));
            let perde = |hz: f64| em_db(forca(&s, 0)) - em_db(forca(&acima_de(&s, hz), 0));
            println!("acima de 120, 250 e 1000 Hz perde {:.1}, {:.1} e {:.1} dB", perde(120.0), perde(250.0), perde(1000.0));
            // Eram 25 dB acima de 250 Hz, e 11 acima de 120: só havia fundo.
            assert!(perde(250.0) < 13.0, "um telemóvel perde {:.1} dB", perde(250.0));
            assert!(perde(120.0) < 5.0, "o corpo perde {:.1} dB", perde(120.0));
            // Mas continua a ser grave: o toque agudo só lhe dá o princípio, e já se calou aos 60 ms.
            assert!(perde(1000.0) > 15.0, "{:.1}", perde(1000.0));
            let agudo = acima_de(&s, 1500.0);
            assert!(forca(&agudo[..960], 0) > 10.0 * forca(&agudo[2880..4800], 0));
            // Sem estalo: nasce em 3 ms, e o primeiro salto entre amostras é pequeno ao lado do pico.
            let pico = s.iter().map(|x| x[0].abs()).fold(0f32, f32::max);
            assert!(s[..10].iter().all(|x| x[0].abs() < 0.1 * pico) && s.last().unwrap()[0].abs() < 0.001 * pico);
        }
    }

    #[test]
    fn a_cauda_da_sala_desce_sempre_abre_para_os_lados_e_acaba_em_silencio() {
        let s = sala(&impacto(7), TAXA * 2);
        assert_eq!(s.len(), TAXA * 2);
        let f: Vec<f32> = s.chunks(TAXA / 5).map(|c| em_db(forca(c, 0))).collect();
        assert!(f[1..].windows(2).all(|w| w[1] < w[0] + 0.5), "{f:?}");
        assert!(f[1] - f[5] > 15.0 && f[1] - f[5] < 45.0, "nem seca nem uma catedral: {f:?}");
        assert!(s.last().unwrap().iter().all(|x| x.abs() < 1e-5));
        // Os dois lados não são iguais: num som igual dos dois lados não há sala nenhuma.
        let (l, r): (f32, f32) = (forca(&s, 0), s.iter().map(|x| (x[0] - x[1]).powi(2)).sum::<f32>() / s.len() as f32);
        assert!(r.sqrt() > l * 0.7);
    }

    #[test]
    fn a_luz_acende_com_o_ponto_alto_quando_esta_toda_acesa() {
        let s = acender(amostras(700) as usize, amostras(1300) as usize, 9);
        assert!((mais_forte(&s) as i64 - amostras(700)).abs() < amostras(200), "{}", mais_forte(&s));
        assert!(s[0][0].abs() < 1e-4 && s.last().unwrap()[0].abs() < 1e-4);
        assert!(forca(&acima_de(&s, 2000.0), 0) < 0.35 * forca(&s, 0), "é um calor, não um vento");
    }
}
