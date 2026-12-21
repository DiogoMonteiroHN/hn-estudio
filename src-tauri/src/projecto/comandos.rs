//! Comandos do Tauri para o projecto (chamados pelo ecrã com `invoke`).

use std::path::PathBuf;

use tauri::Manager;

use super::{abrir, gravar, novo, Destino, Projecto, EXTENSAO};

/// Projecto novo, ainda não gravado.
#[tauri::command]
pub fn projecto_novo(titulo: String, destino: Option<Destino>) -> Projecto {
    novo(&titulo, destino)
}

#[tauri::command]
pub fn projecto_abrir(caminho: String) -> Result<Projecto, String> {
    abrir(&PathBuf::from(caminho)).map_err(|e| e.to_string())
}

/// Grava (autosave). Devolve o projecto com a revisão nova; o ecrã passa a usar esse.
#[tauri::command]
pub fn projecto_gravar(caminho: String, projecto: Projecto) -> Result<Projecto, String> {
    gravar(&PathBuf::from(caminho), &projecto).map_err(|e| e.to_string())
}

/// Caminho por omissão para um projecto novo: `Documentos/HN Estúdio/Projectos/<id>.hnestudio`.
#[tauri::command]
pub fn projecto_caminho_por_omissao(app: tauri::AppHandle, id: String) -> Result<String, String> {
    let documentos = app.path().document_dir().map_err(|e| e.to_string())?;
    let caminho = documentos.join("HN Estúdio").join("Projectos").join(format!("{id}.{EXTENSAO}"));
    Ok(caminho.to_string_lossy().into_owned())
}
