//! Quanto custa ver um bruto: a conta antes (estimativa) e depois (o que a API diz que gastou). Em dólares, como a
//! Anthropic cobra.

use anthropic::types::beta::messages::BetaUsage;
use serde::{Deserialize, Serialize};

/// Dólares por milhão de unidades de texto: (entrada, saída). Tabela da Anthropic lida a 22/12/2026.
fn precos(modelo: &str) -> (f64, f64) {
    match modelo {
        m if m.starts_with("claude-opus-5-5") || m.starts_with("claude-opus-5-6") => (4.0, 20.0),
        m if m.starts_with("claude-sonnet-5") => (2.0, 10.0),
        // Quando o pedido passa para outro modelo da mesma família (recusa), o preço é este.
        _ => (5.0, 25.0),
    }
}

/// Unidades que uma imagem gasta (quadrados de 28 pontos).
pub fn da_imagem(largura: u32, altura: u32) -> u64 {
    u64::from(largura.div_ceil(28)) * u64::from(altura.div_ceil(28))
}

/// Instruções e formato da resposta, em cada pedido.
const FIXO_POR_PEDIDO: u64 = 3100;
/// Texto que acompanha cada imagem.
const TEXTO_POR_IMAGEM: u64 = 25;
/// O que se escreve por plano, e o que o modelo pensa por pedido. ⚠️ Por acertar com o primeiro bruto pago.
const SAIDA_POR_PLANO: u64 = 220;
const PENSAR_POR_PEDIDO: u64 = 1200;

/// Estimativa, em dólares. `letras` é o texto ouvido nos planos por ver.
pub fn estimar(planos: usize, imagens: usize, por_imagem: u64, letras: usize) -> f64 {
    if planos == 0 {
        return 0.0;
    }
    let pedidos = planos.div_ceil(super::ver::POR_PEDIDO) as u64;
    let entrada = pedidos * FIXO_POR_PEDIDO + imagens as u64 * (por_imagem + TEXTO_POR_IMAGEM) + letras as u64 / 3;
    let saida = planos as u64 * SAIDA_POR_PLANO + pedidos * PENSAR_POR_PEDIDO;
    let (e, s) = precos(crate::corte::claude::MODELO);
    (entrada as f64 * e + saida as f64 * s) / 1e6
}

/// Estimativa de um pedido só de texto: `letras` que se mandam e quantos pedaços há a arrumar. Acertada com o primeiro pedido
/// a sério (22/12/2026: 3846 de entrada, 1368 de saída, 0,043 $), com folga para cima.
pub fn estimar_texto(letras: usize, pedacos: usize) -> f64 {
    let (e, s) = precos(crate::corte::claude::MODELO);
    ((FIXO_POR_PEDIDO + 300 + letras as u64 / 3) as f64 * e + (1100 + pedacos as u64 * 30) as f64 * s) / 1e6
}

/// Estimativa de ver de perto os planos escolhidos (`conferir`): `reservas` são as imagens a mais em cada pedido. ⚠️ Por acertar com a
/// primeira montagem paga.
pub fn estimar_conferencia(pedidos: usize, imagens: usize, reservas: usize, por_imagem: u64) -> f64 {
    let (e, s) = precos(crate::corte::claude::MODELO);
    let entrada = pedidos as u64 * 2600 + (imagens + pedidos * reservas) as u64 * (por_imagem + TEXTO_POR_IMAGEM);
    let saida = pedidos as u64 * PENSAR_POR_PEDIDO + imagens as u64 * 20;
    (entrada as f64 * e + saida as f64 * s) / 1e6
}

/// Estimativa de ver o vídeo acabado (`acabado`): uns poucos planos, com três imagens cada. ⚠️ Por acertar com o primeiro vídeo pago.
pub fn estimar_acabado(imagens: usize, planos: usize, por_imagem: u64) -> f64 {
    let (e, s) = precos(crate::corte::claude::MODELO);
    let entrada = 2600 + imagens as u64 * (por_imagem + TEXTO_POR_IMAGEM);
    let saida = PENSAR_POR_PEDIDO + planos as u64 * 70;
    (entrada as f64 * e + saida as f64 * s) / 1e6
}

/// Estimativa da vista de olhos a todos os brutos (`perceber`), com o que se ouve neles. ⚠️ Por acertar com a primeira paga.
pub fn estimar_perceber(imagens: usize, por_imagem: u64, ficheiros: usize) -> f64 {
    let (e, s) = precos(crate::corte::claude::MODELO);
    let entrada = 3200 + imagens as u64 * por_imagem + ficheiros as u64 * 120;
    let saida = PENSAR_POR_PEDIDO + 250 + ficheiros as u64 * 25;
    (entrada as f64 * e + saida as f64 * s) / 1e6
}

/// Estimativa de ler o texto de um bruto (repetições, ortografia e legendas), por partes se for comprido. Acertada com o primeiro
/// pedido a sério: 74 s de fala, 3739 de entrada, 1525 de saída, 0,045 $.
pub fn estimar_leitura(palavras: usize) -> f64 {
    if palavras == 0 {
        return 0.0;
    }
    let (e, s) = precos(crate::corte::claude::MODELO);
    let partes = palavras.div_ceil(crate::corte::bocados::PALAVRAS_NO_MAXIMO) as f64;
    ((partes * 2000.0 + palavras as f64 * 10.0) * e + (partes * 900.0 + palavras as f64 * 3.5) * s) / 1e6
}

/// Ler o texto de uma aula na forma compacta (`corte/compacto.rs`). ⚠️ Por acertar com a primeira aula paga.
pub fn estimar_leitura_compacta(palavras: usize) -> f64 {
    let (e, s) = precos(crate::corte::claude::MODELO);
    let partes = palavras.div_ceil(crate::corte::compacto::PALAVRAS_POR_PARTE) as f64;
    ((partes * 2200.0 + palavras as f64 * 2.2) * e + partes * 2000.0 * s) / 1e6
}

/// Transcrever, pelo preço do primeiro pedido a sério: 73,8 s por 0,0045 $.
pub fn transcrever(duracao_ms: i64) -> f64 {
    duracao_ms as f64 / 1000.0 * 0.0045 / 73.8
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Gasto {
    pub entrada: u64,
    pub saida: u64,
    pub dolares: f64,
}

impl Gasto {
    pub fn juntar(&mut self, modelo: &str, u: &BetaUsage) {
        let n = |x: Option<i64>| x.unwrap_or(0).max(0) as u64;
        let (pe, ps) = precos(modelo);
        let (escrita, lida) = (n(u.cache_creation_input_tokens), n(u.cache_read_input_tokens));
        let (entrada, saida) = (u.input_tokens.max(0) as u64, u.output_tokens.max(0) as u64);
        self.entrada += entrada + escrita + lida;
        self.saida += saida;
        self.dolares += ((entrada as f64 + escrita as f64 * 1.25 + lida as f64 * 0.1) * pe + saida as f64 * ps) / 1e6;
    }

    pub fn mais(&mut self, g: &Gasto) {
        self.entrada += g.entrada;
        self.saida += g.saida;
        self.dolares += g.dolares;
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn contas_do_preco() {
        // 784×441 = 28 × 16 quadrados, deitada ou ao alto.
        assert_eq!((da_imagem(784, 441), da_imagem(441, 784)), (448, 448));
        let u: BetaUsage = serde_json::from_str(r#"{"input_tokens":1000000,"output_tokens":100000}"#).unwrap();
        let mut g = Gasto::default();
        g.juntar(crate::corte::claude::MODELO, &u);
        assert!((g.dolares - 6.0).abs() < 1e-9, "{g:?}");
        assert_eq!(estimar(0, 0, 448, 0), 0.0);
        // O primeiro texto a sério: ~180 palavras em 74 s, 0,045 $.
        assert!((0.04..0.055).contains(&estimar_leitura(180)), "{}", estimar_leitura(180));
        // Um minuto com 8 planos de 2 imagens: alguns cêntimos.
        let e = estimar(8, 16, 448, 600);
        assert!((0.05..0.15).contains(&e), "{e}");
    }
}
