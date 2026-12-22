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

#[allow(clippy::too_many_arguments)]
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
    // O `.parcial` fica se a rede cair: a próxima vez continua dali (o nome da cópia é único por conteúdo).
    let parcial = pasta.join(format!("{nome}.parcial"));
    let avisado = std::sync::atomic::AtomicU64::new(0);
    let progresso = |enviados: u64, total: u64| {
        // Um aviso por MB chega ao ecrã (os bocados da rede são de poucos KB).
        let novo = enviados >> 20 != avisado.swap(enviados, std::sync::atomic::Ordering::Relaxed) >> 20;
        if let Some(app) = app.filter(|_| novo || enviados == total) {
            let _ = app.emit("hub://subida", ProgressoDaSubida { subida_id: subida_id.into(), enviados, total, segundos_restantes: None });
        }
    };
    match aos_pedacos(hub, peca_id, drive_id, &parcial, tamanho, &progresso).await {
        Ok(()) => {}
        Err(Falha::Passageira(e)) => return Err(format!("{nome}: {e}")),
        Err(Falha::Definitiva(e)) => {
            let _ = tokio::fs::remove_file(&parcial).await;
            return Err(format!("{nome}: {e}"));
        }
    }
    tokio::fs::rename(&parcial, &destino).await.map_err(|e| format!("Não consegui guardar {nome}: {e}"))?;
    Ok(destino)
}

/// Cada pedido traz só isto: cabe no tempo que o Hub dá a um pedido, e uma falha só repete o pedaço.
const PEDACO: u64 = if cfg!(test) { 1_000_000 } else { 32 << 20 };
const SEGUIDAS_SEM_AVANCAR: u32 = 4;
const ESPERA: Duration = if cfg!(test) { Duration::from_millis(5) } else { Duration::from_secs(3) };

enum Falha {
    /// Rede ou Hub em baixo: o que já chegou serve.
    Passageira(String),
    /// Não é a mesma cópia, não há permissão, não existe, ou o disco não deixa.
    Definitiva(String),
}

/// «bytes 0-99/1234» → (0, 1234)
fn ler_content_range(v: &str) -> Option<(u64, u64)> {
    let (intervalo, total) = v.strip_prefix("bytes ")?.split_once('/')?;
    Some((intervalo.split_once('-')?.0.parse().ok()?, total.parse().ok()?))
}

async fn aos_pedacos(
    hub: &ClienteDoHub,
    peca_id: &str,
    drive_id: &str,
    parcial: &Path,
    tamanho: Option<u64>,
    progresso: &(dyn Fn(u64, u64) + Send + Sync),
) -> Result<(), Falha> {
    let no_disco = |e: std::io::Error| Falha::Passageira(format!("não consegui escrever no disco (cheio?): {e}"));
    let mut f = tokio::fs::OpenOptions::new().create(true).append(true).open(parcial).await.map_err(no_disco)?;
    let mut tenho = f.metadata().await.map_err(no_disco)?.len();
    if tamanho.is_some_and(|t| tenho > t) {
        f.set_len(0).await.map_err(no_disco)?;
        tenho = 0;
    }
    let mut total = tamanho;
    let mut sem_avancar = 0;
    while total.is_none_or(|t| tenho < t) {
        let antes = tenho;
        let r = um_pedaco(hub, peca_id, drive_id, &mut f, &mut tenho, &mut total, progresso).await;
        // O que conta é o que ficou mesmo no disco.
        f.flush().await.map_err(no_disco)?;
        sem_avancar = if tenho > antes { 0 } else { sem_avancar + 1 };
        match r {
            Err(Falha::Definitiva(e)) => return Err(Falha::Definitiva(e)),
            Err(e) if sem_avancar >= SEGUIDAS_SEM_AVANCAR => return Err(e),
            Err(_) => tokio::time::sleep(ESPERA * sem_avancar.max(1)).await,
            Ok(()) => {}
        }
    }
    f.sync_all().await.map_err(no_disco)
}

async fn um_pedaco(
    hub: &ClienteDoHub,
    peca_id: &str,
    drive_id: &str,
    f: &mut tokio::fs::File,
    tenho: &mut u64,
    total: &mut Option<u64>,
    progresso: &(dyn Fn(u64, u64) + Send + Sync),
) -> Result<(), Falha> {
    let parado = || Falha::Passageira("a descarga parou a meio. Tenta outra vez: continua de onde ficou.".into());
    let pedido = Some((*tenho, *tenho + PEDACO - 1));
    let r = hub.abrir_ficheiro_da_peca(peca_id, drive_id, pedido).await.map_err(|(estado, e)| match estado {
        0 | 408 | 429 | 500..=599 => Falha::Passageira(e),
        _ => Falha::Definitiva(e),
    })?;
    let intervalo = r.headers().get(reqwest::header::CONTENT_RANGE).and_then(|v| v.to_str().ok()).and_then(ler_content_range);
    let Some((desde, no_hub)) = intervalo.filter(|_| r.status().as_u16() == 206) else {
        return Err(Falha::Definitiva("o Hub não respondeu com o pedaço pedido.".into()));
    };
    if desde != *tenho {
        return Err(Falha::Definitiva("o Hub mandou outro pedaço do ficheiro.".into()));
    }
    let total = *total.get_or_insert(no_hub);
    if total != no_hub {
        return Err(Falha::Definitiva(format!("no Hub tem {no_hub} bytes e devia ter {total}: não é a mesma cópia.")));
    }
    let ate = (*tenho + PEDACO).min(total);
    let mut fluxo = r.bytes_stream();
    while let Some(b) = tokio::time::timeout(Duration::from_secs(60), fluxo.next()).await.map_err(|_| parado())? {
        let b = b.map_err(|_| parado())?;
        if *tenho + b.len() as u64 > ate {
            return Err(Falha::Definitiva("o Hub mandou mais do que se pediu.".into()));
        }
        f.write_all(&b).await.map_err(|e| Falha::Passageira(format!("não consegui escrever no disco (cheio?): {e}")))?;
        *tenho += b.len() as u64;
        progresso(*tenho, total);
    }
    if *tenho < ate { Err(parado()) } else { Ok(()) }
}
