//! Músicas geradas aqui, com a batida conhecida ao milésimo. Nenhum som real entra no repositório.
use super::*;

const T: f64 = TAXA as f64;

/// Ruído com semente (sempre o mesmo).
struct Dado(u64);
impl Dado {
    fn novo(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as f64 / (1u64 << 53) as f64 * 2.0 - 1.0
    }
}

struct Banda {
    x: Vec<f64>,
    d: Dado,
}
impl Banda {
    fn nova(segundos: f64, semente: u64) -> Self {
        Banda { x: vec![0.0; (segundos * T) as usize], d: Dado(semente) }
    }
    fn por(&mut self, t: f64, dura: f64, mut som: impl FnMut(f64, &mut Dado) -> f64) {
        let i0 = (t * T).round() as usize;
        for i in 0..(dura * T) as usize {
            let v = som(i as f64 / T, &mut self.d);
            if let Some(a) = self.x.get_mut(i0 + i) {
                *a += v;
            }
        }
    }
    fn bombo(&mut self, t: f64, v: f64) {
        let mut fase = 0.0;
        self.por(t, 0.35, |s, _| {
            fase += std::f64::consts::TAU * (48.0 + 110.0 * (-s * 40.0).exp()) / T;
            v * fase.sin() * (-s * 9.0).exp()
        });
    }
    fn tarola(&mut self, t: f64, v: f64) {
        self.por(t, 0.2, |s, d| v * (0.7 * d.novo() * (-s * 22.0).exp() + 0.5 * (s * 190.0 * std::f64::consts::TAU).sin() * (-s * 28.0).exp()));
    }
    /// Prato: só agudos (diferença do ruído).
    fn prato(&mut self, t: f64, v: f64, queda: f64) {
        let mut antes = 0.0;
        self.por(t, 0.3, |s, d| {
            let r = d.novo();
            let a = r - antes;
            antes = r;
            v * a * (-s * queda).exp()
        });
    }
    fn nota(&mut self, t: f64, dura: f64, midi: f64, v: f64, ataque: f64) {
        let f = 440.0 * 2f64.powf((midi - 69.0) / 12.0);
        self.por(t, dura, |s, _| {
            let env = (s / ataque).min(1.0) * ((dura - s) / 0.03).clamp(0.0, 1.0) * (-s * 1.2).exp();
            v * env * (1..=4).map(|h| (std::f64::consts::TAU * f * f64::from(h) * s).sin() / f64::from(h * h)).sum::<f64>()
        });
    }
    fn acorde(&mut self, t: f64, dura: f64, raiz: f64, v: f64, ataque: f64) {
        for i in [0.0, 4.0, 7.0] {
            self.nota(t, dura, raiz + i, v / 3.0, ataque);
        }
    }
    /// Masteriza (satura um pouco) e devolve amostras.
    fn pronta(self) -> Vec<f32> {
        self.x.iter().map(|a| (a * 1.2).tanh() as f32 * 0.8).collect()
    }
}

/// Batidas em tempos certos, a partir de `inicio`.
fn certas(inicio: f64, bpm: f64, segundos: f64) -> Vec<f64> {
    (0..).map(|i| inicio + 60.0 / bpm * f64::from(i)).take_while(|t| *t < segundos - 0.1).collect()
}

const RAIZES: [f64; 4] = [57.0, 53.0, 60.0, 55.0];

/// Uma música a partir das batidas verdadeiras. `compasso` = 4 ou 3.
fn musica(tipo: &str, b: &[f64], compasso: usize, segundos: f64, semente: u64) -> Vec<f32> {
    let mut m = Banda::nova(segundos, semente);
    for (i, w) in b.windows(2).enumerate() {
        let (t, p) = (w[0], w[1] - w[0]);
        let (no, barra) = (i % compasso, i / compasso);
        let raiz = RAIZES[barra % 4];
        match tipo {
            "pop" => {
                if no % 2 == 0 { m.bombo(t, 0.8) } else { m.tarola(t, 0.6) }
                m.prato(t, 0.12, 40.0);
                m.prato(t + p / 2.0, 0.12, 40.0);
                if no == 0 { m.acorde(t, p * 3.8, raiz, 0.5, 0.01) }
                m.nota(t, p * 0.9, raiz - 24.0, 0.35, 0.01);
            }
            // Bombo em todas as batidas, prato aberto MUITO forte no contratempo: o que enganou a maquete.
            "prato no contratempo" => {
                m.bombo(t, 0.6);
                if no % 2 == 1 { m.tarola(t, 0.3) }
                m.prato(t + p / 2.0, 0.6, 14.0);
                if no == 0 { m.acorde(t, p * 3.8, raiz, 0.35, 0.02) }
            }
            // Baixo só no contratempo, à maneira do house.
            "baixo no contratempo" => {
                m.bombo(t, 0.8);
                if no % 2 == 1 { m.tarola(t, 0.35) }
                m.prato(t + p / 2.0, 0.25, 25.0);
                m.nota(t + p / 2.0, p * 0.45, raiz - 24.0, 0.5, 0.005);
                if no == 0 { m.acorde(t, p * 3.8, raiz, 0.3, 0.02) }
            }
            // Acordes curtos no contratempo (reggae), bombo só na 1.ª e na 3.ª.
            "acordes no contratempo" => {
                if no % 2 == 0 { m.bombo(t, 0.8) } else { m.tarola(t, 0.4) }
                m.acorde(t + p / 2.0, p * 0.25, raiz + 12.0, 0.7, 0.004);
                m.nota(t, p * 0.9, raiz - 24.0, 0.4, 0.01);
            }
            "valsa" => {
                if no == 0 { m.bombo(t, 0.7) } else { m.prato(t, 0.2, 30.0) }
                if no == 0 { m.nota(t, p * 0.9, raiz - 24.0, 0.5, 0.01) } else { m.acorde(t, p * 0.6, raiz, 0.4, 0.008) }
            }
            // Sem bateria: piano, com o acorde na 1.ª e notas soltas nas outras.
            "piano" => {
                if no == 0 { m.acorde(t, p * 3.5, raiz, 0.7, 0.004); m.nota(t, p * 3.5, raiz - 12.0, 0.4, 0.004) }
                else { m.nota(t, p * 0.9, raiz + [0.0, 7.0, 12.0, 16.0][no], 0.35, 0.004) }
                if no == 1 { m.nota(t + p / 2.0, p * 0.4, raiz + 4.0, 0.25, 0.004) }
            }
            // Bombo fora do sítio (1, 2½, 3½), à maneira do hip-hop.
            "sincopado" => {
                match no {
                    0 => { m.bombo(t, 0.8); m.acorde(t, p * 3.8, raiz, 0.4, 0.01) }
                    1 => { m.tarola(t, 0.6); m.bombo(t + p / 2.0, 0.6) }
                    2 => m.bombo(t + p / 2.0, 0.7),
                    _ => m.tarola(t, 0.6),
                }
                m.prato(t, 0.15, 40.0);
                m.prato(t + p / 2.0, 0.15, 40.0);
            }
            // Entra sem bateria e pára a meio: aí as batidas têm de continuar no sítio.
            "com paragens" => {
                if i >= 16 && !(36..48).contains(&i) {
                    if no % 2 == 0 { m.bombo(t, 0.8) } else { m.tarola(t, 0.6) }
                    m.prato(t + p / 2.0, 0.15, 40.0);
                }
                if no == 0 { m.acorde(t, p * 3.8, raiz, 0.5, 0.05) }
            }
            _ => unreachable!(),
        }
    }
    m.pronta()
}

struct Resultado {
    maximo_ms: f64,
    medio_ms: f64,
    /// Batidas verdadeiras (sem a primeira nem as duas últimas) sem nenhuma contada a menos de 70 ms.
    falhadas: usize,
    /// Contadas que não estão em nenhuma verdadeira.
    a_mais: usize,
    fortes_certas: f64,
}

fn comparar(r: &Batidas, verdade: &[f64], compasso: usize) -> Resultado {
    let perto = |v: &[f64], t: f64| v.iter().map(|x| x - t).min_by(|a, b| a.abs().total_cmp(&b.abs())).unwrap_or(f64::MAX);
    let miolo = &verdade[1..verdade.len() - 2];
    let erros: Vec<f64> = miolo.iter().map(|t| perto(&r.batidas, *t).abs() * 1000.0).collect();
    let bons: Vec<f64> = erros.iter().copied().filter(|e| *e < 70.0).collect();
    let fortes: Vec<f64> = verdade.iter().step_by(compasso).copied().collect();
    let contadas: Vec<f64> = r.fortes.iter().map(|i| r.batidas[*i]).filter(|t| *t < verdade[verdade.len() - 2] && *t > verdade[0] - 0.05).collect();
    Resultado {
        maximo_ms: bons.iter().copied().fold(0.0, f64::max),
        medio_ms: media(bons.iter().copied()),
        falhadas: erros.len() - bons.len(),
        a_mais: r.batidas.iter().filter(|t| **t > miolo[0] - 0.07 && **t < miolo[miolo.len() - 1] + 0.07 && perto(verdade, **t).abs() > 0.07).count(),
        fortes_certas: contadas.iter().filter(|t| perto(&fortes, **t).abs() < 0.07).count() as f64 / contadas.len().max(1) as f64,
    }
}

/// (nome, tipo, batidas por minuto, batidas por compasso, segundos até à primeira)
const CASOS: [(&str, &str, f64, usize, f64); 14] = [
    ("lenta", "pop", 72.0, 4, 0.0),
    ("média", "pop", 104.0, 4, 0.63),
    ("rápida", "pop", 150.0, 4, 1.217),
    ("prato no contratempo, 124", "prato no contratempo", 124.0, 4, 0.4),
    ("prato no contratempo, 140", "prato no contratempo", 140.0, 4, 0.111),
    ("baixo no contratempo, 122", "baixo no contratempo", 122.0, 4, 0.25),
    ("acordes no contratempo, 78", "acordes no contratempo", 78.0, 4, 0.9),
    ("acordes no contratempo, 96", "acordes no contratempo", 96.0, 4, 0.0),
    ("valsa", "valsa", 126.0, 3, 0.3),
    ("piano sem bateria", "piano", 90.0, 4, 0.5),
    ("andamento com casas decimais", "pop", 97.37, 4, 0.2),
    ("bombo fora do sítio", "sincopado", 92.0, 4, 0.35),
    ("com paragens de bateria", "com paragens", 110.0, 4, 0.8),
    ("pop a 118", "pop", 118.0, 4, 2.1),
];

/// `cargo test batidas -- --nocapture` escreve a tabela que está em `docs/batidas-medicao.md`.
#[test]
fn acerta_nas_musicas_geradas() {
    let mut mas = Vec::new();
    let fios = CASOS.map(|(nome, tipo, bpm, compasso, inicio)| std::thread::spawn(move || {
        let b = certas(inicio, bpm, 40.0);
        let r = contar(&musica(tipo, &b, compasso, 40.0, 7)).unwrap_or_else(|| panic!("{nome}: sem batidas"));
        let x = comparar(&r, &b, compasso);
        (nome, bpm, compasso, r, x)
    }));
    for f in fios {
        let (nome, bpm, compasso, r, x) = f.join().unwrap();
        eprintln!(
            "| {nome} | {bpm} | {:.2} | {:.1} | {:.1} | {} | {} | {:.0} % |",
            r.bpm, x.medio_ms, x.maximo_ms, x.falhadas, x.a_mais, x.fortes_certas * 100.0
        );
        if x.maximo_ms > 10.0 || x.falhadas + x.a_mais > 0 || x.fortes_certas < 1.0 || !r.certo || r.compasso != compasso {
            mas.push(format!("{nome}: {r:.2?}").chars().take(200).collect::<String>());
        }
    }
    assert!(mas.is_empty(), "{mas:#?}");
}

/// Conta ao contrário do que o músico contaria (o dobro ou a metade) abaixo de ~72 e acima de ~150 por minuto: não há
/// verdade única aí, e o ecrã tem «Metade» e «Dobro». O que nunca pode acontecer é uma batida fora do sítio.
#[test]
#[ignore = "varrimento: demora; corre-se à mão ao mexer na contagem"]
fn varrimento() {
    let tipos = ["pop", "prato no contratempo", "baixo no contratempo", "acordes no contratempo", "sincopado", "valsa", "piano"];
    for tipo in tipos {
        let compasso = if tipo == "valsa" { 3 } else { 4 };
        let fios: Vec<_> = (0..4u64).map(|f| std::thread::spawn(move || {
            let mut linhas = Vec::new();
            for k in (f..24).step_by(4) {
                let bpm = 66.0 + 4.31 * k as f64;
                let b = certas(0.05 + 0.137 * k as f64, bpm, 30.0);
                let r = contar(&musica(tipo, &b, compasso, 30.0, 11 + k));
                let meias: Vec<f64> = b.windows(2).flat_map(|w| [w[0], (w[0] + w[1]) / 2.0]).collect();
                let pior = r.iter().flat_map(|r| &r.batidas).filter(|t| **t < meias[meias.len() - 1])
                    .map(|t| meias.iter().map(|m| (m - t).abs()).fold(f64::MAX, f64::min) * 1000.0).fold(0.0, f64::max);
                linhas.push((k, bpm, r.map(|r| { let x = comparar(&r, &b, compasso); (r.bpm, x.medio_ms, x.maximo_ms, x.falhadas, x.a_mais, x.fortes_certas, r.certo) }), pior));
            }
            linhas
        })).collect();
        let mut v: Vec<_> = fios.into_iter().flat_map(|f| f.join().unwrap()).collect();
        v.sort_by_key(|x| x.0);
        let boas = v.iter().filter(|x| matches!(x.2, Some((_, _, m, 0, 0, _, _)) if m < 10.0)).count();
        let fortes = v.iter().filter(|x| matches!(x.2, Some((_, _, _, 0, 0, f, _)) if f == 1.0)).count();
        eprintln!("{tipo}: batidas certas {boas}/{}, fortes certas {fortes}", v.len());
        // Fora disso só se aceita contar o dobro ou a metade (ou um terço, na valsa): cada batida contada está à mesma
        // em cima de uma batida ou de meia batida.
        assert!(v.iter().all(|x| x.3 < 10.0), "{tipo}: {v:.2?}");
        for (_, bpm, r, _) in v.iter().filter(|x| !matches!(x.2, Some((_, _, m, 0, 0, f, _)) if m < 10.0 && f == 1.0)) {
            eprintln!("   {bpm:.1}: {r:.2?}");
        }
    }
}

/// Batidas de gente: cada uma foge um pouco e o andamento ondula ou acelera.
fn humanas(inicio: f64, bpm: impl Fn(f64) -> f64, tremor_s: f64, segundos: f64) -> Vec<f64> {
    let (mut t, mut d, mut v) = (inicio, Dado(99), Vec::new());
    while t < segundos - 0.1 {
        v.push((t + d.novo() * tremor_s).max(0.0));
        t += 60.0 / bpm(t);
    }
    v
}

#[test]
fn segue_um_andamento_que_varia() {
    for (nome, b) in [
        ("banda ao vivo", humanas(0.4, |t| 100.0 + 3.0 * (t / 6.0).sin(), 0.008, 40.0)),
        ("acelera de 90 para 110", humanas(0.4, |t| 90.0 + 0.5 * t, 0.0, 40.0)),
        ("certo mas tremido", humanas(0.4, |_| 112.0, 0.012, 40.0)),
    ] {
        let r = contar(&musica("pop", &b, 4, 40.0, 3)).unwrap();
        let x = comparar(&r, &b, 4);
        eprintln!("| {nome} | — | {:.2} | {:.1} | {:.1} | {} | {} | {:.0} % | {}", r.bpm, x.medio_ms, x.maximo_ms, x.falhadas, x.a_mais, x.fortes_certas * 100.0, r.certo);
        assert!(x.maximo_ms < 35.0 && x.falhadas + x.a_mais == 0, "{nome}");
    }
}

#[test]
fn sem_batida_nao_inventa() {
    let mut d = Dado(5);
    let ruido: Vec<f32> = (0..20 * TAXA).map(|_| d.novo() as f32 * 0.3).collect();
    // «Fala»: sílabas com durações e pausas ao acaso.
    let mut m = Banda::nova(20.0, 8);
    let mut t = 0.2;
    while t < 19.0 {
        let (dura, pausa) = (0.12 + 0.1 * (m.d.novo() + 1.0), 0.04 + 0.2 * (m.d.novo() + 1.0).powi(2));
        let nota = 52.0 + 4.0 * m.d.novo();
        m.nota(t, dura, nota, 0.5, 0.02);
        t += dura + pausa;
    }
    let mut ambiente = Banda::nova(20.0, 8);
    ambiente.acorde(0.0, 20.0, 57.0, 0.6, 3.0);
    for (nome, x) in [("silêncio", vec![0.0f32; 20 * TAXA as usize]), ("ruído", ruido), ("fala", m.pronta()), ("ambiente", ambiente.pronta())] {
        let r = contar(&x);
        eprintln!("{nome}: {:?}", r.as_ref().map(|r| (r.bpm, r.confianca)));
        assert!(r.is_none(), "{nome}");
    }
    assert!(contar(&vec![0.1; 3 * TAXA as usize]).is_none(), "curto demais");
}
