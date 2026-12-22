//! O que o ritmo propõe para cada objectivo de vídeo: receita, som, começo, textos e cuidados da tradução. O objectivo e as
//! fichas da IA são da frente «olhos» (`ia/objectivo.rs`); isto liga-se a elas pelo código. O ecrã lê o mesmo
//! `objectivos.json` (ecras/ritmo/objectivos.ts). São só propostas: nada se muda sem alguém carregar.

use std::sync::LazyLock;

use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct Proposta {
    pub codigo: String,
    /// O que ter em conta ao traduzir um vídeo destes.
    pub traduzir: String,
}

static PROPOSTAS: LazyLock<Vec<Proposta>> = LazyLock::new(|| serde_json::from_str(include_str!("objectivos.json")).expect("ritmo/objectivos.json"));

/// `None` = por definir, ou um código que esta versão não conhece: fica tudo como sempre.
pub fn proposta(codigo: &str) -> Option<&'static Proposta> {
    PROPOSTAS.iter().find(|p| p.codigo == codigo)
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn ha_uma_proposta_por_objectivo_e_as_receitas_existem() {
        let fichas: Vec<serde_json::Value> = serde_json::from_str(include_str!("../ia/objectivos.json")).unwrap();
        let codigos: Vec<&str> = fichas.iter().map(|f| f["codigo"].as_str().unwrap()).collect();
        assert_eq!(PROPOSTAS.iter().map(|p| p.codigo.as_str()).collect::<Vec<_>>(), codigos);
        let papeis = ["fala", "processo", "resultado", "produto", "demonstracao", "quadro", "reaccao", "publico", "espaco", "ambiente"];
        for p in serde_json::from_str::<Vec<serde_json::Value>>(include_str!("objectivos.json")).unwrap() {
            if let Some(r) = p["receita"].as_str() {
                assert!(super::super::receitas::da_casa().iter().any(|x| x.id == r), "{r}");
            }
            assert!(p["som"].is_null() || serde_json::from_value::<crate::projecto::Limpeza>(p["som"]["limpar"].clone()).is_ok());
            for papel in p["abre_com"].as_array().unwrap() {
                assert!(papeis.contains(&papel.as_str().unwrap()), "{papel}");
            }
        }
        assert!(proposta("").is_none() && proposta("inventado").is_none());
    }
}
