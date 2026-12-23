//! Dividir um bruto em planos e escolher os poucos fotogramas que a IA vai ver de cada um. Cálculo puro.
//!
//! Um bruto é muitas vezes um só take comprido: depois dos cortes que a imagem tem, os pedaços grandes dividem-se onde o
//! que se vê muda mais (outro gesto, outro enquadramento), de preferência fora das palavras.

use super::medir::{Amostra, Medidas};
use crate::projecto::ia::{juntos, PlanoVisto};
use crate::projecto::{novo_id, Palavra, Trecho};

/// Um pedaço nunca fica mais curto do que isto por se dividir.
const MINIMO_MS: i64 = 2500;
/// Quantos planos se quer, no máximo, num bruto comprido (cada um custa fotogramas).
const PLANOS_NO_MAXIMO: i64 = 45;
/// Diferença (0–255) abaixo da qual a imagem está parada: um plano parado pode ser três vezes mais comprido.
const PARADO: f32 = 5.0;
/// A partir daqui um bruto é uma aula ou parecido: mostra-se à IA só o que muda.
pub const COMPRIDO_MS: i64 = 10 * 60_000;
/// Diferença (0–255) num dos 16×9 cantos da imagem a partir da qual já não é a mesma.
const MUDOU_UM_CANTO: f32 = 8.0;
/// Amostras de cada lado que se comparam (1 s).
const LADO: usize = 5;
/// Um corte a esta distância de outro é um clarão ou uma imagem solta, não um plano.
const CORTE_MINIMO_MS: i64 = 300;

/// Quanto o que se vê muda à volta da amostra `i`.
fn novidade(m: &Medidas, i: usize) -> f32 {
    let media = |r: std::ops::Range<usize>| -> Vec<f32> {
        let n = r.len().max(1) as f32;
        let mut s = vec![0f32; m.quadros[i].len()];
        r.for_each(|k| s.iter_mut().zip(&m.quadros[k]).for_each(|(a, b)| *a += b / n));
        s
    };
    let (antes, depois) = (media(i.saturating_sub(LADO)..i), media(i..(i + LADO).min(m.quadros.len())));
    antes.iter().zip(&depois).map(|(a, b)| (a - b).abs()).sum::<f32>() / antes.len().max(1) as f32
}

fn partir(m: &Medidas, muda: &[f32], palavras: &[Palavra], t: Trecho, maximo: i64, v: &mut Vec<Trecho>) {
    let dura = t.fim_ms - t.inicio_ms;
    if dura <= maximo || dura < 2 * MINIMO_MS {
        return v.push(t);
    }
    let dentro = |a: &Amostra| a.ms >= t.inicio_ms + MINIMO_MS && a.ms <= t.fim_ms - MINIMO_MS;
    let meio = t.inicio_ms + dura / 2;
    let melhor = m
        .amostras
        .iter()
        .enumerate()
        .filter(|(i, a)| *i > 0 && dentro(a))
        .map(|(i, a)| {
            let n = muda.get(i).copied().unwrap_or(0.0);
            let a_falar = palavras.iter().any(|w| w.inicio_ms < a.ms && a.ms < w.fim_ms);
            // Em empate (imagem parada) prefere-se o meio.
            let longe = (a.ms - meio).abs() as f32 / dura as f32;
            (a.ms, n, (n + 1.0) * if a_falar { 0.5 } else { 1.0 } * (1.0 - 0.3 * longe))
        })
        .max_by(|x, y| x.2.total_cmp(&y.2));
    match melhor {
        Some((ms, n, _)) if n >= PARADO || dura > 3 * maximo => {
            partir(m, muda, palavras, Trecho { fim_ms: ms, ..t }, maximo, v);
            partir(m, muda, palavras, Trecho { inicio_ms: ms, ..t }, maximo, v);
        }
        _ => v.push(t),
    }
}

/// Os planos de um bruto, por ordem e sem buracos. Os pretos saem já marcados (não vão à IA).
pub fn dividir(bruto_id: &str, m: &Medidas, palavras: &[Palavra]) -> Vec<PlanoVisto> {
    let pretos = super::medir::pretos(m);
    let mut desfocados: Vec<(i64, i64)> = super::medir::desfocados(m).iter().map(|t| (t.inicio_ms, t.fim_ms)).collect();
    if m.duracao_ms < COMPRIDO_MS {
        desfocados.extend(super::medir::a_acertar(m).iter().map(|t| (t.inicio_ms, t.fim_ms)));
    }
    let desfocados = juntos(desfocados, 0);
    let mut marcas: Vec<i64> = vec![0];
    marcas.extend(pretos.iter().flat_map(|t| [t.inicio_ms, t.fim_ms]));
    marcas.extend(&m.cortes_ms);
    marcas.retain(|x| (0..m.duracao_ms).contains(x));
    marcas.push(m.duracao_ms);
    marcas.sort_unstable();
    // Marcas quase juntas (o corte para o preto e o início dele) são a mesma. O princípio e o fim ficam sempre.
    let mut certas: Vec<i64> = Vec::new();
    for x in marcas {
        if certas.last().is_none_or(|u| x - u >= CORTE_MINIMO_MS) {
            certas.push(x);
        }
    }
    if certas.len() > 1 {
        certas.pop(); // a última marca, encostada ao fim ou o próprio fim
    }
    certas.push(m.duracao_ms);
    let muda: Vec<f32> = (0..m.quadros.len()).map(|i| novidade(m, i)).collect();
    let maximo = (m.duracao_ms / PLANOS_NO_MAXIMO).clamp(10_000, 60_000);
    let mut v = Vec::new();
    for par in certas.windows(2) {
        let t = Trecho { inicio_ms: par[0], fim_ms: par[1] };
        let meio = (t.inicio_ms + t.fim_ms) / 2;
        let preto = pretos.iter().any(|p| p.inicio_ms <= meio && meio < p.fim_ms);
        let mut partes = Vec::new();
        if preto {
            partes.push(t);
        } else {
            partir(m, &muda, palavras, t, maximo, &mut partes);
        }
        v.extend(partes.into_iter().map(|t| {
            let desfocado = desfocados
                .iter()
                .map(|&(i, f)| Trecho { inicio_ms: i.max(t.inicio_ms), fim_ms: f.min(t.fim_ms) })
                .filter(|d| d.fim_ms > d.inicio_ms)
                .collect();
            let mut p = PlanoVisto { id: novo_id(), bruto_id: bruto_id.into(), inicio_ms: t.inicio_ms, fim_ms: t.fim_ms, desfocado, ..Default::default() };
            if preto {
                p.descricao = "Imagem preta".into();
                p.etiquetas = vec!["preto".into()];
                p.papel = "descartar".into();
            }
            p
        }));
    }
    v
}

/// A média do que se vê num plano (`None` sem amostras).
fn media(m: &Medidas, p: &PlanoVisto) -> Option<Vec<f32>> {
    let dele: Vec<&Vec<f32>> = m.amostras.iter().zip(&m.quadros).filter(|(a, _)| a.ms >= p.inicio_ms && a.ms < p.fim_ms).map(|(_, q)| q).collect();
    let n = dele.len() as f32;
    let mut s = vec![0f32; dele.first()?.len()];
    dele.iter().for_each(|q| s.iter_mut().zip(q.iter()).for_each(|(a, b)| *a += b / n));
    Some(s)
}

/// Vê-se o mesmo: nenhum canto da imagem mudou. Olha-se para o ponto que mais mudou, porque uma frase nova no quadro quase não
/// mexe na média da imagem toda.
fn o_mesmo(a: &[f32], b: &[f32]) -> bool {
    a.iter().zip(b).all(|(x, y)| (x - y).abs() < MUDOU_UM_CANTO)
}

/// A imagem está parada do princípio ao fim do plano.
fn parado(m: &Medidas, p: &PlanoVisto) -> bool {
    let Some(tudo) = media(m, p) else { return true };
    let terco = (p.fim_ms - p.inicio_ms) / 3;
    [(p.inicio_ms, p.inicio_ms + terco), (p.fim_ms - terco, p.fim_ms)]
        .into_iter()
        .filter_map(|(inicio_ms, fim_ms)| media(m, &PlanoVisto { inicio_ms, fim_ms, ..Default::default() }))
        .all(|x| o_mesmo(&x, &tudo))
}

/// Num bruto comprido, os planos em que se vê o mesmo que num anterior (o índice dele): mostra-se à IA só o primeiro. Num curto,
/// nenhum: aí uma diferença pequena pode ser o passo seguinte.
pub fn iguais(m: &Medidas, planos: &[PlanoVisto]) -> Vec<Option<usize>> {
    if m.duracao_ms < COMPRIDO_MS {
        return vec![None; planos.len()];
    }
    let medias: Vec<Option<Vec<f32>>> = planos.iter().map(|p| if p.papel.is_empty() && parado(m, p) { media(m, p) } else { None }).collect();
    let mut v: Vec<Option<usize>> = Vec::with_capacity(planos.len());
    for i in 0..planos.len() {
        let igual = medias[i].as_ref().and_then(|x| (0..i).find(|&j| v[j].is_none() && medias[j].as_ref().is_some_and(|y| o_mesmo(x, y))));
        v.push(igual);
    }
    v
}

/// Quantas imagens de um plano se mostram, fora dos brutos compridos: uma por cada 2 s, de 1 a 5. Mais afastadas, não se via quando
/// acaba a preparação da filmagem. ⚠️ Vezes `ver::POR_PEDIDO`, tem de caber nas 60 imagens por pedido que o Hub aceita.
pub fn quantos(dura_ms: i64) -> i64 {
    ((dura_ms + 1000) / 2000).clamp(1, 5)
}

/// Que momentos mostrar à IA, repartidos pelo plano, cada um no ponto mais nítido por perto; no arranque e no fim do bruto, mesmo
/// encostado à ponta. Num bruto comprido chega um se a imagem está parada, e dois se muda.
pub fn fotogramas(m: &Medidas, p: &PlanoVisto) -> Vec<i64> {
    let dura = p.fim_ms - p.inicio_ms;
    let n = if m.duracao_ms >= COMPRIDO_MS { if parado(m, p) { 1 } else { 2 } } else { quantos(dura) };
    let mut v: Vec<i64> = (0..n)
        .map(|k| {
            let alvo = match k {
                0 if n > 1 && p.inicio_ms == 0 => (dura / (2 * n)).min(300),
                k if n > 1 && k == n - 1 && p.fim_ms == m.duracao_ms => p.fim_ms - (dura / (2 * n)).min(300),
                k => p.inicio_ms + dura * (2 * k + 1) / (2 * n),
            };
            let folga = (dura / (3 * n)).min(600);
            m.amostras
                .iter()
                .filter(|a| (a.ms - alvo).abs() <= folga && a.ms >= p.inicio_ms && a.ms < p.fim_ms && !a.preto)
                .max_by(|a, b| a.nitidez.unwrap_or(0.0).total_cmp(&b.nitidez.unwrap_or(0.0)))
                .map_or(alvo, |a| a.ms)
        })
        .collect();
    v.dedup();
    v
}

#[cfg(test)]
mod testes {
    use super::*;

    /// `cenas`: (segundos, luz do quadro inteiro, preto).
    fn medidas(cenas: &[(i64, f32, bool)]) -> Medidas {
        let mut m = Medidas::default();
        for &(s, luz, preto) in cenas {
            if m.duracao_ms > 0 {
                m.cortes_ms.push(m.duracao_ms);
            }
            for k in 0..s * 5 {
                m.amostras.push(Amostra { ms: m.duracao_ms + k * 200, nitidez: Some(0.5), preto });
                m.quadros.push(vec![luz; 8]);
            }
            m.duracao_ms += s * 1000;
        }
        m
    }
    fn tempos(v: &[PlanoVisto]) -> Vec<(i64, i64)> {
        v.iter().map(|p| (p.inicio_ms, p.fim_ms)).collect()
    }

    #[test]
    fn corta_onde_a_imagem_corta_e_marca_o_preto() {
        let v = dividir("b", &medidas(&[(5, 100.0, false), (2, 0.0, true), (6, 150.0, false)]), &[]);
        assert_eq!(tempos(&v), vec![(0, 5000), (5000, 7000), (7000, 13_000)]);
        assert_eq!(v.iter().map(|p| p.papel.as_str()).collect::<Vec<_>>(), ["", "descartar", ""]);
    }

    #[test]
    fn um_take_comprido_parte_onde_o_gesto_muda_e_um_parado_nao() {
        // Sem corte nenhum, mas aos 9 s passa a ver-se outra coisa.
        let mut m = medidas(&[(9, 60.0, false), (7, 160.0, false)]);
        m.cortes_ms.clear();
        let v = dividir("b", &m, &[]);
        assert_eq!(v.len(), 2);
        assert!((v[0].fim_ms - 9000).abs() <= 400, "{:?}", tempos(&v));
        // A falar para a câmara, sempre igual: 20 s num plano só; 60 s já é comprido demais.
        assert_eq!(dividir("b", &medidas(&[(20, 90.0, false)]), &[]).len(), 1);
        let v = dividir("b", &medidas(&[(60, 90.0, false)]), &[]);
        assert!(v.len() > 1 && v.iter().all(|p| p.fim_ms - p.inicio_ms <= 3 * 10_000), "{:?}", tempos(&v));
    }

    #[test]
    fn sem_buracos_mesmo_com_marcas_encostadas_as_pontas() {
        let mut m = medidas(&[(10, 100.0, false)]);
        m.cortes_ms = vec![120, 4000, 4080, 9900];
        let v = dividir("b", &m, &[]);
        assert_eq!(tempos(&v), vec![(0, 4000), (4000, 10_000)]);
        m.duracao_ms = 200;
        assert_eq!(tempos(&dividir("b", &m, &[])), vec![(0, 200)]);
    }

    #[test]
    fn escolhe_poucos_fotogramas_e_os_mais_nitidos() {
        let mut m = medidas(&[(12, 100.0, false)]);
        m.amostras[17].nitidez = Some(0.9); // 3,4 s, perto dos 3,6 s
        let p = |inicio_ms, fim_ms| PlanoVisto { inicio_ms, fim_ms, ..Default::default() };
        let f = fotogramas(&m, &p(0, 12_000));
        assert_eq!((f.len(), f[1]), (5, 3400));
        assert!(f[0] < 1000 && f[4] >= 11_000, "o arranque e o fim vêem-se: {f:?}");
        assert!(f.windows(2).all(|x| x[0] < x[1]));
        assert_eq!(fotogramas(&m, &p(3000, 4000)).len(), 1);
    }

    /// O foco a procurar no arranque não chega a «desfocado», mas é muito pior do que o resto do take.
    #[test]
    fn o_foco_a_acertar_no_arranque_fica_marcado() {
        let mut m = medidas(&[(10, 100.0, false)]);
        m.amostras[..8].iter_mut().for_each(|a| a.nitidez = Some(0.26)); // 1,6 s
        m.amostras[25].nitidez = Some(0.25); // um gesto a meio não conta
        let v = dividir("b", &m, &[]);
        assert_eq!(v.iter().flat_map(|p| p.maus()).collect::<Vec<_>>(), [(0, 1600)]);
        // Meio take menos nítido já não é o arranque: é o que se filmou.
        m.amostras[..25].iter_mut().for_each(|a| a.nitidez = Some(0.26));
        assert!(dividir("b", &m, &[]).iter().all(|p| p.maus().is_empty()));
    }

    /// Vinte minutos: quadro A, quadro B, outra vez o A, e o A com uma frase nova num canto.
    #[test]
    fn num_bruto_comprido_so_se_mostra_o_que_muda() {
        let mut m = medidas(&[(300, 60.0, false), (300, 120.0, false), (300, 60.0, false), (300, 60.0, false)]);
        let n = m.quadros.len();
        m.quadros[n * 3 / 4..].iter_mut().for_each(|q| q[2] = 75.0);
        let planos: Vec<PlanoVisto> = (0..4).map(|k| PlanoVisto { id: k.to_string(), inicio_ms: k * 300_000, fim_ms: (k + 1) * 300_000, ..Default::default() }).collect();
        assert_eq!(iguais(&m, &planos), [None, None, Some(0), None], "a frase nova no canto conta");
        assert!(planos.iter().all(|p| fotogramas(&m, p).len() == 1), "parado: chega uma imagem");
        let tudo = PlanoVisto { inicio_ms: 0, fim_ms: 600_000, ..Default::default() };
        assert_eq!(fotogramas(&m, &tudo).len(), 2);
        // Num vídeo curto não se poupa.
        let c = medidas(&[(20, 60.0, false), (20, 60.0, false)]);
        let p: Vec<PlanoVisto> = (0..2).map(|k| PlanoVisto { inicio_ms: k * 20_000, fim_ms: (k + 1) * 20_000, ..Default::default() }).collect();
        assert_eq!(iguais(&c, &p), [None, None]);
        assert_eq!(fotogramas(&c, &p[0]).len(), 5);
    }
}
