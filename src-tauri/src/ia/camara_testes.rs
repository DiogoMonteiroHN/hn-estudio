use super::*;
use crate::camaras::testes::{bruto_de, camara_de};
use crate::projecto::camaras::Gravacao;
use crate::projecto::{novo, Palavra, Transcricao};

fn plano(b: &str, i: i64, f: i64, papel: &str, d: &str) -> PlanoVisto {
    PlanoVisto { id: format!("{b}{i}"), bruto_id: b.into(), inicio_ms: i, fim_ms: f, papel: papel.into(), descricao: d.into(), ..Default::default() }
}
/// Uma aula de 60 s com a cara (que dá o som) e as mãos, que começaram 10 s depois. Uma frase a cada 5 s.
fn aula() -> Projecto {
    let mut p = novo("aula", None);
    p.objectivo.codigo = "aula".into();
    p.brutos = vec![bruto_de("cara", 60_000, true), bruto_de("maos", 50_000, true)];
    p.gravacoes = vec![Gravacao { id: "g".into(), confirmada: true, som: "c1".into(), recusada: false, camaras: vec![camara_de("c1", &[("cara", 0.0, 1.0)]), camara_de("c2", &[("maos", 10_000.0, 1.0)])] }];
    p.gravacoes[0].camaras[0].nome = "Cara".into();
    p.gravacoes[0].camaras[1].nome = "Mãos".into();
    let palavras = (0..12i64).flat_map(|n| ["esta", "é", "a", &format!("frase{n}.")].map(String::from).into_iter().enumerate().map(move |(k, t)| Palavra { texto: t, inicio_ms: n * 5000 + 500 + k as i64 * 900, fim_ms: n * 5000 + 1300 + k as i64 * 900, confianca: None })).collect();
    p.corte.transcricoes = vec![Transcricao { bruto_id: "cara".into(), palavras, ..Default::default() }];
    p.ia.planos = vec![plano("cara", 0, 60_000, "fala", "Fala para a câmara"), plano("maos", 0, 20_000, "processo", "Lima o polegar"), plano("maos", 20_000, 50_000, "processo", "Aplica a base")];
    p.linha_do_tempo = crate::corte::sugerir::montar_linha_do_tempo(&p, &a());
    p
}
fn a() -> Afinacao {
    Afinacao::default()
}
fn r(v: &[(u32, u32)]) -> Resposta {
    Resposta { mudancas: v.iter().map(|&(momento, camara)| Mudanca { momento, camara, porque: "mostra o gesto".into() }).collect() }
}
/// (entrada, saída, câmara que se vê) de cada plano.
fn ve(p: &Projecto) -> Vec<(i64, i64, String)> {
    let mut v: Vec<(i64, i64, String)> = Vec::new();
    for c in clips_de_video(p) {
        let k = camaras::vista(p, &c).unwrap().camara;
        match v.last_mut() {
            Some(u) if u.2 == k && u.1 == c.entrada_ms => u.1 = c.saida_ms,
            _ => v.push((c.entrada_ms, c.saida_ms, k)),
        }
    }
    v
}

#[test]
fn a_imagem_troca_e_o_som_nao() {
    let p = aula();
    let m = mesa(&p, &a());
    assert_eq!((m.momentos.len(), m.camaras.len(), ha_que_escolher(&m)), (12, 2, true));
    assert!(m.momentos[1].ve[1].is_none() && m.momentos[3].ve[1].is_some(), "as mãos só gravam a partir dos 10 s");
    let q = aplicar(&p, &a(), &r(&[(1, 1), (5, 2), (9, 1)]));
    let v = ve(&q);
    assert_eq!(v.iter().map(|x| x.2.as_str()).collect::<Vec<_>>(), ["c1", "c2", "c1"]);
    assert!((v[1].0 - 20_000).abs() < 1000 && (v[1].1 - 40_000).abs() < 1000, "{v:?}");
    let dura = |p: &Projecto| clips_de_video(p).iter().map(|c| c.duracao_ms()).sum::<i64>();
    assert_eq!(dura(&q), dura(&p));
    assert!(clips_de_video(&q).iter().all(|c| c.bruto_id == "cara"));
    let d = &q.ia.decisoes[0];
    assert_eq!((q.ia.decisoes.len(), d.area.as_str(), d.fez.as_str(), d.antes[0].camara.as_str()), (1, "camara", "Mostra o gesto.", ""));
    assert!(d.titulo.starts_with("Mãos aos ") && d.viu.contains("Lima o polegar"), "{d:?}");
    crate::projecto::validar(&q).unwrap();
}

#[test]
fn trocas_nervosas_e_impossiveis_nao_passam() {
    let p = aula();
    // Um momento só (~5 s) chega; encurtado para 3 s, já não.
    assert_eq!(ve(&aplicar(&p, &a(), &r(&[(5, 2), (6, 1)]))).len(), 3);
    let mut m = mesa(&p, &a());
    m.momentos[4].fim_ms = m.momentos[4].inicio_ms + 3000;
    assert!(escolher(&m, &r(&[(5, 2), (6, 1)])).iter().all(|&k| k == 0));
    // Pediu as mãos antes de elas gravarem: entram quando há imagem.
    assert_eq!(escolher(&mesa(&p, &a()), &r(&[(1, 2)]))[..4], [0, 0, 0, 1], "o terceiro momento começa um pouco antes delas");
    // Números que não existem não mudam nada.
    assert!(aplicar(&p, &a(), &r(&[(3, 9), (99, 2), (0, 0)])).ia.decisoes.is_empty());
}

#[test]
fn uma_imagem_que_nao_presta_nao_se_escolhe() {
    let mut p = aula();
    p.ia.planos[1].papel = "descartar".into(); // as mãos, dos 10 aos 30 s
    let s = escolher(&mesa(&p, &a()), &r(&[(1, 1), (3, 2)]));
    assert_eq!((s[3], s[7]), (0, 1));
    assert!(texto(&p, &mesa(&p, &a()), (0, 12), None).contains("(desfocado ou tapado)"));
}

/// Com uma câmara em HDR no vídeo, não se exportava: a IA nem sabe que ela lá está. Escolhê-la à mão continua a poder-se.
#[test]
fn uma_camara_em_hdr_nao_se_propoe() {
    let mut p = aula();
    p.brutos[1].media.cor.curva = Some("hlg".into());
    let m = mesa(&p, &a());
    assert!(!ha_que_escolher(&m) && m.momentos.iter().all(|x| x.ve[1].is_none()));
    assert!(aplicar(&p, &a(), &r(&[(5, 2)])).ia.decisoes.is_empty());
}

#[test]
fn o_que_o_davi_escolheu_fica_e_o_resto_refaz_se() {
    let p = aula();
    // Com as teclas, pôs as mãos dos 40 aos 60 s.
    let dele = camaras::com_trocas(&p, &[Troca { bruto_id: "cara".into(), inicio_ms: 40_000, fim_ms: 60_000, camara: "c2".into() }]);
    let q = aplicar(&dele, &a(), &r(&[(1, 1), (4, 2), (7, 1)]));
    let fim = |p: &Projecto| ve(p).last().unwrap().clone();
    assert_eq!(fim(&q), fim(&dele));
    assert_eq!(q.ia.decisoes.len(), 1);
    // Pedir outra vez parte do que havia antes da IA, e não do que ela pôs.
    let outra = aplicar(&q, &a(), &r(&[]));
    assert_eq!(ve(&outra), ve(&dele));
    assert!(outra.ia.decisoes.is_empty());
    let mesma = aplicar(&q, &a(), &r(&[(1, 1), (4, 2), (7, 1)]));
    assert_eq!((ve(&mesma), mesma.ia.decisoes.len()), (ve(&q), 1));
    // Trancada, já não se mexe.
    let mut t = q.clone();
    t.ia.decisoes[0].trancada = true;
    assert_eq!(ve(&aplicar(&t, &a(), &r(&[]))), ve(&q));
}

#[test]
fn desfazer_e_voltar_a_por() {
    let p = aula();
    let q = aplicar(&p, &a(), &r(&[(1, 1), (5, 2), (9, 1)]));
    let id = q.ia.decisoes[0].id.clone();
    let d = desfazer(&q, &id);
    assert_eq!((ve(&d), d.ia.decisoes[0].estado.as_str()), (ve(&p), "desfeita"));
    assert!(clips_de_video(&d).iter().all(|c| c.camara.is_none()));
    // O que ele desfez não volta por se pedir outra vez.
    assert_eq!(ve(&aplicar(&d, &a(), &r(&[(1, 1), (5, 2), (9, 1)]))), ve(&p));
    assert_eq!(ve(&desfazer(&d, &id)), ve(&q));
}

#[test]
fn ao_montar_ve_se_o_que_todas_as_camaras_mostram() {
    let p = aula();
    let v = crate::ia::montar::pedacos(&p, &a());
    assert!(v.iter().all(|x| x.bruto_id == "cara"), "a segunda câmara não entra por si");
    let x = v.iter().find(|x| x.inicio_ms > 14_000).unwrap();
    assert_eq!(x.planos.iter().map(|x| x.descricao.as_str()).collect::<Vec<_>>(), ["[Cara] Fala para a câmara", "[Mãos] Lima o polegar"]);
    // Por confirmar, cada bruto continua por si.
    let mut q = p.clone();
    q.gravacoes[0].confirmada = false;
    assert!(planos_no_som(&q, "cara").is_none() && mesa(&q, &a()).momentos.is_empty());
}

#[test]
fn uma_aula_comprida_vai_por_partes_e_retoma() {
    let p = aula();
    let mut m = mesa(&p, &a());
    let modelo = m.momentos.clone();
    m.momentos = (0..500).map(|i| Momento { ouve: format!("frase {i}"), ..modelo[4 + i % 8].clone() }).collect();
    assert_eq!(partes(500), [(0, 166), (166, 333), (333, 500)]);
    let raiz = std::env::temp_dir().join(novo_id());
    let pedidos = Mutex::new(Vec::<String>::new());
    let corre = |falha_na: usize| {
        tauri::async_runtime::block_on(perguntar(&p, &m, &raiz, |_, _| (), |t| {
            let n = pedidos.lock().unwrap().len();
            pedidos.lock().unwrap().push(t);
            async move {
                if n == falha_na {
                    return Err("caiu a rede".to_string());
                }
                Ok(Paga { resposta: r(&[(1, 1), (100, 2), (200, 1), (400, 2)]), gasto: Gasto { dolares: 0.1, ..Default::default() } })
            }
        }))
    };
    let e = corre(1).unwrap_err();
    assert!(e.contains("Ficaram feitas 1 de 3 partes"), "{e}");
    let (resposta, gasto) = corre(99).unwrap();
    assert_eq!(resposta.mudancas.iter().map(|x| x.momento).collect::<Vec<_>>(), [1, 100, 200, 400], "cada parte só decide os seus");
    assert!((gasto.dolares - 0.2).abs() < 1e-9, "a primeira parte já estava paga");
    let t = pedidos.lock().unwrap().clone();
    assert!(t[1].contains("Até aqui estava a ver-se a câmara 2") && t[1].contains("antes: 164 |"), "{}", &t[1][..400]);
    let _ = std::fs::remove_dir_all(raiz);
}
