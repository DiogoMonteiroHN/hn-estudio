//! De ponta a ponta: o que o ecrã manda (rato e teclas, em píxeis) e o que fica no documento.

use super::*;
use designcraft_doc::{Content, ItemId, SpreadRef};

const LETRAS: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../src-tauri/recursos/legendas");

fn pedir(m: &mut Motor, p: Value) -> Value {
    let r = m.responder(&p).unwrap_or_else(|e| panic!("{p}: {e:?}"));
    if let Some(t) = r.valor["tela"].as_array() {
        assert_eq!(r.dados.len() as u64, t[0].as_u64().unwrap() * t[1].as_u64().unwrap() * 4);
    }
    r.valor
}

fn erro(m: &mut Motor, p: Value) -> Erro {
    m.responder(&p).err().unwrap_or_else(|| panic!("devia recusar: {p}"))
}

fn fazer(m: &mut Motor, id: &str, p: Value) -> Value {
    pedir(m, json!({"pedido": "fazer", "id": id, "p": p}))["resultado"].clone()
}

/// Uma página de 300 × 400 pontos vista a 200 %, com o canto dela em (50, 30) no ecrã e a letra da marca.
fn aberto() -> Motor {
    let mut m = Motor::novo(Some(Path::new(LETRAS)));
    pedir(&mut m, json!({"pedido": "novo", "largura": 300, "altura": 400, "frente": false, "margens": [20, 20, 20, 20], "sangria": [9, 9, 9, 9], "letra": {"fontFamily": "Montserrat", "fontStyle": "Bold", "size": 12}}));
    let canto = m.sessao.layout().slots[0].bounds.origin();
    pedir(&mut m, json!({"pedido": "quadro", "vista": {"x": canto.x - 25.0, "y": canto.y - 15.0, "zoom": 2, "largura": 800, "altura": 900}}));
    // As linhas de base e o centro da página também prendem: aqui mede-se o que o rato pediu.
    (m.vista.encaixar_nas_guias, m.vista.guias_inteligentes) = (false, false);
    m
}

/// O sítio do ecrã de um ponto da página.
fn e(x: f64, y: f64) -> (f64, f64) {
    (50.0 + 2.0 * x, 30.0 + 2.0 * y)
}

fn um(m: &mut Motor, t: &str, p: (f64, f64), teclas: &str) -> Value {
    pedir(m, json!({"pedido": "ponteiro", "eventos": [{"t": t, "x": p.0, "y": p.1, "m": teclas}]}))
}

fn gesto(m: &mut Motor, pontos: &[(f64, f64)]) -> Value {
    um(m, "passa", pontos[0], "");
    um(m, "baixo", pontos[0], "");
    for p in &pontos[1..] {
        um(m, "arrasta", *p, "");
    }
    um(m, "cima", *pontos.last().unwrap(), "")
}

fn ferramenta(m: &mut Motor, id: &str) {
    assert_eq!(pedir(m, json!({"pedido": "ferramenta", "id": id}))["ferramenta"], id);
}

fn doc(m: &Motor) -> &Document {
    &m.sessao.active().unwrap().doc
}

fn escolhido(m: &Motor) -> ItemId {
    let s = &m.sessao.active().unwrap().selection;
    assert_eq!(s.items.len(), 1, "{:?}", s.items);
    s.items[0]
}

fn caixa(m: &Motor, id: ItemId) -> [f64; 4] {
    let r = doc(m).item(id).unwrap();
    let b = r.xf.transform_rect_bbox(r.path.to_bezpath().control_box());
    [b.x0, b.y0, b.x1, b.y1]
}

fn perto(a: [f64; 4], b: [f64; 4]) {
    assert!(a.iter().zip(b).all(|(a, b)| (a - b).abs() < 0.05), "{a:?} não é {b:?}");
}

fn historia(m: &Motor, id: ItemId) -> String {
    let Content::Text(t) = &doc(m).item(id).unwrap().content else { panic!("não é texto") };
    doc(m).story(t.story).unwrap().text.clone()
}

/// Uma caixa de texto feita com o rato, com texto escrito lá dentro. Fica escolhida, com a ferramenta de selecção.
fn com_texto(m: &mut Motor, r: [f64; 4], t: &str) -> ItemId {
    ferramenta(m, "type");
    let q = gesto(m, &[e(r[0], r[1]), e((r[0] + r[2]) / 2.0, (r[1] + r[3]) / 2.0), e(r[2], r[3])]);
    assert_eq!(q["escreve"], true, "a caixa nova fica pronta a escrever");
    pedir(m, json!({"pedido": "texto", "texto": t}));
    ferramenta(m, "selection");
    escolhido(m)
}

fn marcas<'a>(q: &'a Value, k: &str) -> Vec<&'a Value> {
    [&q["marcas"], &q["guias"]].into_iter().flat_map(|l| l.as_array().unwrap()).filter(|g| g["k"] == k).collect()
}

/// A prova pedida: a caixa nasce com o rato, mostra as pegas, muda de tamanho por uma pega, anda, e desfaz-se tudo.
#[test]
fn o_rato_faz_a_caixa_e_as_pegas_mudam_na() {
    let mut m = aberto();
    let id = com_texto(&mut m, [40.0, 50.0, 160.0, 110.0], "Olá");
    perto(caixa(&m, id), [40.0, 50.0, 160.0, 110.0]);
    assert_eq!(historia(&m, id).trim_end(), "Olá");
    let q = pedir(&mut m, json!({"pedido": "quadro"}));
    let c = marcas(&q, "caixa");
    assert_eq!(c.len(), 1, "{}", q["marcas"]);
    let pegas: Vec<(f64, f64)> = c[0]["p"].as_array().unwrap().iter().map(|p| (p[0].as_f64().unwrap(), p[1].as_f64().unwrap())).collect();
    assert_eq!(pegas.len(), 8);
    let canto = e(160.0, 110.0);
    assert!(pegas.iter().any(|p| (p.0 - canto.0).abs() < 1.0 && (p.1 - canto.1).abs() < 1.0), "{pegas:?}");

    gesto(&mut m, &[canto, e(180.0, 130.0), e(210.0, 170.0)]);
    perto(caixa(&m, id), [40.0, 50.0, 210.0, 170.0]);
    // Pelo meio, a meio do gesto o motor diz que está ocupado e o cursor muda.
    um(&mut m, "baixo", e(100.0, 150.0), "");
    let meio = um(&mut m, "arrasta", e(110.0, 163.0), "");
    assert_eq!(meio["ocupada"], true);
    assert!(!meio["cursor"].is_null());
    um(&mut m, "arrasta", e(123.0, 163.0), "");
    um(&mut m, "cima", e(123.0, 163.0), "");
    perto(caixa(&m, id), [63.0, 63.0, 233.0, 183.0]);
    fazer(&mut m, "edit.undo", json!({}));
    perto(caixa(&m, id), [40.0, 50.0, 210.0, 170.0]);
    fazer(&mut m, "edit.undo", json!({}));
    perto(caixa(&m, id), [40.0, 50.0, 160.0, 110.0]);
    fazer(&mut m, "edit.redo", json!({}));
    perto(caixa(&m, id), [40.0, 50.0, 210.0, 170.0]);
}

/// As margens, a sangria e as guias vêem-se; um objecto levado para perto de uma guia pára nela.
#[test]
fn as_guias_vem_se_e_prendem() {
    let mut m = aberto();
    let id = com_texto(&mut m, [40.0, 50.0, 100.0, 90.0], "A");
    m.vista.encaixar_nas_guias = true;
    fazer(&mut m, "guide.add", json!({"orientation": "vertical", "position": 150}));
    let q = pedir(&mut m, json!({"pedido": "quadro"}));
    let ques: Vec<&str> = marcas(&q, "traco").iter().filter_map(|t| t["que"].as_str()).collect();
    for que in ["folha", "sangria", "margem", "guia-escolhida"] {
        assert!(ques.contains(&que), "falta «{que}» em {ques:?}");
    }
    // O lado esquerdo ficaria em 151,5: a guia está a 150 e puxa-o.
    gesto(&mut m, &[e(70.0, 70.0), e(120.0, 70.0), e(181.5, 70.0)]);
    assert!((caixa(&m, id)[0] - 150.0).abs() < 0.05, "{:?}", caixa(&m, id));
}

/// O copiar e colar que em Windows falhava no programa deles: aqui quem fala com o Windows é o ecrã.
#[test]
fn copiar_e_colar_texto_e_objectos() {
    let mut m = aberto();
    let a = com_texto(&mut m, [40.0, 50.0, 160.0, 90.0], "Verniz gel");
    let b = com_texto(&mut m, [40.0, 150.0, 260.0, 220.0], "");
    // Uma palavra marcada com o rato, a dois cliques.
    ferramenta(&mut m, "type");
    um(&mut m, "duplo", e(50.0, 58.0), "");
    um(&mut m, "cima", e(50.0, 58.0), "");
    assert_eq!(fazer(&mut m, "edit.copy", json!({}))["text"].as_str().unwrap().trim(), "Verniz");
    gesto(&mut m, &[e(60.0, 170.0)]);
    fazer(&mut m, "edit.paste", json!({"text": "Verniz"}));
    assert_eq!(historia(&m, b).trim(), "Verniz");
    // O que vem de outro programa, com acentos e parágrafos.
    fazer(&mut m, "edit.paste", json!({"text": " às cores\nCoração"}));
    assert_eq!(historia(&m, b).trim_end().split(['\n', '\r', '\u{2029}']).collect::<Vec<_>>(), ["Verniz às cores", "Coração"]);
    assert_eq!(historia(&m, a).trim(), "Verniz gel");
    // Uma caixa inteira.
    ferramenta(&mut m, "selection");
    gesto(&mut m, &[e(150.0, 85.0)]);
    assert_eq!(escolhido(&m), a);
    fazer(&mut m, "edit.copy", json!({}));
    fazer(&mut m, "edit.pasteInPlace", json!({}));
    let c = escolhido(&m);
    assert_ne!(c, a);
    perto(caixa(&m, c), caixa(&m, a));
    assert_eq!(historia(&m, c).trim(), "Verniz gel");
}

const COMPRIDO: &str = "A cor aguenta três semanas sem lascar e sai em dez minutos, sem limar a unha natural. ";

/// Texto que não cabe corre para a caixa seguinte, ligada pela porta com o rato.
#[test]
fn as_caixas_ligam_se_pela_porta() {
    let mut m = aberto();
    let b = com_texto(&mut m, [40.0, 200.0, 260.0, 380.0], "");
    let a = com_texto(&mut m, [40.0, 50.0, 160.0, 100.0], &COMPRIDO.repeat(4));
    let q = pedir(&mut m, json!({"pedido": "quadro"}));
    let portas: Vec<_> = marcas(&q, "porta").into_iter().filter(|p| p["estado"] == "excede").collect();
    assert_eq!(portas.len(), 1);
    let p = (portas[0]["p"][0].as_f64().unwrap(), portas[0]["p"][1].as_f64().unwrap());
    gesto(&mut m, &[p]);
    gesto(&mut m, &[e(100.0, 300.0)]);
    let Content::Text(ta) = &doc(&m).item(a).unwrap().content else { panic!() };
    assert_eq!(doc(&m).story(ta.story).unwrap().frames, [a, b]);
    assert_eq!(m.problemas().unwrap(), []);
}

/// Texto cortado ou letra em falta: nada sai sem alguém o aceitar, e o aceite de um não serve para outro.
#[test]
fn nao_exporta_texto_cortado_nem_letra_em_falta() {
    let pasta = tempfile::tempdir().unwrap();
    let c = pasta.path().join("a.pdf");
    let mut m = aberto();
    com_texto(&mut m, [40.0, 50.0, 160.0, 80.0], &COMPRIDO.repeat(4));
    let r = erro(&mut m, json!({"pedido": "exportar", "caminho": c}));
    assert_eq!(r.codigo, "por_resolver");
    let falta: Value = serde_json::from_str(&r.detalhe).unwrap();
    assert_eq!(falta[0]["codigo"], "texto_nao_cabe");
    assert!(falta[0]["quantas"].as_u64().unwrap() > 200);
    assert_eq!(falta[0]["pagina"], "1");
    assert!(!c.exists());
    let chave = falta[0]["chave"].clone();
    // Mais texto: o que se tinha aceitado já não é este problema.
    ferramenta(&mut m, "type");
    gesto(&mut m, &[e(60.0, 60.0)]);
    pedir(&mut m, json!({"pedido": "texto", "texto": "E mais isto. "}));
    assert_eq!(erro(&mut m, json!({"pedido": "exportar", "caminho": c, "aceites": [chave]})).codigo, "por_resolver");
    let r = erro(&mut m, json!({"pedido": "exportar", "caminho": c}));
    let chave = serde_json::from_str::<Value>(&r.detalhe).unwrap()[0]["chave"].clone();
    pedir(&mut m, json!({"pedido": "exportar", "caminho": c, "aceites": [chave]}));
    assert!(std::fs::read(&c).unwrap().starts_with(b"%PDF"));

    let mut m = aberto();
    com_texto(&mut m, [40.0, 50.0, 260.0, 180.0], "Letra que não existe");
    fazer(&mut m, "type.char", json!({"attrs": {"fontFamily": "Letra Que Ninguém Tem"}}));
    let r = erro(&mut m, json!({"pedido": "exportar", "caminho": pasta.path().join("b.pdf")}));
    assert_eq!(r.codigo, "por_resolver");
    assert!(r.detalhe.contains("letra_em_falta:Letra Que Ninguém Tem"), "{}", r.detalhe);
}

#[test]
fn o_pdf_da_grafica_leva_sangria_e_marcas() {
    let pasta = tempfile::tempdir().unwrap();
    let (ecra, papel) = (pasta.path().join("e.pdf"), pasta.path().join("p.pdf"));
    let mut m = aberto();
    com_texto(&mut m, [40.0, 50.0, 260.0, 180.0], "Olá");
    pedir(&mut m, json!({"pedido": "exportar", "caminho": ecra}));
    pedir(&mut m, json!({"pedido": "exportar", "caminho": papel, "opcoes": {"impressao": true}}));
    // As medidas das caixas estão à vista no PDF: a folha é maior do que a página e a sangria tem 9 pontos.
    let caixas = |c: &Path, nome: &str| -> Vec<f64> {
        let b = std::fs::read(c).unwrap();
        let t = String::from_utf8_lossy(&b).into_owned();
        let i = t.find(nome).unwrap_or_else(|| panic!("sem {nome}"));
        t[i..].split(['[', ']']).nth(1).unwrap().split_whitespace().map(|n| n.parse().unwrap()).collect()
    };
    let lado = |c: &[f64]| (c[2] - c[0], c[3] - c[1]);
    assert_eq!(lado(&caixas(&ecra, "/MediaBox")), (300.0, 400.0));
    let (folha, corte, sangria) = (caixas(&papel, "/MediaBox"), caixas(&papel, "/TrimBox"), caixas(&papel, "/BleedBox"));
    let perto = |a: (f64, f64), b: (f64, f64)| (a.0 - b.0).abs() < 0.1 && (a.1 - b.1).abs() < 0.1;
    assert!(perto(lado(&corte), (300.0, 400.0)), "{corte:?}");
    assert!(perto(lado(&sangria), (318.0, 418.0)), "{sangria:?}");
    assert!(lado(&folha).0 > 330.0, "não há espaço para as marcas: {folha:?}");
}

/// Guarda, reabre e fica igual; e o que faltava gravar grava-se se o editor fechar sem se despedir.
#[test]
fn guarda_reabre_e_nada_se_perde() {
    let pasta = tempfile::tempdir().unwrap();
    let c = pasta.path().join("catálogo.hnpagina");
    let mut m = aberto();
    let id = com_texto(&mut m, [40.0, 50.0, 260.0, 180.0], "Antes");
    fazer(&mut m, "style.paragraph.create", json!({"name": "Título", "chars": {"size": 30}}));
    pedir(&mut m, json!({"pedido": "guardar", "caminho": c}));
    let mut outro = Motor::novo(None);
    pedir(&mut outro, json!({"pedido": "abrir", "caminho": c}));
    assert_eq!(historia(&outro, id), historia(&m, id));
    perto(caixa(&outro, id), caixa(&m, id));
    assert!(pedir(&mut outro, json!({"pedido": "estado"}))["estilos"].to_string().contains("Título"));

    fazer(&mut m, "transform.move", json!({"dx": 10, "dy": 0}));
    m.gravar_o_que_falta();
    let mut outro = Motor::novo(None);
    pedir(&mut outro, json!({"pedido": "abrir", "caminho": c}));
    perto(caixa(&outro, id), [50.0, 50.0, 270.0, 180.0]);
}

/// Um ficheiro do InDesign fica à espera; o que está aberto só sai quando se aceita, e o original nunca se perde.
#[test]
fn um_idml_diz_primeiro_o_que_se_perde() {
    let pasta = tempfile::tempdir().unwrap();
    let c = pasta.path().join("a.idml");
    let mut m = aberto();
    com_texto(&mut m, [40.0, 50.0, 260.0, 180.0], "Do outro lado");
    pedir(&mut m, json!({"pedido": "exportar", "caminho": c}));
    let original = std::fs::read(&c).unwrap();

    let mut m = aberto();
    let meu = com_texto(&mut m, [40.0, 50.0, 260.0, 180.0], "O meu");
    let r = pedir(&mut m, json!({"pedido": "abrir", "caminho": c}));
    assert_eq!(r["espera"], true);
    assert_eq!(historia(&m, meu).trim(), "O meu");
    pedir(&mut m, json!({"pedido": "recusar"}));
    assert_eq!(historia(&m, meu).trim(), "O meu");
    pedir(&mut m, json!({"pedido": "abrir", "caminho": c}));
    pedir(&mut m, json!({"pedido": "aceitar"}));
    assert!(doc(&m).stories.values().any(|h| h.text.trim() == "Do outro lado"));
    assert_eq!(erro(&mut m, json!({"pedido": "exportar", "caminho": c})).codigo, "e_o_original");
    assert_eq!(std::fs::read(&c).unwrap(), original);
}

/// Texto justificado com espaço a mais entre letras é o que muda de linha: ao abrir do InDesign diz-se quantos parágrafos são.
#[test]
fn o_justificado_conta_se_ao_abrir() {
    let pasta = tempfile::tempdir().unwrap();
    let c = pasta.path().join("j.idml");
    let mut m = aberto();
    com_texto(&mut m, [40.0, 50.0, 260.0, 180.0], "Um parágrafo");
    for (justo, quantos) in [(false, 0), (true, 1)] {
        let align = if justo { "leftJustified" } else { "left" };
        fazer(&mut m, "style.paragraph.edit", json!({"name": designcraft_doc::BASIC_PARAGRAPH, "para": {"align": align}}));
        pedir(&mut m, json!({"pedido": "exportar", "caminho": c, "sobrepor": [c]}));
        assert_eq!(Motor::novo(Some(Path::new(LETRAS))).responder(&json!({"pedido": "abrir", "caminho": c})).unwrap().valor["justificados"], quantos);
    }
}

#[test]
fn a_lista_das_letras_traz_a_da_marca_com_os_estilos() {
    let l = pedir(&mut aberto(), json!({"pedido": "letras"}));
    let m = l["letras"].as_array().unwrap().iter().find(|x| x["familia"] == "Montserrat").unwrap();
    for e in ["Regular", "Italic", "Bold"] {
        assert!(m["estilos"].as_array().unwrap().iter().any(|x| x == e), "{m}");
    }
}

/// O número de página escrito na mestra aparece em cada página, e uma tabela põe-se no texto.
#[test]
fn mestras_numeracao_e_tabelas() {
    let mut m = aberto();
    fazer(&mut m, "layout.pages.insert", json!({"count": 2}));
    fazer(&mut m, "layout.parents.edit", json!({"on": true}));
    assert_eq!(pedir(&mut m, json!({"pedido": "quadro"}))["mestras"], true);
    com_texto(&mut m, [130.0, 370.0, 200.0, 392.0], "");
    ferramenta(&mut m, "type");
    gesto(&mut m, &[e(150.0, 380.0)]);
    fazer(&mut m, "text.insert", json!({"text": "\u{e000}", "raw": true}));
    fazer(&mut m, "layout.parents.edit", json!({"on": false}));
    let est = pedir(&mut m, json!({"pedido": "estado"}));
    assert_eq!(est["paginas"], 3);
    assert_eq!(est["folhas"].as_array().unwrap().len(), 3);
    let pasta = tempfile::tempdir().unwrap();
    let c = pasta.path().join("n.pdf");
    pedir(&mut m, json!({"pedido": "exportar", "caminho": c}));

    com_texto(&mut m, [40.0, 50.0, 260.0, 300.0], "");
    ferramenta(&mut m, "type");
    gesto(&mut m, &[e(60.0, 60.0)]);
    fazer(&mut m, "table.insert", json!({"rows": 3, "cols": 2, "headerRows": 1}));
    let q = pedir(&mut m, json!({"pedido": "texto", "texto": "Referência"}));
    assert_eq!(q["texto"], true);
    assert_eq!(m.problemas().unwrap(), []);
}

/// Os comandos nunca tocam em ficheiros: abrir, gravar e exportar têm pedidos próprios.
#[test]
fn os_comandos_nao_escrevem_no_disco() {
    let mut m = aberto();
    let pasta = tempfile::tempdir().unwrap();
    let alvo = pasta.path().join("a.pdf");
    assert!(m.responder(&json!({"pedido": "fazer", "id": "file.exportPdf", "p": {"path": alvo}})).is_err());
    assert!(!alvo.exists());
}

#[test]
fn a_miniatura_tem_a_medida_pedida() {
    let mut m = aberto();
    let r = m.responder(&json!({"pedido": "miniatura", "folha": 0, "lado": 96})).unwrap();
    assert_eq!((r.valor["largura"].as_u64(), r.valor["altura"].as_u64()), (Some(72), Some(96)));
    assert_eq!(r.dados.len(), 72 * 96 * 4);
}

#[test]
fn a_letra_escolhida_com_o_cursor_parado_vale_para_o_que_se_escreve() {
    let mut m = aberto();
    let id = com_texto(&mut m, [40.0, 40.0, 200.0, 200.0], "Antes ");
    let story = doc(&m).item(id).unwrap().text_frame().unwrap().story.0;
    ferramenta(&mut m, "type");
    fazer(&mut m, "text.select", json!({"story": story, "anchor": 6, "focus": 6}));
    fazer(&mut m, "type.char", crate::cursor::attrs(20.0));
    assert_eq!(pedir(&mut m, json!({"pedido": "estado"}))["texto"]["letra"]["size"], 20.0);
    pedir(&mut m, json!({"pedido": "texto", "texto": "grande"}));
    pedir(&mut m, json!({"pedido": "texto", "texto": "!"}));
    assert_eq!(historia(&m, id), "Antes grande!");
    let tamanho = |m: &mut Motor, i: usize| {
        let h = doc(m).item(id).unwrap().text_frame().unwrap().story;
        fazer(m, "text.select", json!({"story": h.0, "anchor": i, "focus": i + 1}));
        pedir(m, json!({"pedido": "estado"}))["texto"]["letra"]["size"].as_f64().unwrap()
    };
    assert_eq!((tamanho(&mut m, 0), tamanho(&mut m, 6), tamanho(&mut m, 12)), (12.0, 20.0, 20.0));
    // Escrever e dar a letra é um passo só, e sair dali esquece a escolha.
    pedir(&mut m, json!({"pedido": "fazer", "id": "edit.undo"}));
    pedir(&mut m, json!({"pedido": "fazer", "id": "edit.undo"}));
    assert_eq!(historia(&m, id), "Antes ");
}

/// Uma imagem de um píxel, para pôr na página.
fn imagem_de_prova(nome: &str) -> String {
    let c = std::env::temp_dir().join(format!("hn-pagina-{}-{nome}.svg", std::process::id()));
    std::fs::write(&c, r##"<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="#c00"/></svg>"##).unwrap();
    c.to_string_lossy().into_owned()
}

/// Um caderno de quatro páginas de frente, visto de longe, com a folha `i` ao centro.
fn caderno(ver: usize) -> Motor {
    let mut m = Motor::novo(Some(Path::new(LETRAS)));
    pedir(&mut m, json!({"pedido": "novo", "largura": 300, "altura": 400, "paginas": 4, "frente": true, "margens": [20, 20, 20, 20]}));
    ver_folha(&mut m, ver);
    m
}

fn ver_folha(m: &mut Motor, i: usize) {
    let c = m.sessao.layout().slots[i].bounds.center();
    pedir(m, json!({"pedido": "quadro", "vista": {"x": c.x - 400.0, "y": c.y - 400.0, "zoom": 1, "largura": 800, "altura": 800}}));
}

fn quantos_em(m: &Motor, onde: SpreadRef) -> usize {
    doc(m).spread(onde).unwrap().items.len()
}

#[test]
fn colar_junta_sempre_e_so_quem_pede_para_trocar_troca() {
    let mut m = aberto();
    let f = imagem_de_prova("varias");
    let quantas = |m: &Motor| quantos_em(m, SpreadRef::Doc(0));
    for _ in 0..3 {
        pedir(&mut m, json!({"pedido": "colocar", "caminho": f}));
    }
    // Mexer-lhe não muda nada: a seguinte continua a juntar-se.
    fazer(&mut m, "transform.set", json!({"x": 30, "content": false}));
    pedir(&mut m, json!({"pedido": "colocar", "caminho": f}));
    assert_eq!(quantas(&m), 4);
    pedir(&mut m, json!({"pedido": "colocar", "caminho": f, "trocar": true}));
    assert_eq!(quantas(&m), 4);
    fazer(&mut m, "edit.deselectAll", json!({}));
    for _ in 0..30 {
        pedir(&mut m, json!({"pedido": "colocar", "caminho": f}));
    }
    assert_eq!(quantas(&m), 34);
    // Trinta de uma vez: nenhuma em cima de outra, e todas na página.
    let mut sitios: Vec<(i64, i64)> = doc(&m).spread(SpreadRef::Doc(0)).unwrap().items.iter().skip(4).map(|i| {
        let b = i.visible_bounds();
        assert!(b.x0 > 0.0 && b.x0 < 300.0 && b.y0 < 400.0, "saiu da página: {b:?}");
        (b.x0.round() as i64, b.y0.round() as i64)
    }).collect();
    sitios.sort();
    sitios.dedup();
    assert_eq!(sitios.len(), 30);
    std::fs::remove_file(f).unwrap();
}

#[test]
fn a_imagem_fica_na_mestra_que_se_esta_a_ver() {
    let mut m = caderno(0);
    let f = imagem_de_prova("mestra");
    fazer(&mut m, "layout.parents.edit", json!({"on": true}));
    assert!(m.sessao.active().unwrap().editing_parents, "não passou às mestras");
    ver_folha(&mut m, 0);
    pedir(&mut m, json!({"pedido": "colocar", "caminho": f}));
    assert_eq!((quantos_em(&m, SpreadRef::Parent(0)), quantos_em(&m, SpreadRef::Doc(0))), (1, 0));
    std::fs::remove_file(f).unwrap();
}

#[test]
fn seleccionar_tudo_e_colar_ficam_na_folha_a_vista() {
    let mut m = caderno(1);
    for s in [0, 1, 1, 2] {
        fazer(&mut m, "frame.create", json!({"spread": s, "rect": [320, 50, 380, 100]}));
    }
    let q = pedir(&mut m, json!({"pedido": "fazer", "id": "edit.selectAll", "p": {"folha": 1}}));
    assert_eq!(q["seleccao"].as_array().map(Vec::len).unwrap_or_else(|| m.sessao.active().unwrap().selection.items.len()), 2);
    fazer(&mut m, "edit.clear", json!({}));
    assert_eq!([0, 1, 2].map(|i| quantos_em(&m, SpreadRef::Doc(i))), [1, 0, 1]);
}

#[test]
fn o_x_e_o_y_contam_da_pagina_seja_qual_for_a_regua_do_documento() {
    for regua in ["spread", "page", "spine"] {
        let mut m = caderno(1);
        fazer(&mut m, "document.preferences", json!({"rulerOrigin": regua}));
        // Na página da direita da folha dupla, que começa nos 300 pontos.
        fazer(&mut m, "frame.create", json!({"spread": 1, "rect": [350, 50, 410, 100]}));
        let l = pedir(&mut m, json!({"pedido": "estado"}))["lugar"].clone();
        let n = |k: &str, i: usize| l[k][i].as_f64().unwrap();
        assert_eq!(n("pagina", 0), 300.0, "{regua}");
        // O que o ecrã manda para «X = 30, Y = 40» a contar do canto da página.
        fazer(&mut m, "transform.set", json!({"x": 30.0 + n("pagina", 0) - n("regua", 0), "y": 40.0 + n("pagina", 1) - n("regua", 1), "ref": 0, "content": false}));
        let c = pedir(&mut m, json!({"pedido": "estado"}))["lugar"]["caixa"].clone();
        assert!((c[0].as_f64().unwrap() - 330.0).abs() < 0.01 && (c[1].as_f64().unwrap() - 40.0).abs() < 0.01, "{regua}: {c}");
    }
}

#[test]
fn o_que_se_copiou_cola_se_noutro_documento() {
    let mut m = caderno(0);
    let id = fazer(&mut m, "frame.create", json!({"rect": [50, 50, 90, 90]}))["id"].clone();
    fazer(&mut m, "selection.set", json!({"ids": [id]}));
    fazer(&mut m, "edit.copy", json!({}));
    pedir(&mut m, json!({"pedido": "novo", "largura": 300, "altura": 400, "paginas": 2, "frente": false}));
    fazer(&mut m, "edit.paste", json!({"spread": 1}));
    assert_eq!((quantos_em(&m, SpreadRef::Doc(0)), quantos_em(&m, SpreadRef::Doc(1))), (0, 1));
}

#[test]
fn texto_cortado_numa_tabela_dentro_de_outra_tambem_trava() {
    let mut m = aberto();
    let id = fazer(&mut m, "frame.create", json!({"rect": [20, 20, 280, 380], "content": "text", "text": "x"}))["id"].as_u64().unwrap();
    let historia = doc(&m).item(ItemId(id)).and_then(|i| i.text_frame()).unwrap().story.0;
    fazer(&mut m, "text.select", json!({"story": historia, "anchor": 0, "focus": 0}));
    fazer(&mut m, "table.insert", json!({"rows": 1, "cols": 1}));
    fazer(&mut m, "table.insert", json!({"rows": 1, "cols": 1}));
    fazer(&mut m, "table.setRowHeight", json!({"height": 14, "mode": "exactly"}));
    pedir(&mut m, json!({"pedido": "texto", "texto": "Uma frase comprida que não cabe de maneira nenhuma numa linha só desta célula, nem que se queira muito."}));
    fazer(&mut m, "table.setCell", json!({"fill": "[Black]"}));
    let t = pedir(&mut m, json!({"pedido": "estado"}))["celula"].clone();
    assert_eq!(t["fundo"], "[Black]");
    let v = m.problemas().unwrap();
    assert!(v.iter().any(|p| p.codigo == "celula_cheia"), "{:?}", v.iter().map(|p| p.codigo).collect::<Vec<_>>());
}

#[test]
fn a_cor_da_celula_so_se_diz_quando_e_a_de_todas() {
    let mut m = aberto();
    let id = fazer(&mut m, "frame.create", json!({"rect": [20, 20, 280, 380], "content": "text", "text": "x"}))["id"].as_u64().unwrap();
    let historia = doc(&m).item(ItemId(id)).and_then(|i| i.text_frame()).unwrap().story.0;
    fazer(&mut m, "text.select", json!({"story": historia, "anchor": 0, "focus": 0}));
    fazer(&mut m, "table.insert", json!({"rows": 1, "cols": 3}));
    fazer(&mut m, "table.setCell", json!({"fill": "[Black]", "stroke": {"weight": 0}}));
    let ler = |m: &mut Motor| pedir(m, json!({"pedido": "estado"}))["celula"].clone();
    // Sem espessura não há traço, mesmo com cor.
    assert_eq!(ler(&mut m), json!({"fundo": "[Black]", "traco": "[None]"}));
    fazer(&mut m, "table.selectRow", json!({}));
    assert_eq!(ler(&mut m)["fundo"], Value::Null);
    fazer(&mut m, "table.setCell", json!({"fill": "[Black]", "stroke": {"color": "[Black]", "weight": 0.5}}));
    assert_eq!(ler(&mut m), json!({"fundo": "[Black]", "traco": "[Black]"}));
}

#[test]
fn o_numero_de_pagina_que_nao_cabe_na_mestra_trava_e_diz_se_qual() {
    let mut m = caderno(0);
    fazer(&mut m, "frame.create", json!({"spread": {"kind": "parent", "index": 0}, "rect": [20, 370, 60, 374], "content": "text", "text": "\u{e000}"}));
    let v = m.problemas().unwrap();
    let p = v.iter().find(|p| p.codigo == "numero_nao_cabe").expect("não avisou");
    assert!(p.grave && p.pagina.is_none());
    assert_eq!((p.detalhe.as_str(), p.mestra.is_some()), ("#", true));
    // Com o número à vista e só linhas vazias de fora, não se diz que ele falta.
    let mut m = caderno(0);
    fazer(&mut m, "frame.create", json!({"spread": {"kind": "parent", "index": 0}, "rect": [20, 370, 60, 386], "content": "text", "text": "\u{e000}\n\n\n"}));
    let v = m.problemas().unwrap();
    assert!(v.iter().all(|p| p.codigo != "numero_nao_cabe" && !p.grave), "{:?}", v.iter().map(|p| p.codigo).collect::<Vec<_>>());
    assert!(v.iter().any(|p| p.codigo == "texto_nao_cabe"), "as linhas vazias deviam ficar de fora");
}

#[test]
fn uma_cor_em_uso_nao_se_apaga() {
    let mut m = aberto();
    for nome in ["Azul", "Verde", "Livre"] {
        fazer(&mut m, "swatch.create", json!({"name": nome, "color": "#1e4491"}));
    }
    fazer(&mut m, "frame.create", json!({"spread": 0, "rect": [20, 20, 60, 60]}));
    fazer(&mut m, "object.fill", json!({"swatch": "Azul"}));
    fazer(&mut m, "edit.deselectAll", json!({}));
    com_texto(&mut m, [40.0, 100.0, 260.0, 180.0], "Preço");
    fazer(&mut m, "type.char", json!({"attrs": {"fill": "Verde"}}));
    // Sem nada escolhido fica para o próximo objecto: isso não conta como uso.
    fazer(&mut m, "edit.deselectAll", json!({}));
    fazer(&mut m, "object.fill", json!({"swatch": "Livre"}));
    let mut apagar = |n: &str| m.responder(&json!({"pedido": "fazer", "id": "swatch.delete", "p": {"name": n}})).map(drop).map_err(|e| e.codigo);
    assert_eq!(apagar("Azul"), Err("cor_em_uso".into()));
    assert_eq!(apagar("Verde"), Err("cor_em_uso".into()));
    assert_eq!(apagar("Livre"), Ok(()));
    // Dizendo por qual se troca, apaga-se, e desfaz-se num passo só.
    fazer(&mut m, "swatch.delete", json!({"name": "Azul", "por": "Verde"}));
    let cor = |m: &Motor| doc(m).spread(SpreadRef::Doc(0)).unwrap().items[0].fill.swatch.clone();
    assert_eq!((cor(&m), doc(&m).swatch("Azul").is_some()), ("Verde".into(), false));
    fazer(&mut m, "edit.undo", json!({}));
    assert_eq!((cor(&m), doc(&m).swatch("Azul").is_some()), ("Azul".into(), true));
    // Um degradê guarda a cor que mostra: não prende a amostra. Quando se troca, troca também nele.
    fazer(&mut m, "swatch.create", json!({"name": "Rosa", "color": "#e8604c"}));
    fazer(&mut m, "swatch.create", json!({"name": "D", "gradient": {"stops": [{"location": 0, "swatch": "Rosa"}, {"location": 100, "swatch": "[Black]"}]}}));
    let degrade = |m: &Motor| json!(doc(m).swatch("D").unwrap().value).to_string();
    assert!(degrade(&m).contains("Rosa"));
    fazer(&mut m, "swatch.delete", json!({"name": "Rosa", "por": "Verde"}));
    assert!(degrade(&m).contains("Verde") && !degrade(&m).contains("Rosa"));
    fazer(&mut m, "edit.undo", json!({}));
    fazer(&mut m, "swatch.delete", json!({"name": "Rosa"}));
    // Um tom da própria cor não a pode substituir.
    m.sessao.edit(|d, _| {
        let mut tom = d.swatch("Azul").unwrap().clone();
        tom.name = "Tom".into();
        tom.value = designcraft_color::SwatchValue::Tint { base: "Azul".into(), tint: 0.5 };
        d.swatches.push(tom);
        Ok(())
    }).unwrap();
    let r = m.responder(&json!({"pedido": "fazer", "id": "swatch.delete", "p": {"name": "Azul", "por": "Tom"}})).map(drop).map_err(|e| e.codigo);
    assert_eq!(r, Err("pedido_invalido".into()));
}

#[test]
fn trocar_uma_directa_nao_mexe_na_tinta_da_que_fica() {
    let mut m = aberto();
    for nome in ["Velha", "Nova"] {
        fazer(&mut m, "swatch.create", json!({"name": nome, "spot": true, "color": {"c": 0, "m": 50, "y": 100, "k": 0}}));
    }
    fazer(&mut m, "ink.options", json!({"ink": "Velha", "toProcess": true}));
    fazer(&mut m, "swatch.delete", json!({"name": "Velha", "por": "Nova"}));
    assert!(doc(&m).inks.to_process.is_empty(), "{:?}", doc(&m).inks);
}

/// Que ligações e conversões ficam quando «Velha» se troca por «Nova».
fn tintas_depois(ligar: &[(&str, &str)], converter: &[&str]) -> (Vec<String>, Vec<String>) {
    let mut m = aberto();
    for nome in ["Velha", "Nova", "Terceira", "Ouro"] {
        fazer(&mut m, "swatch.create", json!({"name": nome, "spot": true, "color": {"c": 0, "m": 50, "y": 100, "k": 0}}));
    }
    for (a, b) in ligar {
        fazer(&mut m, "ink.options", json!({"ink": a, "alias": b}));
    }
    for n in converter {
        fazer(&mut m, "ink.options", json!({"ink": n, "toProcess": true}));
    }
    fazer(&mut m, "swatch.delete", json!({"name": "Velha", "por": "Nova"}));
    let t = &doc(&m).inks;
    (t.aliases.iter().map(|(a, b)| format!("{a}>{b}")).collect(), t.to_process.iter().map(|n| n.to_string()).collect())
}

#[test]
fn quem_estava_ligado_a_cor_apagada_sai_onde_saia() {
    let nada: Vec<String> = vec![];
    let l = |s: &str| vec![s.to_string()];
    // Saía na chapa da apagada: passa para a da que fica, também quando a que fica saía lá.
    assert_eq!(tintas_depois(&[("Terceira", "Velha")], &[]), (l("Terceira>Nova"), nada.clone()));
    assert_eq!(tintas_depois(&[("Terceira", "Velha"), ("Nova", "Velha")], &[]), (l("Terceira>Nova"), nada.clone()));
    // A que fica sai em quadricromia: a terceira fica com chapa sua.
    assert_eq!(tintas_depois(&[("Terceira", "Velha")], &["Nova"]), (nada.clone(), l("Nova")));
    // Pela apagada ia-se dar ao ouro, ou à quadricromia: continua.
    assert_eq!(tintas_depois(&[("Terceira", "Velha"), ("Velha", "Ouro")], &[]), (l("Terceira>Ouro"), nada.clone()));
    assert_eq!(tintas_depois(&[("Terceira", "Velha"), ("Velha", "Ouro")], &["Velha"]), (l("Terceira>Ouro"), nada));
    assert_eq!(tintas_depois(&[("Terceira", "Velha")], &["Velha"]), (vec![], l("Terceira")));
}

#[test]
fn a_cor_a_espera_do_que_se_escrever_tambem_se_troca() {
    let mut m = aberto();
    for nome in ["Coral", "Areia"] {
        fazer(&mut m, "swatch.create", json!({"name": nome, "color": "#e8604c"}));
    }
    ferramenta(&mut m, "type");
    gesto(&mut m, &[e(40.0, 50.0), e(100.0, 100.0), e(260.0, 180.0)]);
    fazer(&mut m, "type.char", json!({"attrs": {"fill": "Coral"}}));
    let r = m.responder(&json!({"pedido": "fazer", "id": "swatch.delete", "p": {"name": "Coral"}})).map(drop).map_err(|e| e.codigo);
    assert_eq!(r, Err("cor_em_uso".into()));
    fazer(&mut m, "swatch.delete", json!({"name": "Coral", "por": "Areia"}));
    pedir(&mut m, json!({"pedido": "texto", "texto": "a"}));
    assert_eq!(pedir(&mut m, json!({"pedido": "estado"}))["texto"]["letra"]["fill"], "Areia");
}

#[test]
fn mudar_varios_de_uma_vez_deixa_a_cada_um_o_que_e_dele() {
    let mut m = aberto();
    fazer(&mut m, "swatch.create", json!({"name": "Azul", "color": "#1e4491"}));
    let mut ids = Vec::new();
    for (x, forma, tam, cor) in [(20, "rounded", 5, "Azul"), (100, "bevel", 9, "[Black]")] {
        let id = fazer(&mut m, "frame.create", json!({"spread": 0, "rect": [x, 20, x + 60, 80]}))["id"].clone();
        fazer(&mut m, "object.cornerOptions", json!({"ids": [id], "shape": forma, "size": tam}));
        fazer(&mut m, "object.fill", json!({"ids": [id], "swatch": cor}));
        ids.push(id);
    }
    fazer(&mut m, "selection.set", json!({"ids": ids}));
    let ver = |m: &Motor| -> Vec<(Value, String)> { doc(m).spread(SpreadRef::Doc(0)).unwrap().items.iter().map(|i| (json!(i.corners)["corners"][0].clone(), i.fill.swatch.clone())).collect() };
    let antes = ver(&m);
    fazer(&mut m, "object.fill", json!({"tint": 0.5}));
    fazer(&mut m, "object.cornerOptions", json!({"size": 3}));
    let v = ver(&m);
    assert_eq!(v, [(json!({"shape": "rounded", "size": 3.0}), "Azul".into()), (json!({"shape": "bevel", "size": 3.0}), "[Black]".into())]);
    fazer(&mut m, "edit.undo", json!({}));
    assert_eq!(ver(&m), antes, "os cantos dos dois desfazem-se num passo só");
    fazer(&mut m, "edit.redo", json!({}));
    assert_eq!(ver(&m), v);
    fazer(&mut m, "edit.undo", json!({}));
    fazer(&mut m, "object.cornerOptions", json!({"shape": "inset"}));
    assert_eq!(ver(&m)[1].0, json!({"shape": "inset", "size": 9.0}));
}

#[test]
fn a_letra_muda_em_todas_as_celulas_escolhidas() {
    let mut m = aberto();
    com_texto(&mut m, [40.0, 50.0, 260.0, 180.0], "");
    ferramenta(&mut m, "type");
    gesto(&mut m, &[e(60.0, 60.0)]);
    fazer(&mut m, "table.insert", json!({"rows": 2, "cols": 3}));
    fazer(&mut m, "table.selectRow", json!({}));
    fazer(&mut m, "type.char", json!({"attrs": {"size": 31}}));
    let texto = serde_json::to_string(doc(&m)).unwrap();
    assert_eq!(texto.matches("\"size\":31.0").count(), 3, "as três células da linha, e mais nenhuma");
    assert!(m.sessao.active().unwrap().selection.cells.is_some());
    // O negrito pega nas cheias e nas vazias, e cada uma parte da letra que tem: o itálico de uma não se perde.
    let letras = |m: &Motor| -> Vec<String> {
        let c = m.sessao.active().unwrap().selection.cells.unwrap();
        let d = doc(m);
        let t = d.story(c.story).unwrap().find_table(c.table).unwrap();
        (0..3).map(|i| {
            let st = &t.cell(0, i).unwrap().text;
            d.styles.resolve_char(&d.styles.resolve_para(&st.paras[0]).1, &st.chars[0].format).font_style
        }).collect()
    };
    assert_eq!(letras(&m), ["Bold", "Bold", "Bold"]);
    fazer(&mut m, "type.bold", json!({}));
    assert_eq!(letras(&m), ["Regular", "Regular", "Regular"]);
    // Uma cheia e em itálico no meio das vazias.
    let c = m.sessao.active().unwrap().selection.cells.unwrap();
    let guardada = m.sessao.active().unwrap().selection.clone();
    m.sessao.edit(|d, _| {
        let st = d.text_story_mut(c.story, Some(designcraft_doc::CellAddr { table: c.table, row: 0, col: 1 })).unwrap();
        st.insert(0, "Preço");
        st.format_chars(0.."Preço".len(), |f| f.over.font_style = Some("Italic".into()));
        Ok(())
    }).unwrap();
    m.sessao.active_mut().unwrap().selection = guardada;
    fazer(&mut m, "type.bold", json!({}));
    assert_eq!(letras(&m), ["Bold", "Bold Italic", "Bold"]);
    fazer(&mut m, "edit.undo", json!({}));
    assert_eq!(letras(&m), ["Regular", "Italic", "Regular"], "num passo só");
}

#[test]
fn um_arrasto_sem_fim_nao_estorva_a_mudanca_dos_cantos() {
    let mut m = aberto();
    let id = fazer(&mut m, "frame.create", json!({"spread": 0, "rect": [20, 20, 80, 80]}))["id"].clone();
    fazer(&mut m, "object.fill", json!({"swatch": "[Black]"}));
    fazer(&mut m, "selection.set", json!({"ids": [id]}));
    ferramenta(&mut m, "selection");
    um(&mut m, "passa", e(50.0, 50.0), "");
    um(&mut m, "baixo", e(50.0, 50.0), "");
    um(&mut m, "arrasta", e(70.0, 70.0), "");
    assert!(m.sessao.active().unwrap().interaction.is_some(), "o arrasto está a meio");
    fazer(&mut m, "object.cornerOptions", json!({"size": 5, "shape": "rounded"}));
    um(&mut m, "arrasta", e(90.0, 90.0), "");
    um(&mut m, "cima", e(90.0, 90.0), "");
    assert_eq!(json!(doc(&m).spread(SpreadRef::Doc(0)).unwrap().items[0].corners)["corners"][0]["size"], 5.0);
}
