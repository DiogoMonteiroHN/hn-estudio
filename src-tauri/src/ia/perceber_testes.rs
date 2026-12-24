use super::super::montar::testes::exemplo;
use super::*;

fn escrito_no_hub() -> EscritoNoHub {
    EscritoNoHub { pedido: String::new(), publicacoes: vec!["OS 12 TONS DA ÉPOCA! A Marta Pinto mostra-te todos.".into()] }
}
fn resposta() -> Resposta {
    Resposta {
        ficheiros: vec![
            Ficheiro { ficheiro: 2, como: Como::Maos, na_mao: true },
            Ficheiro { ficheiro: 1, como: Como::ParaACamara, na_mao: false },
            Ficheiro { ficheiro: 9, como: Como::Sala, na_mao: false },
            Ficheiro { ficheiro: 0, como: Como::Sala, na_mao: false },
        ],
        objectivo: Codigo::Produto,
        certeza: Certeza::Alta,
        porque: "Mostra os doze tons, com alguém a explicar.".into(),
        titulo: "«Os 12 tons da época»".into(),
        pessoas: vec![Pessoa { ficheiro: 1, nome: "Marta Pinto".into(), funcao: "formadora".into() }],
        cartao: vec![],
        falta: "Falta um plano da gama toda junta.".into(),
    }
}

#[test]
fn cada_codigo_tem_a_ficha_dele_e_a_ia_sabe_quando_se_usa() {
    let s = sistema();
    for c in Codigo::TODOS {
        let f = objectivo::ficha(c.nome());
        assert_eq!(f.codigo, c.nome(), "sem ficha, caía na neutra sem ninguém dar por isso");
        assert!(!f.quando.is_empty() && s.contains(&format!("`{}` ({}): {}", f.codigo, f.nome, f.quando)), "{}", f.codigo);
        assert_eq!(serde_json::from_value::<Codigo>(c.nome().into()).unwrap(), c, "o nome é o que a IA escreve");
    }
    assert!(!s.contains("{OBJECTIVOS}"));
    for c in [Como::ParaACamara, Como::Conversa, Como::Sala, Como::Ecra, Como::Maos, Como::Produto, Como::Ambiente, Como::JaMontado] {
        assert!(s.contains(&format!("`{}` (", c.nome())) && serde_json::from_value::<Como>(c.nome().into()).unwrap() == c, "{}", c.nome());
    }
}

#[test]
fn mostra_todos_os_ficheiros_sem_passar_do_que_o_hub_aceita() {
    let mut p = exemplo();
    let m = a_mostrar(&p);
    assert_eq!(m.len(), 2);
    assert_eq!(m[0].1.len(), IMAGENS_POR_FICHEIRO);
    let dura = m[0].0.media.duracao_ms;
    assert!(m[0].1.windows(2).all(|x| x[0] < x[1]) && m[0].1[0] > 0 && m[0].1[3] < dura, "{:?}", m[0].1);
    // Cem brutos: os mais compridos, uma imagem de cada, pela ordem em que estão.
    let modelo = p.brutos[0].clone();
    p.brutos = (0..100i64)
        .map(|k| {
            let mut b = modelo.clone();
            (b.id, b.media.duracao_ms) = (format!("b{k}"), 1000 + (k % 50) * 100);
            b
        })
        .collect();
    let m = a_mostrar(&p);
    assert_eq!((m.len(), m.iter().map(|x| x.1.len()).sum::<usize>()), (IMAGENS_NO_MAXIMO, IMAGENS_NO_MAXIMO));
    assert!(m.iter().all(|x| x.0.media.duracao_ms >= 1000 + 22 * 100));
    let t = serde_json::to_string(&conteudo(&p, &EscritoNoHub::default(), &m, &[])).unwrap();
    assert!(t.contains("Há mais 44 ficheiros"), "{t}");
    p.brutos.clear();
    assert!(a_mostrar(&p).is_empty() && custo(&p) == 0.0);
}

#[test]
fn leva_o_que_se_ouve_e_o_que_esta_escrito_no_hub() {
    let mut p = exemplo();
    p.peca.titulo = "best of".into();
    let m = a_mostrar(&p);
    let fotos: Vec<Fotograma> = m.iter().flat_map(|x| &x.1).map(|&ms| Fotograma { ms, largura: 448, altura: 252, jpeg: vec![1] }).collect();
    let t = serde_json::to_value(conteudo(&p, &escrito_no_hub(), &m, &fotos)).unwrap();
    let imagens = t.as_array().unwrap().iter().filter(|x| x["type"] == "image").count();
    assert_eq!(imagens, fotos.len());
    let t = t.to_string();
    assert!(t.contains("Título da peça: best of") && t.contains("O que se vai publicar com o vídeo: «OS 12 TONS") && t.contains("Ficheiro 2: "), "{t}");
    assert!(t.contains("palavras: «") && !t.contains("O que se pediu"), "{t}");
    let comprido = "palavra ".repeat(400);
    let c = do_comeco_e_do_fim(comprido.trim(), 300);
    assert!(c.chars().count() < 320 && c.contains("[…]") && !c.contains(" pala "), "{c}");
}

#[test]
fn so_guarda_o_que_bate_certo_com_o_que_se_mandou() {
    let p = exemplo();
    let (h, m) = (escrito_no_hub(), a_mostrar(&p));
    let x = aplicar(&p, &h, &m, &resposta());
    assert_eq!((x.objectivo.as_str(), x.certeza.as_str(), x.titulo.as_str()), ("produto", "alta", "Os 12 tons da época"));
    assert_eq!(x.brutos.iter().map(|b| (b.bruto_id.as_str(), b.como.as_str(), b.na_mao)).collect::<Vec<_>>(), [("b", "maos", true), ("a", "para_a_camara", false)]);
    // Ninguém disse nem escreveu que é formadora: fica o nome.
    let quem = |funcao: &str| vec![QuemFala { bruto_id: "a".into(), nome: "Marta Pinto".into(), funcao: funcao.into() }];
    assert_eq!(x.pessoas, quem(""));
    let sabe = EscritoNoHub { pedido: "A formadora de gel é a Marta".into(), ..h.clone() };
    assert_eq!(aplicar(&p, &sabe, &m, &resposta()).pessoas, quem("formadora"));
    let mut curta = resposta();
    curta.pessoas[0].funcao = "CEO da HN".into();
    assert_eq!(aplicar(&p, &h, &m, &curta).pessoas, quem(""));
    assert!(x.publicacao.starts_with("OS 12 TONS"));

    // Um número que ninguém disse nem escreveu, um nome inventado e um título comprido de mais ficam de fora.
    let mut r = resposta();
    r.titulo = "Só 9,90 € até sexta".into();
    r.pessoas[0].nome = "Marta Pintora".into();
    let x = aplicar(&p, &h, &m, &r);
    assert!(x.titulo.is_empty() && x.pessoas.is_empty(), "{x:?}");
    r.titulo = "Um título que não cabe de maneira nenhuma em duas linhas curtas".into();
    assert!(aplicar(&p, &h, &m, &r).titulo.is_empty());
    // Uma palavra marcada fica; asteriscos soltos saem; e uma promessa só entra se alguém a fez.
    let com = |t: &str| aplicar(&p, &h, &m, &Resposta { titulo: t.into(), ..resposta() }).titulo;
    assert_eq!((com("Os 12 *tons* da época"), com("Os 12 *tons da época"), com("Os *12* *tons*")), ("Os 12 *tons* da época".into(), "Os 12 tons da época".into(), "Os 12 tons".into()));
    assert_eq!((com("O gel que *dura* mais"), com("Tons *sem* lascar"), com("A *melhor* cor")), (String::new(), String::new(), String::new()));
    let mut q = p.clone();
    q.peca.titulo = "O gel que dura".into();
    assert_eq!(aplicar(&q, &h, &a_mostrar(&q), &Resposta { titulo: "O gel que *dura* mais".into(), ..resposta() }).titulo, "O gel que *dura* mais");
}

#[test]
fn volta_se_a_perceber_so_quando_muda_o_material_ou_o_que_esta_escrito() {
    let mut p = exemplo();
    let h = escrito_no_hub();
    let b = base(&p, &h);
    p.brutos.reverse();
    p.linha_do_tempo.editada_a_mao = true;
    assert_eq!(base(&p, &h), b, "a ordem e os cortes não contam");
    assert_ne!(base(&p, &EscritoNoHub::default()), b);
    p.peca.titulo = "Outro".into();
    assert_ne!(base(&p, &h), b);
    let c = custo(&p);
    assert!((0.01..0.08).contains(&c), "{c}");
}

/// O cartão do fim diz a data e o local tal como estão escritos: nem juntos de dois sítios, nem completados.
#[test]
fn o_cartao_do_fim_so_leva_bocados_seguidos_do_que_esta_escrito() {
    let p = exemplo();
    let h = EscritoNoHub { pedido: String::new(), publicacoes: vec!["Curso de Gel de Raiz. Dia 12 de Janeiro, às 19h, no Porto. Inscreve-te no link da bio!".into()] };
    let r = Resposta {
        cartao: ["«Dia 12 de janeiro, às 19h»", "no Porto", "NO PORTO", "Rua Augusta, 5", "12 de janeiro no Porto", "", "Inscreve-te no link da bio", "Curso de Gel"].map(String::from).into(),
        ..resposta()
    };
    assert_eq!(aplicar(&p, &h, &a_mostrar(&p), &r).cartao, ["Dia 12 de janeiro, às 19h", "no Porto", "Inscreve-te no link da bio"]);
}
