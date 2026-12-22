// Sem consola extra no Windows em versão final.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Camadas: a análise de um plano corre noutro processo deste mesmo programa (`camadas/analisar.rs`).
    let mut args = std::env::args().skip(1);
    if args.next().as_deref() == Some("--camadas") {
        std::process::exit(hn_estudio_lib::camadas::analisar::processo(&args.next().unwrap_or_default()));
    }
    hn_estudio_lib::run()
}
