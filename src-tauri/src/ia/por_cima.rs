//! Planos do trabalho por cima de quem fala: ouve-se a pessoa e vê-se outra coisa (`Clip::por_cima`).
//!
//! A IA diz que pedaço vai por cima de que fala e a partir de que palavras (`montar::Montagem::por_cima`). O computador confirma, já com os
//! cortes no sítio, e guarda cada um numa escolha com `area: "por_cima"`. O pedido está em tempo do bruto do som: quando a linha do tempo se
//! monta outra vez, ou os cortes vão às batidas, tiram-se todos, mexe-se só em quem fala, e voltam a pôr-se (`levantar` e `pousar`).

use std::collections::HashMap;
use std::ops::Range;

use serde::Serialize;

use super::montar::{self, curto, em_comum, seg, Montagem, Pedaco};
use super::objectivo::{self, PorCimaDaFicha};
use crate::camaras::MINIMO_MS;
use crate::corte::sugerir::{self, Afinacao};
use crate::projecto::ia::{Decisao, PedidoPorCima, TrechoDoBruto};
use crate::projecto::{AjusteDeCor, Clip, LinhaDoTempo, Palavra, PorCima, Projecto, TipoFaixa};

pub const AREA: &str = "por_cima";
/// Um corte da fala a menos disto de uma ponta tapa-se: a ponta vai até ele, ou afasta-se.
const AO_PE_DO_CORTE_MS: i64 = 600;
/// Entra um nada antes da palavra: quem ouve já está a ver do que se fala.
const ANTES_DA_PALAVRA_MS: i64 = 150;
/// O princípio e o fim do vídeo são da cara de quem fala.
const PRIMEIROS_MS: i64 = 3000;
const ULTIMOS_MS: i64 = 1500;
/// Uma parte mais curta do que isto não vale um plano na linha do tempo.
const LASCA_MS: i64 = 200;

// ───────────────────────── Tirar e pôr ─────────────────────────

/// Um plano que estava por cima, para se voltar a pôr. `ids`: os nomes dos planos que ocupava, um por cada lado dos cortes que atravessava.
#[derive(Debug, Clone, PartialEq)]
pub struct Pousado {
    ids: Vec<String>,
    cor: Option<AjusteDeCor>,
    pedido: PedidoPorCima,
}

fn nome(base: &str, n: usize) -> String {
    format!("{base}-p{}", n + 1)
}
fn base(id: &str) -> &str {
    id.rsplit_once("-p").filter(|x| !x.1.is_empty() && x.1.bytes().all(|b| b.is_ascii_digit())).map_or(id, |x| x.0)
}
/// Quem fala, depois de um plano por cima que lhe ficou a meio.
fn depois(base: &str) -> String {
    format!("{base}-d")
}

fn encostar(clips: &mut [Clip]) {
    let mut posicao = 0;
    for c in clips {
        c.posicao_ms = posicao;
        posicao += c.duracao_ms();
    }
}

/// Os planos sem os que estão por cima (só os que `quais` disser), com quem fala outra vez inteiro e com o nome que tinha.
pub fn levantar(clips: &[Clip], quais: impl Fn(&Clip) -> bool) -> (Vec<Clip>, Vec<Pousado>) {
    let mut v: Vec<Clip> = Vec::with_capacity(clips.len());
    let mut tirados: Vec<Pousado> = Vec::new();
    // O que se tirou mesmo antes: a base do nome dele e o instante do ficheiro em que a imagem ia.
    let mut antes: Option<(String, i64)> = None;
    // Uma metade que se juntou à outra deixa de ter nome: quem o apontava passa a apontar para a que ficou.
    let mut outro_nome: HashMap<String, String> = HashMap::new();
    for c in clips {
        let mut c = c.clone();
        if let Some(x) = &mut c.por_cima {
            if let Some(n) = outro_nome.get(&x.plano) {
                x.plano = n.clone();
            }
        }
        let tira = c.por_cima.is_some() && quais(&c);
        let Some(x) = c.por_cima.take_if(|_| tira) else {
            match (v.last_mut(), &antes) {
                (Some(u), Some((b, _))) if u.segue_se(&c) && (c.id == u.id || c.id == depois(b)) => {
                    if c.id == u.id {
                        u.cor = c.cor;
                    } else {
                        outro_nome.insert(c.id, u.id.clone());
                    }
                    u.saida_ms = c.saida_ms;
                }
                _ => v.push(c),
            }
            antes = None;
            continue;
        };
        let fim = x.inicio_ms + c.duracao_ms();
        match tirados.last_mut().filter(|u| antes.as_ref().is_some_and(|a| a.1 == x.inicio_ms) && u.pedido.de.bruto_id == x.bruto_id && u.pedido.bruto_id == c.bruto_id) {
            Some(u) => {
                u.ids.push(c.id.clone());
                (u.pedido.fim_ms, u.pedido.de.fim_ms) = (c.saida_ms, fim);
            }
            None => tirados.push(Pousado {
                ids: vec![c.id.clone()],
                cor: c.cor,
                pedido: PedidoPorCima { bruto_id: c.bruto_id.clone(), inicio_ms: c.entrada_ms, fim_ms: c.saida_ms, de: TrechoDoBruto { bruto_id: x.bruto_id, inicio_ms: x.inicio_ms, fim_ms: fim } },
            }),
        }
        antes = Some((base(&c.id).to_string(), fim));
        let livre = !x.plano.is_empty() && !v.iter().any(|y| y.id == x.plano);
        let cara = Clip { id: if livre { x.plano.clone() } else { c.id.clone() }, cor: x.cor, ..c };
        match v.last_mut() {
            Some(u) if u.id == x.plano && u.segue_se(&cara) => u.saida_ms = cara.saida_ms,
            _ => v.push(cara),
        }
    }
    encostar(&mut v);
    (v, tirados)
}

/// Os planos seguidos por cima dos quais isto pode ir: começa no que tem o princípio do trecho e continua enquanto for a mesma pessoa mais
/// à frente na conversa.
fn corrida(clips: &[Clip], x: &PedidoPorCima) -> Range<usize> {
    let serve = |c: &Clip| c.bruto_id == x.bruto_id && c.por_cima.is_none();
    let tem = |c: &Clip| serve(c) && em_comum((x.inicio_ms, x.fim_ms), (c.entrada_ms, c.saida_ms)) > 0;
    let Some(de) = (0..clips.len()).filter(|&i| tem(&clips[i])).min_by_key(|&i| clips[i].entrada_ms) else { return 0..0 };
    let mut ate = de + 1;
    while clips.get(ate).is_some_and(|c| serve(c) && c.entrada_ms >= clips[ate - 1].saida_ms && c.entrada_ms < x.fim_ms) {
        ate += 1;
    }
    de..ate
}

/// Onde começa cada plano da corrida, e onde acaba o último, em ms da linha do tempo.
fn cortes(clips: &[Clip], quais: &Range<usize>) -> Vec<i64> {
    let mut t: i64 = clips[..quais.start].iter().map(Clip::duracao_ms).sum();
    let mut v = vec![t];
    for c in &clips[quais.clone()] {
        t += c.duracao_ms();
        v.push(t);
    }
    v
}
fn na_linha(c: &Clip, inicio: i64, no_som: i64) -> i64 {
    inicio + ((no_som.clamp(c.entrada_ms, c.saida_ms) - c.entrada_ms) as f64 / c.velocidade).round() as i64
}
/// O contrário, num plano que ocupa `(i, f)` na linha do tempo. Nas pontas é a entrada e a saída dele, sem arredondar.
fn no_som(c: &Clip, (i, f): (i64, i64), t: i64) -> i64 {
    if t <= i {
        c.entrada_ms
    } else if t >= f {
        c.saida_ms
    } else {
        c.entrada_ms + ((t - i) as f64 * c.velocidade).round() as i64
    }
}

/// As pontas, sem deixar a cara a aparecer um instante entre este plano e um corte, nem uma lasca dele do outro lado. `None` = não cabe.
fn assentar(cortes: &[i64], (s, e): (i64, i64), folga: i64, (minimo, maximo): (i64, i64)) -> Option<(i64, i64)> {
    let s = match (cortes.iter().rev().find(|c| **c <= s && s - **c < folga), cortes.iter().find(|c| **c > s && **c - s < LASCA_MS)) {
        (Some(c), _) | (None, Some(c)) => *c,
        _ => s,
    };
    let e = e.min(s + maximo);
    let e = match (cortes.iter().find(|c| **c >= e && **c - e < folga), cortes.iter().rev().find(|c| **c < e && e - **c < LASCA_MS)) {
        (Some(c), _) if c - s <= maximo => *c,
        (Some(c), _) => c - folga,
        (None, Some(c)) => *c,
        _ => e,
    };
    (e - s >= minimo).then_some((s, e))
}

/// Põe um plano por cima. Nada muda no que se ouve; onde atravessa um corte, o segundo lado continua a imagem do primeiro.
fn por(clips: &[Clip], x: &Pousado) -> Option<(Vec<Clip>, Vec<String>)> {
    let quais = corrida(clips, &x.pedido);
    if quais.is_empty() {
        return None;
    }
    let cortes = cortes(clips, &quais);
    let ponta = |k: usize, t: i64| na_linha(&clips[quais.start + k], cortes[k], t);
    let pontas = (ponta(0, x.pedido.inicio_ms), ponta(quais.len() - 1, x.pedido.fim_ms));
    let (s, e) = assentar(&cortes, pontas, MINIMO_MS, (MINIMO_MS, x.pedido.de.fim_ms - x.pedido.de.inicio_ms))?;
    let da_casa = base(&x.ids[0]).to_string();
    let (mut v, mut ids, mut imagem) = (clips[..quais.start].to_vec(), Vec::new(), x.pedido.de.inicio_ms);
    for (k, c) in clips[quais.clone()].iter().enumerate() {
        let (i, f) = (s.max(cortes[k]), e.min(cortes[k + 1]));
        if f <= i {
            v.push(c.clone());
            continue;
        }
        let (a, b) = (no_som(c, (cortes[k], cortes[k + 1]), i), no_som(c, (cortes[k], cortes[k + 1]), f));
        if a > c.entrada_ms {
            v.push(c.com_trecho(c.entrada_ms, a));
        }
        let id = x.ids.get(ids.len()).cloned().unwrap_or_else(|| nome(&da_casa, ids.len()));
        let por_cima = PorCima { bruto_id: x.pedido.de.bruto_id.clone(), inicio_ms: imagem, plano: c.id.clone(), cor: c.cor, continua: false };
        let parte = Clip { id: id.clone(), cor: x.cor, por_cima: Some(por_cima), ..c.com_trecho(a, b) };
        imagem += parte.duracao_ms();
        ids.push(id);
        v.push(parte);
        if b < c.saida_ms {
            let id = if a > c.entrada_ms { depois(&da_casa) } else { c.id.clone() };
            v.push(Clip { id, ..c.com_trecho(b, c.saida_ms) });
        }
    }
    v.extend_from_slice(&clips[quais.end..]);
    encostar(&mut v);
    Some((v, ids))
}

/// Volta a pôr o que se levantou. O que já não cabe (a fala por baixo saiu, ou ficou curta demais) não volta.
pub fn pousar(clips: Vec<Clip>, quais: &[Pousado]) -> Vec<Clip> {
    quais.iter().fold(clips, |v, x| por(&v, x).map_or(v, |r| r.0))
}

/// Os que as escolhas feitas mandam pôr.
fn das_escolhas(p: &Projecto) -> Vec<Pousado> {
    let clips = clips_de(p);
    // A cor que já lhe deram fica com ele.
    let cor = |d: &Decisao| clips.iter().find(|c| e_da_escolha(d, c)).and_then(|c| c.cor);
    p.ia.decisoes.iter().filter(|d| d.area == AREA && d.estado == "feita" && tem_bruto(p, d)).filter_map(|d| Some(Pousado { cor: cor(d), ..pousado(d)? })).collect()
}
fn tem_bruto(p: &Projecto, d: &Decisao) -> bool {
    d.por_cima.as_ref().is_some_and(|x| p.brutos.iter().any(|b| b.id == x.de.bruto_id))
}
fn pousado(d: &Decisao) -> Option<Pousado> {
    Some(Pousado { ids: vec![nome(&d.id, 0)], cor: None, pedido: d.por_cima.clone()? })
}

/// A linha do tempo montada do zero, com os planos por cima das escolhas feitas.
pub fn montada(p: &Projecto, a: &Afinacao) -> LinhaDoTempo {
    let mut l = sugerir::montar_linha_do_tempo(p, a);
    if let Some(f) = l.faixas.iter_mut().find(|f| f.tipo == TipoFaixa::Video) {
        f.clips = pousar(std::mem::take(&mut f.clips), &das_escolhas(p));
    }
    l
}

/// O projecto sem planos por cima, e o que se tirou. Cada um pode voltar a crescer até onde a escolha dele deixa.
pub fn levantado(p: &Projecto) -> (Projecto, Vec<Pousado>) {
    let mut q = p.clone();
    let mut tirados = Vec::new();
    if let Some(f) = q.linha_do_tempo.faixas.iter_mut().find(|f| f.tipo == TipoFaixa::Video) {
        if f.clips.iter().all(|c| c.por_cima.is_none()) {
            return (q, tirados);
        }
        f.clips.sort_by_key(|c| c.posicao_ms);
        (f.clips, tirados) = levantar(&f.clips, |_| true);
    }
    for x in &mut tirados {
        let dele = p.ia.decisoes.iter().filter_map(|d| d.por_cima.as_ref()).find(|y| mesmo(y, &x.pedido));
        x.pedido.de.fim_ms = dele.map_or(x.pedido.de.fim_ms, |y| y.de.fim_ms.max(x.pedido.de.fim_ms));
    }
    (q, tirados)
}

/// É o mesmo plano por cima da mesma fala, ainda que alguém lhe tenha mexido nas pontas.
fn mesmo(a: &PedidoPorCima, b: &PedidoPorCima) -> bool {
    a.bruto_id == b.bruto_id && em_comum((a.inicio_ms, a.fim_ms), (b.inicio_ms, b.fim_ms)) > 0 && mesma_imagem(&a.de, &b.de)
}
fn mesma_imagem(a: &TrechoDoBruto, b: &TrechoDoBruto) -> bool {
    a.bruto_id == b.bruto_id && em_comum((a.inicio_ms, a.fim_ms), (b.inicio_ms, b.fim_ms)) > 0
}
fn do_clip(c: &Clip) -> Option<PedidoPorCima> {
    let x = c.por_cima.as_ref()?;
    let de = TrechoDoBruto { bruto_id: x.bruto_id.clone(), inicio_ms: x.inicio_ms, fim_ms: x.inicio_ms + c.duracao_ms() };
    Some(PedidoPorCima { bruto_id: c.bruto_id.clone(), inicio_ms: c.entrada_ms, fim_ms: c.saida_ms, de })
}
fn e_da_escolha(d: &Decisao, c: &Clip) -> bool {
    d.area == AREA && d.por_cima.as_ref().zip(do_clip(c)).is_some_and(|(a, b)| mesmo(a, &b))
}

// ───────────────────────── Confirmar ─────────────────────────

fn e_da_fala(p: &Projecto, c: &Clip) -> bool {
    palavras(p, &c.bruto_id).iter().any(|w| em_comum((w.inicio_ms, w.fim_ms), (c.entrada_ms, c.saida_ms)) > 0)
}
fn palavras<'a>(p: &'a Projecto, bruto_id: &str) -> &'a [Palavra] {
    p.corte.transcricoes.iter().find(|t| t.bruto_id == bruto_id).map(|t| t.palavras.as_slice()).unwrap_or_default()
}

/// Onde estas palavras da IA se dizem, dentro do trecho: um nada antes da primeira. Sem acentos nem pontuação, que ela troca.
pub fn onde_se_diz(p: &Projecto, fala: &TrechoDoBruto, desde: &str) -> Option<i64> {
    let limpa = |t: &str| super::ver::etiqueta(t);
    let quer: Vec<String> = desde.split_whitespace().map(limpa).filter(|x| !x.is_empty()).collect();
    let ditas: Vec<(String, i64)> = palavras(p, &fala.bruto_id)
        .iter()
        .filter(|w| (fala.inicio_ms..fala.fim_ms).contains(&((w.inicio_ms + w.fim_ms) / 2)))
        .map(|w| (limpa(&w.texto), w.inicio_ms))
        .filter(|x| !x.0.is_empty())
        .collect();
    if quer.is_empty() {
        return None;
    }
    ditas.windows(quer.len()).find(|v| v.iter().zip(&quer).all(|(a, b)| &a.0 == b)).map(|v| (v[0].1 - ANTES_DA_PALAVRA_MS).max(0))
}

/// O que a IA pediu, com as regras do objectivo e os cortes como estão. Volta cada pedido com as pontas certas, ou porque não se põe.
pub fn confirmar(p: &Projecto, clips: &[Clip], pedidos: &[PedidoPorCima], r: &PorCimaDaFicha) -> Vec<Result<PedidoPorCima, &'static str>> {
    let [minimo, maximo] = r.dura_ms;
    let mut t = 0;
    // O que já está por cima conta para tudo.
    let mut ocupado: Vec<(i64, i64)> = Vec::new();
    let mut fala = 0;
    for c in clips {
        let dura = c.duracao_ms();
        if c.por_cima.is_some() {
            ocupado.push((t, t + dura));
        }
        if e_da_fala(p, c) {
            fala += dura;
        }
        t += dura;
    }
    let total = t;
    let mut tapado: i64 = ocupado.iter().map(|x| x.1 - x.0).sum();
    let cabe = (fala as f64 * r.parte) as i64;

    // Onde cada um entrava, pela ordem do vídeo.
    let entra = |x: &PedidoPorCima| {
        let palavra = PedidoPorCima { fim_ms: x.inicio_ms + ANTES_DA_PALAVRA_MS + 50, ..x.clone() };
        let de = corrida(clips, &palavra).start;
        corrida(clips, &palavra).next()?;
        // Daqui para a frente, tudo o que essa pessoa diz de seguida.
        let quais = de..corrida(&clips[de..], &PedidoPorCima { inicio_ms: clips[de].entrada_ms, fim_ms: i64::MAX, ..x.clone() }).len() + de;
        let cortes = cortes(clips, &quais);
        let s = na_linha(&clips[de], cortes[0], x.inicio_ms);
        Some((s, quais, cortes))
    };
    let mut fila: Vec<(usize, i64, Range<usize>, Vec<i64>)> = pedidos.iter().enumerate().filter_map(|(i, x)| entra(x).map(|(s, q, c)| (i, s, q, c))).collect();
    fila.sort_by_key(|x| x.1);
    let mut feito: Vec<Result<PedidoPorCima, &'static str>> = vec![Err("a frase em que entrava saiu do vídeo"); pedidos.len()];
    for (n, (i, s, quais, cortes)) in fila.iter().enumerate() {
        let (s, x) = (*s, &pedidos[*i]);
        let dela = |w: &&Palavra| clips[quais.clone()].iter().any(|c| em_comum((w.inicio_ms, w.fim_ms), (c.entrada_ms, c.saida_ms)) > 0);
        let fim_da_fala = palavras(p, &x.bruto_id).iter().filter(dela).map(|w| w.fim_ms).max().and_then(|f| {
            let k = quais.clone().rev().find(|&k| clips[k].entrada_ms < f)?;
            Some(na_linha(&clips[k], cortes[k - quais.start], f))
        });
        let mut ate = (total - ULTIMOS_MS).min(fim_da_fala.unwrap_or(0));
        // Se o seguinte ainda couber, este acaba a tempo de se ver a cara entre os dois.
        let seguinte = fila.get(n + 1).map(|y| y.1 - r.cara_ms).filter(|a| a - s >= minimo);
        let outros = ocupado.iter().filter(|y| y.0 > s).map(|y| y.0 - r.cara_ms);
        ate = outros.chain(seguinte).fold(ate, i64::min);
        let imagem = x.de.fim_ms - x.de.inicio_ms;
        let porque = |s: i64| {
            if s < PRIMEIROS_MS {
                Some("calhava nos primeiros segundos, que são da cara de quem fala")
            } else if ocupado.iter().any(|y| y.0 <= s && s < y.1 + r.cara_ms) {
                Some("ficava colado a outro plano por cima")
            } else {
                None
            }
        };
        let r = if let Some(x) = porque(s) {
            Err(x)
        } else if imagem < minimo {
            Err("tem pouca imagem que se aproveite")
        } else if cabe - tapado < minimo {
            Err("a cara de quem fala já estava tapada tempo que chegue")
        } else if ate - s < minimo {
            Err("não havia fala que chegasse por baixo dele")
        } else {
            let maximo = maximo.min(imagem).min(cabe - tapado).min(ate - s);
            assentar(cortes, (s, s + maximo), AO_PE_DO_CORTE_MS, (minimo, maximo)).filter(|x| porque(x.0).is_none()).ok_or("não cabia ali sem a cara aparecer só um instante")
        };
        feito[*i] = r.map(|(s, e)| {
            ocupado.push((s, e));
            tapado += e - s;
            let ponta = |t: i64, k: usize| no_som(&clips[quais.start + k], (cortes[k], cortes[k + 1]), t);
            let de = cortes[1..].iter().position(|c| s < *c).unwrap_or(0);
            let ate = cortes[1..].iter().position(|c| e <= *c).unwrap_or(quais.len() - 1);
            PedidoPorCima { inicio_ms: ponta(s, de), fim_ms: ponta(e, ate), ..x.clone() }
        });
    }
    feito
}

// ───────────────────────── O que a IA escolhe ─────────────────────────

/// O que se junta ao pedido da montagem. Vazio se o objectivo não os leva, ou se não há com quê: tem de haver quem fale e o que mostrar.
pub fn o_que_se_pede(p: &Projecto, v: &[Pedaco]) -> String {
    let Some(r) = &objectivo::do_projecto(p).por_cima else { return String::new() };
    if !v.iter().any(|x| !x.ouve.is_empty()) || !v.iter().any(|x| x.ouve.is_empty() && !x.nao_presta()) {
        return String::new();
    }
    format!(
        "\n\nPlanos por cima de quem fala: um pedaço sem fala também se pode ver enquanto se ouve outro com fala. Põe-no em `por_cima`, e nunca \
         também em `ordem` nem em `fora`: `pedaco` é o que se vê, `fala` é o pedaço que se ouve, e `desde` são 2 a 5 palavras seguidas \
         copiadas dessa fala, onde ele entra.\n\
         - Tem de mostrar o que se está a dizer nesse momento. Se nada o mostra, não ponhas nada.\n\
         - Nunca por cima da primeira frase do vídeo nem da última.\n\
         - Nunca um plano que dê a entender uma coisa que a pessoa não disse.\n\
         - Prefere os sítios em que se cortou a fala: o plano tapa o salto.\n\
         - Cada um dura entre {} e {}, com pelo menos {} da cara de quem fala entre dois, e todos juntos tapam no máximo {:.0} % da fala.\n\
         - Cada pedaço serve uma vez. O que precisa de ser visto com calma, sem ninguém a falar, fica em `ordem`.",
        seg(r.dura_ms[0]), seg(r.dura_ms[1]), seg(r.cara_ms), r.parte * 100.0
    )
}

/// Os planos por cima que a IA pediu e que servem, cada um com o número do pedaço que se vê; e os que não servem, com o motivo. `ordem`: os
/// pedaços que ficam no vídeo. `livre`: o Davi não o repôs para se ver sozinho. `respondido`: já disse o que quer dele.
pub fn escolher(p: &Projecto, v: &[Pedaco], m: &Montagem, ordem: &[usize], livre: impl Fn(usize) -> bool, respondido: impl Fn(usize) -> bool) -> (Vec<(usize, PedidoPorCima)>, Vec<(usize, &'static str)>) {
    let (mut pedidos, mut nao): (Vec<(usize, PedidoPorCima)>, Vec<(usize, &'static str)>) = (vec![], vec![]);
    let Some(r) = objectivo::do_projecto(p).por_cima.as_ref().filter(|_| !m.por_cima.is_empty()) else { return (vec![], vec![]) };
    let indice = |x: u32| (x as usize).checked_sub(1).filter(|&i| i < v.len());
    for x in &m.por_cima {
        let Some(i) = indice(x.pedaco).filter(|&i| v[i].ouve.is_empty() && livre(i) && !v[i].nao_presta()) else { continue };
        if pedidos.iter().any(|y| y.0 == i) {
            continue;
        }
        let pedido = || {
            let f = indice(x.fala).filter(|f| ordem.contains(f) && !v[*f].ouve.is_empty()).ok_or("a frase em que entrava saiu do vídeo")?;
            let inicio_ms = onde_se_diz(p, &v[f].trecho(), &x.desde).ok_or("não encontrei as palavras em que entrava")?;
            if marca_so_dele(&v[i], &v[f]) && !respondido(i) {
                return Err("lê-se nele a marca de outros");
            }
            let de = o_que_se_ve(p, v, m, i, r.dura_ms[1]).ok_or("não tem imagem")?;
            if ja_decidido(p, &de) {
                return Err("já o tinhas tirado de lá");
            }
            Ok(PedidoPorCima { bruto_id: v[f].bruto_id.clone(), inicio_ms, fim_ms: inicio_ms + de.fim_ms - de.inicio_ms, de })
        };
        match pedido() {
            Ok(x) => pedidos.push((i, x)),
            Err(porque) => nao.push((i, porque)),
        }
    }
    // A linha do tempo como vai ficar, ainda sem as batidas da música. Quem vai por cima já não conta.
    let mut clips: Vec<Clip> = Vec::new();
    for &i in ordem.iter().filter(|i| !pedidos.iter().any(|x| x.0 == **i)) {
        let (entrada_ms, saida_ms) = montar::o_que_fica(v, m, i);
        let c = Clip { id: i.to_string(), bruto_id: v[i].bruto_id.clone(), entrada_ms, saida_ms, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None };
        match clips.last_mut().filter(|u| u.segue_se(&c)) {
            Some(u) => u.saida_ms = saida_ms,
            None => clips.push(c),
        }
    }
    let quer: Vec<PedidoPorCima> = pedidos.iter().map(|x| x.1.clone()).collect();
    let mut sim = Vec::new();
    for ((i, pedido), certo) in pedidos.into_iter().zip(confirmar(p, &clips, &quer, r)) {
        match certo {
            // As pontas acertam-se outra vez no fim, com os cortes nas batidas: guarda-se a palavra em que entra.
            Ok(x) => sim.push((i, PedidoPorCima { fim_ms: x.fim_ms, ..pedido })),
            Err(porque) => nao.push((i, porque)),
        }
    }
    (sim, nao)
}

/// Lê-se nele uma marca de fora que não está já em quem fala. A da camisola da pessoa vê-se o vídeo todo: não é por ela que se deixa de mostrar outro plano.
fn marca_so_dele(x: &Pedaco, fala: &Pedaco) -> bool {
    let marcas = |x: &Pedaco| -> Vec<String> { x.planos.iter().flat_map(|y| &y.marcas_de_outros).map(|m| super::ver::etiqueta(m)).collect() };
    let da_fala = marcas(fala);
    marcas(x).iter().any(|m| !da_fala.contains(m))
}

/// O trecho do pedaço que vale a pena ver: sem o que não se aproveita, e à volta da melhor imagem.
fn o_que_se_ve(p: &Projecto, v: &[Pedaco], m: &Montagem, i: usize, maximo: i64) -> Option<TrechoDoBruto> {
    let (x, (de, ate)) = (&v[i], montar::o_que_fica(v, m, i));
    let mut bons = Vec::new();
    let mut t = de;
    for (a, b) in montar::maus(p, &x.bruto_id, de, ate).into_iter().chain([(ate, ate)]) {
        bons.push((t, a));
        t = b;
    }
    let melhor = x.melhores().into_iter().chain(m.melhor_visto.get(&(i as u32 + 1)).copied());
    let (bom, meio) = melhor
        .filter_map(|t| bons.iter().find(|b| (b.0..b.1).contains(&t)).map(|b| (*b, t)))
        .max_by_key(|x| x.0 .1 - x.0 .0)
        .or_else(|| bons.iter().max_by_key(|b| b.1 - b.0).map(|b| (*b, (b.0 + b.1) / 2)))?;
    let (entrada_ms, saida_ms) = montar::a_volta_de(bom, meio, maximo);
    // Numa aula com várias câmaras, o ficheiro do som pode nem ter imagem.
    let c = Clip { id: String::new(), bruto_id: x.bruto_id.clone(), entrada_ms, saida_ms, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None };
    let c = crate::camaras::imagem(p, &c);
    p.brutos.iter().any(|b| b.id == c.bruto_id && crate::camaras::tem_imagem(b)).then_some(TrechoDoBruto { bruto_id: c.bruto_id, inicio_ms: c.entrada_ms, fim_ms: c.saida_ms })
}

// ───────────────────────── As escolhas ─────────────────────────

/// A escolha de um plano por cima, ainda por fazer: põe-se depois de os cortes estarem no sítio (`aplicar`).
pub fn proposta(pedido: PedidoPorCima, viu: String, ouviu: String) -> Decisao {
    let titulo = if viu.is_empty() { "Mostrei outro plano enquanto se fala".into() } else { format!("Mostrei «{}» enquanto se fala", curto(&viu, 50)) };
    Decisao { id: crate::projecto::novo_id(), area: AREA.into(), titulo, viu, ouviu, estado: "proposta".into(), por_cima: Some(pedido), ..Default::default() }
}

/// O Davi já tirou este plano de cima da fala, ou trancou-o onde está: a IA não o torna a pôr.
pub fn ja_decidido(p: &Projecto, de: &TrechoDoBruto) -> bool {
    p.ia.decisoes.iter().filter(|d| d.area == AREA && !da_ia(d)).filter_map(|d| d.por_cima.as_ref()).any(|x| mesma_imagem(&x.de, de))
}
/// Uma escolha que a IA pode refazer.
pub fn da_ia(d: &Decisao) -> bool {
    d.area == AREA && !d.trancada && matches!(d.estado.as_str(), "feita" | "proposta")
}

#[derive(Debug, Clone, Serialize)]
pub struct Postos {
    pub clips: Vec<Clip>,
    pub decisoes: Vec<Decisao>,
    /// Quantos se puseram agora.
    pub postos: usize,
    pub avisos: Vec<String>,
}

fn clips_de(p: &Projecto) -> Vec<Clip> {
    let mut v = p.linha_do_tempo.faixas.iter().find(|f| f.tipo == TipoFaixa::Video).map(|f| f.clips.clone()).unwrap_or_default();
    v.sort_by_key(|c| c.posicao_ms);
    v
}

/// Põe os que a montagem deixou propostos, já com os cortes nas batidas. O que ali não couber fica de fora, e diz-se porquê.
pub fn aplicar(p: &Projecto) -> Postos {
    let mut r = Postos { clips: clips_de(p), decisoes: p.ia.decisoes.clone(), postos: 0, avisos: vec![] };
    let quer: Vec<PedidoPorCima> = r.decisoes.iter().filter(|d| d.area == AREA && d.estado == "proposta").filter_map(|d| d.por_cima.clone()).collect();
    let confirmados = match &objectivo::do_projecto(p).por_cima {
        Some(regras) => confirmar(p, &r.clips, &quer, regras),
        None => vec![Err("este objectivo não os leva"); quer.len()],
    };
    let mut resposta = confirmados.into_iter();
    let mut clips = std::mem::take(&mut r.clips);
    r.decisoes.retain_mut(|d| {
        if d.area != AREA || d.estado != "proposta" || d.por_cima.is_none() {
            return true;
        }
        let posto = resposta.next().unwrap_or(Err("")).and_then(|x| {
            d.por_cima = Some(x);
            pousado(d).and_then(|x| por(&clips, &x)).ok_or("não cabia ali")
        });
        match posto {
            Ok((v, ids)) => {
                let dura: i64 = v.iter().filter(|c| ids.contains(&c.id)).map(Clip::duracao_ms).sum();
                (clips, d.clip_ids, d.estado) = (v, ids, "feita".into());
                d.fez = format!("Vê-se {} por cima de quem fala. O som não mudou.", seg(dura));
                r.postos += 1;
                true
            }
            Err(porque) => {
                r.avisos.push(format!("Um plano que ia por cima de quem fala ficou de fora: {porque}"));
                false
            }
        }
    });
    r.clips = clips;
    r
}

/// Desfaz uma escolha destas, ou volta a pô-la. Quem fala volta a ver-se inteiro, e nada mais muda.
pub fn desfazer(p: &Projecto, id: &str) -> Postos {
    let mut r = Postos { clips: clips_de(p), decisoes: p.ia.decisoes.clone(), postos: 0, avisos: vec![] };
    let Some(d) = r.decisoes.iter_mut().find(|d| d.id == id && d.area == AREA) else { return r };
    if d.estado == "feita" {
        r.clips = levantar(&r.clips, |c| e_da_escolha(d, c)).0;
        d.estado = "desfeita".into();
    } else if let Some((clips, ids)) = pousado(d).and_then(|x| por(&r.clips, &x)) {
        (r.clips, d.clip_ids, d.estado, r.postos) = (clips, ids, "feita".into(), 1);
    } else {
        r.avisos.push("Já não há fala onde este plano ia.".into());
    }
    d.trancada = false;
    r
}

/// Tira o plano por cima que se vê neste clip, com os lados todos. Se foi uma escolha da IA, fica desfeita: ela não o torna a pôr.
pub fn tirar(p: &Projecto, clip_id: &str) -> Postos {
    let clips = clips_de(p);
    let i = clips.iter().position(|c| c.id == clip_id && c.por_cima.is_some());
    if let Some(d) = i.and_then(|i| p.ia.decisoes.iter().find(|d| d.estado == "feita" && e_da_escolha(d, &clips[i]))) {
        return desfazer(p, &d.id);
    }
    let segue = |a: &Clip, b: &Clip| do_clip(a).zip(do_clip(b)).is_some_and(|(a, b)| a.de.bruto_id == b.de.bruto_id && a.de.fim_ms == b.de.inicio_ms);
    let mut dele: Vec<&str> = Vec::new();
    if let Some(i) = i {
        let de = (1..=i).rev().take_while(|&k| segue(&clips[k - 1], &clips[k])).last().map_or(i, |k| k - 1);
        let ate = (i + 1..clips.len()).take_while(|&k| segue(&clips[k - 1], &clips[k])).last().unwrap_or(i);
        dele = clips[de..=ate].iter().map(|c| c.id.as_str()).collect();
    }
    Postos { clips: levantar(&clips, |c| dele.contains(&c.id.as_str())).0, decisoes: p.ia.decisoes.clone(), postos: 0, avisos: vec![] }
}

#[tauri::command]
pub fn ia_por_cima(projecto: Projecto) -> Postos {
    aplicar(&projecto)
}
#[tauri::command]
pub fn ia_por_cima_desfazer(projecto: Projecto, id: String) -> Postos {
    desfazer(&projecto, &id)
}
#[tauri::command]
pub fn ia_por_cima_tirar(projecto: Projecto, clip_id: String) -> Postos {
    tirar(&projecto, &clip_id)
}

#[cfg(test)]
#[path = "por_cima_testes.rs"]
mod testes;
