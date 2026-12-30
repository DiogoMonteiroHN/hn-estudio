//! O que os painéis mostram: as páginas, as mestras, as camadas, os estilos, as amostras e o que está escolhido. As
//! medidas vão em pontos, como o motor as tem; quem as passa a milímetros é o ecrã.

use designcraft_color::Color;
use designcraft_doc::{CellRange, Content, Document, Item, ItemId, Selection, SpreadRef, TextSel};
use designcraft_geom::Rect;
use serde_json::{Value, json};

use crate::avisos::Erro;
use crate::motor::Motor;

fn hex(c: &Color) -> String {
    let [r, g, b, _] = c.to_rgba8(1.0);
    format!("#{r:02x}{g:02x}{b:02x}")
}

/// O fundo e o traço das células escolhidas. Nulo onde não são todas iguais (ou os quatro lados), para o ecrã não dizer
/// de todas o que só é verdade de uma. Um lado sem espessura não tem traço, tenha a cor que tiver.
fn celulas(doc: &Document, sel: &Selection) -> Option<Value> {
    let (historia, tabela, quais) = match (sel.cells, sel.text.and_then(|t| Some((t.story, t.cell?)))) {
        (Some(c), _) => (c.story, c.table, c.range),
        (None, Some((h, c))) => (h, c.table, CellRange::cell(c.row, c.col)),
        _ => return None,
    };
    let t = doc.story(historia)?.find_table(tabela)?;
    let v: Vec<&designcraft_doc::Cell> = t.selected_owners(quais).into_iter().filter_map(|(l, c)| t.cell(l, c)).collect();
    let igual = |nomes: Vec<&str>| nomes.first().filter(|p| nomes.iter().all(|n| n == *p)).map(|n| n.to_string());
    let traco = v.iter().flat_map(|c| &c.strokes).map(|s| if s.is_visible() { s.color.as_str() } else { "[None]" }).collect();
    Some(json!({"fundo": igual(v.iter().map(|c| c.fill.as_str()).collect()), "traco": igual(traco)}))
}

/// A letra e o parágrafo no sítio do cursor, já com o que vem dos estilos.
fn do_texto(doc: &Document, t: &TextSel) -> Option<Value> {
    let h = doc.text_story(t.story, t.cell)?;
    let r = t.range();
    let para = h.paras.get(h.para_at(r.start))?;
    let (paragrafo, base) = doc.styles.resolve_para(para);
    // Com letras marcadas conta a primeira; com o cursor parado, a que se vai escrever.
    let f = if r.is_empty() { h.insert_format_at(r.start) } else { h.format_after(r.start) };
    Some(json!({
        "letra": doc.styles.resolve_char(&base, f),
        "paragrafo": paragrafo,
        "estilo": para.style,
        "estiloLetra": f.style,
        "marcado": !r.is_empty(),
        "tabela": t.cell.filter(|c| c.footnote_id().is_none()).map(|c| json!({"tabela": c.table, "linha": c.row, "coluna": c.col})),
    }))
}

fn objecto(doc: &Document, it: &Item) -> Value {
    let b = it.bounds();
    let mut v = json!({
        "id": it.id.0,
        "nome": it.name,
        "tipo": match &it.content {
            Content::Text(_) => "texto",
            Content::Graphic(_) => "imagem",
            Content::Group { .. } => "grupo",
            Content::Unassigned => "moldura",
        },
        "caixa": [b.x0, b.y0, b.x1, b.y1],
        "cheio": it.fill,
        "traco": it.stroke,
        "trancado": it.locked,
        "cantos": it.corners,
        "opacidade": it.opacity,
        "contorno": it.wrap,
        "sombra": it.effects.drop_shadow,
        "estilo": it.object_style,
    });
    match &it.content {
        Content::Text(t) => {
            v["caixaDeTexto"] = json!(t.options);
            v["historia"] = json!(t.story.0);
            if let Some(h) = doc.story(t.story) {
                v["ligadas"] = json!(h.frames.len());
                v["ultima"] = json!(h.frames.last() == Some(&it.id));
            }
        }
        Content::Graphic(g) => v["imagem"] = json!({"medida": [g.size.0, g.size.1], "xf": g.xf.as_coeffs()}),
        _ => {}
    }
    v
}

/// Onde está o que se escolheu, em pontos da folha: a caixa que apanha tudo (com o traço, como o motor a mede em `transform.set`), o canto da página e a rotação do primeiro.
fn lugar(doc: &Document, sel: &[ItemId]) -> Option<Value> {
    let mut caixa: Option<Rect> = None;
    for id in sel {
        let (Some(it), Some(l)) = (doc.item(*id), doc.find(*id)) else { continue };
        let b = doc.parent_xf(&l).transform_rect_bbox(it.visible_bounds());
        caixa = Some(caixa.map_or(b, |c| c.union(b)));
    }
    let (b, primeiro) = (caixa?, *sel.first()?);
    let l = doc.find(primeiro)?;
    let folha = doc.spread(l.spread)?;
    let pi = folha.page_at_x(b.center().x).unwrap_or(0);
    let p = folha.pages.get(pi)?.bounds();
    let indice = match l.spread {
        SpreadRef::Doc(si) => Some(doc.first_page_of_spread(si) + pi),
        _ => None,
    };
    // De onde o motor conta o X e o Y que lhe dão: um ficheiro do InDesign pode trazer a régua por página, ou o zero mudado.
    let regua = doc.ruler_origin(l.spread, b.center().x)?;
    let m = doc.item(primeiro)?.xf.as_coeffs();
    Some(json!({"caixa": [b.x0, b.y0, b.x1, b.y1], "pagina": [p.x0, p.y0], "regua": [regua.x, regua.y], "indice": indice, "roda": -m[1].atan2(m[0]).to_degrees()}))
}

impl Motor {
    pub fn estado(&mut self) -> Result<Value, Erro> {
        let resumo = self.executar("document.inspect", &json!({}))?;
        let estilos = self.executar("style.list", &json!({}))?;
        let mesa = self.sessao.layout();
        let st = self.sessao.active().ok_or_else(|| Erro::novo("sem_documento", ""))?;
        let d = &*st.doc;
        let folhas: Vec<Value> = mesa
            .slots
            .iter()
            .map(|s| {
                let paginas: Vec<Value> = d
                    .spread(s.spread)
                    .into_iter()
                    .flat_map(|sp| sp.pages.iter().enumerate())
                    .map(|(pi, p)| {
                        let r = s.xf.transform_rect_bbox(p.bounds());
                        let (indice, nome) = match s.spread {
                            SpreadRef::Doc(si) => {
                                let abs = d.first_page_of_spread(si) + pi;
                                (Some(abs), d.page_name(abs))
                            }
                            _ => (None, String::new()),
                        };
                        json!({
                            "indice": indice, "nome": nome, "caixa": [r.x0, r.y0, r.x1, r.y1],
                            "mestra": p.parent.and_then(|id| d.parents.iter().find(|x| x.id == id)).and_then(|x| x.parent.as_ref()).map(|i| i.label()),
                            "margens": p.margins, "colunas": p.columns.count, "intervalo": p.columns.gutter,
                        })
                    })
                    .collect();
                let b = s.bounds;
                json!({"caixa": [b.x0, b.y0, b.x1, b.y1], "origem": s.xf.as_coeffs(), "paginas": paginas})
            })
            .collect();
        let amostras: Vec<Value> = d.swatches.iter().map(|s| json!({"nome": s.name, "lisa": crate::motor::cor_lisa(s), "hex": d.resolve_color(&s.name, 1.0).map(|c| hex(&c))})).collect();
        let sel = &st.selection;
        let escolhidos: Vec<Value> = sel.items.iter().take(1).filter_map(|i| d.item(*i)).map(|i| objecto(d, i)).collect();
        // Com uma caixa escolhida e sem cursor, mostra-se a letra do princípio do texto dela.
        let texto = sel.text.or_else(|| {
            let t = d.item(*sel.items.first()?)?.text_frame()?;
            Some(TextSel::caret(t.story, 0))
        });
        let mut texto = texto.as_ref().and_then(|t| do_texto(d, t));
        if let Some(t) = &mut texto {
            self.letra_escolhida(t);
        }
        Ok(json!({
            "titulo": resumo["title"],
            "paginas": d.page_count(),
            "medida": resumo["settings"],
            "sangria": d.settings.bleed,
            "folhas": folhas,
            "mestras": resumo["parents"],
            "aEditarMestras": st.editing_parents,
            "camadas": resumo["layers"],
            "camada": resumo["activeLayer"],
            "estilos": estilos,
            "amostras": amostras,
            "objecto": escolhidos.first(),
            "lugar": lugar(d, &sel.items),
            "quantos": sel.items.len(),
            "conteudo": sel.content,
            "texto": texto,
            "celulas": sel.cells.is_some(),
            "celula": celulas(d, sel),
            "desfazer": st.history.undo.last().map(|e| e.label.clone()),
            "refazer": st.history.redo.last().map(|e| e.label.clone()),
            "ferramenta": self.sessao.tool_id(),
            "revisao": st.revision,
            "abertura": st.uid,
        }))
    }
}
