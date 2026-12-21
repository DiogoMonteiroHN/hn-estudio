//! F3 — Ligação ao Hub.
//!
//! O editor só se ACRESCENTA ao workflow do Hub (regra do Diogo, 21/12/2026): lê a fila de quem
//! entrou, muda a peça para «em edição» / «para aprovar», lê «aprovado» / «alterações pedidas»
//! e sobe ficheiros para a pasta da peça — tudo pelo que o Hub já tem (ver cada módulo).
//!
//! Comandos para o ecrã (`invoke`): `hub_entrar`, `hub_retomar_sessao`, `hub_sair`,
//! `hub_quem_entrou`, `hub_fila`, `hub_estado_da_peca`, `hub_comecar_edicao`,
//! `hub_parar_edicao`, `hub_entregar`, `hub_pasta_da_peca`, `hub_subir_para_a_peca`, `hub_testar_subida`, `hub_marca`, `hub_marca_ficheiro`.
//! Evento: `hub://subida` (progresso de uma subida).

pub mod cliente;
pub mod config;
pub mod drive;
pub mod estado;
pub mod fila;
pub mod marca;
pub mod sessao;
pub mod teste;

use std::path::PathBuf;

use serde::Deserialize;

pub use cliente::ClienteDoHub;
use drive::{PastaDaPeca, ResultadoDaSubida, TipoDeFicheiro};
use estado::EstadoDaPeca;
use fila::PecaNaFila;
use sessao::QuemEntrou;

#[derive(Deserialize)]
struct Perfil {
    full_name: Option<String>,
}

async fn quem(hub: &ClienteDoHub) -> Result<QuemEntrou, String> {
    let s = hub.sessao_valida().await?;
    // O nome vem do perfil do Hub; se não se puder ler, fica só o e-mail.
    let nome = hub
        .ler_tabela::<Vec<Perfil>>(&format!("profiles?select=full_name&id=eq.{}", s.utilizador_id))
        .await
        .ok()
        .and_then(|v| v.into_iter().next())
        .and_then(|p| p.full_name);
    Ok(QuemEntrou { utilizador_id: s.utilizador_id, email: s.email, nome })
}

#[tauri::command]
pub async fn hub_entrar(
    hub: tauri::State<'_, ClienteDoHub>,
    email: String,
    palavra_passe: String,
) -> Result<QuemEntrou, String> {
    let s = sessao::entrar(&hub.http, &email, &palavra_passe).await.map_err(String::from)?;
    hub.guardar_sessao(s).await;
    quem(&hub).await
}

/// Ao abrir o editor: volta a entrar com a chave guardada no cofre do sistema, se houver.
/// Devolve `None` quando é preciso entrar outra vez. Sem rede devolve erro e a chave fica
/// guardada (o ecrã tenta outra vez sozinho).
#[tauri::command]
pub async fn hub_retomar_sessao(hub: tauri::State<'_, ClienteDoHub>) -> Result<Option<QuemEntrou>, String> {
    if hub.sessao_valida().await.is_ok() {
        return quem(&hub).await.map(Some);
    }
    let Some(renovacao) = sessao::ler_renovacao() else { return Ok(None) };
    match sessao::renovar(&hub.http, &renovacao).await {
        Ok(s) => {
            hub.guardar_sessao(s).await;
            quem(&hub).await.map(Some)
        }
        Err(sessao::FalhaDeSessao::Recusada(_)) => {
            sessao::apagar_renovacao();
            Ok(None)
        }
        Err(sessao::FalhaDeSessao::SemRede(m)) => Err(m),
    }
}

#[tauri::command]
pub async fn hub_sair(hub: tauri::State<'_, ClienteDoHub>) -> Result<(), String> {
    if let Some(s) = hub.esquecer_sessao().await {
        sessao::terminar(&hub.http, &s.token).await;
    }
    Ok(())
}

#[tauri::command]
pub async fn hub_quem_entrou(hub: tauri::State<'_, ClienteDoHub>) -> Result<QuemEntrou, String> {
    quem(&hub).await
}

#[tauri::command]
pub async fn hub_fila(hub: tauri::State<'_, ClienteDoHub>) -> Result<Vec<PecaNaFila>, String> {
    fila::ler_fila(&hub).await
}

#[tauri::command]
pub async fn hub_estado_da_peca(hub: tauri::State<'_, ClienteDoHub>, peca_id: String) -> Result<EstadoDaPeca, String> {
    estado::ler_estado(&hub, &peca_id).await
}

#[tauri::command]
pub async fn hub_comecar_edicao(hub: tauri::State<'_, ClienteDoHub>, peca_id: String) -> Result<EstadoDaPeca, String> {
    estado::comecar_edicao(&hub, &peca_id).await
}

#[tauri::command]
pub async fn hub_parar_edicao(hub: tauri::State<'_, ClienteDoHub>, peca_id: String) -> Result<EstadoDaPeca, String> {
    estado::parar_edicao(&hub, &peca_id).await
}

#[tauri::command]
pub async fn hub_entregar(hub: tauri::State<'_, ClienteDoHub>, peca_id: String) -> Result<EstadoDaPeca, String> {
    estado::entregar(&hub, &peca_id).await
}

#[tauri::command]
pub async fn hub_pasta_da_peca(hub: tauri::State<'_, ClienteDoHub>, peca_id: String) -> Result<PastaDaPeca, String> {
    drive::garantir_pasta(&hub, &peca_id).await
}

/// Sobe um ficheiro do computador para a pasta da peça. `tipo`: `bruto`, `projecto` ou `final`.
/// O progresso chega pelo evento `hub://subida` com o `subida_id` dado.
#[tauri::command]
pub async fn hub_subir_para_a_peca(
    app: tauri::AppHandle,
    hub: tauri::State<'_, ClienteDoHub>,
    subida_id: String,
    peca_id: String,
    caminho: String,
    tipo: TipoDeFicheiro,
    nome: Option<String>,
) -> Result<ResultadoDaSubida, String> {
    // Aceita o caminho como o Windows o copia («Copiar como caminho» põe aspas).
    let caminho = PathBuf::from(caminho.trim().trim_matches('"'));
    drive::subir(&hub, Some(&app), &subida_id, &peca_id, &caminho, tipo, nome).await
}

/// Mede a subida para o Drive com ficheiros de teste (ver `teste.rs`). Progresso pelo evento
/// `hub://subida` com o `subida_id` dado.
#[tauri::command]
pub async fn hub_testar_subida(
    app: tauri::AppHandle,
    hub: tauri::State<'_, ClienteDoHub>,
    subida_id: String,
    tamanhos_mb: Vec<u64>,
) -> Result<Vec<teste::ResultadoDoTeste>, String> {
    teste::testar_subida(&hub, Some(&app), &subida_id, &tamanhos_mb).await
}

/// A marca (Marketing → Marcas do Hub): nome, cores e logotipos.
#[tauri::command]
pub async fn hub_marca(hub: tauri::State<'_, ClienteDoHub>, codigo: String) -> Result<marca::MarcaDoHub, String> {
    marca::ler_marca(&hub, &codigo).await
}

/// Os bytes de um ficheiro da marca (ex.: um logotipo), para o ecrã o desenhar.
#[tauri::command]
pub async fn hub_marca_ficheiro(hub: tauri::State<'_, ClienteDoHub>, id: String) -> Result<tauri::ipc::Response, String> {
    marca::ler_ficheiro_da_marca(&hub, &id).await.map(tauri::ipc::Response::new)
}
