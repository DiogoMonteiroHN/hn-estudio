//! A letra que se escolhe com o cursor parado: vale para o que se escrever a seguir. O motor de origem deita-a fora
//! (docs/gaps.md dele, #289), e quem escolhe 20 pt e começa a escrever ficava com o corpo antigo.
use serde_json::Value;

use designcraft_doc::TextSel;
use crate::protocolo::Erro;

use crate::motor::Motor;

const DE_LETRA: &[&str] = &["type.char", "type.bold", "type.italic", "type.underline", "type.strikethrough", "style.character.apply"];

/// As propriedades da letra que são cores: um estilo de letra também se pode chamar «Black».
const DE_COR: &[&str] = &["fill", "stroke", "underlineColor", "strikethroughColor", "kentenFill", "kentenStroke", "rubyFill", "rubyStroke"];

/// O que ficou escolhido, e o sítio em que estava o cursor: se ele sair de lá, deixa de valer.
#[derive(Default)]
pub struct Escolhida {
    onde: Option<TextSel>,
    abertura: u64,
    comandos: Vec<(String, Value)>,
}

impl Motor {
    fn cursor(&self) -> Option<TextSel> {
        // Com células escolhidas o motor deixa um cursor vazio na primeira, mas o comando é para elas.
        let s = &self.sessao.active()?.selection;
        s.text.filter(|t| t.range().is_empty() && s.cells.is_none())
    }

    fn vale(&self) -> bool {
        let (Some(c), Some(o)) = (self.cursor(), self.escolhida.onde) else { return false };
        self.sessao.active().is_some_and(|s| s.uid == self.escolhida.abertura) && (c.story, c.cell, c.focus) == (o.story, o.cell, o.focus)
    }

    /// Guarda o comando para o texto que vier, se for de letra e houver só um cursor. Diz se o guardou.
    pub fn para_o_que_vier(&mut self, id: &str, p: &Value) -> bool {
        let Some(c) = self.cursor().filter(|_| DE_LETRA.contains(&id)) else { return false };
        if !self.vale() {
            self.escolhida.comandos.clear();
        }
        self.escolhida.onde = Some(c);
        self.escolhida.abertura = self.sessao.active().map_or(0, |s| s.uid);
        self.escolhida.comandos.push((id.to_string(), p.clone()));
        // O texto não mudou, mas o que o ecrã mostra sim.
        self.revisao_dita = None;
        true
    }

    /// A letra que está à espera do que se escrever usa esta cor. Se o cursor já de lá saiu, a escolha deixa de valer de vez.
    pub fn escolhida_usa(&mut self, cor: &str) -> bool {
        if !self.vale() {
            self.escolhida = Escolhida::default();
        }
        self.escolhida.comandos.iter().any(|(_, p)| DE_COR.iter().any(|k| p["attrs"][*k] == cor))
    }

    pub fn trocar_na_escolhida(&mut self, cor: &str, por: &str) {
        for (_, p) in &mut self.escolhida.comandos {
            for k in DE_COR.iter().filter(|k| p["attrs"][**k] == cor).collect::<Vec<_>>() {
                p["attrs"][*k] = Value::from(por);
            }
        }
    }

    /// Põe no `letra` do estado o que está escolhido para o texto que vier.
    pub fn letra_escolhida(&self, texto: &mut Value) {
        if !self.vale() {
            return;
        }
        for (_, p) in self.escolhida.comandos.iter().filter(|(id, _)| id == "type.char") {
            for (k, v) in p["attrs"].as_object().into_iter().flatten() {
                texto["letra"][k] = v.clone();
            }
        }
    }

    /// Escreve, e dá ao que se escreveu a letra que estava escolhida. É um passo só no «Desfazer».
    pub fn escrever(&mut self, escrever: impl FnOnce(&mut Self) -> Result<(), Erro>) -> Result<(), Erro> {
        if !self.vale() {
            return escrever(self);
        }
        let comandos = std::mem::take(&mut self.escolhida).comandos;
        let (Some(antes), Some(passos)) = (self.cursor(), self.sessao.active().map(|s| s.history.undo.len())) else { return Ok(()) };
        escrever(self)?;
        let Some(depois) = self.cursor().filter(|d| d.focus > antes.focus) else { return Ok(()) };
        self.marcar(TextSel { anchor: antes.focus, ..depois });
        let feito = comandos.iter().try_for_each(|(id, p)| self.executar(id, p).map(drop));
        self.marcar(depois);
        if let Some(s) = self.sessao.active_mut() {
            s.history.undo.truncate(passos + 1);
        }
        feito
    }

    fn marcar(&mut self, t: TextSel) {
        if let Some(s) = self.sessao.active_mut() {
            s.selection.text = Some(t);
        }
    }
}

#[cfg(test)]
pub fn attrs(size: f64) -> Value {
    serde_json::json!({"attrs": {"size": size}})
}
