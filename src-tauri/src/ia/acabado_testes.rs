use std::collections::BTreeSet;

use super::super::montar::testes::com;
use super::super::pedir::testes::assentar;
use super::super::publicidade;
use super::*;
use crate::projecto::ia::PlanoVisto;
use crate::projecto::{novo, Bruto, Media, Original};

fn a() -> Afinacao {
    Afinacao::default()
}

/// `n` ficheiros sem fala, um plano de 10 s cada, com a melhor imagem aos 6 s.
pub(in crate::ia) fn material(n: usize) -> Projecto {
    let mut p = novo("Colecção nova", None);
    p.objectivo.codigo = "produto".into();
    for k in 0..n {
        let id = format!("b{k}");
        p.brutos.push(Bruto {
            id: id.clone(), nome: format!("C{k:04}.MP4"), original: Original { caminho: format!("/{id}"), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
            comprimido: None, media: Media { duracao_ms: 10_000, ..Default::default() }, claquete: None, ruido_da_sala: None,
        });
        p.corte.transcricoes.push(serde_json::from_value(serde_json::json!({ "bruto_id": id, "motor": "scribe", "palavras": [] })).unwrap());
        p.ia.planos.push(PlanoVisto { id: id.clone(), bruto_id: id, inicio_ms: 0, fim_ms: 10_000, papel: "produto".into(), descricao: format!("Frasco {k} na mesa"), melhor_ms: vec![6000], ..Default::default() });
    }
    p
}
/// Montado como num clique, com `ordem` na linha do tempo.
pub(in crate::ia) fn montada(p: &Projecto, ordem: &[u32], frases: &[(u32, &str)]) -> Projecto {
    let v = montar::pedacos(p, &a());
    let mut m = Montagem { ordem: ordem.to_vec(), frases: frases.iter().map(|(n, t)| montar::FrasePedida { pedaco: *n, texto: (*t).into() }).collect(), ..Default::default() };
    montar::pela_melhor_imagem(&v, &mut m);
    publicidade::acertar(p, &v, &mut m, &BTreeSet::new());
    assentar(com(p, montar::aplicar(p, &v, &m, true).unwrap()), &[])
}
fn brutos(p: &Projecto) -> Vec<String> {
    clips_de_video(p).into_iter().map(|c| c.bruto_id).collect()
}
fn dura(p: &Projecto) -> i64 {
    clips_de_video(p).iter().map(Clip::duracao_ms).sum()
}
/// A resposta de quem não viu nada de mal, com o que `f` mudar.
fn resposta(planos: &[NoVideo], f: impl Fn(usize, &[u32], &mut Olhado)) -> Resposta {
    let mut n = 1;
    let mut v = Vec::new();
    for (k, x) in planos.iter().enumerate() {
        let dele: Vec<u32> = (n..n + x.imagens.len() as u32).collect();
        n += x.imagens.len() as u32;
        let mut o = Olhado { plano: k as u32 + 1, ..Default::default() };
        f(k, &dele, &mut o);
        v.push(o);
    }
    Resposta { planos: v }
}
/// O que a IA viu, com defeitos em tudo o que se vê do plano `k`.
fn visto(p: &Projecto, f: impl Fn(usize, &[u32], &mut Olhado)) -> Vec<Defeito> {
    let v = planos(p, &[]).unwrap();
    let (d, por_ver) = defeitos(&v, &resposta(&v, f));
    assert!(por_ver.is_empty());
    d
}
fn tudo_com_maos(qual: usize) -> impl Fn(usize, &[u32], &mut Olhado) {
    move |k, n, o| {
        if k == qual {
            (o.maos, o.o_que) = (n.to_vec(), "Uma mão roda o frasco.".into());
        }
    }
}
/// Corrige e acerta a linha do tempo, como faz o ecrã.
fn corrigida(p: &Projecto, d: &[Defeito]) -> (Projecto, Corrigido) {
    let r = corrigir(p, d, &a());
    let q = r.projecto.clone().expect("nada se corrigiu");
    let novas = q.ia.decisoes.iter().filter(|x| !p.ia.decisoes.iter().any(|y| y.id == x.id)).flat_map(|x| x.sugestao_ids.clone()).collect::<Vec<_>>();
    (assentar(q, &novas), r)
}
/// O botão «Desfazer» de uma escolha (`trocar`, em `src/ecras/ia/decisoes.ts`).
fn desfeita(p: &Projecto, titulo: &str) -> Projecto {
    let mut q = p.clone();
    let d = q.ia.decisoes.iter_mut().find(|d| d.titulo.starts_with(titulo)).unwrap();
    d.estado = "desfeita".into();
    let ids = d.sugestao_ids.clone();
    for s in q.corte.sugestoes.iter_mut().filter(|s| ids.contains(&s.id)) {
        s.estado = if s.estado == EstadoSugestao::Aceite { EstadoSugestao::Recusada } else { EstadoSugestao::Aceite };
    }
    assentar(q, &ids)
}

#[test]
fn cada_plano_leva_imagens_das_pontas_e_do_meio_e_cabe_num_pedido() {
    let p = montada(&material(8), &[1, 2, 3, 4, 5, 6], &[]);
    let v = planos(&p, &[]).unwrap();
    assert_eq!(v.len(), 6);
    for x in &v {
        let (de, ate) = (x.inicio_ms, x.fim_ms());
        assert_eq!((x.imagens.len(), x.imagens[0], *x.imagens.last().unwrap()), (3, de + 70, ate - 90));
        assert!(x.imagens.iter().all(|&t| (x.clip.entrada_ms..x.clip.saida_ms).contains(&x.no_bruto(t))));
    }
    // A confirmar só um, os outros levam uma imagem, para se ver se o novo repete algum.
    let so = planos(&p, &[v[2].clip.id.clone()]).unwrap();
    assert_eq!(so.iter().map(|x| (x.imagens.len(), x.responde)).collect::<Vec<_>>(), [(1, false), (1, false), (3, true), (1, false), (1, false), (1, false)]);
    // Trinta planos continuam a caber nas 60 imagens do Hub.
    let mut muitos = p.clone();
    let c = muitos.linha_do_tempo.faixas[0].clips[0].clone();
    muitos.linha_do_tempo.faixas[0].clips = (0..30).map(|k| Clip { id: format!("c{k}"), entrada_ms: 0, saida_ms: 1000, ..c.clone() }).collect();
    let v = planos(&muitos, &[]).unwrap();
    assert!(imagens(&v).len() + SOLTAS_NO_MAXIMO <= 60 && v.iter().all(|x| !x.imagens.is_empty()));
    muitos.linha_do_tempo.faixas[0].clips.clear();
    assert!(planos(&muitos, &[]).is_err());
}

#[test]
fn um_video_limpo_nao_tem_defeitos_nem_correccoes() {
    let p = montada(&material(8), &[1, 2, 3, 4, 5, 6], &[]);
    let d = visto(&p, |_, _, _| ());
    assert!(d.is_empty());
    let r = corrigir(&p, &d, &a());
    assert!(r.projecto.is_none() && r.feito.is_empty());
}

#[test]
fn sem_resposta_que_se_aproveite_o_plano_fica_por_ver() {
    let p = montada(&material(8), &[1, 2, 3, 4, 5, 6], &[]);
    let v = planos(&p, &[]).unwrap();
    // Calou-se sobre um; e de outro falou de uma imagem que não é dele.
    let mut r = resposta(&v, |k, _, o| if k == 3 { o.maos = vec![1] });
    r.planos.remove(1);
    let (d, por_ver) = defeitos(&v, &r);
    assert_eq!((d.len(), por_ver), (0, vec![v[1].clip.id.clone(), v[3].clip.id.clone()]));
    // A confirmar um só, os que já se tinham visto não contam.
    let so = planos(&p, &[v[2].clip.id.clone()]).unwrap();
    let (d, por_ver) = defeitos(&so, &Resposta { planos: vec![Olhado { plano: 3, ..Default::default() }] });
    assert_eq!((d.len(), por_ver.len()), (0, 0));
    assert_eq!(defeitos(&so, &Resposta::default()).1, [v[2].clip.id.clone()]);
}

#[test]
fn uma_mao_num_plano_troca_o_pela_melhor_reserva_no_mesmo_sitio() {
    let p = montada(&material(8), &[1, 2, 3, 4, 5, 6], &[]);
    let antes = clips_de_video(&p);
    let d = visto(&p, tudo_com_maos(2));
    assert_eq!((d.len(), d[0].tipo.as_str(), d[0].o_que.as_str()), (1, "maos", "Uma mão roda o frasco"));
    assert_eq!((d[0].aos_ms, d[0].clip_id.as_str()), (antes[0].duracao_ms() + antes[1].duracao_ms() + 70, antes[2].id.as_str()));
    assert_eq!((d[0].trecho.inicio_ms, d[0].trecho.fim_ms), (antes[2].entrada_ms, antes[2].saida_ms));

    let (q, r) = corrigida(&p, &d);
    assert_eq!((r.defeitos[0].estado.as_str(), r.feito.as_slice()), ("corrigido", &["Troquei um plano em que se viam mãos".to_string()][..]));
    let depois = clips_de_video(&q);
    let nomes = brutos(&q);
    assert_eq!((nomes.len(), &nomes[..2], &nomes[3..]), (6, &brutos(&p)[..2], &brutos(&p)[3..]), "só mudou aquele");
    assert!(!brutos(&p).contains(&nomes[2]), "entrou um que não estava no vídeo: {nomes:?}");
    assert_eq!(depois[2].duracao_ms(), antes[2].duracao_ms(), "com a mesma duração");
    assert!((depois[2].entrada_ms..depois[2].saida_ms).contains(&6000), "à volta da melhor imagem dele");
    // Os outros continuam a ser os mesmos clips: a luz, a cor e a câmara deles não se perdem.
    assert!([0, 1, 3, 4, 5].iter().all(|&k| depois[k].id == antes[k].id) && depois[2].id != antes[2].id);
    // O que se viu mal fica marcado, para não voltar.
    let mau = q.ia.planos.iter().find(|x| x.bruto_id == antes[2].bruto_id).unwrap();
    assert!(mau.fraco.iter().any(|t| t.inicio_ms <= antes[2].entrada_ms && t.fim_ms >= antes[2].saida_ms) && mau.melhor_ms.is_empty());

    // «Desfazer» na escolha repõe o plano, no sítio dele, e tira o outro.
    let voltou = desfeita(&q, "Troquei");
    assert_eq!(brutos(&voltou), brutos(&p));
    assert_eq!(dura(&voltou), dura(&p));
}

#[test]
fn so_uma_parte_ma_encurta_se_e_nao_se_troca() {
    let mut p = material(8);
    p.ia.planos[0].melhor_ms = vec![];
    let mut p = montada(&p, &[1, 2, 3, 4], &[]);
    // Um plano com 3 s, para haver o que tirar.
    let k = clips_de_video(&p).iter().position(|c| c.duracao_ms() >= 2800).expect("há um plano comprido");
    let antes = clips_de_video(&p)[k].clone();
    let d = visto(&p, |j, n, o| if j == k { o.desfocado = vec![n[2]] });
    let meio = (antes.saida_ms - antes.entrada_ms - 160) * 3 / 4 + 70;
    assert!((d[0].trecho.inicio_ms - antes.entrada_ms - meio).abs() <= 2 && d[0].trecho.fim_ms == antes.saida_ms, "{:?}", d[0]);
    let (q, r) = corrigida(&p, &d);
    assert_eq!(r.feito, ["Encurtei um plano desfocado"]);
    let depois = clips_de_video(&q)[k].clone();
    assert_eq!((depois.id.as_str(), depois.entrada_ms), (antes.id.as_str(), antes.entrada_ms));
    assert!(depois.saida_ms <= d[0].trecho.inicio_ms + 20, "{depois:?}");
    assert_eq!(brutos(&desfeita(&q, "Encurtei")), brutos(&p));

    // Uma imagem de outro plano encostada ao corte: tira-se só ela.
    let v = planos(&p, &[]).unwrap();
    let mut com = v.clone();
    com_soltas(&mut com, &[v[k].inicio_ms + 40]);
    let (d, _) = defeitos(&com, &resposta(&com, |j, n, o| if j == k { o.corte_errado = vec![n[0]] }));
    assert_eq!((d[0].tipo.as_str(), d[0].trecho.inicio_ms, d[0].trecho.fim_ms), ("plano_errado", antes.entrada_ms, antes.entrada_ms + 120));
    let (q, _) = corrigida(&p, &d);
    assert_eq!(clips_de_video(&q)[k].entrada_ms, antes.entrada_ms + 120);
    // E num plano editado à mão, não se mexe.
    p.linha_do_tempo.editada_a_mao = true;
    assert!(corrigir(&p, &d, &a()).projecto.is_none());
}

#[test]
fn sem_reserva_boa_o_defeito_fica_por_decidir() {
    // Todos os que há já estão no vídeo.
    let p = montada(&material(4), &[1, 2, 3, 4], &[]);
    let r = corrigir(&p, &visto(&p, tudo_com_maos(1)), &a());
    // Do mesmo ficheiro ainda há outra parte, que não se viu mal.
    let q = assentar(r.projecto.clone().unwrap(), &[]);
    assert_eq!(brutos(&q), brutos(&p));
    let (antes, depois) = (clips_de_video(&p)[1].clone(), clips_de_video(&q)[1].clone());
    assert_eq!(em_comum((antes.entrada_ms, antes.saida_ms), (depois.entrada_ms, depois.saida_ms)), 0);
    // Se nem isso há, não se tira o plano sem ter outro para o lugar.
    let mut sem = p.clone();
    sem.ia.planos.iter_mut().for_each(|x| x.fraco = vec![Trecho { inicio_ms: 0, fim_ms: 10_000 }]);
    let r = corrigir(&sem, &visto(&sem, tudo_com_maos(1)), &a());
    assert!(r.projecto.is_none() && r.defeitos[0].estado.is_empty());
    // Nem se põe um plano com outro papel, ou em que se fale.
    let mut outros = montada(&material(5), &[1, 2, 3, 4], &[]);
    let usados = brutos(&outros);
    outros.ia.planos.iter_mut().for_each(|x| if usados.contains(&x.bruto_id) { x.fraco = vec![Trecho { inicio_ms: 0, fim_ms: 10_000 }] } else { x.papel = "bastidores".into() });
    assert!(corrigir(&outros, &visto(&outros, tudo_com_maos(1)), &a()).projecto.is_none());
}

#[test]
fn no_que_e_do_davi_nao_se_mexe() {
    let p = montada(&material(8), &[1, 2, 3, 4, 5, 6], &[]);
    let d = visto(&p, tudo_com_maos(2));
    let c = clips_de_video(&p)[2].clone();
    let fica = |q: &Projecto| {
        let r = corrigir(q, &d, &a());
        assert!(r.projecto.is_none() && r.defeitos[0].estado.is_empty(), "{:?}", r.feito);
    };
    // Trancou a escolha que aparou este plano.
    let mut q = p.clone();
    let corte = q.corte.sugestoes.iter().find(|s| s.bruto_id == c.bruto_id && s.estado == EstadoSugestao::Aceite).unwrap().id.clone();
    q.ia.decisoes.iter_mut().filter(|x| x.sugestao_ids.contains(&corte)).for_each(|x| x.trancada = true);
    fica(&q);
    // Escolheu a câmara, ou parou-o.
    let imagem = |v: serde_json::Value| {
        let mut q = p.clone();
        q.imagem.clips.retain(|i| i.clip_id != c.id);
        q.imagem.clips.push(serde_json::from_value(v).unwrap());
        q
    };
    fica(&imagem(serde_json::json!({ "clip_id": c.id, "parada": true })));
    fica(&imagem(serde_json::json!({ "clip_id": c.id, "movimento": { "codigo": "aproximar", "por": "davi" } })));
    fica(&imagem(serde_json::json!({ "clip_id": c.id, "recorte": { "centro": [0.8, 0.5], "bruto_id": c.bruto_id, "por": "davi" } })));
    // O que a IA pôs não o impede.
    assert!(corrigir(&imagem(serde_json::json!({ "clip_id": c.id, "movimento": { "codigo": "aproximar", "por": "ia" } })), &d, &a()).projecto.is_some());
    // Alguém fala neste plano: a voz ia com ele.
    let mut q = p.clone();
    q.corte.transcricoes.iter_mut().find(|t| t.bruto_id == c.bruto_id).unwrap().palavras =
        (0..4).map(|k| crate::projecto::Palavra { texto: "gel".into(), inicio_ms: c.entrada_ms + 100 + k * 300, fim_ms: c.entrada_ms + 350 + k * 300, confianca: None }).collect();
    fica(&q);
    // Voltou a pôr este plano depois de a IA o tirar.
    let mut q = p.clone();
    q.corte.sugestoes.push(crate::projecto::Sugestao { id: "davi".into(), bruto_id: c.bruto_id.clone(), tipo: crate::projecto::TipoSugestao::Plano, inicio_ms: c.entrada_ms, fim_ms: c.saida_ms, estado: EstadoSugestao::Recusada, motivo: String::new() });
    fica(&q);
}

#[test]
fn a_frase_que_tapa_o_produto_sai_e_a_do_davi_fica() {
    let mut p = montada(&material(8), &[1, 2, 3, 4, 5, 6], &[(3, "Brilho que dura")]);
    let c = clips_de_video(&p)[2].clone();
    assert_eq!(p.ia.frases.len(), 1);
    let peca = |por: &str| -> crate::projecto::PecaDoMotion {
        serde_json::from_value(serde_json::json!({ "id": "f1", "tipo": "frase", "bruto_id": c.bruto_id, "no_bruto_ms": c.entrada_ms, "por": por, "ligado": true, "texto": "Brilho que *dura*", "inicio_ms": 0, "duracao_ms": 1500 })).unwrap()
    };
    p.motion.pecas = vec![peca("ia")];
    assert_eq!(planos(&p, &[]).unwrap()[2].frases, ["Brilho que dura"]);
    let d = visto(&p, |k, n, o| if k == 2 { o.frase_mal = n[..2].to_vec() });
    assert_eq!(d[0].tipo, "frase");
    let r = corrigir(&p, &d, &a());
    let q = r.projecto.unwrap();
    assert!(q.motion.pecas.is_empty() && q.ia.frases.is_empty(), "e não volta a propor-se");
    assert_eq!((r.defeitos[0].estado.as_str(), brutos(&q)), ("corrigido", brutos(&p)));
    p.motion.pecas = vec![peca("davi")];
    let r = corrigir(&p, &d, &a());
    assert!(r.projecto.is_none() && r.defeitos[0].estado.is_empty());
    // E um plano com uma frase dele não se troca: ela ia com o plano.
    assert!(corrigir(&p, &visto(&p, tudo_com_maos(2)), &a()).projecto.is_none());
}

#[test]
fn a_frase_vai_com_a_troca_mas_o_nome_de_um_produto_so_se_se_ler() {
    let mut p = montada(&material(8), &[1, 2, 3, 4, 5, 6], &[(3, "Brilho que dura")]);
    let d = visto(&p, tudo_com_maos(2));
    let (q, _) = corrigida(&p, &d);
    let novo = clips_de_video(&q)[2].clone();
    assert_eq!((q.ia.frases.len(), q.ia.frases[0].bruto_id.as_str(), q.ia.frases[0].titulo.as_str()), (1, novo.bruto_id.as_str(), "Brilho que dura"));
    assert!(da_frase(&q.ia.frases[0], &novo));
    // O nome lido no rótulo do plano que saiu não se põe por cima de outro produto.
    (p.ia.frases[0].titulo, p.ia.frases[0].lido) = ("Linha Rosa · Gel Cristal".into(), "Linha Rosa · Gel Cristal".into());
    assert!(corrigida(&p, &d).0.ia.frases.is_empty());
    // A não ser que se leia lá também.
    p.ia.planos.iter_mut().for_each(|x| x.descricao = "Frasco da linha rosa, gel cristal, na mesa".into());
    assert_eq!(corrigida(&p, &d).0.ia.frases.len(), 1);
}

#[test]
fn dos_que_se_repetem_troca_se_um_e_nao_por_outro_igual() {
    // O 7 já tinha saído por mostrar o mesmo que o 2; o 8 nunca se usou.
    let p = material(8);
    let v = montar::pedacos(&p, &a());
    let cena = |n: &[u32]| montar::Cena { pedacos: n.to_vec(), distancia: "inteiro".into() };
    let mut m = Montagem { ordem: vec![1, 2, 3, 4, 7], cenas: vec![cena(&[1]), cena(&[2, 7]), cena(&[3]), cena(&[4])], ..Default::default() };
    publicidade::acertar(&p, &v, &mut m, &BTreeSet::new());
    let p = assentar(com(&p, montar::aplicar(&p, &v, &m, true).unwrap()), &[]);
    assert!(p.ia.decisoes.iter().any(|d| d.saiu == "repete" && p.corte.sugestoes.iter().any(|s| s.bruto_id == "b6" && d.sugestao_ids.contains(&s.id))));
    assert_eq!(brutos(&p), ["b0", "b1", "b2", "b3"]);
    // Diz o mesmo dos dois lados: é um defeito só, no segundo.
    let d = visto(&p, |k, _, o| o.repete = [0, 3, 2, 0][k]);
    assert_eq!(d.iter().map(|x| (x.tipo.as_str(), x.trecho.bruto_id.as_str())).collect::<Vec<_>>(), [("repetido", "b2")]);
    let (q, _) = corrigida(&p, &d);
    let ficou = brutos(&q);
    assert!(!ficou.contains(&"b2".into()) && !ficou.contains(&"b6".into()) && ficou.len() == 4, "{ficou:?}");
    // O que fecha o vídeo fica, e sai o do meio que se lhe parece; o que o abre é que nunca sai por isso.
    let sai = |repete: [u32; 4]| visto(&p, |k, _, o| o.repete = repete[k])[0].trecho.bruto_id.clone();
    assert_eq!((sai([0, 0, 0, 2]), sai([0, 0, 0, 1])), ("b1".to_string(), "b3".to_string()));
}

#[test]
fn varios_defeitos_corrigem_se_de_uma_vez_e_cada_reserva_so_entra_uma_vez() {
    let p = montada(&material(8), &[1, 2, 3, 4, 5, 6], &[]);
    let d = visto(&p, |k, n, o| if k == 1 || k == 4 { o.maos = n.to_vec() });
    let (q, r) = corrigida(&p, &d);
    assert_eq!(r.feito.len(), 2);
    let nomes = brutos(&q);
    assert_eq!(nomes.iter().collect::<BTreeSet<_>>().len(), 6, "{nomes:?}");
    assert_eq!(dura(&q), dura(&p));
    // Montar outra vez parte do que se aprendeu: o que se viu mal não volta.
    let solto = montar::sem_o_que_a_ia_pode_refazer(&q, &a());
    let maus: Vec<String> = [1, 4].iter().map(|&k| brutos(&p)[k].clone()).collect();
    assert!(montar::pedacos(&solto, &a()).iter().filter(|x| maus.contains(&x.bruto_id)).all(|x| x.melhores().is_empty()));
}

#[test]
fn quando_nada_presta_entra_so_o_menos_mau() {
    let mut p = material(4);
    for k in [0, 2] {
        p.ia.planos[k].fraco = vec![Trecho { inicio_ms: 4000, fim_ms: 10_000 }];
    }
    let v = montar::pedacos(&p, &a());
    // Os dois com uma parte fraca partem-se: um pedaço de cada ficheiro.
    let de = |b: &str| v.iter().position(|x| x.bruto_id == b).unwrap() as u32 + 1;
    let tres = [de("b0"), de("b1"), de("b2")];
    let m = Montagem { ordem: tres.to_vec(), frases: vec![montar::FrasePedida { pedaco: tres[0], texto: "Olá".into() }], ..Default::default() };
    let g = conferir::grupos(&p, &v, &m);
    let olhados = g[0].planos.iter().map(|(i, _)| conferir::Olhado { plano: *i as u32 + 1, porque: "Mãos a pôr o frasco.".into(), ..Default::default() }).collect();
    let r = [Some(conferir::Resposta { planos: olhados })];
    assert!(conferir::aplicar(&v, &m, &g, &r, true).is_none(), "vistos de perto, não serve nenhum");
    let (so, x) = menos_mau(&v, &m, &g, &r).unwrap();
    assert_eq!((so.ordem.as_slice(), so.frases.len(), x.trecho.bruto_id.as_str(), x.o_que.as_str()), (&tres[1..2], 0, "b1", "Mãos a pôr o frasco"));
    assert_eq!(so.fora[0].pedacos, [tres[0], tres[2]]);
    assert_eq!(brutos(&assentar(com(&p, montar::aplicar(&p, &v, &so, true).unwrap()), &[])), ["b1"]);
    assert!(menos_mau(&v, &m, &g, &[None]).is_none(), "sem resposta não se escolhe");
}

/// Por cima de quem fala, o que está mal é a imagem de cima; a frase continua a ser do plano.
#[test]
fn o_defeito_diz_que_imagem_se_via() {
    let mut p = montada(&material(8), &[1, 2, 3, 4], &[]);
    let c = &mut p.linha_do_tempo.faixas[0].clips[1];
    c.por_cima = Some(crate::projecto::PorCima { bruto_id: "b7".into(), inicio_ms: 2000, ..Default::default() });
    let (c, v) = (c.clone(), planos(&p, &[]).unwrap());
    let (d, _) = defeitos(&v, &resposta(&v, |k, n, o| if k == 1 { (o.maos, o.frase_mal) = (n.to_vec(), n.to_vec()) } else if k == 3 { o.repete = 2 }));
    let maos = d.iter().find(|d| d.tipo == "maos").unwrap();
    assert_eq!((maos.trecho.bruto_id.as_str(), maos.trecho.inicio_ms), (c.bruto_id.as_str(), c.entrada_ms));
    assert_eq!(maos.imagem, Some(TrechoDoBruto { bruto_id: "b7".into(), inicio_ms: 2000, fim_ms: 2000 + c.duracao_ms() }));
    assert_eq!(d.iter().find(|d| d.tipo == "frase").unwrap().imagem, None);
    let r = d.iter().find(|d| d.tipo == "repetido").unwrap();
    assert!(r.outro.as_ref().is_some_and(|x| x.bruto_id == "b7") || r.imagem.as_ref().is_some_and(|x| x.bruto_id == "b7"), "{r:?}");
}

#[test]
fn ver_o_video_custa_uns_centimos() {
    let p = montada(&material(8), &[1, 2, 3, 4, 5, 6, 7], &[]);
    let (uma, com_volta) = (custo(&p, &[], false), custo(&p, &[], true));
    assert!((0.05..0.10).contains(&uma) && (0.08..0.15).contains(&com_volta), "{uma} {com_volta}");
    // Só um que mudou: os outros vão com uma imagem cada, para se comparar.
    let so = custo(&p, &[p.linha_do_tempo.faixas[0].clips[2].id.clone()], false);
    assert!(so < 0.7 * uma, "{so} {uma}");
    // Antes de haver montagem, a conta não fica longe da de depois.
    let antes = custo(&material(8), &[], true);
    assert!((antes - com_volta).abs() < 0.02, "{antes} {com_volta}");
}

/// Uma imagem de outro plano, solta num corte, dura 40 ms: só se vê a medir o vídeo todo.
#[test]
fn uma_imagem_solta_num_corte_encontra_se_no_video_que_saiu() {
    let pasta = std::env::temp_dir().join(format!("hn-acabado-{}", novo_id()));
    std::fs::create_dir_all(&pasta).unwrap();
    let video = pasta.join("v.mp4");
    // Três planos de 1 s; entre o segundo e o terceiro, uma imagem branca. E outra branca a meio do primeiro, longe de qualquer corte.
    let filtro = "color=c=0x303030:s=180x320:r=25:d=0.48[a];color=c=white:s=180x320:r=25:d=0.04[s];color=c=0x303030:s=180x320:r=25:d=0.48[b];color=c=0x808080:s=180x320:r=25:d=1[c];color=c=white:s=180x320:r=25:d=0.04[t];color=c=0x505050:s=180x320:r=25:d=0.96[d];[a][s][b][c][t][d]concat=n=6:v=1:a=0[v]";
    let ok = std::process::Command::new("ffmpeg").args(["-v", "error", "-y", "-filter_complex", filtro, "-map", "[v]", "-pix_fmt", "yuv420p"]).arg(&video).status();
    if !ok.is_ok_and(|s| s.success()) {
        eprintln!("ffmpeg indisponível: teste ignorado");
        return;
    }
    let m = medir::medir(&video, 0, &std::sync::atomic::AtomicBool::new(false), &|_| ()).unwrap();
    std::fs::remove_dir_all(&pasta).unwrap();
    let mut p = montada(&material(3), &[1, 2, 3], &[]);
    p.linha_do_tempo.faixas[0].clips.iter_mut().for_each(|c| (c.entrada_ms, c.saida_ms) = (5000, 6000));
    let mut v = planos(&p, &[]).unwrap();
    let s = soltas(&m, &p, &v);
    assert!(s.iter().any(|&t| (480..=525).contains(&t)), "a do meio do plano: {s:?} {:?}", m.cortes_ms);
    assert!(s.iter().any(|&t| (2000..2040).contains(&t)), "a do corte: {s:?} {:?}", m.cortes_ms);
    assert!(!s.iter().any(|&t| (900..1100).contains(&t)), "um corte limpo não é suspeito: {s:?}");
    com_soltas(&mut v, &s);
    assert!(v[2].imagens.iter().any(|&t| (2000..2040).contains(&t)));
    // Com uma passagem nesse corte, o salto é dela.
    p.imagem.transicoes.push(serde_json::from_value(serde_json::json!({ "clip_id": v[2].clip.id, "codigo": "clarao", "duracao_ms": 200 })).unwrap());
    assert!(!soltas(&m, &p, &v).iter().any(|&t| (1900..2200).contains(&t)));
}

/// Mede uma peça a sério, sem gastar: `HN_PECA=projecto.json HN_VIDEO=video.mp4 cargo test ver_uma_peca -- --ignored --nocapture`
#[test]
#[ignore]
fn ver_uma_peca() {
    let p: Projecto = serde_json::from_str(&std::fs::read_to_string(std::env::var("HN_PECA").unwrap()).unwrap()).unwrap();
    let mut v = planos(&p, &[]).unwrap();
    let t = std::time::Instant::now();
    let m = medir::medir(std::path::Path::new(&std::env::var("HN_VIDEO").unwrap()), 0, &std::sync::atomic::AtomicBool::new(false), &|_| ()).unwrap();
    let s = soltas(&m, &p, &v);
    println!("{} planos, {} imagens, {:.1} s a medir, cortes {:?}, soltas {s:?}", v.len(), imagens(&v).len(), t.elapsed().as_secs_f64(), m.cortes_ms);
    com_soltas(&mut v, &s);
    println!("{:?}", imagens(&v));
    println!("ver: {:.3} $; ver e confirmar: {:.3} $", custo(&p, &[], false), custo(&p, &[], true));
    for c in conteudo(&v, &imagens(&v).iter().map(|&ms| Fotograma { ms, jpeg: vec![0], largura: 1, altura: 1 }).collect::<Vec<_>>()).iter().take(4) {
        println!("{}", serde_json::to_string(c).unwrap());
    }
}

/// O recorte que abre o vídeo está por cima de um bocado do segundo plano.
fn com_abertura(p: &Projecto) -> Projecto {
    let mut q = p.clone();
    let c = clips_de_video(p)[1].clone();
    let abre = crate::projecto::ia::PlanoQueAbre {
        clip_id: "abre".into(),
        trecho: TrechoDoBruto { bruto_id: c.bruto_id, inicio_ms: c.entrada_ms, fim_ms: c.entrada_ms + 1500 },
        movimento: crate::projecto::Movimento { tipo: "abrir".into(), por: "montagem".into(), ..Default::default() },
        ..Default::default()
    };
    q.ia.decisoes.push(Decisao { id: "abre-1".into(), area: "corte".into(), estado: "feita".into(), abre: Some(abre), ..Default::default() });
    assentar(q, &[])
}

#[test]
fn o_recorte_que_abre_nao_esta_cortado_nem_se_repete_e_se_esta_mal_sai() {
    let sem = montada(&material(8), &[1, 2, 3, 4, 5, 6], &[]);
    let p = com_abertura(&sem);
    assert_eq!((clips_de_video(&p)[0].id.as_str(), clips_de_video(&p).len()), ("abre", 7));
    let v = planos(&p, &[]).unwrap();
    assert!(v[0].abre && !v[1..].iter().any(|x| x.abre));
    let d = visto(&p, |k, n, o| match k {
        0 => (o.cortado, o.repete) = (n.to_vec(), 3),
        2 => o.repete = 1,
        _ => (),
    });
    assert!(d.is_empty(), "é de propósito: {d:?}");
    // Desfocado, sai: o vídeo fica como era, e o plano de onde saiu não perde nada.
    let desfocado = |k: usize, n: &[u32], o: &mut Olhado| if k == 0 { o.desfocado = n.to_vec() };
    let d = visto(&p, desfocado);
    let (q, r) = corrigida(&p, &d);
    let como = |p: &Projecto| clips_de_video(p).into_iter().map(|c| (c.bruto_id, c.entrada_ms, c.saida_ms)).collect::<Vec<_>>();
    assert_eq!(como(&q), como(&sem));
    assert_eq!((r.feito.as_slice(), r.defeitos[0].estado.as_str()), (&["Tirei o recorte que abria o vídeo, desfocado".to_string()][..], "corrigido"));
    let tirada = q.ia.decisoes.iter().find(|x| x.id == "abre-1").unwrap();
    assert_eq!(tirada.estado, "desfeita", "pode voltar a pôr-se");
    assert!(tirada.abre.as_ref().unwrap().tirou_a_ia, "foi a IA, e não quem edita: outra montagem procura outra textura");
    // Trancado, ou com outra câmara, é do Davi: só se diz.
    let mut dele = p.clone();
    dele.ia.decisoes.iter_mut().find(|x| x.id == "abre-1").unwrap().trancada = true;
    assert!(corrigir(&dele, &visto(&dele, desfocado), &a()).projecto.is_none());
    // E também se foi ele que escolheu que parte se vê; a que a montagem escolheu não a segura.
    let com_parte = |por: &str| {
        let mut q = p.clone();
        q.imagem.clips.retain(|i| i.clip_id != "abre");
        q.imagem.clips.push(serde_json::from_value(serde_json::json!({ "clip_id": "abre", "recorte": { "centro": [0.8, 0.5], "bruto_id": clips_de_video(&p)[0].bruto_id, "por": por } })).unwrap());
        corrigir(&q, &visto(&q, desfocado), &a()).projecto.is_some()
    };
    assert_eq!((com_parte("davi"), com_parte("ia")), (false, true));
}

/// O recorte está dentro do segundo plano: ao trocar um plano, não conta como se fosse mais um.
#[test]
fn com_o_recorte_a_abrir_um_plano_mau_troca_se_da_mesma_maneira() {
    let sem = montada(&material(8), &[1, 2, 3, 4, 5, 6], &[]);
    let p = com_abertura(&sem);
    for k in 0..6 {
        let (q, _) = corrigida(&sem, &visto(&sem, tudo_com_maos(k)));
        let (c, _) = corrigida(&p, &visto(&p, tudo_com_maos(k + 1)));
        assert_eq!(clips_de_video(&c)[0].id, "abre", "a abertura fica no princípio");
        assert_eq!(brutos(&c)[1..], brutos(&q)[..], "plano {k}");
        assert!(c.ia.ordem().iter().filter(|t| t.fim_ms - t.inicio_ms == 1500).count() == 0, "o recorte não entra na ordem dos planos");
    }
}

/// O que já não serve num plano não entra no lugar de outro, e quem se queixa de um plano que saiu já não tem de que se queixar.
#[test]
fn um_plano_que_sai_nao_volta_como_reserva_nem_leva_outro_atras() {
    // Seis ficheiros e cinco planos: a reserva é só o b5, e o b1 sai por mostrar o mesmo que o b0.
    let p = montada(&material(6), &[1, 2, 3, 4, 5], &[]);
    let d = visto(&p, |k, n, o| match k {
        1 => o.repete = 1,
        3 => o.maos = n.to_vec(),
        _ => (),
    });
    let (q, r) = corrigida(&p, &d);
    let ficou = brutos(&q);
    assert!(!ficou.contains(&"b1".into()) || !ficou.contains(&"b3".into()), "{ficou:?}");
    assert_eq!(ficou.iter().filter(|b| *b == "b1").count(), usize::from(r.defeitos.iter().any(|x| x.tipo == "repetido" && x.estado.is_empty())), "o que se deu por corrigido já lá não está: {ficou:?} {:?}", r.defeitos);
    // Repetem-se dois e um deles tem mãos: sai esse, esteja à frente ou atrás, e o limpo fica.
    let p = montada(&material(8), &[1, 2, 3, 4, 5, 6], &[]);
    let d = visto(&p, |k, n, o| match k {
        1 => o.maos = n.to_vec(),
        4 => o.repete = 2,
        _ => (),
    });
    assert!(d.iter().all(|x| x.trecho.bruto_id == "b1"), "{d:?}");
    assert_eq!(d.iter().find(|x| x.tipo == "repetido").unwrap().outro.as_ref().unwrap().bruto_id, "b4");
    let q = brutos(&corrigida(&p, &d).0);
    assert!(q.contains(&"b4".into()) && !q.contains(&"b1".into()), "{q:?}");
    // O outro do par já não está no vídeo: não se troca nada.
    let so = |outro: &str| {
        let mut x = visto(&p, |k, _, o| if k == 4 { o.repete = 1 });
        x[0].outro.as_mut().unwrap().bruto_id = outro.into();
        corrigir(&p, &x, &a()).projecto.is_some()
    };
    assert_eq!((so("b0"), so("b7")), (true, false));
}

/// Um plano com uma ponta má encurta-se, mesmo que outro mostre o mesmo; e sem reserva para o que se repete, sai pelo menos o que estava mal.
#[test]
fn uma_ponta_ma_encurta_se_mesmo_num_par_que_se_repete() {
    let p = montada(&material(8), &[1, 2, 3, 4, 5, 6], &[]);
    let d = visto(&p, |k, n, o| match k {
        1 => o.repete = 6,
        5 => o.desfocado = vec![*n.last().unwrap()],
        _ => (),
    });
    let de = |t: &str| d.iter().find(|x| x.tipo == t).unwrap().trecho.bruto_id.clone();
    assert_eq!((de("desfocado"), de("repetido")), ("b5".into(), "b1".into()), "o que fecha o vídeo fica");
    let (q, r) = corrigida(&p, &d);
    assert!(brutos(&q).contains(&"b5".into()) && r.defeitos.iter().all(|x| x.estado == "corrigido"), "{:?}", r.feito);
    // Sem mais planos por onde trocar.
    let p = montada(&material(3), &[1, 2, 3], &[]);
    let d = visto(&p, |k, n, o| if k == 1 { (o.repete, o.desfocado) = (1, vec![*n.last().unwrap()]) });
    let (_, r) = corrigida(&p, &d);
    let estado = |t: &str| r.defeitos.iter().find(|x| x.tipo == t).unwrap().estado.clone();
    assert_eq!((estado("desfocado"), estado("repetido")), ("corrigido".into(), String::new()), "{:?}", r.feito);
}

/// Aconteceu num ensaio, a 24/12/2026: numa festa de verão, o lugar de um «mais cinco» cortado foi para umas estrelinhas de passagem de ano que quem
/// montou tinha tirado de propósito.
#[test]
fn o_que_nao_e_deste_video_nao_serve_de_reserva() {
    let p = material(6);
    let v = montar::pedacos(&p, &a());
    let entra = |saiu: &str| {
        let fora = vec![montar::Fora { pedacos: vec![5, 6], titulo: "Tirei as estrelinhas à noite".into(), porque: "É outra festa".into(), saiu: saiu.into() }];
        let m = Montagem { ordem: vec![1, 2, 3, 4], fora, ..Default::default() };
        let q = assentar(com(&p, montar::aplicar(&p, &v, &m, true).unwrap()), &[]);
        assert_eq!(q.ia.decisoes.iter().find(|d| d.titulo.starts_with("Tirei as estrelinhas")).unwrap().saiu, if saiu == "a_mais" { "" } else { saiu });
        let r = corrigir(&q, &visto(&q, |k, _, o| if k == 2 { o.repete = 2 }), &a());
        r.projecto.map(|x| brutos(&assentar(x, &[])))
    };
    let com_ela = entra("a_mais").expect("havia reserva");
    assert!(com_ela.iter().any(|b| b == "b4" || b == "b5"), "{com_ela:?}");
    // Trocar um plano que se repete por outro que saiu por se repetir não corrige nada.
    for saiu in ["nao_serve", "repete"] {
        assert_eq!(entra(saiu).unwrap(), ["b0", "b1", "b3"], "sai o que se repete, e não entra outro que não serve");
    }
}

#[test]
fn sem_reserva_o_plano_sai_se_o_video_nao_ficar_curto() {
    let nada_mais = |p: &mut Projecto| p.ia.planos.iter_mut().for_each(|x| x.fraco = vec![Trecho { inicio_ms: 0, fim_ms: 10_000 }]);
    let montado = |codigo: &str, n: u32| {
        let mut p = material(n as usize);
        p.objectivo.codigo = codigo.into();
        let v = montar::pedacos(&p, &a());
        let aparar = (1..=n).map(|pedaco| montar::Aparo { pedaco, de: 5.0, ate: 7.0 }).collect();
        let mut q = assentar(com(&p, montar::aplicar(&p, &v, &Montagem { ordem: (1..=n).collect(), aparar, ..Default::default() }, true).unwrap()), &[]);
        nada_mais(&mut q);
        q
    };
    // Um anúncio de 14 s fica com 12, que é o que pede; de 12 já não saía nenhum.
    let p = montado("produto", 7);
    let d = visto(&p, tudo_com_maos(2));
    let (q, r) = corrigida(&p, &d);
    assert_eq!((r.feito.as_slice(), r.defeitos[0].estado.as_str()), (&["Tirei um plano em que se viam mãos".to_string()][..], "corrigido"));
    assert_eq!(brutos(&q), ["b0", "b1", "b3", "b4", "b5", "b6"]);
    assert_eq!(brutos(&desfeita(&q, "Tirei um plano")), brutos(&p));
    let curto = montado("produto", 6);
    assert!(corrigir(&curto, &visto(&curto, tudo_com_maos(2)), &a()).projecto.is_none());
    // O que fecha o vídeo fica, e o que leva uma frase por cima também.
    assert!(corrigir(&p, &visto(&p, tudo_com_maos(6)), &a()).projecto.is_none());
    let mut dito = p.clone();
    dito.ia.frases.push(Capitulo { bruto_id: "b2".into(), inicio_ms: 5000, titulo: "Seca em 30 segundos".into(), ..Default::default() });
    assert!(corrigir(&dito, &d, &a()).projecto.is_none());
    // Numa técnica cada plano pode ser um passo: só sai o que se repete.
    let p = montado("tecnica", 7);
    assert!(corrigir(&p, &visto(&p, tudo_com_maos(2)), &a()).projecto.is_none());
    let (q, _) = corrigida(&p, &visto(&p, |k, _, o| if k == 2 { o.repete = 2 }));
    assert_eq!(brutos(&q).len(), 6);
    let poucos = montado("tecnica", 5);
    assert!(corrigir(&poucos, &visto(&poucos, |k, _, o| if k == 2 { o.repete = 2 }), &a()).projecto.is_none());
}

/// Num plano estragado, uma repetição ainda é melhor do que ele, mas só se o vídeo não puder passar sem os dois.
#[test]
fn uma_repeticao_so_entra_no_lugar_de_um_plano_estragado_se_ele_fizer_falta() {
    let monta = |n: u32| {
        let p = material(n as usize + 1);
        let v = montar::pedacos(&p, &a());
        let fora = vec![montar::Fora { pedacos: vec![n + 1], titulo: "Tirei uma repetição".into(), porque: "Mostra o mesmo".into(), saiu: "repete".into() }];
        let aparar = (1..=n).map(|pedaco| montar::Aparo { pedaco, de: 5.0, ate: 7.0 }).collect();
        let mut q = assentar(com(&p, montar::aplicar(&p, &v, &Montagem { ordem: (1..=n).collect(), aparar, fora, ..Default::default() }, true).unwrap()), &[]);
        q.ia.planos.iter_mut().take(n as usize).for_each(|x| x.fraco = vec![Trecho { inicio_ms: 0, fim_ms: 10_000 }]);
        let feito = corrigir(&q, &visto(&q, tudo_com_maos(2)), &a()).feito;
        feito.join("")
    };
    assert_eq!((monta(6).as_str(), monta(7).as_str()), ("Troquei um plano em que se viam mãos", "Tirei um plano em que se viam mãos"));
}

/// Aconteceu no ensaio de uma técnica: o lugar de um plano de unhas que se repetia foi para um plano de lábios, e do mesmo que já lá estava.
#[test]
fn num_passo_a_passo_so_entra_um_plano_do_mesmo_passo() {
    let monta = |codigo: &str, n: u32, reserva: &[&str]| {
        let mut p = material(n as usize + 1);
        p.objectivo.codigo = codigo.into();
        p.ia.planos.iter_mut().for_each(|x| x.etiquetas = ["pintar", "unha", "pincel"].map(String::from).to_vec());
        p.ia.planos[n as usize].etiquetas = reserva.iter().map(|x| x.to_string()).collect();
        let v = montar::pedacos(&p, &a());
        let fora = vec![montar::Fora { pedacos: vec![n + 1], titulo: "Tirei um".into(), porque: "Não coube".into(), saiu: "repete".into() }];
        let mut q = assentar(com(&p, montar::aplicar(&p, &v, &Montagem { ordem: (1..=n).collect(), fora, ..Default::default() }, true).unwrap()), &[]);
        q.ia.planos.iter_mut().take(n as usize).for_each(|x| x.fraco = vec![Trecho { inicio_ms: 0, fim_ms: 10_000 }]);
        q
    };
    let estraga = |p: &Projecto| corrigir(p, &visto(p, tudo_com_maos(2)), &a()).feito.join("");
    // Um passo estragado troca-se por outro bocado do mesmo passo, mesmo que tenha saído por o repetir; por outro passo, não.
    assert_eq!(estraga(&monta("tecnica", 4, &["pintar", "unha", "frasco"])), "Troquei um plano em que se viam mãos");
    assert_eq!(estraga(&monta("tecnica", 4, &["labios", "lapis", "pincel"])), "");
    // O que se repete sai e mais nada, se ficarem planos que cheguem.
    let repete = |p: &Projecto| corrigir(p, &visto(p, |k, _, o| if k == 2 { o.repete = 2 }), &a()).feito.join("");
    assert_eq!(repete(&monta("tecnica", 6, &["pintar", "unha", "frasco"])), "Tirei um plano que repetia outro");
    assert_eq!(repete(&monta("tecnica", 4, &["labios", "lapis", "pincel"])), "");
}

#[test]
fn outro_bocado_do_mesmo_plano_nao_vai_para_o_lugar_do_que_se_repete() {
    // Só há mais um ficheiro, e um bocado dele já está no vídeo: é o mesmo plano, ou, se a câmara parou pelo meio, outro.
    let monta = |dois: bool| {
        let mut p = material(4);
        p.ia.planos[3].fim_ms = 4_500;
        p.ia.planos[3].melhor_ms = vec![2000];
        let mais = PlanoVisto { id: "b3-2".into(), inicio_ms: 4_500, fim_ms: 10_000, melhor_ms: vec![7000], descricao: "A gama toda".into(), ..p.ia.planos[3].clone() };
        if dois { p.ia.planos.push(mais) } else { p.ia.planos[3].fim_ms = 10_000 }
        let v = montar::pedacos(&p, &a());
        let onde = v.iter().position(|x| x.bruto_id == "b3").unwrap() as u32 + 1;
        let aparar = vec![montar::Aparo { pedaco: onde, de: 1.0, ate: 3.0 }];
        assentar(com(&p, montar::aplicar(&p, &v, &Montagem { ordem: vec![1, 2, 3, onde], aparar, ..Default::default() }, true).unwrap()), &[])
    };
    let q = |p: Projecto| corrigir(&p, &visto(&p, |k, _, o| if k == 1 { o.repete = 1 }), &a()).projecto.map(|x| brutos(&assentar(x, &[])));
    let com_outro = q(monta(true)).expect("há outro plano no mesmo ficheiro");
    assert_eq!(com_outro.iter().filter(|b| *b == "b3").count(), 2, "{com_outro:?}");
    assert!(q(monta(false)).is_none_or(|x| x.iter().filter(|b| *b == "b3").count() == 1));
}

#[test]
fn para_o_lugar_de_um_plano_cortado_vai_primeiro_o_que_cabe_no_formato() {
    let mut p = material(6);
    for b in &mut p.brutos {
        (b.media.largura, b.media.altura) = (Some(1920), Some(1080));
    }
    p.ia.planos[4].foco = Some([0.2, 0.2, 0.45, 0.7]);
    p.ia.planos[5].foco = Some([0.35, 0.2, 0.3, 0.7]);
    let q = montada(&p, &[1, 2, 3, 4], &[]);
    let d = visto(&q, |k, n, o| if k == 2 { o.cortado = n.to_vec() });
    assert_eq!((d.len(), d[0].tipo.as_str()), (1, "cortado"));
    let ficou = brutos(&corrigida(&q, &d).0);
    assert!(ficou.contains(&"b5".into()) && !ficou.contains(&"b4".into()), "{ficou:?}");
}
