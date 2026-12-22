//! O que a IA viu e decidiu nesta peça (frente «olhos»). O Davi tem sempre a última palavra: cada decisão desfaz-se e
//! tranca-se, e uma decisão trancada ou mudada por ele nunca é refeita pela IA.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Ia {
    pub planos: Vec<PlanoVisto>,
    pub decisoes: Vec<Decisao>,
}

/// Um trecho de um bruto que a IA viu. Tempos no bruto.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct PlanoVisto {
    pub id: String,
    pub bruto_id: String,
    pub inicio_ms: i64,
    pub fim_ms: i64,
    /// Frase curta para o ecrã (ex.: «Primeira pétala, de perto»).
    pub descricao: String,
    /// Palavras para procurar o plano mais tarde (minúsculas, sem acentos).
    pub etiquetas: Vec<String>,
    /// Trechos desfocados, medidos no computador (não pela IA). Tempos no bruto.
    pub desfocado: Vec<super::Trecho>,
    /// O que se deve ver sempre (unha, produto), 0–1 do fotograma: x, y, largura, altura.
    pub foco: Option<[f64; 4]>,
    /// Marcas de outros que se leem, para perguntar ao Davi.
    pub marcas_de_outros: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Decisao {
    pub id: String,
    /// Quem a aplica: `corte`, `ritmo`, `cor`, `luz`, `som`, `efeito`, `texto`, `capa`.
    pub area: String,
    pub titulo: String,
    pub viu: String,
    pub ouviu: String,
    pub fez: String,
    /// `feita`, `desfeita` ou `pergunta` (à espera do Davi).
    pub estado: String,
    pub trancada: bool,
    /// Clips a que diz respeito; vazio = a peça toda.
    pub clip_ids: Vec<String>,
}
