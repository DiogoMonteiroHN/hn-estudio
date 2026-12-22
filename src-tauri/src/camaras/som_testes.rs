use super::*;

pub struct Acaso(pub u64);
impl Acaso {
    pub fn um(&mut self) -> f64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (self.0 >> 33) as f64 / (1u64 << 31) as f64
    }
    pub fn entre(&mut self, a: f64, b: f64) -> f64 {
        a + (b - a) * self.um()
    }
}

/// Fala a fingir: sílabas com altura e timbre ao acaso, com pausas. Devolve o som como função do tempo da aula.
pub struct Aula {
    silabas: Vec<(f64, f64, f64, [f64; 3], f64)>,
}
impl Aula {
    pub fn nova(dura_s: f64, semente: u64) -> Self {
        let mut r = Acaso(semente);
        let (mut t, mut silabas) = (0.3, vec![]);
        while t < dura_s {
            let d = r.entre(0.09, 0.28);
            silabas.push((t, d, r.entre(110.0, 240.0), [r.entre(300.0, 800.0), r.entre(900.0, 2200.0), r.entre(2300.0, 3300.0)], r.entre(0.3, 1.0)));
            t += d + if r.um() < 0.12 { r.entre(0.4, 1.8) } else { r.entre(0.01, 0.06) };
        }
        Aula { silabas }
    }
    /// O que um microfone grava: começa aos `de_s`, com o relógio dele, outro timbre, eco, ruído próprio e volume.
    pub fn gravar(&self, de_s: f64, dura_s: f64, relogio: f64, mic: &Mic) -> Vec<f32> {
        let n = (dura_s * TAXA as f64) as usize;
        let mut v = vec![0f64; n];
        for (t0, d, f0, formantes, forca) in &self.silabas {
            // tempo da aula = de_s + tempo do ficheiro × relogio
            for (eco, g) in [(0.0, 1.0)].iter().chain(mic.ecos) {
                let i0 = ((t0 + eco - de_s) / relogio * TAXA as f64).ceil();
                let i1 = ((t0 + d + eco - de_s) / relogio * TAXA as f64) as i64;
                for i in (i0 as i64).max(0)..i1.min(n as i64) {
                    let t = de_s + i as f64 / TAXA as f64 * relogio - t0 - eco;
                    let env = (std::f64::consts::PI * t / d).sin().powf(0.6) * forca * g;
                    let mut s = 0.0;
                    for h in 1..16 {
                        let f = f0 * h as f64;
                        let peso: f64 = formantes.iter().enumerate().map(|(k, c)| mic.timbre[k] * (-((f - c) / 180.0).powi(2)).exp()).sum();
                        if peso > 0.01 {
                            s += peso * (std::f64::consts::TAU * f * t).sin();
                        }
                    }
                    v[i as usize] += env * s;
                }
            }
        }
        let mut r = Acaso(mic.semente);
        v.into_iter().map(|x| (mic.volume * x + mic.ruido * (r.um() - 0.5)) as f32).collect()
    }
}
pub struct Mic {
    pub timbre: [f64; 3],
    pub ecos: &'static [(f64, f64)],
    pub ruido: f64,
    pub volume: f64,
    pub semente: u64,
}
pub const LAPELA: Mic = Mic { timbre: [1.0, 0.7, 0.4], ecos: &[], ruido: 0.01, volume: 0.3, semente: 11 };
/// Ao fundo da sala: abafado, com eco e com muito mais ruído.
pub const LONGE: Mic = Mic { timbre: [1.0, 0.3, 0.1], ecos: &[(0.017, 0.6), (0.041, 0.45), (0.083, 0.3)], ruido: 0.05, volume: 0.06, semente: 22 };

/// O maior erro (ms) do acerto, do princípio ao fim do que têm em comum.
fn erro(c: &Acerto, inicio_s: f64, relogio: f64, dura_s: f64) -> f64 {
    [0.0, dura_s * 1000.0].iter().map(|x| (c.inicio_ms + x * c.relogio - inicio_s * 1000.0 - x * relogio).abs()).fold(0.0, f64::max)
}

#[test]
fn acerta_dois_microfones_diferentes_que_comecaram_em_alturas_diferentes() {
    let aula = Aula::nova(100.0, 1);
    let a = Pista::nova(aula.gravar(0.0, 90.0, 1.0, &LAPELA));
    for inicio in [7.313, -5.0, 60.0] {
        let b = Pista::nova(aula.gravar(inicio + 6.0, 30.0, 1.0, &LONGE));
        let c = acertar(&a, &b).unwrap_or_else(|| panic!("não acertou {inicio}"));
        // O microfone de longe ouve com o eco dele: até uns milissegundos é do sítio onde está.
        assert!(erro(&c, inicio + 6.0, 1.0, 30.0) < 5.0, "{inicio}: {c:?}");
        let ao_contrario = acertar(&b, &a).unwrap();
        assert!((ao_contrario.inicio_ms + c.inicio_ms).abs() < 5.0);
    }
}

#[test]
fn o_relogio_desviado_mede_se() {
    let aula = Aula::nova(260.0, 2);
    let a = Pista::nova(aula.gravar(0.0, 250.0, 1.0, &LAPELA));
    for relogio in [1.00005, 0.9998] {
        let b = Pista::nova(aula.gravar(4.0, 230.0, relogio, &LONGE));
        let c = acertar(&a, &b).expect("não acertou");
        assert!(erro(&c, 4.0, relogio, 230.0) < 5.0, "{relogio}: {c:?}");
    }
}

#[test]
fn aulas_diferentes_ou_so_ruido_nao_se_acertam() {
    let a = Pista::nova(Aula::nova(70.0, 3).gravar(0.0, 60.0, 1.0, &LAPELA));
    for semente in 4..9 {
        let b = Pista::nova(Aula::nova(70.0, semente).gravar(0.0, 60.0, 1.0, &LAPELA));
        assert_eq!(acertar(&a, &b), None, "{semente}");
    }
    let mut r = Acaso(5);
    let ruido = Pista::nova((0..60 * TAXA).map(|_| (r.um() - 0.5) as f32 * 0.1).collect());
    let mudo = Pista::nova(vec![0.0; 60 * TAXA]);
    assert_eq!((acertar(&a, &ruido), acertar(&a, &mudo), acertar(&mudo, &mudo)), (None, None, None));
}

#[test]
fn o_microfone_de_perto_e_o_mais_limpo() {
    let aula = Aula::nova(40.0, 6);
    let (perto, longe) = (Pista::nova(aula.gravar(0.0, 40.0, 1.0, &LAPELA)), Pista::nova(aula.gravar(0.0, 40.0, 1.0, &LONGE)));
    assert!(perto.limpeza_db() > longe.limpeza_db() + 5.0);
}

/// Uma aula inteira: 90 minutos, com a câmara a desviar-se 60 partes por milhão (324 ms no fim). Demora; corre-se à mão:
/// `cargo test --release --lib aula_inteira -- --ignored --nocapture`.
#[test]
#[ignore]
fn aula_inteira_de_90_minutos() {
    let aula = Aula::nova(5_460.0, 9);
    let t = std::time::Instant::now();
    let (a, b) = (Pista::nova(aula.gravar(0.0, 5_400.0, 1.0, &LAPELA)), Pista::nova(aula.gravar(37.4, 5_340.0, 1.00006, &LONGE)));
    eprintln!("som feito em {:?}", t.elapsed());
    let t = std::time::Instant::now();
    let c = acertar(&a, &b).unwrap();
    eprintln!("acertado em {:?}: {c:?}; erro {:.2} ms", t.elapsed(), erro(&c, 37.4, 1.00006, 5_340.0));
    assert!(erro(&c, 37.4, 1.00006, 5_340.0) < 10.0);
}
