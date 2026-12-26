use super::*;
use crate::projecto::{novo, AudioInfo, Media, Original};

pub fn bruto_de(id: &str, duracao_ms: i64, imagem: bool) -> Bruto {
    Bruto {
        id: id.into(), nome: format!("{id}.MP4"),
        original: Original { caminho: id.into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
        comprimido: None, claquete: None, ruido_da_sala: None,
        media: Media { duracao_ms, largura: imagem.then_some(1920), altura: imagem.then_some(1080), audio: Some(AudioInfo::default()), ..Default::default() },
    }
}
pub fn camara_de(id: &str, ficheiros: &[(&str, f64, f64)]) -> Camara {
    let f = |(b, i, r): &(&str, f64, f64)| Ficheiro { bruto_id: b.to_string(), inicio_ms: *i, relogio: *r, acerto: "som".into(), aviso: None };
    Camara { id: id.into(), nome: id.into(), cor: None, ficheiros: ficheiros.iter().map(f).collect() }
}
fn plano(id: &str, e: i64, s: i64, camara: Option<&str>) -> Clip {
    Clip { id: id.into(), bruto_id: "cara".into(), entrada_ms: e, saida_ms: s, posicao_ms: 0, velocidade: 1.0, cor: None, camara: camara.map(String::from), por_cima: None }
}
/// «cara» dá o som (60 s). «maos» começou 5 s depois, parou aos 30 s e recomeçou aos 40 s. «gravador» não tem imagem.
fn aula() -> Projecto {
    let mut p = novo("aula", None);
    p.brutos = vec![bruto_de("cara", 60_000, true), bruto_de("m1", 25_000, true), bruto_de("m2", 20_000, true), bruto_de("g", 60_000, false)];
    p.gravacoes = vec![Gravacao {
        id: "a".into(), confirmada: true, recusada: false, som: "cara".into(),
        camaras: vec![camara_de("cara", &[("cara", 0.0, 1.0)]), camara_de("maos", &[("m1", 5_000.0, 1.0), ("m2", 40_000.0, 1.0)]), camara_de("gravador", &[("g", 0.0, 1.0)])],
    }];
    p
}

#[test]
fn a_imagem_troca_e_o_tempo_fica() {
    let p = aula();
    let v = imagem(&p, &plano("c", 10_000, 14_000, Some("maos")));
    assert_eq!((v.bruto_id.as_str(), v.entrada_ms, v.saida_ms, v.id.as_str(), v.duracao_ms()), ("m1", 5_000, 9_000, "c", 4_000));
    let v = imagem(&p, &plano("c", 41_000, 43_000, Some("maos")));
    assert_eq!((v.bruto_id.as_str(), v.entrada_ms), ("m2", 1_000));
    // Sem câmara escolhida vê-se a do som, tal e qual.
    assert_eq!(imagem(&p, &plano("c", 10_000, 14_000, None)), plano("c", 10_000, 14_000, None));
}

#[test]
fn onde_a_camara_nao_gravava_ve_se_a_do_som_e_nunca_nada_inventado() {
    let mut p = aula();
    let c = plano("c", 28_000, 32_000, Some("maos"));
    assert_eq!(imagem(&p, &c).bruto_id, "cara");
    let v = vistas(&p, &c);
    // O gravador não aparece entre as câmaras.
    assert_eq!(v.iter().map(|v| (v.camara.as_str(), v.imagem.is_some())).collect::<Vec<_>>(), [("cara", true), ("maos", false)]);
    // Um ficheiro por acertar não se usa.
    p.gravacoes[0].camaras[1].ficheiros[0].acerto = String::new();
    assert_eq!(imagem(&p, &plano("c", 10_000, 14_000, Some("maos"))).bruto_id, "cara");
}

#[test]
fn com_o_som_de_um_gravador_ve_se_sempre_uma_camara() {
    let mut p = aula();
    p.gravacoes[0].som = "gravador".into();
    let c = Clip { bruto_id: "g".into(), ..plano("c", 28_000, 32_000, None) };
    assert_eq!(imagem(&p, &c).bruto_id, "cara");
    let mut v: Vec<String> = calados(&p).into_iter().collect();
    v.sort();
    assert_eq!(v, ["cara", "m1", "m2"]);
}

#[test]
fn um_relogio_desviado_nao_foge_num_plano_comprido() {
    let mut p = aula();
    p.brutos[0].media.duracao_ms = 5_400_000;
    p.brutos.push(bruto_de("q", 5_400_000, true));
    // 50 partes por milhão: ao fim de 90 minutos são 270 ms.
    p.gravacoes[0].camaras.push(camara_de("quadro", &[("q", -1_000.0, 1.00005)]));
    let c = plano("c", 0, 5_300_000, Some("quadro"));
    let v = imagem(&p, &c);
    assert_eq!(v.duracao_ms(), c.duracao_ms());
    for t in [0.0, 2_650_000.0, 5_300_000.0] {
        let certo = (t + 1_000.0) / 1.00005;
        assert!((v.entrada_ms as f64 + t * v.velocidade - certo).abs() < 2.0);
    }
}

#[test]
fn so_proposta_ou_num_projecto_antigo_nada_muda() {
    let mut p = aula();
    p.gravacoes[0].confirmada = false;
    let c = plano("c", 10_000, 14_000, Some("maos"));
    assert_eq!(imagem(&p, &c), c);
    assert!(calados(&p).is_empty() && vistas(&p, &c).is_empty());
    let mut j = serde_json::to_value(&p).unwrap();
    j.as_object_mut().unwrap().remove("gravacoes");
    let antigo: Projecto = serde_json::from_value(j).unwrap();
    assert!(antigo.gravacoes.is_empty());
}

#[test]
fn as_trocas_partem_o_plano_sem_mexer_no_tempo_nem_no_som() {
    let p = aula();
    let t = |i, f, c: &str| Troca { bruto_id: "cara".into(), inicio_ms: i, fim_ms: f, camara: c.into() };
    let c = [plano("c", 6_000, 26_000, None)];
    let (v, novos) = trocar(&p, &c, &[t(10_000, 15_000, "maos")]);
    let ver = |v: &[Clip]| v.iter().map(|c| (c.entrada_ms, c.saida_ms, c.posicao_ms, c.camara.clone().unwrap_or_default())).collect::<Vec<_>>();
    assert_eq!(ver(&v), [(6_000, 10_000, 0, "".into()), (10_000, 15_000, 4_000, "maos".into()), (15_000, 26_000, 9_000, "".into())]);
    assert_eq!((v[0].id.as_str(), novos.len(), novos[0].1.as_str()), ("c", 2, "c"));
    // Encostada à ponta, não deixa um pedaço de nada; e numa zona sem câmara não se mexe.
    assert_eq!(ver(&trocar(&p, &c, &[t(6_200, 26_000, "maos")]).0), [(6_000, 26_000, 0, "maos".into())]);
    let fora = [plano("c", 31_000, 39_000, None)];
    assert_eq!(trocar(&p, &fora, &[t(32_000, 36_000, "maos")]).0, fora);
    // Voltar à mesma câmara junta outra vez.
    let (w, _) = trocar(&p, &v[1..2], &[t(11_000, 13_000, "maos")]);
    assert_eq!(w.len(), 1);
}

#[test]
fn os_efeitos_e_os_sons_vao_com_os_pedacos() {
    let mut p = aula();
    p.linha_do_tempo.faixas[0].clips = vec![plano("c", 6_000, 26_000, None)];
    p.imagem.clips = vec![crate::projecto::imagem::ImagemDoClip { clip_id: "c".into(), grao: 0.3, ..Default::default() }];
    p.sons = vec![crate::projecto::SomSolto { id: "s".into(), clip_id: "c".into(), no_bruto_ms: 12_000, ..Default::default() }];
    let q = com_trocas(&p, &[Troca { bruto_id: "cara".into(), inicio_ms: 10_000, fim_ms: 15_000, camara: "maos".into() }]);
    let c = &q.linha_do_tempo.faixas[0].clips;
    assert_eq!((c.len(), q.imagem.clips.len(), q.sons[0].clip_id == c[1].id, q.linha_do_tempo.editada_a_mao), (3, 3, true, true));
    assert_eq!(com_trocas(&p, &[]), p);
}
