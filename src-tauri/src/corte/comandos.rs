//! Comandos do Tauri do primeiro corte (chamados pelo ecrã com `invoke`).

use serde::Serialize;

use super::{ferramentas, importar};

/// Importa os ficheiros escolhidos. Corre fora da linha do ecrã (o ffprobe pode demorar em discos lentos).
#[tauri::command]
pub async fn brutos_importar(caminhos: Vec<String>) -> Result<Vec<importar::Importado>, String> {
    tauri::async_runtime::spawn_blocking(move || importar::importar(&caminhos))
        .await
        .map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct EstadoFerramentas {
    pub ffmpeg: Result<String, String>,
    pub ffprobe: Result<String, String>,
}

/// Confirma que o ffmpeg e o ffprobe estão instalados com o editor (diagnóstico no ecrã).
#[tauri::command]
pub async fn ferramentas_estado() -> EstadoFerramentas {
    tauri::async_runtime::spawn_blocking(|| EstadoFerramentas {
        ffmpeg: ferramentas::versao("ffmpeg"),
        ffprobe: ferramentas::versao("ffprobe"),
    })
    .await
    .unwrap_or_else(|e| EstadoFerramentas { ffmpeg: Err(e.to_string()), ffprobe: Err(e.to_string()) })
}

/// Para cada caminho, se o ficheiro existe agora (ex.: avisar que o disco externo não está ligado).
#[tauri::command]
pub fn ficheiros_existem(caminhos: Vec<String>) -> Vec<bool> {
    caminhos.iter().map(|c| std::path::Path::new(c).is_file()).collect()
}
