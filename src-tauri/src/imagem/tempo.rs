//! Velocidade dentro de um plano: abrandar um gesto ou acelerar uma espera, com a passagem de uma velocidade à outra suave.
//!
//! O plano dura o mesmo e começa no mesmo sítio: o som, as batidas e o que vem a seguir não mexem. Fora do trecho anda-se à
//! velocidade do plano; por isso, a abrandar mostra-se um pouco menos do que se filmou e, a acelerar, um pouco mais do que a
//! saída (o que sobra no bruto, sem passar para outra cena).
//!
//! O caminho é uma linha partida em poucos pontos, os mesmos no visor (que os recebe daqui) e na exportação.

use serde::Serialize;

use crate::projecto::{Clip, Projecto};

/// Metade do tempo que leva a mudar de velocidade.
const RAMPA_MS: f64 = 220.0;
const PASSOS: usize = 8;
const MINIMO: f64 = 0.4;
const MAXIMO: f64 = 3.0;
/// Mais comprido do que isto, a exportação pode partir o plano a meio.
const COMPRIDO_MS: i64 = 60_000;
const CURTO_MS: i64 = 800;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct LimiteDoTempo {
    /// Até onde se pode abrandar e acelerar (1 = não dá).
    pub minimo: f64,
    pub maximo: f64,
    /// Porque não se pode mexer, ou porque não se pode abrandar: `fala`, `por_ouvir`, `camaras`, `por_cima`, `duracao`, `imagens` ou vazio.
    pub porque: &'static str,
    /// Imagens por segundo do bruto; 0 = não se sabe.
    pub imagens: f64,
}

/// `clip`: o plano como se vê (`camaras::imagens`).
pub fn limite(p: &Projecto, clip: &Clip) -> LimiteDoTempo {
    let b = p.brutos.iter().find(|b| b.id == clip.bruto_id);
    let imagens = b.and_then(|b| Some(b.media.fps_num.filter(|n| *n > 0)? as f64 / b.media.fps_den.filter(|d| *d > 0)? as f64)).unwrap_or(0.0);
    let nao = |porque| LimiteDoTempo { minimo: 1.0, maximo: 1.0, porque, imagens };
    if clip.por_cima.is_some() {
        return nao("por_cima");
    }
    if p.gravacoes.iter().any(|g| g.camaras.iter().flat_map(|c| &c.ficheiros).any(|f| f.bruto_id == clip.bruto_id)) {
        return nao("camaras");
    }
    if !(CURTO_MS..=COMPRIDO_MS).contains(&clip.duracao_ms()) {
        return nao("duracao");
    }
    // Com fala, os lábios deixavam de bater com a voz. O que ainda não se ouviu pode ter fala.
    let comum = |i: i64, f: i64| i < clip.saida_ms && f > clip.entrada_ms;
    if p.ia.planos.iter().any(|v| v.bruto_id == clip.bruto_id && v.papel == "fala" && comum(v.inicio_ms, v.fim_ms)) {
        return nao("fala");
    }
    if b.is_some_and(|b| b.media.audio.is_some()) {
        match p.corte.transcricoes.iter().find(|t| t.bruto_id == clip.bruto_id) {
            None => return nao("por_ouvir"),
            Some(t) if t.palavras.iter().any(|w| comum(w.inicio_ms, w.fim_ms)) => return nao("fala"),
            _ => {}
        }
    }
    // Só se abranda até cada imagem do vídeo ter uma filmada: com menos, repetiam-se e tremia.
    let fps = if p.destino.fps > 0.0 { p.destino.fps } else { 30.0 };
    let vel = if clip.velocidade > 0.0 { clip.velocidade } else { 1.0 };
    let minimo = if imagens > 0.0 { (fps / (imagens * vel)).clamp(MINIMO, 1.0) } else { 1.0 };
    let minimo = if minimo > 0.9 { 1.0 } else { (minimo * 100.0 - 1e-6).ceil() / 100.0 };
    LimiteDoTempo { minimo, maximo: MAXIMO, porque: if minimo < 1.0 { "" } else { "imagens" }, imagens }
}

/// Para cada instante do plano (ms), o instante que se mostra, contado como se andasse sempre à velocidade do plano.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Tempo(pub Vec<(f64, f64)>);

impl Tempo {
    fn em(&self, x: f64, de: impl Fn(&(f64, f64)) -> f64, para: impl Fn(&(f64, f64)) -> f64) -> f64 {
        let (a, z) = (&self.0[0], &self.0[self.0.len() - 1]);
        if x <= de(a) {
            return para(a) + x - de(a);
        }
        if x >= de(z) {
            return para(z) + x - de(z);
        }
        let i = self.0.partition_point(|q| de(q) <= x);
        let (a, b) = (&self.0[i - 1], &self.0[i]);
        para(a) + (para(b) - para(a)) * (x - de(a)) / (de(b) - de(a))
    }
    pub fn mostra(&self, t: f64) -> f64 {
        self.em(t, |q| q.0, |q| q.1)
    }
    pub fn quando(&self, mostrado: f64) -> f64 {
        self.em(mostrado, |q| q.1, |q| q.0)
    }

    /// `quando(x)` numa expressão do ffmpeg, com `x` em segundos na variável 0.
    pub fn expressao(&self) -> String {
        let s = |v: f64| format!("{:.9}", v / 1000.0);
        let (a, z) = (self.0[0], self.0[self.0.len() - 1]);
        let mut e = format!("ld(0)+({})", s(z.0 - z.1));
        for q in self.0.windows(2).rev() {
            let (a, b) = (q[0], q[1]);
            e = format!("if(lt(ld(0),{}),{}+(ld(0)-{})*{:.12},{e})", s(b.1), s(a.0), s(a.1), (b.0 - a.0) / (b.1 - a.1));
        }
        format!("if(lt(ld(0),{}),ld(0)+({}),{e})", s(a.1), s(a.0 - a.1))
    }
}

/// Quanto bruto há a mais depois da saída, em ms do plano, sem ir para outra cena.
fn sobra(p: &Projecto, clip: &Clip) -> f64 {
    let vel = if clip.velocidade > 0.0 { clip.velocidade } else { 1.0 };
    super::transicoes::margens(p, clip).1 / vel
}

/// O caminho deste plano, ou `None` se anda sempre à mesma velocidade.
pub fn do_plano(p: &Projecto, clip: &Clip) -> Option<Tempo> {
    let v = p.imagem.clips.iter().find(|i| i.clip_id == clip.id)?.velocidade.as_ref()?;
    let l = limite(p, clip);
    let dura = clip.duracao_ms() as f64;
    let (a, z) = ((v.inicio_ms as f64).clamp(0.0, dura), (v.fim_ms as f64).clamp(0.0, dura));
    if !v.quanto.is_finite() || z - a < 100.0 {
        return None;
    }
    let mut quanto = v.quanto.clamp(l.minimo, l.maximo);
    if quanto > 1.0 {
        quanto = quanto.min(1.0 + sobra(p, clip) / (z - a));
    }
    if (quanto - 1.0).abs() < 0.03 {
        return None;
    }
    // Encostado a uma ponta do plano, já se entra (ou se sai) à outra velocidade.
    let rampa = |ate_a_ponta: f64| RAMPA_MS.min((z - a) / 2.0).min(ate_a_ponta);
    let (ra, rz) = (rampa(a), rampa(dura - z));
    let passou = |x: f64, r: f64| {
        if x <= -r {
            0.0
        } else if x >= r {
            x
        } else {
            let u = (x + r) / (2.0 * r);
            2.0 * r * (u.powi(3) - u.powi(4) / 2.0)
        }
    };
    let mut quais: Vec<f64> = vec![0.0, dura];
    for (c, r) in [(a, ra), (z, rz)] {
        quais.extend((0..=PASSOS).map(|i| c - r + 2.0 * r * i as f64 / PASSOS as f64));
    }
    quais.sort_by(f64::total_cmp);
    quais.dedup_by(|a, b| (*a - *b).abs() < 1.0);
    Some(Tempo(quais.into_iter().map(|t| (t, t + (quanto - 1.0) * (passou(t - a, ra) - passou(t - z, rz)))).collect()))
}

/// O instante do bruto em que o plano acaba de facto.
pub fn saida(p: &Projecto, clip: &Clip) -> f64 {
    let vel = if clip.velocidade > 0.0 { clip.velocidade } else { 1.0 };
    do_plano(p, clip).map_or(clip.saida_ms as f64, |t| clip.entrada_ms as f64 + t.mostra(clip.duracao_ms() as f64) * vel)
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::projecto::{novo, AudioInfo, Bruto, ImagemDoClip, Media, Original, Palavra, Transcricao, Velocidade};

    fn projecto(fps: u32, velocidade: Velocidade) -> (Projecto, Clip) {
        let mut p = novo("x", None);
        p.destino.fps = 25.0;
        p.brutos.push(Bruto {
            id: "b".into(), nome: "b.mp4".into(), original: Original { caminho: "/b".into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
            comprimido: None, media: Media { duracao_ms: 9000, fps_num: Some(fps), fps_den: Some(1), ..Default::default() }, claquete: None, ruido_da_sala: None,
        });
        p.imagem.clips = vec![ImagemDoClip { clip_id: "c".into(), velocidade: Some(velocidade), ..Default::default() }];
        let c: Clip = serde_json::from_value(serde_json::json!({ "id": "c", "bruto_id": "b", "entrada_ms": 1000, "saida_ms": 5000, "posicao_ms": 0 })).unwrap();
        p.linha_do_tempo.faixas[0].clips = vec![c.clone()];
        (p, c)
    }
    fn v(inicio_ms: i64, fim_ms: i64, quanto: f64) -> Velocidade {
        Velocidade { inicio_ms, fim_ms, quanto, ..Default::default() }
    }

    #[test]
    fn abranda_so_ate_ter_imagens_e_nunca_com_fala() {
        let de = |fps| { let (p, c) = projecto(fps, v(0, 1000, 0.5)); let l = limite(&p, &c); (l.minimo, l.porque) };
        assert_eq!([de(25), de(50), de(100)], [(1.0, "imagens"), (0.5, ""), (0.4, "")]);
        let (mut p, c) = projecto(50, v(0, 1000, 0.5));
        p.brutos[0].media.audio = Some(AudioInfo { canais: 2, taxa_hz: 48000, codec: None });
        assert_eq!(limite(&p, &c).porque, "por_ouvir");
        let t = |inicio_ms| Transcricao { bruto_id: "b".into(), motor: String::new(), feita_em: String::new(), lingua: None, silencios_ms: vec![], claude: None,
            palavras: vec![Palavra { texto: "olá".into(), inicio_ms, fim_ms: inicio_ms + 300, confianca: None }] };
        p.corte.transcricoes = vec![t(6000)];
        assert!(do_plano(&p, &c).is_some());
        p.corte.transcricoes = vec![t(3000)];
        assert_eq!((limite(&p, &c).porque, do_plano(&p, &c)), ("fala", None));
    }

    #[test]
    fn o_plano_dura_o_mesmo_e_a_velocidade_muda_sem_saltos() {
        for (fps, x) in [(50, v(1000, 2200, 0.5)), (50, v(0, 900, 0.5)), (25, v(1500, 3000, 2.0)), (50, v(3000, 4000, 0.6))] {
            let (p, c) = projecto(fps, x.clone());
            let t = do_plano(&p, &c).unwrap();
            assert_eq!(t.mostra(0.0), 0.0, "começa no mesmo sítio");
            let meio = (x.inicio_ms + x.fim_ms) as f64 / 2.0;
            assert!((t.mostra(meio + 20.0) - t.mostra(meio - 20.0) - 40.0 * x.quanto).abs() < 0.01, "a meio anda a {}", x.quanto);
            let certo = 4000.0 + (x.quanto - 1.0) * (x.fim_ms - x.inicio_ms) as f64;
            assert!((t.mostra(4000.0) - certo).abs() < 3.0, "{} em vez de {certo}", t.mostra(4000.0));
            let mut antes = None;
            for k in (0..4000).step_by(20) {
                let passo = t.mostra(k as f64 + 20.0) - t.mostra(k as f64);
                assert!(passo > 5.0 && antes.is_none_or(|a: f64| (passo - a).abs() < 4.5), "salta aos {k}: {antes:?} → {passo}");
                assert!((t.quando(t.mostra(k as f64)) - k as f64).abs() < 1e-6);
                antes = Some(passo);
            }
        }
    }

    #[test]
    fn acelera_so_com_o_que_sobra_no_bruto() {
        let (mut p, c) = projecto(25, v(1000, 3000, 3.0));
        assert!((saida(&p, &c) - 8960.0).abs() < 3.0, "faltavam 4 s e sobram 3,96");
        p.brutos[0].media.duracao_ms = 5050;
        assert_eq!(do_plano(&p, &c), None, "nada sobra");
    }
}
