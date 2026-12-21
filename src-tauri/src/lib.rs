// F1 · projecto e primeiro corte
pub mod corte;
pub mod projecto;
// F2 · lista de planos e claquete QR
pub mod claquete;
// F4 · capa
pub mod capa;

/// Devolve a versão do editor, para o ecrã confirmar que a parte Rust responde.
#[tauri::command]
fn versao_do_editor() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(claquete::EstadoClaquete::default())
        .plugin(tauri_plugin_dialog::init()) // F1 · escolher brutos
        .invoke_handler(tauri::generate_handler![
            versao_do_editor,
            // F1 · projecto
            projecto::comandos::projecto_novo,
            projecto::comandos::projecto_abrir,
            projecto::comandos::projecto_gravar,
            projecto::comandos::projecto_caminho_por_omissao,
            // F2 · claquete
            claquete::claquete_dados,
            claquete::claquete_falta_filmar,
            claquete::claquete_marcar_take,
            claquete::claquete_desfazer_take,
            claquete::claquete_qr_svg,
            claquete::claquete_telemovel_info,
            claquete::claquete_telemovel_ligar,
            claquete::claquete_telemovel_desligar,
            claquete::claquete_ler_brutos,
            claquete::claquete_arrumar_a_mao,
            // F1 · primeiro corte
            corte::comandos::brutos_importar,
            corte::comandos::ferramentas_estado,
            corte::comandos::ficheiros_existem,
            // F4 · capa
            capa::capa_guardar,
            capa::capa_abrir_pasta,
        ])
        .run(tauri::generate_context!())
        .expect("erro ao arrancar o HN Estúdio");
}
