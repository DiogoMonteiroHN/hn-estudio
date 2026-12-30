//! Motor da Foto: um processo à parte, que o editor lança e com que fala por stdin/stdout. A conversa está em
//! `motor-comum/protocolo.rs`, que é a mesma do Vetor.

mod avisos;
mod estado;
mod motor;
mod permitidos;
#[path = "../../motor-comum/protocolo.rs"]
mod protocolo;

use std::path::PathBuf;

use motor::Motor;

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
    protocolo::correr(&mut Motor::novo(fontes.as_deref()));
}
