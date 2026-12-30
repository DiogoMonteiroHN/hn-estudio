//! O que os painéis mostram: o documento, as camadas, a selecção e as tintas. As medidas vão em pontos, como o motor as
//! tem; quem as passa a milímetros é o ecrã.

use craft_geom::Point;
use serde_json::{Value, json};
use vectorcraft_color::{Color, Paint};
use vectorcraft_doc::{AppearanceItem, Document, Node, NodeKind};

use crate::avisos::Erro;
use crate::motor::Motor;
use crate::protocolo::{Feito, so};

/// Quantos objectos de cada camada ou grupo se mandam. Um vectorizado tem milhares, e o painel não os mostra todos.
const FILHOS: u64 = 300;

/// Junta a cada cor o `hex` com que o motor a mostra: um CMYK não se passa a ecrã de cabeça.
pub fn com_hex(v: &mut Value) {
    if v.get("model").is_some()
        && let Ok(cor) = serde_json::from_value::<Color>(v.clone())
    {
        v["hex"] = json!(cor.to_hex());
        return;
    }
    match v {
        Value::Array(a) => a.iter_mut().for_each(com_hex),
        Value::Object(o) => o.values_mut().for_each(com_hex),
        _ => {}
    }
}

fn aspecto(n: &Node) -> Value {
    let mut v = serde_json::to_value(&n.appearance).unwrap_or_default();
    com_hex(&mut v);
    v
}

/// O primeiro objecto escolhido, com o que os painéis mostram dele.
fn objecto(n: &Node) -> Value {
    let mut v = json!({
        "id": n.id.0,
        "nome": n.display_name(),
        "tipo": n.kind_label(),
        "opacidade": n.opacity,
        "mistura": n.blend.label(),
        "aspecto": aspecto(n),
    });
    match &n.kind {
        NodeKind::Text(t) => {
            v["letra"] = t.runs.first().map(|r| serde_json::to_value(&r.style).unwrap_or_default()).unwrap_or_default();
            v["paragrafo"] = serde_json::to_value(&t.para).unwrap_or_default();
            v["varias"] = json!(t.runs.iter().any(|r| r.style != t.runs[0].style));
            v["texto"] = json!(t.plain_text());
        }
        NodeKind::Path { path, live, .. } => {
            v["fechado"] = json!(path.is_closed());
            v["ancoras"] = json!(path.anchor_count());
            v["viva"] = serde_json::to_value(live).unwrap_or_default();
        }
        _ => {}
    }
    v
}

/// A cor lisa com que está cheio; `None` se for um degradê, um padrão ou nada.
fn cor_da_forma(n: &Node) -> Option<String> {
    n.appearance.items.iter().find_map(|i| match i {
        AppearanceItem::Fill(f) => match &f.paint {
            Paint::Solid { color, .. } => Some(color.to_hex()),
            _ => None,
        },
        AppearanceItem::Stroke(_) => None,
    })
}

/// A imagem que isto mostra: ela própria, ou a que está dentro de uma moldura (um grupo de recorte com uma só imagem).
fn imagem_de(n: &Node) -> Option<u64> {
    match &n.kind {
        NodeKind::Image(_) => Some(n.id.0),
        NodeKind::Group { children, clip: true } => {
            let mut v = children.iter().filter(|f| matches!(f.kind, NodeKind::Image(_)));
            v.next().filter(|_| v.next().is_none()).map(|f| f.id.0)
        }
        _ => None,
    }
}

/// Rodada fora dos quartos de volta, ou enviesada: a moldura direita à volta dela não é o sítio dela.
fn inclinada(n: &Node) -> bool {
    let NodeKind::Image(i) = &n.kind else { return false };
    let [a, b, c, d, ..] = i.xf.as_coeffs().map(f64::abs);
    let folga = (a + b + c + d) * 1e-6;
    a.max(d) > folga && b.max(c) > folga
}

fn limites(doc: &Document, n: &Node, canto: Point) -> Value {
    n.geometric_bounds_in(Some(doc)).map_or(Value::Null, |r| json!([r.x0 - canto.x, r.y0 - canto.y, r.width(), r.height()]))
}

/// As camadas trancadas: o que está nelas não se mexe enquanto o estiverem.
fn camadas_presas(nos: &[std::sync::Arc<Node>], saida: &mut Vec<u64>) {
    for n in nos {
        if let NodeKind::Layer { children, .. } = &n.kind {
            if n.locked {
                saida.push(n.id.0);
            }
            camadas_presas(children, saida);
        }
    }
}

/// Os objectos escondidos, e os que estão em camadas escondidas. Não contam para nada do que se vê, mas andam com o resto.
fn escondidos(doc: &Document, nos: &[std::sync::Arc<Node>], canto: Point, na_escondida: bool, saida: &mut Vec<Value>) {
    for n in nos {
        if let NodeKind::Layer { children, .. } = &n.kind {
            escondidos(doc, children, canto, na_escondida || !n.visible, saida);
        } else if (na_escondida || !n.visible) && !matches!(n.kind, NodeKind::Path { guide: true, .. }) {
            saida.push(json!({"id": n.id.0, "trancado": n.locked, "limites": limites(doc, n, canto)}));
        }
    }
}

/// O que não se vê, até dentro dos grupos, e o que o esconde: objectos (ele próprio incluído) e camadas.
fn por_mostrar(nos: &[std::sync::Arc<Node>], objectos: &[u64], camadas: &[u64], saida: &mut Vec<Value>) {
    for n in nos {
        let (mut objectos, mut camadas) = (objectos.to_vec(), camadas.to_vec());
        let camada = matches!(n.kind, NodeKind::Layer { .. });
        if !n.visible {
            if camada { &mut camadas } else { &mut objectos }.push(n.id.0);
        }
        if !camada && !(objectos.is_empty() && camadas.is_empty()) {
            saida.push(json!({"id": n.id.0, "objectos": objectos, "camadas": camadas}));
        }
        if let NodeKind::Layer { children, .. } | NodeKind::Group { children, .. } = &n.kind {
            por_mostrar(children, &objectos, &camadas, saida);
        }
    }
}

/// Os objectos que se vêem, de cima para baixo, com medidas contadas do canto da primeira prancheta.
fn partes(doc: &Document, nos: &[std::sync::Arc<Node>], canto: Point, dentro_de: Option<u64>, preso: bool, saida: &mut Vec<Value>) {
    for (indice, n) in nos.iter().enumerate().rev().filter(|(_, n)| n.visible) {
        let preso = preso || n.locked;
        if let NodeKind::Layer { children, .. } = &n.kind {
            partes(doc, children, canto, dentro_de, preso, saida);
            continue;
        }
        if matches!(n.kind, NodeKind::Path { guide: true, .. }) {
            continue;
        }
        let imagem = imagem_de(n);
        let mut v = json!({
            "id": n.id.0,
            "nome": n.display_name(),
            "dentroDe": dentro_de,
            "preso": preso,
            "trancado": n.locked,
            // O lugar na pilha, para o que tomar o lugar disto ficar onde isto estava.
            "indice": indice,
            "pai": doc.parent_of(n.id).map(|p| p.0),
            "imagem": imagem,
            "imagemTrancada": imagem.and_then(|i| doc.node(vectorcraft_doc::NodeId(i))).is_some_and(|i| i.locked),
            "limitesDaImagem": imagem.and_then(|i| doc.node(vectorcraft_doc::NodeId(i))).map(|i| limites(doc, i, canto)),
            "imagemInclinada": imagem.and_then(|i| doc.node(vectorcraft_doc::NodeId(i))).is_some_and(inclinada),
            "limites": limites(doc, n, canto),
            "tipo": match &n.kind {
                NodeKind::Text(_) => "texto",
                _ if imagem.is_some() => "imagem",
                NodeKind::Path { .. } | NodeKind::Compound { .. } => "cor",
                _ => "outra",
            },
        });
        match &n.kind {
            NodeKind::Text(t) => {
                v["texto"] = json!(t.plain_text());
                // As linhas que não cabem na caixa não se desenham.
                v["naoCabe"] = json!(vectorcraft_text::layout(vectorcraft_text::FontDb::global(), t).overflow);
            }
            NodeKind::Path { .. } | NodeKind::Compound { .. } => v["cor"] = json!(cor_da_forma(n)),
            _ => {}
        }
        saida.push(v);
        if let NodeKind::Group { children, .. } = &n.kind {
            let mut dentro = Vec::new();
            partes(doc, children, canto, dentro_de.or(Some(n.id.0)), preso, &mut dentro);
            // Uma moldura com uma fotografia é uma só coisa, menos o que lá se escreveu: isso muda-se, e pode não caber.
            saida.extend(dentro.into_iter().filter(|p| imagem.is_none() || p["tipo"] == "texto"));
        }
    }
}

impl Motor {
    /// O documento visto como partes que se podem mudar (módulo Modelos), e os textos que não cabem na caixa.
    pub fn partes(&mut self) -> Result<Value, Erro> {
        let d = &self.sessao.active().ok_or_else(|| Erro::novo("sem_documento", ""))?.doc;
        let folha = d.artboards.first().ok_or_else(|| Erro::novo("sem_documento", ""))?.rect;
        let mut v = Vec::new();
        partes(d, &d.layers, folha.origin(), None, false, &mut v);
        let mut presas = Vec::new();
        camadas_presas(&d.layers, &mut presas);
        let mut por_ver = Vec::new();
        escondidos(d, &d.layers, folha.origin(), false, &mut por_ver);
        let mut mostrar = Vec::new();
        por_mostrar(&d.layers, &[], &[], &mut mostrar);
        Ok(json!({"porMostrar": mostrar, "escondidos": por_ver, "x": folha.x0, "y": folha.y0, "largura": folha.width(), "altura": folha.height(), "pranchetas": d.artboards.len(), "camadasPresas": presas, "partes": v}))
    }

    /// `para` fica com o que `de` tinha à volta da imagem: opacidade, mistura, efeitos e máscara de opacidade. E `de` sai.
    pub fn herdar(&mut self, p: &Value) -> Feito {
        let [de, para] = ["de", "para"].map(|c| p[c].as_u64());
        let (Some(de), Some(para)) = (de, para) else { return Err(Erro::novo("pedido_invalido", "herdar")) };
        self.executar("appearance.copyFrom", &json!({"source": de, "ids": [para]}))?;
        let doc = |m: &Self| m.sessao.active().map(|a| (a.doc.clone(), a.selection.objects.clone()));
        let mascara = doc(self).and_then(|(d, _)| d.node(vectorcraft_doc::NodeId(de)).and_then(|n| n.extras().mask.as_deref().map(|m| (m.clip, m.invert, m.disabled, m.linked))));
        if let Some((clip, invert, disabled, linked)) = mascara {
            self.executar("transparency.releaseOpacityMask", &json!({"ids": [de]}))?;
            // Fica seleccionado o que saiu da máscara, com o que ela tapava.
            let soltos: Vec<u64> = doc(self).map(|(_, s)| s.iter().map(|i| i.0).filter(|i| *i != de).collect()).unwrap_or_default();
            let arte = match soltos[..] {
                [] => None,
                [uma] => Some(uma),
                _ => self.executar("object.group", &json!({"ids": soltos}))?["id"].as_u64(),
            };
            if let Some(arte) = arte {
                // A máscara é a que estiver por cima.
                let onde = doc(self).and_then(|(d, _)| d.position(vectorcraft_doc::NodeId(para)).map(|(pai, i, _)| (pai.map(|n| n.0), i)));
                if let Some((pai, i)) = onde {
                    self.executar("node.move", &json!({"id": arte, "parent": pai, "index": i + 1}))?;
                }
                self.executar("transparency.makeOpacityMask", &json!({"ids": [para, arte], "clip": clip, "invert": invert}))?;
                self.executar("transparency.setOpacityMask", &json!({"ids": [para], "disabled": disabled, "linked": linked}))?;
            }
        }
        self.executar("edit.clear", &json!({"ids": [de]}))?;
        so(Value::Null)
    }

    pub fn estado(&mut self) -> Result<Value, Erro> {
        let doc = self.executar("document.inspect", &json!({"childLimit": FILHOS}))?;
        let mut tintas = self.executar("paint.proxies", &json!({}))?;
        com_hex(&mut tintas);
        let sessao = &self.sessao;
        let st = sessao.active().ok_or_else(|| Erro::novo("sem_documento", ""))?;
        let d = &st.doc;
        let primeiro = st.selection.objects.first().and_then(|id| d.node(*id)).map(objecto);
        let alvo = st.selection.target.and_then(|id| d.node(id)).map(objecto);
        Ok(json!({
            "documento": doc,
            "tintas": tintas,
            "objecto": primeiro,
            "alvo": alvo,
            "sangria": d.setup.bleed,
            "opcoes": sessao.tool_options(),
            "ferramenta": sessao.tool_id(),
            "revisao": st.revision,
            "abertura": st.uid,
            "guiasTrancadas": self.guias_trancadas,
        }))
    }
}
