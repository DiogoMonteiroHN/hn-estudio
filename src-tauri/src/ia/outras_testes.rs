use super::super::pedir::{self, testes::pronto};
use super::*;
use crate::corte::musica;
use crate::corte::sugerir::Afinacao;
use crate::projecto::{Musica, PecaDoMotion};

fn guardada(nome: &str, licenca: Option<&str>) -> NoEcra {
    NoEcra {
        item: Item { id: nome.into(), caminho: format!("/musicas/{nome}"), nome: nome.into(), duracao_ms: 60_000, licenca: licenca.map(Into::into), ..Default::default() },
        existe: true,
        mudou_para: None,
    }
}
fn posta(p: &mut Projecto, volume_db: f64) {
    let m: Musica = serde_json::from_value(serde_json::json!({ "caminho": "/musicas/Calma.mp3", "nome": "Calma.mp3", "duracao_ms": 40_000, "volume_db": volume_db })).unwrap();
    musica::definir(p, Some(m));
}
fn o(que: Que) -> Outra {
    Outra { que, numero: 0, outro: 0, texto: String::new(), valor: 0.0 }
}
fn escreve(numero: u32, t: &str) -> Outra {
    Outra { numero, texto: t.into(), ..o(Que::Texto) }
}
fn faz(p: &Projecto, guardadas: Vec<NoEcra>, outras: Vec<Outra>, pedido: &str) -> Feito {
    com_planos(p, guardadas, vec![], outras, pedido, None)
}
fn com_planos(p: &Projecto, guardadas: Vec<NoEcra>, accoes: Vec<Accao>, outras: Vec<Outra>, pedido: &str, cursor: Option<&NoCursor>) -> Feito {
    let m = pedir::mesa(p, &Afinacao::default());
    tudo(p, &m, &Resto::de(p, guardadas, pedido), &Pedida { resposta: "Feito.".into(), accoes, outras }, pedido, cursor, &[])
}
fn tirar(n: u32) -> Accao {
    Accao { tipo: Tipo::Tirar, pedacos: vec![n], de: 0.0, ate: 0.0, antes_de: 0, valor: 0.0 }
}
fn titulo(p: &Projecto, t: &str, pedido: &str) -> Result<String, String> {
    let r = faz(p, vec![], vec![escreve(1, t)], pedido);
    match r.outras.first() {
        Some(Pronta::Texto { onde, texto }) if onde == "abertura" => Ok(texto.clone()),
        Some(x) => panic!("{x:?}"),
        None => Err(r.resposta),
    }
}

#[test]
fn a_ia_le_o_resto_do_video_sem_caminhos_de_ficheiros() {
    let mut p = pronto();
    posta(&mut p, -14.0);
    (p.motion.abertura.ligado, p.motion.abertura.texto) = (true, "Uma *flor*".into());
    let c = p.linha_do_tempo.faixas[0].clips[0].clone();
    let frase = PecaDoMotion { id: "f1".into(), tipo: "frase".into(), bruto_id: c.bruto_id.clone(), no_bruto_ms: c.entrada_ms, ..Default::default() };
    p.motion.pecas = vec![PecaDoMotion { elemento: crate::projecto::ElementoMotion { ligado: true, texto: "Seca num minuto".into(), ..Default::default() }, ..frase }];
    let r = Resto::de(&p, vec![guardada("Leve.mp3", Some("Pro")), guardada("Sem papel.mp3", None), guardada("Calma.mp3", Some("Pro"))], "muda a música");
    let m = pedir::mesa(&p, &Afinacao::default());
    let t = pedir::texto(&p, &m, &r, "muda a música", None, &[]);
    assert!(t.contains("Música: «Calma.mp3», a -14 dB da voz.") && t.contains("1 | Leve.mp3 | 60,0 s | ?"), "{t}");
    assert!(!t.contains("Sem papel") && !t.contains("/musicas"), "{t}");
    assert!(t.contains("1 | título do princípio | 0,0 s | «Uma *flor*»") && t.contains("2 | frase por cima do vídeo") && t.contains("3 | cartão do fim, primeira linha | no fim | não tem"), "{t}");
    assert!(t.contains("Legendas: ligadas, com a letra a 64 px.") && t.contains("Capa: por fazer."), "{t}");
}

#[test]
fn a_musica_troca_se_por_uma_com_licenca_ou_pela_que_ele_disse() {
    let p = pronto();
    let lista = || vec![guardada("Leve.mp3", Some("Pro")), guardada("Noite de Verao 02.mp3", None)];
    let uma = Outra { numero: 1, ..o(Que::Musica) };
    assert_eq!(faz(&p, lista(), vec![uma.clone()], "outra música").outras, [Pronta::Musica { caminho: Some("/musicas/Leve.mp3".into()) }]);
    // Só há uma com licença: a outra nem aparece à IA.
    let r = faz(&p, lista(), vec![Outra { numero: 2, ..o(Que::Musica) }], "outra música");
    assert!(r.outras.is_empty() && r.resposta.starts_with("Não mudei nada."), "{}", r.resposta);
    // Dita pelo nome, vem primeiro, e diz-se que falta a licença.
    let r = faz(&p, lista(), vec![uma], "põe a noite de verão");
    assert_eq!(r.outras, [Pronta::Musica { caminho: Some("/musicas/Noite de Verao 02.mp3".into()) }]);
    assert_eq!(r.resposta, format!("Feito. {LICENCA}"));
    // As palavras de qualquer pedido não são o nome de nenhuma.
    for (nome, pedido, e) in [("Música de fundo.mp3", "põe uma música de fundo mais calma", false), ("A Música.mp3", "muda a música para uma mais alegre", false), ("Música 2.mp3", "põe a música 2", true), ("Calma.mp3", "põe a calma", true)] {
        assert_eq!(nomeada(pedido, nome), e, "{nome}: {pedido}");
    }
    let r = faz(&p, lista(), vec![o(Que::Musica)], "tira a música");
    assert_eq!(r.resposta, "Não mudei nada. Este vídeo não tem música.");
}

#[test]
fn o_volume_e_o_tamanho_nao_saem_dos_limites() {
    let mut p = pronto();
    assert!(faz(&p, vec![], vec![Outra { valor: -20.0, ..o(Que::VolumeDaMusica) }], "x").resposta.contains("não tem música"));
    posta(&mut p, -14.0);
    let r = faz(&p, vec![], vec![Outra { valor: 12.0, ..o(Que::VolumeDaMusica) }, Outra { valor: 900.0, ..o(Que::TamanhoDasLegendas) }], "mais alto");
    assert_eq!(r.outras, [Pronta::VolumeDaMusica { volume_db: 0.0 }, Pronta::TamanhoDasLegendas { tamanho_px: 160 }]);
    assert_eq!(r.resposta, "Feito.");
    let nova = faz(&pronto(), vec![guardada("Leve.mp3", Some("Pro"))], vec![Outra { valor: -20.0, ..o(Que::VolumeDaMusica) }, Outra { numero: 1, ..o(Que::Musica) }], "x");
    assert_eq!(nova.outras, [Pronta::Musica { caminho: Some("/musicas/Leve.mp3".into()) }, Pronta::VolumeDaMusica { volume_db: -20.0 }]);
    let r = faz(&p, vec![], vec![Outra { valor: f64::NAN, ..o(Que::VolumeDaMusica) }, Outra { valor: -14.0, ..o(Que::VolumeDaMusica) }], "x");
    assert_eq!((r.outras.len(), r.resposta.as_str()), (0, "Não mudei nada. Uma das mudanças não se fez: não percebi qual era. A música já estava nesse volume."));
}

#[test]
fn as_legendas_tiram_se_e_poem_se() {
    let mut p = pronto();
    assert_eq!(faz(&p, vec![], vec![o(Que::Legendas)], "sem legendas").outras, [Pronta::Legendas { ligadas: false }]);
    assert!(faz(&p, vec![], vec![Outra { valor: 1.0, ..o(Que::Legendas) }], "x").resposta.contains("já estavam"));
    p.legendas.estilo.ligadas = false;
    p.corte.transcricoes.clear();
    let r = faz(&p, vec![], vec![Outra { valor: 1.0, ..o(Que::Legendas) }], "põe legendas");
    assert!(r.outras == [Pronta::Legendas { ligadas: true }] && r.resposta.contains("ainda não há nada dito"), "{}", r.resposta);
}

/// O que o pedido diz de passagem não prova nada: só o que ele ditou.
#[test]
fn um_titulo_nao_diz_o_que_ninguem_disse() {
    let p = pronto();
    for (t, pedido) in [
        ("O melhor gel", "Arranja um título melhor"),
        ("Acabamento profissional", "Põe um título mais profissional"),
        ("Pronto em 15 segundos", "Encurta para 15 segundos e muda o título"),
        ("Só 9,90 €", "Muda o título"),
    ] {
        let e = titulo(&p, t, pedido).unwrap_err();
        assert!(e.starts_with("Não mudei nada. Não mudei o título: dizia") && e.contains("entre aspas"), "{t}: {e}");
    }
    assert_eq!(titulo(&p, "Uma *flor* vermelha", "muda o título").unwrap(), "Uma *flor* vermelha");
    assert_eq!(titulo(&p, "Um minuto e seca", "muda o título").unwrap(), "Um minuto e seca", "ouve-se no vídeo");
    // Ditado: tal e qual, com aspas ou seguido.
    assert_eq!(titulo(&p, "O melhor gel", "põe no título «O melhor gel»").unwrap(), "O melhor gel");
    assert_eq!(titulo(&p, "O melhor gel da casa", "o título passa a ser o melhor gel da casa").unwrap(), "O melhor gel da casa");
    let grande = "a ".repeat(60);
    assert!(titulo(&p, &grande, "x").unwrap_err().contains("até 90 letras"));
    assert!(titulo(&p, "", "tira o título").unwrap_err().contains("não o tem"));
}

#[test]
fn no_cartao_do_fim_e_nos_nomes_so_o_que_se_recebeu() {
    let mut p = pronto();
    let cartao = |p: &Projecto, t: &str, pedido: &str| faz(p, vec![], vec![escreve(2, t)], pedido);
    assert!(cartao(&p, "Porto · 12 de março", "muda o cartão do fim").outras.is_empty());
    assert_eq!(cartao(&p, "Porto · 12 de março", "no fim põe 12 de março, no Porto").outras.len(), 1);
    // Um cartão só com o logótipo tira-se; um que não existe, não.
    assert!(cartao(&p, "", "tira o cartão do fim").resposta.contains("não o tem"));
    p.motion.fecho.ligado = true;
    assert_eq!(cartao(&p, "", "tira o cartão do fim").outras.len(), 1);
    // Uma linha não é o cartão: diz-se qual saiu, e ele todo tem o seu número.
    (p.motion.fecho.texto, p.motion.fecho.texto_2) = ("Porto · 12 de março".into(), "Inscreve-te".into());
    // Com uma recusa, a resposta diz uma a uma o que se fez.
    let com_recusa = |n: u32| faz(&p, vec![], vec![escreve(n, ""), escreve(1, "")], "x").resposta;
    assert!(com_recusa(2).starts_with("Tirei «Porto · 12 de março» do cartão do fim."), "{}", com_recusa(2));
    assert!(com_recusa(4).starts_with("Tirei o cartão do fim."), "{}", com_recusa(4));
    assert_eq!(faz(&p, vec![], vec![escreve(4, "")], "tira o cartão do fim").outras, [Pronta::Texto { onde: "cartao".into(), texto: String::new() }]);
    assert!(faz(&p, vec![], vec![escreve(4, "Inscreve-te")], "x").outras.is_empty());
    p.motion.fecho.texto.clear();
    assert!(cartao(&p, "", "tira a data").resposta.contains("já não dizia nada"));
    p.motion.fecho.texto_2.clear();
    p.motion.fecho.ligado = false;
    // Uma data e um sítio que se receberam em sítios diferentes ainda são duas linhas; numa só, não.
    assert!(cartao(&p, "Porto 12 de março", "no fim põe 12 de março, no Porto").outras.is_empty());
    (p.motion.nome.ligado, p.motion.nome.texto) = (true, "Ana Sousa".into());
    let r = faz(&p, vec![], vec![escreve(2, "Ana Souza")], "o nome está mal escrito");
    assert!(r.outras.is_empty() && r.resposta.contains("Não mudei o nome"), "{}", r.resposta);
    assert_eq!(faz(&p, vec![], vec![escreve(2, "Ana Souza")], "o nome é Ana Souza").outras, [Pronta::Texto { onde: "nome".into(), texto: "Ana Souza".into() }]);
    assert_eq!(faz(&p, vec![], vec![escreve(2, "")], "tira o nome").outras, [Pronta::Texto { onde: "nome".into(), texto: String::new() }]);
}

#[test]
fn o_que_nao_se_fez_diz_se_e_a_frase_da_ia_deixa_de_servir() {
    let p = pronto();
    let r = com_planos(&p, vec![guardada("Leve.mp3", Some("Pro"))], vec![tirar(2)], vec![Outra { numero: 1, ..o(Que::Musica) }, escreve(1, "O melhor gel")], "tira o 2, muda a música e o título", None);
    assert!(r.projecto.is_some() && r.outras.len() == 1);
    assert!(r.resposta.starts_with("Mudei os planos. Pus a música «Leve». Não mudei o título: dizia"), "{}", r.resposta);
    // A escolha que fica na lista só fala dos planos: desfazê-la não traz a música de volta.
    assert_eq!(r.projecto.unwrap().ia.decisoes.last().unwrap().fez, "Mudei o que pediste nos planos.");
}

#[test]
fn um_plano_troca_se_sozinho_e_por_um_sem_fala() {
    let p = pronto();
    let m = pedir::mesa(&p, &Afinacao::default());
    let n = |f: &dyn Fn(&super::super::pedir::Item) -> bool| m.itens.iter().position(f).unwrap() as u32 + 1;
    let calado = n(&|x| x.clip.is_some() && x.pedaco.ouve.is_empty() && x.pedaco.bruto_id == "b");
    let fora = n(&|x| x.clip.is_none() && x.pedaco.ouve.is_empty() && x.pedaco.bruto_id == "b");
    let troca = Outra { numero: calado, outro: fora, ..o(Que::TrocarPlano) };
    let r = faz(&p, vec![], vec![troca.clone()], "troca o último plano");
    let Some(Pronta::TrocarPlano { clip_id, entra: Some(e) }) = r.outras.first() else { panic!("{r:?}") };
    let clip = p.linha_do_tempo.faixas[0].clips.iter().find(|c| c.id == *clip_id).unwrap();
    assert_eq!((clip.bruto_id.as_str(), e.trecho.bruto_id.as_str(), e.trecho.inicio_ms), ("b", "b", 6000));
    // Com mais alguma coisa não se troca: os cortes refazem a linha do tempo.
    let r = com_planos(&p, vec![], vec![tirar(2)], vec![troca.clone()], "tira um e troca outro", None);
    assert!(r.outras.is_empty() && r.projecto.is_some() && r.resposta.contains("pede-se à parte"), "{}", r.resposta);
    // Sem dizer qual entra, escolhe o editor.
    assert!(matches!(faz(&p, vec![], vec![Outra { outro: 0, ..troca.clone() }], "troca").outras[..], [Pronta::TrocarPlano { entra: None, .. }]));
    // Dois: faz-se um, e o outro diz-se à parte, que nesta resposta é o ecrã a falar.
    let r = faz(&p, vec![], vec![troca.clone(), troca.clone()], "troca estes dois");
    assert_eq!((r.outras.len(), r.faltou.as_str()), (1, "Troca-se um plano de cada vez: pede o outro a seguir."));
    // Um que já lá está, e um que não existe.
    for (outro, porque) in [(calado, "já está no vídeo"), (99, "Não percebi")] {
        assert!(faz(&p, vec![], vec![Outra { outro, ..troca.clone() }], "x").resposta.contains(porque));
    }
}

#[test]
fn a_capa_so_leva_ao_separador() {
    let r = faz(&pronto(), vec![], vec![o(Que::Capa)], "muda a capa");
    assert!(r.projecto.is_none() && r.outras == [Pronta::Capa]);
    assert_eq!(r.resposta, CAPA);
}

/// O formato da resposta e as instruções cabem no que o serviço aceita, e o custo de um pedido conta com eles.
#[test]
fn o_formato_da_resposta_cabe() {
    let s = serde_json::to_string(&schemars::schema_for!(Pedida)).unwrap();
    assert!(s.len() < 8000, "{}", s.len());
    assert!(!s.contains("anyOf") && !s.contains("minimum\":0.5"), "{s}");
}
