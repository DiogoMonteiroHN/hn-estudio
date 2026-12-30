//! Motor da Página: um processo à parte, que o editor lança e com que fala por stdin/stdout (`motor-comum/protocolo.rs`).

mod avisos;
mod cursor;
mod estado;
mod ficheiros;
mod guias;
mod motor;
#[path = "../../motor-comum/protocolo.rs"]
mod protocolo;
mod verificar;
mod vista;

use std::path::PathBuf;

fn main() {
    let mut fontes: Option<PathBuf> = None;
    let mut argumentos = std::env::args_os().skip(1);
    while let Some(a) = argumentos.next() {
        match a.to_str() {
            Some("--fontes") => fontes = argumentos.next().map(PathBuf::from),
            // Para quem mexe no código: os comandos e as ferramentas do motor, em JSON.
            Some("--catalogo") => {
                println!("{}", motor::catalogo());
                return;
            }
            _ => {}
        }
    }
    protocolo::correr(&mut motor::Motor::novo(fontes.as_deref()));
}
