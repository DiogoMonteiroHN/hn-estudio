//! Como o editor fala com os motores que correm à parte (a Foto e o Vetor). Cada motor inclui este ficheiro com
//! `#[path]`: não é um pacote, para as dependências de um não mexerem nas do outro.
//!
//! Porquê à parte: os motores são código de terceiros. Se um rebentar com um ficheiro estragado, cai esse processo e
//! não o editor.
//!
//! Pedidos: uma linha de JSON cada, `{"n":7,"pedido":"tela",…}`.
//! Respostas: 4 bytes (tamanho do JSON) + 4 bytes (tamanho dos dados), little-endian, depois o JSON e os dados.
//! O JSON é `{"n":7,"ok":{…}}` ou `{"n":7,"erro":{"codigo":"…","detalhe":"…"}}`.
//! Uma tela vai nos dados em RGBA de 8 bits, sem compressão.

use std::io::{BufRead, Write};

use serde::Serialize;
use serde_json::{Value, json};

/// Um erro com um código, que o ecrã diz na língua de quem está a usar, e o texto original.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Erro {
    pub codigo: &'static str,
    pub detalhe: String,
}

impl Erro {
    pub fn novo(codigo: &'static str, detalhe: impl Into<String>) -> Self {
        Self { codigo, detalhe: detalhe.into() }
    }
}

/// O erro do sistema, pelo número: é igual em todas as línguas do Windows; a frase não.
pub fn codigo_do_sistema(detalhe: &str) -> Option<&'static str> {
    let t = detalhe.to_lowercase();
    // Lê-se inteiro: o 32 não é um 3.
    let numero = t.split_once("os error ").map(|(_, r)| r.chars().take_while(char::is_ascii_digit).collect::<String>());
    match numero.as_deref() {
        Some("28" | "112") => Some("disco_cheio"),
        Some("5" | "13" | "32" | "33") => Some("sem_permissao"),
        Some("2" | "3") => Some("ficheiro_nao_encontrado"),
        _ => None,
    }
}

pub struct Resposta {
    pub valor: Value,
    pub dados: Vec<u8>,
}

pub type Feito = Result<Resposta, Erro>;

pub fn so(valor: Value) -> Feito {
    Ok(Resposta { valor, dados: Vec::new() })
}

pub trait Atende {
    fn responder(&mut self, pedido: &Value) -> Feito;
    /// O editor fechou ou caiu: última ocasião para gravar.
    fn ultima_vontade(&mut self);
}

fn escrever(saida: &mut impl Write, cabeca: &Value, dados: &[u8]) -> std::io::Result<()> {
    let cabeca = cabeca.to_string();
    saida.write_all(&(cabeca.len() as u32).to_le_bytes())?;
    saida.write_all(&(dados.len() as u32).to_le_bytes())?;
    saida.write_all(cabeca.as_bytes())?;
    saida.write_all(dados)?;
    saida.flush()
}

/// Atende até o editor fechar a ligação.
pub fn correr(motor: &mut impl Atende) {
    // Só o fio principal escreve no stdout; os motores não o usam.
    let mut saida = std::io::stdout().lock();
    for linha in std::io::stdin().lock().lines() {
        let Ok(linha) = linha else { break };
        if linha.trim().is_empty() {
            continue;
        }
        let pedido: Value = match serde_json::from_str(&linha) {
            Ok(v) => v,
            Err(e) => {
                let _ = escrever(&mut saida, &json!({"n": null, "erro": {"codigo": "pedido_invalido", "detalhe": e.to_string()}}), &[]);
                continue;
            }
        };
        let n = pedido["n"].clone();
        let feito = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| motor.responder(&pedido)));
        let escrita = match feito {
            Ok(Ok(Resposta { valor, dados })) => escrever(&mut saida, &json!({"n": n, "ok": valor}), &dados),
            Ok(Err(e)) => escrever(&mut saida, &json!({"n": n, "erro": e}), &[]),
            Err(_) => {
                // Depois de um pânico não se sabe em que estado ficou o documento: sai, e o editor volta a abrir a
                // última gravação automática.
                let _ = escrever(&mut saida, &json!({"n": n, "erro": {"codigo": "motor_parou", "detalhe": ""}}), &[]);
                std::process::exit(3);
            }
        };
        if escrita.is_err() {
            break; // o editor fechou
        }
    }
    motor.ultima_vontade();
}
