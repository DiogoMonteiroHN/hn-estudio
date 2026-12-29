//! O que o ecrã precisa de saber do documento, com os nossos nomes.

use photocraft_doc::{Document, Layer, LayerContent, text::TextAlign};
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
    })
}

fn alvo_na_mascara(v: &Value) -> bool {
    v["channels"]["target"]["kind"].as_str() == Some("layerMask")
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
        "nome": l.name,
        "tipo": tipo,
        "visivel": l.visible,
        "opacidade": l.opacity,
        "mistura": vista["blend"],
        "recortada": l.clipped,
        "trancada": trancas.all || trancas.pixels || trancas.position,
        "fundo": doc.is_background(l.id),
        "mascara": l.mask.as_ref().map(|m| m.enabled),
        "limites": vista["bounds"],
    });
    match &l.content {
        LayerContent::Group(g) => {
            v["aberto"] = json!(g.expanded);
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
            });
        }
        LayerContent::Fill(photocraft_doc::Fill::Solid(c)) => v["cor"] = json!(cor_hex(c)),
        LayerContent::Shape(s) => v["cor"] = json!(match &s.fill {
            Some(photocraft_doc::Fill::Solid(c)) => Some(cor_hex(c)),
            _ => None,
        }),
        _ => {}
    }
    v
}
