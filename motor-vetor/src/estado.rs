//! O que os painéis mostram: o documento, as camadas, a selecção e as tintas. As medidas vão em pontos, como o motor as
//! tem; quem as passa a milímetros é o ecrã.

use serde_json::{Value, json};
use vectorcraft_color::Color;
use vectorcraft_doc::{Node, NodeKind};

use crate::avisos::Erro;
use crate::motor::Motor;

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

impl Motor {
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
