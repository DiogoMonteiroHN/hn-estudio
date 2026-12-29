//! Motor da Foto: um processo à parte, que o editor lança e com que fala por stdin/stdout.
//!
//! Porquê à parte: o motor de imagem é código de terceiros. Se rebentar com um ficheiro estragado, cai este processo e
//! não o editor; e as dependências dele não entram nas do vídeo.
//!
//! Pedidos: uma linha de JSON cada, `{"n":7,"pedido":"tela",…}`.
//! Respostas: 4 bytes (tamanho do JSON) + 4 bytes (tamanho dos dados), little-endian, depois o JSON e os dados.
//! O JSON é `{"n":7,"ok":{…}}` ou `{"n":7,"erro":{"codigo":"…","detalhe":"…"}}`.
//! Uma tela vai nos dados em RGBA de 8 bits, sem compressão.

mod avisos;
mod estado;
mod motor;
mod permitidos;

use std::io::{BufRead, Write};
use std::path::PathBuf;

use serde_json::{Value, json};

use motor::{Motor, Resposta};

fn escrever(saida: &mut impl Write, cabeca: &Value, dados: &[u8]) -> std::io::Result<()> {
    let cabeca = cabeca.to_string();
    saida.write_all(&(cabeca.len() as u32).to_le_bytes())?;
    saida.write_all(&(dados.len() as u32).to_le_bytes())?;
    saida.write_all(cabeca.as_bytes())?;
    saida.write_all(dados)?;
    saida.flush()
}

fn main() {
    let mut fontes: Option<PathBuf> = None;
    let mut argumentos = std::env::args_os().skip(1);
    while let Some(a) = argumentos.next() {
        match a.to_str() {
            Some("--fontes") => fontes = argumentos.next().map(PathBuf::from),
            // Para quem mexe no código: a lista dos comandos do motor e do que cada um recebe.
            Some("--comandos") => {
                for c in photocraft_engine::command_specs() {
                    println!("{}\t{}", c.id, c.params);
                }
                return;
            }
            _ => {}
        }
    }
    let mut motor = Motor::novo(fontes.as_deref());
    // Só o fio principal escreve no stdout; o motor não o usa.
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
