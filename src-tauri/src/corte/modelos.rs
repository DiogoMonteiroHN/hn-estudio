//! Modelos do whisper.cpp: não vão no instalador (466 MB a 1,5 GB); descarregam-se na primeira vez para
//! `<dados da aplicação>/modelos/` a partir do repositório oficial no Hugging Face (`ggerganov/whisper.cpp`, MIT).

use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{Emitter, Manager};

#[derive(Debug, Clone, Copy, Serialize, serde::Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Modelo {
    Small,
    Medium,
}

impl Modelo {
    pub fn ficheiro(self) -> &'static str {
        match self {
            Modelo::Small => "ggml-small.bin",
            Modelo::Medium => "ggml-medium.bin",
        }
    }
    /// Tamanho aproximado (bytes), só para mostrar antes de descarregar. A descarga confere com o tamanho que o
    /// servidor anuncia, não com este número.
    pub fn tamanho(self) -> u64 {
        match self {
            Modelo::Small => 487_601_967,
            Modelo::Medium => 1_533_763_059,
        }
    }
    pub fn url(self) -> String {
        format!("https://huggingface.co/ggerganov/whisper.cpp/resolve/main/{}", self.ficheiro())
    }
}

pub fn pasta(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("modelos"))
}

pub fn caminho(app: &tauri::AppHandle, m: Modelo) -> Result<PathBuf, String> {
    Ok(pasta(app)?.join(m.ficheiro()))
}

/// O ficheiro final só existe depois de uma descarga inteira (ver `descarregar`).
pub fn presente(c: &Path, _m: Modelo) -> bool {
    std::fs::metadata(c).map(|x| x.len() > 100_000_000).unwrap_or(false)
}

#[derive(Serialize, Clone)]
pub struct ProgressoDescarga {
    pub modelo: Modelo,
    pub bytes: u64,
    pub total: u64,
}

/// Descarrega para `.parcial` e só no fim troca de nome (um modelo a meio nunca é usado).
pub async fn descarregar(app: &tauri::AppHandle, m: Modelo) -> Result<PathBuf, String> {
    let destino = caminho(app, m)?;
    if presente(&destino, m) {
        return Ok(destino);
    }
    std::fs::create_dir_all(destino.parent().unwrap()).map_err(|e| e.to_string())?;
    let parcial = destino.with_extension("parcial");
    let mut r = reqwest::get(m.url()).await.map_err(|e| format!("não consegui descarregar o modelo: {e}"))?;
    if !r.status().is_success() {
        return Err(format!("o servidor do modelo respondeu {}", r.status()));
    }
    let total = r.content_length().unwrap_or(m.tamanho());
    let mut f = std::fs::File::create(&parcial).map_err(|e| e.to_string())?;
    let mut bytes = 0u64;
    let mut ultimo_aviso = 0u64;
    while let Some(pedaco) = r.chunk().await.map_err(|e| format!("a descarga do modelo parou: {e}"))? {
        std::io::Write::write_all(&mut f, &pedaco).map_err(|e| e.to_string())?;
        bytes += pedaco.len() as u64;
        if bytes - ultimo_aviso > 4 * 1024 * 1024 || bytes == total {
            ultimo_aviso = bytes;
            let _ = app.emit("modelo-progresso", ProgressoDescarga { modelo: m, bytes, total });
        }
    }
    drop(f);
    if bytes != total {
        let _ = std::fs::remove_file(&parcial);
        return Err(format!("o modelo veio incompleto ({bytes} de {total} bytes); tenta outra vez"));
    }
    std::fs::rename(&parcial, &destino).map_err(|e| e.to_string())?;
    Ok(destino)
}
