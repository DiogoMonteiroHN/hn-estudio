use super::*;
use crate::projecto::{novo, AudioInfo, Bruto, Media, Musica, Original, Palavra, Transcricao};

/// Três brutos: «mudo» (sem fala), «fala» e «outro» (sem fala). Batida a cada 500 ms, forte de 2 em 2 s.
fn projecto(ordem: &[(&str, i64, i64)]) -> Projecto {
    let mut p = novo("x", None);
    for id in ["mudo", "fala", "outro"] {
        p.brutos.push(Bruto {
            id: id.into(),
            nome: format!("{id}.MP4"),
            original: Original { caminho: id.into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
            comprimido: None,
            media: Media { duracao_ms: 20_000, audio: Some(AudioInfo::default()), ..Default::default() },
            claquete: None,
            ruido_da_sala: None,
        });
        let texto = if id == "fala" { "primeiro limamos a unha. depois a base rosa." } else { "" };
        let palavras = texto.split_whitespace().enumerate().map(|(i, t)| Palavra { texto: t.into(), inicio_ms: 500 + 400 * i as i64, fim_ms: 800 + 400 * i as i64, confianca: None }).collect();
        p.corte.transcricoes.push(Transcricao { bruto_id: id.into(), palavras, ..Default::default() });
    }
    let mut clips: Vec<Clip> = ordem.iter().enumerate()
        .map(|(i, (b, e, s))| Clip { id: format!("c{i}"), bruto_id: b.to_string(), entrada_ms: *e, saida_ms: *s, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }).collect();
    encostar(&mut clips);
    p.linha_do_tempo.faixas[0].clips = clips;
    let m: Musica = serde_json::from_value(serde_json::json!({ "caminho": "m", "nome": "m", "duracao_ms": 60_000 })).unwrap();
    crate::corte::musica::definir(&mut p, Some(m));
    p.ritmo.ficheiro = Some("m".into());
    p.ritmo.batidas_ms = (0..120).map(|i| i * 500).collect();
    p.ritmo.fortes_ms = (0..30).map(|i| i * 2000).collect();
    p
}

fn partes(p: &Projecto) -> Vec<(String, i64, i64)> {
    clips_por_ordem(p).iter().map(|c| (c.id.clone(), c.posicao_ms, c.duracao_ms())).collect()
}

#[test]
fn sem_fala_no_primeiro_plano_toma_o_lugar_dele_e_o_resto_nao_se_mexe() {
    let p = projecto(&[("mudo", 0, 2000), ("fala", 0, 4500), ("outro", 3000, 8000)]);
    let (q, troca) = com_abertura(&p, "c2").unwrap();
    assert!(troca);
    assert_eq!(partes(&q), [("abertura-c2".into(), 0, 2000), ("c1".into(), 2000, 4500), ("c2".into(), 6500, 5000)]);
    assert!(crate::projecto::validar(&q).is_ok());
    assert!(com_abertura(&p, "c0").is_err() && com_abertura(&p, "nada").is_err());
}

#[test]
fn com_fala_no_primeiro_plano_entra_antes_em_compassos_certos() {
    let mut p = projecto(&[("fala", 0, 4500), ("outro", 3000, 5600)]);
    p.motion.nome.inicio_ms = 1000;
    let (q, troca) = com_abertura(&p, "c1").unwrap();
    assert!(!troca);
    assert_eq!(partes(&q)[0], ("abertura-c1".into(), 0, 2000), "2600 ms → um compasso");
    assert_eq!(partes(&q)[1], ("c0".into(), 2000, 4500), "a fala fica inteira");
    assert_eq!(q.motion.nome.inicio_ms, 3000, "o nome acompanha quem fala");
    // Um início com fala nunca se corta a meio de uma palavra.
    let p = projecto(&[("fala", 0, 2100), ("fala", 2100, 3900)]);
    let (q, _) = com_abertura(&p, "c1").unwrap();
    let c = &clips_por_ordem(&q)[0];
    let t = &p.corte.transcricoes[1].palavras;
    assert!(t.iter().all(|w| w.fim_ms <= c.entrada_ms || w.inicio_ms >= c.saida_ms || (w.inicio_ms >= c.entrada_ms && w.fim_ms <= c.saida_ms)), "{c:?}");
}

fn traduzida(p: &Projecto) -> Traducao {
    let todas = a_traduzir(p);
    let textos = todas.iter().map(|(_, o)| format!("es:{o}")).collect();
    juntar(Traducao { lingua: "es".into(), ..Default::default() }, &todas, todas.clone(), textos)
}

#[test]
fn as_legendas_trocam_se_nos_mesmos_tempos_e_em_todos_os_inicios() {
    let mut p = projecto(&[("mudo", 0, 2000), ("fala", 0, 4500), ("outro", 3000, 8000)]);
    p.ritmo.versoes.aberturas = vec!["c2".into()];
    p.ritmo.versoes.linguas = vec!["es".into()];
    p.motion.fecho = crate::projecto::ElementoMotion { ligado: true, texto: "Hit Nails".into(), texto_2: "Segue-nos".into(), desenho: Some("x".into()), imagem: Some("y".into()), duracao_ms: 2000, ..Default::default() };
    p.motion.nome = crate::projecto::ElementoMotion { ligado: true, texto: "Ana".into(), texto_2: "Formadora".into(), desenho: Some("x".into()), ..Default::default() };
    let feito = crate::projecto::ElementoMotion { ligado: true, texto: "Limar".into(), desenho: Some("x".into()), imagem: Some("y".into()), ..Default::default() };
    p.motion.pecas = vec![crate::projecto::PecaDoMotion { id: "1".into(), tipo: "passo".into(), bruto_id: "fala".into(), elemento: feito, ..Default::default() }];
    let v = planear(&p);
    assert_eq!(v.len(), 4);
    assert_eq!(v.iter().map(|x| x.falta.is_some()).collect::<Vec<_>>(), [false, true, false, true], "falta traduzir");
    assert_eq!((v[0].duracao_ms, v[2].duracao_ms, v[2].troca), (13_500, 13_500, Some(true)));

    p.ritmo.versoes.traducoes = vec![traduzida(&p)];
    assert!(planear(&p).iter().all(|x| x.falta.is_none()));
    assert_eq!(planear(&p).iter().map(|x| x.por_ler).collect::<Vec<_>>(), [false, true, false, true]);
    p.ritmo.versoes.traducoes[0].lida_por = Some("Lucía".into());
    assert!(planear(&p).iter().all(|x| !x.por_ler));

    let (pt, es) = (legendas_com_chave(&p), com_lingua(&p, "es").unwrap());
    assert_eq!(es.legendas.blocos.len(), pt.len());
    for (b, (_, o)) in es.legendas.blocos.iter().zip(&pt) {
        assert_eq!((b.inicio_ms, b.fim_ms, b.texto.as_str()), (o.inicio_ms, o.fim_ms, format!("ES:{}", o.texto.to_uppercase()).as_str()));
    }
    assert_eq!((es.motion.fecho.texto_2.as_str(), es.motion.fecho.desenho.clone()), ("es:Segue-nos", None), "por desenhar outra vez");
    assert_eq!((es.motion.nome.texto.as_str(), es.motion.nome.texto_2.as_str()), ("Ana", "es:Formadora"), "o nome não se traduz");
    assert!(a_traduzir(&p).contains(&("motion|peca-1|texto".into(), "Limar".into())), "o nome do passo vai no mesmo pedido");
    assert_eq!((es.motion.pecas[0].elemento.texto.as_str(), es.motion.pecas[0].elemento.desenho.clone()), ("es:Limar", None));
    assert_eq!(com_lingua(&p, "pt").unwrap(), p);
}

#[test]
fn mudar_o_portugues_obriga_a_traduzir_so_isso() {
    let mut p = projecto(&[("fala", 0, 4500)]);
    p.ritmo.versoes.traducoes = vec![traduzida(&p)];
    p.ritmo.versoes.traducoes[0].frases[0].texto = "corrigida à mão".into();
    let inicio = p.corte.transcricoes[1].palavras[4].inicio_ms;
    p.legendas.textos.push(crate::projecto::TextoCorrigido { bruto_id: "fala".into(), inicio_ms: inicio, ouvido: "depois".into(), texto: "Depois".into() });
    assert_eq!(com_lingua(&p, "es").unwrap_err(), "falta traduzir 1 frase");
    let todas = a_traduzir(&p);
    let t = p.ritmo.versoes.traducoes[0].clone();
    let faltam: Vec<_> = todas.iter().filter(|(c, o)| frase(&t, c, o).is_none()).cloned().collect();
    assert_eq!(faltam.len(), 1);
    p.ritmo.versoes.traducoes = vec![juntar(t, &todas, faltam, vec!["después".into()])];
    let es = com_lingua(&p, "es").unwrap();
    assert_eq!(es.legendas.blocos[0].texto, "CORRIGIDA À MÃO");
    assert!(es.legendas.blocos.iter().any(|b| b.texto == "DESPUÉS"));
    assert_eq!(p.ritmo.versoes.traducoes[0].lida_por, None);
}

#[test]
fn numa_aula_a_abertura_nunca_toma_o_lugar_do_primeiro_plano() {
    let mut p = projecto(&[("mudo", 0, 2000), ("fala", 0, 4500), ("outro", 3000, 8000)]);
    p.objectivo.codigo = "aula".into();
    let (q, troca) = com_abertura(&p, "c2").unwrap();
    assert!(!troca);
    assert_eq!(partes(&q).iter().map(|x| x.0.as_str()).collect::<Vec<_>>(), ["abertura-c2", "c0", "c1", "c2"]);
}
