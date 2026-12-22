//! O que o ecrã pede às várias câmaras.

use std::sync::atomic::AtomicBool;

use tauri::Emitter;

use super::propor::{self, Procurado};
use crate::corte::{copias, pesado};
use crate::projecto::camaras::Gravacao;
use crate::projecto::Projecto;

/// Ouve os brutos e diz quais foram gravados ao mesmo tempo. Evento `camaras-progresso`: de 0 a 1.
#[tauri::command]
pub async fn camaras_procurar(app: tauri::AppHandle, projecto: Projecto) -> Result<Procurado, String> {
    let pasta = copias::pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _vez = pesado::vez("Procurar câmaras da mesma aula", "", pesado::Peso::Normal, None);
        propor::procurar(&projecto, &pasta, &AtomicBool::new(false), &|f| {
            let _ = app.emit("camaras-progresso", f);
        })
    })
    .await
    .map_err(|e| e.to_string())
}

/// O projecto com esta gravação confirmada, ou com o que se mudou nela.
#[tauri::command]
pub fn camaras_confirmar(projecto: Projecto, gravacao: Gravacao) -> Projecto {
    propor::confirmar(&projecto, &gravacao)
}

/// O projecto com mais este ficheiro na gravação, acertado pelo som do microfone se der.
#[tauri::command]
pub async fn camaras_juntar(app: tauri::AppHandle, projecto: Projecto, gravacao: String, bruto: String) -> Result<Projecto, String> {
    let pasta = copias::pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _vez = pesado::vez("Juntar uma câmara à aula", "", pesado::Peso::Normal, None);
        // Sem conseguir ouvir (disco desligado), fica o palpite pela hora, dito como tal.
        propor::juntar(&projecto, &gravacao, &bruto, &|b| propor::ouvir(&pasta, b, &AtomicBool::new(false)).ok().flatten())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// O projecto com cada ficheiro outra vez por si.
#[tauri::command]
pub fn camaras_separar(projecto: Projecto, id: String) -> Projecto {
    propor::separar(&projecto, &id)
}
