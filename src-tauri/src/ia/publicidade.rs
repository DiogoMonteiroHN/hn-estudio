//! Um vídeo de produto sem voz monta-se como um anúncio: um plano por cenário, curtos, do pormenor até à gama toda, em 12 a 16 segundos.
//! Estava pedido à IA em palavras, e o vídeo saía com o mesmo cenário duas vezes e um plano parado de 7 segundos. Aqui o computador
//! confirma: a IA diz que planos mostram o mesmo cenário e a que distância (`cenas`), e as contas são feitas aqui.
//!
//! Nos outros vídeos em que ninguém fala (um evento, uma promoção, um aviso) a ordem é a da IA, e daqui vêm só os tempos: o
//! mesmo molde, com os números da ficha (`sem_voz`).
//!
//! Com alguém a explicar, manda a voz e nada disto se aplica.

use std::collections::BTreeSet;

use serde::Deserialize;

use super::aprender;
use super::montar::{self, seg, Fora, Montagem, Pedaco};
use super::objectivo;
use crate::projecto::Projecto;

/// Na ficha do objectivo (`objectivos.json`). Tempos em milésimos.
#[derive(Debug, Clone, Deserialize)]
pub struct Publicidade {
    /// O vídeo todo, sem o cartão do fim.
    pub total_ms: (i64, i64),
    pub plano_ms: (i64, i64),
    pub planos: usize,
}

/// Com esta parte do material a ser falada, é uma pessoa a explicar.
const E_A_VOZ: f64 = 0.25;
/// Depois de se ver quem fala: menos do que isto dito a quem vê o vídeo não o segura. As palavras, porque um «assim… está bom» arrastado
/// também leva quatro segundos.
pub(crate) const VOZ_MS: i64 = 4000;
pub(crate) const VOZ_PALAVRAS: usize = 10;
const PASSO_MS: i64 = 50;

/// A regra deste vídeo, se for de produto e ninguém o explicar. `v`: tudo o que há para montar.
pub fn regra(p: &Projecto, v: &[Pedaco]) -> Option<&'static Publicidade> {
    objectivo::do_projecto(p).publicidade.as_ref().filter(|_| ninguem_explica(v))
}

fn ninguem_explica(v: &[Pedaco]) -> bool {
    let dura = |com_fala: bool| v.iter().filter(|x| !x.nao_presta() && (!com_fala || !x.ouve.is_empty())).map(Pedaco::dura).sum::<i64>() as f64;
    dura(true) < E_A_VOZ * dura(false).max(1.0)
}

/// A regra desta montagem. Se se viu de perto quem fala no que se escolheu, conta isso, e não quanto se falou no material todo: uma
/// explicação curta entre muitos planos do produto manda, e quem filma pode ter falado o tempo todo.
pub fn regra_da(p: &Projecto, v: &[Pedaco], m: &Montagem) -> Option<&'static Publicidade> {
    objectivo::do_projecto(p).publicidade.as_ref().filter(|_| sem_voz_no_que_se_escolheu(v, m))
}

fn sem_voz_no_que_se_escolheu(v: &[Pedaco], m: &Montagem) -> bool {
    let falados: Vec<usize> = montar::escolhidos(v, m).into_iter().filter(|&i| !v[i].ouve.is_empty()).collect();
    let viu = |i: usize| m.vozes.get(&(i as u32 + 1)).copied();
    if falados.iter().any(|&i| viu(i).is_none()) {
        return ninguem_explica(v);
    }
    let a_quem_ve: Vec<&Pedaco> = falados.iter().filter(|&&i| viu(i) == Some(true)).map(|&i| &v[i]).collect();
    let palavras: usize = a_quem_ve.iter().map(|x| x.ouve.split_whitespace().count()).sum();
    a_quem_ve.iter().map(|x| x.dura()).sum::<i64>() < VOZ_MS || palavras < VOZ_PALAVRAS
}

/// A duração que se pede à IA: a da regra ou, sem ela, a do destino.
pub fn duracao_s(p: &Projecto, v: &[Pedaco], do_destino: Option<(u32, u32)>) -> Option<(u32, u32)> {
    let f = objectivo::do_projecto(p);
    f.publicidade.as_ref().or(f.sem_voz.as_ref()).filter(|_| ninguem_explica(v)).map(|r| ((r.total_ms.0 / 1000) as u32, (r.total_ms.1 / 1000) as u32)).or(do_destino)
}

/// O cenário de cada um dos `quais`: o mesmo número é o mesmo cenário. Do que a IA não disse, cada ficheiro é um, a não ser que ela tenha
/// visto lá planos diferentes.
fn cenarios(v: &[Pedaco], m: &Montagem, quais: &[usize]) -> Vec<usize> {
    let mut de: Vec<usize> = (0..quais.len()).collect();
    let mut juntar = |a: usize, b: usize| {
        let (x, y) = (de[a], de[b]);
        de.iter_mut().filter(|k| **k == y).for_each(|k| *k = x);
    };
    for c in &m.cenas {
        let dela: Vec<usize> = (0..quais.len()).filter(|&k| c.pedacos.contains(&(quais[k] as u32 + 1))).collect();
        dela.windows(2).for_each(|w| juntar(w[0], w[1]));
    }
    let dita = |k: usize| m.cenas.iter().any(|c| c.pedacos.contains(&(quais[k] as u32 + 1)));
    let mesmo_plano = |a: &Pedaco, b: &Pedaco| a.planos.is_empty() || b.planos.is_empty() || a.planos.iter().any(|x| b.planos.iter().any(|y| x.id == y.id));
    for a in 0..quais.len() {
        for b in a + 1..quais.len() {
            let (x, y) = (&v[quais[a]], &v[quais[b]]);
            if x.bruto_id == y.bruto_id && !(dita(a) && dita(b)) && mesmo_plano(x, y) {
                juntar(a, b);
            }
        }
    }
    de
}

/// A última vale: o que se viu nas imagens (`conferir`) escreve-se depois do que se leu nas descrições.
fn a_distancia(m: &Montagem, i: usize, qual: &str) -> bool {
    m.cenas.iter().rev().find(|c| c.pedacos.contains(&(i as u32 + 1))).is_some_and(|c| c.distancia.trim().eq_ignore_ascii_case(qual))
}

/// O momento à volta do qual se corta.
fn melhor(v: &[Pedaco], m: &Montagem, i: usize, (de, ate): (i64, i64)) -> i64 {
    let serve = |t: &i64| (de..ate).contains(t);
    m.melhor_visto.get(&(i as u32 + 1)).copied().filter(serve).or_else(|| v[i].melhores().into_iter().find(serve)).unwrap_or((de + ate) / 2)
}

/// O que se quer saber de um plano para lhe dar o tempo: quanto há dele, quanto demora a ler a frase que leva (0 = não leva), e se a duração
/// já não se pode mudar.
#[derive(Debug, Clone, Copy, Default)]
struct Ha {
    ms: i64,
    ler_ms: i64,
    fixo: bool,
}

/// Aparecer e sumir, e umas 17 letras por segundo.
fn ler_ms(texto: &str) -> i64 {
    700 + 60 * texto.trim().chars().count() as i64
}

/// Num vídeo com muitos planos há um destes por cada tantos.
const UM_POR_CADA: usize = 9;

/// Quantas vezes o plano curto do meio dura cada um. Medido a 24/12/2026 em 50 anúncios (35 com 8 planos ou mais): o que os distingue não é a
/// velocidade, é o contraste. O primeiro segura, os do meio passam depressa, um deles pára o vídeo pouco depois do meio, e o último dura o dobro.
const PRIMEIRO: f64 = 1.5;
const O_QUE_SEGURA: f64 = 2.4;
const ULTIMO: f64 = 2.0;
/// Uma frase de duas palavras precisa de se ler; uma mais comprida leva o tempo dela (`ler_ms`).
const COM_FRASE: f64 = 1.5;
/// Com poucos cenários o vídeo fica mais curto: esticar todos por igual é o que o faz parecer parado.
const NO_MEIO_ATE_MS: i64 = 2000;
/// Com menos planos do que isto, um comprido no meio encostava ao primeiro ou ao último, e deixava de se notar.
const PARA_SEGURAR: usize = 5;

/// Os planos que páram o vídeo: em cada parte dele, entre os do meio e passada a primeira metade dela, o que leva a frase e tem mais por onde ficar.
fn os_que_seguram(ha: &[Ha], r: &Publicidade) -> Vec<usize> {
    let n = ha.len();
    if n < PARA_SEGURAR {
        return Vec::new();
    }
    let livre = |k: &usize| !ha[*k].fixo && ha[*k].ms >= r.plano_ms.1 * 4 / 5;
    let partes = n.div_ceil(UM_POR_CADA);
    (0..partes)
        .filter_map(|x| {
            let (de, ate) = (n * x / partes, n * (x + 1) / partes);
            ((de + ate) / 2..(ate - 1).min(n - 2)).filter(livre).max_by_key(|&k| (ha[k].ler_ms, ha[k].ms.min(r.plano_ms.1), std::cmp::Reverse(k)))
        })
        .collect()
}

/// Quanto dura cada plano: o menos que faz o vídeo chegar ao mínimo, repartido pelo molde de cima. Um vídeo não se enche a esticar planos; o
/// recorte com que ele pode abrir (`imagem/textura.rs`) ainda vem por cima.
fn dura_cada(ha: &[Ha], r: &Publicidade) -> Vec<i64> {
    let n = ha.len();
    let seguram = os_que_seguram(ha, r);
    let vezes = |k: usize| -> f64 {
        match k {
            _ if n < 3 => 1.0,
            0 => PRIMEIRO,
            _ if k + 1 == n => ULTIMO,
            _ if seguram.contains(&k) => O_QUE_SEGURA,
            _ if ha[k].ler_ms > 0 => COM_FRASE,
            _ => 1.0,
        }
    };
    let com = |t: i64| -> Vec<i64> { ha.iter().enumerate().map(|(k, h)| ((t as f64 * vezes(k) / PASSO_MS as f64).round() as i64 * PASSO_MS).max(h.ler_ms).min(r.plano_ms.1).min(h.ms)).collect() };
    // Com um ou dois planos não há meio.
    let ate = if n < 3 { r.plano_ms.1 } else { NO_MEIO_ATE_MS };
    let mut t = r.plano_ms.0;
    while t < ate && com(t).iter().sum::<i64>() < r.total_ms.0 {
        t += PASSO_MS;
    }
    com(t)
}

/// O que o Davi repôs, e o que já vem montado: um vídeo acabado entra inteiro ou fica de fora, que aos bocados a música dele vinha aos solavancos.
pub(super) fn nao_se_mexe(p: &Projecto, x: &Pedaco) -> bool {
    let ja_montado = |b: &crate::projecto::ia::ComoFoiFilmado| b.bruto_id == x.bruto_id && b.como == "ja_montado";
    montar::reposto(p, x) || p.ia.percebido.as_ref().is_some_and(|y| y.brutos.iter().any(ja_montado))
}

/// Reparte o tempo pelos planos desta `ordem`. Só encurta, e nunca o que não se mexe nem o que tem fala.
fn dar_tempo(p: &Projecto, v: &[Pedaco], m: &mut Montagem, ordem: &[usize], r: &Publicidade, aprendido: &BTreeSet<String>) {
    if aprendido.contains(aprender::APARAR) {
        return;
    }
    let fixo = |i: usize| nao_se_mexe(p, &v[i]);
    let mut ha: Vec<i64> = ordem.iter().map(|&i| montar::o_que_fica(v, m, i)).map(|(de, ate)| ate - de).collect();
    // Quem montou encurtou sem ver. Se por isso o vídeo não chega ao mínimo, vai-se buscar mais ao que não se viu de perto.
    if ha.iter().map(|h| r.plano_ms.1.min(*h)).sum::<i64>() < r.total_ms.0 {
        for (&i, h) in ordem.iter().zip(ha.iter_mut()) {
            if *h < r.plano_ms.1 && !fixo(i) && v[i].ouve.is_empty() && !m.melhor_visto.contains_key(&(i as u32 + 1)) {
                let meio = melhor(v, m, i, montar::o_que_fica(v, m, i));
                let t = montar::a_volta_de((v[i].inicio_ms, v[i].fim_ms), meio, r.plano_ms.1);
                montar::encurtar(v, m, i, t);
                *h = t.1 - t.0;
            }
        }
    }
    let de_cada: Vec<Ha> = ordem.iter().zip(&ha).map(|(&i, &ms)| Ha { ms, ler_ms: m.frases.iter().find(|f| f.pedaco == i as u32 + 1).map_or(0, |f| ler_ms(&f.texto)), fixo: fixo(i) }).collect();
    let cada = dura_cada(&de_cada, r);
    for ((&i, &h), &cada) in ordem.iter().zip(&ha).zip(&cada) {
        if h > cada && !fixo(i) && v[i].ouve.is_empty() {
            let dentro = montar::o_que_fica(v, m, i);
            let meio = melhor(v, m, i, dentro);
            montar::encurtar(v, m, i, montar::a_volta_de(dentro, meio, cada));
        }
    }
}

/// O mesmo assunto aparece no máximo estas vezes, e nunca duas seguidas: repetir para encher é o que mais se nota num evento fraco.
const DO_MESMO: usize = 2;

/// Tira de `ordem` os planos que repetem o assunto de outro e os que passam do que cabe. A ordem é a da IA, e o primeiro, o último, o que tem fala
/// e o que o Davi repôs ficam. Pára antes de o vídeo deixar de chegar ao mínimo: com pouco material, mais vale repetir.
fn a_mais_sem_voz(p: &Projecto, v: &[Pedaco], m: &Montagem, ordem: &mut Vec<usize>, r: &Publicidade) -> Vec<usize> {
    let da = |i: usize| { let (de, ate) = montar::o_que_fica(v, m, i); (ate - de).min(r.plano_ms.1) };
    let mut cenario = cenarios(v, m, ordem);
    let mut saem = Vec::new();
    while ordem.len() > 3 {
        let demais = ordem.len() > r.planos;
        let seguido = |k: usize| cenario[k - 1] == cenario[k] || cenario[k + 1] == cenario[k];
        let repete = |k: usize| seguido(k) || cenario.iter().filter(|c| **c == cenario[k]).count() > DO_MESMO;
        let pode = |k: &usize| (demais || repete(*k)) && !nao_se_mexe(p, &v[ordem[*k]]) && v[ordem[*k]].ouve.is_empty();
        // Primeiro os que estão ao lado de outro igual, depois os que repetem, e só então os que estão a mais; entre iguais, o pior visto, o mais curto
        // e o último.
        let vale = |k: usize| (!seguido(k), !repete(k), m.melhor_visto.contains_key(&(ordem[k] as u32 + 1)) || !v[ordem[k]].melhores().is_empty(), da(ordem[k]));
        let Some(k) = (1..ordem.len() - 1).rev().filter(pode).min_by_key(|&k| vale(k)) else { break };
        if ordem.iter().map(|&i| da(i)).sum::<i64>() - da(ordem[k]) < r.total_ms.0 {
            break;
        }
        saem.push(ordem.remove(k));
        cenario.remove(k);
    }
    saem
}

fn quanto_dura(v: &[Pedaco], m: &Montagem, ordem: &[usize]) -> i64 {
    ordem.iter().map(|&i| montar::o_que_fica(v, m, i)).map(|(de, ate)| ate - de).sum()
}

/// Acerta a montagem à regra. O que o Davi já repôs fica sempre; o que se aprendeu com ele (a ordem, não encurtar) também manda.
/// Devolve o que ele deve saber, se o material não chegar.
pub fn acertar(p: &Projecto, v: &[Pedaco], m: &mut Montagem, aprendido: &BTreeSet<String>) -> Option<String> {
    if let Some(r) = objectivo::do_projecto(p).sem_voz.as_ref().filter(|_| sem_voz_no_que_se_escolheu(v, m)) {
        let mut ordem = montar::escolhidos(v, m);
        let saem = a_mais_sem_voz(p, v, m, &mut ordem, r);
        if !saem.is_empty() {
            let numeros = |x: &[usize]| x.iter().map(|&i| i as u32 + 1).collect::<Vec<u32>>();
            m.ordem = numeros(&ordem);
            m.frases.retain(|f| m.ordem.contains(&f.pedaco));
            m.fora.insert(0, Fora { pedacos: numeros(&saem), titulo: "Tirei planos que se repetiam".into(), porque: "Mostravam o mesmo que outro que ficou, ou eram mais do que cabem".into(), saiu: "repete".into() });
        }
        // Com um ou dois planos, cada um fica mais tempo: antes um plano comprido do que um vídeo de três segundos.
        // O que o mais curto não tem, dá-o o outro.
        let ha = |i: &usize| { let (de, ate) = montar::o_que_fica(v, m, *i); ate - de };
        let mais = match ordem.len() {
            1 => r.total_ms.0,
            2 => (r.total_ms.0 / 2).max(r.total_ms.0 - ordem.iter().map(ha).min().unwrap_or(0)),
            _ => 0,
        };
        let r = Publicidade { plano_ms: (r.plano_ms.0, r.plano_ms.1.max(mais)), ..r.clone() };
        dar_tempo(p, v, m, &ordem, &r, aprendido);
        let total = quanto_dura(v, m, &ordem);
        return (total < r.total_ms.0 * 3 / 4).then(|| {
            let n = ordem.len();
            format!("Só há {n} {} para mostrar: o vídeo ficou com {}. Para ficar maior, falta filmar mais.", if n == 1 { "plano" } else { "planos" }, seg(total))
        });
    }
    let r = regra_da(p, v, m)?;
    let todos = montar::escolhidos(v, m);
    let fixo = |i: usize| nao_se_mexe(p, &v[i]);
    // Umas palavras soltas de quem filma não são a voz do vídeo.
    let (fica, falados): (Vec<usize>, Vec<usize>) = todos.iter().copied().partition(|&i| v[i].ouve.is_empty() || fixo(i));
    if fica.is_empty() {
        return None;
    }
    let ha = |i: usize| { let (de, ate) = montar::o_que_fica(v, m, i); ate - de };
    let cenario = cenarios(v, m, &fica);
    let inteiro = |i: usize| !m.cortados.contains(&(i as u32 + 1));
    // De cada cenário, o que tem a melhor imagem, sem frascos cortados pela borda e com mais por onde cortar; entre iguais, o que a IA pôs primeiro.
    let vale = |i: usize| (fixo(i), m.melhor_visto.contains_key(&(i as u32 + 1)) || !v[i].melhores().is_empty(), ha(i) >= r.plano_ms.0, inteiro(i), ha(i).min(r.plano_ms.1));
    let mut ordem: Vec<usize> = Vec::new();
    let mut repetidos: Vec<usize> = Vec::new();
    for (k, &i) in fica.iter().enumerate() {
        let ganha = (0..fica.len()).filter(|&j| cenario[j] == cenario[k]).fold(k, |g, j| if vale(fica[j]) > vale(fica[g]) || (vale(fica[j]) == vale(fica[g]) && j < g) { j } else { g });
        // Onde ele repôs um plano, quis os dois.
        let quis = (0..fica.len()).any(|j| cenario[j] == cenario[k] && montar::reposto(p, &v[fica[j]]));
        if ganha == k || quis || fixo(i) { ordem.push(i) } else { repetidos.push(i) }
    }
    let (perto, gama) = (|i: usize| a_distancia(m, i, "pormenor"), |i: usize| a_distancia(m, i, "gama"));
    let cores = |i: usize| m.cores.get(&(i as u32 + 1)).copied().unwrap_or(0);
    let mexe = !aprendido.contains(aprender::ORDEM);
    let antes = ordem.clone();
    if mexe {
        // Acaba na gama toda e abre no pormenor. Sem um destes, fica como a IA o pôs. A gama é o plano que mostra mais cores com tudo inteiro:
        // quatro frascos abertos dizem mais do que quatro tampas.
        // Os pedaços de um vídeo já montado seguem-se uns aos outros: não se tira nenhum do sítio.
        let anda = |i: usize| !fixo(i) || montar::reposto(p, &v[i]);
        let fim = (0..ordem.len()).filter(|&k| anda(ordem[k])).filter(|&k| gama(ordem[k]) || (cores(ordem[k]) > 1 && !perto(ordem[k])));
        if let Some(k) = fim.max_by_key(|&k| (inteiro(ordem[k]), cores(ordem[k]), gama(ordem[k]), k)) {
            let i = ordem.remove(k);
            ordem.push(i);
        }
        if let Some(k) = ordem.iter().position(|&i| perto(i) && anda(i)).filter(|&k| k + 1 < ordem.len() || ordem.len() == 1) {
            let i = ordem.remove(k);
            ordem.insert(0, i);
        }
    }
    // A mais: saem do meio os que têm menos por onde escolher.
    let mut a_mais: Vec<usize> = Vec::new();
    let cabem = r.planos + ordem.iter().filter(|&&i| fixo(i)).count();
    while ordem.len() > cabem {
        let Some(k) = (1..ordem.len() - 1).rev().filter(|&k| !fixo(ordem[k])).min_by_key(|&k| vale(ordem[k])) else { break };
        a_mais.push(ordem.remove(k));
    }
    let mudou = mexe && ordem.iter().ne(antes.iter().filter(|i| ordem.contains(i)));
    dar_tempo(p, v, m, &ordem, r, aprendido);
    let numeros = |x: &[usize]| x.iter().map(|&i| i as u32 + 1).collect::<Vec<u32>>();
    m.ordem = numeros(&ordem);
    m.frases.retain(|f| m.ordem.contains(&f.pedaco));
    if mudou {
        m.porque_da_ordem = "Abre no pormenor e acaba com a gama toda à vista, quando a há.".into();
    }
    for (saem, titulo, porque, saiu) in [
        (falados, "Tirei conversa solta", "Num vídeo de produto sem ninguém a explicar, umas palavras soltas são de quem filma", "a_mais"),
        (a_mais, "Deixei planos a mais de fora", "Com mais planos cada um passava depressa demais", "a_mais"),
        (repetidos, "Fiquei com um plano de cada cenário", "Mostravam o mesmo, no mesmo sítio, e pareciam repetidos", "repete"),
    ] {
        if !saem.is_empty() {
            m.fora.insert(0, Fora { pedacos: numeros(&saem), titulo: titulo.into(), porque: porque.into(), saiu: saiu.into() });
        }
    }
    let total = quanto_dura(v, m, &ordem);
    (total < r.total_ms.0 * 3 / 4).then(|| {
        let n = ordem.len();
        format!("Só há {n} {} bem {}: o vídeo ficou com {}. Para ficar maior sem repetir, falta filmar outros.", if n == 1 { "cenário" } else { "cenários diferentes" }, if n == 1 { "filmado" } else { "filmados" }, seg(total))
    })
}

#[cfg(test)]
#[path = "publicidade_testes.rs"]
mod testes;
