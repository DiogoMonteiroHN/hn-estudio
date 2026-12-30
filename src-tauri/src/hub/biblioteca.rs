//! O módulo Biblioteca: as pastas do Marketing no Drive, as mesmas de Marketing › Biblioteca do Hub. Só lê: nada aqui
//! carrega, muda ou apaga no Drive.
//!
//! - Lista-se pela função do Hub (`google-drive-list`), com a conta de quem entrou: é ela que diz quem pode. Começa-se
//!   sempre na raiz do Marketing, e só se pede uma pasta que tenha vindo de uma lista abaixo dela.
//! - A função dá no máximo 100 de cada vez e não diz se há mais. Pedem-se pastas e ficheiros em separado, e uma lista cheia
//!   vai marcada como cortada, para o ecrã o dizer.
//! - A pasta «Criativos» da raiz é do fluxo das peças: não se mostra nem se descarrega, como no Hub.
//! - O Hub só vê o que passou por ele: o que alguém pôs directamente no Drive não vem na lista.

use std::collections::{BTreeSet, HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime};

use futures_util::stream::FuturesUnordered;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use tauri::Emitter;
use tokio_util::sync::CancellationToken;

use super::cliente::ClienteDoHub;
use super::config::{DRIVE_DO_MARKETING, PASTA_DOS_CRIATIVOS};
use super::descargas::{
    abrir_no_drive, confirmar_acesso, e_pagina, erro, ler, ler_ate, limpar_restos, miniatura, nome_seguro, numerar, parar, pedir_ao_drive, registos, ver_a_pasta, Activa, Alvo, Como,
    Erro, Fim, Lote, Progresso, Resultado, SeExistir, ESPERA,
};

/// O que a função do Hub dá de cada vez.
const POR_LISTA: usize = 100;
/// Até onde se percorre uma pasta com tudo o que tem dentro.
const PASTAS_NO_MAXIMO: usize = if cfg!(test) { 8 } else { 500 };
/// Quantas pastas se lêem ao mesmo tempo.
const PASTAS_AO_MESMO_TEMPO: usize = 4;
const TIPO_PASTA: &str = "application/vnd.google-apps.folder";
const TIPO_ATALHO: &str = "application/vnd.google-apps.shortcut";

// ── Ler do Hub ──

#[derive(Deserialize)]
struct Lista {
    files: Vec<NoDrive>,
}

/// Como a função do Hub o devolve.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NoDrive {
    id: String,
    name: String,
    #[serde(default)]
    mime_type: String,
    web_view_link: Option<String>,
    thumbnail_link: Option<String>,
    /// O Drive manda os números grandes como texto.
    size: Option<serde_json::Value>,
    created_time: Option<String>,
    modified_time: Option<String>,
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum Especie {
    Pasta,
    Ficheiro,
    /// Um documento do Google: não é um ficheiro, só se abre no Drive.
    DoGoogle,
    Atalho,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Item {
    pub id: String,
    pub nome: String,
    pub especie: Especie,
    pub mime: String,
    /// `PNG`, `MP4`… ou `?`.
    pub formato: String,
    pub tamanho: Option<u64>,
    pub criado: Option<String>,
    pub modificado: Option<String>,
    pub no_drive: String,
    /// Os nomes das pastas até lá, a partir da que se está a percorrer.
    pub caminho: Vec<String>,
    /// A pasta onde está.
    pub pai: String,
    #[serde(skip)]
    miniatura: Option<String>,
}

fn id_valido(id: &str) -> bool {
    !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// A extensão, em minúsculas, se o nome acabar numa.
fn extensao(nome: &str) -> Option<String> {
    let (base, e) = nome.rsplit_once('.')?;
    (!base.is_empty() && (1..=10).contains(&e.len()) && e.chars().all(|c| c.is_ascii_alphanumeric())).then(|| e.to_lowercase())
}

/// As extensões que se reconhecem: as que o ecrã separa por tipos (src/ecras/biblioteca/dados.ts) e parentes delas.
const CONHECIDAS: &[&str] = &[
    "jpg", "jpeg", "png", "webp", "psd", "psb", "svg", "ai", "eps", "pdf", "mp4", "mov", "mxf", "m4v", "mts", "wav", "mp3", "m4a", "aac", "flac", "gif", "tif", "tiff", "heic", "bmp", "avif", "arw",
    "cr2", "nef", "dng", "avi", "mkv", "webm", "mpg", "mpeg", "wmv", "ogg", "aiff", "aif", "wma", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "rtf", "odt", "ods", "odp", "md", "zip", "rar",
    "7z", "jfif",
    "heif", "hif", "opus", "oga", "ogv", "3gp",
];
/// Tipos que servem a muitos formatos: um .mogrt é um zip, um .cube é texto, um .xla é um Excel antigo. Um «Pacote.final» que seja zip fica com o nome que tem
/// no Drive: não se distingue de uma extensão que não se conheça, e estragar um .mogrt é pior.
const GENERICOS: [&str; 6] = ["application/zip", "application/x-zip-compressed", "text/plain", "application/msword", "application/vnd.ms-excel", "application/vnd.ms-powerpoint"];
/// O nome sem a extensão, e ela. Se o Drive diz ao certo o que é, tem de acabar numa que se reconheça: «Logo.final» é um PNG e
/// completa-se. Nos tipos genéricos vale a do nome, desde que não seja só algarismos, como em «Notas 30.12».
fn partir<'a>(nome: &'a str, mime: &str) -> (&'a str, Option<String>) {
    let do_mime = extensao_do_mime(mime).map(String::from);
    match extensao(nome) {
        Some(e) if do_mime.is_none() || CONHECIDAS.contains(&e.as_str()) || GENERICOS.contains(&mime) && e.chars().any(|c| c.is_ascii_alphabetic()) => (&nome[..nome.len() - e.len() - 1], Some(e)),
        _ => (nome, do_mime),
    }
}

/// Para um ficheiro que no Drive não tem extensão no nome.
fn extensao_do_mime(mime: &str) -> Option<&'static str> {
    Some(match mime {
        "image/jpeg" => "jpg",
        "image/png" => "png",
        "image/webp" => "webp",
        "image/gif" => "gif",
        "image/tiff" => "tif",
        "image/heic" | "image/heif" => "heic",
        "image/bmp" | "image/x-ms-bmp" => "bmp",
        "image/avif" => "avif",
        "image/svg+xml" => "svg",
        "image/vnd.adobe.photoshop" | "application/x-photoshop" => "psd",
        "application/pdf" => "pdf",
        "application/postscript" => "eps",
        "application/illustrator" => "ai",
        "video/mp4" => "mp4",
        "video/quicktime" => "mov",
        "video/x-m4v" => "m4v",
        "video/mp2t" => "mts",
        "application/mxf" | "video/mxf" => "mxf",
        "video/x-msvideo" | "video/avi" => "avi",
        "video/x-matroska" => "mkv",
        "video/webm" => "webm",
        "video/mpeg" => "mpg",
        "video/x-ms-wmv" => "wmv",
        "audio/mpeg" => "mp3",
        "audio/aac" | "audio/x-aac" => "aac",
        "audio/flac" | "audio/x-flac" => "flac",
        "audio/ogg" => "ogg",
        "audio/aiff" | "audio/x-aiff" => "aiff",
        "audio/wav" | "audio/x-wav" => "wav",
        "audio/mp4" | "audio/x-m4a" => "m4a",
        "application/zip" | "application/x-zip-compressed" => "zip",
        "application/msword" => "doc",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document" => "docx",
        "application/vnd.ms-excel" => "xls",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" => "xlsx",
        "application/vnd.ms-powerpoint" => "ppt",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation" => "pptx",
        "application/rtf" | "text/rtf" => "rtf",
        "text/csv" => "csv",
        "text/plain" => "txt",
        _ => return None,
    })
}

impl Item {
    fn novo(d: NoDrive, pai: &str) -> Option<Self> {
        if !id_valido(&d.id) {
            return None;
        }
        let especie = match d.mime_type.as_str() {
            TIPO_PASTA => Especie::Pasta,
            TIPO_ATALHO => Especie::Atalho,
            m if m.starts_with("application/vnd.google-apps.") => Especie::DoGoogle,
            _ => Especie::Ficheiro,
        };
        let formato = partir(&d.name, &d.mime_type).1.filter(|_| especie == Especie::Ficheiro);
        let sitio = if especie == Especie::Pasta { "drive/folders" } else { "file/d" };
        Some(Self {
            // Só um endereço do Google se abre no navegador; outro que cá viesse troca-se pelo feito com o id.
            no_drive: d.web_view_link.filter(|u| u.starts_with("https://drive.google.com/")).unwrap_or_else(|| format!("https://drive.google.com/{sitio}/{}", d.id)),
            tamanho: d.size.and_then(|s| s.as_u64().or_else(|| s.as_str()?.parse().ok())),
            id: d.id,
            nome: d.name,
            especie,
            mime: d.mime_type,
            formato: formato.map_or("?".into(), |f| f.to_uppercase()),
            criado: d.created_time,
            modificado: d.modified_time,
            caminho: vec![],
            miniatura: d.thumbnail_link,
            pai: pai.into(),
        })
    }

    /// O nome no disco, sem a extensão, e a extensão com o ponto.
    fn no_disco(&self) -> (String, String) {
        let (base, e) = partir(&self.nome, &self.mime);
        (nome_seguro(base), e.map(|e| format!(".{e}")).unwrap_or_default())
    }

    fn alvo(&self, dentro: PathBuf) -> Alvo {
        let (base, ext) = self.no_disco();
        Alvo { id: self.id.clone(), drive_id: self.id.clone(), tamanho: self.tamanho, dentro, base, ext, n: 1 }
    }
}

/// O que já veio de uma lista. Só disto se abre, mostra ou descarrega: nenhum id chega ao Hub sem ter vindo dele.
static VISTOS: Mutex<Option<HashMap<String, Item>>> = Mutex::new(None);

fn visto(id: &str) -> Result<Item, Erro> {
    VISTOS.lock().unwrap().as_ref().and_then(|v| v.get(id).cloned()).ok_or_else(|| erro("nao_existe", ""))
}

/// Uma lista da função do Hub, e se veio cheia. Na raiz sai sem «Criativos», a do fluxo das peças; mais abaixo, uma com esse nome é uma pasta como as outras.
async fn listar(hub: &ClienteDoHub, pasta: &str, tipo: &str) -> Result<(Vec<Item>, bool), Erro> {
    let mut vez = 0;
    let lista: Lista = loop {
        let corpo = serde_json::json!({ "folderId": pasta, "type": tipo, "department_code": DRIVE_DO_MARKETING });
        let (estado, texto) = match hub.funcao_com_estado("google-drive-list", corpo).await {
            Ok(l) => break l,
            Err(e) => e,
        };
        let falha = match estado {
            0 if !hub.tem_sessao().await => erro("sem_sessao", texto),
            0 => erro("sem_rede", texto),
            401 => erro("sem_sessao", texto),
            403 => erro("sem_permissao", texto),
            // Por ligar no Hub, ou com a autorização do Google caducada: só quem gere o Hub o resolve.
            _ if texto.contains("não está ligado") || texto.contains("refresh token") => erro("drive_desligado", texto),
            _ => erro("hub", texto),
        };
        vez += 1;
        if vez == 2 || !(falha.codigo == "sem_rede" || estado >= 500 && falha.codigo == "hub") {
            return Err(falha);
        }
        tokio::time::sleep(ESPERA).await;
    };
    let cheia = lista.files.len() >= POR_LISTA;
    let na_raiz = RAIZES.lock().unwrap().contains(pasta);
    let itens: Vec<Item> = lista.files.into_iter().filter_map(|d| Item::novo(d, pasta)).filter(|i| !(na_raiz && i.especie == Especie::Pasta && i.nome == PASTA_DOS_CRIATIVOS)).collect();
    VISTOS.lock().unwrap().get_or_insert_default().extend(itens.iter().map(|i| (i.id.clone(), i.clone())));
    Ok((itens, cheia))
}

#[derive(Deserialize)]
struct Ligacao {
    root_folder_id: Option<String>,
    has_access_token: Option<bool>,
}

/// As que o Hub já deu como pasta do Marketing: é uma, mas pode mudar com o programa aberto.
static RAIZES: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());

/// A pasta do Marketing no Drive, como o Hub a tem configurada.
async fn raiz(hub: &ClienteDoHub) -> Result<String, Erro> {
    let l: Vec<Ligacao> = ler(hub, &format!("department_drive_status?select=root_folder_id,has_access_token&department_code=eq.{DRIVE_DO_MARKETING}")).await?;
    let Some(l) = l.into_iter().next() else {
        confirmar_acesso(hub).await?;
        return Err(erro("drive_desligado", ""));
    };
    if l.has_access_token != Some(true) {
        return Err(erro("drive_desligado", ""));
    }
    let r = l.root_folder_id.filter(|r| id_valido(r)).ok_or_else(|| erro("sem_raiz", ""))?;
    RAIZES.lock().unwrap().insert(r.clone());
    Ok(r)
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Pasta {
    pub id: String,
    pub no_drive: String,
    pub pastas: Vec<Item>,
    pub ficheiros: Vec<Item>,
    /// A lista veio cheia: pode haver mais do que se vê.
    pub pastas_cortadas: bool,
    pub ficheiros_cortados: bool,
}

async fn ver(hub: &ClienteDoHub, id: &str) -> Result<Pasta, Erro> {
    let ((pastas, pastas_cortadas), (ficheiros, ficheiros_cortados)) = tokio::try_join!(listar(hub, id, "folders"), listar(hub, id, "files"))?;
    if pastas.is_empty() && ficheiros.is_empty() {
        // Uma pasta que foi para o lixo também vem vazia: vê-se se ainda está onde estava.
        if let Ok(p) = visto(id) {
            let (irmas, cheia) = listar(hub, &p.pai, "folders").await?;
            if !cheia && !irmas.iter().any(|i| i.id == id) {
                return Err(erro("nao_existe", ""));
            }
        }
    }
    Ok(Pasta { id: id.into(), no_drive: format!("https://drive.google.com/drive/folders/{id}"), pastas, ficheiros, pastas_cortadas, ficheiros_cortados })
}

/// O que está numa pasta; sem `id`, na do Marketing.
pub async fn abrir_pasta(hub: &ClienteDoHub, id: Option<&str>) -> Result<Pasta, Erro> {
    let id = match id {
        Some(id) => visto(id).ok().filter(|p| p.especie == Especie::Pasta).ok_or_else(|| erro("nao_existe", ""))?.id,
        None => raiz(hub).await?,
    };
    ver(hub, &id).await
}

// ── Percorrer uma pasta com tudo o que tem dentro ──

/// Uma pasta de que não se sabe tudo o que tem.
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct PorVer {
    pub id: String,
    pub caminho: Vec<String>,
    /// `cortada` (lista cheia), `limite` (pastas a mais) ou o código do que falhou.
    pub codigo: &'static str,
}

#[derive(Clone, Debug, Default, Serialize, PartialEq)]
pub struct Percurso {
    pub pastas: Vec<Item>,
    pub ficheiros: Vec<Item>,
    pub por_ver: Vec<PorVer>,
    pub parado: bool,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Andamento {
    pub procura_id: String,
    pub pastas: usize,
    pub ficheiros: usize,
}

/// O que cada pasta deu, para não a pedir outra vez.
type Lidas = Mutex<HashMap<String, Result<Pasta, Erro>>>;

/// `pasta`: por onde se começa. Os caminhos contam-se a partir dela, sem o nome dela.
async fn percorrer(hub: &ClienteDoHub, pasta: &str, ja_lidas: &Lidas, parar: &CancellationToken, avisar: &(dyn Fn(usize, usize) + Send + Sync)) -> Result<Percurso, Erro> {
    let mut fila = VecDeque::from([(pasta.to_string(), Vec::<String>::new())]);
    let mut ja: HashSet<String> = HashSet::from([pasta.to_string()]);
    let (mut r, mut a_ler, mut lidas) = (Percurso::default(), FuturesUnordered::new(), 0);
    loop {
        while a_ler.len() < PASTAS_AO_MESMO_TEMPO && lidas < PASTAS_NO_MAXIMO {
            let Some((id, caminho)) = fila.pop_front() else { break };
            lidas += 1;
            a_ler.push(async move {
                let antes = ja_lidas.lock().unwrap().get(&id).cloned();
                let v = match antes {
                    Some(v) => v,
                    None => {
                        let v = ver(hub, &id).await;
                        ja_lidas.lock().unwrap().insert(id.clone(), v.clone());
                        v
                    }
                };
                (id, caminho, v)
            });
        }
        let feita = tokio::select! {
            biased;
            _ = parar.cancelled() => {
                r.parado = true;
                break;
            }
            f = a_ler.next() => f,
        };
        let Some((id, caminho, v)) = feita else { break };
        match v {
            Ok(p) => {
                if p.pastas_cortadas || p.ficheiros_cortados {
                    r.por_ver.push(PorVer { id, caminho: caminho.clone(), codigo: "cortada" });
                }
                let com_caminho = |mut i: Item| {
                    i.caminho = caminho.clone();
                    i
                };
                r.ficheiros.extend(p.ficheiros.into_iter().map(com_caminho));
                for i in p.pastas.into_iter().map(com_caminho) {
                    if ja.insert(i.id.clone()) {
                        fila.push_back((i.id.clone(), [caminho.as_slice(), std::slice::from_ref(&i.nome)].concat()));
                        r.pastas.push(i);
                    }
                }
                avisar(r.pastas.len(), r.ficheiros.len());
            }
            // Sem conta ou sem acesso nada mais se lê; e se a primeira falhou, não há o que mostrar.
            Err(e) if id == pasta || ["sem_sessao", "sem_permissao", "drive_desligado"].contains(&e.codigo) => return Err(e),
            Err(e) => r.por_ver.push(PorVer { id, caminho, codigo: e.codigo }),
        }
    }
    if !r.parado {
        r.por_ver.extend(fila.into_iter().map(|(id, caminho)| PorVer { id, caminho, codigo: "limite" }));
    }
    // Chegam pela ordem em que o Hub respondeu; a mesma pasta tem de dar sempre a mesma lista.
    let ordem = |i: &Item| (i.caminho.clone(), i.nome.to_lowercase(), i.id.clone());
    r.pastas.sort_by_cached_key(ordem);
    r.ficheiros.sort_by_cached_key(ordem);
    r.por_ver.sort_by(|a, b| a.caminho.cmp(&b.caminho));
    Ok(r)
}

// ── Mostrar ──

/// O que vem inteiro para mostrar: a miniatura do Drive perde a transparência, e um logótipo branco deixava de se ver.
const DESENHAM_SE: [&str; 4] = ["PNG", "SVG", "WEBP", "GIF"];
const INTEIRO_ATE: u64 = if cfg!(test) { 1000 } else { 1 << 20 };
const LIMITE_DA_IMAGEM: usize = 10 << 20;

/// O endereço da miniatura dado pelo Drive, com a largura pedida. Só o dos servidores de imagens do Google.
fn endereco_da_miniatura(hub: &ClienteDoHub, url: &str, largura: u32) -> Option<String> {
    let u = reqwest::Url::parse(url).ok()?;
    let do_google = u.scheme() == "https" && u.host_str().is_some_and(|h| h.ends_with(".googleusercontent.com"));
    if !do_google && !(cfg!(test) && url.starts_with(&hub.base)) {
        return None;
    }
    Some(match url.rsplit_once("=s") {
        Some((antes, n)) if !n.is_empty() && n.chars().all(|c| c.is_ascii_digit()) => format!("{antes}=s{largura}"),
        _ => url.into(),
    })
}

/// A imagem de um ficheiro já listado, para o cartão ou, em `grande`, para a ficha dele.
pub async fn amostra(hub: &ClienteDoHub, id: &str, grande: bool) -> Result<Vec<u8>, Erro> {
    let i = visto(id)?;
    if i.especie == Especie::Pasta {
        return Err(erro("sem_miniatura", ""));
    }
    let largura = if grande { 1600 } else { 480 };
    if DESENHAM_SE.contains(&i.formato.as_str()) && i.tamanho.is_some_and(|t| t <= INTEIRO_ATE) {
        match abrir_no_drive(hub, id).await {
            Ok(r) => return ler_ate(r, LIMITE_DA_IMAGEM).await,
            Err(e) if e.codigo == "sem_rede" => return Err(e),
            Err(_) => {} // sem partilha por ligação ainda pode haver miniatura
        }
    }
    if let Some(url) = i.miniatura.as_deref().and_then(|u| endereco_da_miniatura(hub, u, largura)) {
        // O endereço caduca ao fim de umas horas; aí vale o que se faz com o id.
        if let Ok(r) = pedir_ao_drive(hub, &url).await {
            if r.status().is_success() && !e_pagina(&r) {
                return ler_ate(r, LIMITE_DA_IMAGEM).await;
            }
        }
    }
    ler_ate(miniatura(hub, id, largura).await?, LIMITE_DA_IMAGEM).await
}

// ── Descarregar ──

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct Pedido1 {
    pub id: String,
    /// Ao repetir os que faltaram: a pasta, dentro da escolhida, onde fica.
    #[serde(default)]
    pub dentro: String,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Pedido {
    pub descarga_id: String,
    /// Ficheiros e pastas; uma pasta vai com tudo o que tem dentro.
    pub itens: Vec<Pedido1>,
    /// Ao repetir os que faltaram: os nomes que os outros desta descarga já têm.
    #[serde(default)]
    pub ocupados: Vec<String>,
    pub pasta: PathBuf,
    pub se_existir: Option<SeExistir>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct FimDaDescarga {
    #[serde(flatten)]
    pub fim: Fim,
    /// As pastas de que não se descarregou tudo, com o caminho a partir da escolhida.
    pub por_ver: Vec<PorVer>,
}

#[derive(Clone, Default)]
struct Plano {
    a_trazer: Vec<(Item, PathBuf)>,
    falhados: Vec<Resultado>,
    por_ver: Vec<PorVer>,
}

/// Um caminho vindo do ecrã, com cada pasta tornada segura: nunca sai da escolhida.
fn por_dentro<'a>(partes: impl IntoIterator<Item = &'a str>) -> PathBuf {
    partes.into_iter().filter(|p| !p.is_empty()).map(nome_seguro).collect()
}
fn do_ecra(dentro: &str) -> PathBuf {
    por_dentro(dentro.split(['/', '\\']))
}

/// As pastas onde está, da mais próxima à do Marketing, pelo que o Hub disse da última vez.
fn acima(i: &Item) -> Vec<String> {
    let mut v = vec![i.pai.clone()];
    while let Some(p) = visto(&v[v.len() - 1]).ok().map(|x| x.pai).filter(|p| !v.contains(p)) {
        v.push(p);
    }
    v
}

/// O que se vai trazer, lido outra vez do Hub: um ficheiro que saiu entretanto já não se descarrega.
/// O que já vai dentro de uma pasta escolhida não vai também solto; decide-se pelo que lá está agora, e não pelo que o ecrã viu.
async fn planear(hub: &ClienteDoHub, itens: &[Pedido1], parar: &CancellationToken) -> Result<Plano, Erro> {
    let mut plano = Plano::default();
    let mut lidas: HashMap<String, Result<(Vec<Item>, bool), Erro>> = HashMap::new();
    // Cada pasta lê-se uma vez por pedido, mesmo que esteja dentro de outra também escolhida.
    let ja_lidas = Lidas::default();
    let mut percursos: Vec<(Item, PathBuf, Result<Percurso, Erro>)> = vec![];
    for p in itens {
        if let Some(i) = visto(&p.id).ok().filter(|i| i.especie == Especie::Pasta && !percursos.iter().any(|(x, ..)| x.id == i.id)) {
            let r = percorrer(hub, &i.id, &ja_lidas, parar, &|_, _| {}).await;
            if let Err(e) = &r {
                if ["sem_sessao", "sem_permissao", "drive_desligado"].contains(&e.codigo) {
                    return Err(e.clone());
                }
            }
            percursos.push((i, do_ecra(&p.dentro), r));
        }
    }
    // Primeiro as de cima: cada ficheiro vai uma vez, no sítio mais completo.
    percursos.sort_by_cached_key(|(i, ..)| acima(i).len());
    // O que está abaixo de uma pasta escolhida vai para o lugar que tem nela, mesmo que ela não o tenha chegado a ver.
    let mut bases: HashMap<String, PathBuf> = HashMap::new();
    let lugar = |i: &Item, bases: &HashMap<String, PathBuf>, dentro: PathBuf| {
        let mut nomes = vec![];
        for id in acima(i) {
            if let Some(b) = bases.get(&id) {
                return nomes.iter().rev().fold(b.clone(), |b, n: &String| b.join(n));
            }
            nomes.extend(visto(&id).map(|x| nome_seguro(&x.nome)));
        }
        dentro
    };
    let (mut postos, mut por_ler) = (HashSet::new(), HashMap::new());
    // Está debaixo de uma pasta que ficou por ler? Então espera por ela: o aviso diz qual é, e ao repetir vem tudo no sítio.
    let espera = |i: &Item, por_ler: &HashMap<String, bool>| acima(i).iter().any(|id| por_ler.get(id) == Some(&true));
    for (i, dentro, r) in percursos {
        let base = lugar(&i, &bases, dentro).join(nome_seguro(&i.nome));
        bases.insert(i.id.clone(), base.clone());
        if espera(&i, &por_ler) {
            continue;
        }
        let r = r.unwrap_or_else(|e| Percurso { por_ver: vec![PorVer { id: i.id, caminho: vec![], codigo: e.codigo }], ..Percurso::default() });
        for f in r.ficheiros.into_iter().filter(|f| postos.insert(f.id.clone())) {
            let dentro = base.join(por_dentro(f.caminho.iter().map(String::as_str)));
            match f.especie {
                Especie::Ficheiro => plano.a_trazer.push((f, dentro)),
                _ => plano.falhados.push(Resultado { id: f.id, nome: dentro.join(nome_seguro(&f.nome)).to_string_lossy().into_owned(), como: Como::Falhou, erro: Some(erro("so_no_drive", "")) }),
            }
        }
        // Uma que ficou por ler aqui pode ter-se lido a partir de outra.
        let leu = |v: &PorVer| v.codigo != "cortada" && ja_lidas.lock().unwrap().get(&v.id).is_some_and(Result::is_ok);
        for v in r.por_ver {
            if !leu(&v) && !por_ler.contains_key(&v.id) {
                let onde = base.join(por_dentro(v.caminho.iter().map(String::as_str)));
                plano.por_ver.push(PorVer { caminho: partes(&onde), ..v.clone() });
                // Uma lista cheia ou uma pasta que já não existe não se repetem: não se espera por elas.
                por_ler.insert(v.id, !["cortada", "nao_existe"].contains(&v.codigo));
            }
        }
    }
    for p in itens {
        let falhou = |i: Option<&Item>, e: Erro| {
            let nome = i.map(|i| do_ecra(&p.dentro).join(nome_seguro(&i.nome)).to_string_lossy().into_owned());
            Resultado { id: p.id.clone(), nome: nome.unwrap_or_default(), como: Como::Falhou, erro: Some(e) }
        };
        let Ok(i) = visto(&p.id) else {
            plano.falhados.push(falhou(None, erro("nao_existe", "")));
            continue;
        };
        if i.especie == Especie::Pasta {
            continue;
        }
        if postos.contains(&i.id) || espera(&i, &por_ler) {
            continue;
        }
        if i.especie != Especie::Ficheiro {
            plano.falhados.push(falhou(Some(&i), erro("so_no_drive", "")));
            continue;
        }
        if !lidas.contains_key(&i.pai) {
            lidas.insert(i.pai.clone(), listar(hub, &i.pai, "files").await);
        }
        let dentro = lugar(&i, &bases, do_ecra(&p.dentro));
        match &lidas[&i.pai] {
            Err(e) if ["sem_sessao", "sem_permissao", "drive_desligado", "sem_rede"].contains(&e.codigo) => return Err(e.clone()),
            Err(e) => plano.falhados.push(falhou(Some(&i), e.clone())),
            Ok((agora, cheia)) => match agora.iter().find(|x| x.id == i.id) {
                Some(x) => plano.a_trazer.push((x.clone(), dentro)),
                // Numa lista cheia, pode ter passado para depois do que se vê.
                None if *cheia => plano.a_trazer.push((i, dentro)),
                None => plano.falhados.push(falhou(Some(&i), erro("nao_existe", ""))),
            },
        }
    }
    Ok(plano)
}
fn partes(c: &Path) -> Vec<String> {
    c.iter().map(|p| p.to_string_lossy().into_owned()).collect()
}

/// O plano de uma pergunta «já existem» à espera de resposta: uma pasta grande não se percorre duas vezes.
static POR_RESPONDER: Mutex<Option<(String, Plano, Instant)>> = Mutex::new(None);
const RESPOSTA_ATE: Duration = Duration::from_secs(600);

pub async fn descarregar(hub: &ClienteDoHub, p: &Pedido, registos: &Path, avisar: &(dyn Fn(Progresso) + Send + Sync)) -> Result<FimDaDescarga, Erro> {
    ver_a_pasta(&p.pasta)?;
    let activa = Activa::nova(&p.descarga_id, registos);
    let chave = serde_json::to_string(&p.itens).unwrap_or_default();
    let guardado = POR_RESPONDER.lock().unwrap().take().filter(|(c, _, q)| p.se_existir.is_some() && *c == chave && q.elapsed() < RESPOSTA_ATE);
    let tudo_parado = || FimDaDescarga {
        fim: Fim::Acabou {
            pasta: p.pasta.to_string_lossy().into_owned(),
            ficheiros: p
                .itens
                .iter()
                .map(|x| {
                    let nome = visto(&x.id).map(|i| do_ecra(&x.dentro).join(nome_seguro(&i.nome)).to_string_lossy().into_owned()).unwrap_or_default();
                    Resultado { id: x.id.clone(), nome, como: Como::Parado, erro: None }
                })
                .collect(),
        },
        por_ver: vec![],
    };
    let plano = match guardado {
        Some((_, plano, _)) => plano,
        None => tokio::select! {
            biased;
            _ = activa.parar.cancelled() => return Ok(tudo_parado()),
            x = planear(hub, &p.itens, &activa.parar) => x?,
        },
    };
    if activa.parar.is_cancelled() {
        return Ok(tudo_parado()); // parou a meio de percorrer: o plano está incompleto
    }
    let mut alvos: Vec<Alvo> = plano.a_trazer.iter().map(|(i, dentro)| i.alvo(dentro.clone())).collect();
    numerar(&mut alvos, &p.ocupados);
    let fim = activa.descarregar(hub, &Lote { pasta: &p.pasta, se_existir: p.se_existir }, alvos, plano.falhados.clone(), avisar).await?;
    let por_ver = plano.por_ver.clone();
    if matches!(fim, Fim::JaExistem { .. }) {
        *POR_RESPONDER.lock().unwrap() = Some((chave, plano, Instant::now()));
    }
    Ok(FimDaDescarga { fim, por_ver })
}

/// A cópia de um ficheiro para abrir num módulo. O original do Drive nunca se abre.
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Copia {
    /// `null` se se mandou parar.
    pub caminho: Option<String>,
}

/// A data do Drive, posta também na cópia: uma cópia com o mesmo tamanho e a mesma data não foi mexida, e serve outra vez.
fn data_de(i: &Item) -> Option<SystemTime> {
    chrono::DateTime::parse_from_rfc3339(i.modificado.as_deref()?).ok().map(SystemTime::from)
}
fn e_a_mesma(caminho: &Path, i: &Item) -> bool {
    let (Ok(m), Some(data)) = (caminho.metadata(), data_de(i)) else { return false };
    let igual = |t: SystemTime| t.duration_since(data).or_else(|_| data.duration_since(t)).is_ok_and(|d| d < Duration::from_secs(2));
    m.is_file() && Some(m.len()) == i.tamanho && m.modified().is_ok_and(igual)
}

pub async fn copiar(hub: &ClienteDoHub, descarga_id: &str, id: &str, pasta: &Path, registos: &Path, avisar: &(dyn Fn(Progresso) + Send + Sync)) -> Result<Copia, Erro> {
    let activa = Activa::nova(descarga_id, registos);
    let parado = Ok(Copia { caminho: None });
    let pedido = [Pedido1 { id: id.into(), dentro: String::new() }];
    let mut plano = tokio::select! {
        biased;
        _ = activa.parar.cancelled() => return parado,
        x = planear(hub, &pedido, &activa.parar) => x?,
    };
    let Some((item, dentro)) = plano.a_trazer.pop() else {
        return Err(plano.falhados.pop().and_then(|f| f.erro).unwrap_or_else(|| erro("nao_existe", "")));
    };
    std::fs::create_dir_all(pasta).map_err(|e| erro("disco", e))?;
    let mut alvo = item.alvo(dentro);
    loop {
        let c = pasta.join(alvo.nome(alvo.n));
        if c.symlink_metadata().is_err() {
            break;
        }
        if e_a_mesma(&c, &item) {
            return Ok(Copia { caminho: Some(c.to_string_lossy().into_owned()) });
        }
        alvo.n += 1;
    }
    let lote = Lote { pasta, se_existir: Some(SeExistir::OutroNome) };
    let Fim::Acabou { ficheiros, .. } = activa.descarregar(hub, &lote, vec![alvo], vec![], avisar).await? else { return parado };
    match ficheiros.into_iter().next() {
        Some(Resultado { como: Como::Descarregado, nome, .. }) => {
            let c = pasta.join(nome);
            // Se a data não ficar, da próxima vez faz-se outra cópia.
            if let Some(d) = data_de(&item) {
                let _ = std::fs::File::options().write(true).open(&c).and_then(|f| f.set_modified(d));
            }
            Ok(Copia { caminho: Some(c.to_string_lossy().into_owned()) })
        }
        Some(Resultado { erro: Some(e), .. }) => Err(e),
        _ => parado,
    }
}

// ── Comandos para o ecrã ──

/// O que está numa pasta do Marketing; sem `id`, na primeira.
#[tauri::command]
pub async fn hub_biblioteca_pasta(app: tauri::AppHandle, hub: tauri::State<'_, ClienteDoHub>, id: Option<String>) -> Result<Pasta, Erro> {
    limpar_restos(&registos(&app));
    abrir_pasta(&hub, id.as_deref()).await
}

/// Tudo o que está abaixo de uma pasta, para procurar nas subpastas. O andamento chega por `hub://biblioteca-procura`.
#[tauri::command]
pub async fn hub_biblioteca_percorrer(app: tauri::AppHandle, hub: tauri::State<'_, ClienteDoHub>, procura_id: String, id: Option<String>) -> Result<Percurso, Erro> {
    let activa = Activa::nova(&procura_id, &registos(&app));
    let pasta = match id {
        Some(id) => visto(&id)?.id,
        None => raiz(&hub).await?,
    };
    percorrer(&hub, &pasta, &Lidas::default(), &activa.parar, &|pastas, ficheiros| {
        let _ = app.emit("hub://biblioteca-procura", Andamento { procura_id: procura_id.clone(), pastas, ficheiros });
    })
    .await
}

/// Os bytes da imagem de um ficheiro já listado.
#[tauri::command]
pub async fn hub_biblioteca_amostra(hub: tauri::State<'_, ClienteDoHub>, id: String, grande: bool) -> Result<tauri::ipc::Response, Erro> {
    amostra(&hub, &id, grande).await.map(tauri::ipc::Response::new)
}

/// Descarrega ficheiros e pastas para a pasta escolhida. O progresso chega por `hub://biblioteca-descarga`.
#[tauri::command]
pub async fn hub_biblioteca_descarregar(app: tauri::AppHandle, hub: tauri::State<'_, ClienteDoHub>, pedido: Pedido) -> Result<FimDaDescarga, Erro> {
    descarregar(&hub, &pedido, &registos(&app), &|x| {
        let _ = app.emit("hub://biblioteca-descarga", x);
    })
    .await
}

/// Põe uma cópia em Documentos › HN Estúdio › Biblioteca, para a abrir num módulo. O progresso chega pelo mesmo aviso.
#[tauri::command]
pub async fn hub_biblioteca_copiar(app: tauri::AppHandle, hub: tauri::State<'_, ClienteDoHub>, descarga_id: String, id: String) -> Result<Copia, Erro> {
    let pasta = crate::ensaio::pasta_nos_documentos(&app).map_err(|e| erro("disco", e))?.join("Biblioteca");
    copiar(&hub, &descarga_id, &id, &pasta, &registos(&app), &|x| {
        let _ = app.emit("hub://biblioteca-descarga", x);
    })
    .await
}

/// Pára uma descarga ou uma procura: o que já estava completo fica, o que ia a meio apaga-se.
#[tauri::command]
pub fn hub_biblioteca_parar(id: String) {
    parar(&id);
}

#[cfg(test)]
mod testes;
