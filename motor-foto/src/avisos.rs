//! Os erros e os avisos do motor vêm em inglês e em prosa. Aqui passam a um código, que o ecrã diz na língua de quem
//! está a usar. O que não se reconhece leva o código `outro` e segue com o texto original em `detalhe`: nunca se cala.

use photocraft_engine::EngineError;
use serde::Serialize;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Erro {
    pub codigo: &'static str,
    pub detalhe: String,
}

impl Erro {
    pub fn novo(codigo: &'static str, detalhe: impl Into<String>) -> Self {
        Self { codigo, detalhe: detalhe.into() }
    }
}

impl From<EngineError> for Erro {
    fn from(e: EngineError) -> Self {
        let detalhe = e.to_string();
        let codigo = match &e {
            EngineError::NoDocument => "sem_documento",
            EngineError::NoLayer(_) | EngineError::UnknownLayer { .. } => "sem_camada",
            EngineError::PsdApprovalRequired { .. } | EngineError::PsdHardBudget { .. } => "grande_de_mais",
            _ => codigo_do_erro(&detalhe),
        };
        Self { codigo, detalhe }
    }
}

/// Pela ordem: o primeiro que bater ganha.
const ERROS: &[(&[&str], &str)] = &[
    (&["is left around", "nothing around"], "sem_de_onde_copiar"),
    (&["content-aware crop fill needs"], "recorte_sem_imagem"),
    (&["no active layer"], "sem_camada"),
    (&["no document", "no active document"], "sem_documento"),
    (&["is hidden", "hidden layer", "not visible"], "camada_escondida"),
    (&["locked", "background layer", "the background"], "camada_bloqueada"),
    (&["smart object", "rasterize", "rasterise", "not a pixel layer", "pixel layer", "no pixels", "type layer", "shape layer"], "precisa_de_pixeis"),
    (&["no selection", "nothing selected", "selection is empty", "no pixels are more than"], "sem_seleccao"),
    (&["not available in", "bits/channel", "32-bit", "16-bit"], "modo_de_cor"),
    (&["no space left"], "disco_cheio"),
    (&["permission denied", "access is denied", "being used by another"], "sem_permissao"),
    (&["not found", "cannot find"], "ficheiro_nao_encontrado"),
    (&["memory", "too large", "budget", "limit"], "grande_de_mais"),
    (&["unsupported", "unrecognised", "unrecognized", "unknown format", "cannot tell the format"], "formato_desconhecido"),
    (&["corrupt", "truncated", "unexpected end", "invalid signature", "decode"], "ficheiro_estragado"),
];

pub fn codigo_do_erro(detalhe: &str) -> &'static str {
    let t = detalhe.to_lowercase();
    // O número do sistema é igual em todas as línguas do Windows; a frase não. Lê-se inteiro: o 32 não é um 3.
    let numero = t.split_once("os error ").map(|(_, r)| r.chars().take_while(char::is_ascii_digit).collect::<String>());
    match numero.as_deref() {
        Some("28" | "112") => return "disco_cheio",
        Some("5" | "13" | "32" | "33") => return "sem_permissao",
        Some("2" | "3") => return "ficheiro_nao_encontrado",
        _ => {}
    }
    ERROS.iter().find(|(sinais, _)| sinais.iter().any(|s| t.contains(s))).map_or("outro", |(_, c)| c)
}

/// Um aviso ao abrir ou ao gravar: `camada` e `fonte` quando o motor as nomeia.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Aviso {
    pub codigo: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub camada: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fonte: Option<String>,
    pub detalhe: String,
}

const AVISOS: &[(&[&str], &str)] = &[
    (&["is not installed", "fallback face"], "fonte_em_falta"),
    (&["only the merged image was opened"], "so_a_imagem"),
    (&["nests deeper", "were not imported", "was not imported", "were left out", "was left out", "without its pixels", "was dropped", "were dropped"], "ficou_de_fora"),
    (&["filter layers are not saved", "clipped to a filter layer"], "ficou_de_fora"),
    (&["has no effect"], "ajuste_sem_efeito"),
    (&["blend mode", "written as normal"], "mistura_normal"),
    (&["smart object", "placed-layer", "smart filter", "filter mask"], "objecto_inteligente"),
    (&["kept as pixels", "imported as pixels", "written as pixels", "opens as the pixels"], "passou_a_pixeis"),
    (&["layer mask"], "ficou_de_fora"),
    (&["type ", "text", "list markers", "hyphenat"], "texto_diferente"),
    (&["composited over white"], "transparencia_em_branco"),
    (&["hdr values", "converted to", "cmyk", "colour", "color", "bits/channel", "32-bit", "16-bit", "as rgb"], "cores_convertidas"),
    (&["adjustment", "brightness/contrast"], "ajuste_diferente"),
];

/// Avisos que não são perda nenhuma para quem usa: juntar as camadas ao exportar um JPG é o que se pediu.
const SEM_INTERESSE: &[&str] = &["flattened; layers, masks", "cpu compositor", "resolution (dpi)", "content credentials", "lossy compression"];

pub fn avisos(textos: &[String]) -> Vec<Aviso> {
    let mut saida: Vec<Aviso> = Vec::new();
    for t in textos {
        let baixo = t.to_lowercase();
        if SEM_INTERESSE.iter().any(|s| baixo.contains(s)) {
            continue;
        }
        let camada = entre(t, "layer \"", "\"").or_else(|| entre(t, "group `", "`"));
        let fonte = entre(t, "font '", "' is not");
        // O nome que a pessoa deu à camada não pode decidir o aviso: tira-se antes de procurar.
        let sem_nome = camada.as_ref().map_or(baixo.clone(), |c| baixo.replacen(&c.to_lowercase(), "", 1));
        let codigo = AVISOS.iter().find(|(sinais, _)| sinais.iter().any(|s| sem_nome.contains(s))).map_or("outro", |(_, c)| c);
        let aviso = Aviso { codigo, camada, fonte, detalhe: t.clone() };
        if !saida.contains(&aviso) {
            saida.push(aviso);
        }
    }
    saida
}

fn entre(t: &str, antes: &str, depois: &str) -> Option<String> {
    let resto = t.split_once(antes)?.1;
    // O nome pode ter aspas: vale a última antes de `:` ou do fim da frase conhecida.
    let fim = resto.find(&format!("{depois}:")).or_else(|| resto.find(&format!("{depois},"))).or_else(|| resto.find(depois))?;
    Some(resto[..fim].to_owned())
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn os_avisos_do_psd_ganham_codigo_e_camada() {
        let a = avisos(&[
            "layer \"Título: cor\": text layer written as pixels (no TySh data)".into(),
            "font 'Gotham' is not installed; text may render using a fallback face".into(),
            "layer \"blend mode\": filter layers are not saved in PSD; it was left out".into(),
            "3 layer(s) flattened; layers, masks and blend modes are not kept".into(),
            "something new".into(),
        ]);
        let resumo: Vec<_> = a.iter().map(|x| (x.codigo, x.camada.as_deref(), x.fonte.as_deref())).collect();
        assert_eq!(
            resumo,
            [
                ("passou_a_pixeis", Some("Título: cor"), None),
                ("fonte_em_falta", None, Some("Gotham")),
                ("ficou_de_fora", Some("blend mode"), None),
                ("outro", None, None)
            ]
        );
    }

    #[test]
    fn o_numero_do_sistema_le_se_inteiro() {
        assert_eq!(codigo_do_erro("está a ser utilizado por outro processo. (os error 32)"), "sem_permissao");
        assert_eq!(codigo_do_erro("(os error 3)"), "ficheiro_nao_encontrado");
        assert_eq!(codigo_do_erro("(os error 28)"), "disco_cheio");
    }

    #[test]
    fn o_erro_desconhecido_leva_o_texto_original() {
        let e = Erro::from(EngineError::Other("strange thing".into()));
        assert_eq!((e.codigo, e.detalhe.as_str()), ("outro", "strange thing"));
    }
}
