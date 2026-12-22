//! Os sons das transições, feitos aqui por contas: não há ficheiros nem licenças. O mesmo pedido dá sempre o mesmo som.
//!
//! Cada som é uma mistura de quatro ingredientes à volta do corte:
//! - **ar**: ruído que passa por um filtro que sobe até ao corte e desce depois, e anda para o lado da transição;
//! - **impacto**: um grave curto que começa no corte, sentido mais do que ouvido;
//! - **subida**: cresce até ao corte e acaba nele;
//! - **brilho**: um agudo leve a apagar-se depois do corte.
//!
//! Os níveis são os do vídeo já no volume final (−14 LUFS, voz perto de −17 dBFS): quem mistura junta-os depois do ganho.

use std::f32::consts::{PI, TAU};

use crate::imagem::transicoes::Codigo;

pub const TAXA: usize = 48_000;
pub type Amostra = [f32; 2];

/// O som de cada transição: mistura, agudeza e silêncio antes do corte. Discreto de propósito: sente-se mais do que se ouve.
pub fn receita(codigo: Codigo) -> (Mistura, f32, i64) {
    let nada = Mistura::default();
    match codigo {
        Codigo::Movimento => (Mistura { ar: Some(-22.0), impacto: Some(-25.0), ..nada }, 3.0, 0),
        Codigo::Foco => (Mistura { ar: Some(-31.0), ..nada }, 1.0, 0),
        Codigo::Aproximacao => (Mistura { ar: Some(-27.0), subida: Some(-26.0), impacto: Some(-19.0), ..nada }, 3.0, 90),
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

/// Leva o momento mais forte (50 ms) ao nível pedido.
fn ao_nivel(mut som: Vec<Amostra>, dbfs: f32) -> Vec<Amostra> {
    let forte = som.chunks(TAXA / 20).map(|c| c.iter().map(|s| s[0] * s[0] + s[1] * s[1]).sum::<f32>() / (2 * c.len()) as f32).fold(0f32, f32::max).sqrt();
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

fn impacto(semente: u32) -> Vec<Amostra> {
    let (mut r, mut f, mut fase) = (Ruido(semente | 1), Banda::default(), 0f32);
    (0..TAXA / 2)
        .map(|i| {
            let t = i as f32 / TAXA as f32;
            fase += TAU * (46.0 + 60.0 * (-t * 28.0).exp()) / TAXA as f32;
            let entra = (t / 0.004).min(1.0);
            let sai = ((0.5 - t) / 0.05).min(1.0);
            // Um pouco do segundo harmónico: num telemóvel os 46 Hz não se ouvem.
            let corpo = (fase.sin() + 0.35 * (2.0 * fase).sin() + 0.12 * (3.0 * fase).sin()) * (-t * 9.0).exp();
            let toque = f.passa(r.seguinte(), 180.0, 0.7) * (-t * 45.0).exp() * 0.8;
            let x = (corpo + toque) * entra * sai;
            [x, x]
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

/// Os sons de uma transição, já no sítio.
pub fn da_passagem(p: &Passagem) -> Vec<Pedaco> {
    let corte = amostras(p.corte_ms);
    let (antes, depois) = (amostras(p.antes_ms.clamp(60, 4000)) as usize, amostras(p.depois_ms.clamp(60, 4000)) as usize);
    // Cada corte tem o seu ruído: o mesmo som repetido nota-se.
    let semente = (p.corte_ms as u32).wrapping_mul(2_654_435_761) ^ 0x5EED;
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
}
