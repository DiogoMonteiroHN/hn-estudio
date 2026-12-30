//! A janela por onde se vêem as folhas: onde está, com que ampliação e com que ajudas ligadas.
//! O ecrã manda e recebe tudo em píxeis de ecrã, a contar do canto de cima à esquerda da tela; aqui passa a pontos da
//! mesa (onde o motor arruma as folhas umas por baixo das outras) e volta.

use designcraft_engine::ViewInfo;
use designcraft_geom::{Affine, Point, Unit, Vec2};
use designcraft_tools::SnapView;
use serde::Deserialize;

use crate::avisos::Erro;

/// O lado máximo da tela, em píxeis do monitor: um ecrã de 8K cabe.
const LADO_MAX: f64 = 8192.0;

/// O que se mostra das folhas.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Modo {
    /// Com margens, guias, molduras e a mesa toda.
    #[default]
    Normal,
    /// Só a folha cortada, como sai.
    Previsao,
    /// A folha com a sangria.
    Sangria,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Vista {
    /// O ponto da mesa que está no canto de cima à esquerda.
    pub x: f64,
    pub y: f64,
    /// Píxeis de ecrã por ponto.
    pub zoom: f64,
    /// Medida da tela em píxeis de ecrã, e quantos píxeis do monitor tem cada um.
    pub largura: f64,
    pub altura: f64,
    pub densidade: f64,
    /// A cor da mesa, à volta das folhas.
    pub fundo: [u8; 3],
    pub modo: Modo,
    pub guias: bool,
    pub molduras: bool,
    pub ligacoes: bool,
    pub ocultos: bool,
    pub linhas_de_base: bool,
    pub grelha: bool,
    pub guias_inteligentes: bool,
    pub encaixar_nas_guias: bool,
    pub encaixar_na_grelha: bool,
    pub guias_trancadas: bool,
}

impl Default for Vista {
    fn default() -> Self {
        Self {
            x: 0.0,
            y: 0.0,
            zoom: 1.0,
            largura: 800.0,
            altura: 600.0,
            densidade: 1.0,
            fundo: [0xe9, 0xe9, 0xe9],
            modo: Modo::Normal,
            guias: true,
            molduras: true,
            ligacoes: false,
            ocultos: false,
            linhas_de_base: false,
            grelha: false,
            guias_inteligentes: true,
            encaixar_nas_guias: true,
            encaixar_na_grelha: false,
            guias_trancadas: false,
        }
    }
}

impl Vista {
    pub fn verificar(self) -> Result<Self, Erro> {
        let finitos = [self.x, self.y, self.zoom, self.largura, self.altura, self.densidade].iter().all(|v| v.is_finite());
        let (l, a) = (self.largura * self.densidade, self.altura * self.densidade);
        if !finitos || self.zoom <= 0.0 || self.densidade <= 0.0 || !(1.0..=LADO_MAX).contains(&l) || !(1.0..=LADO_MAX).contains(&a) {
            return Err(Erro::novo("pedido_invalido", format!("vista {l}×{a}, zoom {}", self.zoom)));
        }
        Ok(self)
    }

    /// Da mesa para píxeis de ecrã.
    pub fn para_ecra(&self) -> Affine {
        Affine::scale(self.zoom) * Affine::translate(Vec2::new(-self.x, -self.y))
    }

    /// Da mesa para píxeis do monitor.
    pub fn para_pixeis(&self) -> Affine {
        Affine::scale(self.densidade) * self.para_ecra()
    }

    pub fn a_mesa(&self, x: f64, y: f64) -> Point {
        Point::new(self.x + x / self.zoom, self.y + y / self.zoom)
    }

    pub fn pixeis(&self) -> (u32, u32) {
        ((self.largura * self.densidade).round().max(1.0) as u32, (self.altura * self.densidade).round().max(1.0) as u32)
    }

    pub fn normal(&self) -> bool {
        self.modo == Modo::Normal
    }

    pub fn do_motor(&self) -> ViewInfo {
        let guias = self.guias && self.normal();
        ViewInfo {
            zoom: self.zoom,
            snap: SnapView {
                show_guides: guias,
                snap_to_guides: self.encaixar_nas_guias,
                snap_to_document_grid: self.encaixar_na_grelha,
                smart_guides: self.guias_inteligentes,
                guides_locked: self.guias_trancadas,
                ..SnapView::FACTORY
            },
            unit: Unit::Millimeters,
            stroke_in_front: false,
        }
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn ida_e_volta() {
        let v = Vista { x: 40.0, y: -12.0, zoom: 2.5, ..Vista::default() };
        let q = v.para_ecra() * v.a_mesa(123.0, 45.0);
        assert!((q.x - 123.0).abs() < 1e-9 && (q.y - 45.0).abs() < 1e-9);
    }

    #[test]
    fn uma_tela_impossivel_e_recusada() {
        assert!(Vista { largura: 0.0, ..Vista::default() }.verificar().is_err());
        assert!(Vista { zoom: f64::NAN, ..Vista::default() }.verificar().is_err());
        assert!(Vista { largura: 5000.0, densidade: 2.0, ..Vista::default() }.verificar().is_err());
    }
}
