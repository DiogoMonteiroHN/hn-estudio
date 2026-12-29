//! Subir para a pasta da peça no Drive do Marketing, pelas funções do Hub.
//!
//! 🔴 O editor nunca guarda credenciais do Drive. Usa as funções que o Hub já tem
//! (regra 15):
//! - `google-drive-find-or-create-folder` — encontra ou cria uma pasta no Drive do marketing;
//! - `google-drive-upload` — modo «streaming» (corpo cru + cabeçalhos `x-file-name`,
//!   `x-folder-id`, `x-department-code`), feito para ficheiros grandes: o ficheiro passa do
//!   editor para o Google sem ficar em memória no servidor.
//!
//! A pasta da peça é a de `marketing_creatives.drive_folder_id`. Se a peça ainda não tiver
//! pasta, cria-se como o Hub a cria (`CreativeDetailDialog.handleCreateManualFolder`):
//! `<raiz>/Criativos/<título> — <id[..6]>`, e grava-se na peça.
//!
//! O que sobe (plano, «Mudança do Diogo» de 21/12/2026): os brutos da linha do tempo
//! (completos, comprimidos) para a subpasta `Brutos`; o ficheiro do projecto e o vídeo final
//! na pasta da peça. O vídeo final passa a ser a arte da peça segundo a regra do Hub
//! (`capaDoCriativo.ficheiroNovoPassaACapa`: vídeo troca vídeo).

use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use tauri::Emitter;

use super::cliente::{erro_da_funcao, ClienteDoHub};
use super::config::{CHAVE_PUBLICA, DRIVE_DO_MARKETING, PASTA_DOS_BRUTOS, PASTA_DOS_CRIATIVOS};
use super::grande;

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TipoDeFicheiro {
    /// Um bruto da linha do tempo, comprimido — vai para `Brutos/`.
    Bruto,
    /// O ficheiro do projecto do editor.
    Projecto,
    /// O vídeo final (render).
    Final,
    /// A capa escolhida no editor (imagem). Vai para a pasta da peça ao lado do vídeo, mas
    /// NUNCA passa a ser a arte da peça: num reels, o que sai para as redes é o vídeo.
    Capa,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct PastaDaPeca {
    pub id: String,
    pub url: Option<String>,
    /// A pasta foi criada agora pelo editor (a peça não tinha).
    pub criada_agora: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FicheiroNoDrive {
    pub file_id: String,
    pub file_name: Option<String>,
    pub file_url: Option<String>,
    pub mime_type: Option<String>,
    #[serde(default, deserialize_with = "tamanho_flexivel")]
    pub size: Option<u64>,
    /// Só em subidas «equipa»: `Some(false)` = fechado. `None` = o Hub não o disse (função antiga: ficou aberto).
    #[serde(default, rename = "aberto_com_link", deserialize_with = "dito", skip_serializing)]
    pub(super) aberto_com_link: Option<Option<bool>>,
}

/// Distingue «veio a null» de «não veio».
fn dito<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Option<bool>>, D::Error> {
    Option::deserialize(d).map(Some)
}

/// Quem pode abrir o ficheiro no Drive (`x-acesso` da `google-drive-upload`, 22/12/2026, decisão do Diogo).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Acesso {
    /// Só com a sessão do Hub: brutos, projecto e versões do projecto.
    Equipa,
    /// Quem tiver o link, como sempre: o vídeo final e a capa têm de sair para as redes.
    Link,
}

/// O Drive devolve o tamanho como texto (`"1234"`); aceita texto ou número.
pub(super) fn tamanho_flexivel<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<u64>, D::Error> {
    let v: Option<serde_json::Value> = Option::deserialize(d)?;
    Ok(match v {
        Some(serde_json::Value::String(s)) => s.parse().ok(),
        Some(serde_json::Value::Number(n)) => n.as_u64(),
        _ => None,
    })
}

#[derive(Clone, Debug, Serialize)]
pub struct ResultadoDaSubida {
    pub ficheiro: FicheiroNoDrive,
    pub pasta: PastaDaPeca,
    /// O vídeo final passou a ser a arte da peça no Hub.
    pub passou_a_arte_da_peca: bool,
    /// O ficheiro está no Drive mas não ficou gravado na peça: repetir só isso com `gravar_video_na_peca`.
    pub erro_ao_gravar: Option<String>,
}

/// Aviso de progresso enviado ao ecrã (evento `hub://subida`).
#[derive(Clone, Debug, Serialize)]
pub struct ProgressoDaSubida {
    pub subida_id: String,
    pub enviados: u64,
    pub total: u64,
    /// Só nas subidas grandes, depois do primeiro bocado.
    pub segundos_restantes: Option<u64>,
}

#[derive(Deserialize)]
pub(super) struct PastaDoDrive {
    pub(super) id: String,
    #[serde(rename = "webViewLink")]
    web_view_link: Option<String>,
}

#[derive(Deserialize)]
pub(super) struct PecaParaPasta {
    pub(super) title: Option<String>,
    pub(super) drive_folder_id: Option<String>,
    drive_folder_url: Option<String>,
    drive_file_id: Option<String>,
    file_type: Option<String>,
}

#[derive(Deserialize)]
struct Gravado {
    #[allow(dead_code)]
    id: String,
}

/// O nome da pasta de uma peça sem pasta — igual ao do Hub.
pub fn nome_da_pasta(titulo: &str, peca_id: &str) -> String {
    let curto: String = peca_id.chars().take(6).collect();
    format!("{} — {}", titulo.trim(), curto)
}

/// O tipo do ficheiro pela extensão (o Drive e o Hub usam-no para a capa).
pub fn tipo_mime(caminho: &Path) -> &'static str {
    match caminho
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .as_deref()
    {
        Some("mp4") | Some("m4v") => "video/mp4",
        Some("mov") => "video/quicktime",
        Some("mxf") => "application/mxf",
        Some("mkv") => "video/x-matroska",
        Some("webm") => "video/webm",
        Some("wav") => "audio/wav",
        Some("mp3") => "audio/mpeg",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("png") => "image/png",
        Some("webp") => "image/webp", // sem isto um WebP entregue na Foto não passava a arte da peça
        Some("json") => "application/json",
        _ => "application/octet-stream",
    }
}

fn tipo_da_capa(mime: Option<&str>) -> Option<&'static str> {
    let t = mime.unwrap_or("").to_ascii_lowercase();
    if t.starts_with("video") {
        Some("video")
    } else if t.starts_with("image") {
        Some("imagem")
    } else if t.contains("pdf") {
        Some("pdf")
    } else {
        None
    }
}

/// A regra do Hub (`ficheiroNovoPassaACapa`): passa a arte/capa quando a peça não tem, ou
/// quando é do mesmo tipo da actual (vídeo troca vídeo).
pub fn passa_a_arte(novo_mime: Option<&str>, arte_actual_id: Option<&str>, arte_actual_tipo: Option<&str>) -> bool {
    let Some(novo) = tipo_da_capa(novo_mime) else { return false };
    if arte_actual_id.map(|i| i.is_empty()).unwrap_or(true) {
        return true;
    }
    tipo_da_capa(arte_actual_tipo) == Some(novo)
}

pub(super) fn validar_id(peca_id: &str) -> Result<(), String> {
    if peca_id.len() == 36 && peca_id.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        Ok(())
    } else {
        Err("Identificador de peça inválido.".into())
    }
}

pub(super) async fn ler_peca(hub: &ClienteDoHub, peca_id: &str) -> Result<PecaParaPasta, String> {
    let linhas: Vec<PecaParaPasta> = hub
        .ler_tabela(&format!(
            "marketing_creatives?select=title,drive_folder_id,drive_folder_url,drive_file_id,file_type&id=eq.{peca_id}"
        ))
        .await?;
    linhas
        .into_iter()
        .next()
        .ok_or_else(|| "A peça não existe no Hub ou a tua conta não a pode ver.".to_string())
}

pub(super) async fn encontrar_ou_criar(hub: &ClienteDoHub, nome: &str, pai: Option<&str>) -> Result<PastaDoDrive, String> {
    let mut corpo = serde_json::json!({ "name": nome, "department_code": DRIVE_DO_MARKETING });
    if let Some(p) = pai {
        corpo["parentId"] = serde_json::Value::String(p.into());
    }
    hub.funcao("google-drive-find-or-create-folder", corpo).await
}

/// A pasta da peça no Drive; cria-a (e grava-a na peça) se ainda não existir.
pub async fn garantir_pasta(hub: &ClienteDoHub, peca_id: &str) -> Result<PastaDaPeca, String> {
    validar_id(peca_id)?;
    let peca = ler_peca(hub, peca_id).await?;
    if let Some(id) = peca.drive_folder_id.filter(|i| !i.is_empty()) {
        return Ok(PastaDaPeca { id, url: peca.drive_folder_url, criada_agora: false });
    }
    let titulo = peca.title.unwrap_or_else(|| "Peça".into());
    // Sem pai = a raiz do Drive do marketing (a própria função usa `root_folder_id`).
    let criativos = encontrar_ou_criar(hub, PASTA_DOS_CRIATIVOS, None).await?;
    let pasta = encontrar_ou_criar(hub, &nome_da_pasta(&titulo, peca_id), Some(&criativos.id)).await?;
    // Só grava se a peça continuar sem pasta (outra pessoa pode tê-la criado entretanto no Hub).
    let gravado: Result<Vec<Gravado>, String> = hub
        .escrever(
            reqwest::Method::PATCH,
            &format!("marketing_creatives?id=eq.{peca_id}&drive_folder_id=is.null&select=id"),
            serde_json::json!({ "drive_folder_id": pasta.id, "drive_folder_url": pasta.web_view_link }),
        )
        .await;
    if gravado.is_err() {
        // Ou a peça ganhou pasta entretanto (fica a dela), ou não se pôde gravar: lê de novo.
        let outra = ler_peca(hub, peca_id).await?;
        return match outra.drive_folder_id.filter(|i| !i.is_empty()) {
            Some(id) => Ok(PastaDaPeca { id, url: outra.drive_folder_url, criada_agora: false }),
            None => Err(gravado.err().unwrap_or_default()),
        };
    }
    Ok(PastaDaPeca { id: pasta.id, url: pasta.web_view_link, criada_agora: true })
}

/// O que passa num pedido enquanto não se mediu nada: 150 s (o Supabase corta se a função não responder até aí, e a
/// `google-drive-upload` só responde no fim) a 20 Mbit/s.
const LIMITE_POR_MEDIR: u64 = if cfg!(test) { 5_000_000 } else { 375_000_000 };
/// Destes 150 s contam-se 120: a velocidade varia.
const SEGUNDOS_QUE_CONTAM: u64 = 120;

/// O maior ficheiro que vale a pena começar a subir. Uma ligação mais rápida, já medida nesta sessão, sobe-o.
pub fn limite_da_subida(hub: &ClienteDoHub) -> u64 {
    LIMITE_POR_MEDIR.max(hub.bytes_por_segundo.load(Ordering::Relaxed) * SEGUNDOS_QUE_CONTAM)
}

/// O que não vai caber diz-se antes de começar. O que passa do limite de um pedido vai aos bocados (`grande`), se o Hub já
/// tiver essa função e houver espaço no Drive.
pub(super) async fn recusar_se_nao_cabe(hub: &ClienteDoHub, total: u64) -> Result<(), String> {
    let limite = limite_da_subida(hub);
    if total <= limite {
        return Ok(());
    }
    let em_texto = |b: u64| if b >= 1_000_000_000 { format!("{:.1} GB", b as f64 / 1e9).replace('.', ",") } else { format!("{} MB", b / 1_000_000) };
    match grande::livre(hub).await? {
        None => Err(format!(
            "O ficheiro tem {} e, por agora, o editor só consegue subir para o Hub até {}. Não comecei: ficou só neste computador.",
            em_texto(total),
            em_texto(limite)
        )),
        Some(Some(livre)) if livre < total => Err(format!(
            "O Drive do Marketing só tem {} livres e o ficheiro tem {}. Não comecei: ficou só neste computador.",
            em_texto(livre),
            em_texto(total)
        )),
        Some(_) => Ok(()),
    }
}

/// O maior ficheiro que se consegue subir agora: o espaço livre no Drive ou, sem a função das subidas grandes, o que cabe
/// num pedido. `None` = sem limite conhecido.
pub async fn maior_subida(hub: &ClienteDoHub) -> Result<Option<u64>, String> {
    Ok(match grande::livre(hub).await? {
        Some(livre) => livre,
        None => Some(limite_da_subida(hub)),
    })
}

/// Pelo caminho certo para o tamanho.
#[allow(clippy::too_many_arguments)]
async fn enviar(
    hub: &ClienteDoHub,
    app: Option<&tauri::AppHandle>,
    subida_id: &str,
    peca_id: &str,
    caminho: &Path,
    total: u64,
    destino: &str,
    nome: &str,
    mime: &str,
    acesso: Acesso,
) -> Result<FicheiroNoDrive, String> {
    if total <= limite_da_subida(hub) {
        return enviar_ficheiro(hub, app, subida_id, caminho, total, destino, nome, mime, acesso).await;
    }
    grande::subir(hub, grande::Pedido { app, subida_id, peca_id, caminho, total, pasta: destino, nome, mime, acesso }).await
}

/// Envia um ficheiro do disco para uma pasta do Drive do marketing pela `google-drive-upload`
/// (modo streaming), com avisos de progresso. Confere o tamanho que o Drive recebeu.
#[allow(clippy::too_many_arguments)]
pub(super) async fn enviar_ficheiro(
    hub: &ClienteDoHub,
    app: Option<&tauri::AppHandle>,
    subida_id: &str,
    caminho: &Path,
    total: u64,
    destino: &str,
    nome: &str,
    mime: &str,
    acesso: Acesso,
) -> Result<FicheiroNoDrive, String> {
    let aberto = tokio::fs::File::open(caminho)
        .await
        .map_err(|e| format!("Não consegui abrir {}: {e}", caminho.display()))?;
    let enviados = Arc::new(AtomicU64::new(0));
    let ultimo_aviso = Arc::new(AtomicU64::new(0));
    let app_c = app.cloned();
    let id_c = subida_id.to_string();
    let fluxo = tokio_util::io::ReaderStream::with_capacity(aberto, 1 << 20).map(move |pedaco| {
        if let Ok(b) = &pedaco {
            let feito = enviados.fetch_add(b.len() as u64, Ordering::Relaxed) + b.len() as u64;
            // Um aviso a cada ~1% (e no fim), para não inundar o ecrã.
            let passo = (total / 100).max(1 << 20);
            if feito == total || feito - ultimo_aviso.load(Ordering::Relaxed) >= passo {
                ultimo_aviso.store(feito, Ordering::Relaxed);
                if let Some(a) = &app_c {
                    let _ = a.emit(
                        "hub://subida",
                        ProgressoDaSubida { subida_id: id_c.clone(), enviados: feito, total, segundos_restantes: None },
                    );
                }
            }
        }
        pedaco
    });

    let s = hub.sessao_valida().await?;
    let inicio = std::time::Instant::now();
    let resposta = hub
        .http
        .post(format!("{}/functions/v1/google-drive-upload", hub.base))
        .header("apikey", CHAVE_PUBLICA)
        .bearer_auth(&s.token)
        .header("x-file-name", urlencoding::encode(nome).into_owned())
        .header("x-file-type", mime)
        .header("x-folder-id", destino)
        .header("x-department-code", DRIVE_DO_MARKETING)
        .header("x-acesso", if acesso == Acesso::Equipa { "equipa" } else { "link" })
        .header(reqwest::header::CONTENT_TYPE, mime)
        .header(reqwest::header::CONTENT_LENGTH, total)
        .body(reqwest::Body::wrap_stream(fluxo))
        .send()
        .await
        .map_err(|e| subida_cortada(&e, total))?;
    let estado = resposta.status().as_u16();
    let texto = resposta.text().await.unwrap_or_default();
    if !(200..300).contains(&estado) {
        return Err(erro_da_funcao(estado, &texto));
    }
    let ficheiro: FicheiroNoDrive =
        serde_json::from_str(&texto).map_err(|e| format!("Resposta do Drive inesperada: {e}"))?;
    if ficheiro.size.map(|t| t != total).unwrap_or(false) {
        return Err(format!(
            "O Drive recebeu {} bytes de {total}. O ficheiro ficou incompleto — sobe outra vez.",
            ficheiro.size.unwrap_or(0)
        ));
    }
    // Um ficheiro pequeno não mede a ligação: é quase só espera.
    if total >= 10_000_000 {
        hub.bytes_por_segundo.store((total as f64 / inicio.elapsed().as_secs_f64().max(0.1)) as u64, Ordering::Relaxed);
    }
    Ok(ficheiro)
}

/// Sobe um ficheiro que só a equipa pode abrir. 🔴 Só `aberto_com_link: false` conta como fechado: noutro caso o
/// ficheiro vai logo para o lixo, dá erro e não sobe mais nenhum (nesta peça, se foi a pasta dela; senão, em todas)
/// até se voltar a abrir o editor.
#[allow(clippy::too_many_arguments)]
pub(super) async fn enviar_so_para_a_equipa(
    hub: &ClienteDoHub,
    app: Option<&tauri::AppHandle>,
    subida_id: &str,
    peca_id: &str,
    caminho: &Path,
    total: u64,
    destino: &str,
    nome: &str,
    mime: &str,
) -> Result<FicheiroNoDrive, String> {
    let parado = |v: &Vec<(Option<String>, String)>| {
        v.iter().find(|(p, _)| p.as_deref().is_none_or(|p| p == peca_id)).map(|(_, m)| m.clone())
    };
    if let Some(m) = parado(&hub.por_fechar.lock().unwrap()) {
        return Err(m);
    }
    let f = enviar(hub, app, subida_id, peca_id, caminho, total, destino, nome, mime, Acesso::Equipa).await?;
    let (onde, porque) = match f.aberto_com_link {
        Some(Some(false)) => return Ok(f),
        Some(Some(true)) => (Some(peca_id.to_string()), "a pasta desta peça no Drive está aberta a quem tiver o link"),
        Some(None) => (None, "o Drive não confirmou que o ficheiro ficou fechado"),
        None => (None, "o Hub ainda não sabe fechar ficheiros"),
    };
    let tirado = para_o_lixo(hub, &f.file_id).await;
    let m = format!(
        "Não guardei no Hub, para nada ficar visível a quem tiver o link: {porque}. {} Avisa o Diogo.",
        if tirado { "O que subiu foi para o lixo do Drive." } else { "O ficheiro que subiu ficou lá: apaga-o na pasta da peça." }
    );
    hub.por_fechar.lock().unwrap().push((onde, m.clone()));
    Err(m)
}

/// Manda um ficheiro para o lixo do Drive (recuperável 30 dias).
pub(super) async fn para_o_lixo(hub: &ClienteDoHub, ficheiro_id: &str) -> bool {
    hub.funcao::<serde_json::Value>(
        "google-drive-delete",
        serde_json::json!({ "fileId": ficheiro_id, "department_code": DRIVE_DO_MARKETING, "trash": true }),
    )
    .await
    .is_ok()
}

/// Uma subida que caiu sem resposta: quase sempre é o limite de tempo da função do Hub
/// (150 s ou 400 s por pedido, conforme o plano) ou a internet a falhar.
fn subida_cortada(e: &reqwest::Error, total: u64) -> String {
    format!(
        "A subida de {} MB foi cortada a meio ({}). Se acontecer sempre com ficheiros grandes, é o limite de tempo do Hub por pedido — corre «Testar a subida» e avisa o Diogo.",
        total / 1_048_576,
        super::cliente::sem_resposta(e).trim_end_matches('.')
    )
}

/// Sobe um ficheiro do computador para a pasta da peça.
pub async fn subir(
    hub: &ClienteDoHub,
    app: Option<&tauri::AppHandle>,
    subida_id: &str,
    peca_id: &str,
    caminho: &Path,
    tipo: TipoDeFicheiro,
    nome: Option<String>,
) -> Result<ResultadoDaSubida, String> {
    validar_id(peca_id)?;
    let meta = tokio::fs::metadata(caminho)
        .await
        .map_err(|e| format!("Não consegui ler o ficheiro {}: {e}", caminho.display()))?;
    if !meta.is_file() {
        return Err(format!("{} não é um ficheiro.", caminho.display()));
    }
    let total = meta.len();
    recusar_se_nao_cabe(hub, total).await?;
    let nome = nome.unwrap_or_else(|| {
        caminho.file_name().and_then(|n| n.to_str()).unwrap_or("ficheiro").to_string()
    });
    let mime = tipo_mime(caminho);

    if tipo == TipoDeFicheiro::Final {
        recusar_se_fechada(hub, peca_id).await?;
    }
    let pasta = garantir_pasta(hub, peca_id).await?;
    let destino = match tipo {
        TipoDeFicheiro::Bruto => encontrar_ou_criar(hub, PASTA_DOS_BRUTOS, Some(&pasta.id)).await?.id,
        TipoDeFicheiro::Projecto | TipoDeFicheiro::Final | TipoDeFicheiro::Capa => pasta.id.clone(),
    };

    let ficheiro = match tipo {
        TipoDeFicheiro::Final | TipoDeFicheiro::Capa => {
            enviar(hub, app, subida_id, peca_id, caminho, total, &destino, &nome, mime, Acesso::Link).await?
        }
        TipoDeFicheiro::Bruto | TipoDeFicheiro::Projecto => {
            enviar_so_para_a_equipa(hub, app, subida_id, peca_id, caminho, total, &destino, &nome, mime).await?
        }
    };

    let ficheiro = FicheiroNoDrive {
        file_name: ficheiro.file_name.or(Some(nome)),
        mime_type: ficheiro.mime_type.or(Some(mime.into())),
        size: Some(total),
        ..ficheiro
    };
    let (mut passou, mut erro_ao_gravar) = (false, None);
    if tipo == TipoDeFicheiro::Final {
        match gravar_video_na_peca(hub, peca_id, &ficheiro).await {
            Ok(p) => passou = p,
            Err(e) => erro_ao_gravar = Some(e),
        }
    }
    Ok(ResultadoDaSubida { ficheiro, pasta, passou_a_arte_da_peca: passou, erro_ao_gravar })
}

/// Uma peça aprovada, publicada ou cancelada não troca de vídeo: diz-se ANTES de subir (o gatilho do Hub só o
/// recusaria no fim, já com o vídeo no Drive).
pub(super) async fn recusar_se_fechada(hub: &ClienteDoHub, peca_id: &str) -> Result<(), String> {
    match super::estado::status_da_peca(hub, peca_id).await?.as_str() {
        "approved" => Err("A peça já está aprovada. Para mudar o vídeo, quem aprova carrega em «Retirar a aprovação» no Hub.".into()),
        "published" => Err("A peça já está publicada: não se troca o vídeo.".into()),
        "cancelled" => Err("A peça está cancelada no Hub.".into()),
        _ => Ok(()),
    }
}

/// Faz de um vídeo já no Drive o vídeo da peça, pela regra do Hub. `false`: a peça tem outro tipo de ficheiro.
pub async fn gravar_video_na_peca(hub: &ClienteDoHub, peca_id: &str, f: &FicheiroNoDrive) -> Result<bool, String> {
    let peca = ler_peca(hub, peca_id).await?;
    if peca.drive_file_id.as_deref() == Some(&f.file_id) {
        return Ok(true); // já tinha ficado
    }
    if !passa_a_arte(f.mime_type.as_deref(), peca.drive_file_id.as_deref(), peca.file_type.as_deref()) {
        return Ok(false);
    }
    hub.escrever::<Gravado>(
        reqwest::Method::PATCH,
        &format!("marketing_creatives?id=eq.{peca_id}&select=id"),
        serde_json::json!({
            "drive_file_id": f.file_id,
            "drive_file_url": f.file_url,
            "file_name": f.file_name,
            "file_type": f.mime_type,
            "file_size": f.size,
            // A capa estável é a miniatura pelo id (capaDoCriativo.ts); a guardada fica vazia.
            "drive_thumbnail_url": serde_json::Value::Null,
        }),
    )
    .await?;
    Ok(true)
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn nome_da_pasta_igual_ao_do_hub() {
        assert_eq!(
            nome_da_pasta(" Reel Gel PRO ", "912c5b94-1111-4000-8000-000000000000"),
            "Reel Gel PRO — 912c5b"
        );
    }

    #[test]
    fn a_capa_le_se_como_tipo() {
        let t: TipoDeFicheiro = serde_json::from_str("\"capa\"").unwrap();
        assert_eq!(t, TipoDeFicheiro::Capa);
    }

    #[test]
    fn uma_ligacao_mais_rapida_sobe_o_limite() {
        let hub = ClienteDoHub::de_teste("");
        assert_eq!(limite_da_subida(&hub), LIMITE_POR_MEDIR);
        hub.bytes_por_segundo.store(12_500_000, Ordering::Relaxed); // 100 Mbit/s
        assert_eq!(limite_da_subida(&hub), 1_500_000_000);
        hub.bytes_por_segundo.store(1_000, Ordering::Relaxed); // uma medida lenta não o baixa
        assert_eq!(limite_da_subida(&hub), LIMITE_POR_MEDIR);
    }

    #[test]
    fn tipos_pela_extensao() {
        assert_eq!(tipo_mime(Path::new("C:/x/Final.MP4")), "video/mp4");
        assert_eq!(tipo_mime(Path::new("bruto.mov")), "video/quicktime");
        assert_eq!(tipo_mime(Path::new("Story.webp")), "image/webp");
        assert_eq!(tipo_mime(Path::new("projecto.hnestudio")), "application/octet-stream");
    }

    #[test]
    fn regra_da_arte_do_hub() {
        // Sem arte: o vídeo passa a ser a arte.
        assert!(passa_a_arte(Some("video/mp4"), None, None));
        assert!(passa_a_arte(Some("video/mp4"), Some(""), None));
        // Vídeo troca vídeo.
        assert!(passa_a_arte(Some("video/mp4"), Some("x"), Some("video/quicktime")));
        // Uma imagem troca uma imagem, e não rouba o lugar a um vídeo (a Foto avisa).
        assert!(passa_a_arte(Some("image/jpeg"), Some("x"), Some("image/png")));
        assert!(!passa_a_arte(Some("image/jpeg"), Some("x"), Some("video/mp4")));
        // Um vídeo não rouba a capa de imagem.
        assert!(!passa_a_arte(Some("video/mp4"), Some("x"), Some("image/png")));
        // Um ficheiro que não é imagem, vídeo nem PDF nunca é arte.
        assert!(!passa_a_arte(Some("application/octet-stream"), None, None));
    }

    #[test]
    fn le_a_resposta_do_upload() {
        let corpo = r#"{"fileId":"abc","fileName":"v1.mp4","fileUrl":"https://drive/abc","thumbnailUrl":null,"mimeType":"video/mp4","size":"1234"}"#;
        let f: FicheiroNoDrive = serde_json::from_str(corpo).unwrap();
        assert_eq!(f.file_id, "abc");
        assert_eq!(f.size, Some(1234));
        let corpo = r#"{"fileId":"abc","fileName":"v1.mp4","fileUrl":null,"mimeType":"video/mp4"}"#;
        let f: FicheiroNoDrive = serde_json::from_str(corpo).unwrap();
        assert_eq!(f.size, None);
    }
}
