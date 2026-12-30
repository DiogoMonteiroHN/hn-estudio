//! O que está mal no documento e que se via tarde de mais: letras que não estão no computador, texto que não cabe e
//! imagens que se perderam. Um PDF feito assim sai diferente do que se desenhou, e ninguém dá por isso.

use designcraft_doc::{Document, ItemId, SpreadRef};
use designcraft_engine::Session;
use serde::Serialize;
use serde_json::{Value, json};

use crate::avisos::Erro;
use crate::motor::Motor;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Problema {
    pub codigo: &'static str,
    /// O que identifica este problema: quem exporta aceita-o por esta chave, e deixa de valer se ele mudar.
    pub chave: String,
    pub detalhe: String,
    /// Quantas letras ficam de fora, ou estão escritas com a letra em falta.
    pub quantas: u64,
    pub pagina: Option<String>,
    /// A página-mestra onde está, quando não é numa página: o defeito repete-se em todas as que a usam.
    pub mestra: Option<String>,
    pub objecto: Option<u64>,
    /// Impede a exportação até alguém o aceitar.
    pub grave: bool,
}

/// O nome da página onde o objecto está. Nada, se está numa página-mestra ou fora das páginas.
fn pagina_de(doc: &Document, id: ItemId) -> Option<String> {
    let loc = doc.find(id)?;
    let SpreadRef::Doc(si) = loc.spread else { return None };
    let centro = doc.parent_xf(&loc).transform_rect_bbox(doc.item(id)?.bounds()).center();
    let pi = doc.spreads.get(si)?.page_at_x(centro.x)?;
    Some(doc.page_name(doc.first_page_of_spread(si) + pi))
}

fn sinal_visivel(c: char) -> char {
    match c {
        '\u{e000}' | '\u{e007}' | '\u{e008}' => '#',
        '\u{e001}'..='\u{f8ff}' => '▫',
        _ => c,
    }
}

fn mestra_de(doc: &Document, id: ItemId) -> Option<String> {
    let SpreadRef::Parent(i) = doc.find(id)?.spread else { return None };
    doc.parents.get(i)?.parent.as_ref().map(|p| p.label())
}

/// As células com texto por mostrar, também as das tabelas que estão dentro de outras.
fn cheias(f: &designcraft_compose::FrameText) -> u64 {
    f.tables.iter().flat_map(|t| &t.cells).map(|c| u64::from(c.overset) + c.text.frames.first().map_or(0, cheias)).sum()
}

fn excessos(sessao: &Session, doc: &Document) -> Vec<Problema> {
    let mut saida = Vec::new();
    for h in doc.stories.values() {
        let composta = sessao.cache.get(doc, h.id, None);
        let Some(ultima) = h.frames.last().copied() else { continue };
        // O número de página não tem desenho: diz-se com «#». As âncoras de tabelas e objectos (outros sinais do motor), com «▫».
        let detalhe: String = h.text.trim_start().chars().map(sinal_visivel).filter(|c| !c.is_control()).take(40).collect();
        let base = |quantas: u64, chave: String, grave: bool| Problema {
            codigo: "texto_nao_cabe",
            chave,
            detalhe: detalhe.clone(),
            quantas,
            pagina: pagina_de(doc, ultima),
            mestra: mestra_de(doc, ultima),
            objecto: Some(ultima.0),
            grave,
        };
        if let Some(resto) = composta.overset_at.and_then(|i| h.text.get(i..)) {
            // Só parágrafos vazios de fora: não se perde nada à vista.
            let vazio = resto.chars().all(char::is_whitespace);
            let quantas = resto.chars().count() as u64;
            // Só se diz que falta o número de página quando é ele que fica de fora.
            let codigo = if resto.trim() == "\u{e000}" { "numero_nao_cabe" } else { "texto_nao_cabe" };
            saida.push(Problema { codigo, ..base(quantas, format!("texto_nao_cabe:{}:{quantas}", h.id.0), !vazio) });
        }
        let celulas = composta.frames.iter().map(cheias).sum::<u64>();
        if celulas > 0 {
            saida.push(Problema { codigo: "celula_cheia", ..base(celulas, format!("celula_cheia:{}:{celulas}", h.id.0), true) });
        }
    }
    saida.sort_by(|a, b| a.objecto.cmp(&b.objecto));
    saida
}

impl Motor {
    pub fn problemas(&mut self) -> Result<Vec<Problema>, Erro> {
        let mut saida = Vec::new();
        for l in self.executar("font.list", &json!({}))?.as_array().into_iter().flatten() {
            let quantas = l["characters"].as_u64().unwrap_or(0);
            if quantas > 0 && (l["missing"] == true || l["styleMissing"] == true) {
                let nome = format!("{} {}", l["family"].as_str().unwrap_or_default(), l["style"].as_str().unwrap_or_default()).trim().to_string();
                saida.push(Problema { codigo: "letra_em_falta", chave: format!("letra_em_falta:{nome}"), detalhe: nome, quantas, pagina: None, mestra: None, objecto: None, grave: true });
            }
        }
        let st = self.sessao.active().ok_or_else(|| Erro::novo("sem_documento", ""))?;
        saida.extend(excessos(&self.sessao, &st.doc.clone()));
        let ligacoes = self.executar("links.summary", &json!({}))?;
        for (lista, codigo, grave) in [("missing", "imagem_perdida", true), ("modified", "imagem_mudou", false)] {
            for l in ligacoes[lista].as_array().into_iter().flatten() {
                let nome = l["name"].as_str().unwrap_or_default().to_string();
                saida.push(Problema { codigo, chave: format!("{codigo}:{nome}"), detalhe: nome, quantas: 1, pagina: None, mestra: None, objecto: None, grave });
            }
        }
        Ok(saida)
    }

    pub fn verificar(&mut self) -> Result<Value, Erro> {
        let problemas = self.problemas()?;
        // As imagens com poucos píxeis e as cores de ecrã são avisos: não param nada.
        let mut resto = Vec::new();
        for i in self.executar("preflight.run", &json!({"minPpi": 200}))?["issues"].as_array().into_iter().flatten() {
            let codigo = match i["kind"].as_str() {
                Some("lowResolution") => "poucos_pixeis",
                Some("rgbColor") => "cores_de_ecra",
                Some("missingGlyphs") => "sinal_em_falta",
                _ => continue,
            };
            // Ele conta as páginas do zero; quem lê conta pelo número que lá está escrito.
            let pagina = i["page"].as_u64().and_then(|n| self.sessao.active().map(|s| s.doc.page_name(n as usize)));
            resto.push(json!({"codigo": codigo, "detalhe": i["message"], "objecto": i["item"], "pagina": pagina, "quantas": 1, "grave": false}));
        }
        Ok(json!({"problemas": problemas, "avisos": resto, "idml": self.executar("file.idmlLosses", &json!({}))?}))
    }

    /// Pára a exportação enquanto houver um problema grave que ninguém aceitou.
    pub fn so_aceites(&mut self, aceites: &Value) -> Result<(), Erro> {
        let ditos: Vec<&str> = aceites.as_array().into_iter().flatten().filter_map(Value::as_str).collect();
        let faltam: Vec<Problema> = self.problemas()?.into_iter().filter(|p| p.grave && !ditos.contains(&p.chave.as_str())).collect();
        if faltam.is_empty() {
            return Ok(());
        }
        Err(Erro::novo("por_resolver", serde_json::to_string(&faltam).unwrap_or_default()))
    }
}
