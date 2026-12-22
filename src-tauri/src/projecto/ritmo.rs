//! Ritmo da peça (frente «ritmo»): a música escolhe-se primeiro e o corte encaixa nas batidas. A música em si continua
//! na faixa de áudio (`Musica`); aqui ficam as batidas e quem manda nos cortes.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Ritmo {
    /// Ficheiro a que as batidas pertencem: se a música mudar, voltam a contar-se.
    pub ficheiro: Option<String>,
    pub bpm: Option<f64>,
    /// Tempos no FICHEIRO da música (somar `Musica::inicio_no_ficheiro_ms` para passar à linha do tempo).
    pub batidas_ms: Vec<i64>,
    /// As batidas fortes (primeira de cada compasso); estão também em `batidas_ms`.
    pub fortes_ms: Vec<i64>,
    pub manda: QuemManda,
    /// Receita usada para montar, se houver.
    pub receita_id: Option<String>,
    /// `artlist`, `envato`, `hub` ou `null`; e a licença escrita pelo Davi.
    pub origem: Option<String>,
    pub licenca: Option<String>,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum QuemManda {
    Voz,
    #[default]
    Misto,
    Musica,
}
