//! F3 — Ligação ao Hub.
//!
//! O editor só se ACRESCENTA ao workflow do Hub (regra do Diogo, 21/12/2026): lê a fila de quem
//! entrou, muda a peça para «em edição» / «para aprovar», lê «aprovado» / «alterações pedidas»
//! e sobe ficheiros para a pasta da peça — tudo pelo que o Hub já tem (ver cada módulo).
//!
//! Comandos para o ecrã (`invoke`): `hub_entrar`, `hub_retomar_sessao`, `hub_sair`,
//! `hub_quem_entrou`, `hub_fila`, `hub_estado_da_peca`, `hub_comecar_edicao`,
//! `hub_parar_edicao`, `hub_entregar`, `hub_pasta_da_peca`, `hub_subir_para_a_peca`, `hub_testar_subida`, `hub_marca`, `hub_marca_ficheiro`,
//! `hub_projecto_situacao`, `hub_projecto_enviar`, `hub_projecto_trazer`, `hub_versoes`, `hub_subir_versao`,
//! `hub_abrir_versao`, `hub_guardar_exportacao`, `hub_bruto_subir`, `hub_bruto_descarregar`, `hub_envato_*` (ver `envato.rs`).
//! Evento: `hub://subida` (progresso de uma subida).

pub mod biblioteca;
pub mod brutos;
pub mod cliente;
pub mod config;
pub mod descargas;
pub mod drive;
pub mod envato;
pub mod estado;
pub mod fila;
pub mod grande;
pub mod guardado;
pub mod ia;
pub mod marca;
pub mod marcas;
pub mod modelos;
pub mod placas;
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
    #[serde(default)]
    idioma: Option<String>,
}

async fn quem(hub: &ClienteDoHub) -> Result<QuemEntrou, String> {
    let s = hub.sessao_valida().await?;
    // O nome e a língua vêm do perfil do Hub (só se lê); se não se puderem ler, fica só o e-mail. Um Hub sem a coluna da
    // língua recusa o pedido inteiro: aí pede-se só o nome.
    let (mut nome, mut idioma) = (None, None);
    for campos in ["full_name,idioma", "full_name"] {
        if let Ok(v) = hub.ler_tabela::<Vec<Perfil>>(&format!("profiles?select={campos}&id=eq.{}", s.utilizador_id)).await {
            if let Some(p) = v.into_iter().next() {
                nome = p.full_name;
                idioma = campos.contains("idioma").then_some(p.idioma);
            }
            break;
        }
    }
    Ok(QuemEntrou { utilizador_id: s.utilizador_id, email: s.email, nome, idioma })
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

/// O maior ficheiro (bytes) que agora se consegue subir para o Drive; `null` sem limite conhecido.
#[tauri::command]
pub async fn hub_limite_da_subida(hub: tauri::State<'_, ClienteDoHub>) -> Result<Option<u64>, String> {
    drive::maior_subida(&hub).await
}

/// Cancela uma subida grande entre dois bocados e larga o que já tinha subido dela.
#[tauri::command]
pub fn hub_subida_cancelar(hub: tauri::State<'_, ClienteDoHub>, subida_id: String) {
    grande::cancelar(&hub, &subida_id);
}

/// Repete só a gravação na peça de um vídeo que já está no Drive (`erro_ao_gravar`). Devolve se passou a ser o da peça.
#[tauri::command]
pub async fn hub_gravar_video(
    hub: tauri::State<'_, ClienteDoHub>,
    peca_id: String,
    ficheiro: drive::FicheiroNoDrive,
) -> Result<bool, String> {
    drive::validar_id(&peca_id)?;
    drive::recusar_se_fechada(&hub, &peca_id).await?;
    drive::gravar_video_na_peca(&hub, &peca_id, &ficheiro).await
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

/// As marcas activas, para se escolher uma no Vetor.
#[tauri::command]
pub async fn hub_marcas(hub: tauri::State<'_, ClienteDoHub>) -> Result<Vec<placas::MarcaNaLista>, String> {
    placas::listar_marcas(&hub).await
}

/// Os pedidos de placa que quem entrou pode ver.
#[tauri::command]
pub async fn hub_placas(hub: tauri::State<'_, ClienteDoHub>) -> Result<Vec<placas::PedidoDePlaca>, String> {
    placas::listar_placas(&hub).await
}

// ── O projecto guardado com a peça e as versões (ver `guardado.rs`) ──

fn pasta_dos_projectos(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(crate::ensaio::pasta_nos_documentos(app)?.join("Projectos"))
}

/// Compara o projecto deste computador com o da pasta da peça. Não muda nada no Hub.
#[tauri::command]
pub async fn hub_projecto_situacao(
    hub: tauri::State<'_, ClienteDoHub>,
    peca_id: String,
    caminho: Option<String>,
) -> Result<guardado::Situacao, String> {
    guardado::situacao(&hub, &peca_id, caminho.map(PathBuf::from).as_deref()).await
}

/// Guarda o projecto na pasta da peça. `por_cima_de`: só quando o utilizador escolheu ficar com o deste computador.
#[tauri::command]
pub async fn hub_projecto_enviar(
    hub: tauri::State<'_, ClienteDoHub>,
    peca_id: String,
    caminho: String,
    por_cima_de: Option<String>,
) -> Result<guardado::Envio, String> {
    guardado::enviar(&hub, &peca_id, &PathBuf::from(caminho), por_cima_de.as_deref()).await
}

/// Traz o projecto do Hub; o que estava neste computador fica numa cópia ao lado.
#[tauri::command]
pub async fn hub_projecto_trazer(
    app: tauri::AppHandle,
    hub: tauri::State<'_, ClienteDoHub>,
    peca_id: String,
    ficheiro_id: String,
    caminho: Option<String>,
) -> Result<guardado::Trazido, String> {
    let pasta = pasta_dos_projectos(&app)?;
    guardado::trazer(&hub, &peca_id, &ficheiro_id, caminho.map(PathBuf::from).as_deref(), &pasta).await
}

#[tauri::command]
pub async fn hub_versoes(hub: tauri::State<'_, ClienteDoHub>, peca_id: String) -> Result<Vec<guardado::Versao>, String> {
    guardado::versoes(&hub, &peca_id).await
}

/// Guarda o projecto como está ao exportar. Chamar logo que a exportação acabe bem.
#[tauri::command]
pub async fn hub_guardar_exportacao(
    app: tauri::AppHandle,
    video: String,
    projecto: crate::projecto::Projecto,
) -> Result<(), String> {
    guardado::guardar_da_exportacao(&pasta_dos_projectos(&app)?, &PathBuf::from(video), &projecto)
}

/// Sobe o vídeo e o projecto que o fez como a versão seguinte. O progresso chega por `hub://subida`.
/// `projecto`: usado só se não houver o da exportação deste vídeo (e avisa).
#[tauri::command]
pub async fn hub_subir_versao(
    app: tauri::AppHandle,
    hub: tauri::State<'_, ClienteDoHub>,
    subida_id: String,
    peca_id: String,
    video: String,
    projecto: crate::projecto::Projecto,
) -> Result<guardado::Entregue, String> {
    let video = PathBuf::from(video);
    let da_exportacao = guardado::projecto_da_exportacao(&pasta_dos_projectos(&app)?, &video);
    let sem_registo = da_exportacao.is_none();
    let p = da_exportacao.unwrap_or(projecto);
    let mut r = guardado::subir_versao(&hub, Some(&app), &subida_id, &peca_id, &video, &p).await?;
    if sem_registo {
        r.avisos.push("Não há registo do projecto que fez este vídeo; com ele subiu o projecto como está agora.".into());
    }
    Ok(r)
}

/// Abre uma versão antiga como cópia para editar; devolve o caminho do projecto novo.
#[tauri::command]
pub async fn hub_abrir_versao(
    app: tauri::AppHandle,
    hub: tauri::State<'_, ClienteDoHub>,
    peca_id: String,
    ficheiro_id: String,
) -> Result<String, String> {
    guardado::copiar_versao(&hub, &peca_id, &ficheiro_id, &pasta_dos_projectos(&app)?).await
}

/// Sobe a cópia comprimida de um bruto para `Brutos/`; devolve o id no Drive. Progresso por `hub://subida`.
#[tauri::command]
pub async fn hub_bruto_subir(
    app: tauri::AppHandle,
    hub: tauri::State<'_, ClienteDoHub>,
    subida_id: String,
    peca_id: String,
    caminho: String,
    nome: String,
) -> Result<String, String> {
    brutos::subir_copia(&hub, Some(&app), &subida_id, &peca_id, &PathBuf::from(caminho), &nome).await
}

/// Descarrega a cópia de um bruto para `pasta` (a de `arquivo_pasta`); devolve o caminho. Progresso por `hub://subida`.
#[tauri::command]
pub async fn hub_bruto_descarregar(
    app: tauri::AppHandle,
    hub: tauri::State<'_, ClienteDoHub>,
    subida_id: String,
    peca_id: String,
    drive_id: String,
    pasta: String,
    nome: String,
    tamanho_bytes: Option<u64>,
) -> Result<String, String> {
    brutos::descarregar_copia(&hub, Some(&app), &subida_id, &peca_id, &drive_id, &PathBuf::from(pasta), &nome, tamanho_bytes)
        .await
        .map(|c| c.to_string_lossy().into_owned())
}
