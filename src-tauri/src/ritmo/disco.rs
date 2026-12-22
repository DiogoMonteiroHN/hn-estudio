//! Listas pequenas guardadas neste computador (receitas, biblioteca de músicas), em JSON na pasta de dados do editor.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use serde::{de::DeserializeOwned, Serialize};
use tauri::Manager;

/// Uma mudança de cada vez: ler, mudar e gravar não se podem cruzar.
static TRANCA: Mutex<()> = Mutex::new(());
pub fn trancar() -> MutexGuard<'static, ()> {
    TRANCA.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn pasta(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("ritmo"))
}

/// A lista guardada, ou uma vazia se ainda não há. Um ficheiro estragado não se deita fora: fica ao lado.
pub fn ler<T: DeserializeOwned + Default>(ficheiro: &Path) -> Result<T, String> {
    let texto = match std::fs::read_to_string(ficheiro) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(T::default()),
        Err(e) => return Err(format!("não consegui ler {}: {e}", ficheiro.display())),
    };
    serde_json::from_str(&texto).or_else(|_| {
        std::fs::rename(ficheiro, ficheiro.with_extension("estragado.json")).map_err(|e| e.to_string())?;
        Ok(T::default())
    })
}

/// Escreve ao lado e só depois troca: fechar a meio não estraga a lista que havia.
pub fn gravar<T: Serialize>(ficheiro: &Path, lista: &T) -> Result<(), String> {
    use std::io::Write;
    let erro = |e: std::io::Error| format!("não consegui guardar {}: {e}", ficheiro.display());
    std::fs::create_dir_all(ficheiro.parent().unwrap_or(Path::new("."))).map_err(erro)?;
    let ao_lado = ficheiro.with_extension("parte");
    {
        let mut a = std::fs::File::create(&ao_lado).map_err(erro)?;
        a.write_all(&serde_json::to_vec_pretty(lista).map_err(|e| e.to_string())?).map_err(erro)?;
        a.sync_all().map_err(erro)?;
    }
    std::fs::rename(&ao_lado, ficheiro).map_err(erro)
}
