use super::super::som::testes::{Aula, Mic, LAPELA, LONGE};
use super::super::testes::bruto_de;
use super::*;
use crate::projecto::{EstadoSugestao, Palavra, TipoSugestao, Transcricao};

fn bruto(id: &str, dura_s: f64, imagem: bool, pasta: &str, acabou: Option<&str>) -> Bruto {
    let mut b = bruto_de(id, (dura_s * 1000.0) as i64, imagem);
    b.original.caminho = format!("{pasta}/{id}.MP4");
    b.original.modificado_em = acabou.map(String::from);
    b
}
fn ouvir(aula: &Aula, b: &Bruto, de_s: f64, relogio: f64, mic: &Mic) -> Option<Pista> {
    Some(Pista::nova(aula.gravar(de_s, b.media.duracao_ms as f64 / 1000.0, relogio, mic)))
}
fn nomes(g: &Gravacao) -> Vec<Vec<&str>> {
    g.camaras.iter().map(|c| c.ficheiros.iter().map(|f| f.bruto_id.as_str()).collect()).collect()
}

/// Cara com lapela, mãos que param e recomeçam, e um quadro sem som. E um vídeo que não tem nada a ver.
#[test]
fn junta_a_aula_e_deixa_de_fora_o_que_nao_e_dela() {
    let aula = Aula::nova(130.0, 21);
    let cara = bruto("C1", 120.0, true, "E:/cara", Some("2026-12-20T10:02:00Z"));
    let m1 = bruto("A1", 45.0, true, "E:/maos", None);
    let m2 = bruto("A2", 40.0, true, "E:/maos", None);
    let quadro = bruto("Q1", 100.0, true, "E:/quadro", Some("2026-12-20T10:01:50Z"));
    let outro = bruto("Z1", 50.0, true, "E:/cara", Some("2026-12-20T15:00:00Z"));
    let ouvidos = [
        Ouvido { bruto: &cara, pista: ouvir(&aula, &cara, 0.0, 1.0, &LAPELA) },
        Ouvido { bruto: &m1, pista: ouvir(&aula, &m1, 5.2, 1.00004, &LONGE) },
        Ouvido { bruto: &m2, pista: ouvir(&aula, &m2, 70.0, 1.00004, &LONGE) },
        Ouvido { bruto: &quadro, pista: None },
        Ouvido { bruto: &outro, pista: ouvir(&Aula::nova(60.0, 99), &outro, 0.0, 1.0, &LAPELA) },
    ];
    let v = propor(&ouvidos, &|_| {});
    assert_eq!(v.len(), 1);
    let g = &v[0];
    assert_eq!(nomes(g), [vec!["C1"], vec!["A1", "A2"], vec!["Q1"]]);
    assert!(!g.confirmada && g.som == g.camaras[0].id, "a lapela é a mais limpa");
    let f = |c: usize, i: usize| &g.camaras[c].ficheiros[i];
    assert!((f(1, 0).inicio_ms - 5_200.0).abs() < 5.0 && (f(1, 1).inicio_ms - 70_000.0).abs() < 5.0);
    // Sem som: um palpite pela hora, dito como tal.
    assert_eq!((f(2, 0).acerto.as_str(), f(2, 0).inicio_ms, f(2, 0).aviso.is_some()), ("hora", 10_000.0, true));
}

#[test]
fn takes_seguidos_da_mesma_camara_nao_sao_uma_aula() {
    let brutos: Vec<Bruto> = (0..3).map(|i| bruto(&format!("C{i}"), 40.0, true, "E:/a", Some(&format!("2026-12-20T10:0{}:00Z", i * 2 + 1)))).collect();
    let ouvidos: Vec<Ouvido> = brutos.iter().enumerate().map(|(i, b)| Ouvido { bruto: b, pista: ouvir(&Aula::nova(50.0, 30 + i as u64), b, 0.0, 1.0, &LAPELA) }).collect();
    assert!(propor(&ouvidos, &|_| {}).is_empty());
}

#[test]
fn um_gravador_a_parte_da_o_som() {
    let aula = Aula::nova(70.0, 40);
    let (cam, grav) = (bruto("C1", 60.0, true, "E:/a", None), bruto("REC", 65.0, false, "E:/g", None));
    let ouvidos = [Ouvido { bruto: &cam, pista: ouvir(&aula, &cam, 2.0, 1.0, &LONGE) }, Ouvido { bruto: &grav, pista: ouvir(&aula, &grav, 0.0, 1.0, &LAPELA) }];
    let g = propor(&ouvidos, &|_| {}).remove(0);
    assert_eq!((g.camaras[1].nome.as_str(), g.som == g.camaras[1].id), ("Gravador", true));
    assert!((g.camaras[0].ficheiros[0].inicio_ms - 2_000.0).abs() < 5.0 && g.camaras[1].ficheiros[0].inicio_ms == 0.0);
}

/// Duas câmaras já transcritas e montadas antes de alguém dizer que são a mesma aula.
fn montado() -> (Projecto, Gravacao) {
    let mut p = crate::projecto::novo("aula", None);
    p.brutos = vec![bruto_de("cara", 60_000, true), bruto_de("maos", 40_000, true)];
    for (id, desvio) in [("cara", 0), ("maos", 5_000)] {
        // Frases aos 8 a 14 s e aos 20 a 26 s da aula, com uma pausa comprida no meio.
        let palavras = (0..12).chain(24..36).map(|i| 8_000 + i * 500 - desvio).map(|t| Palavra { texto: format!("p{t}"), inicio_ms: t, fim_ms: t + 400, confianca: None }).collect();
        p.corte.transcricoes.push(Transcricao { bruto_id: id.into(), palavras, ..Default::default() });
    }
    p.corte.sugestoes = sugerir::sugerir(&p, &Default::default());
    p.linha_do_tempo = sugerir::montar_linha_do_tempo(&p, &Default::default());
    let g = Gravacao {
        id: "g".into(), som: "c1".into(),
        camaras: vec![super::super::testes::camara_de("c1", &[("cara", 0.0, 1.0)]), super::super::testes::camara_de("c2", &[("maos", 5_000.0, 1.0)])],
        ..Default::default()
    };
    (p, g)
}

#[test]
fn ao_confirmar_a_aula_deixa_de_aparecer_duas_vezes() {
    let (p, g) = montado();
    assert!(p.linha_do_tempo.faixas[0].clips.iter().any(|c| c.bruto_id == "maos"));
    let q = confirmar(&p, &g);
    assert!(q.linha_do_tempo.faixas[0].clips.iter().all(|c| c.bruto_id == "cara"));
    assert!(q.corte.sugestoes.iter().all(|s| s.bruto_id == "cara") && !q.corte.sugestoes.is_empty());
    assert!(q.corte.sugestoes.iter().all(|s| s.tipo != TipoSugestao::TakeRepetido && s.estado == EstadoSugestao::Pendente));
    // E volta-se atrás sem perder nada.
    let r = separar(&q, "g");
    assert!(r.linha_do_tempo.faixas[0].clips.iter().any(|c| c.bruto_id == "maos") && r.gravacoes[0].recusada);
}

#[test]
fn numa_linha_do_tempo_editada_cada_plano_fica_com_a_camara_dele() {
    let (mut p, g) = montado();
    let c = |id: &str, b: &str, e, s, pos| Clip { id: id.into(), bruto_id: b.into(), entrada_ms: e, saida_ms: s, posicao_ms: pos, velocidade: 1.0, cor: None, camara: None, por_cima: None };
    p.linha_do_tempo.editada_a_mao = true;
    // O terceiro repete o que o primeiro já mostra.
    p.linha_do_tempo.faixas[0].clips = vec![c("1", "cara", 8_000, 14_000, 0), c("2", "maos", 15_000, 21_000, 6_000), c("3", "maos", 3_200, 8_800, 12_000)];
    let q = confirmar(&p, &g);
    let v: Vec<_> = q.linha_do_tempo.faixas[0].clips.iter().map(|c| (c.id.as_str(), c.bruto_id.as_str(), c.entrada_ms, c.posicao_ms, c.camara.as_deref())).collect();
    assert_eq!(v, [("1", "cara", 8_000, 0, None), ("2", "cara", 20_000, 6_000, Some("c2"))]);
    assert_eq!(super::super::imagem(&q, &q.linha_do_tempo.faixas[0].clips[1]).entrada_ms, 15_000);
    // Trocar o microfone para as mãos: os mesmos momentos, contados no outro ficheiro, e a mesma imagem.
    let r = confirmar(&q, &Gravacao { som: "c2".into(), ..g });
    let v: Vec<_> = r.linha_do_tempo.faixas[0].clips.iter().map(|c| (c.bruto_id.as_str(), c.entrada_ms, c.camara.as_deref())).collect();
    assert_eq!(v, [("maos", 3_000, Some("c1")), ("maos", 15_000, Some("c2"))]);
}

/// O que chegou depois: acerta-se pelo microfone; sem som fica no princípio, com aviso, e nunca entra duas vezes.
#[test]
fn junta_mais_uma_camara_a_uma_aula_ja_confirmada() {
    let aula = Aula::nova(130.0, 50);
    let mut p = crate::projecto::novo("aula", None);
    p.brutos = vec![bruto("C1", 120.0, true, "E:/cara", None), bruto("A1", 40.0, true, "E:/maos", None), bruto("A2", 45.0, true, "E:/maos", None), bruto("Q1", 50.0, true, "E:/quadro", None)];
    p.gravacoes = vec![Gravacao { id: "g".into(), confirmada: true, som: "c1".into(), camaras: vec![super::super::testes::camara_de("c1", &[("C1", 0.0, 1.0)])], ..Default::default() }];
    let som = |b: &Bruto| match b.id.as_str() {
        "C1" => ouvir(&aula, b, 0.0, 1.0, &LAPELA),
        "A1" => ouvir(&aula, b, 5.2, 1.0, &LONGE),
        "A2" => ouvir(&aula, b, 70.0, 1.0, &LONGE),
        _ => None,
    };
    let q = ["A2", "A1", "Q1"].iter().fold(p, |p, id| juntar(&p, "g", id, &som).unwrap());
    let g = &q.gravacoes[0];
    assert_eq!(nomes(g), [vec!["C1"], vec!["A1", "A2"], vec!["Q1"]]);
    let f = |c: usize, i: usize| &g.camaras[c].ficheiros[i];
    assert!((f(1, 0).inicio_ms - 5_200.0).abs() < 5.0 && (f(1, 1).inicio_ms - 70_000.0).abs() < 5.0 && f(1, 0).acerto == "som");
    assert_eq!((f(2, 0).acerto.as_str(), f(2, 0).aviso.is_some()), ("mao", true));
    assert!(juntar(&q, "g", "A1", &som).is_err());
}
