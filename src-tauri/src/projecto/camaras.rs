//! Várias câmaras da mesma aula (`docs/aulas-longas.md`). O contrato está em `docs/projecto.md`, «gravacoes».
//!
//! Os planos da linha do tempo ficam presos ao SOM: `Clip::bruto_id` é o ficheiro do microfone escolhido, e `Clip::camara`
//! diz só que imagem se vê. Por isso cortes, legendas, capítulos e som não sabem que há câmaras, e trocar de câmara nunca
//! muda o som nem o tempo.

use serde::{Deserialize, Serialize};

use super::AjusteDeCor;

/// Uma aula gravada ao mesmo tempo por várias câmaras (ou por um gravador à parte).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Gravacao {
    pub id: String,
    /// Falso = só proposto: até alguém confirmar, cada bruto continua por si.
    pub confirmada: bool,
    /// Alguém disse que não são da mesma aula: não se volta a propor.
    pub recusada: bool,
    pub camaras: Vec<Camara>,
    /// `Camara::id` da que dá o som, do princípio ao fim.
    pub som: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Camara {
    pub id: String,
    /// «Cara», «Mãos», «Quadro», «Gravador»… escolhido por quem monta.
    pub nome: String,
    /// Acerto de cor desta câmara, para ficar igual às outras. Um plano com cor posta à mão fica com a dele.
    pub cor: Option<AjusteDeCor>,
    /// Por ordem. Uma câmara que parou e recomeçou tem mais do que um.
    pub ficheiros: Vec<Ficheiro>,
}

/// Onde um ficheiro cai no tempo da aula: `tempo da aula = inicio_ms + ms do ficheiro × relogio`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Ficheiro {
    pub bruto_id: String,
    pub inicio_ms: f64,
    /// 1 = o relógio anda igual ao do som. As câmaras desviam-se uns milésimos por segundo umas das outras.
    pub relogio: f64,
    /// `som` (medido), `hora` (palpite pela hora do ficheiro), `mao` ou vazio (não se sabe: não se usa).
    pub acerto: String,
    /// O que alguém tem de saber ou confirmar neste acerto.
    pub aviso: Option<String>,
}

impl Default for Ficheiro {
    fn default() -> Self {
        Ficheiro { bruto_id: String::new(), inicio_ms: 0.0, relogio: 1.0, acerto: String::new(), aviso: None }
    }
}

impl Ficheiro {
    pub fn serve(&self) -> bool {
        !self.acerto.is_empty() && self.inicio_ms.is_finite() && self.relogio.is_finite() && (self.relogio - 1.0).abs() < 0.01
    }
    pub fn na_aula(&self, ms: f64) -> f64 {
        self.inicio_ms + ms * self.relogio
    }
    pub fn no_ficheiro(&self, aula_ms: f64) -> f64 {
        (aula_ms - self.inicio_ms) / self.relogio
    }
}
