use super::super::montar::testes::{com, montado};
use super::super::montar::{pedacos, sem_o_que_a_ia_pode_refazer, Aparo, Cena, FrasePedida};
use super::*;
use crate::corte::sugerir::Afinacao;
use crate::projecto::ia::PlanoVisto;
use crate::projecto::{novo, Bruto, EstadoSugestao, Media, Original, Sugestao, TipoSugestao, Transcricao};

/// Oito ficheiros sem fala, um plano de 10 s cada, com a melhor imagem aos 6 s.
fn material(codigo: &str) -> (Projecto, Vec<Pedaco>) {
    material_de(codigo, 8)
}
fn material_de(codigo: &str, quantos: usize) -> (Projecto, Vec<Pedaco>) {
    let mut p = novo("Colecção nova", None);
    p.objectivo.codigo = codigo.into();
    for k in 0..quantos {
        let id = format!("b{k}");
        p.brutos.push(Bruto {
            id: id.clone(), nome: format!("C{k:04}.MP4"), original: Original { caminho: format!("/{id}"), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
            comprimido: None, media: Media { duracao_ms: 10_000, ..Default::default() }, claquete: None, ruido_da_sala: None,
        });
        p.corte.transcricoes.push(Transcricao { bruto_id: id.clone(), ..serde_json::from_value(serde_json::json!({ "bruto_id": id, "motor": "scribe", "palavras": [] })).unwrap() });
        p.ia.planos.push(PlanoVisto { id: id.clone(), bruto_id: id, inicio_ms: 0, fim_ms: 10_000, papel: "produto".into(), descricao: format!("Plano {k}"), melhor_ms: vec![6000], ..Default::default() });
    }
    let p = sem_o_que_a_ia_pode_refazer(&p, &Afinacao::default());
    let v = pedacos(&p, &Afinacao::default());
    assert_eq!(v.len(), quantos);
    (p, v)
}
fn cena(pedacos: &[u32], distancia: &str) -> Cena {
    Cena { pedacos: pedacos.to_vec(), distancia: distancia.into() }
}
fn dura(v: &[Pedaco], m: &Montagem) -> Vec<i64> {
    montar::escolhidos(v, m).into_iter().map(|i| montar::o_que_fica(v, m, i)).map(|(i, f)| f - i).collect()
}

/// O que saiu no vídeo de 23/12/2026: 28 segundos, o mesmo cenário duas vezes e um plano parado de 7 s.
#[test]
fn um_plano_por_cenario_do_pormenor_a_gama_em_doze_a_dezasseis_segundos() {
    let (p, v) = material("produto");
    let mut m = Montagem {
        ordem: vec![1, 2, 3, 4, 5, 6, 7],
        cenas: vec![cena(&[2, 7], "inteiro"), cena(&[1], "inteiro"), cena(&[3], "pormenor"), cena(&[4], "inteiro"), cena(&[5], "inteiro"), cena(&[6], "gama")],
        frases: vec![FrasePedida { pedaco: 7, texto: "Outra vez".into() }, FrasePedida { pedaco: 4, texto: "Linha Rosa · Gel Cristal".into() }],
        ..Default::default()
    };
    assert_eq!(acertar(&p, &v, &mut m, &BTreeSet::new()), None);
    assert_eq!(m.ordem, [3, 1, 2, 4, 5, 6], "abre no pormenor, acaba na gama, e o 7 mostrava o mesmo que o 2");
    let d = dura(&v, &m);
    assert!(d.iter().all(|x| (1200..=3000).contains(x)) && (12_000..=16_000).contains(&d.iter().sum::<i64>()), "{d:?}");
    assert!(montar::escolhidos(&v, &m).iter().all(|&i| { let (a, b) = montar::o_que_fica(&v, &m, i); a < 6000 && 6000 < b }), "à volta da melhor imagem");
    assert_eq!(m.frases.len(), 1, "a frase do plano que saiu foi com ele");
    assert_eq!((m.fora[0].titulo.as_str(), m.fora[0].pedacos.as_slice()), ("Fiquei com um plano de cada cenário", &[7][..]));
    // E chega ao vídeo assim.
    let fim = montado(&com(&p, montar::aplicar(&p, &v, &m, true).unwrap()));
    assert_eq!(fim.iter().map(|x| x.0.as_str()).collect::<Vec<_>>(), ["b2", "b0", "b1", "b3", "b4", "b5"]);
    assert!((12_000..=16_000).contains(&fim.iter().map(|x| x.2 - x.1).sum::<i64>()), "{fim:?}");
}

#[test]
fn sem_a_ia_cada_ficheiro_e_um_cenario_e_nao_passam_de_oito() {
    let (p, v) = material_de("produto", 9);
    let mut m = montar::sem_ia(&v);
    acertar(&p, &v, &mut m, &BTreeSet::new());
    assert_eq!((m.ordem.len(), m.ordem[0], *m.ordem.last().unwrap()), (8, 1, 9));
    assert!((12_000..=16_000).contains(&dura(&v, &m).iter().sum::<i64>()));
    // Dois pedaços do mesmo plano, sem a IA dizer que são cenários diferentes, são o mesmo.
    let mut dois = v.clone();
    (dois[1].bruto_id, dois[1].planos) = ("b0".into(), v[0].planos.clone());
    let mut m = Montagem { ordem: vec![1, 2, 3], ..Default::default() };
    let falta = acertar(&p, &dois, &mut m, &BTreeSet::new()).unwrap();
    assert_eq!(m.ordem, [1, 3]);
    assert!(falta.starts_with("Só há 2 cenários diferentes bem filmados: o vídeo ficou com 6,0 s."), "{falta}");
}

#[test]
fn so_manda_num_produto_sem_ninguem_a_explicar_e_respeita_o_davi() {
    let tudo = || Montagem { ordem: (1..=8).collect(), ..Default::default() };
    // Outro objectivo: fica como a IA o montou.
    let (p, v) = material("tecnica");
    let mut m = tudo();
    assert!(acertar(&p, &v, &mut m, &BTreeSet::new()).is_none() && m.ordem.len() == 8 && m.aparar.is_empty());
    // Alguém a explicar em três dos oito: manda a voz, e a duração é a do destino.
    let (p, mut v) = material("produto");
    assert_eq!(duracao_s(&p, &v, Some((7, 60))), Some((12, 16)));
    v.iter_mut().take(3).for_each(|x| x.ouve = "este gel é auto-nivelante".into());
    let mut m = tudo();
    assert!(acertar(&p, &v, &mut m, &BTreeSet::new()).is_none() && m.ordem.len() == 8);
    assert_eq!(duracao_s(&p, &v, Some((7, 60))), Some((7, 60)));
    // Umas palavras num só: é quem filma, e sai.
    v.iter_mut().skip(1).for_each(|x| x.ouve.clear());
    let mut m = tudo();
    acertar(&p, &v, &mut m, &BTreeSet::new());
    assert!(!m.ordem.contains(&1) && m.fora.iter().any(|f| f.titulo == "Tirei conversa solta" && f.pedacos == [1]));
    // O que se aprendeu com ele: não trocar a ordem nem encurtar.
    let mut m = Montagem { cenas: vec![cena(&[3], "pormenor"), cena(&[2], "gama")], aparar: vec![Aparo { pedaco: 2, de: 1.0, ate: 9.0 }], ordem: vec![2, 3, 4], ..Default::default() };
    let aprendido = [aprender::ORDEM, aprender::APARAR].map(String::from).into_iter().collect();
    acertar(&p, &v, &mut m, &aprendido);
    assert_eq!((m.ordem.as_slice(), m.aparar.len()), (&[2, 3, 4][..], 1));
}

#[test]
fn o_que_se_viu_nas_imagens_vale_mais_do_que_as_descricoes() {
    let (p, v) = material("produto");
    // Pelas descrições eram todos diferentes; vistos, o primeiro e o quarto são o mesmo.
    let m = Montagem { ordem: vec![1, 2, 3, 4], cenas: (1..=4).map(|n| cena(&[n], "inteiro")).collect(), ..Default::default() };
    let g = super::super::conferir::grupos(&p, &v, &m);
    assert_eq!(g.len(), 1);
    let mut primeira = 1;
    let planos = g[0].planos.iter().map(|(i, ms)| {
        let boas: Vec<u32> = (primeira..primeira + ms.len() as u32).collect();
        primeira += ms.len() as u32;
        super::super::conferir::Olhado { plano: *i as u32 + 1, melhor: boas[2], boas, cenario: [1, 2, 3, 1][*i], distancia: ["inteiro", "gama", "pormenor", "inteiro"][*i].into(), rotulo: ["Linha Rosa · Gel Cristal", "", "Linha Rosa", ""][*i].into(), ..Default::default() }
    });
    let r = super::super::conferir::Resposta { planos: planos.collect() };
    let mut m = super::super::conferir::aplicar(&v, &m, &g, &[Some(r)], true).unwrap();
    acertar(&p, &v, &mut m, &BTreeSet::new());
    assert_eq!(m.ordem, [3, 1, 2]);
    // O nome lido no rótulo vai com o plano dele; o primeiro plano fica sem nada escrito.
    let frases = montar::aplicar(&p, &v, &m, true).unwrap().frases;
    assert_eq!(frases.iter().map(|f| (f.titulo.as_str(), f.lido.as_str())).collect::<Vec<_>>(), [("Linha Rosa · Gel Cristal", "Linha Rosa · Gel Cristal")]);
    let melhor = g[0].planos[0].1[2];
    let (a, b) = montar::o_que_fica(&v, &m, 0);
    assert!(a <= melhor && melhor < b && b - a == 2000, "à volta da melhor imagem que se viu, e não da que estava escrita: {a} {melhor} {b}");
}

/// Na prova de 24/12/2026 acabava em quatro frascos fechados, com um cortado pela borda, e havia outro plano com as quatro cores abertas.
#[test]
fn acaba_no_plano_que_mostra_mais_cores_com_tudo_inteiro() {
    let (p, v) = material("produto");
    let ordem = |cores: [u32; 4], cortados: [bool; 4]| {
        let m = Montagem { ordem: vec![1, 2, 3, 4], ..Default::default() };
        let g = super::super::conferir::grupos(&p, &v, &m);
        let mut primeira = 1;
        let planos = g[0].planos.iter().map(|(i, ms)| {
            let boas: Vec<u32> = (primeira..primeira + ms.len() as u32).collect();
            primeira += ms.len() as u32;
            super::super::conferir::Olhado { plano: *i as u32 + 1, melhor: boas[2], boas, cenario: *i as u32 + 1, distancia: ["pormenor", "inteiro", "gama", "inteiro"][*i].into(), cores: cores[*i], cortado: cortados[*i], ..Default::default() }
        });
        let r = super::super::conferir::Resposta { planos: planos.collect() };
        let mut m = super::super::conferir::aplicar(&v, &m, &g, &[Some(r)], true).unwrap();
        acertar(&p, &v, &mut m, &BTreeSet::new());
        m.ordem
    };
    assert_eq!(ordem([4, 4, 0, 1], [true, false, false, false]), [1, 3, 4, 2], "quatro cores abertas dizem mais do que as embalagens; o pormenor continua a abrir");
    assert_eq!(ordem([1, 4, 1, 2], [false, true, false, false]), [1, 2, 3, 4], "com um frasco cortado não serve para acabar: fica o que tem duas inteiras");
    assert_eq!(ordem([0; 4], [false; 4]), [1, 2, 4, 3], "sem se saber, acaba na gama como antes");
}

/// Entre dois planos do mesmo cenário, igualmente bem filmados, fica o que não corta nenhum frasco.
#[test]
fn no_mesmo_cenario_fica_o_plano_sem_cortes() {
    let (p, v) = material("produto");
    let mut m = Montagem { ordem: vec![1, 2, 3], cenas: vec![cena(&[1, 2], "inteiro"), cena(&[3], "gama")], cortados: [1].into(), ..Default::default() };
    acertar(&p, &v, &mut m, &BTreeSet::new());
    assert_eq!(m.ordem, [2, 3]);
}

/// Uma proposta de várias câmaras a que se respondeu «não são» não deixa os planos por ver.
#[test]
fn uma_proposta_recusada_nao_desliga_a_vista_de_perto() {
    let (mut p, v) = material("produto");
    let m = Montagem { ordem: vec![1, 2], ..Default::default() };
    let gravacao = |confirmada| vec![crate::projecto::camaras::Gravacao { id: "g".into(), confirmada, recusada: !confirmada, ..Default::default() }];
    p.gravacoes = gravacao(false);
    assert_eq!(super::super::conferir::grupos(&p, &v, &m).len(), 1);
    p.gravacoes = gravacao(true);
    assert!(super::super::conferir::grupos(&p, &v, &m).is_empty());
}

/// Quem explica pouco, entre muitos planos do produto, também manda; e quem filma não, mesmo a falar por cima de tudo.
#[test]
fn depois_de_se_ver_quem_fala_conta_isso_e_nao_quanto_se_falou() {
    let (p, mut v) = material("produto");
    v[0].ouve = "este gel é auto-nivelante e por isso espalha-se sozinho na unha".into();
    let com_voz = |ordem: &[u32], vozes: &[(u32, bool)]| Montagem { ordem: ordem.to_vec(), vozes: vozes.iter().copied().collect(), ..Default::default() };
    let mut m = com_voz(&[1, 2, 3, 4, 5, 6], &[(1, true)]);
    assert!(regra(&p, &v).is_some() && acertar(&p, &v, &mut m, &BTreeSet::new()).is_none());
    assert_eq!((m.ordem.len(), m.fora.len()), (6, 0), "10 s a explicar: o vídeo é dessa pessoa");
    v[0].ouve = "assim está bom".into();
    assert!(regra_da(&p, &v, &m).is_some(), "três palavras não são uma explicação, mesmo que a IA fique na dúvida");
    // O contrário: fala-se em todos os planos, e é sempre quem filma.
    v.iter_mut().for_each(|x| x.ouve = "mais para a direita".into());
    let mut m = com_voz(&[1, 2, 3, 4, 5, 6], &[(1, false), (2, false), (3, false), (4, false), (5, false), (6, false)]);
    assert!(regra(&p, &v).is_none() && regra_da(&p, &v, &m).is_some());
    m.vozes.remove(&6);
    assert!(regra_da(&p, &v, &m).is_none(), "um por ver: vale a conta do material todo");
}

#[test]
fn o_que_ele_repos_nao_tira_outro() {
    let (mut p, v) = material_de("produto", 9);
    let mut m = montar::sem_ia(&v);
    acertar(&p, &v, &mut m, &BTreeSet::new());
    let saiu = (1..=9).find(|n| !m.ordem.contains(n)).unwrap() as usize - 1;
    let x = &v[saiu];
    p.corte.sugestoes.push(Sugestao { id: "s".into(), tipo: TipoSugestao::Plano, bruto_id: x.bruto_id.clone(), inicio_ms: x.inicio_ms, fim_ms: x.fim_ms, motivo: String::new(), estado: EstadoSugestao::Recusada });
    assert!(montar::reposto(&p, x));
    let mut m = montar::sem_ia(&v);
    acertar(&p, &v, &mut m, &BTreeSet::new());
    assert_eq!(m.ordem.len(), 9, "ficam os nove, como ele os deixou");
    // E dois do mesmo cenário, se um deles foi reposto.
    let n = saiu as u32 + 1;
    let mut m = Montagem { ordem: vec![1, n, 9], cenas: vec![cena(&[1, n], "inteiro"), cena(&[9], "gama")], ..Default::default() };
    acertar(&p, &v, &mut m, &BTreeSet::new());
    assert_eq!(m.ordem, [1, n, 9]);
}

#[test]
fn num_so_ficheiro_cada_plano_visto_e_um_cenario() {
    let (p, v) = material("produto");
    let mut junto = v[..6].to_vec();
    for (k, x) in junto.iter_mut().enumerate() {
        (x.bruto_id, x.inicio_ms, x.fim_ms) = ("b0".into(), k as i64 * 10_000, k as i64 * 10_000 + 10_000);
        x.planos.iter_mut().for_each(|y| (y.inicio_ms, y.fim_ms, y.melhor_ms) = (x.inicio_ms, x.fim_ms, vec![x.inicio_ms + 6000]));
    }
    let mut m = montar::sem_ia(&junto);
    assert_eq!(acertar(&p, &junto, &mut m, &BTreeSet::new()), None);
    assert_eq!(m.ordem.len(), 6);
}

/// A IA encurtou às cegas e ninguém viu de perto: o vídeo não fica curto por isso.
#[test]
fn sem_vista_de_perto_vai_buscar_mais_ao_que_ha() {
    let (p, v) = material("produto");
    let m = Montagem { ordem: vec![1, 2, 3, 4], aparar: (1..=4).map(|n| Aparo { pedaco: n, de: 5.0, ate: 7.0 }).collect(), ..Default::default() };
    let mut a = m.clone();
    assert_eq!(acertar(&p, &v, &mut a, &BTreeSet::new()), None);
    assert_eq!(dura(&v, &a), [3000, 2000, 2000, 3000]);
    assert!(montar::escolhidos(&v, &a).iter().all(|&i| { let (de, ate) = montar::o_que_fica(&v, &a, i); de < 6000 && 6000 < ate }));
    // O que se viu de perto tem o tamanho do que está bem filmado, e não se alarga.
    let mut b = Montagem { melhor_visto: (1..=4).map(|n| (n, 6000)).collect(), ..m };
    acertar(&p, &v, &mut b, &BTreeSet::new());
    assert_eq!(dura(&v, &b), [2000; 4]);
}

/// Uma reserva que mostra o mesmo que um dos vistos não entra a fazer de cenário novo.
#[test]
fn a_reserva_que_entra_continua_a_ser_do_cenario_dela() {
    let (p, v) = material("produto");
    let m = Montagem { ordem: vec![1, 2, 3, 4], cenas: vec![cena(&[2, 7], "inteiro"), cena(&[1], "inteiro"), cena(&[3], "inteiro"), cena(&[4], "inteiro")], ..Default::default() };
    let g = super::super::conferir::grupos(&p, &v, &m);
    assert!(g.len() == 1 && g[0].reservas.iter().any(|r| r.0 == 6), "{g:?}");
    let mut primeira = 1;
    let planos = g[0].planos.iter().map(|(i, ms)| {
        let boas: Vec<u32> = (primeira..primeira + ms.len() as u32).collect();
        primeira += ms.len() as u32;
        let mau = *i == 2;
        super::super::conferir::Olhado { plano: *i as u32 + 1, melhor: if mau { 0 } else { boas[0] }, boas: if mau { vec![] } else { boas }, troca: if mau { 7 } else { 0 }, porque: "Vê-se uma mão".into(), cenario: *i as u32 + 1, distancia: "inteiro".into(), ..Default::default() }
    });
    let r = super::super::conferir::Resposta { planos: planos.collect() };
    let mut m = super::super::conferir::aplicar(&v, &m, &g, &[Some(r)], true).unwrap();
    assert!(m.ordem.contains(&7));
    acertar(&p, &v, &mut m, &BTreeSet::new());
    assert!(m.ordem.contains(&2) != m.ordem.contains(&7) && m.ordem.len() == 3, "{:?}", m.ordem);
}

/// Medido a 24/12/2026 em 50 anúncios: planos à volta de 1,1 s no meio, um que pára o vídeo, e o último com o dobro. Todos iguais, cansa.
#[test]
fn os_planos_tem_duracoes_diferentes_e_o_ultimo_fica_mais_tempo() {
    let r = objectivo::ficha("produto").publicidade.as_ref().unwrap();
    let ha = |n: usize| vec![Ha { ms: 10_000, ..Default::default() }; n];
    let oito = dura_cada(&ha(8), r);
    assert_eq!(oito, [1800, 1200, 1200, 1200, 2900, 1200, 1200, 2400], "o quinto pára o vídeo");
    // Em média não descem de segundo e meio: abaixo disso deixa de se perceber o que se vê.
    assert!(oito.iter().sum::<i64>() / 8 >= 1500);
    // Onde há uma frase, é esse que segura; as outras têm tempo de se ler.
    let mut com_frases = ha(7);
    com_frases[1].ler_ms = ler_ms("Só uma camada");
    com_frases[4].ler_ms = ler_ms("Linha Rosa · Gel Cristal");
    let sete = dura_cada(&com_frases, r);
    assert!(sete[4] == *sete.iter().max().unwrap() && sete[1] > sete[2] && sete[2] == sete[3], "{sete:?}");
    for n in 3..=8 {
        let d = dura_cada(&ha(n), r);
        let t: i64 = d.iter().sum();
        assert!(t <= 13_200 && t >= [8000, 10_000, 11_900][(n - 3).min(2)] && t + crate::imagem::textura::DURA_MS <= r.total_ms.1, "{n} planos: {t}");
        assert!(d.iter().all(|x| (1200..=3000).contains(x)) && d[n - 1] >= d[1], "{d:?}");
    }
    assert_eq!(dura_cada(&ha(4), r), [3000, 2000, 2000, 3000], "com quatro, dez segundos, e não quatro planos esticados");
    // De um plano curto não se inventa mais do que há, e um que o Davi repôs não é o que se estica.
    let mut curto = ha(8);
    curto[4].ms = 900;
    curto[5].fixo = true;
    let d = dura_cada(&curto, r);
    assert!(d[4] == 900 && d[5] == d[1] && d[7] == 2 * d[1], "{d:?}");
}

/// Um evento sem ninguém a falar: a ordem é a que a IA deu, e os tempos os do molde. Com alguém a falar, nada disto.
#[test]
fn nos_outros_videos_sem_voz_a_ordem_e_da_ia_e_os_tempos_do_molde() {
    let (p, mut v) = material("evento");
    let da_ia = Montagem { ordem: vec![3, 1, 2, 8, 5, 6, 7, 4], frases: vec![FrasePedida { pedaco: 5, texto: "12 de janeiro, no Porto".into() }], ..Default::default() };
    let mut m = da_ia.clone();
    assert_eq!(acertar(&p, &v, &mut m, &BTreeSet::new()), None);
    assert_eq!((&m.ordem, m.frases.len(), m.fora.len()), (&da_ia.ordem, 1, 0));
    let d = dura(&v, &m);
    assert!(d[4] == *d.iter().max().unwrap() && d[7] == 2 * d[1] && d[1] < 1500, "o da frase segura, o último fica o dobro: {d:?}");
    assert!((10_000..=30_000).contains(&d.iter().sum::<i64>()), "{d:?}");
    assert_eq!(duracao_s(&p, &v, Some((7, 60))), Some((10, 30)));
    // O que ele ensinou («não encurtes») vale aqui também.
    let mut inteiro = da_ia.clone();
    acertar(&p, &v, &mut inteiro, &[aprender::APARAR.to_string()].into());
    assert_eq!(dura(&v, &inteiro), [10_000; 8]);
    v.iter_mut().for_each(|x| x.ouve = "hoje vamos falar de como tudo isto começou, há dez anos, numa sala pequena".into());
    let mut dito = da_ia.clone();
    acertar(&p, &v, &mut dito, &BTreeSet::new());
    assert_eq!(dura(&v, &dito), [10_000; 8]);
    assert_eq!(duracao_s(&p, &v, Some((7, 60))), Some((7, 60)));
}

/// Doze planos de um evento, seis deles do mesmo brinde: ficam dois, separados. Com material a menos, ficam todos.
#[test]
fn num_evento_o_mesmo_assunto_nao_aparece_mais_de_duas_vezes_nem_seguido() {
    let (p, v) = material_de("evento", 12);
    let mut m = Montagem { ordem: (1..=12).collect(), cenas: vec![cena(&[2, 3, 5, 7, 9, 10], "")], ..Default::default() };
    acertar(&p, &v, &mut m, &BTreeSet::new());
    assert_eq!((m.ordem.first(), m.ordem.last(), m.ordem.len()), (Some(&1), Some(&12), 8));
    let brinde: Vec<usize> = m.ordem.iter().enumerate().filter(|(_, x)| [2, 3, 5, 7, 9, 10].contains(*x)).map(|(k, _)| k).collect();
    assert!(brinde.len() == 2 && brinde[1] > brinde[0] + 1, "{:?}", m.ordem);
    assert_eq!((m.fora[0].titulo.as_str(), m.fora[0].pedacos.len()), ("Tirei planos que se repetiam", 4));
    // Três planos do mesmo: tirar um deixava o vídeo com menos de dez segundos.
    let (p, v) = material_de("evento", 4);
    let mut m = Montagem { ordem: vec![1, 2, 3, 4], cenas: vec![cena(&[1, 2, 3, 4], "")], ..Default::default() };
    acertar(&p, &v, &mut m, &BTreeSet::new());
    assert_eq!((m.ordem.len(), m.fora.len()), (4, 0));
}

/// Um evento de que só há um ou dois planos: antes ficava com três segundos, sem aviso nenhum.
#[test]
fn com_um_ou_dois_planos_cada_um_fica_mais_tempo_e_diz_se_se_nao_chega() {
    let acerta = |codigo: &str, n: usize| {
        let (p, v) = material_de(codigo, n);
        let mut m = Montagem { ordem: (1..=n as u32).collect(), ..Default::default() };
        (acertar(&p, &v, &mut m, &BTreeSet::new()), dura(&v, &m))
    };
    assert_eq!(acerta("evento", 1), (None, vec![10_000]));
    assert_eq!(acerta("evento", 2), (None, vec![5000, 5000]));
    // Um de 2 s e outro de 10: o que falta a um dá-o o outro.
    let (p, mut v) = material_de("evento", 2);
    v[0].fim_ms = 2000;
    let mut m = Montagem { ordem: vec![1, 2], ..Default::default() };
    assert_eq!((acertar(&p, &v, &mut m, &BTreeSet::new()), dura(&v, &m)), (None, vec![2000, 8000]));
    // Uma promoção tem de chegar aos 15 s, e só há 10 filmados.
    let (aviso, ficou) = acerta("promocao", 1);
    assert_eq!(ficou, [10_000]);
    assert!(aviso.as_deref().is_some_and(|t| t.starts_with("Só há 1 plano para mostrar") && t.contains("10,0 s")), "{aviso:?}");
}

/// Um vídeo que já vem montado entra inteiro: aos bocados, a música dele vinha aos solavancos.
#[test]
fn o_que_ja_vem_montado_nao_se_encurta_nem_se_tira() {
    let (mut p, v) = material_de("evento", 6);
    p.ia.percebido = Some(crate::projecto::ia::Percebido { brutos: vec![crate::projecto::ia::ComoFoiFilmado { bruto_id: "b2".into(), como: "ja_montado".into(), na_mao: false }], ..Default::default() });
    let mut m = Montagem { ordem: (1..=6).collect(), cenas: vec![cena(&[2, 3, 4], "")], ..Default::default() };
    acertar(&p, &v, &mut m, &BTreeSet::new());
    let (k, d) = (m.ordem.iter().position(|x| *x == 3).expect("ficou"), dura(&v, &m));
    assert!(d[k] == 10_000 && d.iter().enumerate().all(|(i, x)| i == k || *x <= 3000), "{d:?}");
}

/// O mesmo num vídeo de produto: os pedaços ficam todos, seguidos e pela ordem deles.
#[test]
fn num_produto_o_que_ja_vem_montado_tambem_nao_se_baralha() {
    let (mut p, mut v) = material("produto");
    for x in &mut v[2..6] {
        x.bruto_id = "b2".into();
    }
    p.ia.percebido = Some(crate::projecto::ia::Percebido { brutos: vec![crate::projecto::ia::ComoFoiFilmado { bruto_id: "b2".into(), como: "ja_montado".into(), na_mao: false }], ..Default::default() });
    let mut m = Montagem { ordem: (1..=8).collect(), cenas: vec![cena(&[3, 4, 2], ""), cena(&[5], "pormenor"), cena(&[6], "gama")], ..Default::default() };
    acertar(&p, &v, &mut m, &BTreeSet::new());
    let onde = m.ordem.iter().position(|x| *x == 3).expect("ficou");
    assert_eq!(m.ordem[onde..onde + 4], [3, 4, 5, 6], "{:?}", m.ordem);
    assert!(!m.ordem.contains(&2), "o que mostra o mesmo que ele sai");
}
