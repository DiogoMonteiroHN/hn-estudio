//! Imagem profissional (frente «imagem»): cor avançada, luz e efeitos por clip. Vive à parte do `AjusteDeCor` do clip,
//! que continua a ser o ajuste simples e se aplica antes. A frente «imagem» acrescenta aqui os campos de que precisar.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Imagem {
    pub clips: Vec<ImagemDoClip>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct ImagemDoClip {
    pub clip_id: String,
    pub rodas: Option<Rodas>,
    /// Pontos (entrada, saída) de 0 a 1, por ordem: todos os canais, R, G, B. Vazio = recta.
    pub curvas: [Vec<[f64; 2]>; 4],
    pub nitidez: f64,
    pub cantos: f64,
    pub grao: f64,
    pub camadas: Vec<Camada>,
}

/// Sombras, meios-tons e luzes: R, G, B e brilho, de −1 a 1; 0 não muda.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Rodas {
    pub sombras: [f64; 4],
    pub meios: [f64; 4],
    pub luzes: [f64; 4],
}

/// Efeito por cima do clip.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Camada {
    pub id: String,
    /// `brilho`, `nome`, `zoom`, `po` ou `flash`.
    pub tipo: String,
    pub ligada: bool,
    pub texto: String,
    /// `normal`, `ecra`, `sobrepor` ou `somar`.
    pub mistura: String,
    /// Segue o `foco` do plano visto.
    pub segue: bool,
    pub chaves: Vec<Chave>,
}

/// Keyframe: valor de uma propriedade num instante do clip.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Chave {
    /// `x`, `y`, `escala`, `rotacao` ou `opacidade`.
    pub propriedade: String,
    pub tempo_ms: i64,
    pub valor: f64,
    /// Curva até à chave seguinte (cubic-bezier); `null` = linear.
    pub curva: Option<[f64; 4]>,
}
