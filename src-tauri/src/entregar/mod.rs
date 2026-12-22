//! Ecrã Entregar (F4): deixar o ecrã mostrar o vídeo exportado e a capa.
//!
//! O protocolo asset só abre a pasta das cópias leves (`tauri.conf.json`). O vídeo final fica onde o Davi o gravou,
//! por isso autoriza-se aqui, ficheiro a ficheiro e só enquanto a app está aberta: nunca uma pasta inteira.

use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::Manager;

#[derive(Debug, Serialize, PartialEq)]
pub struct FicheiroPronto {
    pub caminho: String,
    pub tamanho_bytes: u64,
}

/// Só vídeos MP4 e imagens PNG que existam: é o que o editor exporta.
fn conferir(caminho: &str) -> Result<FicheiroPronto, String> {
    let c = PathBuf::from(caminho);
    let extensao = c.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase);
    if !matches!(extensao.as_deref(), Some("mp4" | "png")) {
        return Err("só se mostram aqui vídeos MP4 e capas PNG".into());
    }
    let m = std::fs::metadata(&c).ok().filter(|m| m.is_file()).ok_or_else(|| format!("já não encontro {}", c.display()))?;
    Ok(FicheiroPronto { caminho: caminho.to_string(), tamanho_bytes: m.len() })
}

/// Confirma que o ficheiro existe e deixa o ecrã abri-lo (`convertFileSrc`).
#[tauri::command]
pub fn entregar_ver(app: tauri::AppHandle, caminho: String) -> Result<FicheiroPronto, String> {
    let f = conferir(&caminho)?;
    app.asset_protocol_scope().allow_file(Path::new(&f.caminho)).map_err(|e| e.to_string())?;
    Ok(f)
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn so_videos_e_capas_que_existam() {
        let pasta = std::env::temp_dir().join(format!("hn-entregar-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let ficheiro = |n: &str| {
            let c = pasta.join(n);
            std::fs::write(&c, b"12345").unwrap();
            c.display().to_string()
        };
        assert_eq!(conferir(&ficheiro("final.MP4")).unwrap().tamanho_bytes, 5);
        assert!(conferir(&ficheiro("capa-v1.png")).is_ok());
        assert!(conferir(&ficheiro("projecto.hnestudio")).is_err());
        assert!(conferir(&pasta.join("nada.mp4").display().to_string()).unwrap_err().contains("já não encontro"));
        std::fs::create_dir(pasta.join("pasta.mp4")).unwrap();
        assert!(conferir(&pasta.join("pasta.mp4").display().to_string()).is_err());
        std::fs::remove_dir_all(pasta).unwrap();
    }
}
