//! As cópias comprimidas dos brutos (F2, `corte::arquivo`) entre o computador e `Brutos/`, na pasta da peça.
//!
//! O nome da cópia é o mesmo em qualquer computador: se já lá está um ficheiro com esse nome e tamanho, não sobe
//! outra vez. Uma descarga só fica com o nome final depois de completa e com o tamanho certo.

use std::path::{Path, PathBuf};
use std::time::Duration;

use futures_util::StreamExt;
use tauri::Emitter;
use tokio::io::AsyncWriteExt;

use super::cliente::ClienteDoHub;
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
    peca_id: &str,
    drive_id: &str,
    pasta: &Path,
    nome: &str,
    tamanho: Option<u64>,
) -> Result<PathBuf, String> {
    let destino = pasta.join(nome_valido(nome)?);
    if let Ok(m) = tokio::fs::metadata(&destino).await {
        if m.is_file() && tamanho.is_none_or(|t| t == m.len()) {
            return Ok(destino);
        }
    }
    tokio::fs::create_dir_all(pasta).await.map_err(|e| format!("Não consegui criar {}: {e}", pasta.display()))?;
    let parcial = pasta.join(format!("{nome}.parcial"));
    // O Hub corta um pedido demorado: enquanto for chegando mais, continua-se de onde parou.
    let mut f = tokio::fs::File::create(&parcial).await.map_err(|e| format!("Não consegui escrever no disco: {e}"))?;
    let mut recebidos = 0u64;
    let r = loop {
        let antes = recebidos;
        match escrever(hub, app, subida_id, peca_id, drive_id, &mut f, &mut recebidos, tamanho).await {
            Err(Falha::Cortada(_)) if recebidos > antes => continue,
            Err(Falha::Cortada(e) | Falha::Definitiva(e)) => break Err(e),
            Ok(()) => break Ok(()),
        }
    };
    let r = match r {
        Ok(()) => f.sync_all().await.map_err(|e| format!("não consegui escrever no disco: {e}")),
        e => e,
    };
    drop(f);
    if let Err(e) = r {
        let _ = tokio::fs::remove_file(&parcial).await;
        return Err(format!("{nome}: {e}"));
    }
    tokio::fs::rename(&parcial, &destino).await.map_err(|e| format!("Não consegui guardar {nome}: {e}"))?;
    Ok(destino)
}

enum Falha {
    Cortada(String),
    Definitiva(String),
}

#[allow(clippy::too_many_arguments)]
async fn escrever(
    hub: &ClienteDoHub,
    app: Option<&tauri::AppHandle>,
    subida_id: &str,
    peca_id: &str,
    drive_id: &str,
    f: &mut tokio::fs::File,
    recebidos: &mut u64,
    tamanho: Option<u64>,
) -> Result<(), Falha> {
    let parado = || Falha::Cortada("a descarga parou a meio. Tenta outra vez.".into());
    let no_disco = |e: std::io::Error| Falha::Definitiva(format!("não consegui escrever no disco (cheio?): {e}"));
    let r = hub.abrir_ficheiro_da_peca(peca_id, drive_id, *recebidos).await.map_err(Falha::Definitiva)?;
    if *recebidos > 0 && r.status().as_u16() != 206 {
        // O Hub não continuou de onde se parou: recomeçava do zero e ficava um ficheiro estragado.
        return Err(Falha::Definitiva("a descarga foi cortada a meio e o Hub não a deixa continuar.".into()));
    }
    let deste = r.content_length();
    let inicio = *recebidos;
    let total = tamanho.or(deste.map(|d| d + inicio)).unwrap_or(0);
    let mut avisado = *recebidos;
    let mut fluxo = r.bytes_stream();
    while let Some(b) = tokio::time::timeout(Duration::from_secs(60), fluxo.next()).await.map_err(|_| parado())? {
        let b = b.map_err(|_| parado())?;
        f.write_all(&b).await.map_err(no_disco)?;
        *recebidos += b.len() as u64;
        if *recebidos - avisado >= 1 << 20 {
            avisado = *recebidos;
            if let Some(app) = app {
                let _ = app.emit("hub://subida", ProgressoDaSubida { subida_id: subida_id.into(), enviados: *recebidos, total });
            }
        }
    }
    match tamanho {
        Some(t) if *recebidos < t => Err(parado()),
        Some(t) if *recebidos > t => Err(Falha::Definitiva(format!("chegaram {recebidos} bytes de {t}: não é a mesma cópia."))),
        _ => Ok(()),
    }
}
