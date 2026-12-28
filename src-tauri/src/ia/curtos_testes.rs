use super::super::montar::testes::{bruto, fala};
use super::*;
use crate::projecto::novo;

/// Uma frase por cada 12 segundos; a palavra do fim traz o ponto.
fn aula() -> Projecto {
    let mut p = novo("Aula de alongamento", None);
    p.brutos = vec![bruto("a", 240_000), bruto("b", 60_000)];
    let ditas: Vec<(i64, String)> = (0..20).map(|k| (k * 12_000 + 1000, format!("a frase {} fala de limar a ponta da unha com calma e sem pressa", numero(k)))).collect();
    let refs: Vec<(i64, &str)> = ditas.iter().map(|(t, x)| (*t, x.as_str())).collect();
    p.corte.transcricoes = vec![fala("a", &refs, &[]), fala("b", &[(1000, "agora uma coisa que não acaba"), (9000, "porque a pausa a partiu"), (20_000, "aqui já acaba")], &[])];
    // As duas primeiras frases da segunda gravação ficaram a meio: `fala` põe um ponto em todas.
    for w in &mut p.corte.transcricoes[1].palavras[..11] {
        w.texto = w.texto.replace('.', "");
    }
    p
}
fn numero(k: i64) -> &'static str {
    ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove"][(k % 10) as usize]
}
fn pede(primeira: u32, ultima: u32, titulo: &str) -> Pedido {
    Pedido { primeira, ultima, titulo: titulo.into(), objectivo: Codigo::Falar, porque: "Abre com o erro.".into(), contra: String::new() }
}
fn resposta(curtos: Vec<Pedido>) -> Resposta {
    Resposta { curtos, porque_menos: String::new() }
}

#[test]
fn a_ia_recebe_as_frases_com_o_numero_e_a_hora_e_so_os_objectivos_que_servem() {
    let p = aula();
    let t = pedido(&p, &linhas(&p));
    assert!(t.contains("Título da gravação: Aula de alongamento") && t.contains("Gravação de 4:00:") && t.contains("Gravação de 1:00:"), "{t}");
    assert!(t.contains("\n1 [0:01] a frase zero fala") && t.contains("\n2 [0:13] a frase um") && !t.contains("já foram propostos"), "{t}");
    let s = sistema();
    assert!(s.contains("`falar` (") && s.contains("`testemunho` (") && !s.contains("{OBJECTIVOS}"));
    for fora in ["`aula` (", "`promocao` (", "`produto` (", "`evento` ("] {
        assert!(!s.contains(fora), "{fora} não se monta pelo que se diz");
    }
}

#[test]
fn as_camaras_que_nao_dao_o_som_nao_se_lem() {
    use crate::projecto::camaras::{Camara, Ficheiro, Gravacao};
    let mut p = aula();
    let ficheiro = |b: &str| Ficheiro { bruto_id: b.into(), acerto: "som".into(), ..Default::default() };
    let camara = |id: &str, b: &str| Camara { id: id.into(), ficheiros: vec![ficheiro(b)], ..Default::default() };
    p.gravacoes = vec![Gravacao { id: "g".into(), camaras: vec![camara("1", "a"), camara("2", "b")], som: "1".into(), confirmada: true, ..Default::default() }];
    assert!(linhas(&p).iter().all(|l| l.bruto_id == "a"));
}

#[test]
fn uma_tentativa_falhada_nao_se_propoe_a_nao_ser_que_alguem_a_queira() {
    let mut p = aula();
    let take = |estado| Sugestao { id: "t".into(), tipo: TipoSugestao::TakeRepetido, bruto_id: "a".into(), inicio_ms: 900, fim_ms: 12_000, motivo: String::new(), estado };
    p.corte.sugestoes = vec![take(EstadoSugestao::Pendente)];
    assert!(linhas(&p)[0].texto.starts_with("a frase um"));
    p.corte.sugestoes = vec![take(EstadoSugestao::Recusada)];
    assert!(linhas(&p)[0].texto.starts_with("a frase zero"));
}

#[test]
fn ficam_pela_ordem_da_ia_com_a_frase_inteira() {
    let p = aula();
    let v = linhas(&p);
    let r = escolher(&p, &v, resposta(vec![pede(5, 7, "Limar a ponta sem pressa"), pede(1, 3, "A ponta da unha"), pede(21, 22, "Uma coisa que não acaba")]));
    assert_eq!(r.curtos.iter().map(|c| c.titulo.as_str()).collect::<Vec<_>>(), ["Limar a ponta sem pressa", "A ponta da unha", "Uma coisa que não acaba"]);
    let c = &r.curtos[0];
    assert_eq!((c.bruto_id.as_str(), c.inicio_ms, c.fim_ms), ("a", v[4].inicio_ms, v[6].fim_ms));
    let ultimo = &r.curtos[2];
    assert_eq!((ultimo.bruto_id.as_str(), ultimo.fim_ms), ("b", v[22].fim_ms), "a frase partida por uma pausa leva o resto");
    assert!(r.nota.is_empty() && r.curtos.iter().all(|c| c.objectivo == "falar" && c.caminho.is_none() && !c.id.is_empty()));
}

#[test]
fn o_que_nao_bate_certo_deita_se_fora() {
    let p = aula();
    let v = linhas(&p);
    let maus = vec![
        pede(0, 3, "zero não existe"),
        pede(3, 99, "acaba onde não há"),
        pede(6, 4, "ao contrário"),
        pede(19, 22, "muda de gravação"),
        pede(1, 1, "curto de mais"),
        pede(1, 12, "comprido de mais"),
        pede(8, 10, "Este serve"),
        pede(9, 11, "Este repete o outro"),
    ];
    let r = escolher(&p, &v, Resposta { curtos: maus, porque_menos: "É quase tudo conversa.".into() });
    assert_eq!(r.curtos.iter().map(|c| c.titulo.as_str()).collect::<Vec<_>>(), ["Este serve"]);
    assert_eq!(r.nota, "É quase tudo conversa.", "com menos de três diz-se porquê");
}

#[test]
fn procurar_outros_nao_repete_os_que_ja_la_estao() {
    let mut p = aula();
    let v = linhas(&p);
    p.ia.curtos = escolher(&p, &v, resposta(vec![pede(5, 7, "O primeiro")])).curtos;
    assert!(pedido(&p, &v).contains("não se repetem: 5 a 7."));
    let nada = escolher(&p, &v, Resposta { curtos: vec![pede(6, 8, "Quase o mesmo")], porque_menos: "O resto é conversa.".into() });
    assert_eq!((nada.curtos.len(), nada.nota.as_str()), (0, "Não encontrei mais nenhum trecho que se aguente sozinho. O resto é conversa."));
    assert_eq!(escolher(&p, &v, resposta(vec![pede(6, 8, "Quase o mesmo"), pede(11, 13, "Outro")])).curtos.len(), 1);
}

#[test]
fn nao_ha_mais_de_sete_nem_titulos_que_prometam_o_que_nao_se_disse() {
    let p = aula();
    let v = linhas(&p);
    let r = escolher(&p, &v, resposta((0..10).map(|k| pede(k * 2 + 1, k * 2 + 2, "A ponta da unha")).collect()));
    assert_eq!(r.curtos.len(), NO_MAXIMO);
    let t = |x: &str| escolher(&p, &v, resposta(vec![pede(1, 2, x)])).curtos[0].titulo.clone();
    assert!(t("Dura 6 semanas").starts_with("a frase zero fala de limar"), "um número que não se ouviu");
    assert!(t("Grátis: a ponta da unha").starts_with("a frase zero"), "uma promessa que não se ouviu");
    assert_eq!(t("«Limar a *ponta*»"), "Limar a ponta");
    let mut x = pede(1, 2, "A ponta");
    x.objectivo = Codigo::Aula;
    assert_eq!(escolher(&p, &v, resposta(vec![x])).curtos[0].objectivo, "falar", "uma aula não se encurta");
}

#[test]
fn a_conta_inclui_o_que_falta_ouvir() {
    let mut p = aula();
    p.brutos.iter_mut().for_each(|b| b.media.audio = Some(Default::default()));
    let ouvida = conta(&p, |_| false);
    assert!(ouvida.ouvir == 0.0 && ouvida.ler > 0.01 && ouvida.ler < 0.2, "{ouvida:?}");
    p.corte.transcricoes.clear();
    let por_ouvir = conta(&p, |_| false);
    assert!((por_ouvir.ouvir - custo::transcrever(300_000)).abs() < 1e-9 && por_ouvir.ler > 0.01, "{por_ouvir:?}");
    // Já se ouviu noutra peça: só se paga ler.
    assert_eq!(conta(&p, |_| true), Conta { ouvir: 0.0, ..por_ouvir });
}

#[test]
fn hora_e_meia_de_fala_cabe_num_pedido() {
    let mut p = novo("Aula", None);
    p.brutos = vec![bruto("a", 5_400_000)];
    let ditas: Vec<(i64, String)> = (0..900).map(|k| (k * 6000, "e aqui a pétala fica mais fina quando se carrega menos no pincel e se puxa.".to_string())).collect();
    let refs: Vec<(i64, &str)> = ditas.iter().map(|(t, x)| (*t, x.as_str())).collect();
    p.corte.transcricoes = vec![fala("a", &refs, &[])];
    let t = pedido(&p, &linhas(&p));
    assert!(t.len() < 200_000, "{} letras", t.len());
    let c = conta(&p, |_| false);
    assert!(c.ler < 0.6, "{c:?}");
}

#[test]
fn os_que_se_deitaram_fora_dizem_se() {
    let p = aula();
    let v = linhas(&p);
    let nota = |x: Vec<Pedido>| escolher(&p, &v, resposta(x)).nota;
    assert_eq!(nota(vec![pede(5, 7, "Serve"), pede(1, 1, "curto")]), "A IA propôs mais 1, que não servia: compridos ou curtos de mais, repetidos ou sem imagem.");
    assert!(nota(vec![pede(5, 7, "Serve"), pede(1, 1, "curto"), pede(1, 14, "comprido")]).starts_with("A IA propôs mais 2, que não serviam:"));
    assert_eq!(nota(vec![pede(1, 1, "curto")]), "Não encontrei nenhum trecho que se aguente sozinho.");
    assert!(nota(vec![pede(5, 7, "Um")]).is_empty(), "propôs um só, e serve");
}

#[test]
fn buscar_o_fim_da_frase_nao_deita_fora_um_trecho_que_servia() {
    let mut p = aula();
    let antes = linhas(&p);
    let sem_ponto = |p: &mut Projecto, k: usize| {
        let w = p.corte.transcricoes[0].palavras.iter_mut().find(|w| w.fim_ms == antes[k].fim_ms).unwrap();
        w.texto = w.texto.replace('.', "");
    };
    // As frases 7 e 8 ficaram sem ponto, e com a 9 o trecho passava dos 90 segundos.
    (sem_ponto(&mut p, 6), sem_ponto(&mut p, 7));
    let v = linhas(&p);
    assert_eq!(v.len(), antes.len());
    let fim = |p: &Projecto, v: &[Linha], x: Pedido| escolher(p, v, resposta(vec![x])).curtos[0].fim_ms;
    assert_eq!(fim(&p, &v, pede(1, 7, "Não cabe mais")), v[6].fim_ms);
    assert_eq!(fim(&p, &v, pede(5, 7, "Cabe até ao fim")), v[8].fim_ms);
    // Quarenta segundos de silêncio depois da 7: o que vem a seguir já não é a mesma frase.
    let depois = v[7].inicio_ms;
    for w in p.corte.transcricoes[0].palavras.iter_mut().filter(|w| w.inicio_ms >= depois) {
        (w.inicio_ms, w.fim_ms) = (w.inicio_ms + 40_000, w.fim_ms + 40_000);
    }
    let v = linhas(&p);
    assert_eq!(fim(&p, &v, pede(5, 7, "Pára no silêncio")), v[6].fim_ms);
}

#[test]
fn um_trecho_em_que_nenhuma_camara_gravava_nao_se_propoe() {
    use crate::projecto::camaras::{Camara, Ficheiro, Gravacao};
    let mut p = aula();
    p.brutos[0].media.audio = Some(Default::default());
    let camara = |id: &str, b: &str, inicio_ms: f64| Camara { id: id.into(), ficheiros: vec![Ficheiro { bruto_id: b.into(), inicio_ms, acerto: "som".into(), ..Default::default() }], ..Default::default() };
    p.gravacoes = vec![Gravacao { id: "g".into(), camaras: vec![camara("1", "a", 0.0), camara("2", "b", 0.0)], som: "1".into(), confirmada: true, ..Default::default() }];
    // A câmara gravou o primeiro minuto; o gravador, quatro.
    let v = linhas(&p);
    let r = escolher(&p, &v, resposta(vec![pede(1, 3, "Com imagem"), pede(8, 10, "Sem imagem")]));
    assert_eq!(r.curtos.iter().map(|c| c.titulo.as_str()).collect::<Vec<_>>(), ["Com imagem"]);
}
