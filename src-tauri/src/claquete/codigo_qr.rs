//! O que vai escrito no QR da claquete e como se desenha.
//!
//! Formato: `HNE1|<peça>|<cena>|<plano>|<take>` — curto para o QR ficar com quadrados grandes
//! e ler-se bem mesmo filmado de longe ou em log (imagem lavada).

use qrcode::render::svg;
use qrcode::{EcLevel, QrCode};
use serde::{Deserialize, Serialize};

const PREFIXO: &str = "HNE1";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct RefClaquete {
    pub peca_id: String,
    pub cena: u32,
    pub plano: u32,
    pub take: u32,
}

impl RefClaquete {
    pub fn texto(&self) -> String {
        format!("{PREFIXO}|{}|{}|{}|{}", self.peca_id, self.cena, self.plano, self.take)
    }

    /// Lê o texto de um QR. Devolve None se não for uma claquete do HN Estúdio.
    pub fn ler(texto: &str) -> Option<RefClaquete> {
        let partes: Vec<&str> = texto.trim().split('|').collect();
        if partes.len() != 5 || partes[0] != PREFIXO || partes[1].is_empty() {
            return None;
        }
        Some(RefClaquete {
            peca_id: partes[1].to_string(),
            cena: partes[2].parse().ok()?,
            plano: partes[3].parse().ok()?,
            take: partes[4].parse().ok()?,
        })
    }
}

/// Desenha um texto como QR em SVG (preto sobre branco, com margem), para o ecrã do PC e do telemóvel.
pub fn svg_de(texto: &str) -> Result<String, String> {
    // Nível M: aguenta ~15 % do QR tapado ou queimado sem deixar os quadrados demasiado pequenos.
    let codigo = QrCode::with_error_correction_level(texto.as_bytes(), EcLevel::M).map_err(|e| e.to_string())?;
    Ok(codigo
        .render::<svg::Color>()
        .min_dimensions(240, 240)
        .quiet_zone(true)
        .dark_color(svg::Color("#000000"))
        .light_color(svg::Color("#ffffff"))
        .build())
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn ida_e_volta() {
        let r = RefClaquete { peca_id: "6f1c0a2e-1111-4222-8333-944455556666".into(), cena: 4, plano: 1, take: 12 };
        assert_eq!(RefClaquete::ler(&r.texto()), Some(r));
    }

    #[test]
    fn recusa_textos_de_fora() {
        assert_eq!(RefClaquete::ler("https://exemplo.pt"), None);
        assert_eq!(RefClaquete::ler("HNE1||1|1|1"), None);
        assert_eq!(RefClaquete::ler("HNE1|p|x|1|1"), None);
        assert_eq!(RefClaquete::ler("HNE2|p|1|1|1"), None);
    }

    #[test]
    fn svg_tem_desenho() {
        let s = svg_de("HNE1|p|1|1|1").unwrap();
        assert!(s.contains("<svg") && s.contains("#000000"));
    }
}
