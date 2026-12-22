//! Abrandar um gesto ou acelerar uma espera, dentro de um plano sem fala. A regra é a velocidade a que se filmou.
//!
//! Vai no mesmo pedido das transições e dos movimentos (`passagens.rs`). O plano dura o mesmo: o som e o que vem a seguir não
//! mexem. Quem sabe o que cada plano aguenta é `imagem::tempo`, a que se pergunta antes e outra vez depois.

use serde::Deserialize;

use super::montar::{frase, seg};
use super::objectivo;
use super::passagens::Material;
use crate::corte::sugerir::relogio;
use crate::imagem::tempo;
use crate::projecto::ia::{Decisao, PlanoVisto, VelocidadeDoClip};
use crate::projecto::imagem::Velocidade;
use crate::projecto::{novo_id, Clip, ImagemDoClip, Objectivo, Projecto};

/// Enquanto o motor não estiver provado no Windows, não se pede nem se paga.
const A_VISTA: bool = cfg!(test);

pub const TIPOS: [&str; 2] = ["abrandar", "acelerar"];
/// Um gesto abrandado: mais curto não se percebe, mais comprido cansa.
const GESTO_MS: (i64, i64) = (600, 2000);
const ESPERA_MINIMA_MS: i64 = 1500;
/// O fim de um resultado fica à velocidade certa: é o que se guarda na memória.
const FIM_DO_RESULTADO_MS: i64 = 500;
const PLANOS_NO_MAXIMO: usize = 120;

#[derive(Debug, Clone)]
pub struct Plano {
    pub clip_id: String,
    aos_ms: i64,
    dura_ms: i64,
    descricao: String,
    resultado: bool,
    pode: Vec<&'static str>,
    minimo: f64,
    maximo: f64,
}

fn do_clip<'a>(p: &'a Projecto, clip_id: &str) -> Option<&'a ImagemDoClip> {
    p.imagem.clips.iter().find(|x| x.clip_id == clip_id)
}
fn do_davi(p: &Projecto, clip_id: &str) -> bool {
    do_clip(p, clip_id).is_some_and(|x| x.velocidade.is_some())
        || p.ia.decisoes.iter().any(|d| d.velocidade.as_ref().is_some_and(|m| m.clip_id == clip_id) && (d.trancada || d.estado == "desfeita"))
}

/// Os planos em que se pode mexer no tempo. `vistos` são os mesmos clips a apontar para a imagem que se vê.
pub fn planos(p: &Projecto, clips: &[Clip], vistos: &[Clip]) -> Vec<Plano> {
    let quais = &objectivo::do_projecto(p).velocidades.quais;
    let (mut aos_ms, mut v) = (0, Vec::new());
    if !A_VISTA {
        return v;
    }
    for (c, visto) in clips.iter().zip(vistos) {
        let (inicio, dura_ms) = (aos_ms, c.duracao_ms());
        aos_ms += dura_ms;
        let ve: Vec<&PlanoVisto> =
            p.ia.planos.iter().filter(|x| x.bruto_id == visto.bruto_id && !x.papel.is_empty() && x.inicio_ms.max(visto.entrada_ms) < x.fim_ms.min(visto.saida_ms)).collect();
        if ve.is_empty() || ve.iter().any(|x| matches!(x.papel.as_str(), "fala" | "quadro" | "grafismo" | "descartar") || x.assunto_desfocado) || do_davi(p, &c.id) {
            continue;
        }
        let l = tempo::limite(p, visto);
        let pode: Vec<&'static str> = TIPOS
            .into_iter()
            .filter(|t| quais.iter().any(|q| q == t))
            .filter(|t| if *t == "abrandar" { l.minimo < 1.0 && dura_ms >= GESTO_MS.0 } else { l.maximo > 1.0 && dura_ms >= ESPERA_MINIMA_MS })
            .collect();
        if !pode.is_empty() && v.len() < PLANOS_NO_MAXIMO {
            let descricao: Vec<String> = ve.iter().map(|x| format!("({}) {}", x.papel, x.descricao)).collect();
            v.push(Plano {
                clip_id: c.id.clone(), aos_ms: inicio, dura_ms, descricao: descricao.join("; depois "), resultado: ve.iter().any(|x| x.papel == "resultado"),
                pode, minimo: l.minimo, maximo: l.maximo,
            });
        }
    }
    v
}

#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
pub struct Pedido {
    /// O número do plano, na lista do tempo.
    pub plano: u32,
    /// `abrandar` ou `acelerar`, se o plano o aguenta.
    pub tipo: String,
    /// Segundos a partir do início do plano.
    pub de: f64,
    pub ate: f64,
    /// Porquê aqui, numa frase para o Davi.
    pub porque: String,
}

pub const SISTEMA: &str = "Recebes também os planos sem fala em que se pode mexer no tempo. O plano dura o mesmo. Quase todos ficam \
como foram filmados:\n\
- `abrandar`: só o gesto principal, 1 a 1,5 segundos, quando depressa não se percebe ou perde a graça.\n\
- `acelerar`: só uma espera ou um gesto que se repete, de 1,5 segundos para cima. Nunca um gesto que se tem de copiar.\n\
Diz em `de` e `ate` o trecho do plano. Só sabes o que a descrição diz: se ela não chega para saberes quando é o gesto, não mexas.";

pub fn regra(o: &Objectivo) -> String {
    format!("Tempo: {}", objectivo::ficha(&o.codigo).velocidades.como)
}

fn tecto(o: &Objectivo, total_ms: i64) -> usize {
    let f = &objectivo::ficha(&o.codigo).velocidades;
    objectivo::quantos_cabem(&f.quais, f.por_minuto, f.no_maximo, total_ms)
}

pub fn texto(o: &Objectivo, v: &[Plano], total_ms: i64) -> String {
    if v.is_empty() {
        return String::new();
    }
    let mut s = format!("\nPlanos em que se pode mexer no tempo (no máximo {}; menos é melhor):\n", tecto(o, total_ms));
    for (n, x) in v.iter().enumerate() {
        s.push_str(&format!("{} | aos {} | {} | {} | aguenta: {}\n", n + 1, relogio(x.aos_ms), seg(x.dura_ms), x.descricao, x.pode.join(", ")));
    }
    s
}

/// Tira as da IA que se podem refazer. Uma que o Davi tirou por fora conta como desfeita.
pub fn tirar_as_da_ia(q: &mut Projecto, solta: impl Fn(&Decisao) -> bool) {
    for i in 0..q.ia.decisoes.len() {
        let d = &q.ia.decisoes[i];
        let Some(id) = d.velocidade.as_ref().map(|m| m.clip_id.clone()).filter(|_| solta(d)) else { continue };
        let x = q.imagem.clips.iter_mut().find(|x| x.clip_id == id);
        match x.as_ref().and_then(|x| x.velocidade.as_ref()).map(|v| v.por == "ia") {
            None => q.ia.decisoes[i].estado = "desfeita".into(),
            Some(true) => x.expect("acabou de se ver").velocidade = None,
            Some(false) => {}
        }
    }
}

/// Põe as mudanças de tempo e devolve as decisões. As transições já estão em `q`.
pub fn aplicar(q: &mut Projecto, m: &Material, pedidos: &[Pedido]) -> Vec<Decisao> {
    let maximo = tecto(&q.objectivo, m.total_ms);
    let clips = crate::corte::exportar::clips_de_video(q);
    let ja = clips.iter().filter(|c| do_clip(q, &c.id).is_some_and(|x| x.velocidade.is_some())).count();
    let mut feitas: Vec<(i64, Decisao)> = Vec::new();
    for x in pedidos {
        if ja + feitas.len() >= maximo {
            break;
        }
        let Some(plano) = (x.plano as usize).checked_sub(1).and_then(|i| m.planos_do_tempo.get(i)) else { continue };
        let tipo = x.tipo.trim();
        if !plano.pode.contains(&tipo) || x.porque.trim().is_empty() || !x.de.is_finite() || !x.ate.is_finite() || do_clip(q, &plano.clip_id).is_some_and(|x| x.velocidade.is_some()) {
            continue;
        }
        let ms = |s: f64| ((s.clamp(0.0, 3600.0) * 1000.0) as i64).min(plano.dura_ms);
        let (inicio_ms, mut fim_ms) = (ms(x.de), ms(x.ate));
        let abranda = tipo == "abrandar";
        if abranda {
            fim_ms = fim_ms.min(inicio_ms + GESTO_MS.1).min(if plano.resultado { plano.dura_ms - FIM_DO_RESULTADO_MS } else { plano.dura_ms });
        }
        if fim_ms - inicio_ms < if abranda { GESTO_MS.0 } else { ESPERA_MINIMA_MS } {
            continue;
        }
        let Some(i) = clips.iter().position(|c| c.id == plano.clip_id) else { continue };
        // A acelerar gasta-se a imagem que sobra depois da saída: é a mesma de que uma transição precisa.
        if !abranda && clips.get(i + 1).is_some_and(|c| q.imagem.transicoes.iter().any(|t| t.clip_id == c.id)) {
            continue;
        }
        let quanto = if abranda { plano.minimo.max(0.5) } else { plano.maximo.min(2.0) };
        let velocidade = Velocidade { inicio_ms, fim_ms, quanto, porque: frase(&x.porque), por: "ia".into() };
        let antes = q.imagem.clips.clone();
        match q.imagem.clips.iter_mut().find(|x| x.clip_id == plano.clip_id) {
            Some(x) => x.velocidade = Some(velocidade.clone()),
            None => q.imagem.clips.push(ImagemDoClip { clip_id: plano.clip_id.clone(), velocidade: Some(velocidade.clone()), ..Default::default() }),
        }
        // Sem imagem que sobre, acelerar não dava nada: não se propõe o que não se vê.
        if tempo::do_plano(q, &crate::camaras::imagem(q, &clips[i])).is_none() {
            q.imagem.clips = antes;
            continue;
        }
        feitas.push((plano.aos_ms, Decisao {
            id: novo_id(), area: "velocidade".into(), titulo: if abranda { "Abranda o gesto" } else { "Acelera a espera" }.into(), estado: "feita".into(),
            viu: plano.descricao.clone(), fez: velocidade.porque.clone(), velocidade: Some(VelocidadeDoClip { clip_id: plano.clip_id.clone(), velocidade }), ..Default::default()
        }));
    }
    feitas.sort_by_key(|x| x.0);
    feitas.into_iter().map(|x| x.1).collect()
}
