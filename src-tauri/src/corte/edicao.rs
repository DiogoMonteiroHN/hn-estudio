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

/// O que falta repor desta sugestão: nem o que já lá está, nem o que outro corte ao lado também tirou e continua tirado (as pontas de um «hum»
/// caem dentro das pausas dos lados).
fn o_que_falta(p: &Projecto, clips: &[Clip], s: &Sugestao) -> (i64, i64) {
    let ve_se = |i: i64, f: i64| i < f && clips.iter().any(|c| c.bruto_id == s.bruto_id && c.entrada_ms < f && c.saida_ms > i);
    // Uma pausa aceite que não chegou a cortar-se, por deixar um pedaço curto, não tirou nada.
    let outros = p.corte.sugestoes.iter().filter(|o| o.bruto_id == s.bruto_id && o.id != s.id && o.estado == EstadoSugestao::Aceite);
    let tirados = outros.filter(|o| !ve_se(o.inicio_ms, o.fim_ms.min(s.inicio_ms)) && !ve_se(o.inicio_ms.max(s.fim_ms), o.fim_ms)).map(|o| (o.inicio_ms, o.fim_ms));
    let mut fora: Vec<(i64, i64)> = clips.iter().filter(|c| c.bruto_id == s.bruto_id).map(|c| (c.entrada_ms, c.saida_ms)).chain(tirados).collect();
    fora.sort_unstable();
    let de = fora.iter().fold(s.inicio_ms, |de, (i, f)| if *i <= de { de.max(*f) } else { de });
    fora.sort_unstable_by_key(|o| std::cmp::Reverse(o.1));
    (de, fora.iter().fold(s.fim_ms, |ate, (i, f)| if *f >= ate { ate.min(*i) } else { ate }))
}

/// Repõe o que uma sugestão tirou, se ainda houver um pedaço que acabe ou comece nesse ponto.
fn repor(p: &Projecto, clips: &mut Vec<Clip>, s: &Sugestao) -> bool {
    let (de, ate) = o_que_falta(p, clips, s);
    if de >= ate {
        return true; // já lá está, ou são os outros cortes que o tiram
    }
    if let Some(i) = clips.iter().position(|c| c.bruto_id == s.bruto_id && c.saida_ms == de) {
        let ate = match clips.get(i + 1) {
            Some(n) if n.bruto_id == s.bruto_id && n.entrada_ms > de => n.entrada_ms.min(ate),
            _ => ate,
        };
        clips[i].saida_ms = ate;
        if clips.get(i + 1).is_some_and(|n| n.bruto_id == s.bruto_id && n.entrada_ms == ate && n.velocidade == clips[i].velocidade) {
            clips[i].saida_ms = clips.remove(i + 1).saida_ms;
        }
        return true;
    }
    if let Some(c) = clips.iter_mut().find(|c| c.bruto_id == s.bruto_id && c.entrada_ms == ate) {
        c.entrada_ms = de;
        return true;
    }
    // Um pedaço novo, a seguir ao que lhe vem antes no ficheiro: um «hum» entre dois cortes que ficam, ou um plano inteiro que só se via por cima
    // de quem fala (esse, sem nenhum antes, vai para o fim).
    let (guardado, entre_cortes) = (s.motivo == GUARDADO, s.tipo == TipoSugestao::Hesitacao && (de, ate) != (s.inicio_ms, s.fim_ms));
    if !(guardado || entre_cortes) || clips.iter().any(|c| c.bruto_id == s.bruto_id && c.entrada_ms < ate && c.saida_ms > de) {
        return false;
    }
    let antes = clips.iter().rposition(|c| c.bruto_id == s.bruto_id && c.saida_ms <= de);
    let novo = if guardado {
        Clip { id: String::new(), bruto_id: s.bruto_id.clone(), entrada_ms: de, saida_ms: ate, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }
    } else {
        let Some(ao_lado) = antes.or_else(|| clips.iter().position(|c| c.bruto_id == s.bruto_id && c.entrada_ms >= ate)) else { return false };
        let mut c = clips[ao_lado].com_trecho(de, ate);
        // O que se via por cima do pedaço do lado fica nele: aqui ninguém o pôs, e a cor é a de quem fala.
        if let Some(x) = c.por_cima.take() {
            c.cor = x.cor;
        }
        c
    };
    let onde = antes.map(|i| i + 1).or_else(|| if guardado { None } else { clips.iter().position(|c| c.bruto_id == s.bruto_id) }).unwrap_or(clips.len());
    clips.insert(onde, Clip { id: crate::projecto::novo_id(), ..novo });
    true
}

/// Os clips de «Vídeo 1» depois de uma decisão. `mudadas`: sugestões que passaram a aceites ou deixaram de o ser;
/// `novos`: brutos acabados de analisar pela primeira vez. Devolve também o que não se conseguiu fazer, em frases.
pub fn acertar(p: &Projecto, mudadas: &[String], novos: &[String], a: &Afinacao) -> (Vec<Clip>, Vec<String>) {
    if !p.linha_do_tempo.editada_a_mao {
        let montada = por_cima::montada(p, a);
        return (montada.faixas.into_iter().find(|f| f.tipo == TipoFaixa::Video).map(|f| f.clips).unwrap_or_default(), vec![]);
    }
    let decididas: Vec<&Sugestao> = p.corte.sugestoes.iter().filter(|s| mudadas.contains(&s.id) && !novos.contains(&s.bruto_id)).collect();
    // Primeiro repõe-se e só depois se corta: um corte vizinho que se aceita ao mesmo tempo ainda não tirou nada.
    let (mut postas, mut por_repor): (Vec<&Sugestao>, Vec<&Sugestao>) = decididas.iter().copied().partition(|s| s.estado == EstadoSugestao::Aceite);
    // Uma pausa ao lado de um «hum» que lá estava pode ter ficado por cortar, por deixar entre os dois um pedaço curto: sem o «hum», já se corta.
    let ao_lado = |o: &&Sugestao| postas.iter().any(|s| s.tipo == TipoSugestao::Hesitacao && s.bruto_id == o.bruto_id && o.inicio_ms < s.fim_ms && o.fim_ms > s.inicio_ms);
    // Só as que lá estão inteiras: um bocado de uma já cortada foi o Davi que o esticou.
    let antes = clips_de_video(p);
    let inteira = |o: &&Sugestao| antes.iter().filter(|c| c.bruto_id == o.bruto_id).map(|c| (c.saida_ms.min(o.fim_ms) - c.entrada_ms.max(o.inicio_ms)).max(0)).sum::<i64>() == o.fim_ms - o.inicio_ms;
    let pausas: Vec<&Sugestao> = p.corte.sugestoes.iter().filter(|o| o.tipo == TipoSugestao::Pausa && o.estado == EstadoSugestao::Aceite && !mudadas.contains(&o.id)).filter(ao_lado).filter(inteira).collect();
    postas.extend(pausas);
    postas.sort_by_key(|s| s.tipo == TipoSugestao::Pausa);
    // Corta-se na fala; o que está por cima dela, nesse sítio, volta a pôr-se no fim. O resto fica como o Davi o deixou.
    let trechos: Vec<_> = decididas.iter().chain(&postas).map(|s| (s.bruto_id.as_str(), s.inicio_ms, s.fim_ms)).collect();
    let (mut clips, mut tirados) = por_cima::levantar_em(&antes, &trechos, a.plano_minimo_ms);
    let dura = |v: &[Clip]| v.iter().map(Clip::duracao_ms).sum::<i64>();
    let mut voltaram: Vec<&Sugestao> = Vec::new();
    // Um «hum» pode só ter a que se encostar depois de voltarem as pausas dos lados: tenta-se até já não mudar nada.
    loop {
        let faltavam = por_repor.len();
        por_repor.retain(|s| {
            let havia = dura(&clips);
            let feito = repor(p, &mut clips, s);
            voltaram.extend((dura(&clips) > havia).then_some(*s));
            !feito
        });
        if por_repor.is_empty() || por_repor.len() == faltavam {
            break;
        }
    }
    let mut avisos: Vec<String> = por_repor.iter().map(|s| {
        let nome = p.brutos.iter().find(|b| b.id == s.bruto_id).map_or("?", |b| b.nome.as_str());
        format!("{nome}, aos {}: não consegui repor este trecho, porque já mexeste aí à mão. Estica o pedaço na linha do tempo.", sugerir::relogio(s.inicio_ms))
    }).collect();
    for s in &postas {
        clips = tirar(clips, s, a);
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
                original: Original { caminho: id.into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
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

    /// Um «hum» entre duas pausas: seja qual for a ordem por que se desfazem, e por que se voltam a pôr, acaba-se no mesmo sítio.
    #[test]
    fn um_hum_e_as_pausas_dos_lados_desfazem_se_por_qualquer_ordem() {
        let ids = ["antes", "depois", "hum"];
        let ordens: [&[&[usize]]; 8] = [&[&[0], &[1], &[2]], &[&[1], &[0], &[2]], &[&[2], &[0], &[1]], &[&[0], &[2], &[1]], &[&[0, 1], &[2]], &[&[2], &[0, 1]], &[&[1, 2], &[0]], &[&[0, 1, 2]]];
        for ordem in ordens {
            let s = vec![sug("hum", Hesitacao, 2840, 3460, Aceite), sug("antes", Pausa, 2500, 2900, Aceite), sug("depois", Pausa, 3400, 3900, Aceite)];
            let mut p = editado(vec![clip("a", 0, 2500), clip("a", 3900, 8000)], s);
            for (estado, fim) in [(Recusada, vec![("a", 0, 8000, 0)]), (Aceite, vec![("a", 0, 2500, 0), ("a", 3900, 8000, 2500)])] {
                for passo in ordem {
                    let quais: Vec<&str> = passo.iter().map(|k| ids[*k]).collect();
                    p.corte.sugestoes.iter_mut().filter(|s| quais.contains(&s.id.as_str())).for_each(|s| s.estado = estado);
                    let (v, avisos) = faz(&p, &quais, &[]);
                    assert_eq!(avisos, Vec::<String>::new(), "{ordem:?}, {estado:?}");
                    // Nunca se repete nada.
                    assert!(v.windows(2).all(|w| w[0].saida_ms <= w[1].entrada_ms), "{ordem:?}: {:?}", partes(&v));
                    p.linha_do_tempo.faixas[0].clips = v;
                }
                assert_eq!(partes(&p.linha_do_tempo.faixas[0].clips), fim, "{ordem:?}, {estado:?}");
            }
        }
        // Só com a pausa de antes.
        let s = |hum, antes| vec![sug("hum", Hesitacao, 2840, 3460, hum), sug("antes", Pausa, 2500, 2900, antes)];
        let v = faz(&editado(vec![clip("a", 0, 2500), clip("a", 3460, 8000)], s(Aceite, Recusada)), &["antes"], &[]).0;
        assert_eq!(partes(&v), [("a", 0, 2840, 0), ("a", 3460, 8000, 2840)]);
        assert_eq!(partes(&faz(&editado(v, s(Recusada, Recusada)), &["hum"], &[]).0), [("a", 0, 8000, 0)]);
    }

    /// O pedaço de um «hum» que volta entre dois cortes não herda o que se via por cima do plano do lado.
    #[test]
    fn o_pedaco_que_volta_nao_traz_o_plano_por_cima_do_lado() {
        let por_cima = serde_json::from_value(serde_json::json!({ "bruto_id": "b", "inicio_ms": 500 })).unwrap();
        let tapado = Clip { por_cima: Some(por_cima), ..clip("a", 7000, 10_000) };
        let s = vec![sug("antes", Pausa, 10_000, 12_000, Aceite), sug("hum", Hesitacao, 11_940, 12_500, Recusada), sug("depois", Pausa, 12_440, 14_000, Aceite)];
        let (v, avisos) = faz(&editado(vec![clip("a", 0, 7000), tapado, clip("a", 14_000, 20_000)], s), &["hum"], &[]);
        assert_eq!((v.iter().map(|c| (c.entrada_ms, c.saida_ms, c.por_cima.as_ref().map(|x| x.inicio_ms))).collect::<Vec<_>>(), avisos.len()),
            (vec![(0, 7000, None), (7000, 10_000, Some(500)), (12_000, 12_440, None), (14_000, 20_000, None)], 0));
    }

    /// Esticou-se à mão um bocado de uma pausa tirada; aceitar o «hum» do lado não o leva.
    #[test]
    fn a_pausa_que_o_davi_esticou_nao_se_volta_a_cortar() {
        let s = vec![sug("pausa", Pausa, 2500, 2900, Aceite), sug("hum", Hesitacao, 2840, 3460, Aceite)];
        let v = faz(&editado(vec![clip("a", 0, 2800), clip("a", 2840, 8000)], s), &["hum"], &[]).0;
        assert_eq!(partes(&v), [("a", 0, 2800, 0), ("a", 3460, 8000, 2800)]);
    }

    /// As pausas dos dois lados ficam tiradas: volta só o que se disse, entre elas.
    #[test]
    fn um_hum_entre_duas_pausas_volta_sozinho() {
        let s = || vec![sug("antes", Pausa, 2500, 2900, Aceite), sug("hum", Hesitacao, 2840, 3460, Recusada), sug("depois", Pausa, 3400, 3900, Aceite)];
        let (v, avisos) = faz(&editado(vec![clip("a", 0, 2500), clip("a", 3900, 8000)], s()), &["hum"], &[]);
        assert_eq!((partes(&v), avisos), (vec![("a", 0, 2500, 0), ("a", 2900, 3400, 2500), ("a", 3900, 8000, 3000)], vec![]));
        // Só com a pausa de um lado, o pedaço do outro estica-se.
        let (v, avisos) = faz(&editado(vec![clip("a", 0, 2840), clip("a", 3900, 8000)], s()[1..].to_vec()), &["hum"], &[]);
        assert_eq!((v.len(), avisos.len()), (2, 0));
        assert!(v[0].entrada_ms == 0 && v[0].saida_ms >= 3400, "{v:?}");
        // Apagado à mão até ao pé: não se inventa.
        assert_eq!(faz(&editado(vec![clip("b", 0, 2000)], s()), &["hum"], &[]).1.len(), 1);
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
