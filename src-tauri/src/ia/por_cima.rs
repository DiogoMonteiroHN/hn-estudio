//! Planos do trabalho por cima de quem fala: ouve-se a pessoa e vê-se outra coisa (`Clip::por_cima`).
//!
//! A IA diz que pedaço vai por cima de que fala e a partir de que palavras (`montar::Montagem::por_cima`). O computador confirma, já com os
//! cortes no sítio, e guarda cada um numa escolha com `area: "por_cima"`. O pedido está em tempo do bruto do som: quando a linha do tempo se
//! monta outra vez, ou os cortes vão às batidas, tiram-se todos, mexe-se só em quem fala, e voltam a pôr-se (`levantar` e `pousar`).

use std::collections::{HashMap, HashSet};
use std::ops::Range;

use serde::Serialize;

use super::montar::{self, curto, em_comum, seg, Montagem, Pedaco};
use super::objectivo::{self, PorCimaDaFicha};
use crate::camaras::MINIMO_MS;
use crate::corte::sugerir::{self, Afinacao};
use crate::projecto::ia::{Decisao, PedidoPorCima, TrechoDoBruto};
use crate::projecto::imagem::{Estabilizacao, Movimento};
use crate::projecto::{AjusteDeCor, Clip, EstadoSugestao, LinhaDoTempo, Palavra, PorCima, Projecto, Sugestao, TipoFaixa};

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

/// Um plano que estava por cima, para se voltar a pôr tal como estava.
#[derive(Debug, Clone, PartialEq)]
pub struct Pousado {
    pedido: PedidoPorCima,
    lados: Vec<Lado>,
    /// O nome que tinha a fala que se via logo a seguir a ele.
    resto: Option<String>,
    /// A que distância das pontas estavam os cortes da fala. Uma ponta que não mudou de sítio não se encosta: foi alguém que a deixou ali.
    folgas: Option<(i64, i64)>,
}
/// Um plano na linha do tempo por cada lado dos cortes que se atravessam, e por cada divisão feita à mão. `de`: que trecho do som tapa.
#[derive(Debug, Clone, PartialEq)]
struct Lado {
    id: String,
    cor: Option<AjusteDeCor>,
    de: (i64, i64),
}

impl Pousado {
    pub fn desde(&self) -> i64 {
        self.pedido.inicio_ms
    }
    pub fn esta_em(&self, clips: &[Clip]) -> bool {
        clips.iter().filter_map(do_clip).any(|x| mesmo(&self.pedido, &x))
    }
}

fn nome(base: &str, n: usize) -> String {
    format!("{base}-p{}", n + 1)
}
fn base(id: &str) -> &str {
    id.rsplit_once("-p").filter(|x| !x.1.is_empty() && x.1.bytes().all(|b| b.is_ascii_digit())).map_or(id, |x| x.0)
}
/// Quem fala, depois de um plano por cima que lhe ficou a meio.
fn depois(base: &str, n: usize) -> String {
    if n == 0 { format!("{base}-d") } else { format!("{base}-d{}", n + 1) }
}
fn e_resto(id: &str) -> bool {
    id.rsplit_once("-d").is_some_and(|x| x.1.len() < 4 && x.1.bytes().all(|b| b.is_ascii_digit()))
}
/// O primeiro nome que ninguém tem.
fn livre(nomes: impl Fn(usize) -> String, usados: &HashSet<String>) -> String {
    (0..).map(nomes).find(|x| !usados.contains(x)).unwrap_or_default()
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
    levantar_e_juntar(clips, quais, |_, _| true)
}

/// Só os que estão por cima destes trechos de fala, ou a menos de `perto` deles: nos outros não se toca.
pub fn levantar_em(clips: &[Clip], trechos: &[(&str, i64, i64)], perto: i64) -> (Vec<Clip>, Vec<Pousado>) {
    let perto = perto.max(AO_PE_DO_CORTE_MS);
    let ali = |x: &PedidoPorCima| trechos.iter().any(|t| t.0 == x.bruto_id && t.1 - perto < x.fim_ms && t.2 + perto > x.inicio_ms);
    let tirados = levantar(clips, |_| true).1;
    let ids: HashSet<&str> = tirados.iter().filter(|x| ali(&x.pedido)).flat_map(|x| x.lados.iter().map(|l| l.id.as_str())).collect();
    levantar(clips, |c| ids.contains(c.id.as_str()))
}

/// `junta`: se a fala que se via a seguir pode ficar num só plano com a de antes. Se não pode, fica cada uma por si, como se viam.
fn levantar_e_juntar(clips: &[Clip], quais: impl Fn(&Clip) -> bool, junta: impl Fn(&Clip, &Clip) -> bool) -> (Vec<Clip>, Vec<Pousado>) {
    let tira = |c: &Clip| c.por_cima.is_some() && quais(c);
    let mut usados: HashSet<String> = clips.iter().filter(|c| !tira(c)).map(|c| c.id.clone()).collect();
    // Com cada plano de quem fala, enquanto estiver todo tapado, vai o nome do que o tapa: o dele pode já ser de outro.
    let mut v: Vec<(Clip, Option<String>)> = Vec::with_capacity(clips.len());
    let mut tirados: Vec<Pousado> = Vec::new();
    // O instante do ficheiro em que ia a imagem do que se tirou mesmo antes.
    let mut imagem: Option<i64> = None;
    // Uma metade que se juntou à outra deixa de ter nome: quem o apontava passa a apontar para a que ficou.
    let mut outro_nome: HashMap<String, String> = HashMap::new();
    for (i, c) in clips.iter().enumerate() {
        let mut c = c.clone();
        if let Some(x) = &mut c.por_cima {
            if let Some(n) = outro_nome.get(&x.plano) {
                x.plano = n.clone();
            }
        }
        let tira_se = tira(&c);
        let Some(x) = c.por_cima.take_if(|_| tira_se) else {
            match v.last_mut().filter(|(u, _)| imagem.is_some() && u.segue_se(&c) && (c.id == u.id || e_resto(&c.id))) {
                Some((u, tapado @ Some(_))) => (*u, *tapado) = (Clip { entrada_ms: u.entrada_ms, ..c }, None),
                Some((u, None)) if junta(u, &c) => {
                    u.saida_ms = c.saida_ms;
                    outro_nome.insert(c.id.clone(), u.id.clone());
                    if let Some(x) = tirados.last_mut() {
                        x.resto = Some(c.id);
                    }
                }
                _ => v.push((c, None)),
            }
            imagem = None;
            continue;
        };
        let fim = x.inicio_ms + c.duracao_ms();
        let lado = Lado { id: c.id.clone(), cor: c.cor, de: (c.entrada_ms, c.saida_ms) };
        match tirados.last_mut().map(|u| (&mut u.pedido, &mut u.lados)).filter(|(u, _)| imagem == Some(x.inicio_ms) && u.de.bruto_id == x.bruto_id && u.bruto_id == c.bruto_id && u.fim_ms <= c.entrada_ms) {
            Some((u, lados)) => {
                lados.push(lado);
                (u.fim_ms, u.de.fim_ms) = (c.saida_ms, fim);
            }
            None => {
                if let Some(u) = tirados.last_mut().filter(|_| imagem.is_some() && e_resto(&x.plano)) {
                    u.resto = Some(x.plano.clone());
                }
                let de = TrechoDoBruto { bruto_id: x.bruto_id, inicio_ms: x.inicio_ms, fim_ms: fim };
                tirados.push(Pousado { pedido: PedidoPorCima { bruto_id: c.bruto_id.clone(), inicio_ms: c.entrada_ms, fim_ms: c.saida_ms, de, ..Default::default() }, lados: vec![lado], resto: None, folgas: None });
            }
        }
        imagem = Some(fim);
        // O plano dele também se vê, e não é logo a seguir: alguém o dividiu, e isto continua o pedaço a que está encostado.
        let dividido = usados.contains(&x.plano) && clips[i + 1..].iter().find(|y| !tira(y)).is_none_or(|y| y.id != x.plano);
        let cara = Clip { id: x.plano, cor: x.cor, ..c };
        match v.last_mut() {
            Some((u, _)) if u.segue_se(&cara) && (u.id == cara.id || dividido || e_resto(&cara.id)) => u.saida_ms = cara.saida_ms,
            _ => v.push((cara, Some(clips[i].id.clone()))),
        }
    }
    let nomear = |(mut c, tapado): (Clip, Option<String>)| {
        if let Some(de_cima) = tapado.filter(|_| c.id.is_empty() || usados.contains(&c.id)) {
            c.id = livre(|n| depois(base(&de_cima), n), &usados);
        }
        usados.insert(c.id.clone());
        c
    };
    let mut v: Vec<Clip> = v.into_iter().map(nomear).collect();
    encostar(&mut v);
    // Pela ordem em que se voltam a pôr: o que já lá está também é um corte para o seguinte.
    let mut postos = v.clone();
    for i in 0..tirados.len() {
        tirados[i].folgas = onde(&postos, &tirados[i].pedido).map(|x| folgas(&x.1, x.2));
        postos = por(&postos, i, &tirados).map_or(postos, |x| x.0);
    }
    (v, tirados)
}

/// Os planos seguidos por cima dos quais isto pode ir: começa no que tem o princípio do trecho e continua enquanto for a mesma pessoa mais
/// à frente na conversa.
fn corrida(clips: &[Clip], x: &PedidoPorCima) -> Range<usize> {
    let serve = |c: &Clip| c.bruto_id == x.bruto_id && c.por_cima.is_none();
    let comum = |c: &Clip| em_comum((x.inicio_ms, x.fim_ms), (c.entrada_ms, c.saida_ms));
    // Uma fala esticada à mão pode dizer-se duas vezes: conta a que tem mais dele.
    let melhor = (0..clips.len()).filter(|&i| serve(&clips[i]) && comum(&clips[i]) > 0).min_by_key(|&i| match clips[i].entrada_ms.max(x.inicio_ms) {
        de if de == x.inicio_ms => (de, -comum(&clips[i])),
        de => (de, 0),
    });
    let Some(de) = melhor else { return 0..0 };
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
/// A corrida, os cortes dela e as pontas do pedido, na linha do tempo.
fn onde(clips: &[Clip], x: &PedidoPorCima) -> Option<(Range<usize>, Vec<i64>, (i64, i64))> {
    let quais = corrida(clips, x);
    let cortes = cortes(clips, &quais);
    let ponta = |i: usize, t: i64| na_linha(&clips[i], cortes[i - quais.start], t);
    let pontas = (ponta(quais.clone().next()?, x.inicio_ms), ponta(quais.end - 1, x.fim_ms));
    Some((quais, cortes, pontas))
}
/// Do corte de antes até à ponta em que entra, e da ponta em que sai até ao corte seguinte.
fn folgas(cortes: &[i64], (s, e): (i64, i64)) -> (i64, i64) {
    (cortes.iter().filter(|c| **c <= s).map(|c| s - c).min().unwrap_or(0), cortes.iter().filter(|c| **c >= e).map(|c| c - e).min().unwrap_or(0))
}

/// As pontas, sem deixar a cara a aparecer um instante entre este plano e um corte, nem uma lasca dele do outro lado. `None` = não cabe.
/// `encosta`: que pontas se podem mexer.
fn assentar(cortes: &[i64], (s, e): (i64, i64), encosta: (bool, bool), (minimo, maximo): (i64, i64)) -> Option<(i64, i64)> {
    let antes = |t: i64, folga: i64| cortes.iter().rev().find(|c| **c <= t && t - **c < folga).copied();
    let depois = |t: i64, folga: i64| cortes.iter().find(|c| **c >= t && **c - t < folga).copied();
    let s = Some(s).filter(|_| encosta.0).and_then(|s| antes(s, AO_PE_DO_CORTE_MS).or(depois(s, LASCA_MS))).unwrap_or(s);
    // Dois milissegundos são arredondamentos de um plano em câmara lenta.
    let sobra = e - s > maximo + 2;
    let e = if sobra { s + maximo } else { e };
    let e = match depois(e, AO_PE_DO_CORTE_MS) {
        _ if !encosta.1 && !sobra => e,
        Some(c) if c - s <= maximo => c,
        Some(c) => antes(c - AO_PE_DO_CORTE_MS, LASCA_MS).unwrap_or(c - AO_PE_DO_CORTE_MS),
        None => antes(e, LASCA_MS).unwrap_or(e),
    };
    (e - s >= minimo).then_some((s, e))
}

/// Põe um plano por cima. Nada muda no que se ouve; onde atravessa um corte, o segundo lado continua a imagem do primeiro. `n`: qual deles;
/// os nomes dos outros não se usam, que ainda se hão-de pôr.
fn por(clips: &[Clip], n: usize, todos: &[Pousado]) -> Option<(Vec<Clip>, Vec<String>)> {
    let x = &todos[n];
    let (quais, cortes, pontas) = onde(clips, &x.pedido)?;
    let agora = folgas(&cortes, pontas);
    let encosta = (x.folgas.is_none_or(|a| a.0 != agora.0), x.folgas.is_none_or(|a| a.1 != agora.1));
    // Um que alguém encurtou na linha do tempo pode ser mais curto do que os que a IA põe.
    let minimo = x.folgas.map_or(MINIMO_MS, |_| MINIMO_MS.min(x.pedido.fim_ms - x.pedido.inicio_ms));
    let (s, e) = assentar(&cortes, pontas, encosta, (minimo, x.pedido.de.fim_ms - x.pedido.de.inicio_ms))?;
    let da_casa = base(&x.lados[0].id).to_string();
    let mut postos: HashSet<String> = clips.iter().map(|c| c.id.clone()).collect();
    let mut usados = postos.clone();
    usados.extend(todos.iter().flat_map(|x| x.lados.iter().map(|l| &l.id).chain(&x.resto)).cloned());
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
        // Onde a fala seguia de um lado para o outro, foi alguém que o dividiu: continua dividido.
        let divisoes = x.lados.windows(2).filter(|l| l[0].de.1 == l[1].de.0).map(|l| l[1].de.0).filter(|t| a < *t && *t < b);
        let pontos: Vec<i64> = [a].into_iter().chain(divisoes).chain([b]).collect();
        for t in pontos.windows(2) {
            // Cada um leva o nome e a cor do lado que mais tapava disto.
            let lado = x.lados.iter().rev().max_by_key(|l| l.de.1.min(t[1]) - l.de.0.max(t[0]))?;
            let id = Some(&lado.id).filter(|id| !postos.contains(*id)).cloned().unwrap_or_else(|| livre(|n| nome(&da_casa, n), &usados));
            let por_cima = PorCima { bruto_id: x.pedido.de.bruto_id.clone(), inicio_ms: imagem, plano: c.id.clone(), cor: c.cor, continua: false };
            let parte = Clip { id: id.clone(), cor: lado.cor, por_cima: Some(por_cima), ..c.com_trecho(t[0], t[1]) };
            imagem += parte.duracao_ms();
            postos.insert(id.clone());
            usados.insert(id.clone());
            ids.push(id);
            v.push(parte);
        }
        if b < c.saida_ms {
            let resto = || x.resto.clone().filter(|id| !postos.contains(id)).unwrap_or_else(|| livre(|n| depois(&da_casa, n), &usados));
            v.push(Clip { id: if a > c.entrada_ms { resto() } else { c.id.clone() }, ..c.com_trecho(b, c.saida_ms) });
        }
    }
    v.extend_from_slice(&clips[quais.end..]);
    encostar(&mut v);
    Some((v, ids))
}

/// Volta a pôr o que se levantou. O que já não cabe (a fala por baixo saiu, ou ficou curta demais) não volta. `antes`: a linha do tempo como
/// estava, para cada pedaço de quem fala ficar com a cor que tinha: enquanto esteve inteiro, só tinha uma.
pub fn pousar(clips: Vec<Clip>, quais: &[Pousado], antes: &[Clip]) -> Vec<Clip> {
    let mut v = (0..quais.len()).fold(clips, |v, n| por(&v, n, quais).map_or(v, |r| r.0));
    for c in v.iter_mut().filter(|c| c.por_cima.is_none()) {
        let comum = |x: &Clip| if x.bruto_id == c.bruto_id && x.por_cima.is_none() { em_comum((x.entrada_ms, x.saida_ms), (c.entrada_ms, c.saida_ms)) } else { 0 };
        if let Some(x) = antes.iter().filter(|x| comum(x) > 0).max_by_key(|x| (x.id == c.id, comum(x))) {
            c.cor = x.cor;
        }
    }
    v
}

/// Um corte que se desfez devolve ao plano por cima o que lhe tinha tirado, e não mais do que a escolha lhe dava: o que alguém encurtou à mão fica
/// curto. `voltaram`: os cortes cujo trecho voltou mesmo a `clips`.
pub fn devolver(p: &Projecto, clips: &[Clip], tirados: &mut [Pousado], voltaram: &[&Sugestao]) {
    for x in tirados {
        let q = &mut x.pedido;
        let feitas = p.ia.decisoes.iter().filter(|d| d.area == AREA && d.estado == "feita").filter_map(|d| d.por_cima.as_ref());
        let Some(da_escolha) = feitas.into_iter().find(|o| mesmo(o, q)) else { continue };
        let velocidade = clips.iter().find(|c| c.bruto_id == q.bruto_id && c.por_cima.is_none()).map_or(1.0, |c| c.velocidade);
        for s in voltaram.iter().filter(|s| s.bruto_id == da_escolha.bruto_id) {
            let (i, f) = (s.inicio_ms.max(da_escolha.inicio_ms), s.fim_ms.min(da_escolha.fim_ms));
            if f > i && s.inicio_ms <= q.fim_ms && s.fim_ms >= q.inicio_ms {
                (q.inicio_ms, q.fim_ms) = (q.inicio_ms.min(i), q.fim_ms.max(f));
                let com = q.de.fim_ms + ((f - i) as f64 / velocidade).round() as i64;
                q.de.fim_ms = q.de.fim_ms.max(com.min(da_escolha.de.fim_ms));
            }
        }
    }
}

/// Os que as escolhas feitas mandam pôr, com os nomes e as cores que têm na linha do tempo.
fn das_escolhas(p: &Projecto) -> Vec<Pousado> {
    let tirados = levantar(&clips_de(p), |_| true).1;
    let feitas = p.ia.decisoes.iter().filter(|d| d.area == AREA && d.estado == "feita" && tem_bruto(p, d)).filter_map(pousado);
    feitas
        .map(|x| {
            let dele: Vec<&Pousado> = tirados.iter().filter(|y| mesmo(&x.pedido, &y.pedido)).collect();
            let Some(ultimo) = dele.last() else { return x };
            Pousado { lados: dele.iter().flat_map(|y| y.lados.clone()).collect(), resto: ultimo.resto.clone(), ..x }
        })
        .collect()
}
fn tem_bruto(p: &Projecto, d: &Decisao) -> bool {
    d.por_cima.as_ref().is_some_and(|x| p.brutos.iter().any(|b| b.id == x.de.bruto_id))
}
fn pousado(d: &Decisao) -> Option<Pousado> {
    let pedido = d.por_cima.clone()?;
    Some(Pousado { lados: vec![Lado { id: nome(&d.id, 0), cor: pedido.cor, de: (pedido.inicio_ms, pedido.fim_ms) }], resto: None, folgas: None, pedido })
}

/// A linha do tempo montada do zero, com os planos por cima das escolhas feitas.
pub fn montada(p: &Projecto, a: &Afinacao) -> LinhaDoTempo {
    let mut l = sugerir::montar_linha_do_tempo(p, a);
    if let Some(f) = l.faixas.iter_mut().find(|f| f.tipo == TipoFaixa::Video) {
        f.clips = pousar(std::mem::take(&mut f.clips), &das_escolhas(p), &clips_de(p));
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
    // Sem nada feito à mão partem sempre do que a escolha pediu: das pontas da última vez, andavam um bocado a cada decisão.
    if !p.linha_do_tempo.editada_a_mao {
        let escolhas = das_escolhas(p);
        tirados.retain(|x| !escolhas.iter().any(|y| mesmo(&y.pedido, &x.pedido)));
        tirados.extend(escolhas);
        return (q, tirados);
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
    Some(PedidoPorCima { bruto_id: c.bruto_id.clone(), inicio_ms: c.entrada_ms, fim_ms: c.saida_ms, de, ..Default::default() })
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
            assentar(cortes, (s, s + maximo), (true, true), (minimo, maximo)).filter(|x| porque(x.0).is_none()).ok_or("não cabia ali sem a cara aparecer só um instante")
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
            Ok(PedidoPorCima { bruto_id: v[f].bruto_id.clone(), inicio_ms, fim_ms: inicio_ms + de.fim_ms - de.inicio_ms, de, ..Default::default() })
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
            pousado(d).and_then(|x| por(&clips, 0, &[x])).ok_or("não cabia ali")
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

/// Dois pedaços da mesma fala vêem-se da mesma maneira: juntá-los não tira a nenhum o que o Davi lhe deu. O que se mede, e o que a câmara
/// faz sozinha, não conta; os tempos também não, que se contam do princípio de cada um.
fn mesmo_aspecto(p: &Projecto, a: &Clip, b: &Clip) -> bool {
    let de = |c: &Clip| {
        let mut x = p.imagem.clips.iter().find(|x| x.clip_id == c.id).cloned().unwrap_or_default();
        (x.clip_id, x.produto, x.seguir) = Default::default();
        x.movimento = x.movimento.filter(|m| m.por == "davi").map(|m| Movimento { inicio_ms: 0, fim_ms: 0, ..m });
        x.estabilizar = x.estabilizar.filter(|e| e.por == "davi").map(|e| Estabilizacao { ligada: e.ligada, forca: e.forca, ..Default::default() });
        x.camadas.iter_mut().flat_map(|k| &mut k.chaves).for_each(|k| k.tempo_ms = 0);
        x.luz.iter_mut().flat_map(|k| &mut k.chaves).for_each(|k| k.tempo_ms = 0);
        (c.cor.unwrap_or_default(), x)
    };
    de(a) == de(b)
}

/// O trecho que este corte tirou é o que se vê nesta escolha. Numa aula com várias câmaras, a imagem dela é de outro ficheiro.
pub fn mostra(p: &Projecto, s: &Sugestao, d: &Decisao) -> bool {
    let c = Clip { id: String::new(), bruto_id: s.bruto_id.clone(), entrada_ms: s.inicio_ms, saida_ms: s.fim_ms, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None };
    let c = crate::camaras::imagem(p, &c);
    d.por_cima.as_ref().is_some_and(|x| mesma_imagem(&x.de, &TrechoDoBruto { bruto_id: c.bruto_id, inicio_ms: c.entrada_ms, fim_ms: c.saida_ms }))
}

/// Numa linha do tempo mexida à mão: tira os das escolhas que se desfizeram com o corte que os guardava, e volta a pôr os que voltaram com ele, ou
/// que tinham saído com um corte da fala que agora se desfez (`decididas`: os cortes que mudaram agora). As escolhas já vêm mudadas de `comOsDeCima` (`src/ecras/ia/decisoes.ts`).
pub fn pelas_escolhas(p: &Projecto, clips: Vec<Clip>, decididas: &[&Sugestao]) -> Vec<Clip> {
    let de = |estado: &str| p.ia.decisoes.iter().filter(|d| d.area == AREA && d.estado == estado).collect::<Vec<_>>();
    let (feitas, desfeitas) = (de("feita"), de("desfeita"));
    let sai = |c: &Clip| desfeitas.iter().any(|d| e_da_escolha(d, c)) && !feitas.iter().any(|d| e_da_escolha(d, c));
    let v = if clips.iter().any(sai) { levantar_e_juntar(&clips, sai, |a, b| mesmo_aspecto(p, a, b)).0 } else { clips };
    let da_fala = |s: &Sugestao, d: &Decisao| d.por_cima.as_ref().is_some_and(|x| x.bruto_id == s.bruto_id && em_comum((x.inicio_ms, x.fim_ms), (s.inicio_ms, s.fim_ms)) > 0);
    let volta = |d: &&&Decisao| decididas.iter().any(|s| if s.estado == EstadoSugestao::Aceite { s.motivo == montar::GUARDADO && mostra(p, s, d) } else { da_fala(s, d) });
    feitas.iter().filter(volta).fold(v, |v, d| {
        if v.iter().any(|c| e_da_escolha(d, c)) {
            return v;
        }
        pousado(d).and_then(|x| por(&v, 0, &[x])).map_or(v, |r| r.0)
    })
}

/// Desfaz uma escolha destas, ou volta a pô-la. Quem fala volta a ver-se inteiro, e nada mais muda.
pub fn desfazer(p: &Projecto, id: &str) -> Postos {
    let mut r = Postos { clips: clips_de(p), decisoes: p.ia.decisoes.clone(), postos: 0, avisos: vec![] };
    let Some(d) = r.decisoes.iter_mut().find(|d| d.id == id && d.area == AREA) else { return r };
    if d.estado == "feita" {
        let (clips, tirados) = levantar_e_juntar(&r.clips, |c| e_da_escolha(d, c), |a, b| mesmo_aspecto(p, a, b));
        if let Some((x, posto)) = d.por_cima.as_mut().zip(tirados.first()) {
            x.cor = posto.lados[0].cor;
        }
        (r.clips, d.estado) = (clips, "desfeita".into());
    } else if let Some((clips, ids)) = pousado(d).and_then(|x| por(&r.clips, 0, &[x])) {
        (r.clips, d.clip_ids, d.estado, r.postos) = (clips, ids, "feita".into(), 1);
        d.por_cima.iter_mut().for_each(|x| x.saiu_com_o_corte = false);
    } else {
        r.avisos.push("Já não há fala onde este plano ia.".into());
    }
    d.trancada = false;
    r
}

/// Põe `de` por cima de quem fala neste clip, a partir de `aos_ms` do vídeo: escolheu-o quem edita, e por isso fica trancado e não passa pelas
/// regras da IA (`confirmar`). O que dura é o que o trecho tiver; o som não muda, e a cara volta a seguir.
pub fn por_aqui(p: &Projecto, clip_id: &str, aos_ms: i64, de: TrechoDoBruto, viu: String) -> Postos {
    let mut r = Postos { clips: clips_de(p), decisoes: p.ia.decisoes.clone(), postos: 0, avisos: vec![] };
    let Some(k) = r.clips.iter().position(|c| c.id == clip_id && c.por_cima.is_none()) else {
        r.avisos.push("Este plano já não está no vídeo.".into());
        return r;
    };
    let c = &r.clips[k];
    let i: i64 = r.clips[..k].iter().map(Clip::duracao_ms).sum();
    let f = i + c.duracao_ms();
    let dura = (de.fim_ms - de.inicio_ms).min(f - i);
    let s = aos_ms.clamp(i, f - dura);
    let pedido = PedidoPorCima { bruto_id: c.bruto_id.clone(), inicio_ms: no_som(c, (i, f), s), fim_ms: no_som(c, (i, f), s + dura), de, ..Default::default() };
    let titulo = if viu.is_empty() { "Puseste outro plano enquanto se fala".into() } else { format!("Puseste «{}» enquanto se fala", curto(&viu, 50)) };
    let mut d = Decisao { titulo, estado: "feita".into(), trancada: true, ..proposta(pedido, viu, String::new()) };
    // Só daqui para a frente: a mesma fala pode estar duas vezes no vídeo, e o sítio procura-se pelo que se ouve.
    match pousado(&d).and_then(|x| por(&r.clips[k..], 0, &[x])) {
        Some((resto, ids)) => {
            let mut v = [&r.clips[..k], &resto].concat();
            encostar(&mut v);
            d.fez = format!("Vê-se {} por cima de quem fala. O som não mudou.", seg(v.iter().filter(|c| ids.contains(&c.id)).map(Clip::duracao_ms).sum()));
            (r.clips, d.clip_ids, r.postos) = (v, ids, 1);
            r.decisoes.push(d);
        }
        None => r.avisos.push("Não cabe aqui: a fala deste plano é curta demais para a tapar só um bocado.".into()),
    }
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
    Postos { clips: levantar_e_juntar(&clips, |c| dele.contains(&c.id.as_str()), |a, b| mesmo_aspecto(p, a, b)).0, decisoes: p.ia.decisoes.clone(), postos: 0, avisos: vec![] }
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
pub fn ia_por_cima_por(projecto: Projecto, clip_id: String, aos_ms: i64, de: TrechoDoBruto, viu: String) -> Postos {
    por_aqui(&projecto, &clip_id, aos_ms, de, viu)
}
#[tauri::command]
pub fn ia_por_cima_tirar(projecto: Projecto, clip_id: String) -> Postos {
    tirar(&projecto, &clip_id)
}

#[cfg(test)]
#[path = "por_cima_testes.rs"]
mod testes;
