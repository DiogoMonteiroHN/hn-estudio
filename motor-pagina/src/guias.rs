//! O que se desenha por cima das folhas: margens, colunas, guias, molduras, portas de ligação, texto marcado, selecção e
//! o que a ferramenta devolve. Sai tudo em píxeis de ecrã, pronto a desenhar.
//!
//! O motor só desenha o que se imprime. As regras destas marcas seguem o ecrã original dele (MIT/Apache-2.0,
//! `ui-egui/src/canvas`), que por sua vez segue o InDesign.

use std::collections::{BTreeMap, HashSet};
use std::ops::Range;

use designcraft_compose as compose;
use designcraft_doc::{Content, Document, Item, ItemId, Orientation, Shape, StoryId};
use designcraft_engine::Session;
use designcraft_geom::kurbo::PathEl;
use designcraft_geom::{Affine, BezPath, Point, Rect};
use designcraft_tools::{CanvasLayout, Overlay, OverlayRole, SpreadSlot, anchored, select, thread};
use serde_json::{Value, json};

use crate::vista::Vista;

/// A cor de quem não tem camada, e a das escolhas.
const AZUL: [u8; 3] = [79, 153, 255];
const GUIA: [u8; 3] = [74, 227, 255];
const FOLHA: [u8; 3] = [0x4a, 0x4a, 0x4a];
/// O castanho do InDesign para a imagem dentro da moldura.
const CONTEUDO: [u8; 3] = [196, 111, 43];
/// Até onde se desce em grupos dentro de grupos.
const FUNDO_MAX: usize = 32;
/// Quantas marcas de caracteres ocultos se mandam: acima disto já não se lê nada.
const OCULTOS_MAX: usize = 6000;

fn arredondar(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

fn ponto(m: Affine, p: Point) -> Value {
    let q = m * p;
    json!([arredondar(q.x), arredondar(q.y)])
}

fn cor([r, g, b]: [u8; 3]) -> String {
    format!("#{r:02x}{g:02x}{b:02x}")
}

fn juntar(s: &mut String, m: Affine, p: &BezPath) {
    use std::fmt::Write;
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
}

fn caminho(m: Affine, p: &BezPath) -> String {
    let mut s = String::with_capacity(p.elements().len() * 16);
    juntar(&mut s, m, p);
    s
}

fn quadrilatero([a, b, c, d]: [Point; 4]) -> BezPath {
    let mut p = BezPath::new();
    p.move_to(a);
    [b, c, d].into_iter().for_each(|q| p.line_to(q));
    p.close_path();
    p
}

fn rectangulo(r: Rect) -> BezPath {
    quadrilatero([Point::new(r.x0, r.y0), Point::new(r.x1, r.y0), Point::new(r.x1, r.y1), Point::new(r.x0, r.y1)])
}

fn segmento(a: Point, b: Point) -> BezPath {
    let mut p = BezPath::new();
    p.move_to(a);
    p.line_to(b);
    p
}

fn cor_de(doc: &Document, it: &Item) -> [u8; 3] {
    doc.layer(it.layer).map_or(AZUL, |l| l.color)
}

fn escondido(doc: &Document, it: &Item) -> bool {
    it.hidden || doc.layer(it.layer).is_some_and(|l| !l.visible)
}

/// Dos pontos da folha onde o objecto está para píxeis de ecrã. Nada, se essa folha não está na mesa.
fn lugar(doc: &Document, mesa: &CanvasLayout, id: ItemId, ecra: Affine) -> Option<Affine> {
    let loc = doc.find(id)?;
    Some(ecra * mesa.slot(loc.spread)?.xf * doc.parent_xf(&loc))
}

/// Junta num só caminho os traços da mesma cor e do mesmo feitio: numa folha cheia são centenas.
#[derive(Default)]
struct Tracos(BTreeMap<(&'static str, String, bool), String>);

impl Tracos {
    fn por(&mut self, que: &'static str, c: [u8; 3], tracejado: bool, m: Affine, p: &BezPath) {
        juntar(self.0.entry((que, cor(c), tracejado)).or_default(), m, p);
    }

    fn sair(self, saida: &mut Vec<Value>) {
        saida.extend(self.0.into_iter().map(|((que, c, t), d)| json!({"k": "traco", "que": que, "c": c, "t": t, "d": d})));
    }
}

fn a_vista(vista: &Vista, r: Rect) -> bool {
    let janela = Rect::new(-20.0, -20.0, vista.largura + 20.0, vista.altura + 20.0);
    r.x0 <= janela.x1 && r.x1 >= janela.x0 && r.y0 <= janela.y1 && r.y1 >= janela.y0
}

/// As folhas e as ajudas de cada uma: contorno, lombada, sangria, margens, colunas, linhas de base, guias e molduras.
pub fn das_folhas(sessao: &Session, vista: &Vista) -> Vec<Value> {
    let Some(st) = sessao.active() else { return Vec::new() };
    let doc = &*st.doc;
    let mesa = sessao.layout();
    let ecra = vista.para_ecra();
    let escolhidas: HashSet<_> = st.selection.guides.iter().copied().collect();
    let mut t = Tracos::default();
    let mut saida = Vec::new();
    for s in &mesa.slots {
        let m = ecra * s.xf;
        if !a_vista(vista, ecra.transform_rect_bbox(s.pasteboard)) {
            continue;
        }
        let Some(sp) = doc.spread(s.spread) else { continue };
        for p in &sp.pages {
            t.por("folha", FOLHA, false, m, &rectangulo(p.bounds()));
        }
        if !vista.normal() {
            continue;
        }
        let ds = &doc.settings;
        for (x, y0, y1) in sp.page_seams() {
            t.por("folha", FOLHA, false, m, &segmento(Point::new(x, y0), Point::new(x, y1)));
        }
        if vista.guias {
            if let Some(r) = sp.bleed_rect(ds.bleed) {
                t.por("sangria", ds.bleed_color, false, m, &rectangulo(r));
            }
            if let Some(r) = sp.slug_rect(ds.slug) {
                t.por("sangria", ds.slug_color, false, m, &rectangulo(r));
            }
        }
        for (pi, p) in sp.pages.iter().enumerate() {
            let pr = p.bounds();
            if vista.linhas_de_base && vista.zoom >= ds.baseline_grid.view_threshold {
                let g = &ds.baseline_grid;
                let passo = g.increment.max(1.0);
                let mut y = g.origin(p);
                if y < 0.0 {
                    y = y.rem_euclid(passo);
                }
                while y < p.height {
                    t.por("base", g.color, false, m, &segmento(Point::new(pr.x0, pr.y0 + y), Point::new(pr.x1, pr.y0 + y)));
                    y += passo;
                }
            }
            if !vista.guias {
                continue;
            }
            t.por("margem", ds.margin_color, false, m, &rectangulo(p.margin_rect()));
            let colunas = p.column_rects();
            for (i, c) in colunas.iter().enumerate() {
                if i > 0 {
                    t.por("coluna", ds.column_color, false, m, &segmento(Point::new(c.x0, c.y0), Point::new(c.x0, c.y1)));
                }
                if i + 1 < colunas.len() {
                    t.por("coluna", ds.column_color, false, m, &segmento(Point::new(c.x1, c.y0), Point::new(c.x1, c.y1)));
                }
            }
            let dela = p.guides.len();
            for (gi, g) in p.guides.iter().cloned().chain(doc.parent_guides(p)).enumerate().filter(|(_, g)| g.visible_in(doc)) {
                let vao = if g.spread { s.xf.inverse().transform_rect_bbox(s.pasteboard) } else { pr };
                let linha = match g.orientation {
                    Orientation::Horizontal => segmento(Point::new(vao.x0, g.position), Point::new(vao.x1, g.position)),
                    Orientation::Vertical => segmento(Point::new(g.position, vao.y0), Point::new(g.position, vao.y1)),
                };
                let escolhida = gi < dela && escolhidas.contains(&designcraft_doc::GuideSel { spread: s.spread, page: pi, index: gi });
                t.por(if escolhida { "guia-escolhida" } else { "guia" }, if escolhida { AZUL } else { GUIA }, g.liquid, m, &linha);
            }
        }
        if vista.molduras {
            molduras(sessao, doc, s, vista, m, &mut t);
        }
        excessos(sessao, doc, &mesa, sp.items.iter().map(AsRef::as_ref), ecra, vista, &mut saida);
    }
    t.sair(&mut saida);
    if vista.ocultos && vista.normal() {
        ocultos(sessao, doc, &mesa, ecra, vista, &mut saida);
    }
    saida
}

/// As arestas das molduras. As que vêm da página-mestra vão a tracejado: não se agarram na folha.
fn molduras(sessao: &Session, doc: &Document, s: &SpreadSlot, vista: &Vista, m: Affine, t: &mut Tracos) {
    let Some(sp) = doc.spread(s.spread) else { return };
    for pi in 0..sp.pages.len() {
        for mostrado in doc.shown_parent_items(s.spread, pi) {
            let it = mostrado.item;
            let m = m * Affine::translate((mostrado.dx, 0.0));
            if a_vista(vista, m.transform_rect_bbox(it.bounds())) {
                t.por("moldura", cor_de(doc, it), true, m * it.xf, &it.path.to_bezpath());
            }
        }
    }
    for it in &sp.items {
        moldura(sessao, doc, it, vista, m, 0, t);
    }
}

fn moldura(sessao: &Session, doc: &Document, it: &Item, vista: &Vista, m: Affine, fundo: usize, t: &mut Tracos) {
    if escondido(doc, it) || fundo > FUNDO_MAX {
        return;
    }
    if let Content::Group { items } = &it.content
        && it.is_group()
    {
        items.iter().for_each(|f| moldura(sessao, doc, f, vista, m * it.xf, fundo + 1, t));
        return;
    }
    if !a_vista(vista, m.transform_rect_bbox(it.bounds())) {
        return;
    }
    let c = cor_de(doc, it);
    if it.stroke.is_none() || it.has_nested_items() || matches!(it.content, Content::Text(_) | Content::Graphic(_)) {
        t.por("moldura", c, false, m * it.xf, &it.path.to_bezpath());
    }
    for (a, b) in colunas_da_caixa(sessao, doc, it) {
        t.por("coluna-caixa", c, false, m * doc.text_xf(it), &segmento(a, b));
    }
    if it.is_empty_graphic_frame() {
        let r = it.inner_bounds();
        t.por("moldura", c, false, m * it.xf, &segmento(Point::new(r.x0, r.y0), Point::new(r.x1, r.y1)));
        t.por("moldura", c, false, m * it.xf, &segmento(Point::new(r.x1, r.y0), Point::new(r.x0, r.y1)));
    }
}

/// As colunas e a margem de dentro de uma caixa de texto.
fn colunas_da_caixa(sessao: &Session, doc: &Document, it: &Item) -> Vec<(Point, Point)> {
    let Some(tf) = it.text_frame().filter(|tf| tf.options.path.is_none()) else { return Vec::new() };
    let margem = it.shape == Shape::Rectangle && tf.options.inset.iter().any(|v| v.is_finite() && *v > 0.0);
    if tf.options.columns <= 1 && !margem {
        return Vec::new();
    }
    let composta = sessao.cache.get(doc, tf.story, None);
    let Some(ft) = composta.frame(it.id) else { return Vec::new() };
    let mut colunas = ft.columns.clone();
    colunas.sort_by(|a, b| a.x0.total_cmp(&b.x0));
    let mut saida = Vec::new();
    for par in colunas.windows(2) {
        saida.push((Point::new(par[0].x1, par[0].y0), Point::new(par[0].x1, par[0].y1)));
        saida.push((Point::new(par[1].x0, par[1].y0), Point::new(par[1].x0, par[1].y1)));
    }
    if margem && let Some(primeira) = colunas.first() {
        let a = colunas.iter().fold(*primeira, |r, c| r.union(*c));
        let q = [Point::new(a.x0, a.y0), Point::new(a.x1, a.y0), Point::new(a.x1, a.y1), Point::new(a.x0, a.y1)];
        saida.extend((0..4).map(|i| (q[i], q[(i + 1) % 4])));
    }
    saida
}

/// As caixas de texto dentro de um objecto (ele próprio, ou as do grupo).
fn caixas<'a>(it: &'a Item, fundo: usize, saida: &mut Vec<(&'a Item, StoryId)>) {
    match &it.content {
        Content::Text(tf) => saida.push((it, tf.story)),
        Content::Group { items } if fundo < FUNDO_MAX => items.iter().for_each(|f| caixas(f, fundo + 1, saida)),
        _ => {}
    }
}

/// O sinal vermelho de cada caixa onde o texto não cabe, e de cada célula de tabela cheia. Vê-se sempre, em todos os modos.
fn excessos<'a>(sessao: &Session, doc: &Document, mesa: &CanvasLayout, itens: impl Iterator<Item = &'a Item>, ecra: Affine, vista: &Vista, saida: &mut Vec<Value>) {
    let mut todas = Vec::new();
    itens.filter(|i| !escondido(doc, i)).for_each(|i| caixas(i, 0, &mut todas));
    for (it, sid) in todas {
        if escondido(doc, it) {
            continue;
        }
        let composta = sessao.cache.get(doc, sid, None);
        let ultima = doc.story(sid).is_some_and(|s| s.frames.last() == Some(&it.id));
        if ultima
            && composta.is_overset()
            && let Some(c) = thread::port_center(doc, mesa, it.id, true, vista.zoom)
        {
            saida.push(json!({"k": "porta", "p": ponto(ecra, c), "c": cor(cor_de(doc, it)), "estado": "excede", "id": it.id.0}));
        }
        if let (Some(ft), Some(m)) = (composta.frame(it.id), lugar(doc, mesa, it.id, ecra)) {
            celulas_cheias(ft, m * doc.text_xf(it), saida);
        }
    }
}

fn celulas_cheias(ft: &compose::FrameText, m: Affine, saida: &mut Vec<Value>) {
    for c in ft.tables.iter().flat_map(|t| &t.cells) {
        if c.overset {
            let q = m * Point::new(c.rect.x1, c.rect.y1);
            saida.push(json!({"k": "cheia", "p": [arredondar(q.x - 5.0), arredondar(q.y - 5.0)]}));
        }
        if let Some(dentro) = c.text.frames.first() {
            celulas_cheias(dentro, m * c.text_xf(), saida);
        }
    }
}

/// O sinal com que se mostra cada carácter que não se vê.
fn sinal(k: &compose::hidden::MarkKind) -> Option<&'static str> {
    use compose::hidden::MarkKind::*;
    Some(match k {
        Dot => "·",
        FixedSpace(_) => "‐",
        Caret { .. } => "^",
        HyphenBar | DiscretionaryHyphen => "-",
        DottedLine | NonJoiner => "¦",
        Tab => "»",
        RightIndentTab => "⇥",
        IndentHere => "†",
        ForcedBreak => "¬",
        Pilcrow => "¶",
        Break(_) => "⌄",
        StoryEnd => "#",
        Anchored => "¥",
        Index | Destination | TableAnchor => "▫",
        LeftToRightMark | RightToLeftMark | Hidden | Tint => return None,
    })
}

fn ocultos(sessao: &Session, doc: &Document, mesa: &CanvasLayout, ecra: Affine, vista: &Vista, saida: &mut Vec<Value>) {
    let mut quantos = 0;
    for historia in doc.stories.values() {
        let composta = sessao.cache.get(doc, historia.id, None);
        for ft in &composta.frames {
            let (Some(it), Some(m)) = (doc.item(ft.frame), lugar(doc, mesa, ft.frame, ecra)) else { continue };
            if escondido(doc, it) || !a_vista(vista, m.transform_rect_bbox(it.bounds())) || it.text_frame().is_some_and(|t| t.options.path.is_some()) {
                continue;
            }
            let (m, c) = (m * doc.text_xf(it), cor(cor_de(doc, it)));
            for marca in compose::hidden::frame_marks(&historia.text, ft) {
                let Some(s) = sinal(&marca.kind) else { continue };
                let meio = Point::new(marca.x + marca.adv / 2.0, marca.baseline);
                let q = m * meio;
                if !a_vista(vista, Rect::new(q.x, q.y, q.x, q.y)) {
                    continue;
                }
                quantos += 1;
                if quantos > OCULTOS_MAX {
                    return;
                }
                saida.push(json!({"k": "oculto", "p": ponto(m, meio), "texto": s, "w": arredondar(marca.em * vista.zoom), "c": c}));
            }
        }
    }
}

/// A selecção: o contorno e as pegas do que está escolhido, as portas de ligação, os pontos do caminho e o texto marcado.
pub fn da_seleccao(sessao: &mut Session, vista: &Vista) -> Vec<Value> {
    let mut saida = Vec::new();
    texto_marcado(sessao, vista, &mut saida);
    let ferramenta = sessao.tool_id();
    let mesa = sessao.layout();
    let Some(st) = sessao.active() else { return saida };
    let (doc, sel) = (&*st.doc, &st.selection);
    let ecra = vista.para_ecra();
    let directa = matches!(ferramenta, "directSelection" | "pen" | "addAnchor" | "deleteAnchor" | "convertDirection");
    let so_um = sel.items.len() == 1;
    let mut uniao: Option<Rect> = None;
    let mut pegas: Option<[Point; 8]> = None;
    let mut centro = None;
    let mut c = AZUL;
    for id in &sel.items {
        let (Some(it), Some(m)) = (doc.item(*id), lugar(doc, &mesa, *id, ecra)) else { continue };
        c = cor_de(doc, it);
        saida.push(json!({"k": "contorno", "d": caminho(m * it.xf, &it.path.to_bezpath()), "c": cor(c), "chave": sel.key == Some(*id)}));
        let caixa = m.transform_rect_bbox(it.bounds());
        uniao = Some(uniao.map_or(caixa, |u| u.union(caixa)));
        if so_um && !sel.content {
            // Um objecto rodado leva a caixa e as pegas rodadas com ele.
            if let Some(r) = select::turned_box(it, m) {
                pegas = Some(select::handles(r).map(|p| (m * it.xf) * p));
            }
            centro = Some((m * it.xf) * it.local_bounds().center());
        }
        let mut dentro = Vec::new();
        caixas(it, 0, &mut dentro);
        for (caixa, sid) in dentro {
            portas(sessao, doc, &mesa, caixa, sid, ecra, vista, &mut saida);
        }
        if let Content::Graphic(g) = &it.content
            && sel.content
        {
            let r = (m * it.xf * g.xf).transform_rect_bbox(Rect::new(0.0, 0.0, g.size.0, g.size.1));
            saida.push(json!({"k": "contorno", "d": caminho(Affine::IDENTITY, &rectangulo(r)), "c": cor(CONTEUDO)}));
            if so_um {
                saida.push(json!({"k": "pegas", "p": select::handles(r).map(|p| ponto(Affine::IDENTITY, p)), "c": cor(CONTEUDO)}));
            }
        }
        if directa {
            pontos(doc, it, m * it.xf, ferramenta == "directSelection", sel, &mut saida);
        }
    }
    if let Some(a) = anchored::selected(doc, &sessao.cache, &mesa, sel.anchored) {
        let r = ecra.transform_rect_bbox(a.canvas_rect);
        saida.push(json!({"k": "contorno", "d": caminho(Affine::IDENTITY, &rectangulo(r)), "c": cor(c)}));
        if !a.turned {
            saida.push(json!({"k": "pegas", "p": select::handles(r).map(|p| ponto(Affine::IDENTITY, p)), "c": cor(c)}));
        }
    }
    let imagem_escolhida = sel.content && so_um && sel.items.first().and_then(|i| doc.item(*i)).is_some_and(|i| matches!(i.content, Content::Graphic(_)));
    if let Some(u) = uniao
        && sel.text.is_none()
        && !directa
        && !imagem_escolhida
    {
        let p = pegas.unwrap_or_else(|| select::handles(u));
        saida.push(json!({"k": "caixa", "p": p.map(|p| ponto(Affine::IDENTITY, p)), "centro": ponto(Affine::IDENTITY, centro.unwrap_or(u.center())), "c": cor(c)}));
    }
    if vista.normal() && (vista.ligacoes || uniao.is_some()) {
        ligacoes(doc, &mesa, sel, vista, ecra, &mut saida);
    }
    saida
}

/// As linhas que mostram por onde o texto segue de caixa em caixa.
fn ligacoes(doc: &Document, mesa: &CanvasLayout, sel: &designcraft_doc::Selection, vista: &Vista, ecra: Affine, saida: &mut Vec<Value>) {
    let mut historias: Vec<StoryId> = if vista.ligacoes {
        doc.stories.values().map(|s| s.id).collect()
    } else {
        sel.items.iter().filter_map(|i| doc.item(*i)?.text_frame().map(|t| t.story)).collect()
    };
    historias.sort_by_key(|s| s.0);
    historias.dedup();
    for h in historias.into_iter().filter_map(|h| doc.story(h)) {
        for par in h.frames.windows(2) {
            let porta = |id, sai| thread::port_center(doc, mesa, id, sai, vista.zoom);
            if let (Some(a), Some(b)) = (porta(par[0], true), porta(par[1], false)) {
                let c = doc.item(par[0]).map_or(AZUL, |i| cor_de(doc, i));
                saida.push(json!({"k": "linha", "a": ponto(ecra, a), "b": ponto(ecra, b), "c": cor(c)}));
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn portas(sessao: &Session, doc: &Document, mesa: &CanvasLayout, it: &Item, sid: StoryId, ecra: Affine, vista: &Vista, saida: &mut Vec<Value>) {
    let Some(h) = doc.story(sid) else { return };
    let i = h.frames.iter().position(|f| *f == it.id).unwrap_or(0);
    let ultima = i + 1 == h.frames.len();
    let excede = ultima && sessao.cache.get(doc, sid, None).is_overset();
    for (sai, ligada) in [(false, i > 0), (true, !ultima)] {
        // A que excede já lá está, desenhada com as folhas.
        if sai && excede {
            continue;
        }
        if let Some(p) = thread::port_center(doc, mesa, it.id, sai, vista.zoom) {
            saida.push(json!({"k": "porta", "p": ponto(ecra, p), "c": cor(cor_de(doc, it)), "estado": if ligada { "ligada" } else { "vazia" }}));
        }
    }
}

/// Os pontos do caminho, com as pegas: cheios os escolhidos.
fn pontos(doc: &Document, it: &Item, m: Affine, so_algumas: bool, sel: &designcraft_doc::Selection, saida: &mut Vec<Value>) {
    let c = cor(cor_de(doc, it));
    let escolhido = |si, ai| sel.anchors.contains(&(it.id, si, ai));
    for (si, sp) in it.path.subpaths.iter().enumerate() {
        for (ai, a) in sp.anchors.iter().enumerate() {
            let mostra = |sai| !so_algumas || select::handle_shown(sp.anchors.len(), sp.closed, ai, sai, |x| escolhido(si, x));
            for (h, ha) in [(a.h_in, a.has_in() && mostra(false)), (a.h_out, a.has_out() && mostra(true))] {
                if ha {
                    saida.push(json!({"k": "linha", "a": ponto(m, a.p), "b": ponto(m, h), "c": c}));
                    saida.push(json!({"k": "pega", "p": ponto(m, h), "c": c}));
                }
            }
            saida.push(json!({"k": "ancora", "p": ponto(m, a.p), "c": c, "cheia": escolhido(si, ai)}));
        }
    }
}

/// Os bytes desta linha que estão marcados, e se a marcação passa para a linha seguinte.
fn da_linha(l: &compose::Line, marcado: &Range<usize>) -> Option<(usize, usize, bool)> {
    let (s, e) = (marcado.start.max(l.range.start), marcado.end.min(l.range.end));
    let passa = e == l.range.end && marcado.end > l.range.end;
    (s < e || (s == e && passa && l.last_in_para)).then_some((s, e, passa))
}

fn realces(linhas: &[compose::Line], marcado: &Range<usize>, m: Affine, d: &mut String) {
    for l in linhas {
        let Some((s, e, passa)) = da_linha(l, marcado) else { continue };
        for q in compose::highlight_quads(l, s, e, passa) {
            juntar(d, m, &quadrilatero(q));
        }
    }
}

/// O texto marcado, as células escolhidas e o cursor de escrita.
fn texto_marcado(sessao: &mut Session, vista: &Vista, saida: &mut Vec<Value>) {
    let mesa = sessao.layout();
    let ecra = vista.para_ecra();
    let Some(st) = sessao.active() else { return };
    let Some(ts) = st.selection.text else { return };
    let doc = &*st.doc;
    let composta = sessao.cache.get(doc, ts.story, None);
    let por_caixa = |id: ItemId| Some(lugar(doc, &mesa, id, ecra)? * doc.text_xf(doc.item(id)?));
    if let Some(c) = st.selection.cells.filter(|c| c.story == ts.story) {
        let escolhidas = doc.story(c.story).and_then(|s| s.find_table(c.table)).map(|t| t.selected_owners(c.range)).unwrap_or_default();
        let mut d = String::new();
        for ft in &composta.frames {
            let Some(m) = por_caixa(ft.frame) else { continue };
            for (t, sitio, _) in compose::placed_table_frags(ft, c.table) {
                for x in t.cells.iter().filter(|x| escolhidas.binary_search(&(x.row, x.col)).is_ok()) {
                    juntar(&mut d, m * sitio, &rectangulo(x.rect));
                }
            }
        }
        saida.push(json!({"k": "texto", "d": d}));
        return;
    }
    let marcado = ts.range();
    let mut d = String::new();
    if let Some(celula) = ts.cell {
        let achada = match celula.footnote_id() {
            Some(id) => compose::find_note(&composta, id).map(|(fi, n)| (fi, Affine::translate(n.origin.to_vec2()), n.text.clone())),
            None => compose::find_cell_placed(&composta, celula.table, celula.row, celula.col).map(|f| (f.frame, f.text_xf(), f.cell.text.clone())),
        };
        if let Some((fi, sitio, texto)) = achada
            && let Some(m) = composta.frames.get(fi).and_then(|f| por_caixa(f.frame))
            && let Some(cf) = texto.frames.first()
        {
            realces(&cf.lines, &marcado, m * sitio, &mut d);
        }
    } else if !marcado.is_empty() {
        for ft in &composta.frames {
            let (Some(m), Some(it)) = (por_caixa(ft.frame), doc.item(ft.frame)) else { continue };
            let mut t = String::new();
            for tabela in ft.tables.iter().filter(|t| marcado.contains(&t.anchor)) {
                juntar(&mut t, m, &rectangulo(tabela.rect));
            }
            if let Some(mapa) = compose::PathTextMap::new(it, ft) {
                for l in &ft.lines {
                    let Some((s, e, passa)) = da_linha(l, &marcado) else { continue };
                    for q in compose::highlight_quads(l, s, e, passa) {
                        juntar(&mut t, m, &quadrilatero(q.map(|p| mapa.to_path(p))));
                    }
                }
            } else {
                realces(&ft.lines, &marcado, m, &mut t);
            }
            d.push_str(&t);
        }
    }
    if !d.is_empty() {
        saida.push(json!({"k": "texto", "d": d}));
    }
    if ts.is_caret()
        && let Some((a, b)) = sessao.text_caret(vista.do_motor())
    {
        saida.push(json!({"k": "cursor", "a": ponto(ecra, a), "b": ponto(ecra, b)}));
    }
}

fn do_papel(r: OverlayRole) -> String {
    cor(match r {
        OverlayRole::Selection | OverlayRole::PlaceTarget => AZUL,
        OverlayRole::Layer(c) => c,
        OverlayRole::ObjectDefault => [43, 155, 255],
        OverlayRole::StrokeDefault => [60, 120, 220],
        OverlayRole::Erase => [220, 60, 60],
        OverlayRole::MarkedText | OverlayRole::GradientAxis => [0, 0, 0],
    })
}

/// O que a ferramenta mostra enquanto trabalha.
pub fn da_ferramenta(sessao: &mut Session, vista: &Vista) -> Vec<Value> {
    let m = vista.para_ecra();
    let guias = sessao.overlays(vista.do_motor());
    let mesa = sessao.layout();
    let Some(st) = sessao.active() else { return Vec::new() };
    let doc = &*st.doc;
    let escolha = st.selection.items.first().and_then(|i| doc.item(*i)).map_or(AZUL, |i| cor_de(doc, i));
    guias
        .iter()
        .filter_map(|g| {
            Some(match g {
                Overlay::Marquee(r) => json!({"k": "laco", "d": caminho(m, &rectangulo(*r))}),
                Overlay::Path { path, role, dashed } => {
                    json!({"k": "caminho", "d": caminho(m, path), "c": do_papel(*role), "w": if *role == OverlayRole::PlaceTarget { 2 } else { 1 }, "t": dashed})
                }
                Overlay::Line { a, b, role, dashed } => json!({"k": "linha", "a": ponto(m, *a), "b": ponto(m, *b), "c": do_papel(*role), "t": dashed}),
                Overlay::Measure { p, text } => json!({"k": "medida", "p": ponto(m, *p), "texto": text}),
                Overlay::Guide { a, b } => json!({"k": "esperta", "a": ponto(m, *a), "b": ponto(m, *b)}),
                Overlay::Gap { a, b, label } => json!({"k": "esperta", "a": ponto(m, *a), "b": ponto(m, *b), "texto": label}),
                Overlay::ContentGhost(id) => {
                    let it = doc.item(*id)?;
                    let x = lugar(doc, &mesa, *id, m)? * it.xf;
                    let Content::Graphic(g) = &it.content else { return None };
                    json!({"k": "contorno", "d": caminho(x * g.xf, &rectangulo(Rect::new(0.0, 0.0, g.size.0, g.size.1))), "c": cor(CONTEUDO)})
                }
                Overlay::LiveCornerWidget(p) => json!({"k": "canto", "p": ponto(m, *p), "c": cor(escolha), "cheia": false}),
                Overlay::LiveCornerDiamond(p) => json!({"k": "canto", "p": ponto(m, *p), "c": cor(escolha), "cheia": true}),
                Overlay::PageHandles(r) => json!({"k": "caixa", "p": select::handles(*r).map(|p| ponto(m, p)), "centro": ponto(m, r.center()), "c": cor(AZUL)}),
                // O nome vem em inglês: o ecrã diz a regra da página na barra de opções.
                Overlay::Tag { .. } | Overlay::Tip { .. } => return None,
                Overlay::LiquidPins { object, .. } => json!({"k": "caminho", "d": caminho(m, &rectangulo(*object)), "c": "#b25812", "w": 1, "t": true}),
            })
        })
        .collect()
}
