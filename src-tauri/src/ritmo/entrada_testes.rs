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
    assert_eq!(escolher(&p, false), Ok(Comeco { inicio_ms: 12_000, entrada_ms: 1000, cai_em: "gama", ms: 8000 }));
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
        original: crate::projecto::Original { caminho: format!("b{i}"), disco: None, tamanho_bytes: 0, modificado_em: None },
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
