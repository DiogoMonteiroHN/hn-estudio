// Sem consola extra no Windows em versão final.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    hn_estudio_lib::run()
}
