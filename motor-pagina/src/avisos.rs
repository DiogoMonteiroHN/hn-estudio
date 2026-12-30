//! Os erros e os avisos do motor vêm em inglês e em prosa. Aqui passam a um código, que o ecrã diz na língua de quem
//! está a usar. O que não se reconhece leva o código `outro` e segue com o texto original em `detalhe`: nunca se cala.

use designcraft_engine::EngineError;
use serde::Serialize;

pub use crate::protocolo::Erro;

impl From<EngineError> for Erro {
    fn from(e: EngineError) -> Self {
        match e {
            EngineError::NoDocument => Erro::novo("sem_documento", ""),
            outro => de_texto(outro),
        }
    }
}

pub fn de_texto(detalhe: impl std::fmt::Display) -> Erro {
    let detalhe = detalhe.to_string();
    Erro { codigo: codigo_do_erro(&detalhe), detalhe }
}

/// Pela ordem: o primeiro que bater ganha.
const ERROS: &[(&[&str], &str)] = &[
    (&["no active document", "no document"], "sem_documento"),
    (&["nothing to undo", "nothing to redo"], "nada_a_desfazer"),
    (&["clipboard is empty", "clipboard holds no"], "nada_para_colar"),
    (&["insertion point", "no text selected", "select text"], "sem_texto"),
    (&["select table", "no table", "not in a table"], "sem_tabela"),
    (&["nothing selected", "no selection", "select at least", "select two", "select a ", "select an "], "sem_seleccao"),
    (&["has no style for that", "nothing to change"], "sem_esse_estilo"),
    (&["is locked", "locked layer", "layer is hidden", "hidden layer"], "camada_bloqueada"),
    (&["no space left"], "disco_cheio"),
    (&["permission denied", "access is denied", "being used by another", "outside the folders", "automation"], "sem_permissao"),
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
    (&["not installed", "missing font", "font is missing", "font isn't available", "fonts aren't available", "substitute"], "letra_em_falta"),
    (&["overset", "doesn't fit", "don't fit", "does not fit"], "texto_nao_cabe"),
    (&["link", "image is missing", "graphic is missing"], "ligacao"),
    (&["left out", "not imported", "dropped", "ignored", "not written", "skipped", "not converted", "isn't supported", "not supported", "unsupported"], "ficou_de_fora"),
    (&["rasterized", "rasterised", "as pixels", "as an image", "as images"], "passou_a_pixeis"),
    (&["transparen"], "transparencia"),
    (&["bleed"], "sangria"),
    (&["cmyk", "rgb", "profile", "colour", "color", "spot"], "cores_convertidas"),
];

pub fn avisos(textos: &[String]) -> Vec<Aviso> {
    let mut saida: Vec<Aviso> = Vec::new();
    for t in textos {
        let baixo = t.to_lowercase();
        let codigo = AVISOS.iter().find(|(sinais, _)| sinais.iter().any(|s| baixo.contains(s))).map_or("outro", |(_, c)| c);
        let aviso = Aviso { codigo, detalhe: t.clone() };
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
    fn o_erro_desconhecido_leva_o_texto_original() {
        assert_eq!(de_texto("strange thing"), Erro::novo("outro", "strange thing"));
        assert_eq!(codigo_do_erro("nothing selected"), "sem_seleccao");
        assert_eq!(codigo_do_erro("está a ser utilizado por outro processo. (os error 32)"), "sem_permissao");
    }

    #[test]
    fn os_avisos_repetidos_dizem_se_uma_vez() {
        let t = "3 stories are overset".to_string();
        assert_eq!(avisos(&[t.clone(), t.clone()]), vec![Aviso { codigo: "texto_nao_cabe", detalhe: t }]);
    }
}
