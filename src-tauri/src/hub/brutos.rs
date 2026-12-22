//! As cópias comprimidas dos brutos (F2, `corte::arquivo`) entre o computador e `Brutos/`, na pasta da peça.
//!
//! O nome da cópia é o mesmo em qualquer computador: se já lá está um ficheiro com esse nome e tamanho, não sobe
//! outra vez. Uma descarga só fica com o nome final depois de completa e com o tamanho certo.

use std::path::{Path, PathBuf};
use std::time::Duration;

use futures_util::StreamExt;
use tauri::Emitter;
use tokio::io::AsyncWriteExt;

use super::cliente::{sem_resposta, ClienteDoHub};
use super::config::PASTA_DOS_BRUTOS;
use super::drive::{self, ProgressoDaSubida, TipoDeFicheiro};
use super::guardado::{listar, subpasta};

fn nome_valido(nome: &str) -> Result<&str, String> {
    let mau = nome.is_empty() || nome.starts_with('.') || nome.contains(['/', '\\', ':']) || nome.chars().any(|c| c.is_control());
    if mau { Err("Nome da cópia inválido.".into()) } else { Ok(nome) }
}

/// Sobe a cópia de um bruto e devolve o id dela no Drive (o que já lá está, se for a mesma).
pub async fn subir_copia(
    hub: &ClienteDoHub,
    app: Option<&tauri::AppHandle>,
    subida_id: &str,
    peca_id: &str,
    caminho: &Path,
    nome: &str,
) -> Result<String, String> {
    nome_valido(nome)?;
    let tamanho = tokio::fs::metadata(caminho)
        .await
        .map_err(|e| format!("Não consegui ler a cópia {}: {e}", caminho.display()))?
        .len();
    let pasta = drive::garantir_pasta(hub, peca_id).await?;
    if let Some(sub) = subpasta(hub, &pasta.id, PASTA_DOS_BRUTOS).await? {
        if let Some(f) = listar(hub, &sub, "files").await?.into_iter().find(|f| f.name == nome && f.size == Some(tamanho)) {
            return Ok(f.id);
        }
    }
    let r = drive::subir(hub, app, subida_id, peca_id, caminho, TipoDeFicheiro::Bruto, Some(nome.into())).await?;
    Ok(r.ficheiro.file_id)
}

/// Descarrega a cópia de um bruto para `pasta/nome` e devolve o caminho. Se já lá está inteira, não descarrega.
pub async fn descarregar_copia(
    hub: &ClienteDoHub,
    app: Option<&tauri::AppHandle>,
    subida_id: &str,
    drive_id: &str,
    pasta: &Path,
    nome: &str,
    tamanho: Option<u64>,
) -> Result<PathBuf, String> {
    let destino = pasta.join(nome_valido(nome)?);
    if drive_id.is_empty() || !drive_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("Identificador de ficheiro do Drive inválido.".into());
    }
    if let Ok(m) = tokio::fs::metadata(&destino).await {
        if m.is_file() && tamanho.is_none_or(|t| t == m.len()) {
            return Ok(destino);
        }
    }
    tokio::fs::create_dir_all(pasta).await.map_err(|e| format!("Não consegui criar {}: {e}", pasta.display()))?;
    let parcial = pasta.join(format!("{nome}.parcial"));
    let r = escrever(hub, app, subida_id, drive_id, &parcial, tamanho).await;
    if let Err(e) = r {
        let _ = tokio::fs::remove_file(&parcial).await;
        return Err(format!("{nome}: {e}"));
    }
    tokio::fs::rename(&parcial, &destino).await.map_err(|e| format!("Não consegui guardar {nome}: {e}"))?;
    Ok(destino)
}

async fn escrever(
    hub: &ClienteDoHub,
    app: Option<&tauri::AppHandle>,
    subida_id: &str,
    drive_id: &str,
    parcial: &Path,
    tamanho: Option<u64>,
) -> Result<(), String> {
    let parado = || "a descarga parou a meio. Tenta outra vez.".to_string();
    let r = tokio::time::timeout(Duration::from_secs(60), hub.http.get(format!("{}{drive_id}", hub.descarga)).send())
        .await
        .map_err(|_| parado())?
        .map_err(|e| sem_resposta(&e))?;
    let html = r
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|t| t.starts_with("text/html"));
    if !r.status().is_success() || html {
        return Err(format!("o Drive não deu o ficheiro (resposta {}).", r.status().as_u16()));
    }
    let total = tamanho.or(r.content_length()).unwrap_or(0);
    let mut f = tokio::fs::File::create(parcial).await.map_err(|e| format!("não consegui escrever no disco: {e}"))?;
    let mut recebidos = 0u64;
    let mut avisado = 0u64;
    let mut fluxo = r.bytes_stream();
    while let Some(b) = tokio::time::timeout(Duration::from_secs(60), fluxo.next()).await.map_err(|_| parado())? {
        let b = b.map_err(|_| parado())?;
        f.write_all(&b).await.map_err(|e| format!("não consegui escrever no disco (cheio?): {e}"))?;
        recebidos += b.len() as u64;
        if recebidos - avisado >= 1 << 20 {
            avisado = recebidos;
            if let Some(app) = app {
                let _ = app.emit("hub://subida", ProgressoDaSubida { subida_id: subida_id.into(), enviados: recebidos, total });
            }
        }
    }
    f.sync_all().await.map_err(|e| format!("não consegui escrever no disco: {e}"))?;
    if tamanho.is_some_and(|t| t != recebidos) {
        return Err(format!("chegaram {recebidos} bytes de {}. Tenta outra vez.", tamanho.unwrap_or(0)));
    }
    Ok(())
}
