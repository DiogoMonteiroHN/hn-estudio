//! As partes de uma música: o volume de cada compasso, onde ela se cala, onde entra com força e onde acaba a sério. Só contas, sem ficheiros; os tempos
//! são os das amostras que recebe. Quem escolhe o que fazer com isto é `entrada.rs`.
//!
//! - **Pausa:** um bocado muito abaixo do volume da música, mais comprido do que o espaço entre duas batidas.
//! - **Entrada:** uma batida em que a música cresce muito mais do que costuma crescer de compasso para compasso: volta de uma pausa,
//!   ou passa de uma parte calma para a cheia.
//! - **Remate:** o último golpe, dado com força, com a música a apagar-se sozinha a seguir. Uma que desaparece devagar ou que corta a meio
//!   não o tem. Medido em 28 músicas inteiras: apanha 18 dos 20 finais a sério (nos outros dois os toques são tão soltos que não se
//!   distinguem), e nenhum nas 8 que desaparecem ou cortam.

use super::batidas::{ataques, Batidas};
use crate::projecto::ritmo::{Compasso, Entrada, Remate};

/// De quanto em quanto se olha para o volume, e em que janela.
const PASSO_S: f64 = 0.01;
/// Abaixo do volume alto da música: aqui já se ouve como silêncio.
const PAUSA_DB: f64 = 15.0;
const PAUSA_MINIMA_S: f64 = 0.35;
/// Quanto tem de crescer a mais do que o costume para se sentir como uma entrada, e o que já não conta a mais.
const ENTRADA_DB: f64 = 6.0;
const ENTRADA_MAXIMA_DB: f64 = 24.0;
/// O que se ouve logo antes de uma batida já pode ser o ataque dela.
const FOLGA_S: f64 = 0.03;
const FIM_DA_BATIDA_S: f64 = 0.4;
/// Uma entrada a menos disto de uma batida é essa batida.
const NA_BATIDA_S: f64 = 0.12;
const MUDO_DB: f64 = -90.0;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Partes {
    pub compassos: Vec<Compasso>,
    pub pausas_ms: Vec<[i64; 2]>,
    pub entradas: Vec<Entrada>,
    pub remate: Option<Remate>,
}

/// O volume (dBFS) entre dois instantes, sem voltar a somar as amostras.
struct Volume {
    soma: Vec<f64>,
    por_s: f64,
}
impl Volume {
    fn novo(x: &[f32], taxa: f64) -> Self {
        let bloco = (taxa * PASSO_S).round().max(1.0) as usize;
        let mut soma = vec![0.0];
        for c in x.chunks(bloco) {
            soma.push(soma[soma.len() - 1] + c.iter().map(|a| f64::from(*a).powi(2)).sum::<f64>() / c.len() as f64);
        }
        Volume { soma, por_s: taxa / bloco as f64 }
    }
    fn fim_s(&self) -> f64 {
        (self.soma.len() - 1) as f64 / self.por_s
    }
    fn db(&self, de: f64, ate: f64) -> f64 {
        let k = |s: f64| ((s * self.por_s).round().max(0.0) as usize).min(self.soma.len() - 1);
        let (a, b) = (k(de), k(ate));
        if b <= a {
            return MUDO_DB;
        }
        (10.0 * ((self.soma[b] - self.soma[a]) / (b - a) as f64).max(1e-9).log10()).max(MUDO_DB)
    }
}

fn a_meio(mut v: Vec<f64>, parte: f64) -> f64 {
    v.sort_by(f64::total_cmp);
    v.get(((v.len().max(1) - 1) as f64 * parte).round() as usize).copied().unwrap_or(MUDO_DB)
}

/// O final só se procura aqui.
const NO_FIM_S: f64 = 30.0;
/// Abaixo do volume alto: aqui a música já se apagou; e o que ainda se ouve no fim do ficheiro quando ela é cortada a meio.
const APAGADA_DB: f64 = 35.0;
const CORTADA_DB: f64 = 20.0;
/// O golpe e o que vem antes dele têm de estar perto do volume alto: numa música que vai desaparecendo, já não estão.
const NO_ALTO_DB: f64 = 6.0;
/// Em parte da força dos golpes fortes: o que conta como último golpe, e o que ainda se dá por outro a seguir a ele.
const GOLPE: f64 = 0.5;
/// Com golpes mais fracos do que isto, a música é só ambiente.
const GOLPE_MINIMO: f64 = 0.08;
const GOLPINHO: f64 = 0.35;
/// Um toque leve logo a seguir ainda é do mesmo final.
const MESMO_FINAL_S: f64 = 0.7;
const CAUDA_S: std::ops::RangeInclusive<f64> = 0.15..=8.0;

fn remate(x: &[f32], taxa: u32, v: &Volume, alto: f64, batidas: Option<&Batidas>) -> Option<Remate> {
    let fim = v.fim_s();
    if v.db(fim - 0.15, fim) > alto - CORTADA_DB {
        return None;
    }
    let de = (fim - NO_FIM_S).max(0.0);
    let apaga = (0..((fim - de) / 0.02) as usize).map(|k| fim - k as f64 * 0.02).find(|t| v.db(t - 0.05, *t) > alto - APAGADA_DB)?;
    let golpes: Vec<(f64, f64)> = ataques(&x[(de * f64::from(taxa)) as usize..]).into_iter().map(|(t, f)| (t + de, f)).filter(|g| g.0 < apaga).collect();
    let forte = a_meio(golpes.iter().filter(|g| g.0 > apaga - 20.0).map(|g| g.1).collect(), 0.8);
    if forte < GOLPE_MINIMO {
        return None;
    }
    let (t, _) = *golpes.iter().rev().find(|g| g.1 >= forte * GOLPE)?;
    let (ainda, _) = *golpes.iter().rev().find(|g| g.1 >= forte * GOLPINHO)?;
    let no_golpe = [0.0, 0.03, 0.06, 0.1].map(|d| v.db(t + d, t + d + 0.1)).into_iter().fold(MUDO_DB, f64::max);
    if ainda - t > MESMO_FINAL_S || !CAUDA_S.contains(&(apaga - t)) || no_golpe.min(v.db(t - 8.0, t)) < alto - NO_ALTO_DB {
        return None;
    }
    // Se foi numa batida, é a batida que conta: é a ela que os cortes estão acertados.
    let na_batida = batidas.and_then(|b| b.batidas.iter().copied().min_by(|a, b| (a - t).abs().total_cmp(&(b - t).abs()))).filter(|b| (b - t).abs() <= 0.06);
    let ms = |s: f64| (s * 1000.0).round() as i64;
    Some(Remate { ms: ms(na_batida.unwrap_or(t)), cauda_ms: ms(apaga - t) })
}

/// `x` = as amostras em mono, a `taxa` por segundo. Sem batidas, as entradas ficam onde o som volta.
pub fn medir(x: &[f32], taxa: u32, batidas: Option<&Batidas>) -> Partes {
    let v = Volume::novo(x, f64::from(taxa));
    let fim = v.fim_s();
    if fim < 1.0 {
        return Partes::default();
    }
    let ms = |s: f64| (s * 1000.0).round() as i64;
    let instantes = |passo: f64| (0..(fim / passo) as usize).map(move |k| k as f64 * passo);
    // O volume alto desta música: o que ela passa um décimo do tempo a tocar.
    let alto = a_meio(instantes(0.1).map(|t| v.db(t, t + 0.4)).filter(|d| *d > MUDO_DB).collect(), 0.9);
    let batida = batidas.map_or(0.5, |b| 60.0 / b.bpm);
    let fortes: Vec<f64> = batidas.map(|b| b.fortes.iter().map(|i| b.batidas[*i]).collect()).unwrap_or_default();
    let compasso = batidas.map_or(2.0, |b| batida * b.compasso as f64);

    let compassos = fortes.iter().map(|t| Compasso { ms: ms(*t), db: (v.db(*t, (*t + compasso).min(fim)) * 10.0).round() as f32 / 10.0 }).collect();

    // Os bocados calados. Entre duas pancadas de uma música com pouca coisa também há silêncio: isso não é uma pausa.
    let minima = PAUSA_MINIMA_S.max(batida * 0.8);
    let mut pausas: Vec<(f64, f64)> = Vec::new();
    for t in instantes(PASSO_S).filter(|t| v.db(*t, *t + 0.05) < alto - PAUSA_DB) {
        match pausas.last_mut() {
            Some(p) if t - p.1 <= 0.08 => p.1 = t + PASSO_S,
            _ => pausas.push((t, t + PASSO_S)),
        }
    }
    pausas.retain(|p| p.1 - p.0 >= minima);
    if pausas.iter().map(|p| p.1 - p.0).sum::<f64>() > fim * 0.4 {
        pausas.clear(); // cala-se tantas vezes que é o feitio dela
    }

    // Quanto cresce em `t`: o que vem a seguir contra o que se ouvia mesmo antes. Tem de crescer já neste compasso e continuar no outro:
    // senão o compasso antes da entrada também contava, e uma pancada solta também. «Antes» é a última batida, e também só o fim dela:
    // numa música que se suspende com uma pancada lá pelo meio, é aí que se dá pela falta do resto.
    let depois = |t: f64| v.db(t, t + compasso).min(v.db(t, t + 2.0 * compasso));
    let cresce = |t: f64, janela: f64| depois(t) - v.db(t - FOLGA_S - janela, t - FOLGA_S).min(v.db(t - compasso, t - FOLGA_S));
    let olhar = [batida.max(FIM_DA_BATIDA_S), FIM_DA_BATIDA_S].map(|janela| {
        (janela, a_meio(fortes.iter().filter(|t| **t > compasso).map(|t| cresce(*t, janela)).collect(), 0.5).max(0.0))
    });
    let forca = |t: f64| {
        let sobe = olhar.iter().map(|(janela, costume)| cresce(t, *janela) - costume).fold(f64::NEG_INFINITY, f64::max);
        sobe.min(ENTRADA_MAXIMA_DB) + (depois(t) - alto).min(0.0)
    };
    // Onde pode haver uma: nas batidas fortes, e onde a música volta de uma pausa (na batida mais perto, se a houver).
    let volta = pausas.iter().filter(|p| p.1 < fim - 0.5).map(|p| {
        let perto = |v: &mut dyn Iterator<Item = f64>| v.filter(|b| (b - p.1).abs() <= NA_BATIDA_S).min_by(|a, b| (a - p.1).abs().total_cmp(&(b - p.1).abs()));
        perto(&mut fortes.iter().copied()).or_else(|| perto(&mut batidas.iter().flat_map(|b| b.batidas.iter().copied()))).unwrap_or(p.1 + 0.02)
    });
    let mut subidas: Vec<(f64, f64)> = fortes.iter().copied().chain(volta).filter(|t| *t > 0.3).map(|t| (t, forca(t))).filter(|x| x.1 >= ENTRADA_DB).collect();
    // De cada subida fica a melhor: o compasso ao lado também a apanha.
    subidas.sort_by(|a, b| b.1.total_cmp(&a.1));
    let mut entradas: Vec<Entrada> = Vec::new();
    for (t, f) in subidas {
        if entradas.iter().all(|e| (e.ms - ms(t)).abs() as f64 > compasso * 1000.0 * 0.9) {
            entradas.push(Entrada { ms: ms(t), forca: (f * 10.0).round() as f32 / 10.0 });
        }
    }
    entradas.sort_by_key(|e| e.ms);
    Partes { compassos, pausas_ms: pausas.iter().map(|p| [ms(p.0), ms(p.1)]).collect(), entradas, remate: remate(x, taxa, &v, alto, batidas) }
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::ritmo::batidas::{contar, TAXA};

    /// 120 por minuto: bombo em todas as batidas, mais forte na primeira do compasso, com uma cama por baixo. `volume(t)` manda em tudo.
    fn musica(segundos: f64, volume: impl Fn(f64) -> f64) -> Vec<f32> {
        (0..(segundos * f64::from(TAXA)) as usize)
            .map(|i| {
                let t = i as f64 / f64::from(TAXA);
                let (b, k) = (t % 0.5, (t / 0.5) as usize);
                let bombo = (std::f64::consts::TAU * 65.0 * b).sin() * (-b * 14.0).exp() * if k.is_multiple_of(4) { 0.6 } else { 0.35 };
                let acorde = [220.0, 262.0, 196.0, 247.0][(k / 4) % 4];
                let cama = 0.1 * (std::f64::consts::TAU * acorde * t).sin();
                ((bombo + cama) * volume(t)) as f32
            })
            .collect()
    }
    fn partes(x: &[f32]) -> Partes {
        let b = contar(x);
        assert!(b.is_some(), "a música de teste tem batida");
        medir(x, TAXA, b.as_ref())
    }

    #[test]
    fn a_pausa_e_a_volta_com_forca_ficam_marcadas_na_batida() {
        // Cala-se dos 9 aos 10 s e volta na batida forte dos 10 s.
        let p = partes(&musica(24.0, |t| if (9.0..10.0).contains(&t) { 0.01 } else { 1.0 }));
        assert_eq!(p.pausas_ms.len(), 1, "{p:?}");
        assert!((p.pausas_ms[0][0] - 9000).abs() < 150 && (p.pausas_ms[0][1] - 10_000).abs() < 60, "{:?}", p.pausas_ms);
        assert_eq!(p.entradas.len(), 1, "{:?}", p.entradas);
        assert!((p.entradas[0].ms - 10_000).abs() <= 15 && p.entradas[0].forca > 12.0, "{:?}", p.entradas);
    }

    #[test]
    fn a_parte_cheia_depois_da_calma_e_uma_entrada_e_uma_musica_sempre_igual_nao_tem_nenhuma() {
        let p = partes(&musica(24.0, |t| if t < 12.0 { 0.25 } else { 1.0 }));
        assert!(p.pausas_ms.is_empty(), "calma não é calada: {:?}", p.pausas_ms);
        assert_eq!(p.entradas.iter().map(|e| (e.ms + 100) / 1000).collect::<Vec<_>>(), [12], "{:?}", p.entradas);
        // O volume de cada compasso: doze decibéis de diferença entre as duas partes.
        let media = |de: i64, ate: i64| { let v: Vec<f32> = p.compassos.iter().filter(|c| c.ms >= de && c.ms < ate).map(|c| c.db).collect(); v.iter().sum::<f32>() / v.len() as f32 };
        assert!((media(13_000, 20_000) - media(1000, 9000) - 12.0).abs() < 1.0, "{:?}", p.compassos);
        let igual = partes(&musica(24.0, |_| 1.0));
        assert!(igual.pausas_ms.is_empty() && igual.entradas.is_empty(), "{igual:?}");
        assert!(igual.compassos.len() >= 11);
    }

    /// Uma música que se suspende sem se calar: no compasso antes da entrada só fica uma pancada, a meio.
    #[test]
    fn uma_suspensao_com_uma_pancada_la_no_meio_tambem_acaba_numa_entrada() {
        let p = partes(&musica(24.0, |t| if (14.0..16.0).contains(&t) && !(15.0..15.2).contains(&t) { 0.1 } else { 1.0 }));
        assert_eq!(p.entradas.iter().map(|e| (e.ms + 100) / 1000).collect::<Vec<_>>(), [16], "{:?}", p.entradas);
    }

    #[test]
    fn da_entrada_mais_forte_a_menos_forte() {
        // Volta aos 8 s para o volume de antes, e aos 16 s para o dobro.
        let p = partes(&musica(26.0, |t| match t { t if (7.0..8.0).contains(&t) || (15.0..16.0).contains(&t) => 0.01, t if t < 16.0 => 0.45, _ => 1.0 }));
        assert_eq!(p.entradas.iter().map(|e| (e.ms + 100) / 1000).collect::<Vec<_>>(), [8, 16], "{:?}", p.entradas);
        assert!(p.entradas[1].forca > p.entradas[0].forca + 3.0, "{:?}", p.entradas);
    }

    /// O último golpe aos 20 s, e a cama apaga-se em dois segundos.
    #[test]
    fn o_ultimo_golpe_e_o_final_e_uma_que_desaparece_ou_corta_a_meio_nao_o_tem() {
        let mut x = musica(26.0, |_| 1.0);
        for (i, a) in x.iter_mut().enumerate() {
            let t = i as f64 / f64::from(TAXA);
            if t > 20.45 {
                *a = (0.1 * (std::f64::consts::TAU * 220.0 * t).sin() * (-(t - 20.45) * 2.0).exp()) as f32;
            }
        }
        let r = partes(&x).remate.expect("acaba a sério");
        assert!((r.ms - 20_000).abs() <= 20 && (500..3000).contains(&r.cauda_ms), "{r:?}");
        assert_eq!(partes(&musica(26.0, |_| 1.0)).remate, None, "corta a meio");
        assert_eq!(partes(&musica(30.0, |t| if t < 18.0 { 1.0 } else { (-(t - 18.0) * 0.45).exp() })).remate, None, "desaparece devagar");
    }

    /// Com músicas a sério, numa pasta em `HN_MUSICAS`.
    #[test]
    #[ignore = "é uma medida"]
    fn mede_os_finais() {
        let pasta = std::env::var("HN_MUSICAS").unwrap();
        let mut v: Vec<_> = std::fs::read_dir(pasta).unwrap().map(|f| f.unwrap().path()).collect();
        v.sort();
        std::thread::scope(|s| {
            for parte in v.chunks(v.len().div_ceil(4)) {
                s.spawn(move || for f in parte {
                    let r = medir(&crate::ritmo::amostras(f).unwrap(), TAXA, None).remate;
                    println!("{:<34} {r:?}", f.file_name().unwrap().to_string_lossy());
                });
            }
        });
    }

    #[test]
    fn sem_batida_as_pausas_contam_na_mesma_e_o_silencio_nao_rebenta() {
        let taxa = f64::from(TAXA);
        let x: Vec<f32> = (0..(12.0 * taxa) as usize).map(|i| { let t = i as f64 / taxa; if (5.0..6.5).contains(&t) { 0.0 } else { (0.3 * (std::f64::consts::TAU * 200.0 * t).sin()) as f32 } }).collect();
        let p = medir(&x, TAXA, None);
        assert_eq!((p.compassos.len(), p.pausas_ms.len(), p.entradas.len()), (0, 1, 1), "{p:?}");
        assert!((p.entradas[0].ms - 6500).abs() < 60);
        assert_eq!(medir(&vec![0.0; TAXA as usize * 6], TAXA, None).entradas, []);
        assert_eq!(medir(&[], TAXA, None), Partes::default());
    }
}
