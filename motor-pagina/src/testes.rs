//! De ponta a ponta: o que o ecrã manda (rato e teclas, em píxeis) e o que fica no documento.

use super::*;
use designcraft_doc::{Content, ItemId};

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
fn o_justificado_e_espacado_conta_se_ao_abrir() {
    let pasta = tempfile::tempdir().unwrap();
    let c = pasta.path().join("j.idml");
    let mut m = aberto();
    com_texto(&mut m, [40.0, 50.0, 260.0, 180.0], "Um parágrafo");
    for (justo, quantos) in [(false, 0), (true, 1)] {
        let align = if justo { "leftJustified" } else { "left" };
        fazer(&mut m, "style.paragraph.edit", json!({"name": designcraft_doc::BASIC_PARAGRAPH, "para": {"align": align, "letterSpaceMax": 0.2}}));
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
