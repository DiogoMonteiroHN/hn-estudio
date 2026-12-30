//! A janela por onde se vê o documento: onde está, com que ampliação e com que ajudas ligadas.
//! O ecrã manda e recebe tudo em píxeis de ecrã, a contar do canto de cima à esquerda da tela; aqui passa a pontos do
//! documento e volta.

use craft_geom::{Affine, Point, Vec2};
use serde::Deserialize;
use vectorcraft_engine::ViewInfo;
use vectorcraft_tools::ScreenFrame;

use crate::avisos::Erro;

/// O lado máximo da tela, em píxeis do monitor: um ecrã de 8K cabe.
const LADO_MAX: f64 = 8192.0;

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Vista {
    /// O ponto do documento que está no canto de cima à esquerda.
    pub x: f64,
    pub y: f64,
    /// Píxeis de ecrã por ponto do documento.
    pub zoom: f64,
    /// Rotação da vista, em graus.
    pub rotacao: f64,
    /// Medida da tela em píxeis de ecrã, e quantos píxeis do monitor tem cada um.
    pub largura: f64,
    pub altura: f64,
    pub densidade: f64,
    /// A cor à volta das pranchetas.
    pub fundo: [u8; 3],
    pub contornos: bool,
    pub pranchetas: bool,
    pub guias: bool,
    pub guias_inteligentes: bool,
    pub grelha: bool,
    pub encaixar_na_grelha: bool,
    pub encaixar_no_pixel: bool,
    pub encaixar_no_ponto: bool,
    pub encaixar_no_texto: bool,
    pub previsao_em_pixeis: bool,
    pub caixa: bool,
    pub cantos: bool,
    pub contornos_da_seleccao: bool,
    pub so_a_prancheta: bool,
    pub prancheta: usize,
}

impl Default for Vista {
    fn default() -> Self {
        Self {
            x: 0.0,
            y: 0.0,
            zoom: 1.0,
            rotacao: 0.0,
            largura: 800.0,
            altura: 600.0,
            densidade: 1.0,
            fundo: [0xe9, 0xe9, 0xe9],
            contornos: false,
            pranchetas: true,
            guias: true,
            guias_inteligentes: true,
            grelha: false,
            encaixar_na_grelha: false,
            encaixar_no_pixel: false,
            encaixar_no_ponto: true,
            encaixar_no_texto: false,
            previsao_em_pixeis: false,
            caixa: true,
            cantos: true,
            contornos_da_seleccao: true,
            so_a_prancheta: false,
            prancheta: 0,
        }
    }
}

impl Vista {
    pub fn verificar(self) -> Result<Self, Erro> {
        let finitos = [self.x, self.y, self.zoom, self.rotacao, self.largura, self.altura, self.densidade].iter().all(|v| v.is_finite());
        let (l, a) = (self.largura * self.densidade, self.altura * self.densidade);
        if !finitos || self.zoom <= 0.0 || self.densidade <= 0.0 || !(1.0..=LADO_MAX).contains(&l) || !(1.0..=LADO_MAX).contains(&a) {
            return Err(Erro::novo("pedido_invalido", format!("vista {l}×{a}, zoom {}", self.zoom)));
        }
        Ok(self)
    }

    /// Do documento para píxeis de ecrã.
    pub fn para_ecra(&self) -> Affine {
        Affine::scale(self.zoom) * Affine::rotate(self.rotacao.to_radians()) * Affine::translate(Vec2::new(-self.x, -self.y))
    }

    /// Do documento para píxeis do monitor.
    pub fn para_pixeis(&self) -> Affine {
        Affine::scale(self.densidade) * self.para_ecra()
    }

    pub fn ao_documento(&self, x: f64, y: f64) -> Point {
        self.para_ecra().inverse() * Point::new(x, y)
    }

    pub fn pixeis(&self) -> (u32, u32) {
        ((self.largura * self.densidade).round().max(1.0) as u32, (self.altura * self.densidade).round().max(1.0) as u32)
    }

    pub fn do_motor(&self) -> ViewInfo {
        let origem = self.ao_documento(0.0, 0.0);
        ViewInfo {
            zoom: self.zoom,
            outline: self.contornos,
            show_artboards: self.pranchetas,
            smart_guides: self.guias_inteligentes,
            guides: self.guias,
            snap_to_grid: self.encaixar_na_grelha,
            pixel_preview: self.previsao_em_pixeis,
            show_bbox: self.caixa,
            snap_to_pixel: self.encaixar_no_pixel,
            snap_to_point: self.encaixar_no_ponto,
            snap_to_glyph: self.encaixar_no_texto,
            corner_widgets: self.cantos,
            shape_widgets: self.cantos,
            artboard: self.prancheta,
            screen: Some(ScreenFrame {
                origin: origem,
                right: self.ao_documento(1.0, 0.0) - origem,
                down: self.ao_documento(0.0, 1.0) - origem,
                size: (self.largura, self.altura),
                bars: (0.0, 0.0),
            }),
            ..ViewInfo::default()
        }
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn ida_e_volta_com_a_vista_rodada() {
        let v = Vista { x: 40.0, y: -12.0, zoom: 2.5, rotacao: 30.0, ..Vista::default() };
        let p = v.ao_documento(123.0, 45.0);
        let q = v.para_ecra() * p;
        assert!((q.x - 123.0).abs() < 1e-9 && (q.y - 45.0).abs() < 1e-9);
    }

    #[test]
    fn uma_tela_impossivel_e_recusada() {
        assert!(Vista { largura: 0.0, ..Vista::default() }.verificar().is_err());
        assert!(Vista { zoom: f64::NAN, ..Vista::default() }.verificar().is_err());
        assert!(Vista { largura: 5000.0, densidade: 2.0, ..Vista::default() }.verificar().is_err());
    }
}
