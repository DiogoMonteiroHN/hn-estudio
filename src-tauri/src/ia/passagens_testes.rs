use super::*;
use crate::projecto::{novo, Bruto, Faixa, Media, Original, Palavra, TipoFaixa, Transcricao};

fn bruto(id: &str) -> Bruto {
    Bruto {
        id: id.into(), nome: format!("{id}.MP4"),
        original: Original { caminho: id.into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
        comprimido: None, claquete: None, ruido_da_sala: None,
        media: Media { duracao_ms: 60_000, largura: Some(3840), altura: Some(2160), ..Default::default() },
    }
}
fn plano(b: &str, i: i64, f: i64, papel: &str) -> PlanoVisto {
    PlanoVisto { id: format!("{b}{i}"), bruto_id: b.into(), inicio_ms: i, fim_ms: f, papel: papel.into(), descricao: format!("{papel} {b} {i}"), foco: Some([0.4, 0.4, 0.2, 0.2]), ..Default::default() }
}
fn fala(b: &str, frases: &[(i64, &str)]) -> Transcricao {
    let palavras = frases
        .iter()
        .flat_map(|(t, x)| x.split(' ').enumerate().map(move |(k, w)| Palavra { texto: w.into(), inicio_ms: t + k as i64 * 400, fim_ms: t + k as i64 * 400 + 380, confianca: None }))
        .collect();
    Transcricao { bruto_id: b.into(), palavras, ..Default::default() }
}
/// Quatro brutos de 60 s, vistos aos bocados de 20 s, e o vídeo com estes trechos (bruto, entrada, saída); o clip n chama-se «n».
fn video(objectivo: &str, clips: &[(&str, i64, i64)]) -> Projecto {
    let mut p = novo("x", None);
    p.objectivo.codigo = objectivo.into();
    (p.destino.largura, p.destino.altura, p.destino.fps) = (1080, 1920, 30.0);
    p.brutos = ["a", "b", "c", "d"].map(bruto).to_vec();
    p.ia.planos = ["a", "b", "c", "d"].iter().flat_map(|b| [(0, "processo"), (20_000, "processo"), (40_000, "resultado")].map(|(i, papel)| plano(b, i, i + 20_000, papel))).collect();
    let mut pos = 0;
    let v = clips
        .iter()
        .enumerate()
        .map(|(n, &(b, e, s))| {
            pos += s - e;
            Clip { id: n.to_string(), bruto_id: b.into(), entrada_ms: e, saida_ms: s, posicao_ms: pos - (s - e), velocidade: 1.0, cor: None, camara: None, por_cima: None }
        })
        .collect();
    match p.linha_do_tempo.faixas.iter_mut().find(|f| f.tipo == TipoFaixa::Video) {
        Some(f) => f.clips = v,
        None => p.linha_do_tempo.faixas.push(serde_json::from_value::<Faixa>(serde_json::json!({"id": "v", "tipo": "video", "nome": "Vídeo 1", "clips": v})).unwrap()),
    }
    p
}
fn a() -> Afinacao {
    Afinacao::default()
}
fn podem(p: &Projecto) -> Vec<String> {
    material(p, &a()).cortes.iter().filter(|c| c.transicao).map(|c| c.clip_id.clone()).collect()
}
fn quer(corte: u32, qual: &str) -> Escolhida {
    Escolhida { corte, qual: qual.into(), porque: "muda o sítio".into() }
}
fn faz(p: &Projecto, passagens: Vec<Escolhida>, faltas: Vec<Pedida>) -> Projecto {
    aplicar(p, &material(p, &a()), &Resposta { passagens, faltas, movimentos: vec![], velocidades: vec![] })
}
fn sairam(p: &Projecto) -> Vec<(String, String)> {
    p.imagem.transicoes.iter().map(|t| (t.clip_id.clone(), t.codigo.clone())).collect()
}

#[test]
fn onde_nunca_se_poe_uma_transicao() {
    // 1: outro bruto, sobra imagem. 2: o mesmo plano mais à frente. 3: o som continua. 4: sem sobra (entra no começo do bruto).
    let v = [("a", 5000, 9000), ("b", 5000, 9000), ("b", 11_000, 15_000), ("b", 15_000, 18_000), ("c", 0, 4000)];
    assert_eq!(podem(&video("tecnica", &v)), ["1"]);
    // Um plano que ninguém viu, ou o quadro, ficam com corte seco.
    let mut p = video("tecnica", &v[..2]);
    p.ia.planos[3].papel = "quadro".into();
    assert!(podem(&p).is_empty());
    p.ia.planos.clear();
    assert!(podem(&p).is_empty());
    assert!(podem(&video("aviso", &v)).is_empty(), "num aviso é sempre corte seco");
}

#[test]
fn a_fala_nunca_se_cola() {
    let v = [("a", 5000, 9000), ("a", 25_000, 29_000), ("b", 5000, 9000)];
    let mut p = video("falar", &v);
    assert_eq!(podem(&p), ["1", "2"]);
    // O mesmo bruto com fala dos dois lados: parecia dito de seguida. Entre brutos diferentes pode ser.
    p.corte.transcricoes = vec![fala("a", &[(7500, "acabou assim."), (25_200, "e agora outra.")]), fala("b", &[(5200, "noutro dia.")])];
    assert_eq!(podem(&p), ["2"], "a segunda fala acaba muito antes do corte 2: aí ninguém se cala a meio");
    // A meio de uma frase, nunca, nem entre brutos diferentes.
    p.corte.transcricoes[0] = fala("a", &[(28_000, "isto ainda vai a meio da frase.")]);
    assert_eq!(podem(&p), ["1"]);
    // Num testemunho nem entre brutos diferentes, se há fala dos dois lados.
    p.corte.transcricoes = vec![fala("a", &[(28_000, "gostei muito.")]), fala("b", &[(5200, "volto sempre.")])];
    assert_eq!(podem(&p), ["1", "2"]);
    p.objectivo.codigo = "testemunho".into();
    assert_eq!(podem(&p), ["1"]);
}

#[test]
fn numa_aula_so_entre_capitulos() {
    let mut p = video("aula", &[("a", 5000, 9000), ("b", 5000, 9000), ("c", 5000, 9000)]);
    p.corte.transcricoes = vec![fala("a", &[(8000, "acabou.")]), fala("b", &[(5200, "outro assunto."), (8000, "fim.")]), fala("c", &[(5200, "mais.")])];
    assert!(podem(&p).is_empty());
    p.ia.capitulos = vec![crate::projecto::ia::Capitulo { bruto_id: "c".into(), inicio_ms: 5000, titulo: "A lima".into(), ..Default::default() }];
    assert_eq!(podem(&p), ["2"]);
    let m = material(&p, &a());
    assert!(texto(&p, &m).contains("começa o capítulo «A lima»"));
    // Só o desfoque se usa numa aula.
    assert!(sairam(&faz(&p, vec![quer(2, "luz")], vec![])).is_empty());
    assert_eq!(sairam(&faz(&p, vec![quer(2, "foco")], vec![])), [("2".to_string(), "foco".to_string())]);
}

#[test]
fn o_computador_volta_a_contar() {
    // 8 planos de 4 s, de brutos alternados: 32 s, e o tecto da técnica é 2.
    let v: Vec<(&str, i64, i64)> = (0..8).map(|i| (["a", "b", "c", "d"][i as usize % 4], 5000 + i / 4 * 20_000, 9000 + i / 4 * 20_000)).collect();
    let p = video("tecnica", &v);
    assert_eq!((podem(&p).len(), tecto(&p.objectivo, 32_000)), (7, 2));
    let todas = (1..=7).map(|n| quer(n, "movimento")).collect();
    let q = faz(&p, todas, vec![]);
    assert_eq!(sairam(&q).len(), 2);
    assert!(q.imagem.transicoes.iter().all(|t| t.por == "ia" && t.duracao_ms == 600));
    assert_eq!(janelas(&q).len(), 2, "as que se escolhem saem mesmo");
    // Nada do que ela inventa, nem o que só o Davi escolhe.
    let q = faz(&p, vec![quer(2, "foco"), quer(5, "luz"), quer(6, "estrela"), quer(99, "foco"), quer(0, "foco")], vec![]);
    assert_eq!(sairam(&q), [("2".to_string(), "foco".to_string())]);
    crate::projecto::validar(&q).unwrap();
}

#[test]
fn duas_transicoes_nao_se_encostam() {
    let v = [("a", 5000, 9000), ("b", 5000, 7000), ("c", 5000, 9000), ("d", 5000, 60_000 - 20_500)];
    let q = faz(&video("promocao", &v), vec![quer(2, "movimento"), quer(1, "movimento"), quer(3, "movimento")], vec![]);
    assert_eq!(sairam(&q), [("2".to_string(), "movimento".to_string()), ("3".to_string(), "movimento".to_string())], "entre a 1 e a 2 há 2 s");
}

#[test]
fn a_aproximacao_vai_para_onde_esta_o_que_interessa() {
    let mut p = video("tecnica", &[("a", 5000, 9000), ("b", 5000, 9000)]);
    // 1920×1080 num quadro ao alto: enche-se pela altura, e o centro do bruto fica ao centro.
    p.ia.planos[0].foco = Some([0.45, 0.6, 0.1, 0.2]);
    let q = faz(&p, vec![quer(1, "aproximacao")], vec![]);
    let c = q.imagem.transicoes[0].centro;
    assert!((c[0] - 0.5).abs() < 0.01 && (c[1] - 0.7).abs() < 0.01, "{c:?}");
    p.ia.planos[0].foco = None;
    assert!(sairam(&faz(&p, vec![quer(1, "aproximacao")], vec![])).is_empty());
}

#[test]
fn o_que_o_davi_decidiu_fica() {
    let v = [("a", 5000, 9000), ("b", 5000, 9000), ("c", 5000, 9000), ("d", 5000, 9000)];
    let p = video("evento", &v);
    let mut q = faz(&p, vec![quer(1, "foco"), quer(3, "foco")], vec![]);
    assert_eq!(q.ia.decisoes.len(), 2);
    // Desfez a primeira e trancou a segunda.
    q.ia.decisoes[0].estado = "desfeita".into();
    q.imagem.transicoes.remove(0);
    q.ia.decisoes[1].trancada = true;
    assert_eq!(podem(&q), ["2"]);
    let r = faz(&q, vec![quer(1, "movimento"), quer(2, "movimento"), quer(3, "movimento")], vec![]);
    assert_eq!(sairam(&r), [("3".to_string(), "foco".to_string()), ("2".to_string(), "movimento".to_string())]);
    // Pedir outra vez troca só as que a IA tinha posto.
    let r = faz(&r, vec![], vec![]);
    assert_eq!(sairam(&r), [("3".to_string(), "foco".to_string())]);
    // Uma que o Davi pôs à mão nunca sai.
    let mut p = p;
    p.imagem.transicoes = vec![Transicao { clip_id: "2".into(), codigo: "luz".into(), por: "davi".into(), ..Default::default() }];
    assert_eq!(sairam(&faz(&p, vec![quer(2, "foco")], vec![])), [("2".to_string(), "luz".to_string())]);
}

#[test]
fn o_que_falta_procura_se_primeiro_no_que_foi_filmado() {
    let p = video("tecnica", &[("a", 5000, 9000), ("b", 5000, 9000)]);
    let m = material(&p, &a());
    assert!(m.fora.iter().any(|x| x.id == "c40000"));
    let n = m.fora.iter().position(|x| x.id == "c40000").unwrap() as u32 + 1;
    let falta = |plano, desenho: &str, ambiente: &str| Pedida { corte: 1, plano, desenho: desenho.into(), ambiente: ambiente.into(), porque: "salta de um passo para outro".into() };
    let q = faz(&p, vec![], vec![falta(n, "título", "neve")]);
    let d = &q.ia.decisoes[0];
    let f = d.falta.as_ref().unwrap();
    assert_eq!((d.estado.as_str(), f.que.as_str(), f.clip_id.as_str()), ("proposta", "filmado", "1"));
    let t = f.trecho.as_ref().unwrap();
    assert_eq!((t.bruto_id.as_str(), t.inicio_ms, t.fim_ms), ("c", 48_500, 51_500), "3 s ao meio do plano");
    assert_eq!(clips_de_video(&q), clips_de_video(&p), "é uma proposta: o vídeo não mexe");
    assert_eq!(faz(&p, vec![], vec![falta(0, "Passo 2", "neve")]).ia.decisoes[0].falta.as_ref().unwrap().que, "desenho");
    assert_eq!(faz(&p, vec![], vec![falta(0, "", "neve")]).ia.decisoes[0].falta.as_ref().unwrap().que, "gerado");
    assert!(faz(&p, vec![], vec![falta(0, "", "")]).ia.decisoes.is_empty());
    assert!(faz(&Projecto { objectivo: Objectivo { codigo: "testemunho".into(), ..Default::default() }, ..p }, vec![], vec![falta(n, "", "")]).ia.decisoes.is_empty());
}

#[test]
fn o_movimento_so_vai_onde_a_imagem_ja_anda() {
    let p = video("evento", &[("a", 5000, 9000), ("b", 5000, 9000), ("c", 5000, 9000), ("d", 5000, 9000)]);
    let mut m = material(&p, &a());
    // «a» e «b» andam para baixo, «c» e «d» estão parados; do «d» não há cópia para medir.
    medir_o_movimento(&mut m, &|b, de, ate| {
        assert_eq!(ate - de, 350);
        match b { "a" | "b" => Some((0.0, 0.01)), "c" => Some((0.0, 0.0)), _ => None }
    });
    assert_eq!(m.cortes.iter().map(|c| c.anda).collect::<Vec<_>>(), [Some(Some(90.0)), Some(Some(90.0)), None]);
    m.cortes[1].anda = Some(None);
    let t = texto(&p, &m);
    assert!(t.contains("anda para baixo") && t.contains("a imagem está parada"));
    let q = aplicar(&p, &m, &Resposta { passagens: vec![quer(1, "movimento"), quer(2, "movimento"), quer(3, "movimento")], faltas: vec![], movimentos: vec![], velocidades: vec![] });
    assert_eq!(q.imagem.transicoes.iter().map(|t| (t.clip_id.as_str(), t.direcao)).collect::<Vec<_>>(), [("1", 90.0), ("3", 180.0)]);
}

#[test]
fn a_que_ele_tirou_em_efeitos_nao_volta() {
    let p = video("tecnica", &[("a", 5000, 9000), ("b", 5000, 9000)]);
    let mut q = faz(&p, vec![quer(1, "foco")], vec![]);
    q.imagem.transicoes.clear();
    assert!(podem(&q).is_empty());
    let r = faz(&q, vec![quer(1, "foco")], vec![]);
    assert!(sairam(&r).is_empty() && r.ia.decisoes[0].estado == "desfeita");
    // A que ele mudou lá fica como a pôs.
    let mut q = faz(&p, vec![quer(1, "foco")], vec![]);
    (q.imagem.transicoes[0].codigo, q.imagem.transicoes[0].por) = ("luz".into(), "davi".into());
    assert_eq!(sairam(&faz(&q, vec![quer(1, "foco")], vec![])), [("1".to_string(), "luz".to_string())]);
}

#[test]
fn um_projecto_sem_isto_grava_se_como_antes() {
    let v = serde_json::to_value(Decisao::default()).unwrap();
    assert!(["trocas", "antes", "passagem", "falta"].iter().all(|k| v.get(k).is_none()));
}

// ── A câmara que se mexe (`movimentos.rs`) ──

use crate::ia::movimentos::{Pedido as Mexer, Quanto};

fn mexer(plano: u32, tipo: &str, palavra: &str) -> Mexer {
    Mexer { plano, tipo: tipo.into(), quanto: Quanto::Normal, palavra: palavra.into(), porque: "vê-se melhor a cutícula".into() }
}
fn mexe(p: &Projecto, passagens: Vec<Escolhida>, movimentos: Vec<Mexer>) -> Projecto {
    aplicar(p, &material(p, &a()), &Resposta { passagens, faltas: vec![], movimentos, velocidades: vec![] })
}
fn mexem(p: &Projecto) -> Vec<(String, String)> {
    p.imagem.clips.iter().filter_map(|x| Some((x.clip_id.clone(), x.movimento.as_ref()?.tipo.clone()))).collect()
}
fn par(a: &str, b: &str) -> (String, String) {
    (a.into(), b.into())
}

#[test]
fn so_se_mexe_o_que_aguenta() {
    // 0 comprido; 1 curto demais; 2 é o quadro; 3 atravessa dois planos vistos.
    let mut p = video("tecnica", &[("a", 5000, 9000), ("b", 5000, 6200), ("c", 5000, 9000), ("d", 18_000, 22_000)]);
    p.ia.planos.iter_mut().find(|x| x.id == "c0").unwrap().papel = "quadro".into();
    let m = material(&p, &a());
    assert_eq!(m.planos.iter().map(|x| x.clip_id.as_str()).collect::<Vec<_>>(), ["0"]);
    let t = texto(&p, &m);
    assert!(t.contains("aguenta: aproximar, recuar\n"), "sem caminho não se acompanha, e o golpe não é deste objectivo: {t}");
    let q = mexe(&p, vec![], vec![mexer(1, "acompanhar", ""), mexer(1, "golpe", "x"), mexer(7, "aproximar", ""), mexer(1, "aproximar", "")]);
    assert_eq!(mexem(&q), [par("0", "aproximar")]);
    let x = q.imagem.clips[0].movimento.as_ref().unwrap();
    assert_eq!((x.inicio_ms, x.fim_ms, x.quanto, x.foco, x.por.as_str()), (0, 4000, 1.14, [0.5, 0.5], "ia"));
    assert_eq!((q.ia.decisoes[0].area.as_str(), q.ia.decisoes[0].fez.as_str()), ("movimento", "Vê-se melhor a cutícula."));
    crate::projecto::validar(&q).unwrap();
}

#[test]
fn nao_se_aproxima_mais_do_que_o_bruto_aguenta() {
    let mut p = video("tecnica", &[("a", 5000, 9000)]);
    // Deitado em Full HD, a encher um vídeo ao alto: já está ampliado, e não se propõe nada.
    p.brutos[0].media = Media { largura: Some(1920), altura: Some(1080), ..p.brutos[0].media.clone() };
    assert!(material(&p, &a()).planos.is_empty());
    // Ao alto em Full HD: até 1,15.
    p.brutos[0].media = Media { largura: Some(1080), altura: Some(1920), ..p.brutos[0].media.clone() };
    let q = mexe(&p, vec![], vec![Mexer { quanto: Quanto::Muito, ..mexer(1, "aproximar", "") }]);
    assert_eq!(q.imagem.clips[0].movimento.as_ref().unwrap().quanto, 1.15);
}

#[test]
fn o_golpe_cai_na_palavra() {
    let mut p = video("humor", &[("a", 5000, 9000), ("b", 5000, 9000)]);
    p.corte.transcricoes = vec![fala("a", &[(5400, "e ela partiu a unha.")]), fala("b", &[(8000, "outra vez.")])];
    let q = mexe(&p, vec![], vec![mexer(1, "golpe", "Partiu"), mexer(2, "golpe", "vez")]);
    let x = q.imagem.clips[0].movimento.as_ref().unwrap();
    assert_eq!((x.inicio_ms, x.fim_ms), (1200, 1500), "«partiu» começa aos 6,2 s do bruto");
    assert_eq!(mexem(&q).len(), 1, "«vez» acaba com o plano: não há tempo de se ver");
    assert!(mexem(&mexe(&p, vec![], vec![mexer(1, "golpe", "pincel")])).is_empty(), "uma palavra que ninguém disse");
}

#[test]
fn nunca_ao_pe_de_uma_transicao_nem_de_mais() {
    let v: Vec<(&str, i64, i64)> = (0..8).map(|i| (["a", "b", "c", "d"][i as usize % 4], 5000 + i / 4 * 20_000, 9000 + i / 4 * 20_000)).collect();
    let p = video("tecnica", &v);
    let q = mexe(&p, vec![quer(2, "foco")], (1..=8).map(|n| mexer(n, "aproximar", "")).collect());
    assert_eq!(sairam(&q), [par("2", "foco")]);
    // 32 s de técnica: três. O 1 e o 2 têm a transição numa ponta.
    assert_eq!(mexem(&q), [par("0", "aproximar"), par("3", "aproximar"), par("4", "aproximar")]);
    let mut t = p.clone();
    t.objectivo.codigo = "testemunho".into();
    let q = mexe(&t, vec![], (1..=8).map(|n| mexer(n, "aproximar", "")).collect());
    assert_eq!(q.imagem.clips.iter().filter_map(|x| x.movimento.as_ref()).map(|x| x.quanto).collect::<Vec<_>>(), [1.06]);
}

#[test]
fn os_movimentos_do_davi_ficam_e_os_da_ia_refazem_se() {
    let p = video("tecnica", &[("a", 5000, 9000), ("b", 5000, 9000), ("c", 5000, 9000)]);
    let q = mexe(&p, vec![], vec![mexer(1, "aproximar", "")]);
    assert_eq!(mexem(&mexe(&q, vec![], vec![mexer(2, "recuar", "")])), [par("1", "recuar")]);
    // Tirou-o por fora: a IA não volta a mexer nesse plano.
    let mut t = q.clone();
    t.imagem.clips[0].movimento = None;
    let r = mexe(&t, vec![], vec![mexer(1, "recuar", "")]);
    assert_eq!((mexem(&r), material(&t, &a()).planos.len()), (vec![par("1", "recuar")], 2), "o número 1 já é o plano seguinte");
    assert!(r.ia.decisoes.iter().any(|d| d.estado == "desfeita"));
    // Trancou-o, ou mudou-o: fica.
    let mut t = q.clone();
    t.ia.decisoes[0].trancada = true;
    assert_eq!(mexem(&mexe(&t, vec![], vec![])), mexem(&q));
    let mut t = q.clone();
    t.imagem.clips[0].movimento.as_mut().unwrap().por = "davi".into();
    assert_eq!(mexem(&mexe(&t, vec![], vec![])), mexem(&q));
}

// ── Abrandar e acelerar (`velocidades.rs`) ──

use crate::ia::velocidades::Pedido as Tempo;

/// O mesmo vídeo a 25, com os brutos filmados a 50 (ou a 25, os de `lentos`).
fn a_25(p: &mut Projecto, lentos: &[&str]) {
    p.destino.fps = 25.0;
    for b in &mut p.brutos {
        (b.media.fps_num, b.media.fps_den) = (Some(if lentos.contains(&b.id.as_str()) { 25 } else { 50 }), Some(1));
    }
}
fn tempo(plano: u32, tipo: &str, de: f64, ate: f64) -> Tempo {
    Tempo { plano, tipo: tipo.into(), de, ate, porque: "o gesto é rápido".into() }
}
fn com_tempo(p: &Projecto, passagens: Vec<Escolhida>, velocidades: Vec<Tempo>) -> Projecto {
    aplicar(p, &material(p, &a()), &Resposta { passagens, faltas: vec![], movimentos: vec![], velocidades })
}
fn tempos(p: &Projecto) -> Vec<(String, i64, i64, f64)> {
    p.imagem.clips.iter().filter_map(|x| x.velocidade.as_ref().map(|v| (x.clip_id.clone(), v.inicio_ms, v.fim_ms, v.quanto))).collect()
}

#[test]
fn so_abranda_com_imagens_e_sem_fala() {
    let mut p = video("tecnica", &[("a", 5000, 9000), ("b", 5000, 9000), ("c", 5000, 9000)]);
    a_25(&mut p, &["b"]);
    p.brutos[2].media.audio = Some(Default::default());
    p.corte.transcricoes = vec![fala("c", &[(6000, "olha aqui.")])];
    let t = texto(&p, &material(&p, &a()));
    let lista = &t[t.find("mexer no tempo").unwrap()..];
    assert!(lista.contains("aguenta: abrandar, acelerar") && lista.contains("aguenta: acelerar\n") && !lista.contains("\n3 |"), "{lista}");
    let q = com_tempo(&p, vec![], vec![tempo(2, "abrandar", 0.0, 1.0), tempo(1, "abrandar", 1.0, 9.0)]);
    assert_eq!(tempos(&q), [("0".to_string(), 1000, 3000, 0.5)], "um gesto abrandado não passa de 2 s");
    assert_eq!(clips_de_video(&q), clips_de_video(&p), "o plano dura o mesmo");
    assert_eq!((q.ia.decisoes[0].area.as_str(), q.ia.decisoes[0].titulo.as_str()), ("velocidade", "Abranda o gesto"));
    crate::projecto::validar(&q).unwrap();
    // Curto demais, ou num objectivo em que nunca se mexe.
    assert!(tempos(&com_tempo(&p, vec![], vec![tempo(1, "abrandar", 1.0, 1.3), tempo(1, "acelerar", 0.0, 1.0)])).is_empty());
    p.objectivo.codigo = "aviso".into();
    assert!(material(&p, &a()).planos_do_tempo.is_empty());
}

#[test]
fn acelerar_precisa_de_imagem_que_sobre() {
    // O 0 tem 11 s a mais até à cena seguinte; o 1 acaba com a cena.
    let mut p = video("tecnica", &[("a", 5000, 9000), ("b", 16_000, 20_000), ("c", 5000, 9000)]);
    a_25(&mut p, &[]);
    let quer_as = || vec![tempo(1, "acelerar", 0.0, 3.0), tempo(2, "acelerar", 0.0, 3.0)];
    assert_eq!(tempos(&com_tempo(&p, vec![], quer_as())), [("0".to_string(), 0, 3000, 2.0)]);
    // Com uma transição à saída, essa imagem é dela.
    let q = com_tempo(&p, vec![quer(1, "foco")], quer_as());
    assert_eq!((sairam(&q).len(), tempos(&q).len()), (1, 0));
}

#[test]
fn o_fim_do_resultado_e_o_que_o_davi_fez_ficam() {
    let mut p = video("tecnica", &[("a", 45_000, 49_000), ("b", 5000, 9000)]);
    a_25(&mut p, &[]);
    assert_eq!(tempos(&com_tempo(&p, vec![], vec![tempo(1, "abrandar", 2.5, 4.0)])), [("0".to_string(), 2500, 3500, 0.5)]);
    let q = com_tempo(&p, vec![], vec![tempo(2, "abrandar", 1.0, 2.0)]);
    assert!(tempos(&com_tempo(&q, vec![], vec![])).is_empty(), "pedir outra vez refaz as da IA");
    let mut t = q.clone();
    t.ia.decisoes[0].trancada = true;
    assert_eq!(tempos(&com_tempo(&t, vec![], vec![])), tempos(&q));
    let mut t = q.clone();
    t.imagem.clips[0].velocidade = None;
    assert_eq!(material(&t, &a()).planos_do_tempo.len(), 1, "o que ele tirou em Efeitos não volta");
}
