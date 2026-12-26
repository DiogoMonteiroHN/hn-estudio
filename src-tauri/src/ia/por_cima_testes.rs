use super::*;
use crate::corte::exportar;
use crate::ia::montar::testes::exemplo;
use crate::ia::montar::{pedacos, sem_o_que_a_ia_pode_refazer, PorCimaPedido};
use crate::projecto::ia::PlanoVisto;
use crate::projecto::ritmo::QuemManda;
use crate::projecto::{EstadoSugestao, Sugestao, TipoSugestao, Trecho};

fn plano(id: &str, bruto: &str, e: i64, s: i64) -> Clip {
    Clip { id: id.into(), bruto_id: bruto.into(), entrada_ms: e, saida_ms: s, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }
}
fn pedido(i: i64, f: i64, de: i64, ate: i64) -> PedidoPorCima {
    PedidoPorCima { bruto_id: "a".into(), inicio_ms: i, fim_ms: f, de: TrechoDoBruto { bruto_id: "b".into(), inicio_ms: de, fim_ms: ate }, ..Default::default() }
}
fn posto(x: PedidoPorCima) -> Pousado {
    da("x", x)
}
/// O que a escolha com este `id` manda pôr.
fn da(id: &str, x: PedidoPorCima) -> Pousado {
    pousado(&Decisao { id: id.into(), por_cima: Some(x), ..Default::default() }).unwrap()
}
fn pousar(clips: Vec<Clip>, quais: &[Pousado]) -> Vec<Clip> {
    super::pousar(clips, quais, &[])
}
/// (id, entrada, saída, onde começa a imagem de cima).
fn resumo(v: &[Clip]) -> Vec<(&str, i64, i64, Option<i64>)> {
    v.iter().map(|c| (c.id.as_str(), c.entrada_ms, c.saida_ms, c.por_cima.as_ref().map(|x| x.inicio_ms))).collect()
}
fn com_clips(p: &Projecto, clips: Vec<Clip>) -> Projecto {
    let mut q = p.clone();
    q.linha_do_tempo.faixas.iter_mut().find(|f| f.tipo == TipoFaixa::Video).unwrap().clips = clips;
    q
}

#[test]
fn entra_a_meio_e_quem_fala_volta_a_ser_um_plano_so() {
    let fala = vec![plano("fala", "a", 0, 10_000)];
    let v = pousar(fala.clone(), &[posto(pedido(3000, 6000, 1000, 5000))]);
    assert_eq!(resumo(&v), [("fala", 0, 3000, None), ("x-p1", 3000, 6000, Some(1000)), ("x-d", 6000, 10_000, None)]);
    assert_eq!(v.iter().map(|c| c.posicao_ms).collect::<Vec<_>>(), [0, 3000, 6000]);
    let (outra, tirados) = levantar(&v, |_| true);
    assert_eq!(outra, fala);
    assert_eq!(pousar(outra, &tirados), v, "tirar e pôr não muda nada");
}

#[test]
fn ao_atravessar_um_corte_a_imagem_continua() {
    let fala = vec![plano("um", "a", 0, 4000), plano("dois", "a", 5000, 9000)];
    let v = pousar({ let mut f = fala.clone(); encostar(&mut f); f }, &[posto(pedido(3000, 7000, 500, 9000))]);
    // 1 s antes do corte e 2 s depois: o segundo lado começa onde o primeiro acaba.
    assert_eq!(resumo(&v), [("um", 0, 3000, None), ("x-p1", 3000, 4000, Some(500)), ("x-p2", 5000, 7000, Some(1500)), ("dois", 7000, 9000, None)]);
    let mut p = exemplo();
    p = com_clips(&p, v.clone());
    let vistos = crate::camaras::imagens(&p);
    assert_eq!(vistos.iter().map(Clip::continua).collect::<Vec<_>>(), [false, false, true, false]);
    let (outra, tirados) = levantar(&v, |_| true);
    assert_eq!((resumo(&outra), tirados.len()), (vec![("um", 0, 4000, None), ("dois", 5000, 9000, None)], 1));
    assert_eq!(pousar(outra, &tirados), v);
}

/// Sem um bocadinho da cara antes do corte, nem uma lasca do plano de cima depois dele; e nunca mais imagem do que a que é boa.
#[test]
fn as_pontas_encostam_se_aos_cortes() {
    let fala = || { let mut f = vec![plano("um", "a", 0, 4000), plano("dois", "a", 5000, 9000)]; encostar(&mut f); f };
    let com = |x| { let v = pousar(fala(), &[posto(x)]); v.into_iter().filter(|c| c.por_cima.is_some()).map(|c| (c.entrada_ms, c.saida_ms)).collect::<Vec<_>>() };
    assert_eq!(com(pedido(1000, 3700, 0, 8000)), [(1000, 4000)], "a cara via-se 0,3 s antes do corte");
    assert_eq!(com(pedido(1000, 3700, 0, 2700)), [(1000, 3400)], "sem mais imagem, deixa 0,6 s de cara");
    assert_eq!(com(pedido(1000, 5100, 0, 8000)), [(1000, 4000)], "0,1 s depois do corte era uma lasca");
    assert_eq!(com(pedido(5300, 7000, 0, 8000)), [(5000, 7000)]);
    assert_eq!(com(pedido(1000, 1200, 0, 8000)), []);
}

#[test]
fn todo_tapado_a_cor_e_o_nome_de_quem_fala_voltam_com_ele() {
    let cor = AjusteDeCor { exposicao: 0.4, ..Default::default() };
    let fala = vec![Clip { cor: Some(cor), ..plano("fala", "a", 2000, 5000) }];
    let v = pousar(fala.clone(), &[posto(pedido(0, 9000, 0, 9000))]);
    assert_eq!((resumo(&v), v[0].cor), (vec![("x-p1", 2000, 5000, Some(0))], None), "a cor de quem fala não é a do que se vê");
    assert_eq!(levantar(&v, |_| true).0, fala);
}

/// Dois planos por cima da mesma fala, e o Davi divide um pedaço de quem fala à mão: cada coisa volta ao seu nome.
#[test]
fn dois_por_cima_da_mesma_fala() {
    let fala = vec![plano("fala", "a", 0, 12_000)];
    let dois = [posto(pedido(2000, 4000, 0, 3000)), da("y", pedido(7000, 9000, 5000, 9000))];
    let v = pousar(fala.clone(), &dois);
    assert_eq!(resumo(&v), [("fala", 0, 2000, None), ("x-p1", 2000, 4000, Some(0)), ("x-d", 4000, 7000, None), ("y-p1", 7000, 9000, Some(5000)), ("y-d", 9000, 12_000, None)]);
    assert_eq!(levantar(&v, |_| true).0, fala);
    // Só o segundo sai: o primeiro fica onde está.
    let (so_um, _) = levantar(&v, |c| c.id == "y-p1");
    assert_eq!(resumo(&so_um), [("fala", 0, 2000, None), ("x-p1", 2000, 4000, Some(0)), ("x-d", 4000, 12_000, None)]);
    // Só o primeiro sai: o segundo passa a apontar para o plano que ficou.
    let (so_dois, _) = levantar(&v, |c| c.id == "x-p1");
    assert_eq!(resumo(&so_dois), [("fala", 0, 7000, None), ("y-p1", 7000, 9000, Some(5000)), ("y-d", 9000, 12_000, None)]);
    assert_eq!(levantar(&so_dois, |_| true).0, fala);
    // Uma divisão feita à mão fica.
    let mut a_mao = v.clone();
    let c = a_mao[4].clone();
    a_mao[4].saida_ms = 10_000;
    a_mao.push(Clip { id: "outro".into(), entrada_ms: 10_000, ..c });
    assert_eq!(resumo(&levantar(&a_mao, |_| true).0), [("fala", 0, 10_000, None), ("outro", 10_000, 12_000, None)]);
}

// ───────────────────────── Com a IA ─────────────────────────

/// «a» 30 s de fala em três frases compridas, com pausas; «b» 12 s sem fala: a pintar, com um desfoque a meio.
fn fala_e_trabalho() -> Projecto {
    let mut p = exemplo();
    p.objectivo.codigo = "falar".into();
    p.brutos[0].media.duracao_ms = 34_000;
    let frases = [(500, "hoje vamos falar de uma flor vermelha que se faz em casa com muita calma e pouco material mesmo assim"), (11_500, "primeiro pinta a pétala com calma, e depois a folha até à ponta do polegar sem tremer a mão nunca"), (22_500, "e agora seca na lâmpada um minuto inteiro e vê o brilho que fica no fim deste trabalho todo")];
    let palavras: Vec<Palavra> = frases
        .iter()
        .flat_map(|(t, x)| x.split(' ').enumerate().map(move |(k, w)| Palavra { texto: w.into(), inicio_ms: t + k as i64 * 450, fim_ms: t + k as i64 * 450 + 400, confianca: None }))
        .collect();
    p.corte.transcricoes[0].palavras = palavras;
    p.corte.transcricoes[0].silencios_ms = vec![[9500, 11_400], [20_500, 22_400], [31_000, 34_000]];
    let ve = |i, f, d: &str| PlanoVisto { id: d.into(), bruto_id: "b".into(), inicio_ms: i, fim_ms: f, papel: "processo".into(), descricao: d.into(), ..Default::default() };
    let mut pinta = ve(0, 6000, "Pinta a pétala no polegar");
    pinta.desfocado = vec![Trecho { inicio_ms: 0, fim_ms: 1500 }];
    pinta.melhor_ms = vec![4000];
    let cara = PlanoVisto { id: "c".into(), bruto_id: "a".into(), inicio_ms: 0, fim_ms: 34_000, papel: "fala".into(), descricao: "Fala para a câmara".into(), ..Default::default() };
    p.ia.planos = vec![cara, pinta, ve(6000, 12_000, "Mete a mão na lâmpada")];
    p.corte.sugestoes = sugerir::sugerir(&p, &regras(&p));
    p
}
fn regras(p: &Projecto) -> Afinacao {
    objectivo::afinacao(p)
}
/// O número do pedaço que contém este texto, ou em que se vê isto.
fn numero(v: &[Pedaco], que: &str) -> u32 {
    v.iter().position(|x| x.ouve.contains(que) || (x.ouve.is_empty() && !x.nao_presta() && x.planos.iter().any(|y| y.descricao.contains(que)))).unwrap_or_else(|| panic!("{que}: {v:?}")) as u32 + 1
}
/// A montagem com estes planos por cima: (o que se vê, a frase, desde).
fn montagem(p: &Projecto, v: &[Pedaco], por_cima: &[(&str, &str, &str)]) -> Montagem {
    let _ = p;
    let pedidos: Vec<PorCimaPedido> = por_cima.iter().map(|(ve, fala, desde)| PorCimaPedido { pedaco: numero(v, ve), fala: numero(v, fala), desde: (*desde).into() }).collect();
    Montagem { ordem: (1..=v.len() as u32).filter(|n| !v[*n as usize - 1].ouve.is_empty()).collect(), por_cima: pedidos, ..Default::default() }
}
fn montar_com(p: &Projecto, por_cima: &[(&str, &str, &str)]) -> Projecto {
    let mut q = sem_o_que_a_ia_pode_refazer(p, &regras(p));
    let v = pedacos(&q, &regras(p));
    let r = montar::aplicar(&q, &v, &montagem(p, &v, por_cima), true).unwrap();
    (q.corte.sugestoes, q.ia.decisoes) = (r.sugestoes, r.decisoes);
    q.linha_do_tempo = montada(&q, &regras(&q));
    q
}
fn acabado(p: &Projecto) -> (Projecto, Postos) {
    let r = aplicar(p);
    let mut q = com_clips(p, r.clips.clone());
    q.ia.decisoes = r.decisoes.clone();
    (q, r)
}
fn de_cima(p: &Projecto) -> Vec<(i64, i64, i64)> {
    clips_de(p).iter().filter_map(|c| c.por_cima.as_ref().map(|x| (c.posicao_ms, c.duracao_ms(), x.inicio_ms))).collect()
}

#[test]
fn so_se_pede_quando_ha_quem_fale_e_o_que_mostrar() {
    let mut p = fala_e_trabalho();
    let v = pedacos(&p, &regras(&p));
    let t = montar::pedido(&p, &v, None);
    assert!(t.contains("`por_cima`") && t.contains("entre 1,2 s e 3,0 s") && t.contains("2,0 s da cara") && t.contains("50 % da fala"), "{t}");
    let calados: Vec<Pedaco> = v.iter().filter(|x| x.ouve.is_empty()).cloned().collect();
    let falados: Vec<Pedaco> = v.iter().filter(|x| !x.ouve.is_empty()).cloned().collect();
    assert!(!montar::pedido(&p, &calados, None).contains("por_cima") && !montar::pedido(&p, &falados, None).contains("por_cima"));
    p.objectivo.codigo = "humor".into();
    assert!(!montar::pedido(&p, &v, None).contains("por_cima"));
    p.objectivo.codigo = "testemunho".into();
    assert!(montar::pedido(&p, &v, None).contains("entre 2,0 s e 4,0 s") && montar::pedido(&p, &v, None).contains("25 % da fala"));
    assert!(!montar::SISTEMA.contains("por_cima"));
}

#[test]
fn poe_se_onde_se_fala_disso_e_nao_aparece_sozinho() {
    let p = montar_com(&fala_e_trabalho(), &[("Pinta a pétala", "pétala", "PINTA a petala")]);
    let d = p.ia.decisoes.iter().find(|d| d.area == AREA).unwrap();
    assert_eq!((d.estado.as_str(), d.viu.as_str()), ("proposta", "Pinta a pétala no polegar"));
    assert!(p.ia.decisoes.iter().any(|d| d.titulo == "Guardei 1 plano para mostrar por cima de quem fala"), "{:?}", p.ia.decisoes);
    assert!(clips_de(&p).iter().all(|c| c.por_cima.is_none()), "só entra depois de os cortes estarem no sítio");
    assert!(!clips_de(&p).iter().any(|c| c.bruto_id == "b" && c.entrada_ms < 6000), "não se vê também sozinho");
    let som = |p: &Projecto| -> Vec<(i64, i64)> { juntos_no_som(p) };
    let antes = som(&p);
    let (q, r) = acabado(&p);
    assert_eq!((r.postos, r.avisos.len()), (1, 0), "{:?}", r.avisos);
    assert_eq!(som(&q), antes, "o que se ouve não mudou");
    let c = clips_de(&q).into_iter().find(|c| c.por_cima.is_some()).unwrap();
    // «pinta» diz-se aos 11 950: entrava 150 ms antes, mas o corte da fala é logo atrás e recua até ele, para o tapar. A imagem é a boa (o
    // desfoque acaba aos 1500), à volta da melhor.
    let fala = clips_de(&p).into_iter().find(|x| x.bruto_id == "a" && x.entrada_ms < 11_950 && x.saida_ms > 11_950).unwrap();
    assert_eq!(c.entrada_ms, fala.entrada_ms, "{c:?}");
    assert_eq!((c.por_cima.as_ref().unwrap().inicio_ms, c.duracao_ms()), (2500, 3000));
    assert_eq!(q.ia.decisoes.iter().filter(|d| d.area == AREA).map(|d| d.estado.as_str()).collect::<Vec<_>>(), ["feita"]);
    assert!(crate::projecto::validar(&q).is_ok());
}
/// Os trechos do som, com os seguidos juntos.
fn juntos_no_som(p: &Projecto) -> Vec<(i64, i64)> {
    let mut v: Vec<(i64, i64)> = Vec::new();
    for c in clips_de(p) {
        match v.last_mut() {
            Some(u) if u.1 == c.entrada_ms => u.1 = c.saida_ms,
            _ => v.push((c.entrada_ms, c.saida_ms)),
        }
    }
    v
}

/// O que não serve não se põe, e diz-se porquê.
#[test]
fn o_computador_confirma() {
    let p = fala_e_trabalho();
    let porque = |x: &[(&str, &str, &str)]| {
        let q = montar_com(&p, x);
        let nao: Vec<String> = q.ia.decisoes.iter().filter(|d| d.fez.contains("Ia por cima")).map(|d| d.fez.clone()).collect();
        (q.ia.decisoes.iter().filter(|d| d.area == AREA).count(), nao.join(" "))
    };
    assert_eq!(porque(&[("Mete a mão", "pétala", "isto não se diz")]).0, 0);
    assert!(porque(&[("Mete a mão", "pétala", "isto não se diz")]).1.contains("não encontrei as palavras"));
    assert!(porque(&[("Mete a mão", "hoje", "vamos falar de")]).1.contains("primeiros segundos"));
    assert!(porque(&[("Mete a mão", "brilho", "trabalho todo")]).1.contains("não havia fala que chegasse"), "{}", porque(&[("Mete a mão", "brilho", "trabalho todo")]).1);
    // Colados um ao outro: fica o primeiro.
    let (n, nao) = porque(&[("Pinta", "pétala", "primeiro pinta"), ("Mete a mão", "pétala", "com calma, e")]);
    assert_eq!(n, 1, "{nao}");
    // Longe um do outro, os dois.
    assert_eq!(porque(&[("Pinta", "pétala", "pinta a pétala"), ("Mete a mão", "brilho", "seca na lâmpada")]).0, 2);
    // A marca de outros num plano destes não se mostra sem perguntar.
    let mut com_marca = p.clone();
    com_marca.ia.planos[2].marcas_de_outros = vec!["Marca X".into()];
    assert!(montar_com(&com_marca, &[("Mete a mão", "brilho", "seca na lâmpada")]).ia.decisoes.iter().all(|d| d.area != AREA));
    // A que já está em quem fala, sim: na camisola, vê-se o vídeo todo.
    com_marca.ia.planos.iter_mut().filter(|x| x.papel == "fala").for_each(|x| x.marcas_de_outros = vec!["MARCA X".into()]);
    assert_eq!(montar_com(&com_marca, &[("Mete a mão", "brilho", "seca na lâmpada")]).ia.decisoes.iter().filter(|d| d.area == AREA).count(), 1);
}

#[test]
fn respeita_os_numeros_do_objectivo() {
    let mut p = fala_e_trabalho();
    p = com_clips(&p, vec![plano("f", "a", 400, 31_000)]);
    let pede = |i: i64| pedido(i, i + 4000, 0, 8000);
    let r = |dura: [i64; 2], parte: f64, cara: i64| PorCimaDaFicha { dura_ms: dura, parte, cara_ms: cara };
    let duram = |v: Vec<Result<PedidoPorCima, &'static str>>| v.into_iter().map(|x| x.map(|x| x.fim_ms - x.inicio_ms)).collect::<Vec<_>>();
    // O primeiro acaba a tempo de se ver a cara 2 s antes do segundo.
    assert_eq!(duram(confirmar(&p, &clips_de(&p), &[pede(13_000), pede(18_000)], &r([1500, 4000], 0.5, 2000))), [Ok(3000), Ok(4000)]);
    // Um quarto da fala não chega para três.
    let v = duram(confirmar(&p, &clips_de(&p), &[pede(5000), pede(14_000), pede(23_000)], &r([2000, 4000], 0.25, 3000)));
    assert_eq!((v[0], v[1], v[2]), (Ok(4000), Ok(3650), Err("a cara de quem fala já estava tapada tempo que chegue")));
    // Nunca por cima do último segundo e meio, nem depois de ela se calar.
    let fim = confirmar(&p, &clips_de(&p), &[pede(27_500)], &r([1500, 4000], 0.5, 2000)).remove(0).unwrap();
    assert!(fim.fim_ms <= 31_000 - ULTIMOS_MS, "{fim:?}");
}

/// Um corte da fala perto de uma ponta fica tapado, em vez de se ver a cara a saltar logo a seguir.
#[test]
fn tapa_os_cortes_da_fala() {
    let mut p = fala_e_trabalho();
    p = com_clips(&p, vec![plano("um", "a", 400, 9000), plano("dois", "a", 11_400, 31_000)]);
    let r = PorCimaDaFicha { dura_ms: [1500, 4000], parte: 0.5, cara_ms: 2000 };
    let um = |i: i64, ate: i64| confirmar(&p, &clips_de(&p), &[pedido(i, i + 4000, 0, ate)], &r).remove(0).unwrap();
    assert_eq!(um(11_800, 4000).inicio_ms, 11_400, "a cara saltava e 0,4 s depois mudava outra vez");
    assert_eq!(um(5500, 3200).fim_ms, 8400, "sem imagem para tapar o corte, afasta-se dele");
    let x = um(5300, 8000);
    assert_eq!((x.inicio_ms, x.fim_ms), (5300, 11_700), "atravessa-o e continua do outro lado");
}

#[test]
fn desfaz_se_e_nao_volta_sozinho() {
    let p = montar_com(&fala_e_trabalho(), &[("Pinta a pétala", "pétala", "pinta a pétala"), ("Mete a mão", "brilho", "seca na lâmpada")]);
    let (q, r) = acabado(&p);
    assert_eq!(r.postos, 2);
    let id = q.ia.decisoes.iter().find(|d| d.area == AREA).unwrap().id.clone();
    let muda = |p: &Projecto, r: Postos| { let mut q = com_clips(p, r.clips); q.ia.decisoes = r.decisoes; q };
    let sem = muda(&q, desfazer(&q, &id));
    assert_eq!((de_cima(&sem).len(), juntos_no_som(&sem)), (1, juntos_no_som(&q)));
    // Volta a pôr-se igual.
    let volta = muda(&sem, desfazer(&sem, &id));
    assert_eq!(de_cima(&volta), de_cima(&q));
    // «Tirar o plano por cima» no separador do plano é a mesma coisa.
    let clip = clips_de(&q).iter().find(|c| c.por_cima.is_some()).unwrap().id.clone();
    assert_eq!(de_cima(&muda(&q, tirar(&q, &clip))), de_cima(&sem));
    // Montar outra vez não o torna a pôr, e o outro refaz-se.
    let outra = acabado(&montar_com(&sem, &[("Pinta a pétala", "pétala", "pinta a pétala"), ("Mete a mão", "brilho", "seca na lâmpada")]));
    assert_eq!((outra.1.postos, de_cima(&outra.0).len()), (1, 1), "{:?}", outra.1.avisos);
    assert_eq!(outra.0.ia.decisoes.iter().filter(|d| d.area == AREA).map(|d| d.estado.as_str()).collect::<Vec<_>>(), ["feita", "desfeita"]);
    // Trancado, fica onde está; só o outro se refaz.
    let mut trancado = q.clone();
    trancado.ia.decisoes.iter_mut().filter(|d| d.id == id).for_each(|d| d.trancada = true);
    let outra = acabado(&montar_com(&trancado, &[("Mete a mão", "brilho", "seca na lâmpada")])).0;
    assert_eq!(de_cima(&outra), de_cima(&q));
    assert!(outra.ia.decisoes.iter().any(|d| d.id == id));
}

/// Tirar um que não veio da IA: sai com os lados todos, e só ele.
#[test]
fn tirar_um_posto_a_mao() {
    let mut fala = vec![plano("um", "a", 0, 4000), plano("dois", "a", 5000, 9000)];
    encostar(&mut fala);
    let p = com_clips(&exemplo(), pousar(fala.clone(), &[posto(pedido(3000, 7000, 0, 9000))]));
    assert_eq!(tirar(&p, "x-p2").clips, fala);
    assert_eq!(tirar(&p, "um").clips, clips_de(&p), "um plano sem nada por cima fica como está");
}

/// A linha do tempo monta-se do zero a cada mudança, e uma decisão sobre a fala não os pode deitar fora.
#[test]
fn ficam_quando_a_linha_do_tempo_se_monta_outra_vez() {
    let (mut q, _) = acabado(&montar_com(&fala_e_trabalho(), &[("Mete a mão", "brilho", "seca na lâmpada")]));
    let antes = de_cima(&q);
    assert_eq!(antes.len(), 1);
    // Uma cor dada à mão ao que se vê por cima fica com ele.
    let cor = AjusteDeCor { exposicao: 0.3, ..Default::default() };
    let mut clips = clips_de(&q);
    clips.iter_mut().filter(|c| c.por_cima.is_some()).for_each(|c| c.cor = Some(cor));
    q = com_clips(&q, clips);
    let ids = |v: &[Clip]| v.iter().map(|c| c.id.clone()).collect::<Vec<_>>();
    let (v, _) = crate::corte::edicao::acertar(&q, &[], &[], &regras(&q));
    assert_eq!((&v, ids(&v)), (&clips_de(&q), ids(&clips_de(&q))), "nada mudou");
    // Sai 1 s de fala antes dele: anda para trás 1 s, por cima das mesmas palavras.
    q.corte.sugestoes.push(Sugestao { id: "s".into(), tipo: TipoSugestao::Plano, bruto_id: "a".into(), inicio_ms: 14_000, fim_ms: 15_000, motivo: String::new(), estado: EstadoSugestao::Aceite });
    let auto = com_clips(&q, crate::corte::edicao::acertar(&q, &["s".into()], &[], &regras(&q)).0);
    assert_eq!(de_cima(&auto), [(antes[0].0 - 1000, antes[0].1, antes[0].2)]);
    // Com a linha do tempo editada à mão, também.
    q.linha_do_tempo.editada_a_mao = true;
    let a_mao = com_clips(&q, crate::corte::edicao::acertar(&q, &["s".into()], &[], &regras(&q)).0);
    assert_eq!(de_cima(&a_mao), de_cima(&auto));
    // E um corte por baixo dele não faz a imagem saltar.
    q.corte.sugestoes.last_mut().unwrap().inicio_ms = 24_000;
    q.corte.sugestoes.last_mut().unwrap().fim_ms = 24_500;
    q.linha_do_tempo.editada_a_mao = false;
    let v = crate::corte::edicao::acertar(&q, &["s".into()], &[], &regras(&q)).0;
    let lados: Vec<&Clip> = v.iter().filter(|c| c.por_cima.is_some()).collect();
    assert_eq!(lados.len(), 2, "{:?}", resumo(&v));
    let fim = lados[0].por_cima.as_ref().unwrap().inicio_ms + lados[0].duracao_ms();
    assert_eq!(lados[1].por_cima.as_ref().unwrap().inicio_ms, fim);
}

/// Os cortes vão às batidas pela fala: o que está por cima não conta como corte, e fica por cima das mesmas palavras.
#[test]
fn as_batidas_nao_os_perdem() {
    let (mut q, _) = acabado(&montar_com(&fala_e_trabalho(), &[("Mete a mão", "brilho", "seca na lâmpada")]));
    let m = serde_json::from_value(serde_json::json!({ "caminho": "m.wav", "nome": "m", "duracao_ms": 120_000 })).unwrap();
    crate::corte::musica::definir(&mut q, Some(m));
    q.ritmo.ficheiro = Some("m.wav".into());
    q.ritmo.batidas_ms = (0..200).map(|k| k * 500).collect();
    q.ritmo.fortes_ms = (0..50).map(|k| k * 2000).collect();
    q.ritmo.manda = QuemManda::Musica;
    q.ritmo.encaixar = true;
    let limpo = levantado(&q).0;
    let (a, b) = (crate::ritmo::encaixe::encaixar(&q, false), crate::ritmo::encaixe::encaixar(&limpo, false));
    assert_eq!((a.pedidos, a.na_batida, &a.acertos), (b.pedidos, b.na_batida, &b.acertos));
    assert_eq!(levantar(&a.clips, |_| true).0, b.clips);
    assert_eq!(a.clips.iter().filter(|c| c.por_cima.is_some()).count(), 1);
    // Outra vez, por cima do que já foi: igual.
    let mut r = com_clips(&q, a.clips.clone());
    r.ritmo.acertos = a.acertos.clone();
    assert_eq!(crate::ritmo::encaixe::encaixar(&r, false).clips, a.clips);
    // E na exportação ouve-se a fala e vê-se o outro ficheiro.
    let c = a.clips.iter().find(|c| c.por_cima.is_some()).unwrap();
    assert_eq!((c.bruto_id.as_str(), crate::camaras::imagem(&r, c).bruto_id.as_str()), ("a", "b"));
    assert_eq!(exportar::clips_de_video(&r).len(), a.clips.len());
}

// ───────────────────────── Com a linha do tempo mexida à mão ─────────────────────────

/// Números ao acaso, sempre os mesmos.
struct Acaso(u64);
impl Acaso {
    fn ate(&mut self, n: i64) -> i64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % n.max(1) as u64) as i64
    }
}
fn cor(exposicao: f64) -> Option<AjusteDeCor> {
    Some(AjusteDeCor { exposicao, ..Default::default() })
}
/// Um gesto do ecrã (`edicao.ts`): dividir (e ver a outra metade de outra câmara), aparar, apagar, dar cor ou levar para outro sítio.
fn mexer(v: &mut Vec<Clip>, r: &mut Acaso) {
    let i = r.ate(v.len() as i64) as usize;
    let c = v[i].clone();
    let dura = c.saida_ms - c.entrada_ms;
    match r.ate(5) {
        0 if dura >= 400 => {
            let corte = c.entrada_ms + 200 + r.ate(dura - 399);
            v[i] = c.com_trecho(c.entrada_ms, corte);
            let camara = c.camara.clone().or((r.ate(3) == 0).then(|| "lado".into()));
            v.insert(i + 1, Clip { id: crate::projecto::novo_id(), camara, ..c.com_trecho(corte, c.saida_ms) });
        }
        1 if dura > 200 => {
            let sai = r.ate(dura - 199);
            v[i] = if r.ate(2) == 0 { c.com_trecho(c.entrada_ms + sai, c.saida_ms) } else { c.com_trecho(c.entrada_ms, c.saida_ms - sai) };
        }
        2 if v.len() > 1 => drop(v.remove(i)),
        3 => v[i].cor = cor(r.ate(9) as f64 / 10.0),
        _ => {
            v.remove(i);
            v.insert(r.ate(v.len() as i64 + 1) as usize, c);
        }
    }
    encostar(v);
}
fn a_mao(clips: Vec<Clip>) -> Projecto {
    let mut p = com_clips(&exemplo(), clips);
    p.linha_do_tempo.editada_a_mao = true;
    p
}
/// Uma decisão qualquer noutro sítio do vídeo: não muda nada nestes planos.
fn decidir(p: &Projecto) -> Projecto {
    com_clips(p, crate::corte::edicao::acertar(p, &[], &[], &regras(p)).0)
}
fn cortar(p: &Projecto, inicio_ms: i64, fim_ms: i64) -> Projecto {
    let mut q = p.clone();
    q.corte.sugestoes.push(Sugestao { id: "s".into(), tipo: TipoSugestao::Plano, bruto_id: "a".into(), inicio_ms, fim_ms, motivo: String::new(), estado: EstadoSugestao::Aceite });
    com_clips(&q, crate::corte::edicao::acertar(&q, &["s".into()], &[], &regras(&q)).0)
}
/// O que se vê e se ouve em cada plano, com o nome e a cor dele.
fn a_vista(p: &Projecto) -> Vec<(String, i64, i64, Option<i64>, Option<AjusteDeCor>)> {
    clips_de(p).into_iter().map(|c| (c.id, c.entrada_ms, c.saida_ms, c.por_cima.map(|x| x.inicio_ms), c.cor)).collect()
}

/// Depois de o Davi dividir, aparar, apagar ou mudar planos de sítio, uma decisão noutro ponto deixa tudo como ele deixou, e um corte da
/// fala nunca dá dois planos com o mesmo nome (o projecto deixava de se gravar).
#[test]
fn o_que_se_faz_a_mao_fica_como_esta() {
    let mut r = Acaso(20_261_224);
    let (mut repetidos, mut mudados, mut som, mut caso) = (0, 0, 0, String::new());
    for n in 0..1000 {
        let mut v = vec![plano("fala", "a", 0, 9000), plano("dois", "a", 10_000, 19_000)];
        encostar(&mut v);
        let outro = da("y", pedido(8000, 11_500, 6000, 12_000));
        v = pousar(v, &[posto(pedido(3000, 6000, 1000, 5000)), outro]);
        for _ in 0..=r.ate(3) {
            mexer(&mut v, &mut r);
        }
        let p = a_mao(v);
        let q = decidir(&p);
        let c = cortar(&p, 5000, 5000 + 300 + r.ate(4000));
        // Tirá-los todos e voltar a pô-los (os cortes a irem às batidas) também não muda nada.
        let (quem_fala, tirados) = levantar(&clips_de(&p), |_| true);
        let volta = com_clips(&p, super::pousar(quem_fala, &tirados, &clips_de(&p)));
        repetidos += i32::from(crate::projecto::validar(&q).is_err() || crate::projecto::validar(&c).is_err());
        som += i32::from(juntos_no_som(&q) != juntos_no_som(&p));
        for q in [&q, &volta] {
            if a_vista(q) != a_vista(&p) {
                mudados += 1;
                if caso.is_empty() {
                    caso = format!("{n}\n{:?}\n{:?}", clips_de(&p), clips_de(q));
                }
            }
        }
    }
    assert_eq!((repetidos, som, mudados), (0, 0, 0), "{caso}");
}

/// Uma fala dividida, ou aparada, antes do plano de cima: o que está por baixo dele junta-se ao pedaço de quem fala a que está
/// encostado, e nunca fica com o nome (nem com os efeitos) do plano de cima.
#[test]
fn a_fala_por_baixo_nunca_fica_com_o_nome_do_plano_de_cima() {
    let v = pousar(vec![plano("fala", "a", 0, 10_000)], &[posto(pedido(3000, 6000, 1000, 5000))]);
    let mut dividida = v.clone();
    dividida[0].saida_ms = 1500;
    dividida.insert(1, plano("n", "a", 1500, 3000));
    let mut aparada = v.clone();
    aparada[0].saida_ms = 2500;
    assert_eq!(resumo(&tirar(&a_mao(dividida.clone()), "x-p1").clips), [("fala", 0, 1500, None), ("n", 1500, 10_000, None)]);
    assert_eq!(resumo(&tirar(&a_mao(aparada.clone()), "x-p1").clips), [("fala", 0, 2500, None), ("x-d", 3000, 10_000, None)]);
    for v in [dividida, aparada] {
        let p = a_mao(v);
        assert_eq!(a_vista(&decidir(&p)), a_vista(&p));
    }
}

/// Apagado o primeiro lado de um plano por cima, um corte por baixo do segundo parte-o em dois com nomes diferentes.
#[test]
fn apagado_um_lado_o_outro_parte_se_sem_repetir_o_nome() {
    let mut v = vec![plano("um", "a", 0, 4000), plano("dois", "a", 5000, 9000)];
    encostar(&mut v);
    let mut v = pousar(v, &[posto(pedido(3000, 8000, 0, 9000))]);
    v.retain(|c| c.id != "x-p1");
    encostar(&mut v);
    let q = cortar(&a_mao(v), 6000, 6500);
    assert!(crate::projecto::validar(&q).is_ok(), "{:?}", resumo(&clips_de(&q)));
}

/// A câmara trocada num pedaço da fala, mesmo antes do plano de cima.
#[test]
fn trocar_a_camara_ao_lado_de_um_plano_por_cima() {
    use crate::camaras::{com_trocas, testes::{bruto_de, camara_de}, Troca};
    let mut p = a_mao(pousar(vec![plano("fala", "a", 0, 10_000)], &[posto(pedido(3000, 6000, 1000, 5000))]));
    p.brutos.push(bruto_de("lado", 20_000, true));
    let g = serde_json::json!({ "id": "g", "confirmada": true, "som": "cara", "camaras": [] });
    let mut g: crate::projecto::camaras::Gravacao = serde_json::from_value(g).unwrap();
    g.camaras = vec![camara_de("cara", &[("a", 0.0, 1.0)]), camara_de("lado", &[("lado", 0.0, 1.0)])];
    p.gravacoes = vec![g];
    let q = com_trocas(&p, &[Troca { bruto_id: "a".into(), inicio_ms: 2000, fim_ms: 3000, camara: "lado".into() }]);
    assert_eq!(clips_de(&q).len(), 4, "{:?}", resumo(&clips_de(&q)));
    let d = decidir(&q);
    assert!(crate::projecto::validar(&d).is_ok(), "{:?}", resumo(&clips_de(&d)));
    assert_eq!(a_vista(&d), a_vista(&q));
}

/// O que o Davi deu a cada pedaço: a cor do resto da fala, o plano de cima dividido com duas cores, e um que ele encurtou muito.
#[test]
fn uma_decisao_noutro_sitio_nao_desfaz_o_que_se_fez_a_mao() {
    let v = pousar(vec![plano("fala", "a", 0, 10_000)], &[posto(pedido(3000, 6000, 1000, 5000))]);
    let ve = |v: Vec<Clip>, que: &str| {
        let mut p = a_mao(v);
        encostar(&mut p.linha_do_tempo.faixas[0].clips);
        assert_eq!(a_vista(&decidir(&p)), a_vista(&p), "{que}");
        assert_eq!(a_vista(&com_clips(&p, crate::ritmo::encaixe::encaixar(&p, true).clips)), a_vista(&p), "{que}, nas batidas");
    };
    let mut colorida = v.clone();
    colorida[2].cor = cor(0.5);
    ve(colorida, "a cor do resto da fala");
    let mut dividido = v.clone();
    let c = dividido[1].clone();
    dividido[1] = Clip { cor: cor(0.1), ..c.com_trecho(3000, 4500) };
    dividido.insert(2, Clip { id: "n".into(), cor: cor(0.7), ..c.com_trecho(4500, 6000) });
    ve(dividido, "dividido em dois");
    let mut curto = v.clone();
    curto[1] = curto[1].com_trecho(3000, 3300);
    ve(curto, "com 0,3 s");
    // Na linha do tempo automática, a cor de cada pedaço de quem fala também fica com ele.
    let mut p = acabado(&montar_com(&fala_e_trabalho(), &[("Mete a mão", "brilho", "seca na lâmpada")])).0;
    let mut clips = clips_de(&p);
    let i = clips.iter().position(|c| c.por_cima.is_some()).unwrap() + 1;
    clips[i].cor = cor(0.5);
    p = com_clips(&p, clips);
    assert_eq!(a_vista(&decidir(&p)), a_vista(&p), "no automático");
}

/// Desfazer e voltar a pôr devolve-o como estava, com a cor que tinha.
#[test]
fn volta_com_a_cor_que_tinha() {
    let (mut q, _) = acabado(&montar_com(&fala_e_trabalho(), &[("Mete a mão", "brilho", "seca na lâmpada")]));
    let mut clips = clips_de(&q);
    clips.iter_mut().filter(|c| c.por_cima.is_some()).for_each(|c| c.cor = cor(0.3));
    q = com_clips(&q, clips);
    let id = q.ia.decisoes.iter().find(|d| d.area == AREA).unwrap().id.clone();
    let muda = |p: &Projecto| { let r = desfazer(p, &id); let mut q = com_clips(p, r.clips); q.ia.decisoes = r.decisoes; q };
    assert_eq!(a_vista(&muda(&muda(&q))), a_vista(&q));
}

/// Uma decisão que não muda nada não mexe na duração de um plano por cima, por mais que a música leve os cortes às batidas; e a cara
/// nunca aparece só um instante entre ele e um corte.
#[test]
fn uma_decisao_que_nao_muda_nada_deixa_os_na_mesma() {
    let mut r = Acaso(7);
    let (mut mudaram, mut instantes, mut postos, mut caso) = (0, 0, 0, String::new());
    for n in 0..300 {
        let mut p = exemplo();
        p.objectivo.codigo = "falar".into();
        p.brutos[0].media.duracao_ms = 40_000;
        p.brutos[1].media.duracao_ms = 40_000;
        // Frases com silêncios pelo meio, que saem.
        let (mut t, mut palavras, mut silencios) = (300 + r.ate(400), vec![], vec![]);
        while t < 36_000 {
            for _ in 0..4 + r.ate(12) {
                let dura = 150 + r.ate(300);
                palavras.push(Palavra { texto: format!("p{}", palavras.len()), inicio_ms: t, fim_ms: t + dura, confianca: None });
                t += dura + 20 + r.ate(120);
            }
            let calado = 700 + r.ate(1500);
            silencios.push([t, t + calado]);
            t += calado;
        }
        (p.corte.transcricoes[0].palavras, p.corte.transcricoes[0].silencios_ms) = (palavras, silencios);
        p.corte.transcricoes.truncate(1);
        p.corte.sugestoes = sugerir::sugerir(&p, &regras(&p));
        p.corte.sugestoes.iter_mut().for_each(|s| s.estado = EstadoSugestao::Aceite);
        let m = serde_json::from_value(serde_json::json!({ "caminho": "m.wav", "nome": "m", "duracao_ms": 120_000 })).unwrap();
        crate::corte::musica::definir(&mut p, Some(m));
        let batida = 380 + r.ate(300);
        p.ritmo.ficheiro = Some("m.wav".into());
        p.ritmo.batidas_ms = (0..300).map(|k| k * batida).collect();
        p.ritmo.fortes_ms = (0..75).map(|k| k * 4 * batida).collect();
        (p.ritmo.manda, p.ritmo.encaixar) = (QuemManda::Musica, true);
        let de = r.ate(8000);
        for i in [6000 + r.ate(6000), 20_000 + r.ate(8000)] {
            p.ia.decisoes.push(proposta(pedido(i, i + 4000, de, de + 2000 + r.ate(5000)), String::new(), String::new()));
        }
        let montar = |p: &Projecto| { let mut q = p.clone(); q.linha_do_tempo = montada(&q, &regras(&q)); crate::ritmo::encaixe::acabar(&mut q); q };
        let (q, _) = acabado(&montar(&p));
        let volta = montar(&q);
        postos += de_cima(&q).len();
        if de_cima(&volta) != de_cima(&q) {
            mudaram += 1;
            if caso.is_empty() {
                caso = format!("{n}: {:?} {:?}", de_cima(&q), de_cima(&volta));
            }
        }
        for v in [&q, &volta] {
            let clips = clips_de(v);
            instantes += (1..clips.len().saturating_sub(1))
                .filter(|&i| clips[i].por_cima.is_none() && (clips[i - 1].por_cima.is_some() || clips[i + 1].por_cima.is_some()) && clips[i].duracao_ms() < AO_PE_DO_CORTE_MS)
                .count();
        }
    }
    assert!(postos > 200, "{postos}");
    assert_eq!((mudaram, instantes), (0, 0), "{caso}");
}

/// Os planos do trabalho que se vêem sozinhos.
fn sozinhos(p: &Projecto) -> Vec<(i64, i64)> {
    clips_de(p).iter().filter(|c| c.bruto_id == "b").map(|c| (c.entrada_ms, c.saida_ms)).collect()
}
fn guardados(p: &Projecto) -> Vec<&str> {
    p.ia.decisoes.iter().filter(|d| d.titulo.starts_with("Guardei")).map(|d| d.titulo.as_str()).collect()
}

/// Trancado por cima, ou trancado o corte que o guarda, montar outra vez deixa-o lá e não o mostra também sozinho: a IA nem o recebe.
#[test]
fn trancado_por_cima_nao_aparece_tambem_sozinho() {
    let (q, _) = acabado(&montar_com(&fala_e_trabalho(), &[("Pinta a pétala", "pétala", "pinta a pétala"), ("Mete a mão", "brilho", "seca na lâmpada")]));
    assert_eq!((sozinhos(&q), guardados(&q)), (vec![], vec!["Guardei 2 planos para mostrar por cima de quem fala"]));
    let monta_outra_vez = |q: &Projecto| {
        let mut p = sem_o_que_a_ia_pode_refazer(q, &regras(q));
        let v = pedacos(&p, &regras(&p));
        let texto = montar::pedido(&p, &v, None);
        let r = montar::aplicar(&p, &v, &montar::sem_ia(&v), false).unwrap();
        (p.corte.sugestoes, p.ia.decisoes) = (r.sugestoes, r.decisoes);
        p.linha_do_tempo = montada(&p, &regras(&p));
        (p, texto)
    };
    let mut um = q.clone();
    let segundo = um.ia.decisoes.iter_mut().filter(|d| d.area == AREA).max_by_key(|d| d.por_cima.as_ref().unwrap().de.inicio_ms).unwrap();
    segundo.trancada = true;
    let (p, texto) = monta_outra_vez(&um);
    assert!(texto.contains("Pinta a pétala") && !texto.contains("Mete a mão"), "{texto}");
    assert_eq!((sozinhos(&p), de_cima(&p).len()), (vec![(1500, 6000)], 1));
    assert_eq!(guardados(&p), ["Guardei 1 plano para mostrar por cima de quem fala"]);
    // E outra vez, igual.
    let (p, _) = monta_outra_vez(&p);
    assert_eq!((sozinhos(&p), de_cima(&p).len(), guardados(&p).len()), (vec![(1500, 6000)], 1, 1));
    let mut o_corte = q.clone();
    o_corte.ia.decisoes.iter_mut().filter(|d| d.titulo.starts_with("Guardei")).for_each(|d| d.trancada = true);
    let (p, _) = monta_outra_vez(&o_corte);
    assert_eq!((sozinhos(&p), de_cima(&p)), (vec![], de_cima(&q)));
}

/// «Desfazer: Guardei 2 planos…»: passam a ver-se sozinhos e saem de cima. Ao voltar, voltam para cima. À mão é igual.
#[test]
fn desfeito_o_corte_que_o_guarda_sai_de_cima() {
    let (q, _) = acabado(&montar_com(&fala_e_trabalho(), &[("Mete a mão", "brilho", "seca na lâmpada")]));
    let ids = q.ia.decisoes.iter().find(|d| d.titulo.starts_with("Guardei")).unwrap().sugestao_ids.clone();
    // O que `trocar` e `comOsDeCima` fazem no ecrã.
    let troca = |p: &Projecto, corte: EstadoSugestao, escolha: &str| {
        let mut p = p.clone();
        p.corte.sugestoes.iter_mut().filter(|s| ids.contains(&s.id)).for_each(|s| s.estado = corte);
        p.ia.decisoes.iter_mut().filter(|d| d.area == AREA).for_each(|d| d.estado = escolha.into());
        com_clips(&p, crate::corte::edicao::acertar(&p, &ids, &[], &regras(&p)).0)
    };
    for editada in [false, true] {
        let mut p = q.clone();
        p.linha_do_tempo.editada_a_mao = editada;
        let sem = troca(&p, EstadoSugestao::Recusada, "desfeita");
        assert_eq!((de_cima(&sem), sozinhos(&sem).last().unwrap().1), (vec![], 12_000), "à mão: {editada}");
        let volta = troca(&sem, EstadoSugestao::Aceite, "feita");
        assert_eq!((de_cima(&volta), sozinhos(&volta)), (de_cima(&p), sozinhos(&p)), "à mão: {editada}");
    }
}

/// Numa linha do tempo mexida à mão, um corte da fala encurta o plano por cima, ou tira-o. Desfeito o corte, volta tudo ao que estava.
#[test]
fn desfeito_um_corte_da_fala_o_plano_por_cima_volta_inteiro() {
    let mut p = a_mao(vec![plano("fala", "a", 0, 20_000)]);
    p.brutos.iter_mut().for_each(|b| b.media.duracao_ms = 20_000);
    let mut d = proposta(pedido(5000, 8000, 1000, 4000), String::new(), String::new());
    (d.id, d.estado) = ("x".into(), "feita".into());
    p.ia.decisoes = vec![d.clone()];
    p = com_clips(&p, super::pousar(clips_de(&p), &[pousado(&d).unwrap()], &[]));
    assert_eq!(de_cima(&p), [(5000, 3000, 1000)]);
    let voltar = |p: &Projecto| {
        let mut q = p.clone();
        q.corte.sugestoes.iter_mut().for_each(|s| s.estado = EstadoSugestao::Pendente);
        com_clips(&q, crate::corte::edicao::acertar(&q, &["s".into()], &[], &regras(&q)).0)
    };
    for (i, f) in [(6000, 7000), (5500, 7700), (4600, 8600), (7200, 9500), (3000, 5900), (1000, 2000), (12_000, 15_000)] {
        let cortada = cortar(&p, i, f);
        assert_eq!(resumo(&clips_de(&voltar(&cortada))), resumo(&clips_de(&p)), "{i} a {f}: {:?}", resumo(&clips_de(&cortada)));
    }
    // Quando sai com o corte, diz-se.
    let mut q = p.clone();
    q.corte.sugestoes.push(Sugestao { id: "s".into(), tipo: TipoSugestao::Plano, bruto_id: "a".into(), inicio_ms: 4600, fim_ms: 8600, motivo: String::new(), estado: EstadoSugestao::Aceite });
    let avisos = crate::corte::edicao::acertar(&q, &["s".into()], &[], &regras(&q)).1;
    assert!(avisos.len() == 1 && avisos[0].contains("saiu com este corte"), "{avisos:?}");
    // O que alguém encurtou à mão fica curto: só volta o que o corte tinha tirado.
    let mut v = clips_de(&cortar(&p, 6000, 7000));
    let k = v.iter().rposition(|c| c.por_cima.is_some()).unwrap();
    v[k] = v[k].com_trecho(7000, 7500);
    v[k + 1].entrada_ms = 7500;
    encostar(&mut v);
    let encurtado = com_clips(&cortar(&p, 6000, 7000), v);
    assert_eq!(de_cima(&voltar(&encurtado)), [(5000, 2500, 1000)]);
}

/// Escolhido por quem edita: tapa só o bocado, a cara volta, e tirá-lo deixa tudo como estava. A linha do tempo continua a ser a da IA.
#[test]
fn a_pedido_tapa_se_so_um_bocado() {
    let p = com_clips(&exemplo(), { let mut f = vec![plano("um", "a", 0, 3000), plano("dois", "a", 4000, 14_000), plano("z", "b", 0, 2000)]; encostar(&mut f); f });
    let de = |inicio_ms, fim_ms| TrechoDoBruto { bruto_id: "b".into(), inicio_ms, fim_ms };
    let r = por_aqui(&p, "dois", 6000, de(5000, 8000), "o frasco".into());
    let id = r.decisoes.last().unwrap().id.clone();
    let nomes = [nome(&id, 0), depois(&id, 0)];
    assert_eq!(resumo(&r.clips), [("um", 0, 3000, None), ("dois", 4000, 7000, None), (nomes[0].as_str(), 7000, 10_000, Some(5000)), (nomes[1].as_str(), 10_000, 14_000, None), ("z", 0, 2000, None)]);
    let d = r.decisoes.last().unwrap();
    assert!(d.trancada && d.estado == "feita" && d.titulo.contains("o frasco") && d.clip_ids == [nomes[0].clone()] && !da_ia(d));
    let q = Projecto { ia: crate::projecto::ia::Ia { decisoes: r.decisoes.clone(), ..p.ia.clone() }, ..com_clips(&p, r.clips.clone()) };
    assert_eq!(resumo(&tirar(&q, &nomes[0]).clips), resumo(&clips_de(&p)));
    // Montar outra vez sozinho mantém-no.
    assert_eq!(das_escolhas(&q).len(), 1);
    // Perto do fim do plano, recua para caber; e num plano que não o deixa entrar, diz-se.
    assert_eq!(por_aqui(&p, "dois", 12_900, de(5000, 8000), String::new()).clips.iter().filter(|c| c.por_cima.is_some()).map(|c| (c.entrada_ms, c.saida_ms)).collect::<Vec<_>>(), [(11_000, 14_000)]);
    // A mesma fala duas vezes: vai para a que se escolheu, e a outra não muda.
    let duas = com_clips(&p, { let mut f = vec![plano("dois", "a", 4000, 14_000), plano("z", "b", 0, 2000), plano("outra", "a", 4000, 14_000)]; encostar(&mut f); f });
    let v = por_aqui(&duas, "outra", 15_000, de(5000, 8000), String::new()).clips;
    assert_eq!(v.iter().filter(|c| c.por_cima.is_some()).map(|c| (c.posicao_ms, c.entrada_ms, c.saida_ms)).collect::<Vec<_>>(), [(15_000, 7000, 10_000)]);
    assert_eq!(v[0], clips_de(&duas)[0]);
    let nada = por_aqui(&p, "nao-ha", 0, de(0, 3000), String::new());
    assert!(nada.postos == 0 && nada.avisos.len() == 1 && nada.clips == clips_de(&p));
}
