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
    pedir(&mut m, json!({"pedido": "exportar", "caminho": outro, "sobrepor": [outro]}));
    // Dizer que sim a um não vale para o original.
    assert_eq!(erro(&mut m, json!({"pedido": "exportar", "caminho": c, "sobrepor": [outro]})), "e_o_original");
}

/// Com várias pranchetas saem vários ficheiros: nenhum que já lá esteja se perde sem se dizer qual é.
#[test]
fn varias_pranchetas_nao_apagam_o_que_ja_la_estava() {
    let pasta = tempfile::tempdir().unwrap();
    let (c, um) = (pasta.path().join("logo.svg"), pasta.path().join("logo-1.svg"));
    std::fs::write(&um, "de outro trabalho").unwrap();
    let mut m = com_rectangulo();
    pedir(&mut m, json!({"pedido": "fazer", "id": "artboard.new", "p": {"side": "right"}}));
    assert_eq!(erro(&mut m, json!({"pedido": "exportar", "caminho": c, "sobrepor": [c], "opcoes": {"range": "all"}})), "ja_existe");
    assert_eq!(std::fs::read_to_string(&um).unwrap(), "de outro trabalho");
    let r = pedir(&mut m, json!({"pedido": "exportar", "caminho": c, "sobrepor": [um], "opcoes": {"range": "all"}}));
    assert_eq!(r["caminhos"].as_array().unwrap().len(), 2);
}

/// Com a Selecção parada, as setas deslocam e Delete apaga.
#[test]
fn as_setas_e_o_delete_sao_para_o_que_esta_escolhido() {
    let mut m = com_rectangulo();
    ferramenta(&mut m, "selection");
    let caixa = |m: &mut Motor| pedir(m, json!({"pedido": "ler", "id": "document.inspect"}))["selectionBounds"].clone();
    let antes = caixa(&mut m);
    pedir(&mut m, json!({"pedido": "tecla", "tecla": "ArrowRight", "m": ""}));
    pedir(&mut m, json!({"pedido": "tecla", "tecla": "ArrowDown", "m": "s"}));
    let depois = caixa(&mut m);
    let andou = |k: &str| depois[k].as_f64().unwrap() - antes[k].as_f64().unwrap();
    assert!((andou("x") - 1.0).abs() < 1e-6 && (andou("y") - 10.0).abs() < 1e-6, "{antes} {depois}");
    pedir(&mut m, json!({"pedido": "tecla", "tecla": "Delete", "m": ""}));
    assert!(objectos(&m).is_empty());
}

/// Uma imagem abre-se numa folha da medida dela.
#[test]
fn um_png_abre_se_numa_folha_da_medida_dele() {
    let pasta = tempfile::tempdir().unwrap();
    let c = pasta.path().join("a.png");
    let mut m = com_rectangulo();
    pedir(&mut m, json!({"pedido": "exportar", "caminho": c, "opcoes": {"ppi": 72}}));
    pedir(&mut m, json!({"pedido": "abrir", "caminho": c}));
    assert_eq!((objectos(&m).len(), m.sessao.documents().len()), (1, 1));
    let folha = m.documento().artboards[0].rect;
    let k = pedir(&mut m, json!({"pedido": "ler", "id": "document.inspect"}))["layers"][0]["children"][0]["bounds"].clone();
    assert!((folha.width() - k["width"].as_f64().unwrap()).abs() < 0.01 && folha.width() > 10.0, "{folha:?} {k}");
    std::fs::write(&c, "isto não é uma imagem").unwrap();
    erro(&mut m, json!({"pedido": "abrir", "caminho": c}));
    assert_eq!((objectos(&m).len(), m.sessao.documents().len()), (1, 1));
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

/// As opções que a janela de exportar manda são as que o motor conhece (`Janelas.tsx`, `opcoes()`).
#[test]
fn o_png_sai_com_e_sem_fundo() {
    let pasta = tempfile::tempdir().unwrap();
    let mut m = com_rectangulo();
    for fundo in ["transparent", "white"] {
        let c = pasta.path().join(format!("{fundo}.png"));
        pedir(&mut m, json!({"pedido": "exportar", "caminho": c, "opcoes": {"ppi": 72, "background": fundo}}));
        let b = std::fs::read(&c).unwrap();
        assert_eq!((&b[1..4], b[25] == 6), (&b"PNG"[..], fundo == "transparent"), "{fundo}: tipo de cor {}", b[25]);
    }
}

/// Reaberto noutro dia, o trabalho ainda sabe de que ficheiro veio.
#[test]
fn um_trabalho_reaberto_nao_grava_por_cima_do_original() {
    let pasta = tempfile::tempdir().unwrap();
    let (original, trabalho) = (pasta.path().join("logotipo.svg"), pasta.path().join("logotipo.hnvetor"));
    let mut m = com_rectangulo();
    pedir(&mut m, json!({"pedido": "exportar", "caminho": original}));
    pedir(&mut m, json!({"pedido": "guardar", "caminho": trabalho}));
    pedir(&mut m, json!({"pedido": "abrir", "caminho": trabalho, "origem": original}));
    assert_eq!(erro(&mut m, json!({"pedido": "exportar", "caminho": original})), "e_o_original");
}

/// Ctrl+C e Ctrl+X a escrever são para as letras marcadas, não para o objecto de texto.
#[test]
fn cortar_letras_deixa_o_resto_do_texto() {
    let mut m = aberto();
    ferramenta(&mut m, "type");
    gesto(&mut m, &[(262.0, 224.0)], "");
    pedir(&mut m, json!({"pedido": "texto", "texto": "Um dois"}));
    assert_eq!(pedir(&mut m, json!({"pedido": "letras"}))["resultado"]["texto"], Value::Null);
    for _ in 0..4 {
        pedir(&mut m, json!({"pedido": "tecla", "tecla": "ArrowLeft", "m": "s"}));
    }
    assert_eq!(pedir(&mut m, json!({"pedido": "letras"}))["resultado"]["texto"], "dois");
    assert_eq!(pedir(&mut m, json!({"pedido": "letras", "cortar": true}))["resultado"]["texto"], "dois");
    let d = serde_json::to_string(&*m.documento()).unwrap();
    assert!(d.contains("\"Um \"") && !d.contains("dois"), "{d}");
}

/// Duplo clique num texto com a selecção: passa a escrever nele, no sítio onde se carregou.
#[test]
fn duplo_clique_num_texto_edita_o() {
    let mut m = aberto();
    pedir(&mut m, json!({"pedido": "fazer", "id": "text.create", "p": {"x": 100, "y": 100, "text": "Antes"}}));
    pedir(&mut m, json!({"pedido": "fazer", "id": "select.none"}));
    ferramenta(&mut m, "selection");
    let ev = |t: &str| json!({"t": t, "x": 262.0, "y": 224.0, "m": ""});
    pedir(&mut m, json!({"pedido": "ponteiro", "eventos": [ev("baixo"), ev("cima"), ev("baixo"), ev("cima"), ev("duplo")]}));
    assert_eq!(pedir(&mut m, json!({"pedido": "estado"}))["ferramenta"], "type");
    pedir(&mut m, json!({"pedido": "texto", "texto": "X"}));
    let d = serde_json::to_string(&*m.documento()).unwrap();
    assert!(!d.contains("\"Antes\"") && d.contains('X'), "{d}");
}

/// «Passar a CMYK» dá um PDF com tintas de impressão, e não as cores do ecrã.
#[test]
fn o_pdf_passa_mesmo_a_cmyk() {
    let pasta = tempfile::tempdir().unwrap();
    let mut m = com_rectangulo();
    pedir(&mut m, json!({"pedido": "fazer", "id": "select.all"}));
    pedir(&mut m, json!({"pedido": "fazer", "id": "paint.setFill", "p": {"color": "#e6007e"}}));
    for (cmyk, modelo) in [(false, "rgb"), (true, "cmyk")] {
        let c = pasta.path().join(format!("{modelo}.pdf"));
        // Sem a cópia que o motor guarda dentro do PDF: assim abre-se o que a gráfica lê.
        pedir(&mut m, json!({"pedido": "exportar", "caminho": c, "opcoes": {"cmyk": cmyk, "preserveEditing": false}}));
        let mut outro = Motor::novo(None);
        pedir(&mut outro, json!({"pedido": "abrir", "caminho": c}));
        let dito = serde_json::to_string(&*outro.documento()).unwrap();
        assert!(dito.contains(&format!("\"model\":\"{modelo}\"")), "{modelo}");
        assert_eq!(dito.contains("\"c\":"), cmyk);
    }
}

/// Com várias pranchetas sai um ficheiro por cada uma, em todos os formatos que só levam uma.
#[test]
fn cada_prancheta_sai_no_seu_ficheiro() {
    let pasta = tempfile::tempdir().unwrap();
    let mut m = com_rectangulo();
    pedir(&mut m, json!({"pedido": "fazer", "id": "artboard.new", "p": {"x": 400, "y": 0, "width": 200, "height": 200}}));
    pedir(&mut m, json!({"pedido": "fazer", "id": "shape.rectangle", "p": {"x": 420, "y": 60, "width": 80, "height": 80}}));
    for (ext, opcoes) in [("svg", json!({"range": "all"})), ("eps", json!({"useArtboards": true})), ("png", json!({"useArtboards": true}))] {
        let r = pedir(&mut m, json!({"pedido": "exportar", "caminho": pasta.path().join(format!("a.{ext}")), "opcoes": opcoes}));
        assert_eq!(r["caminhos"].as_array().unwrap().len(), 2, "{ext}: {r}");
        assert!(pasta.path().join(format!("a-2.{ext}")).exists());
    }
}

/// As etiquetas e as cotas vêm em milímetros, num desenho novo e num que se abre.
#[test]
fn as_medidas_vem_em_milimetros() {
    let pasta = tempfile::tempdir().unwrap();
    let svg = pasta.path().join("a.svg");
    let mut m = com_rectangulo();
    pedir(&mut m, json!({"pedido": "exportar", "caminho": svg}));
    for abre in [false, true] {
        if abre {
            pedir(&mut m, json!({"pedido": "abrir", "caminho": svg}));
        }
        assert_eq!(m.documento().units, vectorcraft_doc::Unit::Millimeters);
    }
    assert_eq!(pedir(&mut m, json!({"pedido": "fazer", "id": "dimension.create", "p": {"a": [0, 0], "b": [100, 0]}}))["erro"], Value::Null);
    assert!(serde_json::to_string(&*m.documento()).unwrap().contains("\"units\":\"mm\""));
}

/// Nenhuma ferramenta do catálogo recusa ser escolhida. Se faz o que promete, só o rato no ecrã o diz (e2e).
#[test]
fn todas_as_ferramentas_do_catalogo_se_escolhem() {
    let mut m = com_rectangulo();
    for t in vectorcraft_tools::catalog::groups().iter().flatten() {
        ferramenta(&mut m, t.id);
    }
}

/// Uma opção que se muda no ecrã muda mesmo o que a ferramenta faz.
#[test]
fn as_opcoes_chegam_a_ferramenta() {
    let mut m = aberto();
    ferramenta(&mut m, "polygon");
    pedir(&mut m, json!({"pedido": "opcao", "p": {"sides": 8}}));
    assert_eq!(pedir(&mut m, json!({"pedido": "estado"}))["opcoes"]["sides"], 8);
    gesto(&mut m, &[(200.0, 200.0), (230.0, 200.0), (260.0, 200.0)], "");
    let NodeKind::Path { path, .. } = &m.documento().layers[0].drawn_children().next().unwrap().kind else { panic!() };
    assert_eq!(path.subpaths[0].anchors.len(), 8);
    assert!(!erro(&mut m, json!({"pedido": "opcao", "p": {"sides": "muitos"}})).is_empty());
}

/// Quem sai do ecrã e volta recebe a tela outra vez.
#[test]
fn voltar_ao_ecra_traz_a_tela() {
    let mut m = com_rectangulo();
    let tela = |m: &mut Motor, tudo: bool| m.responder(&json!({"pedido": "quadro", "tudo": tudo})).map(|r| r.dados.len()).unwrap_or(0);
    tela(&mut m, false);
    assert_eq!(tela(&mut m, false), 0);
    assert!(tela(&mut m, true) > 0);
}

/// O que o módulo Modelos lê: as partes, o que é cada uma, e o texto que não cabe na caixa.
#[test]
fn as_partes_e_o_texto_que_nao_cabe() {
    let mut m = aberto();
    let fazer = |m: &mut Motor, id: &str, p: Value| pedir(m, json!({"pedido": "fazer", "id": id, "p": p}))["resultado"].clone();
    // A prancheta fora da origem: as medidas contam-se do canto dela.
    fazer(&mut m, "artboard.setProps", json!({"index": 0, "x": 100, "y": 50, "width": 300, "height": 400}));
    let fundo = fazer(&mut m, "shape.rectangle", json!({"x": 100, "y": 50, "width": 300, "height": 400}))["id"].as_u64().unwrap();
    fazer(&mut m, "paint.setFill", json!({"ids": [fundo], "color": "#e6007e"}));
    let texto = fazer(&mut m, "text.create", json!({"x": 120, "y": 80, "text": "Uma linha", "size": 20, "area": {"width": 200, "height": 40}}))["id"].as_u64().unwrap();

    let v = pedir(&mut m, json!({"pedido": "partes"}));
    assert_eq!((&v["largura"], &v["altura"], &v["pranchetas"]), (&json!(300.0), &json!(400.0), &json!(1)));
    let p = v["partes"].as_array().unwrap();
    assert_eq!(p.iter().map(|p| (p["id"].as_u64().unwrap(), p["tipo"].as_str().unwrap())).collect::<Vec<_>>(), [(texto, "texto"), (fundo, "cor")]);
    assert_eq!(p[1]["cor"], "#e6007e");
    let l: Vec<f64> = p[1]["limites"].as_array().unwrap().iter().map(|n| n.as_f64().unwrap()).collect();
    assert!(l.iter().zip([0.0, 0.0, 300.0, 400.0]).all(|(a, b)| (a - b).abs() < 1.0), "{l:?}");
    assert_eq!((&p[0]["texto"], &p[0]["naoCabe"]), (&json!("Uma linha"), &json!(false)));

    fazer(&mut m, "text.setText", json!({"id": texto, "text": "Uma frase muito maior do que a caixa, que perdia as últimas palavras sem ninguém dar por isso, semanas"}));
    assert_eq!(pedir(&mut m, json!({"pedido": "partes"}))["partes"][0]["naoCabe"], true);

    // Num grupo, vai o grupo e o que tem dentro; e o que está trancado diz-se.
    fazer(&mut m, "select.set", json!({"ids": [texto, fundo]}));
    fazer(&mut m, "object.group", json!({}));
    let v = pedir(&mut m, json!({"pedido": "partes"}));
    let p = v["partes"].as_array().unwrap();
    assert_eq!((&p[0]["tipo"], &p[0]["dentroDe"]), (&json!("outra"), &Value::Null));
    assert_eq!((&p[1]["dentroDe"], &p[1]["naoCabe"]), (&p[0]["id"], &json!(true)));
    fazer(&mut m, "object.setProps", json!({"ids": [p[0]["id"]], "locked": true}));
    assert!(pedir(&mut m, json!({"pedido": "partes"}))["partes"].as_array().unwrap().iter().all(|p| p["preso"] == true));
}

/// Com dois preenchimentos, a cor que se diz é a de cima, que é a que se vê e a que se muda.
#[test]
fn a_cor_de_uma_forma_e_a_de_cima() {
    let mut m = aberto();
    let fazer = |m: &mut Motor, id: &str, p: Value| pedir(m, json!({"pedido": "fazer", "id": id, "p": p}))["resultado"].clone();
    let a = fazer(&mut m, "shape.rectangle", json!({"x": 10, "y": 10, "width": 30, "height": 30}))["id"].as_u64().unwrap();
    fazer(&mut m, "paint.setFill", json!({"ids": [a], "color": "#ffffff"}));
    fazer(&mut m, "appearance.addFill", json!({"ids": [a]}));
    fazer(&mut m, "paint.setFill", json!({"ids": [a], "color": "#1f55e0"}));
    assert_eq!(m.sessao.active().unwrap().doc.node(vectorcraft_doc::NodeId(a)).unwrap().appearance.items.iter().filter(|i| matches!(i, vectorcraft_doc::AppearanceItem::Fill(_))).count(), 2);
    let v = pedir(&mut m, json!({"pedido": "partes"}));
    let p = v["partes"].as_array().unwrap().iter().find(|p| p["id"] == a).unwrap();
    assert_eq!(p["cor"].as_str().map(str::to_lowercase).as_deref(), Some("#1f55e0"));
}

/// Um grupo que se vê, com tudo escondido lá dentro, tem sítio na mesma: sem ele não andava com a medida.
#[test]
fn um_grupo_com_tudo_escondido_tem_sitio() {
    let mut m = aberto();
    let fazer = |m: &mut Motor, id: &str, p: Value| pedir(m, json!({"pedido": "fazer", "id": id, "p": p}))["resultado"].clone();
    let [a, b] = [10.0, 60.0].map(|x| fazer(&mut m, "shape.rectangle", json!({"x": x, "y": 10, "width": 30, "height": 30}))["id"].as_u64().unwrap());
    let g = fazer(&mut m, "object.group", json!({"ids": [a, b]}))["id"].clone();
    fazer(&mut m, "object.setProps", json!({"ids": [a, b], "visible": false}));
    let v = pedir(&mut m, json!({"pedido": "partes"}));
    let p = v["partes"].as_array().unwrap().iter().find(|p| p["id"] == g).expect("o grupo vê-se");
    assert!(p["limites"][2].as_f64().is_some_and(|l| l > 0.0), "{p}");
}

/// Trocar uma imagem no módulo Modelos: a nova fica com a opacidade, a mistura e a máscara da antiga.
#[test]
fn o_que_a_antiga_tinha_passa_para_a_nova() {
    let mut m = aberto();
    let fazer = |m: &mut Motor, id: &str, p: Value| pedir(m, json!({"pedido": "fazer", "id": id, "p": p}))["resultado"].clone();
    let forma = |m: &mut Motor, x: f64| fazer(m, "shape.rectangle", json!({"x": x, "y": 10, "width": 30, "height": 30}))["id"].as_u64().unwrap();
    for quantas in [1, 2] {
        let (de, para) = (forma(&mut m, 10.0), forma(&mut m, 60.0));
        fazer(&mut m, "object.setProps", json!({"ids": [de], "opacity": 40, "blend": "Multiply"}));
        let mut tapa = forma(&mut m, 15.0);
        if quantas == 2 {
            let outra = forma(&mut m, 20.0);
            tapa = fazer(&mut m, "object.group", json!({"ids": [tapa, outra]}))["id"].as_u64().unwrap();
        }
        fazer(&mut m, "transparency.makeOpacityMask", json!({"ids": [de, tapa], "clip": false, "invert": true}));
        fazer(&mut m, "transparency.setOpacityMask", json!({"ids": [de], "linked": false}));
        let antes = pedir(&mut m, json!({"pedido": "partes"}))["partes"].as_array().unwrap().len();
        pedir(&mut m, json!({"pedido": "herdar", "de": de, "para": para}));
        let doc = &m.sessao.active().unwrap().doc;
        let n = doc.node(vectorcraft_doc::NodeId(para)).unwrap();
        let mascara = n.extras().mask.as_deref().expect("perdeu a máscara");
        assert_eq!((mascara.clip, mascara.invert, mascara.disabled, mascara.linked), (false, true, false, false));
        assert!((n.opacity - 0.4).abs() < 1e-6, "{}", n.opacity);
        assert!(doc.node(vectorcraft_doc::NodeId(de)).is_none());
        assert_eq!(pedir(&mut m, json!({"pedido": "partes"}))["partes"].as_array().unwrap().len(), antes - 1, "ficou alguma coisa a mais na folha");
    }
}

#[test]
fn o_escondido_vai_a_parte_e_o_texto_de_um_recorte_continua_a_avisar() {
    let mut m = aberto();
    let fazer = |m: &mut Motor, id: &str, p: Value| pedir(m, json!({"pedido": "fazer", "id": id, "p": p}))["resultado"].clone();
    let e = fazer(&mut m, "shape.rectangle", json!({"x": 10, "y": 10, "width": 30, "height": 30}))["id"].as_u64().unwrap();
    fazer(&mut m, "object.setProps", json!({"ids": [e], "visible": false, "locked": true}));
    let v = pedir(&mut m, json!({"pedido": "partes"}));
    assert!(v["partes"].as_array().unwrap().iter().all(|p| p["id"] != json!(e)));
    assert!(v["escondidos"][0]["tipo"].is_string() && v["escondidos"][0]["nome"].is_string());
    assert_eq!((v["escondidos"][0]["id"].as_u64(), &v["escondidos"][0]["trancado"]), (Some(e), &json!(true)));

    let t = fazer(&mut m, "text.create", json!({"x": 60, "y": 60, "text": "Uma frase muito maior do que a caixa, semanas", "size": 30, "area": {"width": 60, "height": 30}}))["id"].as_u64().unwrap();
    let forma = fazer(&mut m, "shape.rectangle", json!({"x": 50, "y": 50, "width": 100, "height": 100}))["id"].as_u64().unwrap();
    fazer(&mut m, "select.set", json!({"ids": [t, forma]}));
    fazer(&mut m, "object.clippingMask.make", json!({}));
    let v = pedir(&mut m, json!({"pedido": "partes"}));
    assert!(v["partes"].as_array().unwrap().iter().any(|p| p["id"] == json!(t) && p["naoCabe"] == true));
}
