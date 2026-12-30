//! O que se desenha por cima do documento: o que a ferramenta devolve (linhas, pegas, medidas) e as marcas da selecção
//! (contornos, pontos de âncora, caixa). Sai tudo em píxeis de ecrã, pronto a desenhar.
//!
//! As marcas da selecção seguem as regras do ecrã original do motor (MIT/Apache-2.0, `ui-egui/src/canvas`).

use craft_geom::kurbo::PathEl;
use craft_geom::{Affine, AnchorKind, BezPath, Point};
use serde_json::{Value, json};
use vectorcraft_doc::{Node, NodeId, NodeKind, SymbolBoxes, TextKind};
use vectorcraft_engine::Session;
use vectorcraft_tools::marks::{ViewHides, over_limit};
use vectorcraft_tools::{Overlay, blendwidget, catalog, corners::CornerWidgets, direct, objects_on_path, pie, select, shape, sidewidget, typewidget};

use crate::vista::Vista;

/// Acima disto os contornos da selecção passam a uma caixa, e os pontos de âncora não se desenham todos.
const PONTOS_MAX: usize = 60_000;

fn arredondar(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

fn ponto(m: Affine, p: Point) -> Value {
    let q = m * p;
    json!([arredondar(q.x), arredondar(q.y)])
}

/// O caminho em texto SVG, já no ecrã.
fn caminho(m: Affine, p: &BezPath) -> String {
    use std::fmt::Write;
    let mut s = String::with_capacity(p.elements().len() * 16);
    let mut um = |letra: char, pontos: &[Point]| {
        s.push(letra);
        for (i, p) in pontos.iter().enumerate() {
            let q = m * *p;
            let _ = write!(s, "{}{} {}", if i == 0 { "" } else { " " }, arredondar(q.x), arredondar(q.y));
        }
    };
    for e in p.elements() {
        match *e {
            PathEl::MoveTo(a) => um('M', &[a]),
            PathEl::LineTo(a) => um('L', &[a]),
            PathEl::QuadTo(a, b) => um('Q', &[a, b]),
            PathEl::CurveTo(a, b, c) => um('C', &[a, b, c]),
            PathEl::ClosePath => um('Z', &[]),
        }
    }
    s
}

/// As guias da ferramenta, pela ordem em que se desenham.
pub fn da_ferramenta(guias: &[Overlay], vista: &Vista) -> Vec<Value> {
    let m = vista.para_ecra();
    let raio = |r: f64| arredondar(r * vista.zoom);
    guias
        .iter()
        .flat_map(|g| -> Vec<Value> {
            vec![match g {
                Overlay::Marquee(r) => json!({"k": "laco", "d": caminho(m, &rectangulo(*r))}),
                Overlay::SelectionMarquee { rect, enclosed, .. } => json!({"k": "laco", "d": caminho(m, &rectangulo(*rect)), "dentro": enclosed}),
                Overlay::Path { path, color, width, dashed } => json!({"k": "caminho", "d": caminho(m, path), "c": color, "w": width, "t": dashed}),
                Overlay::SharedPath { path, color, dash } => json!({"k": "caminho", "d": caminho(m, path), "c": color, "w": 1, "t": dash.is_some()}),
                Overlay::Band { path, color, width } => json!({"k": "faixa", "d": caminho(m, path), "c": color, "w": width}),
                Overlay::Outlines { paths, color, .. } => {
                    return paths.iter().map(|p| json!({"k": "caminho", "d": caminho(m, p), "c": color, "w": 1})).collect();
                }
                Overlay::Line { a, b, color, dashed } => json!({"k": "linha", "a": ponto(m, *a), "b": ponto(m, *b), "c": color, "t": dashed}),
                Overlay::TextCaret { a, b, dashed, .. } => json!({"k": "cursor", "a": ponto(m, *a), "b": ponto(m, *b), "t": dashed}),
                Overlay::Anchor { p, color, filled, size } => json!({"k": "ancora", "p": ponto(m, *p), "c": color, "cheia": filled, "w": size}),
                Overlay::CurvePoint { p, color, filled, size } => json!({"k": "bola", "p": ponto(m, *p), "c": color, "cheia": filled, "w": size}),
                Overlay::Handle { p, color } => json!({"k": "pega", "p": ponto(m, *p), "c": color}),
                Overlay::Label { p, text, color } => json!({"k": "etiqueta", "p": ponto(m, *p), "texto": text, "c": color}),
                Overlay::Measure { p, text } => json!({"k": "medida", "p": ponto(m, *p), "texto": text}),
                Overlay::ValueBox { cells, from, to, room } => json!({
                    "k": "valores", "a": ponto(m, *from), "b": ponto(m, *to),
                    "espaco": room.map(|(c, r)| json!([ponto(m, c), raio(r)])),
                    "celulas": cells.iter().map(|c| json!({"nome": c.name, "texto": c.text, "escrito": c.typed, "activa": c.active, "escolhida": c.selected, "errada": c.invalid})).collect::<Vec<_>>(),
                }),
                Overlay::Distance { a, b, text, color } => json!({"k": "distancia", "a": ponto(m, *a), "b": ponto(m, *b), "texto": text, "c": color}),
                Overlay::Highlight { quad, color } => json!({"k": "mancha", "d": caminho(m, &quadrilatero(*quad)), "c": color}),
                Overlay::TextSelection { quad } => json!({"k": "texto", "d": caminho(m, &quadrilatero(*quad))}),
                Overlay::Swatch { p, color, selected } => json!({"k": "amostra", "p": ponto(m, *p), "c": color, "cheia": selected}),
                Overlay::GridLine { a, b, color } => json!({"k": "linha", "a": ponto(m, *a), "b": ponto(m, *b), "c": color}),
                Overlay::GridSnapGuide { a, b, color } => json!({"k": "linha", "a": ponto(m, *a), "b": ponto(m, *b), "c": color, "t": true}),
                Overlay::HoverText { center, radius, text } => json!({"k": "dica", "p": ponto(m, *center), "w": raio(*radius), "texto": text}),
            }]
        })
        .collect()
}

fn rectangulo(r: craft_geom::Rect) -> BezPath {
    quadrilatero([Point::new(r.x0, r.y0), Point::new(r.x1, r.y0), Point::new(r.x1, r.y1), Point::new(r.x0, r.y1)])
}

fn quadrilatero([a, b, c, d]: [Point; 4]) -> BezPath {
    let mut p = BezPath::new();
    p.move_to(a);
    [b, c, d].into_iter().for_each(|q| p.line_to(q));
    p.close_path();
    p
}

/// O que se vê de um objecto: num grupo de recorte só o caminho que recorta, num envelope só a malha dele.
fn percorrer<'a>(n: &'a Node, f: &mut impl FnMut(&'a Node)) {
    f(n);
    if matches!(n.kind, NodeKind::Envelope { .. }) {
        return;
    }
    if n.clips() {
        if let Some(c) = n.clipping_path() {
            percorrer(c, f);
        }
        return;
    }
    for c in ViewHides::default().children(n) {
        percorrer(c, f);
    }
}

/// O contorno de um objecto, para o realçar.
fn contorno(n: &Node, simbolos: &SymbolBoxes) -> BezPath {
    let mut p = BezPath::new();
    percorrer(n, &mut |c| match &c.kind {
        NodeKind::Path { path, .. } => p.extend(path.to_bezpath()),
        NodeKind::Text(t) if c.extras().perspective.is_none() => {
            if let Some(f) = t.area_frame().or_else(|| t.type_path()) {
                p.extend(f.to_bezpath());
            } else if matches!(t.kind, TextKind::Point) {
                for (a, b) in t.baselines() {
                    p.move_to(t.xf * a);
                    p.line_to(t.xf * b);
                }
            }
        }
        NodeKind::Image(_) => p.extend(c.image_frame().into_iter().flatten()),
        NodeKind::Text(_) | NodeKind::SymbolInstance { .. } => p.extend(c.drawn_corners(simbolos).map(quadrilatero).into_iter().flatten()),
        NodeKind::PlacedDocument(d) => p.extend(quadrilatero(d.corners())),
        NodeKind::Mesh(malha) => p.extend(malha.lines().to_bezpath()),
        NodeKind::Envelope { .. } => {
            if let Some((linhas, _)) = vectorcraft_doc::live::envelope_overlay(c) {
                p.extend(linhas.to_bezpath());
            }
        }
        _ => {}
    });
    p
}

/// As marcas da selecção: contornos, pontos de âncora e pegas, cantos vivos e a caixa.
pub fn da_seleccao(sessao: &mut Session, vista: &Vista) -> Vec<Value> {
    let mut saida = Vec::new();
    let ferramenta = sessao.tool_id();
    let info = vista.do_motor();
    let m = vista.para_ecra();
    if vista.contornos_da_seleccao
        && let Some(st) = sessao.active()
    {
        let (doc, sel) = (&st.doc, &st.selection);
        let nos = || sel.objects.iter().filter_map(|id| doc.node(*id));
        let demais = over_limit(nos(), |_| 0, ViewHides::default(), PONTOS_MAX);
        let simbolos = doc.symbol_boxes();
        if demais {
            if let Some(r) = doc.bounds_of(&sel.objects, true) {
                let cor = sel.objects.first().map(|id| doc.layer_color(*id));
                saida.push(json!({"k": "contorno", "d": caminho(m, &rectangulo(r)), "c": cor}));
            }
        } else {
            for id in &sel.objects {
                let Some(n) = doc.node(*id) else { continue };
                let p = contorno(n, &simbolos);
                if !p.elements().is_empty() {
                    saida.push(json!({"k": "contorno", "d": caminho(m, &p), "c": doc.layer_color(*id), "chave": sel.key == Some(*id)}));
                }
            }
            pontos(sessao, ferramenta, m, &mut saida);
        }
        cantos(sessao, ferramenta, vista, m, &mut saida);
    }
    if vista.caixa {
        caixa(sessao, ferramenta, info, m, &mut saida);
    }
    pegas_das_formas(sessao, ferramenta, vista, m, &mut saida);
    fatias(sessao, ferramenta, m, &mut saida);
    mosaico(sessao, ferramenta, m, &mut saida);
    saida
}

/// As pegas que a selecção e as ferramentas de forma já agarram, mas não desenham: o texto (ponto ou área), os lados do
/// polígono, a fatia da elipse, as misturas e os objectos num caminho.
fn pegas_das_formas(sessao: &mut Session, ferramenta: &str, vista: &Vista, m: Affine, saida: &mut Vec<Value>) {
    let info = vista.do_motor();
    let parada = !sessao.tool_busy();
    let de_forma = shape::shows_shape_widgets(ferramenta) && parada;
    let caixa = if vista.caixa && !sessao.tool_transforming() && (ferramenta == "selection" || de_forma) {
        sessao.with_tool_context(info, |cx| select::selection_box(cx))
    } else {
        None
    };
    let Some(st) = sessao.active() else { return };
    let (doc, sel, zoom) = (&st.doc, &st.selection, vista.zoom);
    let mut por = |forma: &str, p: Point, liga: Option<Point>, id: Option<NodeId>, cheia: bool, raio: f64| {
        let cor = id.or(sel.objects.first().copied()).map(|id| doc.layer_color(id));
        saida.push(json!({"k": "peca", "forma": forma, "p": ponto(m, p), "b": liga.map(|q| ponto(m, q)), "c": cor, "cheia": cheia, "w": raio}));
    };
    if let Some(b) = caixa {
        if let Some(w) = typewidget::TypeWidget::of(doc, sel, &b, zoom) {
            por("bola", w.at, None, None, w.area, typewidget::RADIUS_PX.into());
        }
        if let Some(w) = sidewidget::SideWidget::of(doc, sel, &b, zoom) {
            por("losango", w.at, None, None, false, sidewidget::RADIUS_PX.into());
        }
    }
    if vista.caixa && (ferramenta == "selection" || de_forma) {
        for w in pie::PieWidget::of(doc, sel, zoom) {
            por("bola", w.at, Some(w.on), Some(w.id), false, pie::RADIUS_PX.into());
        }
    }
    if matches!(ferramenta, "selection" | "blend") {
        let r = vista.rotacao.to_radians();
        for w in blendwidget::BlendWidget::of(doc, sel, zoom, craft_geom::Vec2::new(-r.sin(), -r.cos())) {
            por("bola", w.at, Some(w.on), Some(w.id), w.control == blendwidget::BlendControl::Easing, blendwidget::RADIUS_PX.into());
        }
    }
    if matches!(ferramenta, "selection" | "objectsOnPath") {
        let pegas = objects_on_path::Widgets::of(doc, sel, zoom);
        for w in &pegas.members {
            por("bola", w.at, None, Some(w.group), w.chosen, objects_on_path::MEMBER_RADIUS_PX.into());
        }
        if let Some(w) = pegas.rotate_all {
            por("bola", w.at, Some(w.pivot), Some(w.group), false, objects_on_path::ROTATE_ALL_RADIUS_PX.into());
        }
        if let Some(w) = pegas.space {
            por("quadrado", w.at, Some(w.last), Some(w.group), false, objects_on_path::SPACE_HALF_PX.into());
        }
        if let Some(w) = pegas.move_all {
            por("losango", w.at, Some(w.first), Some(w.group), false, objects_on_path::MOVE_ALL_HALF_PX.into());
        }
    }
}

/// As fatias, com o número de cada uma. As que o motor inventa para encher o resto vão esbatidas.
fn fatias(sessao: &Session, ferramenta: &str, m: Affine, saida: &mut Vec<Value>) {
    if !matches!(ferramenta, "slice" | "sliceSelection") {
        return;
    }
    let Some(st) = sessao.active() else { return };
    for f in st.doc.slice_layout(vectorcraft_render::encode::slice_reach) {
        let da_pessoa = f.source != vectorcraft_doc::SliceSource::Auto;
        saida.push(json!({"k": "folha", "d": caminho(m, &rectangulo(f.rect)), "p": ponto(m, f.rect.origin()), "texto": f.number.to_string(), "cheia": da_pessoa}));
    }
}

/// As folhas em que o desenho sai impresso, enquanto se usa a ferramenta que as move.
fn mosaico(sessao: &Session, ferramenta: &str, m: Affine, saida: &mut Vec<Value>) {
    let Some(st) = sessao.active() else { return };
    if ferramenta != "printTiling" && !st.print_tiling {
        return;
    }
    let caixa = |r: [f64; 4]| craft_geom::Rect::new(r[0], r[1], r[2], r[3]);
    for f in vectorcraft_engine::cmd::printtiling::pages(&st.doc).unwrap_or_default() {
        saida.push(json!({"k": "folha", "d": caminho(m, &rectangulo(caixa(f.page))), "p": ponto(m, caixa(f.imageable).origin()), "texto": f.number.to_string(), "cheia": f.printed}));
        saida.push(json!({"k": "folha", "d": caminho(m, &rectangulo(caixa(f.imageable))), "t": true, "cheia": f.printed}));
    }
}

/// Os pontos de âncora: cheios os escolhidos, vazios os outros do mesmo caminho, e as pegas dos que as mostram.
fn pontos(sessao: &Session, ferramenta: &str, m: Affine, saida: &mut Vec<Value>) {
    let Some(st) = sessao.active() else { return };
    let (doc, sel) = (&st.doc, &st.selection);
    let edita = catalog::edits_anchors(ferramenta);
    let esconde = sessao.prefs.hide_anchors_with_selection_and_shape_tools && (ferramenta == "selection" || shape::shows_shape_widgets(ferramenta));
    let mostra_pegas = sessao.prefs.show_handles_multiple_anchors || !direct::several_points_selected(doc, sel);
    for id in &sel.objects {
        let Some(n) = doc.node(*id) else { continue };
        let parcial = sel.partial(*id);
        if esconde && parcial.is_none() {
            continue;
        }
        let cor = doc.layer_color(*id);
        percorrer(n, &mut |c| {
            let NodeKind::Path { path, .. } = &c.kind else { return };
            let segmentos = sel.segments.get(&c.id);
            for (si, ai, a) in path.anchors() {
                let cheia = segmentos.is_none() && parcial.is_none_or(|s| s.contains(&(si, ai)));
                saida.push(json!({"k": "ancora", "p": ponto(m, a.p), "c": cor, "cheia": cheia, "suave": a.kind == AnchorKind::Smooth}));
            }
        });
    }
    if edita || !sel.anchors.is_empty() {
        for (id, _, _, a) in direct::handles_shown(doc, sel, mostra_pegas) {
            let cor = doc.layer_color(id);
            for h in [a.h_in, a.h_out] {
                if h != a.p {
                    saida.push(json!({"k": "linha", "a": ponto(m, a.p), "b": ponto(m, h), "c": cor}));
                    saida.push(json!({"k": "pega", "p": ponto(m, h), "c": cor}));
                }
            }
        }
    }
}

/// As bolinhas que arredondam os cantos.
fn cantos(sessao: &Session, ferramenta: &str, vista: &Vista, m: Affine, saida: &mut Vec<Value>) {
    let directa = matches!(ferramenta, "directSelection" | vectorcraft_tools::shared::ID);
    if !(ferramenta == "selection" || directa || (shape::shows_shape_widgets(ferramenta) && !sessao.tool_busy())) {
        return;
    }
    let Some(st) = sessao.active() else { return };
    let Some(c) = CornerWidgets::showing(&st.doc, &st.selection, vista.zoom, directa, vista.cantos, sessao.prefs.hide_corner_widget_above) else { return };
    saida.extend(c.visible_on().map(|(id, p, escolhido)| json!({"k": "canto", "p": ponto(m, p), "c": st.doc.layer_color(id), "cheia": escolhido})));
}

/// A caixa à volta da selecção. Esconde-se enquanto se move ou roda, para se ver só o desenho a ir com a mão.
fn caixa(sessao: &mut Session, ferramenta: &str, info: vectorcraft_engine::ViewInfo, m: Affine, saida: &mut Vec<Value>) {
    let redimensiona = sessao.tool_resizing();
    let a_mover = sessao.move_drag_box();
    let a_desenhar = sessao.draws_new_shape_box();
    let segue = redimensiona || a_mover.is_some() || a_desenhar;
    let de_forma = shape::shows_shape_widgets(ferramenta);
    let mostra = (ferramenta == "selection" || (de_forma && (!sessao.tool_busy() || segue))) && (segue || !sessao.tool_transforming());
    if !mostra {
        return;
    }
    let adiada = if redimensiona || a_desenhar { sessao.deferred_transform_box() } else { None };
    let Some(st) = sessao.active() else { return };
    let inteira = !st.selection.is_empty() && st.selection.anchors.is_empty();
    let cor = st.selection.objects.first().map(|id: &NodeId| st.doc.layer_color(*id));
    let (b, cor) = if let Some((b, c)) = adiada {
        (b, Some(c))
    } else if !inteira || (a_desenhar && sessao.interaction_unapplied()) {
        return;
    } else if let Some(b) = a_mover {
        (b, cor)
    } else {
        let Some(b) = sessao.with_tool_context(info, |cx| select::selection_box(cx)) else { return };
        (b, cor)
    };
    let quina = b.corners();
    saida.push(json!({"k": "caixa", "p": quina.map(|q| ponto(m, q)), "c": cor, "angulo": arredondar(b.angle)}));
}

/// O contorno do objecto que um clique apanharia.
pub fn ao_passar(sessao: &mut Session, p: Point, mods: vectorcraft_tools::Mods, vista: &Vista) -> Option<Value> {
    let ferramenta = sessao.tool_id();
    if sessao.tool_busy() || !vista.guias_inteligentes {
        return None;
    }
    let escolhe = catalog::is_selection_tool(ferramenta);
    let id = if escolhe {
        let st = sessao.active()?;
        let isolado = st.isolation;
        let opcoes = vectorcraft_doc::hit::HitOptions {
            tol: sessao.prefs.selection_tolerance / vista.zoom,
            outline: vista.contornos,
            path_only: sessao.prefs.object_selection_by_path_only,
            type_path_only: sessao.prefs.type_selection_by_path_only,
            scope: isolado,
            skip_guides: true,
            clip_outlines: true,
            ..Default::default()
        };
        let toque = sessao.selection_hit(p, opcoes, true)?;
        let id = if ferramenta == "selection" { toque.top_object(isolado) } else { toque.leaf };
        if sessao.active()?.selection.contains(id) {
            return None;
        }
        id
    } else {
        sessao.hover_object(p, mods, vista.do_motor())?.id
    };
    let st = sessao.active()?;
    let n = st.doc.node(id)?;
    if over_limit([n], |_| 0, ViewHides::default(), PONTOS_MAX) {
        return None;
    }
    Some(json!({"k": "contorno", "d": caminho(vista.para_ecra(), &contorno(n, &st.doc.symbol_boxes())), "c": st.doc.layer_color(id), "passar": true}))
}
