//! De ponta a ponta: o que o ecrã manda (rato e teclas, em píxeis) e o que fica no documento.

use super::*;
use craft_geom::{Anchor, AnchorKind};
use vectorcraft_doc::NodeKind;

fn pedir(m: &mut Motor, p: Value) -> Value {
    let r = m.responder(&p).unwrap_or_else(|e| panic!("{p}: {e:?}"));
    if let Some(t) = r.valor["tela"].as_array() {
        assert_eq!(r.dados.len() as u64, t[0].as_u64().unwrap() * t[1].as_u64().unwrap() * 4);
    }
    r.valor
}

/// Um A6 visto a 200 %, com o canto da prancheta em (50, 30) no ecrã.
fn aberto() -> Motor {
    let mut m = Motor::novo(None);
    pedir(&mut m, json!({"pedido": "novo", "largura": 300, "altura": 400, "vista": {"x": -25, "y": -15, "zoom": 2, "largura": 800, "altura": 900}}));
    m
}

fn gesto(m: &mut Motor, pontos: &[(f64, f64)], teclas: &str) -> Value {
    let (primeiro, ultimo) = (pontos[0], *pontos.last().unwrap());
    pedir(m, json!({"pedido": "ponteiro", "eventos": [{"t": "passa", "x": primeiro.0, "y": primeiro.1, "m": teclas}]}));
    pedir(m, json!({"pedido": "ponteiro", "eventos": [{"t": "baixo", "x": primeiro.0, "y": primeiro.1, "m": teclas}]}));
    for p in &pontos[1..] {
        pedir(m, json!({"pedido": "ponteiro", "eventos": [{"t": "arrasta", "x": p.0, "y": p.1, "m": teclas}]}));
    }
    pedir(m, json!({"pedido": "ponteiro", "eventos": [{"t": "cima", "x": ultimo.0, "y": ultimo.1, "m": teclas}]}))
}

fn ferramenta(m: &mut Motor, id: &str) {
    assert_eq!(pedir(m, json!({"pedido": "ferramenta", "id": id}))["ferramenta"], id);
}

fn ancoras(m: &Motor) -> Vec<Anchor> {
    let d = m.documento();
    let n = d.layers.iter().flat_map(|c| c.drawn_children()).last().expect("há um objecto");
    let NodeKind::Path { path, .. } = &n.kind else { panic!("não é um caminho: {:?}", n.kind) };
    path.anchors().map(|(.., a)| *a).collect()
}

fn perto(a: craft_geom::Point, x: f64, y: f64) -> bool {
    (a.x - x).abs() < 0.01 && (a.y - y).abs() < 0.01
}

/// A prova pedida: a caneta desenha, a selecção directa mexe num ponto e numa pega, e desfaz-se tudo.
#[test]
fn a_caneta_e_a_seleccao_directa_de_ponta_a_ponta() {
    let mut m = aberto();
    ferramenta(&mut m, "pen");
    gesto(&mut m, &[(150.0, 130.0)], "");
    // Um ponto arrastado sai com pegas: a guia da ferramenta tem de as mostrar a meio do gesto.
    pedir(&mut m, json!({"pedido": "ponteiro", "eventos": [{"t": "baixo", "x": 350, "y": 130}]}));
    let meio = pedir(&mut m, json!({"pedido": "ponteiro", "eventos": [{"t": "arrasta", "x": 400, "y": 180}]}));
    let tudo = format!("{}{}", meio["guias"], meio["marcas"]);
    assert!(tudo.contains("\"pega\""), "sem pegas a meio do gesto: {tudo}");
    assert_eq!(meio["ocupada"], true);
    pedir(&mut m, json!({"pedido": "ponteiro", "eventos": [{"t": "cima", "x": 400, "y": 180}]}));
    gesto(&mut m, &[(350.0, 430.0)], "");
    let fim = pedir(&mut m, json!({"pedido": "tecla", "tecla": "Enter"}));
    assert_eq!(fim["resultado"]["apanhada"], true);

    let a = ancoras(&m);
    assert_eq!(a.len(), 3);
    assert!(perto(a[0].p, 50.0, 50.0), "{:?}", a[0]);
    assert!(perto(a[1].p, 150.0, 50.0) && a[1].kind == AnchorKind::Smooth, "{:?}", a[1]);
    assert!(perto(a[1].h_out, 175.0, 75.0) && perto(a[1].h_in, 125.0, 25.0), "{:?}", a[1]);
    assert!(perto(a[2].p, 150.0, 200.0), "{:?}", a[2]);

    // Selecção directa: apanhar o último ponto e levá-lo.
    pedir(&mut m, json!({"pedido": "fazer", "id": "select.none"}));
    ferramenta(&mut m, "directSelection");
    let depois = gesto(&mut m, &[(350.0, 430.0), (360.0, 440.0), (450.0, 530.0)], "");
    let a = ancoras(&m);
    assert!(perto(a[2].p, 200.0, 250.0), "{:?}", a[2]);
    assert!(perto(a[0].p, 50.0, 50.0) && perto(a[1].p, 150.0, 50.0), "os outros pontos não se mexem");
    let marcas = depois["marcas"].as_array().unwrap();
    let cheias = marcas.iter().filter(|g| g["k"] == "ancora" && g["cheia"] == true).count();
    let vazias = marcas.iter().filter(|g| g["k"] == "ancora" && g["cheia"] == false).count();
    assert_eq!((cheias, vazias), (1, 2), "{marcas:?}");

    // E uma pega do ponto do meio.
    gesto(&mut m, &[(350.0, 130.0)], "");
    gesto(&mut m, &[(400.0, 180.0), (410.0, 180.0), (450.0, 130.0)], "");
    let a = ancoras(&m);
    assert!(perto(a[1].h_out, 200.0, 50.0), "{:?}", a[1]);

    pedir(&mut m, json!({"pedido": "fazer", "id": "edit.undo"}));
    assert!(perto(ancoras(&m)[1].h_out, 175.0, 75.0));
    pedir(&mut m, json!({"pedido": "fazer", "id": "edit.undo"}));
    assert!(perto(ancoras(&m)[2].p, 150.0, 200.0));
    pedir(&mut m, json!({"pedido": "fazer", "id": "edit.redo"}));
    assert!(perto(ancoras(&m)[2].p, 200.0, 250.0));
}

/// Os comandos nunca tocam em ficheiros: abrir, gravar e exportar têm pedidos próprios.
#[test]
fn os_comandos_nao_escrevem_no_disco() {
    let mut m = aberto();
    let pasta = tempfile::tempdir().unwrap();
    let alvo = pasta.path().join("a.svg");
    let r = m.responder(&json!({"pedido": "fazer", "id": "document.export", "p": {"path": alvo}}));
    assert!(r.is_err());
    assert!(!alvo.exists());
}

/// Um rectângulo vermelho de 100 × 50 pontos, feito com o rato.
fn com_rectangulo() -> Motor {
    let mut m = aberto();
    ferramenta(&mut m, "rectangle");
    gesto(&mut m, &[(150.0, 130.0), (200.0, 160.0), (350.0, 230.0)], "");
    pedir(&mut m, json!({"pedido": "fazer", "id": "paint.setFill", "p": {"color": "#d92d20"}}));
    m
}

fn objectos(m: &Motor) -> Vec<Value> {
    m.documento().layers.iter().flat_map(|c| c.drawn_children()).map(|n| serde_json::to_value(&**n).unwrap()).collect()
}

fn erro(m: &mut Motor, p: Value) -> String {
    m.responder(&p).err().unwrap_or_else(|| panic!("devia recusar: {p}")).codigo.to_string()
}

#[test]
fn guarda_reabre_e_fica_igual() {
    let pasta = tempfile::tempdir().unwrap();
    let c = pasta.path().join("a.hnvetor");
    let mut m = com_rectangulo();
    let antes = objectos(&m);
    assert_eq!(antes.len(), 1);
    pedir(&mut m, json!({"pedido": "guardar", "caminho": c}));
    let mut outro = Motor::novo(None);
    pedir(&mut outro, json!({"pedido": "abrir", "caminho": c}));
    assert_eq!(objectos(&outro), antes);
}

/// Se o editor fechar sem se despedir, o que se fez depois da última gravação não se perde.
#[test]
fn o_que_faltava_gravar_grava_se_ao_sair() {
    let pasta = tempfile::tempdir().unwrap();
    let c = pasta.path().join("a.hnvetor");
    let mut m = com_rectangulo();
    pedir(&mut m, json!({"pedido": "guardar", "caminho": c}));
    pedir(&mut m, json!({"pedido": "fazer", "id": "paint.setFill", "p": {"color": "#1f55e0"}}));
    let agora = objectos(&m);
    m.gravar_o_que_falta();
    let mut outro = Motor::novo(None);
    pedir(&mut outro, json!({"pedido": "abrir", "caminho": c}));
    assert_eq!(objectos(&outro), agora);
}

/// O que sai abre-se outra vez, com o mesmo rectângulo no mesmo sítio.
#[test]
fn exporta_e_volta_a_abrir_em_cada_formato() {
    let pasta = tempfile::tempdir().unwrap();
    for ext in ["svg", "pdf", "ai", "eps"] {
        let c = pasta.path().join(format!("a.{ext}"));
        pedir(&mut com_rectangulo(), json!({"pedido": "exportar", "caminho": c}));
        let mut outro = Motor::novo(None);
        pedir(&mut outro, json!({"pedido": "abrir", "caminho": c, "vista": {"x": 0, "y": 0, "zoom": 1, "largura": 300, "altura": 400}}));
        // Mede-se no que se vê: um EPS pode pôr a prancheta noutro sítio, mas o desenho tem as mesmas medidas.
        pedir(&mut outro, json!({"pedido": "fazer", "id": "select.all"}));
        let e = pedir(&mut outro, json!({"pedido": "estado"}));
        let b = &e["documento"]["selectionBounds"];
        assert!((b["width"].as_f64().unwrap() - 100.0).abs() < 1.5 && (b["height"].as_f64().unwrap() - 50.0).abs() < 1.5, "{ext}: {b}");
    }
    for ext in ["png", "jpg", "webp"] {
        let c = pasta.path().join(format!("a.{ext}"));
        pedir(&mut com_rectangulo(), json!({"pedido": "exportar", "caminho": c}));
        assert!(std::fs::metadata(c).unwrap().len() > 100, "{ext}");
    }
}

#[test]
fn nunca_por_cima_do_original_sem_perguntar() {
    let pasta = tempfile::tempdir().unwrap();
    let c = pasta.path().join("logo.svg");
    let original = r##"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="40" height="40" fill="#123456"/></svg>"##;
    std::fs::write(&c, original).unwrap();
    let mut m = aberto();
    pedir(&mut m, json!({"pedido": "abrir", "caminho": c}));
    assert_eq!(erro(&mut m, json!({"pedido": "exportar", "caminho": c})), "e_o_original");
    assert_eq!(std::fs::read_to_string(&c).unwrap(), original);
    let outro = pasta.path().join("b.svg");
    pedir(&mut m, json!({"pedido": "exportar", "caminho": outro}));
    assert_eq!(erro(&mut m, json!({"pedido": "exportar", "caminho": outro})), "ja_existe");
    pedir(&mut m, json!({"pedido": "exportar", "caminho": outro, "sobrepor": true}));
}

/// Um ficheiro estragado diz-se, e o que estava aberto continua aberto.
#[test]
fn um_ficheiro_estragado_nao_leva_o_que_estava_aberto() {
    let pasta = tempfile::tempdir().unwrap();
    let c = pasta.path().join("a.svg");
    std::fs::write(&c, "isto não é um desenho").unwrap();
    let mut m = com_rectangulo();
    erro(&mut m, json!({"pedido": "abrir", "caminho": c}));
    assert_eq!(objectos(&m).len(), 1);
}

/// O PDF para a gráfica: com sangria e marcas de corte a folha cresce, e a sangria fica escrita no ficheiro.
#[test]
fn o_pdf_da_grafica_leva_sangria_e_marcas() {
    let pasta = tempfile::tempdir().unwrap();
    let (simples, grafica) = (pasta.path().join("a.pdf"), pasta.path().join("b.pdf"));
    let mut m = com_rectangulo();
    pedir(&mut m, json!({"pedido": "exportar", "caminho": simples}));
    pedir(&mut m, json!({"pedido": "exportar", "caminho": grafica, "opcoes": {
        "marks": {"trim": true, "registration": true}, "bleed": {"useDocument": false, "top": 8.5, "bottom": 8.5, "left": 8.5, "right": 8.5},
    }}));
    let caixa = |c: &std::path::Path, nome: &str| -> Option<Vec<f64>> {
        let t = String::from_utf8_lossy(&std::fs::read(c).unwrap()).into_owned();
        let resto = &t[t.find(&format!("/{nome}"))? + nome.len() + 1..];
        Some(resto[resto.find('[')? + 1..resto.find(']')?].split_whitespace().filter_map(|n| n.parse().ok()).collect())
    };
    let largura = |v: Vec<f64>| v[2] - v[0];
    let media = |c| largura(caixa(c, "MediaBox").expect("MediaBox"));
    assert!((media(&simples) - 300.0).abs() < 0.1);
    assert!(media(&grafica) > 317.0, "{}", media(&grafica));
    assert!((largura(caixa(&grafica, "TrimBox").expect("TrimBox")) - 300.0).abs() < 0.1);
    assert!((largura(caixa(&grafica, "BleedBox").expect("BleedBox")) - 317.0).abs() < 0.1);
}

/// Nenhuma ferramenta do catálogo recusa ser escolhida. Se faz o que promete, só o rato no ecrã o diz (e2e).
#[test]
fn todas_as_ferramentas_do_catalogo_se_escolhem() {
    let mut m = com_rectangulo();
    for t in vectorcraft_tools::catalog::groups().iter().flatten() {
        ferramenta(&mut m, t.id);
    }
}
