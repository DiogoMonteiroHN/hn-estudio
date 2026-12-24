//! A realização: onde a câmara se mexe num plano que foi filmado parado, como e porquê. A regra é ficar quieta.
//!
//! Vai no mesmo pedido das transições (`passagens.rs`), para não caírem as duas coisas no mesmo sítio e pagar-se uma vez. O
//! computador diz antes que movimentos cada plano aguenta e confirma depois; quem os desenha é a frente «imagem», que diz
//! também até onde cada plano se aproxima (`imagem::realizar::limite`).

use serde::{Deserialize, Serialize};

use super::montar::{curto, frase, seg};
use super::objectivo;
use super::passagens::Material;
use crate::corte::sugerir::relogio;
use crate::projecto::ia::{Decisao, MovimentoDoClip, PlanoVisto};
use crate::projecto::imagem::Movimento;
use crate::projecto::{novo_id, Clip, ImagemDoClip, Objectivo, Projecto};

pub const TIPOS: [&str; 4] = ["aproximar", "recuar", "golpe", "acompanhar"];
/// Um movimento lento em menos do que isto parece um solavanco.
const LENTO_MINIMO_MS: i64 = 1500;
/// Quanto demora o golpe, e o que tem de sobrar de plano depois dele.
const GOLPE_MS: i64 = 300;
const DEPOIS_DO_GOLPE_MS: i64 = 600;
const GOLPES_NO_MAXIMO: usize = 2;
const PLANOS_NO_MAXIMO: usize = 120;

/// Um plano do vídeo e o que se pode fazer nele.
#[derive(Debug, Clone)]
pub struct Plano {
    pub clip_id: String,
    aos_ms: i64,
    dura_ms: i64,
    descricao: String,
    /// Centro do que interessa, de 0 a 1 no fotograma do bruto.
    foco: [f64; 2],
    pode: Vec<&'static str>,
    /// Até onde se pode aproximar sem ficar mole nem cortar o que interessa.
    maximo: f64,
    /// Palavras, com o instante em que começam, a contar do princípio do plano.
    palavras: Vec<(String, i64)>,
}

fn do_clip<'a>(p: &'a Projecto, clip_id: &str) -> Option<&'a ImagemDoClip> {
    p.imagem.clips.iter().find(|x| x.clip_id == clip_id)
}

/// Já lá está um do Davi, ou ele trancou, desfez ou tirou o que a IA pôs.
pub(super) fn do_davi(p: &Projecto, clip_id: &str) -> bool {
    do_clip(p, clip_id).is_some_and(|x| x.movimento.is_some() || x.parada)
        || p.ia.decisoes.iter().any(|d| d.movimento.as_ref().is_some_and(|m| m.clip_id == clip_id) && (d.trancada || d.estado == "desfeita"))
}

/// Os planos em que a câmara se pode mexer. `vistos` são os mesmos clips a apontar para a imagem que se vê.
pub fn planos(p: &Projecto, clips: &[Clip], vistos: &[Clip]) -> Vec<Plano> {
    let quais = &objectivo::do_projecto(p).movimentos.quais;
    let mut aos_ms = 0;
    let mut v = Vec::new();
    for (k, (c, visto)) in clips.iter().zip(vistos).enumerate() {
        let (inicio, dura_ms) = (aos_ms, c.duracao_ms());
        aos_ms += dura_ms;
        // A imagem continua no plano do lado (por cima de um corte da fala): a mexer-se só num deles, saltava.
        if visto.continua() || vistos.get(k + 1).is_some_and(Clip::continua) {
            continue;
        }
        let meio = |x: &PlanoVisto| x.inicio_ms.max(visto.entrada_ms) < x.fim_ms.min(visto.saida_ms);
        // Um plano que mostra duas coisas não tem um só sítio para onde ir.
        let ve: Vec<&PlanoVisto> = p.ia.planos.iter().filter(|x| x.bruto_id == visto.bruto_id && !x.papel.is_empty() && meio(x)).collect();
        let [x] = ve[..] else { continue };
        let Some([fx, fy, fl, fa]) = x.foco else { continue };
        if matches!(x.papel.as_str(), "quadro" | "grafismo" | "descartar") || x.assunto_desfocado || do_davi(p, &c.id) {
            continue;
        }
        let maximo = crate::imagem::realizar::limite(p, visto).maximo;
        if maximo <= 1.0 {
            continue; // o bruto não tem pontos que cheguem, ou o que interessa está encostado à borda
        }
        let vel = if c.velocidade > 0.0 { c.velocidade } else { 1.0 };
        let palavras: Vec<(String, i64)> = p
            .corte
            .transcricoes
            .iter()
            .filter(|t| t.bruto_id == c.bruto_id)
            .flat_map(|t| &t.palavras)
            .filter(|w| w.inicio_ms >= c.entrada_ms && w.fim_ms <= c.saida_ms)
            .map(|w| (w.texto.trim().to_string(), ((w.inicio_ms - c.entrada_ms) as f64 / vel) as i64))
            .collect();
        let seguido = do_clip(p, &c.id).and_then(|i| i.seguir.as_ref()).is_some_and(|s| s.serve(&visto.bruto_id));
        let pode: Vec<&'static str> = TIPOS
            .into_iter()
            .filter(|t| quais.iter().any(|q| q == t))
            .filter(|t| match *t {
                "golpe" => palavras.iter().any(|w| dura_ms - w.1 >= GOLPE_MS + DEPOIS_DO_GOLPE_MS),
                "acompanhar" => seguido,
                "recuar" => dura_ms >= LENTO_MINIMO_MS && matches!(x.papel.as_str(), "resultado" | "produto" | "espaco" | "publico" | "processo"),
                _ => dura_ms >= LENTO_MINIMO_MS,
            })
            .collect();
        if !pode.is_empty() && v.len() < PLANOS_NO_MAXIMO {
            v.push(Plano { clip_id: c.id.clone(), aos_ms: inicio, dura_ms, descricao: format!("({}) {}", x.papel, x.descricao), foco: [fx + fl / 2.0, fy + fa / 2.0], pode, maximo, palavras });
        }
    }
    v
}

// ───────────────────────── O pedido ─────────────────────────

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Quanto {
    /// Quase não se nota.
    Pouco,
    Normal,
    /// Nota-se de propósito.
    Muito,
}

#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
pub struct Pedido {
    /// O número do plano.
    pub plano: u32,
    /// Um dos que o plano aguenta.
    pub tipo: String,
    pub quanto: Quanto,
    /// Só em `golpe`: a palavra em que acontece, tal como está na fala. Senão, vazio.
    pub palavra: String,
    /// O que se passa a ver melhor e porquê aqui, numa frase para o Davi.
    pub porque: String,
}

pub const SISTEMA: &str = "Recebes também os planos em que a câmara se pode mexer. Foram filmados parados, e parados ficam bem: um \
movimento tem de levar os olhos para o que conta nesse momento. Se todos se mexem, nenhum se nota. Movimentos possíveis:\n\
- `aproximar`: devagar, durante o plano, até ao que interessa.\n\
- `recuar`: começa perto e abre, para mostrar o resultado ou o conjunto.\n\
- `golpe`: aproxima de repente numa palavra e fica. Um por vídeo, dois se tanto.\n\
- `acompanhar`: segue o que se mexe.\n\
Usa só os que cada plano aguenta. Não ponhas um movimento num plano que começa ou acaba com uma transição tua, nem num em que há \
texto para ler.";

pub fn regra(o: &Objectivo) -> String {
    let f = &objectivo::ficha(&o.codigo).movimentos;
    format!("Movimentos: {}", f.como)
}

fn tecto(o: &Objectivo, total_ms: i64) -> usize {
    let f = &objectivo::ficha(&o.codigo).movimentos;
    objectivo::quantos_cabem(&f.quais, f.por_minuto, f.no_maximo, total_ms)
}

/// A parte do pedido que fala dos planos; vazia se nenhum se pode mexer.
pub fn texto(o: &Objectivo, v: &[Plano], total_ms: i64) -> String {
    if v.is_empty() {
        return String::new();
    }
    let mut s = format!("\nPlanos em que a câmara se pode mexer (no máximo {}; menos é melhor):\n", tecto(o, total_ms));
    for (n, x) in v.iter().enumerate() {
        let fala: Vec<&str> = x.palavras.iter().map(|w| w.0.as_str()).collect();
        let fala = if fala.is_empty() { "ninguém fala".into() } else { format!("«{}»", curto(&fala.join(" "), 300)) };
        s.push_str(&format!("{} | aos {} | {} | {} | {fala} | aguenta: {}\n", n + 1, relogio(x.aos_ms), seg(x.dura_ms), x.descricao, x.pode.join(", ")));
    }
    s
}

// ───────────────────────── Escrever as escolhas ─────────────────────────

fn so_letras(t: &str) -> String {
    t.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

/// Tira do projecto os movimentos da IA que se podem refazer. Um que o Davi tirou por fora conta como desfeito.
pub fn tirar_os_da_ia(q: &mut Projecto, solta: impl Fn(&Decisao) -> bool) {
    for i in 0..q.ia.decisoes.len() {
        let d = &q.ia.decisoes[i];
        let Some(id) = d.movimento.as_ref().map(|m| m.clip_id.clone()).filter(|_| solta(d)) else { continue };
        match q.imagem.clips.iter_mut().find(|x| x.clip_id == id).and_then(|x| x.movimento.as_mut().map(|m| m.por == "ia").map(|da_ia| (x, da_ia))) {
            None => q.ia.decisoes[i].estado = "desfeita".into(),
            Some((x, true)) => x.movimento = None,
            Some((_, false)) => {}
        }
    }
}

/// Põe os movimentos escolhidos e devolve as decisões. As transições já estão em `q`.
pub fn aplicar(q: &mut Projecto, m: &Material, pedidos: &[Pedido]) -> Vec<Decisao> {
    let maximo = tecto(&q.objectivo, m.total_ms);
    let discreto = objectivo::do_projecto(q).movimentos.no_maximo == 1;
    // Planos com uma transição numa ponta: duas coisas a mexer ao mesmo tempo anulam-se.
    let clips = crate::corte::exportar::clips_de_video(q);
    let com_passagem = |id: &str| {
        let i = clips.iter().position(|c| c.id == id);
        let tem = |k: usize| clips.get(k).is_some_and(|c| q.imagem.transicoes.iter().any(|t| t.clip_id == c.id));
        i.is_some_and(|i| tem(i) || tem(i + 1))
    };
    let ja = clips.iter().filter(|c| do_clip(q, &c.id).is_some_and(|x| x.movimento.is_some())).count();
    let mut escolhidos: Vec<(&Plano, Movimento)> = Vec::new();
    let mut golpes = 0;
    for x in pedidos {
        if ja + escolhidos.len() >= maximo {
            break;
        }
        let Some(plano) = (x.plano as usize).checked_sub(1).and_then(|i| m.planos.get(i)) else { continue };
        let tipo = x.tipo.trim();
        if !plano.pode.contains(&tipo) || x.porque.trim().is_empty() || com_passagem(&plano.clip_id) || escolhidos.iter().any(|y| y.0.clip_id == plano.clip_id) {
            continue;
        }
        let (mut inicio_ms, mut fim_ms) = (0, plano.dura_ms);
        if tipo == "golpe" {
            let quer = so_letras(&x.palavra);
            let onde = plano.palavras.iter().find(|w| !quer.is_empty() && so_letras(&w.0) == quer && plano.dura_ms - w.1 >= GOLPE_MS + DEPOIS_DO_GOLPE_MS);
            let Some(w) = onde.filter(|_| golpes < GOLPES_NO_MAXIMO) else { continue };
            golpes += 1;
            (inicio_ms, fim_ms) = (w.1, w.1 + GOLPE_MS);
        }
        let quanto = match (x.quanto, tipo) {
            _ if discreto => 1.06f64,
            (Quanto::Pouco, "golpe") => 1.12,
            (Quanto::Normal, "golpe") => 1.2,
            (Quanto::Muito, "golpe") => 1.3,
            (Quanto::Pouco, _) => 1.08,
            (Quanto::Normal, _) => 1.14,
            (Quanto::Muito, _) => 1.22,
        }
        .min(plano.maximo);
        let limite = |v: f64| (v.clamp(0.0, 1.0) * 1000.0).round() / 1000.0;
        escolhidos.push((plano, Movimento { tipo: tipo.into(), inicio_ms, fim_ms, quanto, foco: plano.foco.map(limite), porque: frase(&x.porque), por: "ia".into(), ..Default::default() }));
    }
    escolhidos.sort_by_key(|x| x.0.aos_ms);
    let mut feitas = Vec::new();
    for (plano, movimento) in escolhidos {
        match q.imagem.clips.iter_mut().find(|x| x.clip_id == plano.clip_id) {
            Some(x) => x.movimento = Some(movimento.clone()),
            None => q.imagem.clips.push(ImagemDoClip { clip_id: plano.clip_id.clone(), movimento: Some(movimento.clone()), ..Default::default() }),
        }
        let titulo = match movimento.tipo.as_str() {
            "aproximar" => "Aproxima devagar",
            "recuar" => "Começa perto e abre",
            "golpe" => "Aproxima de repente",
            _ => "Acompanha o que se mexe",
        };
        feitas.push(Decisao {
            id: novo_id(), area: "movimento".into(), titulo: titulo.into(), estado: "feita".into(), viu: plano.descricao.clone(),
            fez: movimento.porque.clone(), movimento: Some(MovimentoDoClip { clip_id: plano.clip_id.clone(), movimento }), ..Default::default()
        });
    }
    feitas
}
