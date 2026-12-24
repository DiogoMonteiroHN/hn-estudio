//! Decisões sobre uma linha do tempo que o Davi já editou à mão.
//!
//! Enquanto ninguém lhe mexe, a linha do tempo monta-se do zero a cada decisão (`sugerir::montar_linha_do_tempo`). Depois
//! da primeira edição à mão isso deitava fora o trabalho: aqui cada decisão tira ou repõe só o seu trecho, e um bruto
//! novo entra no fim.

use super::sugerir::{self, Afinacao};
use crate::ia::{montar::GUARDADO, por_cima};
use crate::projecto::{Clip, EstadoSugestao, Projecto, Sugestao, TipoFaixa, TipoSugestao};

fn clips_de_video(p: &Projecto) -> Vec<Clip> {
    let mut v = p.linha_do_tempo.faixas.iter().find(|f| f.tipo == TipoFaixa::Video).map(|f| f.clips.clone()).unwrap_or_default();
    v.sort_by_key(|c| c.posicao_ms);
    v
}

/// Encosta os clips uns aos outros, pela ordem em que estão.
fn encostar(clips: &mut [Clip]) {
    let mut posicao = 0;
    for c in clips {
        c.posicao_ms = posicao;
        posicao += ((c.saida_ms - c.entrada_ms) as f64 / c.velocidade).round() as i64;
    }
}

/// Tira o trecho de todos os clips do bruto. Uma pausa que deixasse um pedaço curto demais não se corta (regra da casa).
fn tirar(clips: Vec<Clip>, s: &Sugestao, a: &Afinacao) -> Vec<Clip> {
    let mut v = Vec::with_capacity(clips.len() + 1);
    for c in clips {
        if c.bruto_id != s.bruto_id || s.fim_ms <= c.entrada_ms || s.inicio_ms >= c.saida_ms {
            v.push(c);
            continue;
        }
        let trecho = [(s.inicio_ms.max(c.entrada_ms) - c.entrada_ms, s.fim_ms.min(c.saida_ms) - c.entrada_ms)];
        let (pausas, takes): (&[_], &[_]) = if s.tipo == TipoSugestao::Pausa { (&trecho, &[]) } else { (&[], &trecho) };
        for (n, (i, f)) in sugerir::intervalos_que_ficam(c.saida_ms - c.entrada_ms, pausas, takes, a.plano_minimo_ms).into_iter().enumerate() {
            let id = if n == 0 { c.id.clone() } else { crate::projecto::novo_id() };
            v.push(Clip { id, ..c.com_trecho(c.entrada_ms + i, c.entrada_ms + f) });
        }
    }
    v
}

/// Repõe um trecho que se tinha tirado, se ainda houver um pedaço que acabe ou comece nesse ponto.
fn repor(clips: &mut Vec<Clip>, s: &Sugestao) -> bool {
    if clips.iter().any(|c| c.bruto_id == s.bruto_id && c.entrada_ms <= s.inicio_ms && c.saida_ms >= s.fim_ms) {
        return true; // nunca chegou a sair
    }
    if let Some(i) = clips.iter().position(|c| c.bruto_id == s.bruto_id && c.saida_ms == s.inicio_ms) {
        let ate = match clips.get(i + 1) {
            Some(n) if n.bruto_id == s.bruto_id && n.entrada_ms > s.inicio_ms => n.entrada_ms.min(s.fim_ms),
            _ => s.fim_ms,
        };
        clips[i].saida_ms = ate;
        if clips.get(i + 1).is_some_and(|n| n.bruto_id == s.bruto_id && n.entrada_ms == ate && n.velocidade == clips[i].velocidade) {
            clips[i].saida_ms = clips.remove(i + 1).saida_ms;
        }
        return true;
    }
    if let Some(c) = clips.iter_mut().find(|c| c.bruto_id == s.bruto_id && c.entrada_ms == s.fim_ms) {
        c.entrada_ms = s.inicio_ms;
        return true;
    }
    // Um plano inteiro que só se via por cima de quem fala vai para a seguir ao que lhe vinha antes no ficheiro; sem nenhum, para o fim.
    if s.motivo == GUARDADO && !clips.iter().any(|c| c.bruto_id == s.bruto_id && c.entrada_ms < s.fim_ms && c.saida_ms > s.inicio_ms) {
        let onde = clips.iter().rposition(|c| c.bruto_id == s.bruto_id && c.saida_ms <= s.inicio_ms).map_or(clips.len(), |i| i + 1);
        let novo = Clip { id: crate::projecto::novo_id(), bruto_id: s.bruto_id.clone(), entrada_ms: s.inicio_ms, saida_ms: s.fim_ms, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None };
        clips.insert(onde, novo);
        return true;
    }
    false
}

/// Os clips de «Vídeo 1» depois de uma decisão. `mudadas`: sugestões que passaram a aceites ou deixaram de o ser;
/// `novos`: brutos acabados de analisar pela primeira vez. Devolve também o que não se conseguiu fazer, em frases.
pub fn acertar(p: &Projecto, mudadas: &[String], novos: &[String], a: &Afinacao) -> (Vec<Clip>, Vec<String>) {
    if !p.linha_do_tempo.editada_a_mao {
        let montada = por_cima::montada(p, a);
        return (montada.faixas.into_iter().find(|f| f.tipo == TipoFaixa::Video).map(|f| f.clips).unwrap_or_default(), vec![]);
    }
    let decididas: Vec<&Sugestao> = p.corte.sugestoes.iter().filter(|s| mudadas.contains(&s.id) && !novos.contains(&s.bruto_id)).collect();
    // Corta-se na fala; o que está por cima dela, nesse sítio, volta a pôr-se no fim. O resto fica como o Davi o deixou.
    let antes = clips_de_video(p);
    let trechos: Vec<_> = decididas.iter().map(|s| (s.bruto_id.as_str(), s.inicio_ms, s.fim_ms)).collect();
    let (mut clips, mut tirados) = por_cima::levantar_em(&antes, &trechos, a.plano_minimo_ms);
    let mut avisos = Vec::new();
    let dura = |v: &[Clip]| v.iter().map(Clip::duracao_ms).sum::<i64>();
    let mut voltaram: Vec<&Sugestao> = Vec::new();
    for s in &decididas {
        let havia = dura(&clips);
        if s.estado == EstadoSugestao::Aceite {
            clips = tirar(clips, s, a);
        } else if repor(&mut clips, s) {
            voltaram.extend((dura(&clips) > havia).then_some(*s));
        } else {
            let nome = p.brutos.iter().find(|b| b.id == s.bruto_id).map(|b| b.nome.as_str()).unwrap_or("?");
            avisos.push(format!(
                "{nome}, aos {}: não consegui repor este trecho, porque já mexeste aí à mão. Estica o pedaço na linha do tempo.",
                sugerir::relogio(s.inicio_ms)
            ));
        }
    }
    let mut so_novos = p.clone();
    so_novos.corte.transcricoes.retain(|t| novos.contains(&t.bruto_id) && !clips.iter().any(|c| c.bruto_id == t.bruto_id));
    so_novos.linha_do_tempo = sugerir::montar_linha_do_tempo(&so_novos, a);
    clips.extend(clips_de_video(&so_novos));
    encostar(&mut clips);
    por_cima::devolver(p, &clips, &mut tirados, &voltaram);
    let postos = por_cima::pousar(clips, &tirados, &antes);
    for x in tirados.iter().filter(|x| !x.esta_em(&postos)) {
        avisos.push(format!("O plano que ia por cima de quem fala, aos {} desse bruto, saiu com este corte. Se desfizeres o corte, volta.", sugerir::relogio(x.desde())));
    }
    (por_cima::pelas_escolhas(p, postos, &decididas), avisos)
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::projecto::{novo, novo_id, Bruto, Media, Original, Transcricao};

    fn clip(bruto: &str, e: i64, s: i64) -> Clip {
        Clip { id: novo_id(), bruto_id: bruto.into(), entrada_ms: e, saida_ms: s, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }
    }
    fn sug(id: &str, tipo: TipoSugestao, i: i64, f: i64, estado: EstadoSugestao) -> Sugestao {
        Sugestao { id: id.into(), tipo, bruto_id: "a".into(), inicio_ms: i, fim_ms: f, motivo: String::new(), estado }
    }
    /// Dois brutos de 20 s, só o «a» analisado, com estes clips já editados à mão.
    fn editado(mut clips: Vec<Clip>, sugestoes: Vec<Sugestao>) -> Projecto {
        let mut p = novo("x", None);
        for id in ["a", "b"] {
            p.brutos.push(Bruto {
                id: id.into(), nome: format!("{id}.MP4"),
                original: Original { caminho: id.into(), disco: None, tamanho_bytes: 0, modificado_em: None },
                comprimido: None, media: Media { duracao_ms: 20_000, ..Default::default() }, claquete: None, ruido_da_sala: None,
            });
        }
        p.corte.transcricoes.push(Transcricao { bruto_id: "a".into(), ..Default::default() });
        p.corte.sugestoes = sugestoes;
        encostar(&mut clips);
        p.linha_do_tempo.faixas[0].clips = clips;
        p.linha_do_tempo.editada_a_mao = true;
        p
    }
    fn partes(v: &[Clip]) -> Vec<(&str, i64, i64, i64)> {
        v.iter().map(|c| (c.bruto_id.as_str(), c.entrada_ms, c.saida_ms, c.posicao_ms)).collect()
    }
    fn faz(p: &Projecto, mudadas: &[&str], novos: &[&str]) -> (Vec<Clip>, Vec<String>) {
        let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        acertar(p, &s(mudadas), &s(novos), &Afinacao::default())
    }
    use EstadoSugestao::*;
    use TipoSugestao::*;

    #[test]
    fn aceitar_tira_so_o_trecho_e_respeita_a_ordem_do_davi() {
        // Trocou a ordem e apagou 8–10 s à mão.
        let p = editado(vec![clip("a", 10_000, 20_000), clip("a", 0, 8000)], vec![sug("s", Pausa, 3000, 4000, Aceite)]);
        let (v, avisos) = faz(&p, &["s"], &[]);
        assert_eq!(partes(&v), [("a", 10_000, 20_000, 0), ("a", 0, 3000, 10_000), ("a", 4000, 8000, 13_000)]);
        assert!(avisos.is_empty());
        // Sem nada mudado, fica tudo como está (também o que se apagou).
        assert_eq!(partes(&faz(&p, &[], &[]).0), [("a", 10_000, 20_000, 0), ("a", 0, 8000, 10_000)]);
    }

    #[test]
    fn um_trecho_ja_apagado_a_mao_nao_faz_nada() {
        let p = editado(vec![clip("a", 0, 2000)], vec![sug("s", TakeRepetido, 3000, 9000, Aceite)]);
        assert_eq!(partes(&faz(&p, &["s"], &[]).0), [("a", 0, 2000, 0)]);
        // E um take que cubra o clip todo tira-o.
        let p = editado(vec![clip("a", 0, 2000), clip("a", 4000, 8000)], vec![sug("s", TakeRepetido, 3000, 9000, Aceite)]);
        assert_eq!(partes(&faz(&p, &["s"], &[]).0), [("a", 0, 2000, 0)]);
    }

    #[test]
    fn desfazer_uma_aceite_repoe_o_trecho() {
        let s = || vec![sug("s", Pausa, 3000, 4000, Pendente)];
        // No meio: os dois pedaços voltam a ser um.
        assert_eq!(partes(&faz(&editado(vec![clip("a", 0, 3000), clip("a", 4000, 8000)], s()), &["s"], &[]).0), [("a", 0, 8000, 0)]);
        // O pedaço seguinte foi para outro sítio: estica-se só o de antes.
        let v = faz(&editado(vec![clip("a", 4000, 8000), clip("a", 0, 3000)], s()), &["s"], &[]).0;
        assert_eq!(partes(&v), [("a", 4000, 8000, 0), ("a", 0, 4000, 4000)]);
        // O de antes já não existe: estica-se o de depois.
        assert_eq!(partes(&faz(&editado(vec![clip("a", 4000, 8000)], s()), &["s"], &[]).0), [("a", 3000, 8000, 0)]);
        // Aparou-se ali à mão: não se inventa, avisa-se.
        let (v, avisos) = faz(&editado(vec![clip("a", 0, 2500), clip("a", 4500, 8000)], s()), &["s"], &[]);
        assert_eq!(partes(&v), [("a", 0, 2500, 0), ("a", 4500, 8000, 2500)]);
        assert!(avisos.len() == 1 && avisos[0].contains("a.MP4, aos 0:03"), "{avisos:?}");
    }

    #[test]
    fn bruto_novo_entra_no_fim_e_o_apagado_nao_volta() {
        let mut p = editado(vec![clip("a", 5000, 6000)], vec![]);
        p.corte.transcricoes.push(Transcricao { bruto_id: "b".into(), ..Default::default() });
        assert_eq!(partes(&faz(&p, &[], &["b"]).0), [("a", 5000, 6000, 0), ("b", 0, 20_000, 1000)]);
        assert_eq!(partes(&faz(&p, &[], &[]).0), [("a", 5000, 6000, 0)]);
    }

    #[test]
    fn sem_edicao_a_mao_monta_tudo_do_zero() {
        let mut p = editado(vec![clip("a", 5000, 6000)], vec![sug("s", Pausa, 3000, 4000, Aceite)]);
        p.linha_do_tempo.editada_a_mao = false;
        assert_eq!(partes(&faz(&p, &["s"], &[]).0), [("a", 0, 3000, 0), ("a", 4000, 20_000, 3000)]);
    }
}
