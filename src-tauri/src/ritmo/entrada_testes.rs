use super::*;
use crate::projecto::imagem::Acabamento;
use crate::projecto::ritmo::Entrada;
use crate::projecto::{novo, Clip};

/// Um vídeo de publicidade com os planos dados (ms), e uma música de 40 s com uma batida a cada 500 ms e as entradas dadas.
fn projecto(planos: &[i64], entradas: &[(i64, f32)]) -> Projecto {
    let mut p = novo("x", None);
    p.linha_do_tempo.faixas[0].clips = planos.iter().enumerate()
        .map(|(i, d)| Clip { id: format!("c{i}"), bruto_id: format!("b{i}"), entrada_ms: 0, saida_ms: *d, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }).collect();
    p.imagem.acabamento = Some(Acabamento { cena: 60.0, ..Default::default() });
    p.motion.fecho.ligado = true;
    p.motion.fecho.duracao_ms = 3000;
    let m = serde_json::from_value(serde_json::json!({ "caminho": "/m.mp3", "nome": "m.mp3", "duracao_ms": 40_000 })).unwrap();
    musica::definir(&mut p, Some(m));
    p.ritmo.ficheiro = Some("/m.mp3".into());
    p.ritmo.encaixar = true;
    p.ritmo.batidas_ms = (0..80).map(|i| i * 500).collect();
    p.ritmo.fortes_ms = (0..20).map(|i| i * 2000).collect();
    p.ritmo.entradas = entradas.iter().map(|(ms, forca)| Entrada { ms: *ms, forca: *forca }).collect();
    p
}
fn com_inicio(mut p: Projecto, ms: i64, por: Option<&str>) -> Projecto {
    let m = musica::musica_do_projecto(&p).unwrap().clone();
    musica::definir(&mut p, Some(crate::projecto::Musica { inicio_no_ficheiro_ms: ms, ..m }));
    p.ritmo.inicio_por = por.map(String::from);
    p
}

#[test]
fn a_entrada_mais_forte_cai_no_primeiro_instante_da_gama() {
    // A gama entra aos 8 s. A entrada dos 12 s é mais fraca do que a dos 20.
    let p = projecto(&[2000, 3000, 3000, 2000], &[(12_000, 8.0), (20_000, 15.0)]);
    assert_eq!(escolher(&p, false), Ok(Comeco { inicio_ms: 12_000, entrada_ms: 1000, saida_ms: 2000, cai_em: "gama", ms: 8000 }));
    // A mais forte não chega: antes dela não há música que encha o princípio.
    let q = projecto(&[2000, 3000, 3000, 2000], &[(4000, 20.0), (12_000, 8.0)]);
    assert_eq!(escolher(&q, false).unwrap().inicio_ms, 4000);
    // Nenhuma chega à gama, mas uma chega ao logótipo (10 s).
    let r = projecto(&[2000, 3000, 3000, 2000], &[(10_000, 9.0), (39_900, 20.0)]);
    let mut so_no_logotipo = r.clone();
    so_no_logotipo.ritmo.pausas_ms = vec![[500, 9000]]; // para a gama, o vídeo começava calado
    assert_eq!(escolher(&so_no_logotipo, false).map(|c| (c.inicio_ms, c.cai_em)), Ok((0, "logotipo")));
    assert_eq!(escolher(&r, false).map(|c| (c.inicio_ms, c.cai_em)), Ok((2000, "gama")));
}

#[test]
fn os_cortes_que_estao_nas_batidas_continuam_nelas() {
    // Contagem a sério: batidas a cada 487 ms com 3 ms de erro, e os cortes encaixados nelas.
    let mut p = projecto(&[], &[]);
    p.ritmo.batidas_ms = (0..80).map(|i| i * 487 + [0, 3, -2, 1][i as usize % 4]).collect();
    let b = p.ritmo.batidas_ms.clone();
    p.linha_do_tempo.faixas[0].clips = [0, 5, 9, 14, 19].windows(2).enumerate()
        .map(|(i, w)| Clip { id: format!("c{i}"), bruto_id: format!("b{i}"), entrada_ms: 0, saida_ms: b[w[1]] - b[w[0]], posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }).collect();
    p.ritmo.entradas = vec![Entrada { ms: b[30], forca: 12.0 }];
    let c = escolher(&p, false).unwrap();
    assert!((c.ms - b[14]).abs() <= 17, "{c:?}");
    for corte in [b[5], b[9], b[14], b[19]] {
        assert!(b.iter().any(|x| (x - c.inicio_ms - corte).abs() <= NA_BATIDA), "o corte dos {corte} saiu da batida: {c:?}");
    }
    // A gama fora das batidas e os outros nelas: a entrada não acerta na gama sem os estragar, e vai para o logótipo.
    let q = projecto(&[2000, 3000, 3230, 1770], &[(20_000, 15.0)]);
    assert_eq!(escolher(&q, false).map(|c| (c.cai_em, c.ms)), Ok(("logotipo", 10_000)));
    // Sem «cortar nas batidas», não há nada a respeitar: cai em cheio na gama.
    let mut livre = q.clone();
    livre.ritmo.encaixar = false;
    assert_eq!(escolher(&livre, false).map(|c| (c.cai_em, c.ms, c.inicio_ms)), Ok(("gama", 8230, 11_770)));
}

/// As batidas de uma música a sério, contadas: há 583 a 619 ms entre elas, e os cortes já lá estão.
#[test]
fn numa_musica_a_serio_a_musica_anda_e_os_cortes_acertam_se_as_batidas_dela() {
    let mut p = projecto(&[2454, 2400, 2400, 2379, 2420], &[(12_053, 10.0)]);
    p.ritmo.batidas_ms = vec![55, 654, 1252, 1856, 2454, 3058, 3657, 4255, 4854, 5458, 6056, 6655, 7254, 7857, 8451, 9034, 9633, 10_252, 10_855, 11_454, 12_053, 12_651, 13_255, 13_854, 14_457, 15_056, 15_654];
    p.ritmo.fortes_ms = p.ritmo.batidas_ms.iter().copied().step_by(4).collect();
    p.brutos = (0..5).map(|i| crate::projecto::Bruto {
        id: format!("b{i}"), nome: format!("b{i}"),
        original: crate::projecto::Original { caminho: format!("b{i}"), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
        comprimido: None, claquete: None, ruido_da_sala: None,
        media: crate::projecto::Media { duracao_ms: 6000, ..Default::default() },
    }).collect();
    let c = escolher(&p, false).unwrap();
    assert_eq!(c.cai_em, "gama");
    assert!((c.inicio_ms - 2420).abs() <= DA_BATIDA_MS, "{c:?}");
    let e = acertar(&p, &c).expect("os cortes acertam-se");
    let fins: Vec<i64> = e.clips.iter().scan(0, |t, c| { *t += c.duracao_ms(); Some(*t) }).collect();
    for (antes, agora) in [2454, 4854, 7254, 9633, 12_053].iter().zip(&fins) {
        assert!(p.ritmo.batidas_ms.contains(&(agora + c.inicio_ms)), "{agora} não está na batida: {fins:?}");
        assert!((antes - agora).abs() <= ACERTO_MAXIMO_MS);
    }
    assert_eq!(fins[3] + c.inicio_ms, 12_053, "a gama entra em cheio na entrada da música");
    // Num vídeo de produto, cada corte fica na batida em que estava, ainda que a montagem o quisesse a meio caminho da outra.
    let mut produto = p.clone();
    produto.objectivo.codigo = "produto".into();
    produto.ritmo.acertos = produto.linha_do_tempo.faixas[0].clips.iter()
        .map(|c| crate::projecto::ritmo::Acerto { clip_id: c.id.clone(), antes: [0, c.saida_ms - 290], depois: [0, c.saida_ms] }).collect();
    let e = acertar(&produto, &c).expect("também se acertam");
    assert_eq!(e.clips.iter().scan(0, |t, c| { *t += c.duracao_ms(); Some(*t) }).collect::<Vec<i64>>(), fins);
    // O que o Davi cortou à mão não se acerta; e com a música a começar onde já estava, não há nada a fazer.
    let mut a_mao = p.clone();
    a_mao.linha_do_tempo.editada_a_mao = true;
    assert!(acertar(&a_mao, &c).is_none());
    assert!(acertar(&p, &Comeco { inicio_ms: 0, ..c }).is_none());
}

#[test]
fn o_que_o_davi_escolheu_nao_se_mexe() {
    let p = projecto(&[2000, 3000, 3000, 2000], &[(20_000, 15.0)]);
    assert!(escolher(&com_inicio(p.clone(), 500, Some("davi")), false).is_err());
    assert!(escolher(&com_inicio(p.clone(), 0, Some("davi")), false).is_err(), "«tocar desde o início» também é uma escolha");
    assert!(escolher(&com_inicio(p.clone(), 3000, None), false).is_err(), "projecto antigo: um início que não é o do ficheiro é dele");
    // O que a montagem escolheu volta a escolher-se quando os planos mudam; e com o botão, manda o Davi.
    assert_eq!(escolher(&com_inicio(p.clone(), 3000, Some("montagem")), false).unwrap().inicio_ms, 12_000);
    assert_eq!(escolher(&com_inicio(p, 500, Some("davi")), true).unwrap().ms, 8000);
}

#[test]
fn sem_condicoes_diz_porque() {
    let p = projecto(&[2000, 3000, 3000, 2000], &[(20_000, 15.0)]);
    let mut v = [p.clone(), p.clone(), p.clone(), p.clone(), p.clone()];
    v[0].imagem.acabamento = None;
    v[1].ritmo.ficheiro = None;
    v[2].ritmo.entradas.clear();
    v[3].linha_do_tempo.faixas.last_mut().unwrap().mudo = true;
    v[4].ritmo.entradas[0].ms = 39_900; // a música acabava antes do logótipo
    let porques: Vec<_> = v.iter().map(|p| escolher(p, true).unwrap_err()).collect();
    assert_eq!(porques.iter().collect::<std::collections::BTreeSet<_>>().len(), 5, "{porques:?}");
}

#[test]
fn a_pancada_do_principio_nao_sai_a_meio_volume() {
    // A música volta de uma pausa 600 ms depois de o vídeo começar.
    let mut p = projecto(&[2000, 3000, 3000, 2000], &[(20_000, 15.0), (12_600, 10.0)]);
    p.ritmo.pausas_ms = vec![[11_600, 12_600]];
    assert_eq!(escolher(&p, false).map(|c| (c.inicio_ms, c.entrada_ms)), Ok((12_000, 550)));
    // Uma entrada suave que o Davi mudou fica como ele a pôs.
    let m = musica::musica_do_projecto(&p).unwrap().clone();
    musica::definir(&mut p, Some(crate::projecto::Musica { entrada_ms: 1500, ..m }));
    assert_eq!(escolher(&p, false).unwrap().entrada_ms, 1500);
}

/// A montagem escolheu o início; a entrada suave que o Davi pôs a seguir não volta a 1 s na passagem seguinte.
#[test]
fn a_entrada_suave_que_o_davi_escolheu_fica_mesmo_depois_da_montagem() {
    let com = |entrada_ms: i64| {
        let mut p = com_inicio(projecto(&[2000, 3000, 3000, 2000], &[(12_000, 8.0), (20_300, 15.0)]), 12_000, Some(PELA_MONTAGEM));
        let m = musica::musica_do_projecto(&p).unwrap().clone();
        musica::definir(&mut p, Some(crate::projecto::Musica { entrada_ms, ..m }));
        escolher(&p, false).unwrap().entrada_ms
    };
    assert_eq!((com(3000), com(0), com(1000)), (3000, 0, 1000));
}

/// Um vídeo que não é um anúncio: 20 s, com o cartão no fim. A música dá o último golpe aos 38 s e fica 1,5 s a soar.
fn que_acaba(cartao_ms: i64) -> Projecto {
    let mut p = projecto(&[4000, 6000, 6000, 4000], &[]);
    p.imagem.acabamento = None;
    p.motion.fecho.ligado = cartao_ms > 0;
    p.motion.fecho.duracao_ms = cartao_ms;
    p.ritmo.remate = Some(Remate { ms: 38_000, cauda_ms: 1500 });
    p
}

#[test]
fn a_musica_da_o_ultimo_golpe_quando_o_cartao_entra() {
    let p = que_acaba(2500);
    let c = Comeco { inicio_ms: 18_000, entrada_ms: 1000, saida_ms: 1100, cai_em: "fim", ms: 20_000 };
    assert_eq!(escolher(&p, false), Ok(c.clone()));
    // Sem cartão, a tempo de ainda se ouvir e se apagar: 0,4 s inteiro e 1,1 s a sair.
    let sem = escolher(&que_acaba(0), false).unwrap();
    assert_eq!((sem.ms, sem.inicio_ms), (18_500, 19_500));
    // Uma batida curta ao lado, se assim a música começar no princípio de um compasso.
    let mut depressa = que_acaba(0);
    depressa.ritmo.batidas_ms = (0..160).map(|i| i * 250).collect();
    depressa.ritmo.fortes_ms = (0..40).map(|i| i * 1000 + 750).collect();
    assert_eq!(escolher(&depressa, false).map(|c| (c.ms, c.inicio_ms)), Ok((18_250, 19_750)));
    // Uma saída suave que o Davi mudou fica como ele a pôs.
    let m = musica::musica_do_projecto(&p).unwrap().clone();
    let mut q = p.clone();
    musica::definir(&mut q, Some(Musica { saida_ms: 3000, ..m }));
    assert_eq!(escolher(&q, false).unwrap().saida_ms, 3000);
    // O que o Davi escolheu não se mexe; e com o botão, manda ele.
    assert!(escolher(&com_inicio(p.clone(), 0, Some("davi")), false).is_err());
    assert_eq!(escolher(&com_inicio(p, 0, Some("davi")), true), Ok(c));
}

#[test]
fn sem_final_ou_com_a_musica_mais_curta_do_que_o_video_fica_do_principio() {
    let p = que_acaba(2500);
    let mut v = [p.clone(), p.clone(), p.clone(), p.clone(), p.clone()];
    v[0].ritmo.remate = None;
    v[1].ritmo.remate = Some(Remate { ms: 12_000, cauda_ms: 1500 });
    v[2].ritmo.pausas_ms = vec![[17_000, 21_000]]; // começava calado
    v[3].ritmo.compassos = (0..20).map(|i| crate::projecto::ritmo::Compasso { ms: i * 2000, db: if i < 10 { -10.0 } else { -18.0 } }).collect();
    v[4].linha_do_tempo.faixas[0].clips.clear();
    for (i, q) in v.iter().enumerate() {
        assert!(escolher(q, false).is_err(), "{i}: {:?}", escolher(q, false));
    }
}

/// Quem fala acaba de falar antes do golpe.
#[test]
fn o_golpe_nao_cai_em_cima_de_uma_palavra() {
    let mut p = que_acaba(0);
    let fala = |ate: i64| crate::projecto::Transcricao {
        bruto_id: "b3".into(), motor: "t".into(), feita_em: String::new(), lingua: None, silencios_ms: vec![], claude: None,
        palavras: vec![crate::projecto::Palavra { texto: "obrigada".into(), inicio_ms: ate - 500, fim_ms: ate, confianca: None }],
    };
    p.corte.transcricoes = vec![fala(2200)];
    assert!(escolher(&p, false).unwrap().ms >= 18_300);
    // Com a fala a acabar há menos de 1,2 s do fim, a música já não volta a subir: o golpe não se ouvia.
    for ate in [2750, 3500] {
        p.corte.transcricoes = vec![fala(ate)];
        assert_eq!(escolher(&p, false), Err("fala-se até ao fim do vídeo"), "{ate}");
    }
}

/// Um cartão tão curto que a música não tem tempo de se apagar por baixo dele: acaba com o vídeo, como se não houvesse cartão.
#[test]
fn com_um_cartao_muito_curto_a_musica_acaba_na_mesma_com_o_video() {
    for (cartao, cauda_ms) in [(1500, 2500), (900, 1500)] {
        let mut p = que_acaba(cartao);
        p.ritmo.remate = Some(Remate { ms: 38_000, cauda_ms });
        let c = escolher(&p, false).unwrap();
        assert!(c.ms <= 20_000 + cartao - SEGURA_MS - c.saida_ms && c.ms > 18_500, "{cartao}: {c:?}");
    }
}

/// A música acertou-se pelo fim antes de o vídeo ser um anúncio: a saída curta desse golpe não fica e, se o ficheiro já não chega ao fim, volta-se ao
/// princípio.
#[test]
fn o_que_ficou_de_quando_nao_era_um_anuncio_nao_estraga_a_musica() {
    let com = |inicio: i64, entradas: &[(i64, f32)]| {
        let mut p = com_inicio(projecto(&[4000, 6000, 6000, 4000], entradas), inicio, Some(PELA_MONTAGEM));
        p.ritmo.remate = Some(Remate { ms: 38_000, cauda_ms: 1500 });
        let m = musica::musica_do_projecto(&p).unwrap().clone();
        musica::definir(&mut p, Some(Musica { saida_ms: 1100, ..m }));
        outra_vez(&p).map(|c| (c.inicio_ms, c.saida_ms, c.cai_em))
    };
    assert_eq!(com(19_500, &[]), Some((0, 2000, "principio")));
    assert_eq!(com(10_000, &[]), None, "ainda chega ao fim do cartão");
    assert_eq!(com(19_500, &[(18_000, 9.0)]).map(|c| (c.1, c.2)), Some((2000, "gama")));
}

/// O vídeo mudou de tamanho: a música volta a acabar com ele ou, se já não chega, volta a começar do princípio, como estava.
#[test]
fn com_o_video_mudado_o_final_vai_atras_ou_a_musica_volta_ao_principio() {
    let com = |cortes: &[i64]| {
        let mut p = que_acaba(2500);
        let clips = projecto(cortes, &[]).linha_do_tempo.faixas[0].clips.clone();
        p.linha_do_tempo.faixas[0].clips = clips;
        let mut p = com_inicio(p, 18_000, Some(PELA_MONTAGEM));
        let m = musica::musica_do_projecto(&p).unwrap().clone();
        musica::definir(&mut p, Some(Musica { saida_ms: 1100, ..m }));
        outra_vez(&p).map(|c| (c.inicio_ms, c.saida_ms, c.cai_em))
    };
    assert_eq!(com(&[4000, 6000, 6000]), Some((22_000, 1100, "fim")));
    assert_eq!(com(&[14_000, 16_000, 14_000]), Some((0, 2000, "principio")));
}

/// O vídeo cresceu, com os cortes nas batidas: a música tem de começar mais cedo do que começava, e não do princípio.
#[test]
fn com_o_video_mais_comprido_a_musica_comeca_mais_cedo() {
    let com = |planos: &[i64], inicio: i64| {
        let batidas = |n: &i64| n * 487;
        let mut p = que_acaba(2500);
        p.linha_do_tempo.faixas[0].clips = projecto(&planos.iter().map(batidas).collect::<Vec<_>>(), &[]).linha_do_tempo.faixas[0].clips.clone();
        p.ritmo.batidas_ms = (0..82).map(|n| batidas(&n)).collect();
        p.ritmo.fortes_ms = p.ritmo.batidas_ms.iter().copied().step_by(4).collect();
        p.ritmo.remate = Some(Remate { ms: batidas(&78), cauda_ms: 1500 });
        outra_vez(&com_inicio(p, batidas(&inicio), Some(PELA_MONTAGEM))).map(|c| (c.cai_em, c.inicio_ms))
    };
    assert_eq!(com(&[8, 12, 12, 8], 38), Some(("fim", 38 * 487)));
    assert_eq!(com(&[16, 12, 12, 8], 38), Some(("fim", 30 * 487)));
}
