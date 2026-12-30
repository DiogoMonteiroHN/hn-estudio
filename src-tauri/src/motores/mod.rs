//! O que é comum aos módulos que têm um motor à parte (a Foto e o Vetor): o processo que se lança e vigia, a pasta dos
//! trabalhos e os erros.

mod processo;
pub mod trabalhos;

use serde::Serialize;
use serde_json::Value;

pub use processo::Motor;

/// Um erro que o ecrã diz na língua de quem está a usar: o código escolhe a frase, o detalhe é o que o sistema disse.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Erro {
    pub codigo: String,
    pub detalhe: String,
}

impl Erro {
    pub fn novo(codigo: &str, detalhe: impl std::fmt::Display) -> Self {
        Self { codigo: codigo.into(), detalhe: detalhe.to_string() }
    }
}

impl From<std::io::Error> for Erro {
    fn from(e: std::io::Error) -> Self {
        use std::io::ErrorKind as K;
        let codigo = match e.kind() {
            K::NotFound => "ficheiro_nao_encontrado",
            K::PermissionDenied => "sem_permissao",
            K::StorageFull => "disco_cheio",
            _ => "outro",
        };
        Self::novo(codigo, e)
    }
}

pub type Resultado<T> = Result<T, Erro>;

/// Fora do fio da janela: um pedido pode demorar segundos (abrir um PSD ou um PDF grande).
pub async fn a_parte<T: Send + 'static>(f: impl FnOnce() -> Resultado<T> + Send + 'static) -> Resultado<T> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| Erro::novo("outro", e))?
}

/// O ecrã só manda ao motor os pedidos desta lista.
pub fn conferir(pedido: &Value, lista: &[&str]) -> Resultado<()> {
    match pedido["pedido"].as_str() {
        Some(p) if lista.contains(&p) => Ok(()),
        p => Err(Erro::novo("pedido_invalido", p.unwrap_or("—"))),
    }
}
