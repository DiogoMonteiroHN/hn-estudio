//! Onde a música começa num vídeo de publicidade: escolhe-se para a entrada mais forte dela cair no primeiro instante da gama (o
//! último plano). Se não der, no logótipo. Os planos são os mesmos: só anda a música, e os cortes que estavam nas batidas continuam
//! nelas. Numa música a sério as batidas não estão todas à mesma distância, e por isso cada corte acerta-se uns centésimos de segundo (`acertar`).
//!
//! Se o Davi escolheu o início à mão (`Ritmo::inicio_por`), não se lhe mexe.

use serde::Serialize;

use super::encaixe::{encaixar_ao_pe, Encaixe, NA_BATIDA};
use super::momentos::{onde_entra_a_gama, publicidade};
use crate::corte::{exportar, musica};
use crate::motion;
use crate::projecto::Projecto;

/// Uma entrada a menos disto do corte sente-se como sendo nele.
const JUNTO_MS: i64 = 60;
/// Mais silêncio do que isto no princípio do vídeo parece um engano.
const CALADA_NO_PRINCIPIO_MS: i64 = 1000;
/// Tem de haver música para lá do fim, para acabar no logótipo sem ser cortada.
const FOLGA_NO_FIM_MS: i64 = 500;
/// Um corte a menos de uma imagem (a 25 por segundo) de uma batida ainda é o corte dela: acerta-se, e ninguém dá por isso.
const DA_BATIDA_MS: i64 = 40;
/// Quanto se afina para os cortes caírem todos ao pé das batidas deles.
const AFINAR_MS: i64 = 25;
/// Mais do que isto num corte já não é acertar: era outra batida.
const ACERTO_MAXIMO_MS: i64 = 2 * DA_BATIDA_MS;
/// A entrada suave de origem (`musica_entrada_ms`, em `projecto/modelo.rs`).
pub(super) const ENTRADA_SUAVE_MS: i64 = 1000;

pub const PELA_MONTAGEM: &str = "montagem";

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Comeco {
    pub inicio_ms: i64,
    pub entrada_ms: i64,
    /// `gama` ou `logotipo`: onde a música entra com força.
    pub cai_em: &'static str,
    /// Esse instante, na linha do tempo.
    pub ms: i64,
}

/// `Err` = porque é que a música fica a começar onde estava. `a_pedido`: o Davi carregou no botão, e pode mudar o que ele tinha escolhido.
pub fn escolher(p: &Projecto, a_pedido: bool) -> Result<Comeco, &'static str> {
    if !publicidade(p) {
        return Err("só se faz nos vídeos com a luz de publicidade");
    }
    let m = musica::musica_do_projecto(p).ok_or("o vídeo não tem música")?;
    let r = &p.ritmo;
    if r.ficheiro.as_deref() != Some(m.caminho.as_str()) {
        return Err("as batidas da música ainda não estão contadas");
    }
    let da_montagem = r.inicio_por.as_deref() == Some(PELA_MONTAGEM);
    if !a_pedido && !da_montagem && (r.inicio_por.is_some() || m.inicio_no_ficheiro_ms != 0) {
        return Err("foste tu que escolheste onde a música começa");
    }
    if r.entradas.is_empty() {
        return Err("esta música não tem um momento em que entre com força");
    }
    let clips = exportar::clips_de_video(p);
    let mut fim = 0;
    let cortes: Vec<i64> = clips.iter().map(|c| { fim += c.duracao_ms(); fim }).collect();
    let mut batidas = r.batidas_ms.clone();
    batidas.sort_unstable();
    let perto = |t: i64| {
        let i = batidas.partition_point(|b| *b < t);
        batidas[i.saturating_sub(1)..(i + 1).min(batidas.len())].iter().copied().min_by_key(|b| (b - t).abs())
    };
    let nas_batidas = |inicio: i64, folga: i64| cortes.iter().filter(|c| perto(inicio + **c).is_some_and(|b| (b - inicio - **c).abs() <= folga)).count();
    let actual = m.inicio_no_ficheiro_ms.max(0);
    let precisa = if r.encaixar { nas_batidas(actual, NA_BATIDA) } else { 0 };
    let acaba = fim + if motion::fecho_ms(p) > 0 { FOLGA_NO_FIM_MS } else { 0 };
    let serve = |inicio: i64| {
        inicio >= 0
            && m.duracao_ms - inicio >= acaba
            && !r.pausas_ms.iter().any(|[i, f]| *i <= inicio && *f > inicio + CALADA_NO_PRINCIPIO_MS)
            && nas_batidas(inicio, DA_BATIDA_MS) >= precisa
    };
    let mut entradas = r.entradas.clone();
    entradas.sort_by(|a, b| b.forca.total_cmp(&a.forca));
    let alvos = [("gama", onde_entra_a_gama(&clips)), ("logotipo", (fim > 0 && motion::fecho_ms(p) > 0).then_some(fim))];
    for (cai_em, alvo) in alvos.into_iter().filter_map(|(n, a)| a.map(|a| (n, a))) {
        for e in &entradas {
            // De batida em batida, para os cortes que estão nelas lá ficarem; ou em cheio, se nenhum estiver.
            let de_batida = perto(actual + alvo).map(|b| actual + e.ms - b);
            let melhor = de_batida
                .into_iter()
                .chain([e.ms - alvo])
                .flat_map(|x| (-AFINAR_MS..=AFINAR_MS).map(move |d| x + d))
                .filter(|x| (e.ms - x - alvo).abs() <= JUNTO_MS && serve(*x))
                .min_by_key(|x| (e.ms - x - alvo).abs());
            if let Some(inicio_ms) = melhor {
                return Ok(Comeco { inicio_ms, entrada_ms: entrada_suave(p, m, inicio_ms, da_montagem), cai_em, ms: e.ms - inicio_ms });
            }
        }
    }
    Err("nenhuma entrada da música chega à gama nem ao logótipo sem tirar os cortes das batidas")
}

/// Se a música entra com força logo no princípio do vídeo, a entrada suave acaba antes: senão essa pancada saía a meio volume. Uma que
/// caia no primeiro instante fica com a entrada suave: sem ela, a música começava num estalo. Um valor que nem é o de origem nem o que a
/// montagem lá pôs é de quem edita, e fica.
fn entrada_suave(p: &Projecto, m: &crate::projecto::Musica, inicio_ms: i64, da_montagem: bool) -> i64 {
    let da_casa = m.entrada_ms == ENTRADA_SUAVE_MS || (da_montagem && m.entrada_ms == entrada_para(p, m.inicio_no_ficheiro_ms));
    if da_casa { entrada_para(p, inicio_ms) } else { m.entrada_ms }
}

/// A entrada suave que a montagem põe quando a música começa em `inicio`.
pub(super) fn entrada_para(p: &Projecto, inicio: i64) -> i64 {
    p.ritmo.entradas.iter().map(|e| e.ms - inicio).filter(|t| (100..ENTRADA_SUAVE_MS).contains(t)).min().map_or(ENTRADA_SUAVE_MS, |t| t - 50)
}

/// Com a música a começar em `c`, os cortes vão outra vez às batidas. `None` = ficam como estão: já lá caem, o Davi editou-os à mão, ou
/// o encaixe queria levar algum para outra batida.
pub fn acertar(p: &Projecto, c: &Comeco) -> Option<Encaixe> {
    let m = musica::musica_do_projecto(p)?.clone();
    if !p.ritmo.encaixar || p.linha_do_tempo.editada_a_mao || m.inicio_no_ficheiro_ms == c.inicio_ms {
        return None;
    }
    let mut q = p.clone();
    musica::definir(&mut q, Some(crate::projecto::Musica { inicio_no_ficheiro_ms: c.inicio_ms, ..m }));
    let quem_fala = |v: &[crate::projecto::Clip]| crate::ia::por_cima::levantar(v, |_| true).0;
    let antes = quem_fala(&exportar::clips_de_video(p));
    let fins = |v: &[crate::projecto::Clip]| v.iter().scan(0, |t, c| { *t += c.duracao_ms(); Some(*t) }).collect::<Vec<i64>>();
    let a = fins(&antes);
    let e = encaixar_ao_pe(&q, false, Some(&a));
    let d = fins(&quem_fala(&e.clips));
    (a != d && a.len() == d.len() && a.iter().zip(&d).all(|(a, d)| (a - d).abs() <= ACERTO_MAXIMO_MS)).then_some(e)
}

/// Para o ecrã: o começo escolhido e os cortes acertados a ele, ou porque ficou como estava.
#[derive(Debug, Clone, Serialize)]
pub struct Resposta {
    pub comeco: Option<Comeco>,
    pub encaixe: Option<Encaixe>,
    pub porque: Option<&'static str>,
}

#[tauri::command]
pub fn ritmo_entrada(projecto: Projecto, a_pedido: bool) -> Resposta {
    let r = escolher(&projecto, a_pedido);
    Resposta { encaixe: r.as_ref().ok().and_then(|c| acertar(&projecto, c)), porque: r.as_ref().err().copied(), comeco: r.ok() }
}

#[cfg(test)]
#[path = "entrada_testes.rs"]
mod testes;
