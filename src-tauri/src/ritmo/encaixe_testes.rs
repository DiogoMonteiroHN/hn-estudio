use super::*;
use crate::projecto::ia::{Decisao, PlanoVisto};
use crate::projecto::{novo, AudioInfo, Media, Musica, Original, Palavra, Transcricao, Trecho};

fn bruto(id: &str, dura: i64) -> Bruto {
    Bruto {
        id: id.into(),
        nome: id.into(),
        original: Original { caminho: id.into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
        comprimido: None,
        media: Media { duracao_ms: dura, audio: Some(AudioInfo::default()), ..Default::default() },
        claquete: None,
        ruido_da_sala: None,
    }
}

fn clip(id: &str, bruto: &str, e: i64, s: i64) -> Clip {
    Clip { id: id.into(), bruto_id: bruto.into(), entrada_ms: e, saida_ms: s, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }
}

fn palavras(v: &[(i64, i64)]) -> Vec<Palavra> {
    v.iter().map(|(i, f)| Palavra { texto: "sim".into(), inicio_ms: *i, fim_ms: *f, confianca: None }).collect()
}

/// Batida a cada 500 ms (forte de 2 em 2 s). `falas`: por bruto, onde há palavras.
fn projecto(manda: QuemManda, brutos: &[(&str, i64, &[(i64, i64)])], mut clips: Vec<Clip>) -> Projecto {
    let mut p = novo("x", None);
    for (id, dura, falas) in brutos {
        p.brutos.push(bruto(id, *dura));
        p.corte.transcricoes.push(Transcricao { bruto_id: id.to_string(), palavras: palavras(falas), ..Default::default() });
    }
    encostar(&mut clips);
    p.linha_do_tempo.faixas[0].clips = clips;
    let m: Musica = serde_json::from_value(serde_json::json!({ "caminho": "m.mp3", "nome": "m", "duracao_ms": 60_000 })).unwrap();
    crate::corte::musica::definir(&mut p, Some(m));
    p.ritmo.ficheiro = Some("m.mp3".into());
    p.ritmo.batidas_ms = (0..120).map(|i| i * 500).collect();
    p.ritmo.fortes_ms = (0..30).map(|i| i * 2000).collect();
    p.ritmo.manda = manda;
    p.ritmo.encaixar = true;
    // Um que não tem molde para quando ninguém fala: sem objectivo, os planos curtos iam à batida mais perto.
    p.objectivo.codigo = "tecnica".into();
    p
}

fn cortes(e: &Encaixe) -> Vec<i64> {
    e.clips.iter().map(|c| c.posicao_ms + c.duracao_ms()).collect()
}

fn aplicar(p: &mut Projecto, e: &Encaixe) {
    p.linha_do_tempo.faixas[0].clips = e.clips.clone();
    p.ritmo.acertos = e.acertos.clone();
}

#[test]
fn sem_fala_com_a_musica_a_mandar_vao_todos_as_fortes() {
    let p = projecto(QuemManda::Musica, &[("a", 9000, &[]), ("b", 9000, &[])], vec![clip("1", "a", 1000, 2700), clip("2", "b", 500, 2900), clip("3", "a", 5000, 7200)]);
    let e = encaixar(&p, false);
    assert_eq!(cortes(&e), [2000, 4000, 6000]);
    assert_eq!((e.pedidos, e.na_batida), (3, 3));
    assert!(e.ficaram.is_empty());
}

#[test]
fn a_musica_que_comeca_a_meio_conta_desde_ai() {
    let mut p = projecto(QuemManda::Musica, &[("a", 9000, &[])], vec![clip("1", "a", 1000, 2700)]);
    p.linha_do_tempo.faixas.iter_mut().find_map(|f| f.musica.as_mut()).unwrap().inicio_no_ficheiro_ms = 300;
    assert_eq!(cortes(&encaixar(&p, false)), [1700]);
}

#[test]
fn com_a_voz_a_mandar_so_o_fecho_cai_na_batida() {
    // Fala até aos 2,4 s; o plano acaba aos 2,9 s e há mais filmado.
    let p = projecto(QuemManda::Voz, &[("a", 20_000, &[(100, 1300)]), ("b", 20_000, &[(100, 2400)])], vec![clip("1", "a", 0, 1400), clip("2", "b", 0, 2900)]);
    let e = encaixar(&p, false);
    assert_eq!(cortes(&e), [1400, 4000]); // 4300 → 4000: ainda sobra fala inteira
    assert_eq!(e.pedidos, 1);
}

#[test]
fn misto_acerta_a_abertura_o_fecho_e_os_planos_sem_fala() {
    let p = projecto(
        QuemManda::Misto,
        &[("a", 20_000, &[(100, 1700)]), ("b", 20_000, &[(100, 1500)]), ("mudo", 20_000, &[]), ("c", 20_000, &[(200, 1800)])],
        vec![clip("1", "a", 0, 1800), clip("2", "b", 0, 1600), clip("3", "mudo", 3000, 5100), clip("4", "c", 0, 2300)],
    );
    let e = encaixar(&p, false);
    // 1.º nos 2 s; o 2.º fica pela frase (3,6 s); o mudo vai à forte dos 6 s; o fecho aos 8 s.
    assert_eq!(cortes(&e), [2000, 3600, 6000, 8000]);
    assert_eq!((e.pedidos, e.na_batida), (3, 3));
}

#[test]
fn nao_corta_uma_palavra_nem_traz_outra_de_volta() {
    // Fala colada aos dois lados do corte: não há para onde andar.
    let p = projecto(QuemManda::Musica, &[("a", 20_000, &[(0, 2300), (2500, 5000)]), ("b", 9000, &[])], vec![clip("1", "a", 0, 2400), clip("2", "b", 0, 1000)]);
    let e = encaixar(&p, false);
    assert_eq!((e.clips[0].entrada_ms, e.clips[0].saida_ms), (0, 2400));
    assert_eq!(e.ficaram, ["1 corte ficou pela frase, para não cortar uma palavra."]);
}

#[test]
fn onde_o_som_nao_e_silencio_conta_como_fala() {
    // O whisper disse que a palavra acaba aos 1000, mas o som só se cala aos 1450: cortar aos 1000 comia-a.
    let mut p = projecto(QuemManda::Musica, &[("a", 1600, &[(100, 1000)])], vec![clip("1", "a", 0, 1600)]);
    p.ritmo.batidas_ms = vec![1100, 1520, 9000];
    p.ritmo.fortes_ms = vec![1100];
    p.corte.transcricoes[0].silencios_ms = vec![[0, 90], [1450, 1600]];
    assert_eq!(cortes(&encaixar(&p, false)), [1520]);
}

#[test]
fn um_bruto_por_ouvir_nao_se_mexe() {
    let mut p = projecto(QuemManda::Musica, &[("a", 9000, &[])], vec![clip("1", "a", 1000, 2700)]);
    p.corte.transcricoes.clear();
    assert_eq!(cortes(&encaixar(&p, false)), [1700]);
    p.brutos[0].media.audio = None; // sem som não há o que ouvir
    assert_eq!(cortes(&encaixar(&p, false)), [2000]);
}

#[test]
fn nao_entra_no_desfocado_nem_repete_o_que_esta_noutro_plano() {
    let mut p = projecto(QuemManda::Musica, &[("a", 9000, &[])], vec![clip("1", "a", 1000, 2700), clip("2", "a", 2800, 5100)]);
    p.ia.planos = vec![PlanoVisto { bruto_id: "a".into(), desfocado: vec![Trecho { inicio_ms: 0, fim_ms: 1000 }], ..Default::default() }];
    let e = encaixar(&p, false);
    // O 1.º quer 300 ms a mais: tem 100 para a frente e nada para trás. Encurta até à batida dos 1,5 s.
    assert_eq!(cortes(&e)[0], 1500);
    assert!(e.clips[0].entrada_ms >= 1000 && e.clips[0].saida_ms <= e.clips[1].entrada_ms);
}

#[test]
fn um_plano_dividido_a_meio_da_fala_anda_com_o_corte_sem_perder_nada() {
    let p = projecto(QuemManda::Musica, &[("a", 9000, &[(0, 6000)])], vec![clip("1", "a", 0, 2200), clip("2", "a", 2200, 6000)]);
    let e = encaixar(&p, false);
    assert_eq!(cortes(&e), [2000, 6000]);
    assert_eq!(e.clips[0].saida_ms, e.clips[1].entrada_ms);
}

#[test]
fn trocar_de_musica_parte_dos_cortes_de_origem_e_desligar_repoe_nos() {
    let mut p = projecto(QuemManda::Musica, &[("a", 9000, &[]), ("b", 9000, &[])], vec![clip("1", "a", 1000, 2700), clip("2", "b", 500, 2900)]);
    let origem = p.linha_do_tempo.faixas[0].clips.clone();
    let e = encaixar(&p, false);
    aplicar(&mut p, &e);
    assert_eq!(encaixar(&p, false), e, "repetir não muda nada");
    p.ritmo.batidas_ms = (0..80).map(|i| i * 700).collect();
    p.ritmo.fortes_ms = (0..20).map(|i| i * 2800).collect();
    let mut limpo = p.clone();
    limpo.linha_do_tempo.faixas[0].clips = origem.clone();
    limpo.ritmo.acertos.clear();
    let e = encaixar(&p, false);
    assert_eq!(e.clips, encaixar(&limpo, false).clips);
    aplicar(&mut p, &e);
    p.ritmo.encaixar = false;
    let e = encaixar(&p, false);
    assert_eq!(e.clips, origem);
    assert!(e.acertos.is_empty());
}

#[test]
fn editado_a_mao_so_a_pedido_e_trancado_nunca() {
    let mut p = projecto(QuemManda::Musica, &[("a", 9000, &[]), ("b", 9000, &[])], vec![clip("1", "a", 1000, 2700), clip("2", "b", 500, 2900)]);
    p.linha_do_tempo.editada_a_mao = true;
    let e = encaixar(&p, false);
    assert_eq!(e.clips, p.linha_do_tempo.faixas[0].clips);
    assert_eq!(e.ficaram, ["Editaste os cortes à mão, por isso não lhes mexi."]);
    assert_eq!(cortes(&encaixar(&p, true)), [2000, 4000]);
    p.ia.decisoes = vec![Decisao { trancada: true, clip_ids: vec!["1".into()], ..Default::default() }];
    let e = encaixar(&p, true);
    assert_eq!((e.clips[0].entrada_ms, e.clips[0].saida_ms), (1000, 2700));
    assert_eq!(cortes(&e), [1700, 4000]);
    assert_eq!(e.ficaram, ["1 corte ficou como estava: o plano está trancado."]);
}

#[test]
fn sem_batidas_ou_com_as_de_outra_musica_nao_muda_nada() {
    let mut p = projecto(QuemManda::Musica, &[("a", 9000, &[])], vec![clip("1", "a", 1000, 2700)]);
    p.ritmo.ficheiro = Some("outra.mp3".into());
    let e = encaixar(&p, false);
    assert_eq!((e.pedidos, cortes(&e)[0]), (0, 1700));
}

/// Milhares de peças ao acaso: as palavras que se ouvem inteiras são exactamente as mesmas, antes e depois.
#[test]
fn ao_acaso_nunca_perde_nem_ganha_palavras() {
    let mut s: u64 = 42;
    let mut d = |ate: i64| {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        (s % ate as u64) as i64
    };
    let mut na_batida = 0;
    for volta in 0..3000 {
        let mut falas: Vec<Vec<(i64, i64)>> = Vec::new();
        for b in 0..3 {
            let (mut t, mut v) = (d(1500), Vec::new());
            while b != 2 && t < 18_000 {
                let dura = 120 + d(500);
                v.push((t, t + dura));
                t += dura + d(700);
            }
            falas.push(v);
        }
        let ids = ["a", "b", "c"];
        let brutos: Vec<(&str, i64, &[(i64, i64)])> = (0..3).map(|i| (ids[i], 20_000, falas[i].as_slice())).collect();
        let mut clips = Vec::new();
        for (b, id) in ids.iter().enumerate() {
            let mut t = d(3000);
            while t < 17_000 && clips.len() < 12 {
                let fim = (t + 500 + d(4000)).min(20_000);
                // Os cortes de origem caem fora das palavras, como os do primeiro corte.
                let fora = |x: i64| !falas[b].iter().any(|(i, f)| *i < x && x < *f);
                if fora(t) && fora(fim) {
                    clips.push(clip(&format!("{volta}-{}", clips.len()), id, t, fim));
                    t = fim;
                }
                t += d(1200);
            }
        }
        if clips.is_empty() {
            continue;
        }
        let p = projecto([QuemManda::Voz, QuemManda::Misto, QuemManda::Musica][volta % 3], &brutos, clips);
        let ouvem = |c: &[Clip]| -> Vec<(String, i64, i64)> {
            c.iter().flat_map(|c| {
                let b = ids.iter().position(|x| *x == c.bruto_id).unwrap();
                falas[b].iter().filter(|(i, f)| *f > c.entrada_ms && *i < c.saida_ms).map(|(i, f)| (c.bruto_id.clone(), (*i).max(c.entrada_ms), (*f).min(c.saida_ms))).collect::<Vec<_>>()
            }).collect()
        };
        let antes = clips_por_ordem(&p);
        let e = encaixar(&p, false);
        assert_eq!(ouvem(&antes), ouvem(&e.clips), "volta {volta}");
        assert_eq!(antes.iter().map(|c| &c.id).collect::<Vec<_>>(), e.clips.iter().map(|c| &c.id).collect::<Vec<_>>());
        assert!(e.clips.iter().all(|c| c.saida_ms > c.entrada_ms && c.entrada_ms >= 0 && c.saida_ms <= 20_000));
        let certos = cortes(&e).iter().filter(|t| (*t % 500).min(500 - *t % 500) <= NA_BATIDA).count();
        assert!(certos >= e.na_batida, "volta {volta}: diz {} e são {certos}", e.na_batida);
        na_batida += e.na_batida;
    }
    assert!(na_batida > 3000, "{na_batida}");
}

/// Prova de 24/12/2026: a 100 batidas por minuto, um compasso inteiro por plano levava um vídeo de 13,5 s a 16,9.
#[test]
fn num_video_de_produto_os_planos_ficam_curtos_e_vao_a_batida_mais_perto() {
    let nomes: Vec<String> = (0..7).map(|i| format!("b{i}")).collect();
    let brutos: Vec<(&str, i64, &[(i64, i64)])> = nomes.iter().map(|n| (n.as_str(), 9000, &[][..])).collect();
    let dura = [1500, 2000, 2000, 2000, 2000, 2000, 2700];
    let clips = nomes.iter().zip(dura).map(|(n, d)| clip(&format!("c-{n}"), n, 3000, 3000 + d)).collect();
    let mut p = projecto(QuemManda::Misto, &brutos, clips);
    p.ritmo.batidas_ms = (0..60).map(|i| i * 599).collect();
    p.ritmo.fortes_ms = (0..15).map(|i| i * 2396).collect();
    assert!(cortes(&encaixar(&p, false)).iter().all(|c| c % 2396 == 0), "nos outros vídeos, vai às fortes");
    p.objectivo.codigo = "produto".into();
    let e = encaixar(&p, false);
    // E num evento, num aviso ou numa promoção em que ninguém fala; com alguém a falar, os outros voltam às fortes.
    let mut q = p.clone();
    q.objectivo.codigo = "evento".into();
    assert_eq!(cortes(&encaixar(&q, false)), cortes(&e));
    q.corte.transcricoes[3].palavras = palavras(&[(3200, 3600)]);
    let com_um_obrigada = cortes(&encaixar(&q, false));
    assert_eq!(com_um_obrigada[..2], cortes(&e)[..2], "um «obrigada» não é a voz do vídeo");
    assert!(*com_um_obrigada.last().unwrap() < 16_000, "{com_um_obrigada:?}");
    for k in [3, 4, 5] {
        q.corte.transcricoes[k].palavras = (0..5).map(|w| (3000 + w * 380, 3300 + w * 380)).flat_map(|x| palavras(&[x])).collect();
    }
    assert!(cortes(&encaixar(&q, false))[..3].iter().all(|c| c % 2396 == 0));
    q.corte.transcricoes[4].palavras.clear();
    q.corte.transcricoes[5].palavras.clear();
    // A conversa de quem filma não conta.
    q.ia.percebido = Some(crate::projecto::ia::Percebido { brutos: vec![crate::projecto::ia::ComoFoiFilmado { bruto_id: "b3".into(), como: "ambiente".into(), na_mao: true }], ..Default::default() });
    assert_eq!(cortes(&encaixar(&q, false)), cortes(&e));
    let (fins, mut era) = (cortes(&e), 0);
    assert_eq!((e.pedidos, e.na_batida), (7, 7));
    for (k, (fim, d)) in fins.iter().zip(dura).enumerate() {
        era += d;
        assert!(fim % 599 == 0 && (fim - era).abs() <= 300, "o corte {k} foi dos {era} para os {fim}");
    }
    assert!(e.clips.iter().zip(dura).all(|(c, d)| (c.duracao_ms() - d).abs() <= 600), "{fins:?}");
    // Outra vez dá o mesmo, e com fala continua como nos outros.
    aplicar(&mut p, &e);
    assert_eq!(cortes(&encaixar(&p, false)), fins);
    // Com um plano que não chega à batida, o seguinte volta ao sítio dele, e nenhum fica por um fio.
    p.ritmo.acertos.clear();
    p.linha_do_tempo.faixas[0].clips = nomes.iter().zip(dura).map(|(n, d)| clip(&format!("c-{n}"), n, 0, d)).collect();
    p.brutos[1].media.duracao_ms = 2000;
    let e = encaixar(&p, false);
    assert!(e.clips.iter().zip(dura).all(|(c, d)| c.duracao_ms() * 10 >= d * 6), "{:?}", cortes(&e));
    assert!((cortes(&e)[6] - 14_200).abs() <= 300);
}

/// O recorte que abre só se mediu naquele trecho: a música encurta-o um pouco, e nunca o estica.
#[test]
fn o_recorte_que_abre_nao_passa_do_que_se_mediu() {
    let com = |batidas: &[i64]| {
        let mut p = projecto(QuemManda::Musica, &[("a", 20_000, &[]), ("b", 20_000, &[])], vec![clip("abre", "a", 5000, 6500), clip("1", "b", 2000, 4000), clip("2", "a", 9000, 11_000)]);
        p.objectivo.codigo = "produto".into();
        p.ritmo.batidas_ms = batidas.to_vec();
        p.ritmo.fortes_ms = batidas.to_vec();
        let trecho = crate::projecto::ia::TrechoDoBruto { bruto_id: "a".into(), inicio_ms: 5000, fim_ms: 6500 };
        let abre = crate::projecto::ia::PlanoQueAbre { clip_id: "abre".into(), trecho, ..Default::default() };
        p.ia.decisoes.push(crate::projecto::ia::Decisao { id: "abre-1".into(), estado: "feita".into(), abre: Some(abre), ..Default::default() });
        let c = encaixar(&p, false).clips[0].clone();
        (c.entrada_ms, c.saida_ms)
    };
    assert_eq!(com(&[0, 1700, 3400, 5100]), (5000, 6500), "a batida que vem depois do trecho não o estica");
    assert_eq!(com(&[0, 1300, 3400, 5500]), (5000, 6300), "a que cai lá dentro acerta-o");
    assert_eq!(com(&[0, 900, 3400, 5500]), (5000, 6500), "curto demais não se percebe o que é");
}
