use super::super::montar::testes::{com, exemplo, montado};
use super::super::montar::{pedacos, sem_o_que_a_ia_pode_refazer, Aparo, FrasePedida};
use super::*;
use crate::corte::sugerir::Afinacao;
use crate::projecto::ia::PlanoVisto;
use crate::projecto::{novo_id, Trecho};

/// O exemplo de `montar`, com o «b» a ter três planos sem fala: 0–6 s, 6–12 s (este tremido) e 12–18 s.
fn material() -> (Projecto, Vec<Pedaco>) {
    let mut p = exemplo();
    p.brutos[1].media.duracao_ms = 18_000;
    p.ia.planos[4].desfocado[0].fim_ms = 12_000;
    p.ia.planos.push(PlanoVisto {
        id: novo_id(), bruto_id: "b".into(), inicio_ms: 12_000, fim_ms: 18_000, papel: "resultado".into(), descricao: "Flor de perto".into(), melhor_ms: vec![16_000],
        ..Default::default()
    });
    let p = sem_o_que_a_ia_pode_refazer(&p, &Afinacao::default());
    let v = pedacos(&p, &Afinacao::default());
    (p, v)
}
fn n(v: &[Pedaco], b: &str, inicio_ms: i64) -> usize {
    v.iter().position(|x| x.bruto_id == b && x.inicio_ms == inicio_ms).unwrap()
}
/// Escolhe o plano 0–6 s do «b» (dele, o segundo do meio) e a fala toda.
fn escolha(v: &[Pedaco]) -> Montagem {
    let b = n(v, "b", 0) as u32 + 1;
    Montagem { ordem: vec![b, 1, 2], porque_da_ordem: "prende".into(), aparar: vec![Aparo { pedaco: b, de: 1.0, ate: 3.0 }], ..Default::default() }
}
fn olhado(plano: usize, boas: &[u32], melhor: u32) -> Olhado {
    Olhado { plano: plano as u32 + 1, boas: boas.to_vec(), melhor, porque: "A mão ainda roda o frasco.".into(), ..Default::default() }
}
fn no_video(p: &Projecto, v: &[Pedaco], m: &Montagem) -> Vec<(String, i64, i64)> {
    montado(&com(p, montar::aplicar(p, v, m, true).unwrap()))
}

#[test]
fn mostra_os_escolhidos_quase_segundo_a_segundo_e_as_reservas() {
    let (p, v) = material();
    let g = grupos(&p, &v, &escolha(&v));
    assert_eq!(g.len(), 1);
    let (b, reserva) = (n(&v, "b", 0), n(&v, "b", 12_000));
    assert_eq!(g[0].planos.iter().map(|(i, ms)| (*i, ms.len())).collect::<Vec<_>>(), [(b, 7), (0, 1), (1, 1)], "o plano inteiro, e uma imagem por frase");
    assert_eq!(g[0].reservas, [(reserva, 16_000)], "a melhor imagem da que presta; a tremida não é reserva");

    // O que quem montou disse que não é deste vídeo não se oferece para o lugar de outro.
    let com_fora = |saiu: &str| {
        let fora = vec![montar::Fora { pedacos: vec![reserva as u32 + 1], titulo: "Tirei a flor".into(), porque: "É de outro dia".into(), saiu: saiu.into() }];
        grupos(&p, &v, &Montagem { fora, ..escolha(&v) })[0].reservas.len()
    };
    assert_eq!([com_fora("a_mais"), com_fora("repete"), com_fora("nao_serve")], [1, 1, 0]);

    // Os números das imagens correm pelos planos e acabam nas reservas.
    let fotos: Vec<Fotograma> = g[0].imagens().iter().map(|&(_, ms)| Fotograma { ms, largura: 644, altura: 362, jpeg: vec![1] }).collect();
    let t = serde_json::to_string(&conteudo(&v, &g[0], &fotos)).unwrap();
    assert!(t.contains(&format!("Plano {} (6,0 s). Descrito como: Mão com a flor acabada. Ouve-se: ninguém fala", b + 1)), "{t}");
    assert!(t.contains("Imagem 1, aos 0,4 s:") && t.contains("Imagem 10, aos 4,0 s:") && !t.contains("Imagem 11"));
    assert!(t.contains(&format!("Reserva {}: Flor de perto", reserva + 1)));

    // Onde não se escolhe pelos planos, não se pergunta nem se paga.
    let de = |codigo: &str| {
        let mut p = p.clone();
        p.objectivo.codigo = codigo.into();
        p
    };
    assert!(grupos(&de("aula"), &v, &escolha(&v)).is_empty() && custo(&de("aula"), &v) == 0.0);
    assert_eq!(grupos(&de("testemunho"), &v, &escolha(&v))[0].planos.len(), 1, "num testemunho a fala não se julga aqui");
    assert!(grupos(&p, &v, &Montagem { ordem: vec![1, 2], ..Default::default() }).is_empty(), "só fala");
    assert!((0.03..0.2).contains(&custo(&p, &v)), "{}", custo(&p, &v));
    let caro = custo_pela_duracao(&p, 342_000);
    assert!((0.2..0.45).contains(&caro), "{caro}");
}

/// O que o Diogo viu a 23/12/2026: a descrição prometia o frasco, e o que entrava eram as mãos a pô-lo no sítio.
#[test]
fn encurta_a_volta_do_que_esta_bem_filmado() {
    let (p, v) = material();
    let (m, b) = (escolha(&v), n(&v, "b", 0));
    let g = grupos(&p, &v, &m);
    let com = |o: Olhado| aplicar(&v, &m, &g, &[Some(Resposta { planos: vec![o] })], false).unwrap();
    // Imagens aos 0,4 1,3 2,1 3,0 3,9 4,7 e 5,6 s. Nas quatro primeiras ainda se arranja o frasco: dos 2 s pedidos passa para o fim.
    let r = no_video(&p, &v, &com(olhado(b, &[5, 6, 7], 6)));
    assert_eq!((r[0].0.as_str(), r[0].2 - r[0].1), ("b", 2000), "{r:?}");
    assert!(r[0].1 >= 3700 && r[0].2 <= 6000, "{r:?}");
    // Está tudo bem: fica o que quem montou pediu.
    assert_eq!(no_video(&p, &v, &com(olhado(b, &[1, 2, 3, 4, 5, 6, 7], 3)))[0], ("b".into(), 1000, 3000));
    // Boas dos dois lados e uma mão a passar no meio: o lado da melhor.
    let r = no_video(&p, &v, &com(olhado(b, &[1, 2, 5, 6, 7], 1)));
    assert!(r[0].1 < 400 && r[0].2 <= 1750, "{r:?}");
    // O que se viu mau fica escrito, para a música não o voltar a pôr: aqui, tudo até ao meio caminho entre a mão e o frasco quieto.
    let maus = mal_filmado(&v, &g, &[Some(Resposta { planos: vec![olhado(b, &[5, 6, 7], 6)] })]);
    assert_eq!(maus.iter().map(|t| (t.bruto_id.as_str(), t.inicio_ms, t.fim_ms)).collect::<Vec<_>>(), [("b", 0, 3707)]);
    assert!(mal_filmado(&v, &g, &[None]).is_empty());
    // Uma só imagem boa ainda dá um plano curto à volta dela. Um número que não é deste plano não conta.
    let r = no_video(&p, &v, &com(olhado(b, &[4, 9], 9)));
    assert!(r[0].1 <= 3000 && r[0].2 > 3000 && (800..=900).contains(&(r[0].2 - r[0].1)), "{r:?}");
}

#[test]
fn o_que_nao_serve_troca_se_por_uma_reserva_ou_sai() {
    let (p, v) = material();
    let (mut m, b, reserva) = (escolha(&v), n(&v, "b", 0), n(&v, "b", 12_000));
    m.frases = vec![FrasePedida { pedaco: b as u32 + 1, texto: "A flor".into() }];
    let g = grupos(&p, &v, &m);
    let com_troca = |troca: usize| aplicar(&v, &m, &g, &[Some(Resposta { planos: vec![Olhado { troca: troca as u32, ..olhado(b, &[], 0) }] })], false).unwrap();
    let r = com_troca(reserva + 1);
    assert_eq!(no_video(&p, &v, &r)[0], ("b".into(), 15_000, 17_000), "o mesmo sítio e a mesma duração, à volta da melhor imagem");
    assert!(r.frases.is_empty(), "a frase era do plano que saiu");
    let d = montar::aplicar(&p, &v, &r, true).unwrap().decisoes;
    let d = d.iter().find(|d| d.titulo == "Tirei planos que não serviam").unwrap();
    assert!(d.fez.ends_with("A mão ainda roda o frasco.") && d.sugestao_ids.len() == 1, "{}", d.fez);

    // Sem troca, ou com uma que não é reserva, sai só.
    for troca in [0, 1, 99] {
        assert!(no_video(&p, &v, &com_troca(troca)).iter().all(|x| x.0 == "a"));
    }
    // Um plano de que não falou, ou um grupo que falhou, fica como estava.
    let igual = no_video(&p, &v, &m);
    assert_eq!(no_video(&p, &v, &aplicar(&v, &m, &g, &[Some(Resposta::default())], false).unwrap()), igual);
    assert_eq!(no_video(&p, &v, &aplicar(&v, &m, &g, &[None], false).unwrap()), igual);
    // Se não sobrava nada, não se deixa o Davi sem vídeo.
    let so = Montagem { ordem: vec![b as u32 + 1], ..Default::default() };
    assert!(aplicar(&v, &so, &grupos(&p, &v, &so), &[Some(Resposta { planos: vec![olhado(b, &[], 0)] })], false).is_none());
}

#[test]
fn so_a_conversa_de_quem_filma_sai_da_fala() {
    let (p, v) = material();
    let m = escolha(&v);
    let g = grupos(&p, &v, &m);
    let com = |conversa: bool| aplicar(&v, &m, &g, &[Some(Resposta { planos: vec![Olhado { conversa, ..olhado(1, &[], 0) }] })], false).unwrap();
    assert_eq!(com(false).ordem, m.ordem, "a imagem não tira uma frase");
    let r = com(true);
    assert_eq!(r.ordem, [m.ordem[0], 1]);
    assert_eq!(r.fora[0].titulo, "Tirei conversa de quem filmava");
}

#[test]
fn o_que_o_davi_repos_nao_se_volta_a_julgar() {
    let (mut p, v) = material();
    let b = n(&v, "b", 0);
    montar::novo_corte(&mut p.corte.sugestoes, &v[b], "tirado", crate::projecto::EstadoSugestao::Recusada);
    assert!(grupos(&p, &v, &escolha(&v)).is_empty());
}

/// Muito material: parte-se em pedidos que o Hub aceita, e as imagens espaçam-se antes de passar de três.
#[test]
fn cabe_nos_pedidos_que_o_hub_aceita() {
    let mut p = exemplo();
    p.brutos.remove(0);
    p.brutos[0].media.duracao_ms = 400_000;
    p.ia.planos = (0..40)
        .map(|k| PlanoVisto {
            id: novo_id(), bruto_id: "b".into(), inicio_ms: k * 10_000, fim_ms: (k + 1) * 10_000, papel: "processo".into(), descricao: format!("Passo {k}"),
            preparacao: vec![Trecho { inicio_ms: k * 10_000, fim_ms: k * 10_000 + 2000 }], ..Default::default()
        })
        .collect();
    let p = sem_o_que_a_ia_pode_refazer(&p, &Afinacao::default());
    let v = pedacos(&p, &Afinacao::default());
    let m = Montagem { ordem: (1..=v.len() as u32).filter(|i| i % 4 != 0).collect(), ..Default::default() };
    let g = grupos(&p, &v, &m);
    assert!((2..=4).contains(&g.len()), "{}", g.len());
    assert!(g.iter().all(|g| g.imagens().len() <= 60 && !g.planos.is_empty()));
    let vistos: Vec<usize> = g.iter().flat_map(|g| g.planos.iter().map(|x| x.0)).collect();
    assert_eq!(vistos, montar::escolhidos(&v, &m), "todos, uma vez, pela ordem do vídeo");

    // Um plano parado de cinco minutos: as imagens espalham-se até ao fim dele, e cabem num pedido.
    let comprido = Pedaco { fim_ms: v[0].inicio_ms + 300_000, ..v[0].clone() };
    let ms = momentos(&comprido, INTERVALO_MS);
    assert_eq!(ms.len(), IMAGENS_POR_PEDIDO);
    assert!(comprido.fim_ms - ms.last().unwrap() < 4000);
    // Uma pessoa a falar meia hora para a câmara não se vê frase a frase.
    assert!(ve_a_fala(&p, 20) && !ve_a_fala(&p, 300));
}

/// Com um servidor a fingir: o que sai no pedido, e o que se faz com uma resposta estragada.
#[tokio::test]
async fn pedido_e_resposta() {
    use super::super::ver::testes::servidor_a_fingir;
    let (p, v) = material();
    let g = &grupos(&p, &v, &escolha(&v))[0];
    let fotos: Vec<Fotograma> = g.imagens().iter().map(|&(_, ms)| Fotograma { ms, largura: 644, altura: 362, jpeg: vec![0xff, 0xd8] }).collect();
    let boa = r#"{"planos":[{"plano":3,"boas":[4,5],"melhor":5,"troca":0,"conversa":false,"porque":"A mão entra"}]}"#;
    let (cliente, servidor) = servidor_a_fingir(boa, "end_turn").await;
    let (r, gasto) = olhar(&cliente, &p.objectivo, &v, g, &fotos).await.unwrap();
    assert_eq!((r.unwrap().planos[0].melhor, gasto.entrada), (5, 1000));
    let pedido = servidor.await.unwrap();
    assert_eq!(pedido.matches("\"media_type\":\"image/jpeg\"").count(), 10);
    assert!(pedido.contains("Tu vês.") && pedido.contains("O que interessa ver é") && pedido.contains("json_schema"));

    let (cliente, _servidor) = servidor_a_fingir("{\"planos\":[{", "max_tokens").await;
    let (r, gasto) = olhar(&cliente, &p.objectivo, &v, g, &fotos).await.unwrap();
    assert!(r.is_err() && gasto.entrada == 1000, "uma resposta estragada também se paga");
}
