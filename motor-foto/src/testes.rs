use super::*;

struct Banco {
    m: Motor,
    pasta: tempfile::TempDir,
}

impl Banco {
    fn novo() -> Self {
        Self { m: Motor::novo(None), pasta: tempfile::tempdir().unwrap() }
    }
    fn com(largura: i32, altura: i32, cor: &str) -> Self {
        let mut b = Self::novo();
        b.pedir(json!({"pedido": "novo", "largura": largura, "altura": altura, "cor": cor}));
        b
    }
    fn tentar(&mut self, p: Value) -> Feito {
        self.m.responder(&p)
    }
    fn pedir(&mut self, p: Value) -> Value {
        match self.tentar(p.clone()) {
            Ok(r) => r.valor,
            Err(e) => panic!("{p}: {e:?}"),
        }
    }
    fn fazer(&mut self, id: &str, params: Value) -> Value {
        self.pedir(json!({"pedido": "fazer", "passos": [{"id": id, "params": params}]}))
    }
    fn erro(&mut self, p: Value) -> &'static str {
        match self.tentar(p) {
            Ok(r) => panic!("devia falhar: {}", r.valor),
            Err(e) => e.codigo,
        }
    }
    fn em(&self, nome: &str) -> String {
        self.pasta.path().join(nome).to_string_lossy().into_owned()
    }
    fn pixel(&mut self, x: i32, y: i32) -> [u8; 4] {
        let r = self.tentar(json!({"pedido": "tela", "x": x, "y": y, "l": 1, "a": 1, "f": 1})).unwrap_or_else(|e| panic!("{e:?}"));
        r.dados.try_into().unwrap()
    }
    fn estado(&mut self) -> Value {
        self.pedir(json!({"pedido": "estado"}))["estado"].clone()
    }
}

fn perto(a: [u8; 4], b: [u8; 4], folga: u8) -> bool {
    a.iter().zip(b).all(|(a, b)| a.abs_diff(b) <= folga)
}

#[test]
fn um_documento_novo_tem_a_medida_e_a_cor_pedidas() {
    let mut b = Banco::com(108, 192, "#f0d0a0");
    let e = b.estado();
    assert_eq!((e["largura"].as_u64(), e["altura"].as_u64()), (Some(108), Some(192)));
    let c = e["camadas"].as_array().unwrap();
    assert_eq!((c.len(), c[0]["tipo"].as_str(), c[0]["cor"].as_str()), (1, Some("cor"), Some("#f0d0a0")));
    assert_eq!(b.pixel(50, 50), [0xf0, 0xd0, 0xa0, 255]);
    assert_eq!(b.erro(json!({"pedido": "novo", "largura": 0, "altura": 10})), "medida_invalida");
}

#[test]
fn todos_os_comandos_permitidos_existem_no_motor() {
    let ha: BTreeSet<&str> = photocraft_engine::command_specs().iter().map(|c| c.id).collect();
    let faltam: Vec<_> = PERMITIDOS.iter().filter(|c| !ha.contains(**c)).collect();
    assert!(faltam.is_empty(), "{faltam:?}");
}

#[test]
fn o_que_nao_esta_na_lista_nao_corre() {
    let mut b = Banco::com(10, 10, "#ffffff");
    assert_eq!(b.erro(json!({"pedido": "fazer", "passos": [{"id": "file.save", "params": {}}]})), "pedido_invalido");
    assert_eq!(b.erro(json!({"pedido": "fazer", "passos": [{"id": "layer.new.layer"}, {"id": "file.placeEmbedded"}]})), "pedido_invalido");
    assert_eq!(b.estado()["camadas"].as_array().unwrap().len(), 1);
}

#[test]
fn um_gesto_de_dois_passos_desfaz_se_de_uma_vez() {
    let mut b = Banco::com(64, 64, "#ffffff");
    let v = b.pedir(json!({"pedido": "fazer", "passos": [
        {"id": "layer.new.layer", "params": {"name": "Pintura"}},
        {"id": "paint.stroke", "params": {"points": [[10, 32], [54, 32]], "size": 12, "hardness": 1, "color": "#ff0000"}},
    ]}));
    assert_eq!(v["estado"]["camadas"].as_array().unwrap().len(), 2);
    assert_eq!(b.pixel(32, 32), [255, 0, 0, 255]);
    let v = b.pedir(json!({"pedido": "desfazer"}));
    assert_eq!(v["estado"]["camadas"].as_array().unwrap().len(), 1);
    assert_eq!((v["estado"]["podeRefazer"].as_bool(), b.pixel(32, 32)), (Some(true), [255; 4]));
    b.pedir(json!({"pedido": "refazer"}));
    assert_eq!(b.pixel(32, 32), [255, 0, 0, 255]);
}

#[test]
fn se_o_segundo_passo_falha_o_primeiro_nao_fica() {
    let mut b = Banco::com(64, 64, "#ffffff");
    b.erro(json!({"pedido": "fazer", "passos": [{"id": "layer.new.layer"}, {"id": "layer.delete", "params": {"layer": 999_999}}]}));
    let e = b.estado();
    assert_eq!((e["camadas"].as_array().unwrap().len(), e["podeDesfazer"].as_bool()), (1, Some(false)));
}

#[test]
fn arrastar_um_botao_deixa_um_so_passo() {
    let mut b = Banco::com(64, 64, "#808080");
    b.fazer("layer.newAdjustmentLayer.light", json!({}));
    let id = b.estado()["activa"].clone();
    let antes = b.pixel(5, 5);
    for e in [0.5, 1.0, 1.5] {
        b.pedir(json!({"pedido": "fazer", "previa": "luz", "passos": [{"id": "layer.setAdjustment", "params": {"layer": id, "exposure": e}}]}));
    }
    assert!(b.pixel(5, 5)[0] > antes[0]);
    b.pedir(json!({"pedido": "desfazer"}));
    assert_eq!(b.pixel(5, 5), antes);
    assert_eq!(b.estado()["camadas"].as_array().unwrap().len(), 2);
}

#[test]
fn largar_uma_previa_nao_leva_o_gesto_de_antes() {
    let mut b = Banco::com(64, 64, "#808080");
    b.fazer("layer.newAdjustmentLayer.light", json!({}));
    let id = b.estado()["activa"].clone();
    b.fazer("layer.setAdjustment", json!({"layer": id, "exposure": 1.0}));
    let com = b.pixel(5, 5);
    b.pedir(json!({"pedido": "largar", "previa": "outra"}));
    assert_eq!(b.pixel(5, 5), com);
    b.pedir(json!({"pedido": "fazer", "previa": "luz", "passos": [{"id": "layer.setAdjustment", "params": {"layer": id, "exposure": -1.0}}]}));
    assert_ne!(b.pixel(5, 5), com);
    b.pedir(json!({"pedido": "largar", "previa": "luz"}));
    assert_eq!(b.pixel(5, 5), com);
    b.pedir(json!({"pedido": "largar", "previa": "luz"}));
    assert_eq!(b.pixel(5, 5), com);
}

#[test]
fn fora_do_dano_nada_mudou() {
    let mut b = Banco::com(1000, 1000, "#ffffff");
    let tudo = json!({"pedido": "tela", "x": 0, "y": 0, "l": 1000, "a": 1000, "f": 1});
    b.fazer("layer.new.layer", json!({}));
    let passos = [
        ("paint.stroke", json!({"points": [[100, 100], [160, 140]], "size": 20, "hardness": 0.2, "color": "#000000"})),
        ("type.create", json!({"x": 300, "y": 400, "text": "Dano", "size": 60, "color": "#e60f7d"})),
        ("layer.translate", json!({"dx": 37, "dy": -20})),
        ("type.edit", json!({"text": "Outro texto"})),
        ("layer.setProps", json!({"opacity": 0.3})),
    ];
    for (id, params) in passos {
        let antes = b.tentar(tudo.clone()).ok().unwrap().dados;
        let v = b.fazer(id, params);
        let depois = b.tentar(tudo.clone()).ok().unwrap().dados;
        let d: Vec<usize> = v["dano"].as_array().unwrap_or_else(|| panic!("{id}: dano por dizer")).iter().map(|n| n.as_u64().unwrap() as usize).collect();
        assert!((d[2] - d[0]) * (d[3] - d[1]) < 600 * 600, "{id}: {d:?}");
        assert!(antes != depois, "{id}");
        for (i, (a, z)) in antes.chunks_exact(4).zip(depois.chunks_exact(4)).enumerate() {
            let (x, y) = (i % 1000, i / 1000);
            assert!(a == z || (d[0]..d[2]).contains(&x) && (d[1]..d[3]).contains(&y), "{id}: mudou {x},{y} fora de {d:?}");
        }
    }
}

/// O que se vê reduzido tem de ser a mesma imagem que se vê inteira, seja qual for a redução.
#[test]
fn a_tela_reduzida_e_a_mesma_imagem() {
    let mut b = Banco::com(700, 500, "#ffffff");
    b.fazer("shape.create", json!({"kind": "rect", "rect": [350, 0, 350, 500], "fill": "#2040a0"}));
    for f in [2, 3, 5, 7] {
        let r = b.tentar(json!({"pedido": "tela", "x": 0, "y": 0, "l": 700, "a": 500, "f": f})).ok().unwrap();
        let (l, a) = (r.valor["largura"].as_u64().unwrap() as usize, r.valor["altura"].as_u64().unwrap() as usize);
        assert_eq!((l, a), (700usize.div_ceil(f), 500usize.div_ceil(f)));
        let px = |x: usize, y: usize| -> [u8; 4] { r.dados[(y * l + x) * 4..][..4].try_into().unwrap() };
        assert_eq!((px(2, a / 2), px(l - 3, a / 2)), ([255; 4], [0x20, 0x40, 0xa0, 255]), "f {f}");
    }
}

#[test]
fn camadas_mascara_e_modo_de_mistura() {
    let mut b = Banco::com(64, 64, "#ffffff");
    b.fazer("layer.newFillLayer.solidColor", json!({"color": "#ff0000"}));
    let id = b.estado()["activa"].clone();
    b.fazer("layer.setProps", json!({"layer": id, "opacity": 0.5, "blend": "Multiply", "name": "Véu"}));
    assert!(perto(b.pixel(5, 5), [255, 128, 128, 255], 2));
    let c = b.estado()["camadas"][0].clone();
    assert_eq!((c["nome"].as_str(), c["mistura"].as_str(), c["opacidade"].as_f64()), (Some("Véu"), Some("Multiply"), Some(0.5)));
    // Máscara a partir de uma selecção: só fica o que estava dentro.
    b.fazer("select.rect", json!({"x": 0, "y": 0, "width": 32, "height": 64}));
    b.fazer("layer.layerMask.delete", json!({"layer": id}));
    b.fazer("layer.layerMask.revealSelection", json!({"layer": id}));
    assert_eq!(b.erro(json!({"pedido": "fazer", "passos": [{"id": "select.deselect"}]})), "sem_seleccao"); // a máscara gastou-a
    assert!(perto(b.pixel(5, 5), [255, 128, 128, 255], 2));
    assert_eq!(b.pixel(50, 5), [255; 4]);
    // Pintar na máscara com preto esconde.
    b.fazer("channel.target", json!({"channel": "mask"}));
    assert_eq!(b.estado()["alvoMascara"].as_bool(), Some(true));
    b.fazer("paint.stroke", json!({"points": [[10, 10], [11, 10]], "size": 16, "hardness": 1, "color": "#000000", "target": "mask"}));
    assert_eq!(b.pixel(10, 10), [255; 4]);
}

#[test]
fn grupos_ordem_e_duplicar() {
    let mut b = Banco::com(64, 64, "#ffffff");
    b.fazer("layer.new.layer", json!({"name": "A"}));
    let a = b.estado()["activa"].clone();
    b.fazer("layer.new.layer", json!({"name": "B"}));
    let c = b.estado()["activa"].clone();
    b.fazer("layer.moveTo", json!({"layer": a, "target": c, "position": "above"}));
    let nomes = |e: &Value| e["camadas"].as_array().unwrap().iter().map(|c| c["nome"].as_str().unwrap().to_owned()).collect::<Vec<_>>();
    assert_eq!(nomes(&b.estado())[..2], ["A", "B"]);
    b.fazer("layer.select", json!({"layers": [a, c]}));
    b.fazer("layer.groupLayers", json!({"name": "Os dois"}));
    let e = b.estado();
    assert_eq!((e["camadas"][0]["tipo"].as_str(), e["camadas"][0]["filhas"].as_array().unwrap().len()), (Some("grupo"), 2));
    let g = e["camadas"][0]["id"].clone();
    b.fazer("layer.duplicate", json!({"layer": g}));
    b.fazer("layer.delete", json!({"layer": g}));
    assert_eq!(b.estado()["camadas"].as_array().unwrap().len(), 2);
}

#[test]
fn texto_e_formas_sabem_mudar() {
    let mut b = Banco::com(400, 400, "#ffffff");
    b.fazer("type.create", json!({"x": 40, "y": 200, "text": "Olá, verão", "size": 48, "color": "#e60f7d", "align": "left"}));
    let e = b.estado();
    let (id, t) = (e["activa"].clone(), e["camadas"][0]["texto"].clone());
    assert_eq!((t["texto"].as_str(), t["cor"].as_str()), (Some("Olá, verão"), Some("#e60f7d")));
    assert!((t["tamanho"].as_f64().unwrap() - 48.0).abs() < 0.1, "{t}");
    b.fazer("edit.transform", json!({"layer": id, "scaleX": 150, "scaleY": 150}));
    let t = b.estado()["camadas"][0]["texto"].clone();
    assert!((t["tamanho"].as_f64().unwrap() - 72.0).abs() < 0.2, "{t}"); // o que se vê, não o que lá está escrito
    b.fazer("type.edit", json!({"layer": id, "text": "Outono\nnovo"}));
    b.fazer("type.setStyle", json!({"layer": id, "size": 24, "align": "center", "color": "#000000"}));
    let t = b.estado()["camadas"][0]["texto"].clone();
    assert_eq!((t["cor"].as_str(), t["alinhar"].as_str()), (Some("#000000"), Some("center")));
    assert!(t["texto"].as_str().unwrap().contains("novo"));
    b.fazer("shape.create", json!({"kind": "roundedRect", "rect": [100, 100, 100, 50], "radii": 12, "fill": "#00ff00"}));
    assert_eq!(b.pixel(150, 125), [0, 255, 0, 255]);
}

#[test]
fn os_ajustes_e_os_filtros_nao_estragam_a_imagem() {
    let mut b = Banco::com(64, 64, "#c08040");
    let antes = b.pixel(9, 9);
    for (comando, params) in [
        ("curves", json!({"points": [[0, 0], [128, 180], [255, 255]]})),
        ("hueSaturation", json!({"hue": 90})),
        ("blackWhite", json!({})),
        ("vibrance", json!({"saturation": -80})),
        ("light", json!({"exposure": 1})),
    ] {
        b.fazer(&format!("layer.newAdjustmentLayer.{comando}"), json!({}));
        let e = b.estado();
        assert_eq!(e["camadas"][0]["tipo"], "ajuste", "{comando}");
        b.fazer("layer.setAdjustment", { let mut p = params; p["layer"] = e["activa"].clone(); p });
        assert_ne!(b.pixel(9, 9), antes, "{comando}");
        b.fazer("layer.delete", json!({}));
        assert_eq!(b.pixel(9, 9), antes, "{comando}");
    }
    b.fazer("select.rect", json!({"x": 32, "y": 0, "width": 32, "height": 64}));
    b.fazer("layer.new.layer", json!({}));
    b.fazer("edit.fill", json!({"contents": "color", "color": "#000000"}));
    b.fazer("select.deselect", json!({}));
    b.fazer("layer.newFilterLayer.blur.gaussianBlur", json!({"radius": 6}));
    let e = b.estado();
    assert_eq!((e["camadas"][0]["tipo"].as_str(), e["camadas"][0]["filtro"]["valores"]["radius"].as_f64()), (Some("filtro"), Some(6.0)));
    assert!((20..180).contains(&b.pixel(31, 32)[0]));
    b.fazer("layer.setFilterLayer", json!({"layer": e["activa"], "params": {"radius": 1}}));
    assert_eq!(b.pixel(9, 9), antes);
}

#[test]
fn guarda_abre_e_continua_igual() {
    let mut b = Banco::com(120, 80, "#204060");
    b.fazer("type.create", json!({"x": 10, "y": 40, "text": "Fica", "size": 20, "color": "#ffffff"}));
    b.fazer("layer.newFilterLayer.blur.gaussianBlur", json!({"radius": 2}));
    let (antes, imagem) = (b.estado(), b.tentar(json!({"pedido": "tela", "x": 0, "y": 0, "l": 120, "a": 80, "f": 1})).ok().unwrap().dados);
    let c = b.em("a.hnfoto");
    b.pedir(json!({"pedido": "guardar", "caminho": c}));
    b.pedir(json!({"pedido": "fechar"}));
    assert_eq!(b.erro(json!({"pedido": "estado"})), "sem_documento");
    let v = b.pedir(json!({"pedido": "abrir", "caminho": c}));
    assert_eq!(v["resultado"]["avisos"], json!([]));
    let tipos = |e: &Value| e["camadas"].as_array().unwrap().iter().map(|c| (c["tipo"].clone(), c["nome"].clone())).collect::<Vec<_>>();
    assert_eq!(tipos(&v["estado"]), tipos(&antes));
    assert!(b.tentar(json!({"pedido": "tela", "x": 0, "y": 0, "l": 120, "a": 80, "f": 1})).ok().unwrap().dados == imagem);
    assert_eq!(b.erro(json!({"pedido": "guardar", "caminho": b.em("a.psd")})), "pedido_invalido");
}

#[test]
fn o_editor_fechou_de_repente_e_nada_se_perde() {
    let mut b = Banco::com(32, 32, "#ffffff");
    let c = b.em("a.hnfoto");
    b.pedir(json!({"pedido": "guardar", "caminho": c}));
    b.fazer("layer.new.layer", json!({"name": "Depois"}));
    b.m.ultima_vontade();
    let v = b.pedir(json!({"pedido": "abrir", "caminho": c}));
    assert_eq!(v["estado"]["camadas"][0]["nome"], "Depois");
    // Reaberto e mudado, sem ainda se ter guardado nesta sessão: também não se perde.
    b.fazer("layer.new.layer", json!({"name": "Do dia seguinte"}));
    b.m.ultima_vontade();
    let v = b.pedir(json!({"pedido": "abrir", "caminho": c}));
    assert_eq!(v["estado"]["camadas"][0]["nome"], "Do dia seguinte");
    // Sem nada por guardar, não se toca no ficheiro.
    let c2 = b.em("b.hnfoto");
    b.pedir(json!({"pedido": "guardar", "caminho": c2}));
    std::fs::remove_file(&c2).unwrap();
    b.m.ultima_vontade();
    assert!(!Path::new(&c2).exists());
}

#[test]
fn o_que_se_abre_so_para_ler_nunca_se_grava_sozinho() {
    let mut b = Banco::com(32, 32, "#ffffff");
    let (c, outro) = (b.em("modelo.hnfoto"), b.em("trabalho.hnfoto"));
    b.pedir(json!({"pedido": "guardar", "caminho": c}));
    let antes = std::fs::read(&c).unwrap();
    b.pedir(json!({"pedido": "abrir", "caminho": c, "soLer": true}));
    b.fazer("layer.new.layer", json!({"name": "Só no trabalho"}));
    b.m.ultima_vontade();
    assert!(std::fs::read(&c).unwrap() == antes);
    b.pedir(json!({"pedido": "guardar", "caminho": outro, "soLer": true}));
    let gravado = std::fs::read(&outro).unwrap();
    b.fazer("layer.new.layer", json!({"name": "A meio"}));
    b.m.ultima_vontade();
    assert!(std::fs::read(&outro).unwrap() == gravado);
}

#[test]
fn um_texto_em_branco_esta_no_sitio_da_caixa() {
    let mut b = Banco::com(600, 600, "#ffffff");
    b.fazer("type.create", json!({"box": [100, 400, 300, 80], "text": "x", "size": 40, "color": "#101010"}));
    let v = b.fazer("type.edit", json!({"text": ""}));
    assert_eq!(v["estado"]["camadas"][0]["visto"], json!([100, 400, 300, 80]));
}

#[test]
fn o_psd_vai_e_volta_e_avisa_do_que_nao_leva() {
    let mut b = Banco::com(200, 100, "#ffffff");
    b.fazer("type.create", json!({"x": 10, "y": 50, "text": "Título", "size": 30, "color": "#101010"}));
    b.fazer("layer.newAdjustmentLayer.curves", json!({}));
    let c = b.em("a.psd");
    let v = b.pedir(json!({"pedido": "exportar", "caminho": c}));
    assert_eq!(v["avisos"], json!([]));
    b.fazer("layer.newFilterLayer.blur.gaussianBlur", json!({"radius": 3}));
    let v = b.pedir(json!({"pedido": "exportar", "caminho": b.em("b.psd")}));
    assert_eq!(v["avisos"][0]["codigo"], "ficou_de_fora", "{v}");
    let v = b.pedir(json!({"pedido": "abrir", "caminho": c}));
    let tipos: Vec<_> = v["estado"]["camadas"].as_array().unwrap().iter().map(|c| c["tipo"].as_str().unwrap()).collect();
    assert_eq!(tipos, ["ajuste", "texto", "cor"]);
}

#[test]
fn nunca_grava_por_cima_do_original_sem_se_dizer() {
    let mut b = Banco::com(20, 20, "#00ff00");
    let c = b.em("original.psd");
    b.pedir(json!({"pedido": "exportar", "caminho": c}));
    b.pedir(json!({"pedido": "abrir", "caminho": c}));
    let antes = std::fs::read(&c).unwrap();
    b.fazer("layer.newFillLayer.solidColor", json!({"color": "#ff0000"}));
    assert_eq!(b.erro(json!({"pedido": "exportar", "caminho": c})), "e_o_original");
    assert!(std::fs::read(&c).unwrap() == antes);
    let outro = b.em("outro.png");
    b.pedir(json!({"pedido": "exportar", "caminho": outro}));
    assert_eq!(b.erro(json!({"pedido": "exportar", "caminho": outro})), "ja_existe");
    b.pedir(json!({"pedido": "exportar", "caminho": c, "sobrepor": true}));
    assert!(std::fs::read(&c).unwrap() != antes);
}

#[test]
fn exporta_nos_tres_formatos_na_medida_do_destino() {
    let mut b = Banco::com(540, 960, "#3366cc");
    b.fazer("shape.create", json!({"kind": "ellipse", "rect": [100, 200, 300, 300], "fill": "#ffcc00"}));
    for (nome, medida) in [("a.jpg", None), ("a.png", Some((1080, 1920))), ("a.webp", Some((270, 480)))] {
        let c = b.em(nome);
        let mut p = json!({"pedido": "exportar", "caminho": c, "qualidade": 92});
        let (l, a) = medida.unwrap_or((540, 960));
        if medida.is_some() {
            p["largura"] = json!(l);
            p["altura"] = json!(a);
        }
        let v = b.pedir(p);
        assert_eq!((v["largura"].as_u64(), v["altura"].as_u64()), (Some(l), Some(a)));
        // Volta a abrir e vê-se a mesma coisa.
        let mut o = Banco::novo();
        let e = o.pedir(json!({"pedido": "abrir", "caminho": c, "nomeDaCamada": "Fotografia"}))["estado"].clone();
        assert_eq!((e["largura"].as_u64(), e["altura"].as_u64()), (Some(l), Some(a)));
        assert_eq!((e["camadas"][0]["fundo"].as_bool(), e["camadas"][0]["trancada"].as_bool()), (Some(false), Some(false)), "{nome}");
        let meio = o.pixel((250 * l / 540) as i32, (350 * a / 960) as i32);
        assert!(perto(meio, [255, 204, 0, 255], 8), "{nome}: {meio:?}");
        assert!(perto(o.pixel(3, 3), [0x33, 0x66, 0xcc, 255], 8), "{nome}");
    }
    // Outra forma não se estica: diz-se.
    assert_eq!(b.erro(json!({"pedido": "exportar", "caminho": b.em("b.jpg"), "largura": 1080, "altura": 1350})), "medida_invalida");
    assert_eq!(b.estado()["largura"].as_u64(), Some(540));
}

#[test]
fn um_ficheiro_mau_nao_leva_o_que_estava_aberto() {
    let mut b = Banco::com(20, 20, "#00ff00");
    let c = b.em("mau.psd");
    std::fs::write(&c, b"8BPS\0\x01nada disto e um psd").unwrap();
    let codigo = b.erro(json!({"pedido": "abrir", "caminho": c}));
    assert!(["ficheiro_estragado", "formato_desconhecido"].contains(&codigo), "{codigo}");
    assert_eq!(b.erro(json!({"pedido": "abrir", "caminho": b.em("nao-ha.psd")})), "ficheiro_nao_encontrado");
    assert_eq!(b.estado()["largura"].as_u64(), Some(20));
}

#[test]
fn diz_se_uma_imagem_colocada_esta_inclinada() {
    let mut b = Banco::com(200, 200, "#ffffff");
    let c = b.em("logo.png");
    b.pedir(json!({"pedido": "exportar", "caminho": c}));
    b.pedir(json!({"pedido": "colocar", "caminho": c, "nome": "Logótipo"}));
    let id = b.estado()["activa"].clone();
    for (rodar, inclinada) in [(0, false), (90, false), (15, true), (-15, false)] {
        b.fazer("edit.transform", json!({"layer": id, "rotate": rodar}));
        assert_eq!(b.estado()["camadas"][0]["inclinada"], json!(inclinada), "{rodar}");
    }
}

#[test]
fn coloca_uma_imagem_e_transforma_a_sem_perder_qualidade() {
    let mut o = Banco::com(100, 50, "#ff00ff");
    let c = o.em("logo.png");
    o.pedir(json!({"pedido": "exportar", "caminho": c}));
    let mut b = Banco::com(200, 200, "#ffffff");
    b.pedir(json!({"pedido": "colocar", "caminho": c, "nome": "Logótipo"}));
    let e = b.estado();
    assert_eq!((e["camadas"][0]["nome"].as_str(), e["camadas"][0]["tipo"].as_str()), (Some("Logótipo"), Some("objecto")));
    assert_eq!(b.pixel(100, 100), [255, 0, 255, 255]);
    let id = e["activa"].clone();
    for escala in [10, 1000] {
        b.fazer("edit.transform", json!({"layer": id, "scaleX": escala, "scaleY": escala}));
    }
    assert!(perto(b.pixel(100, 100), [255, 0, 255, 255], 2));
    b.pedir(json!({"pedido": "desfazer"}));
    b.pedir(json!({"pedido": "desfazer"}));
    b.pedir(json!({"pedido": "desfazer"}));
    assert_eq!(b.estado()["camadas"].as_array().unwrap().len(), 1);
}

#[test]
fn retoque_e_recorte() {
    let mut b = Banco::com(128, 128, "#d0a080");
    b.fazer("layer.new.layer", json!({}));
    b.fazer("paint.stroke", json!({"points": [[64, 64], [65, 64]], "size": 10, "hardness": 1, "color": "#000000"}));
    b.fazer("layer.new.layer", json!({"name": "Retoque"}));
    b.fazer("paint.spotHealing", json!({"points": [[64, 64], [65, 64]], "size": 24, "type": "contentAware", "sampleAllLayers": true}));
    assert!(perto(b.pixel(64, 64), [0xd0, 0xa0, 0x80, 255], 12), "{:?}", b.pixel(64, 64));
    b.fazer("image.crop", json!({"x": 32, "y": 0, "width": 64, "height": 128}));
    assert_eq!(b.estado()["largura"].as_u64(), Some(64));
    b.pedir(json!({"pedido": "desfazer"}));
    assert_eq!(b.estado()["largura"].as_u64(), Some(128));
}

#[test]
fn as_letras_da_marca_vem_com_o_editor() {
    let pasta = concat!(env!("CARGO_MANIFEST_DIR"), "/../src-tauri/recursos/legendas");
    if !Path::new(pasta).is_dir() {
        return; // o motor compilado fora do repositório
    }
    let mut m = Motor::novo(Some(Path::new(pasta)));
    let v = m.responder(&json!({"pedido": "fontes"})).ok().unwrap().valor;
    let pesos = m.responder(&json!({"pedido": "fontes", "familia": "Montserrat"})).ok().unwrap().valor["pesos"].clone();
    assert!([700, 800].iter().all(|p| pesos.as_array().unwrap().contains(&json!(p))), "{pesos}");
    assert!(v.to_string().contains("Montserrat"), "{v}");
}

#[test]
fn um_psd_a_preto_e_branco_puro_abre_a_cores() {
    let mut b = Banco::com(8, 8, "#ffffff");
    // O mais pequeno que há: 8×2, um bit por píxel, sem camadas. A primeira linha preta, a segunda branca.
    let mut psd = b"8BPS\0\x01\0\0\0\0\0\0\0\x01\0\0\0\x02\0\0\0\x08\0\x01\0\0".to_vec();
    psd.extend([0; 12]);
    psd.extend([0, 0, 0xff, 0x00]);
    let c = b.em("bitmap.psd");
    std::fs::write(&c, psd).unwrap();
    let v = b.pedir(json!({"pedido": "abrir", "caminho": c, "nomeDaCamada": "Foto"}));
    assert_eq!(v["estado"]["camadas"][0]["nome"], "Foto");
    let t = b.tentar(json!({"pedido": "tela", "x": 0, "y": 0, "l": 8, "a": 2, "f": 1})).ok().unwrap().dados;
    assert_eq!((&t[..4], &t[32..36]), (&[0, 0, 0, 255][..], &[255, 255, 255, 255][..]));
}

#[test]
fn um_gesto_que_falha_a_meio_nao_deixa_nada_para_refazer() {
    let mut b = Banco::com(32, 32, "#ffffff");
    b.fazer("layer.new.layer", json!({"name": "Boa"}));
    b.pedir(json!({"pedido": "desfazer"}));
    assert_eq!(b.estado()["podeRefazer"], true);
    b.erro(json!({"pedido": "fazer", "passos": [{"id": "layer.new.layer", "params": {"name": "Meia"}}, {"id": "layer.select", "params": {"layer": 999_999}}]}));
    let antes = b.estado();
    assert_eq!(antes["podeRefazer"], false);
    assert_eq!(b.pedir(json!({"pedido": "refazer"}))["estado"]["camadas"], antes["camadas"]);
}

#[test]
fn so_exporta_a_imagem_que_se_pediu() {
    let mut b = Banco::com(32, 32, "#ffffff");
    let (e, c) = (b.estado(), b.em("a.jpg"));
    let pedido = json!({"pedido": "exportar", "caminho": c, "sobrepor": true, "abertura": e["abertura"], "revisao": e["revisao"]});
    b.pedir(pedido.clone());
    b.fazer("layer.new.layer", json!({}));
    assert_eq!(b.erro(pedido.clone()), "mudou_entretanto");
    // Outro documento pode ter a mesma revisão, e não é a mesma imagem.
    b.pedir(json!({"pedido": "novo", "largura": 32, "altura": 32, "cor": "#000000"}));
    assert_eq!(b.estado()["revisao"], e["revisao"]);
    assert_eq!(b.erro(pedido), "mudou_entretanto");
}

#[test]
fn a_resolucao_do_documento_diz_se() {
    let mut b = Banco::com(32, 32, "#ffffff");
    assert_eq!(b.estado()["ppp"], 72.0);
}

/// Um ficheiro que não é sRGB, feito aqui: um rectângulo de cor convertido para o perfil pedido.
fn com_perfil(b: &mut Banco, nome: &str, perfil: &str) -> String {
    b.pedir(json!({"pedido": "novo", "largura": 40, "altura": 40, "cor": "#8090a0"}));
    b.m.sessao.execute("edit.convertToProfile", json!({"profile": perfil, "flatten": true})).unwrap();
    let doc = b.m.doc().unwrap().doc().clone();
    use photocraft_doc::ColorMode as M;
    assert_eq!(doc.mode, match nome { "cinza.jpg" => M::Grayscale, "cmyk.jpg" => M::Cmyk, _ => M::Rgb });
    let bytes = photocraft_io::export_with_renderer(&doc, "jpg", &ExportOptions::default(), &Interrupt::NONE, None).unwrap().bytes;
    let c = b.em(nome);
    std::fs::write(&c, bytes).unwrap();
    c
}

#[test]
fn as_cores_da_marca_saem_certas_em_qualquer_fotografia() {
    for (nome, perfil) in [("cinza.jpg", "gray-gamma-2.2"), ("cmyk.jpg", "coated-cmyk"), ("p3.jpg", "display-p3")] {
        let mut b = Banco::novo();
        let c = com_perfil(&mut b, nome, perfil);
        b.pedir(json!({"pedido": "abrir", "caminho": c, "nomeDaCamada": "Fotografia"}));
        b.fazer("shape.create", json!({"kind": "rect", "rect": [0, 0, 20, 40], "fill": "#e60f7d"}));
        assert!(perto(b.pixel(5, 20), [230, 15, 125, 255], 2), "{nome} no ecrã: {:?}", b.pixel(5, 20));
        for (l, a) in [(40, 40), (80, 80)] {
            let s = b.em("saida.jpg");
            b.pedir(json!({"pedido": "exportar", "caminho": s, "largura": l, "altura": a, "qualidade": 100, "sobrepor": true}));
            let d = photocraft_io::import("saida.jpg", &std::fs::read(&s).unwrap()).unwrap().document;
            assert_eq!(d.mode, photocraft_doc::ColorMode::Rgb, "{nome} a {l}");
            let mut o = Banco::novo();
            o.pedir(json!({"pedido": "abrir", "caminho": s}));
            assert!(perto(o.pixel(l / 8, a / 2), [230, 15, 125, 255], 6), "{nome} a {l}: {:?}", o.pixel(l / 8, a / 2));
        }
    }
}

#[test]
fn o_fundo_transparente_continua_transparente_noutra_medida() {
    let mut b = Banco::novo();
    b.pedir(json!({"pedido": "novo", "largura": 40, "altura": 40}));
    b.fazer("shape.create", json!({"kind": "rect", "rect": [20, 0, 20, 40], "fill": "#ff0000"}));
    for nome in ["a.png", "a.webp"] {
        let c = b.em(nome);
        b.pedir(json!({"pedido": "exportar", "caminho": c, "largura": 80, "altura": 80}));
        let mut o = Banco::novo();
        o.pedir(json!({"pedido": "abrir", "caminho": c}));
        assert_eq!(o.pixel(3, 3)[3], 0, "{nome}");
        assert!(perto(o.pixel(70, 40), [255, 0, 0, 255], 4), "{nome}: {:?}", o.pixel(70, 40));
    }
}

#[test]
fn desfazer_so_promete_o_que_cumpre() {
    let mut b = Banco::com(16, 16, "#ffffff");
    for n in 0..130 {
        b.fazer("layer.setProps", json!({"name": format!("n{n}")}));
    }
    let mut antes = b.estado()["camadas"][0]["nome"].clone();
    let mut vezes = 0;
    while b.estado()["podeDesfazer"] == true {
        let agora = b.pedir(json!({"pedido": "desfazer"}))["estado"]["camadas"][0]["nome"].clone();
        assert_ne!(agora, antes, "um «Desfazer» que não fez nada, ao {vezes}.º");
        antes = agora;
        vezes += 1;
    }
    assert!(vezes >= 40, "{vezes}");
    while b.estado()["podeRefazer"] == true {
        b.pedir(json!({"pedido": "refazer"}));
    }
    assert_eq!(b.estado()["camadas"][0]["nome"], "n129");
}

#[test]
fn um_grupo_move_se_e_estica_se_inteiro() {
    let mut b = Banco::com(100, 100, "#ffffff");
    b.fazer("shape.create", json!({"kind": "rect", "rect": [10, 10, 10, 10], "fill": "#ff0000"}));
    let v = b.fazer("shape.create", json!({"kind": "rect", "rect": [40, 10, 10, 10], "fill": "#0000ff"}));
    let ids = [v["estado"]["camadas"][0]["id"].clone(), v["estado"]["camadas"][1]["id"].clone()];
    b.fazer("layer.select", json!({"layers": ids}));
    b.fazer("layer.groupLayers", json!({}));
    b.fazer("layer.translate", json!({"dx": 0, "dy": 20}));
    assert!(perto(b.pixel(15, 35), [255, 0, 0, 255], 2) && perto(b.pixel(45, 35), [0, 0, 255, 255], 2), "não andou inteiro");
    b.fazer("edit.transform", json!({"matrix": [2, 0, 0, 2, 0, 0]}));
    assert!(perto(b.pixel(30, 70), [255, 0, 0, 255], 2) && perto(b.pixel(90, 70), [0, 0, 255, 255], 2), "não esticou inteiro");
}

#[test]
fn nenhum_comando_leva_o_caminho_de_um_ficheiro() {
    for mau in [json!({"file": "x"}), json!({"a": [{"url": "http://x"}]}), json!({"path": "/etc/passwd"}), json!({"profile": "C:\\a.icc"}), json!({"savePath": "x"}), json!({"folder": "x"})] {
        assert!(fala_de_ficheiros(&mau), "{mau}");
    }
    // Um caminho desenhado também se chama «path», e esse é dele.
    for bom in [json!({"path": "work"}), json!({"points": [[1, 2]]}), json!({"text": "a/b"}), Value::Null] {
        assert!(!fala_de_ficheiros(&bom), "{bom}");
    }
    let mut b = Banco::com(10, 10, "#ffffff");
    assert_eq!(b.erro(json!({"pedido": "fazer", "passos": [{"id": "layer.new.layer", "params": {"file": "/etc/passwd"}}]})), "pedido_invalido");
    assert_eq!(b.erro(json!({"pedido": "consultar", "id": "path.list", "params": {"folder": "/etc"}})), "pedido_invalido");
}

#[test]
fn o_historico_anda_para_qualquer_passo() {
    let mut b = Banco::com(20, 20, "#ffffff");
    for i in 0..3 {
        b.fazer("layer.new.layer", json!({"name": format!("c{i}")}));
    }
    let quantas = |e: &Value| e["estado"]["camadas"].as_array().unwrap().len();
    for (passo, camadas) in [(1, 2), (3, 4), (0, 1), (2, 3)] {
        assert_eq!(quantas(&b.pedir(json!({"pedido": "ir_para", "passo": passo}))), camadas, "passo {passo}");
    }
    assert_eq!(b.erro(json!({"pedido": "ir_para", "passo": 4})), "pedido_invalido");
    assert_eq!(b.erro(json!({"pedido": "ir_para", "passo": -1})), "pedido_invalido");
}

#[test]
fn cancelar_uma_previa_nao_a_deixa_em_refazer() {
    let mut b = Banco::com(20, 20, "#ffffff");
    b.pedir(json!({"pedido": "fazer", "previa": "j1", "passos": [{"id": "layer.new.layer"}]}));
    let e = b.pedir(json!({"pedido": "largar", "previa": "j1"}));
    assert_eq!((e["estado"]["podeRefazer"].as_bool(), e["estado"]["camadas"].as_array().unwrap().len()), (Some(false), 1));
}

#[test]
fn perguntar_nao_mexe_no_trabalho() {
    let mut b = Banco::com(20, 20, "#c2185b");
    let antes = b.estado();
    b.pedir(json!({"pedido": "consultar", "id": "document.sampleColor", "params": {"x": 5, "y": 5}}));
    assert_eq!(b.estado(), antes);
    assert_eq!(b.erro(json!({"pedido": "consultar", "id": "layer.new.layer"})), "pedido_invalido");
}

#[test]
fn o_histograma_conta_os_tons_que_se_veem() {
    let mut b = Banco::com(64, 64, "#c80000");
    let h = b.pedir(json!({"pedido": "histograma"}));
    let em = |c: usize, tom: usize| h[c][tom].as_u64().unwrap();
    assert!(em(0, 200) > 0 && em(0, 200) == em(1, 0) && em(1, 0) == em(2, 0) && em(3, 60) == em(0, 200), "{h}");
}

#[test]
fn a_miniatura_da_mascara_mostra_o_que_ela_esconde() {
    let mut b = Banco::com(40, 40, "#ffffff");
    let id = b.fazer("layer.new.layer", json!({}))["estado"]["activa"].as_u64().unwrap();
    b.fazer("edit.fill", json!({"contents": "foreground", "color": "#c2185b"}));
    b.fazer("select.rect", json!({"x": 0, "y": 0, "width": 20, "height": 40}));
    b.fazer("layer.layerMask.revealSelection", json!({}));
    let r = b.tentar(json!({"pedido": "miniatura", "camada": id, "mascara": true, "lado": 40})).unwrap_or_else(|e| panic!("{e:?}"));
    let l = r.valor["largura"].as_u64().unwrap() as usize;
    let em = |x: usize, y: usize| r.dados[(y * l + x) * 4];
    assert_eq!((em(5, 20), em(35, 20)), (255, 0));
}

#[test]
fn passar_a_linhas_com_a_caixa_crescida_nao_perde_texto() {
    let mut b = Banco::com(600, 450, "#ffffff");
    let frase = "um texto que dobra dentro da caixa dele";
    let e = b.fazer("type.create", json!({"text": frase, "box": [200, 40, 300, 160], "size": 60}));
    let q = &e["estado"]["camadas"][0]["texto"];
    b.fazer("type.edit", json!({"box": [0, 0, q["caixa"]["Box"]["width"], 9000], "transform": q["matriz"]}));
    let e = b.fazer("type.convertToPointText", json!({}));
    let c = &e["estado"]["camadas"][0];
    assert_eq!(c["texto"]["texto"].as_str().unwrap().split_whitespace().collect::<Vec<_>>().join(" "), frase);
    assert!(c["limites"][0].as_i64().unwrap().abs_diff(203) < 3 && c["limites"][1].as_i64().unwrap().abs_diff(43) < 3, "saiu do sítio: {}", c["limites"]);
}

#[test]
fn os_canais_escondidos_nao_se_veem_e_a_exportacao_nao_muda() {
    let mut b = Banco::com(40, 40, "#c86432");
    b.fazer("select.rect", json!({"x": 0, "y": 0, "width": 20, "height": 40}));
    b.fazer("select.saveSelection", json!({"name": "metade"}));
    b.fazer("select.deselect", json!({}));
    let r = b.fazer("channel.setVisible", json!({"channel": "red", "visible": false}));
    assert!(r["dano"].is_null(), "a imagem toda tem de se desenhar outra vez: {}", r["dano"]);
    assert_eq!(b.pixel(5, 5), [0, 100, 50, 255]);
    b.fazer("channel.target", json!({"channel": "green"}));
    assert_eq!(b.pixel(5, 5), [100, 100, 100, 255]);
    b.fazer("channel.target", json!({"channel": 0}));
    assert_eq!((b.pixel(5, 5), b.pixel(35, 5)), ([255; 4], [0, 0, 0, 255]));
    let f = b.em("s.png");
    b.pedir(json!({"pedido": "exportar", "caminho": f, "largura": 40, "altura": 40}));
    b.fazer("channel.target", json!({"channel": "composite"}));
    b.fazer("channel.setVisible", json!({"channel": 0, "visible": true}));
    assert_eq!((b.pixel(5, 5), b.pixel(35, 5)), ([200, 100, 50, 255], [228, 50, 25, 255]));
    b.pedir(json!({"pedido": "abrir", "caminho": f}));
    assert_eq!(b.pixel(5, 5), [200, 100, 50, 255]);
}

#[test]
fn o_que_nasce_sem_nome_fica_na_lingua_do_ecra_e_num_so_passo() {
    let mut b = Banco::com(40, 40, "#c86432");
    let nomes = json!({"Layer": "Imagem", "copy": "{nome} (cópia)", "Background": "Fundo"});
    b.fazer("select.rect", json!({"x": 0, "y": 0, "width": 20, "height": 40}));
    let quantos = |b: &mut Banco| b.estado()["historico"]["agora"].as_u64();
    let antes = quantos(&mut b);
    let e = b.pedir(json!({"pedido": "fazer", "passos": [{"id": "layer.stampVisible"}], "nomes": nomes}))["estado"].clone();
    assert_eq!(e["camadas"][0]["nome"], "Imagem 1");
    assert_eq!(quantos(&mut b), antes.map(|n| n + 1));
    // O que a pessoa escreveu fica como ela escreveu.
    let e = b.pedir(json!({"pedido": "fazer", "passos": [{"id": "layer.setProps", "params": {"name": "Layer 1"}}], "nomes": nomes}))["estado"].clone();
    assert_eq!(e["camadas"][0]["nome"], "Layer 1");
    b.pedir(json!({"pedido": "desfazer"}));
    b.pedir(json!({"pedido": "desfazer"}));
    assert_eq!(b.estado()["camadas"].as_array().map(Vec::len), Some(1));
}

#[test]
fn o_que_uma_janela_so_mostrava_nao_vai_para_o_disco() {
    for (aceite, espera) in [(false, 1), (true, 2)] {
        let mut b = Banco::com(32, 32, "#ffffff");
        let c = b.em("a.hnfoto");
        b.pedir(json!({"pedido": "guardar", "caminho": c}));
        b.pedir(json!({"pedido": "fazer", "previa": "janela#1", "passos": [{"id": "layer.new.layer"}]}));
        if aceite {
            b.pedir(json!({"pedido": "aceitar", "previa": "janela#1"}));
        }
        b.m.ultima_vontade();
        let v = b.pedir(json!({"pedido": "abrir", "caminho": c}));
        assert_eq!(v["estado"]["camadas"].as_array().map(Vec::len), Some(espera));
    }
}

#[test]
fn uma_camada_de_texto_fica_com_o_nome_do_que_se_escreveu() {
    let mut b = Banco::com(32, 32, "#ffffff");
    let e = b.pedir(json!({"pedido": "fazer", "passos": [{"id": "type.create", "params": {"text": "Shape", "x": 2, "y": 20, "size": 10}}], "nomes": {"Shape": "Forma"}}))["estado"].clone();
    assert_eq!(e["camadas"][0]["nome"], "Shape");
}

#[test]
fn a_reducao_rapida_tem_a_mesma_medida_e_a_certa_nao_muda() {
    let mut b = Banco::com(90, 70, "#c86432");
    b.fazer("shape.create", json!({"kind": "ellipse", "rect": [10, 10, 50, 40], "fill": "#1e50c8"}));
    let pedido = |rapida: bool| json!({"pedido": "tela", "x": 0, "y": 0, "l": 90, "a": 70, "f": 4, "rapida": rapida});
    let certa = b.tentar(pedido(false)).ok().unwrap();
    let rapida = b.tentar(pedido(true)).ok().unwrap();
    assert_eq!(rapida.valor, certa.valor);
    assert_eq!(rapida.dados.len(), certa.dados.len());
    assert!(b.tentar(pedido(false)).ok().unwrap().dados == certa.dados);
}

/// O pincel da máscara rápida põe vermelho: tem de se ver, sair ao desligá-la, e nunca ir para o ficheiro que se exporta.
#[test]
fn a_mascara_rapida_ve_se_a_vermelho() {
    let mut b = Banco::com(64, 64, "#ffffff");
    b.fazer("select.editInQuickMaskMode", json!({"on": true}));
    let r = b.fazer("paint.stroke", json!({"points": [[10, 10], [11, 10]], "size": 16, "hardness": 1, "color": "#000000", "target": "quickMask"}));
    assert!(!r["dano"].as_array().is_some_and(|d| d[2].as_u64() == Some(0)), "o ecrã tem de saber que mudou: {}", r["dano"]);
    assert!(perto(b.pixel(10, 10), [255, 128, 128, 255], 2), "{:?}", b.pixel(10, 10));
    assert_eq!(b.pixel(50, 50), [255; 4]);
    let r = b.fazer("select.editInQuickMaskMode", json!({"on": false}));
    assert!(r["dano"].is_null(), "ao sair, a imagem toda tem de se desenhar outra vez: {}", r["dano"]);
    assert_eq!(b.pixel(10, 10), [255; 4]);
    assert!(b.estado()["seleccao"].is_array());
}

#[test]
fn o_que_nao_serve_numa_mascara_di_lo_em_portugues() {
    let mut b = Banco::com(64, 64, "#ffffff");
    b.fazer("layer.new.layer", json!({}));
    b.fazer("select.editInQuickMaskMode", json!({"on": true}));
    for (id, params) in [
        ("paint.redEye", json!({"x": 5, "y": 5})),
        ("paint.colorReplacement", json!({"points": [[5, 5], [9, 9]], "size": 8, "color": "#ff0000"})),
        ("paint.historyBrush", json!({"points": [[5, 5], [9, 9]], "size": 8})),
        ("paint.artHistoryBrush", json!({"points": [[5, 5], [9, 9]], "size": 8})),
    ] {
        assert_eq!(b.erro(json!({"pedido": "fazer", "passos": [{"id": id, "params": params}]})), "na_mascara", "{id}");
    }
}

#[test]
fn o_texto_que_nao_cabe_na_caixa_diz_se() {
    let mut b = Banco::com(600, 400, "#ffffff");
    b.fazer("type.create", json!({"text": "Gel que dura três semanas", "size": 60, "box": [20, 20, 300, 80]}));
    let texto = |b: &mut Banco| b.estado()["camadas"][0].clone();
    let t = texto(&mut b);
    assert_eq!(t["texto"]["naoCabe"], true, "{t}");
    b.fazer("type.edit", json!({"layer": t["id"], "text": "Gel"}));
    assert_eq!(texto(&mut b)["texto"]["naoCabe"], false);
    // Ao longo de uma linha, perde-se o que passa do fim dela.
    b.fazer("path.set", json!({"path": {"subpaths": [{"knots": [[50, 200], [250, 200]], "closed": false}]}}));
    b.fazer("type.create", json!({"text": "Gel", "size": 40, "x": 50, "y": 200}));
    b.fazer("type.attachToPath", json!({"at": [50, 200]}));
    let t = texto(&mut b);
    assert_eq!(t["texto"]["naoCabe"], false, "{t}");
    b.fazer("type.edit", json!({"layer": t["id"], "text": "Gel que dura três semanas"}));
    assert_eq!(texto(&mut b)["texto"]["naoCabe"], true);
    // Um texto sem caixa nunca se corta.
    b.fazer("type.create", json!({"text": "Gel que dura três semanas", "size": 200, "x": 10, "y": 300}));
    assert_eq!(texto(&mut b)["texto"]["naoCabe"], false);
}

#[test]
fn uma_fotografia_com_mascara_diz_o_que_se_ve() {
    let mut b = Banco::com(600, 400, "#ffffff");
    b.fazer("shape.create", json!({"kind": "rect", "rect": [100, 50, 400, 300], "fill": "#2040a0"}));
    let c = b.estado()["camadas"][0].clone();
    assert!(c.get("visto").is_none());
    b.pedir(json!({"pedido": "fazer", "passos": [{"id": "select.rect", "params": {"x": 200, "y": 100, "width": 500, "height": 100}}, {"id": "layer.layerMask.revealSelection", "params": {"layer": c["id"]}}]}));
    let c = b.estado()["camadas"][0].clone();
    assert_eq!((&c["limites"], &c["visto"]), (&json!([100, 50, 400, 300]), &json!([200, 100, 300, 100])));
    b.fazer("edit.transform", json!({"layer": c["id"], "matrix": [0.5, 0, 0, 0.5, 0, 0]}));
    assert_eq!(b.estado()["camadas"][0]["visto"], json!([100, 50, 150, 50]));
}

#[test]
fn uma_fotografia_com_mascara_vectorial_diz_o_que_se_ve() {
    let mut b = Banco::com(600, 400, "#ffffff");
    b.fazer("layer.new.layer", json!({"name": "Fotografia"}));
    b.fazer("edit.fill", json!({"contents": "color", "color": "#2040a0"}));
    let id = b.estado()["camadas"][0]["id"].clone();
    b.fazer("path.set", json!({"path": {"subpaths": [{"knots": [[200, 100], [300, 100], [300, 250], [200, 250]]}]}}));
    b.fazer("layer.vectorMask.currentPath", json!({"layer": id}));
    assert_eq!(b.estado()["camadas"][0]["visto"], json!([200, 100, 100, 150]));
    // Com as duas máscaras, vê-se o que as duas deixam; desligada, a vectorial não conta.
    b.pedir(json!({"pedido": "fazer", "passos": [{"id": "select.rect", "params": {"x": 0, "y": 0, "width": 250, "height": 400}}, {"id": "layer.layerMask.revealSelection", "params": {"layer": id}}]}));
    assert_eq!(b.estado()["camadas"][0]["visto"], json!([200, 100, 50, 150]));
    b.fazer("layer.vectorMask.enabled", json!({"layer": id, "enabled": false}));
    assert_eq!(b.estado()["camadas"][0]["visto"], json!([0, 0, 250, 400]));
}
