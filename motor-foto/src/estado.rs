//! O que o ecrã precisa de saber do documento, com os nossos nomes.

use photocraft_doc::{Document, Layer, LayerContent, LayerMask, TextLayer, VectorMask, text::{TextAlign, TextShape}};
use photocraft_engine::DocState;
use serde_json::{Value, json};

pub fn cor_hex(c: &photocraft_color::Color) -> String {
    let c = c.in_mode(photocraft_color::ColorMode::Rgb);
    let b = |v: f32| (v.clamp(0.0, 1.0) * 255.0 + 0.5) as u8;
    format!("#{:02x}{:02x}{:02x}", b(c.c[0]), b(c.c[1]), b(c.c[2]))
}

pub fn documento(d: &DocState) -> Value {
    let doc = d.doc();
    let v = photocraft_engine::inspect::document(d);
    json!({
        "largura": doc.size.width,
        "altura": doc.size.height,
        "modo": v["mode"],
        "bits": v["depth"],
        "ppp": doc.resolution_dpi,
        "activa": d.active_layer().map(|l| l.0),
        "seleccionadas": d.selected_layers().iter().map(|l| l.0).collect::<Vec<_>>(),
        "seleccao": v["selectionBounds"],
        "alvoMascara": d.active_layer().is_some_and(|id| doc.layer(id).is_some_and(|l| l.mask.is_some())) && alvo_na_mascara(&v),
        "camadas": camadas(doc, &doc.layers, &v["layers"]),
        "mascaraRapida": v["quickMask"],
        "canais": v["channels"],
        "caminhos": doc.paths.iter().map(|p| p.name.clone()).collect::<Vec<_>>(),
        "caminhoDeTrabalho": doc.work_path.as_ref().is_some_and(|p| !p.is_empty()),
        "guias": {"h": doc.guides.horizontal, "v": doc.guides.vertical},
        "zeroDaRegua": doc.ruler_origin,
        "simetria": v["symmetry"],
        "regua": v["measurement"]["ruler"],
        "notas": v["notes"],
        "contagem": doc.measurement.count_groups.iter().flat_map(|g| g.points.iter().copied()).collect::<Vec<_>>(),
        "luzGlobal": v["globalLight"],
        "origemDoHistorico": v["historySource"],
    })
}

fn alvo_na_mascara(v: &Value) -> bool {
    v["channels"]["target"]["kind"].as_str() == Some("layerMask")
}

/// O texto passa da caixa, ou do fim da linha que segue. O que não cabe não se desenha, e nada no desenho o diz.
fn nao_cabe(t: &TextLayer, ppp: f32) -> bool {
    let compor = || photocraft_text::shared().lock().unwrap_or_else(|e| e.into_inner()).layout(t, ppp);
    match t.shape {
        TextShape::Point => false,
        TextShape::Box { .. } | TextShape::Area { .. } => compor().overflows(&t.text),
        TextShape::Path { .. } => photocraft_text::render::path_overflows(&compor(), &t.shape),
    }
}

/// Um texto em branco não tem tinta, e os limites dele são zero no canto da folha: o sítio dele é o da caixa.
fn sem_letras(t: &TextLayer, limites: &Value) -> Option<Value> {
    if limites[2].as_i64().unwrap_or(0) > 0 {
        return None;
    }
    let [a, b, c, d, e, f] = t.transform.m;
    let (x, y, l, h) = match t.shape {
        TextShape::Box { x, y, width, height } => (f64::from(x), f64::from(y), f64::from(width), f64::from(height)),
        _ => (0.0, 0.0, 0.0, 0.0),
    };
    let cantos = [(x, y), (x + l, y), (x, y + h), (x + l, y + h)].map(|(x, y)| (a * x + c * y + e, b * x + d * y + f));
    let (x0, y0) = cantos.iter().fold((f64::MAX, f64::MAX), |m, k| (m.0.min(k.0), m.1.min(k.1)));
    let (x1, y1) = cantos.iter().fold((f64::MIN, f64::MIN), |m, k| (m.0.max(k.0), m.1.max(k.1)));
    Some(json!([x0.round() as i64, y0.round() as i64, (x1 - x0).round() as i64, (y1 - y0).round() as i64]))
}

/// O rectângulo que a máscara deixa ver, dentro dos limites da camada: numa fotografia cortada pela moldura, é a moldura.
/// `None` se a máscara não esconde o que está à volta.
fn pela_mascara(m: &LayerMask, limites: &Value) -> Option<Value> {
    if !m.enabled || m.density < 1.0 || m.surface.default_pixel().first().is_none_or(|p| *p > 0.0) {
        return None;
    }
    let r = m.surface.content_bounds();
    // Uma camada de cor ou um ajuste não têm limites seus: vê-se deles o que a máscara deixar.
    if limites.is_null() {
        return Some(json!([r.x0, r.y0, r.width(), r.height()]));
    }
    let [x, y, w, h] = std::array::from_fn(|i| limites[i].as_i64().unwrap_or(0));
    let (x0, y0) = (x.max(r.x0.into()), y.max(r.y0.into()));
    let (x1, y1) = ((x + w).min((r.x0 + r.width() as i32).into()), (y + h).min((r.y0 + r.height() as i32).into()));
    Some(json!([x0, y0, (x1 - x0).max(0), (y1 - y0).max(0)]))
}

/// O mesmo para a máscara vectorial: o contorno dela, cortado ao que já se via.
fn pelo_contorno(m: &VectorMask, visto: &Value) -> Option<Value> {
    if !m.enabled || m.density < 1.0 {
        return None;
    }
    let (x0, y0, x1, y1) = m.path.curve_bounds()?;
    let (mut x0, mut y0, mut x1, mut y1) = (x0.floor() as i64, y0.floor() as i64, x1.ceil() as i64, y1.ceil() as i64);
    if !visto.is_null() {
        let [x, y, w, h] = std::array::from_fn(|i| visto[i].as_i64().unwrap_or(0));
        (x0, y0, x1, y1) = (x0.max(x), y0.max(y), x1.min(x + w), y1.min(y + h));
    }
    Some(json!([x0, y0, (x1 - x0).max(0), (y1 - y0).max(0)]))
}

/// De cima para baixo, como se lêem no painel.
fn camadas(doc: &Document, lista: &[Layer], vistas: &Value) -> Vec<Value> {
    lista.iter().rev().enumerate().map(|(i, l)| camada(doc, l, &vistas[i])).collect()
}

fn camada(doc: &Document, l: &Layer, vista: &Value) -> Value {
    let tipo = match &l.content {
        LayerContent::Raster(_) => "pixeis",
        LayerContent::Group(_) => "grupo",
        LayerContent::Adjustment(_) => "ajuste",
        LayerContent::Filter(_) => "filtro",
        LayerContent::Text(_) => "texto",
        LayerContent::Shape(_) => "forma",
        LayerContent::Smart(_) => "objecto",
        LayerContent::Fill(_) => "cor",
        #[allow(unreachable_patterns)]
        _ => "outra",
    };
    let trancas = doc.effective_locks(l.id);
    let mut v = json!({
        "id": l.id.0,
        // Um texto que se esvaziou fica com o nome inglês do motor: segue vazio, e o ecrã diz «Texto» na língua dele.
        "nome": if tipo == "texto" && l.name == "Type Layer" { "" } else { l.name.as_str() },
        "tipo": tipo,
        "visivel": l.visible,
        "opacidade": l.opacity,
        "mistura": vista["blend"],
        "recortada": l.clipped,
        "trancada": trancas.all || trancas.pixels || trancas.position,
        "fundo": doc.is_background(l.id),
        "mascara": l.mask.as_ref().map(|m| m.enabled),
        "limites": vista["bounds"],
        "enchimento": l.fill_opacity,
        "trancas": {"transparencia": l.locks.transparency, "pixeis": l.locks.pixels, "posicao": l.locks.position, "tudo": l.locks.all},
        "etiqueta": vista["labelColor"],
    });
    // Só o que a camada tem: a lista vai inteira a cada gesto.
    if let Some(m) = &l.mask {
        v["mascaraPresa"] = json!(m.linked);
        v["mascaraDensidade"] = json!(m.density);
        v["mascaraEsbater"] = json!(m.feather);
        if let Some(r) = pela_mascara(m, &vista["bounds"]) {
            v["visto"] = r;
        }
    }
    if let LayerContent::Text(t) = &l.content
        && let Some(r) = sem_letras(t, &vista["bounds"])
    {
        v["visto"] = r;
    }
    if let Some(m) = &l.vector_mask {
        v["mascaraVectorial"] = json!({"ligada": m.enabled, "presa": m.linked});
        let ate_aqui = v.get("visto").unwrap_or(&vista["bounds"]).clone();
        if let Some(r) = pelo_contorno(m, &ate_aqui) {
            v["visto"] = r;
        }
    }
    if let Some(g) = l.link_group {
        v["ligada"] = json!(g);
    }
    if l.frame.is_some() {
        v["moldura"] = json!(true);
    }
    if !l.effects.items.is_empty() {
        v["efeitos"] = json!({"ligados": l.effects.enabled, "lista": l.effects.items});
    }
    match &l.content {
        LayerContent::Group(g) => {
            v["aberto"] = json!(g.expanded);
            if let Some(a) = &g.artboard {
                v["prancheta"] = json!([a.rect.x0, a.rect.y0, a.rect.width(), a.rect.height()]);
            }
            v["filhas"] = Value::Array(camadas(doc, &g.children, &vista["children"]));
        }
        LayerContent::Adjustment(_) => v["ajuste"] = json!({"tipo": vista["adjustment"]["kind"], "valores": vista["adjustment"]["params"], "semEfeito": vista["adjustment"]["unsupported"].as_bool().unwrap_or(false)}),
        LayerContent::Filter(f) => v["filtro"] = json!({"comando": f.command, "valores": f.params}),
        LayerContent::Text(t) => {
            let letra = t.char_runs().into_iter().next().map(|r| r.style);
            // O tamanho que se vê: o da letra, com a resolução do documento e o que a camada foi esticada.
            let [a, b, c, d, ..] = t.transform.m;
            let escala = f64::from(doc.resolution_dpi) / 72.0 * (a * d - b * c).abs().sqrt();
            let px = |p: f32| f64::from(p) * escala;
            let paragrafo = t.paragraph_runs().into_iter().next().map(|p| p.style);
            v["texto"] = json!({
                "texto": t.text,
                "familia": letra.as_ref().map_or(t.font_family.clone(), |s| s.font_family.clone()),
                "estilo": letra.as_ref().map(|s| s.font_style.clone()),
                "peso": letra.as_ref().map(|s| s.weight),
                "escala": escala,
                "tamanho": px(letra.as_ref().map_or(t.size_pt, |s| s.size_pt)),
                "cor": letra.as_ref().map(|s| cor_hex(&s.color)),
                "espaco": letra.as_ref().map(|s| s.tracking),
                "entrelinha": letra.as_ref().and_then(|s| s.leading_pt).map(px),
                "alinhar": t.paragraph_runs().first().map(|p| match p.style.align {
                    TextAlign::Center => "center",
                    TextAlign::Right => "right",
                    TextAlign::Left => "left",
                    _ => "justify",
                }),
                "vertical": t.orientation == photocraft_doc::text::Orientation::Vertical,
                "suavizar": t.antialias,
                "caixa": t.shape,
                "naoCabe": nao_cabe(t, doc.resolution_dpi),
                "matriz": t.transform.m,
                "deformado": t.warp,
                "italico": letra.as_ref().map(|s| s.italic),
                "sublinhado": letra.as_ref().map(|s| s.underline),
                "riscado": letra.as_ref().map(|s| s.strikethrough),
                "falsoNegrito": letra.as_ref().map(|s| s.faux_bold),
                "falsoItalico": letra.as_ref().map(|s| s.faux_italic),
                "maiusculas": letra.as_ref().map(|s| s.caps),
                "linhaDeBase": letra.as_ref().map(|s| s.baseline),
                "subida": letra.as_ref().map(|s| px(s.baseline_shift_pt)),
                "larguraDaLetra": letra.as_ref().map(|s| s.horizontal_scale),
                "alturaDaLetra": letra.as_ref().map(|s| s.vertical_scale),
                "paragrafo": paragrafo.map(|p| json!({
                    "alinhar": p.align,
                    "primeira": px(p.first_line_indent_pt),
                    "esquerda": px(p.start_indent_pt),
                    "direita": px(p.end_indent_pt),
                    "antes": px(p.space_before_pt),
                    "depois": px(p.space_after_pt),
                    "hifenizar": p.hyphenate,
                })),
            });
        }
        LayerContent::Fill(photocraft_doc::Fill::Solid(c)) => v["cor"] = json!(cor_hex(c)),
        // As cores do degradê pedem-se à parte («gradient.fill.get»): num PSD vêm desfeitas em centenas.
        LayerContent::Fill(photocraft_doc::Fill::Gradient { .. }) => v["preenchimento"] = json!({"tipo": "degrade"}),
        LayerContent::Fill(photocraft_doc::Fill::Pattern { name, scale, angle, .. }) => v["preenchimento"] = json!({"tipo": "padrao", "nome": name, "escala": scale, "angulo": angle}),
        LayerContent::Shape(s) => {
            v["cor"] = json!(match &s.fill {
                Some(photocraft_doc::Fill::Solid(c)) => Some(cor_hex(c)),
                _ => None,
            });
            v["forma"] = json!({
                "viva": s.live,
                "semCor": s.fill.is_none(),
                "traco": s.stroke.as_ref().map(|t| json!({
                    "largura": t.width,
                    "cor": match &t.paint { photocraft_doc::Fill::Solid(c) => Some(cor_hex(c)), _ => None },
                    "alinhar": t.align,
                    "tracejado": t.dashes,
                })),
            });
        }
        LayerContent::Smart(o) => {
            // Trocar por outra imagem punha-a direita: o módulo Modelos tem de o saber antes.
            let [a, b, c, d, ..] = o.transform.m.map(f64::abs);
            let folga = (a + b + c + d) * 1e-6;
            v["inclinada"] = json!(a.max(d) > folga && b.max(c) > folga || o.perspective.is_some() || o.warp.as_ref().is_some_and(|w| !w.is_identity()));
            v["filtros"] = vista["smartFilters"].clone();
            v["filtrosLigados"] = vista["smartFiltersEnabled"].clone();
        }
        _ => {}
    }
    v
}

#[cfg(test)]
mod testes {
    use super::*;
    use photocraft_doc::{Path, Subpath};

    /// Só vem de um PSD: a Foto não a cria.
    #[test]
    fn o_texto_dentro_de_uma_forma_tambem_diz_que_nao_cabe() {
        let t = |text: &str| TextLayer {
            text: text.into(),
            shape: TextShape::Area { path: Path::new(vec![Subpath::polygon(&[(0.0, 0.0), (200.0, 0.0), (200.0, 40.0), (0.0, 40.0)])]) },
            ..Default::default()
        };
        assert!(!nao_cabe(&t("Gel"), 72.0));
        assert!(nao_cabe(&t(&"Gel que dura três semanas ".repeat(20)), 72.0));
    }
}
