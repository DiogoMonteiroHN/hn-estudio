//! Os erros e os avisos do motor vêm em inglês e em prosa. Aqui passam a um código, que o ecrã diz na língua de quem
//! está a usar. O que não se reconhece leva o código `outro` e segue com o texto original em `detalhe`: nunca se cala.

use serde::Serialize;
use vectorcraft_engine::EngineError;

pub use crate::protocolo::Erro;

impl From<EngineError> for Erro {
    fn from(e: EngineError) -> Self {
        de_texto(e.to_string())
    }
}

pub fn de_texto(detalhe: impl std::fmt::Display) -> Erro {
    let detalhe = detalhe.to_string();
    Erro { codigo: codigo_do_erro(&detalhe), detalhe }
}

/// Pela ordem: o primeiro que bater ganha.
const ERROS: &[(&[&str], &str)] = &[
    (&["no document"], "sem_documento"),
    (&["nothing selected", "no selection", "select at least", "select two", "select a ", "select an "], "sem_seleccao"),
    (&["is locked", "locked layer", "layer is hidden", "hidden layer"], "camada_bloqueada"),
    (&["nothing to undo", "nothing to redo"], "nada_a_desfazer"),
    (&["no space left"], "disco_cheio"),
    (&["permission denied", "access is denied", "being used by another", "outside the folders"], "sem_permissao"),
    (&["not found", "cannot find", "no such file"], "ficheiro_nao_encontrado"),
    (&["password", "encrypted"], "tem_senha"),
    (&["too large", "too many", "limit", "out of memory"], "grande_de_mais"),
    (&["unsupported", "unrecognised", "unrecognized", "unknown format", "not a readable"], "formato_desconhecido"),
    (&["corrupt", "truncated", "unexpected end", "invalid signature"], "ficheiro_estragado"),
];

pub fn codigo_do_erro(detalhe: &str) -> &'static str {
    if let Some(c) = crate::protocolo::codigo_do_sistema(detalhe) {
        return c;
    }
    let t = detalhe.to_lowercase();
    ERROS.iter().find(|(sinais, _)| sinais.iter().any(|s| t.contains(s))).map_or("outro", |(_, c)| c)
}

/// O que se perde ou muda ao abrir ou ao exportar.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Aviso {
    pub codigo: &'static str,
    pub detalhe: String,
}

const AVISOS: &[(&[&str], &str)] = &[
    (&["not installed", "missing font", "font is missing", "isn't available", "aren't available", "not available"], "fonte_em_falta"),
    (&["as outlines", "outlined", "converted to outlines"], "texto_em_contornos"),
    (&["left out", "not imported", "dropped", "ignored", "is not written", "are not written"], "ficou_de_fora"),
    (&["rasterized", "rasterised", "as pixels", "as an image", "as images"], "passou_a_pixeis"),
    (&["transparen"], "transparencia"),
    (&["bleed"], "sangria"),
    (&["cmyk", "rgb", "profile", "colour", "color", "spot"], "cores_convertidas"),
    (&["type", "text"], "texto_diferente"),
];

pub fn avisos(textos: &[String]) -> Vec<Aviso> {
    let mut saida: Vec<Aviso> = Vec::new();
    for t in textos {
        let baixo = t.to_lowercase();
        let codigo = AVISOS.iter().find(|(sinais, _)| sinais.iter().any(|s| baixo.contains(s))).map_or("outro", |(_, c)| c);
        // «fonts that aren't available were written in the fallback font, X: Arial (install them…)»: só interessa o nome.
        let nome = t.split_once(": ").map(|(_, r)| r.split(" (").next().unwrap_or(r).trim());
        let detalhe = nome.filter(|n| codigo == "fonte_em_falta" && !n.is_empty()).unwrap_or(t).to_string();
        let aviso = Aviso { codigo, detalhe };
        if !saida.contains(&aviso) {
            saida.push(aviso);
        }
    }
    saida
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn a_letra_em_falta_diz_so_o_nome() {
        let t = |peso: &str| format!("fonts that aren't available were written in the fallback font, Liberation Sans {peso}: Arial (install them, or replace them with Find Font)");
        assert_eq!(avisos(&[t("Bold"), t("Regular")]), vec![Aviso { codigo: "fonte_em_falta", detalhe: "Arial".into() }]);
    }

    #[test]
    fn o_erro_desconhecido_leva_o_texto_original() {
        assert_eq!(de_texto("strange thing"), Erro::novo("outro", "strange thing"));
        assert_eq!(codigo_do_erro("nothing selected"), "sem_seleccao");
        assert_eq!(codigo_do_erro("está a ser utilizado por outro processo. (os error 32)"), "sem_permissao");
    }
}
