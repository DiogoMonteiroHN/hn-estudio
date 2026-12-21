/// Devolve a versão do editor, para o ecrã confirmar que a parte Rust responde.
#[tauri::command]
fn versao_do_editor() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![versao_do_editor])
        .run(tauri::generate_context!())
        .expect("erro ao arrancar o HN Estúdio");
}
