//! O módulo Marcas: as marcas que a pessoa pode ver, a ficha de cada uma e a descarga dos ficheiros. Só lê do Hub, onde as
//! marcas continuam a ser geridas.
//!
//! - A lista é a mesma do Hub (`marketing_marcas_resumo`). Sem acesso ao Marketing o Hub devolve zero linhas em vez de
//!   um erro, por isso uma lista vazia só vale depois de `has_module_permission` dizer que a conta tem acesso.
//! - Os ficheiros vêm do Drive pelo link público, como no Hub. Acima de uns 100 MB o Drive responde primeiro com uma página
//!   de aviso, com um formulário «descarregar mesmo assim».
//! - A capa, as legendas e o Vídeo lêem a marca por `marca.rs`, que não muda.
//!
//! Os erros vão para o ecrã com um código, para ele os dizer nas cinco línguas.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Mutex, Once};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use tauri::Emitter;
use tokio::io::AsyncWriteExt;
use tokio_util::sync::CancellationToken;

use super::cliente::{explicar_erro, sem_resposta, ClienteDoHub};
use super::config::CHAVE_PUBLICA;
use super::marca::{formato_do_ficheiro, validar_codigo, validar_id};

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Erro {
    pub codigo: &'static str,
    /// O que o Hub, o Drive ou o Windows disseram; pode vir vazio.
    pub detalhe: String,
}

fn erro(codigo: &'static str, detalhe: impl ToString) -> Erro {
    Erro { codigo, detalhe: detalhe.to_string() }
}

// ── Ler do Hub ──

/// `GET /rest/v1/<caminho>`, com o motivo da falha em código. Repete uma vez se não houver resposta.
pub(super) async fn ler<T: DeserializeOwned>(hub: &ClienteDoHub, caminho: &str) -> Result<T, Erro> {
    let s = match hub.sessao_valida().await {
        Ok(s) => s,
        // Sem rede a sessão fica guardada; recusada ou por entrar, não há.
        Err(e) => return Err(erro(if hub.tem_sessao().await { "sem_rede" } else { "sem_sessao" }, e)),
    };
    let pedir = || {
        hub.http
            .get(format!("{}/rest/v1/{caminho}", hub.base))
            .header("apikey", CHAVE_PUBLICA)
            .bearer_auth(&s.token)
            .timeout(Duration::from_secs(60))
            .send()
    };
    let r = match pedir().await {
        Ok(r) => r,
        Err(_) => {
            tokio::time::sleep(ESPERA).await;
            pedir().await.map_err(|e| erro("sem_rede", sem_resposta(&e)))?
        }
    };
    let estado = r.status().as_u16();
    let texto = r.text().await.map_err(|e| erro("sem_rede", sem_resposta(&e)))?;
    match estado {
        200..=299 => serde_json::from_str(&texto).map_err(|e| erro("hub", e)),
        401 => Err(erro("sem_sessao", explicar_erro(estado, &texto))),
        403 => Err(erro("sem_permissao", explicar_erro(estado, &texto))),
        _ => Err(erro("hub", explicar_erro(estado, &texto))),
    }
}

/// O Hub não devolveu linhas: foi por não haver, ou por a conta não as poder ver?
pub(super) async fn confirmar_acesso(hub: &ClienteDoHub) -> Result<(), Erro> {
    let s = hub.sessao_valida().await.map_err(|e| erro("sem_sessao", e))?;
    let pode: Option<bool> =
        ler(hub, &format!("rpc/has_module_permission?_user_id={}&_module_name=marketing&_permission_type=can_access", s.utilizador_id)).await?;
    if pode == Some(true) { Ok(()) } else { Err(erro("sem_permissao", "")) }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct MarcaResumida {
    pub codigo: String,
    pub nome: String,
    pub sigla: Option<String>,
    pub cor_fundo: Option<String>,
    pub cor_letra: Option<String>,
    /// As contas da marca, já numa frase («Conta A · Conta B»).
    pub contas: Option<String>,
    pub cores: Vec<Option<String>>,
    pub seccoes_com_ficheiros: Vec<String>,
    pub licencas_a_caducar: i64,
    pub licencas_caducadas: i64,
}

pub async fn listar(hub: &ClienteDoHub) -> Result<Vec<MarcaResumida>, Erro> {
    let marcas: Vec<MarcaResumida> = ler(hub, "rpc/marketing_marcas_resumo").await?;
    if marcas.is_empty() {
        confirmar_acesso(hub).await?;
    }
    Ok(marcas)
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Cor {
    pub id: String,
    pub nome: Option<String>,
    pub grupo: Option<String>,
    pub hex: Option<String>,
    pub rgb: Option<String>,
    pub cmyk: Option<String>,
    pub pantone: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
struct Linha {
    id: String,
    seccao: String,
    nome: Option<String>,
    uso: Option<String>,
    drive_file_id: Option<String>,
    link_url: Option<String>,
    mime_type: Option<String>,
    tamanho: Option<u64>,
    ficheiro_original: Option<String>,
    formato: Option<String>,
    licenca_url: Option<String>,
    licenca_valida_ate: Option<String>,
    licenca_nota: Option<String>,
}

impl Linha {
    fn formato(&self) -> String {
        formato_do_ficheiro(self.formato.as_deref(), self.ficheiro_original.as_deref(), self.mime_type.as_deref())
    }
    fn no_drive(&self) -> Option<&str> {
        self.drive_file_id.as_deref().filter(|d| !d.is_empty() && d.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'))
    }
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Ficheiro {
    pub id: String,
    pub seccao: String,
    pub nome: String,
    pub uso: Option<String>,
    pub formato: String,
    pub tamanho: Option<u64>,
    /// A página do ficheiro no Drive. Sem ela, o registo do Hub é só uma ligação (`ligacao`) e não há o que descarregar.
    pub no_drive: Option<String>,
    pub ligacao: Option<String>,
    pub licenca_url: Option<String>,
    /// AAAA-MM-DD
    pub licenca_valida_ate: Option<String>,
    pub licenca_nota: Option<String>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct CampoDaVoz {
    pub codigo: String,
    /// Como o Hub lhe chama; o ecrã traduz os que conhece.
    pub nome: String,
    pub texto: String,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Ficha {
    pub codigo: String,
    pub nome: String,
    pub sigla: Option<String>,
    pub cor_fundo: Option<String>,
    pub cor_letra: Option<String>,
    pub voz: Vec<CampoDaVoz>,
    pub cores: Vec<Cor>,
    pub ficheiros: Vec<Ficheiro>,
}

#[derive(Deserialize)]
struct LinhaDaMarca {
    codigo: String,
    nome: String,
    sigla: Option<String>,
    cor_fundo: Option<String>,
    cor_letra: Option<String>,
    tom_de_voz: Option<String>,
    voz: Option<serde_json::Map<String, serde_json::Value>>,
}

#[derive(Deserialize)]
struct NomeDoCampo {
    codigo: String,
    nome: String,
}

/// Os campos escritos, pela ordem do Hub; um que o Hub não listou vai no fim. Sem nenhum, o texto antigo, num só bloco.
fn montar_voz(m: &LinhaDaMarca, campos: &[NomeDoCampo]) -> Vec<CampoDaVoz> {
    let escritos = m.voz.clone().unwrap_or_default();
    let texto = |k: &str| escritos.get(k).and_then(|v| v.as_str()).map(str::trim).filter(|t| !t.is_empty()).map(String::from);
    let mut voz: Vec<CampoDaVoz> =
        campos.iter().filter_map(|c| Some(CampoDaVoz { codigo: c.codigo.clone(), nome: c.nome.clone(), texto: texto(&c.codigo)? })).collect();
    for k in escritos.keys().filter(|k| !campos.iter().any(|c| c.codigo == **k)) {
        voz.extend(texto(k).map(|t| CampoDaVoz { codigo: k.clone(), nome: k.replace('_', " "), texto: t }));
    }
    if voz.is_empty() {
        voz.extend(m.tom_de_voz.as_deref().map(str::trim).filter(|t| !t.is_empty()).map(|t| CampoDaVoz {
            codigo: "tom_de_voz".into(),
            nome: "Tom de voz".into(),
            texto: t.into(),
        }));
    }
    voz
}

/// O Hub não dá mais de 1000 linhas de uma vez.
const PAGINA: usize = 1000;

async fn ler_ficheiros(hub: &ClienteDoHub, codigo: &str) -> Result<Vec<Linha>, Erro> {
    let mut linhas: Vec<Linha> = Vec::new();
    loop {
        let mais: Vec<Linha> = ler(hub, &format!("marketing_marca_ficheiros?select=id,seccao,nome,uso,drive_file_id,link_url,mime_type,tamanho,ficheiro_original,formato,licenca_url,licenca_valida_ate,licenca_nota&marca_codigo=eq.{codigo}&retirado_em=is.null&order=nome.asc,formato.asc,id.asc&limit={PAGINA}&offset={}", linhas.len())).await?;
        let acabou = mais.len() < PAGINA;
        linhas.extend(mais);
        if acabou {
            return Ok(linhas);
        }
    }
}

/// Os ficheiros das fichas já lidas: as miniaturas não perguntam ao Hub uma a uma. Juntam-se, não se trocam: a resposta atrasada
/// de uma marca não pode tirar as da que se está a ver.
static LIDOS: Mutex<Option<HashMap<String, Linha>>> = Mutex::new(None);

pub async fn ler_ficha(hub: &ClienteDoHub, codigo: &str) -> Result<Ficha, Erro> {
    validar_codigo(codigo).map_err(|e| erro("nao_existe", e))?;
    let q_marca = format!("marketing_marcas?select=codigo,nome,sigla,cor_fundo,cor_letra,tom_de_voz,voz&activa=is.true&codigo=eq.{codigo}");
    let q_cores = format!("marketing_marca_cores?select=id,nome,grupo,hex,rgb,cmyk,pantone&marca_codigo=eq.{codigo}&order=grupo.asc,ordem.asc.nullslast,id.asc");
    let (marcas, cores, linhas, campos) = tokio::try_join!(
        ler::<Vec<LinhaDaMarca>>(hub, &q_marca),
        ler::<Vec<Cor>>(hub, &q_cores),
        ler_ficheiros(hub, codigo),
        // Só dá os nomes e a ordem: sem ela, a voz lê-se na mesma.
        async { Ok(ler::<Vec<NomeDoCampo>>(hub, "rpc/marketing_marca_voz_campos").await.unwrap_or_default()) },
    )?;
    let Some(m) = marcas.into_iter().next() else {
        confirmar_acesso(hub).await?;
        return Err(erro("nao_existe", ""));
    };
    let voz = montar_voz(&m, &campos);
    let ficheiros = linhas
        .iter()
        .map(|l| Ficheiro {
            id: l.id.clone(),
            seccao: l.seccao.clone(),
            nome: l.nome.clone().unwrap_or_default(),
            uso: l.uso.clone(),
            formato: l.formato(),
            tamanho: l.tamanho,
            no_drive: l.no_drive().map(|d| format!("https://drive.google.com/file/d/{d}/view")),
            ligacao: l.link_url.clone().filter(|u| !u.trim().is_empty()),
            licenca_url: l.licenca_url.clone(),
            licenca_valida_ate: l.licenca_valida_ate.clone(),
            licenca_nota: l.licenca_nota.clone(),
        })
        .collect();
    LIDOS.lock().unwrap().get_or_insert_default().extend(linhas.into_iter().map(|l| (l.id.clone(), l)));
    Ok(Ficha { codigo: m.codigo, nome: m.nome, sigla: m.sigla, cor_fundo: m.cor_fundo, cor_letra: m.cor_letra, voz, cores, ficheiros })
}

// ── Ler do Drive ──

const ESPERA: Duration = if cfg!(test) { Duration::from_millis(5) } else { Duration::from_secs(2) };
/// Sem um byte durante este tempo, a descarga parou.
const PARADA: Duration = Duration::from_secs(60);

fn drive(hub: &ClienteDoHub) -> (String, String) {
    if cfg!(test) {
        (hub.base.clone(), hub.base.clone())
    } else {
        ("https://drive.google.com".into(), "https://drive.usercontent.google.com".into())
    }
}

/// O valor de um campo escondido do formulário «descarregar mesmo assim».
fn campo_do_formulario<'a>(pagina: &'a str, nome: &str) -> Option<&'a str> {
    let resto = pagina.split_once(&format!("name=\"{nome}\" value=\""))?.1;
    let v = resto.split_once('"')?.0;
    v.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_').then_some(v)
}

/// Porque é que o Drive respondeu com uma página em vez do ficheiro.
fn motivo_da_pagina(estado: u16, pagina: &str) -> Erro {
    let p = pagina.to_lowercase();
    let codigo = if estado == 429 || p.contains("quota") || p.contains("too many users") || p.contains("automated queries") {
        "limite_do_drive"
    } else if estado == 404 {
        "nao_esta_no_drive"
    } else if estado >= 500 {
        "drive"
    } else {
        "nao_partilhado"
    };
    erro(codigo, if estado == 200 { String::new() } else { format!("HTTP {estado}") })
}

async fn pedir_ao_drive(hub: &ClienteDoHub, url: &str) -> Result<reqwest::Response, Erro> {
    let mut vez = 0;
    loop {
        let falha = match tokio::time::timeout(PARADA, hub.http.get(url).send()).await {
            Ok(Ok(r)) if r.status().as_u16() != 429 && !r.status().is_server_error() => return Ok(r),
            Ok(Ok(r)) => motivo_da_pagina(r.status().as_u16(), ""),
            Ok(Err(_)) | Err(_) => erro("sem_rede", ""),
        };
        vez += 1;
        if vez == 3 {
            return Err(falha);
        }
        tokio::time::sleep(ESPERA * vez).await;
    }
}

/// Uma página do Drive, e não o ficheiro. Um ficheiro da marca que seja HTML vem marcado como anexo.
fn e_pagina(r: &reqwest::Response) -> bool {
    let comeca = |h, com: &str| r.headers().get(h).and_then(|v| v.to_str().ok()).is_some_and(|t| t.starts_with(com));
    comeca(reqwest::header::CONTENT_TYPE, "text/html") && !comeca(reqwest::header::CONTENT_DISPOSITION, "attachment")
}

async fn ler_pagina(r: reqwest::Response) -> Result<String, Erro> {
    tokio::time::timeout(PARADA, r.text()).await.ok().and_then(Result::ok).ok_or_else(|| erro("sem_rede", ""))
}

/// Abre o ficheiro no Drive; a resposta vem por ler.
pub(super) async fn abrir_no_drive(hub: &ClienteDoHub, id: &str) -> Result<reqwest::Response, Erro> {
    let (site, conteudo) = drive(hub);
    let mut r = pedir_ao_drive(hub, &format!("{site}/uc?export=download&id={id}")).await?;
    if r.status().is_success() && e_pagina(&r) {
        let pagina = ler_pagina(r).await?;
        if !pagina.contains("id=\"download-form\"") {
            return Err(motivo_da_pagina(200, &pagina));
        }
        let mut url = format!("{conteudo}/download?id={id}&export=download&confirm={}", campo_do_formulario(&pagina, "confirm").unwrap_or("t"));
        if let Some(u) = campo_do_formulario(&pagina, "uuid") {
            url += &format!("&uuid={u}");
        }
        r = pedir_ao_drive(hub, &url).await?;
    }
    let estado = r.status().as_u16();
    if !r.status().is_success() || e_pagina(&r) {
        return Err(motivo_da_pagina(estado, &ler_pagina(r).await?));
    }
    Ok(r)
}

/// O maior ficheiro que se abre inteiro para o mostrar: uma letra, ou uma imagem.
const LIMITE_DA_LETRA: usize = if cfg!(test) { 1000 } else { 30 << 20 };
const LIMITE_DA_IMAGEM: usize = if cfg!(test) { 1000 } else { 10 << 20 };
/// Os que podem ter transparência. De um JPG a miniatura do Drive serve, e pesa muito menos.
const DESENHAM_SE: [&str; 4] = ["PNG", "SVG", "WEBP", "GIF"];
const LETRAS: [&str; 4] = ["TTF", "OTF", "WOFF", "WOFF2"];

/// O que o ecrã mostra de um ficheiro. As letras e as imagens que podem ter transparência vêm inteiras: a miniatura do Drive perde a transparência, e um
/// logótipo branco deixava de se ver. Dos outros formatos vem a miniatura do Drive.
pub async fn amostra(hub: &ClienteDoHub, id: &str) -> Result<Vec<u8>, Erro> {
    validar_id(id).map_err(|e| erro("nao_existe", e))?;
    let lida = LIDOS.lock().unwrap().as_ref().and_then(|l| l.get(id).cloned());
    let linha = lida.ok_or_else(|| erro("nao_existe", ""))?;
    let drive_id = linha.no_drive().ok_or_else(|| erro("so_ligacao", ""))?;
    let formato = linha.formato();
    let letra = LETRAS.contains(&formato.as_str());
    let limite = if letra { LIMITE_DA_LETRA } else { LIMITE_DA_IMAGEM };
    let cabe = linha.tamanho.is_none_or(|t| t as usize <= limite);
    let inteira = letra || (DESENHAM_SE.contains(&formato.as_str()) && linha.seccao != "fotografias");
    let r = if cabe && inteira {
        abrir_no_drive(hub, drive_id).await?
    } else if letra {
        return Err(erro("grande_de_mais", ""));
    } else {
        let r = pedir_ao_drive(hub, &format!("{}/thumbnail?id={drive_id}&sz=w480", drive(hub).0)).await?;
        if !r.status().is_success() || e_pagina(&r) {
            return Err(erro("sem_miniatura", ""));
        }
        r
    };
    let mut bytes = Vec::new();
    let mut fluxo = r.bytes_stream();
    while let Some(b) = tokio::time::timeout(PARADA, fluxo.next()).await.map_err(|_| erro("sem_rede", ""))? {
        bytes.extend_from_slice(&b.map_err(|_| erro("sem_rede", ""))?);
        if bytes.len() > limite {
            return Err(erro("grande_de_mais", ""));
        }
    }
    Ok(bytes)
}

// ── Descarregar para uma pasta ──

/// O que fazer a um ficheiro que já existe na pasta. Sem resposta, pergunta-se antes de escrever seja o que for.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum SeExistir {
    Substituir,
    OutroNome,
    Saltar,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum Como {
    Descarregado,
    Saltado,
    Falhou,
    Parado,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Resultado {
    pub id: String,
    /// O caminho a partir da pasta escolhida, com o nome que ficou.
    pub nome: String,
    pub como: Como,
    pub erro: Option<Erro>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(tag = "tipo", rename_all = "snake_case")]
pub enum Fim {
    /// Nada foi escrito: já existem estes ficheiros e falta dizer o que lhes fazer.
    JaExistem { nomes: Vec<String> },
    Acabou { pasta: String, ficheiros: Vec<Resultado> },
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Progresso {
    pub descarga_id: String,
    pub feitos: usize,
    pub total: usize,
    pub bytes: u64,
    /// `null` se o Hub não sabe o tamanho de algum.
    pub bytes_total: Option<u64>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Pedido {
    pub descarga_id: String,
    pub codigo: String,
    pub ids: Vec<String>,
    /// Ao repetir os que faltaram: os nomes que os outros desta descarga já têm, para nenhum lhes ficar com o lugar.
    #[serde(default)]
    pub ocupados: Vec<String>,
    pub pasta: PathBuf,
    /// Vários ficheiros vão para `<esta>/<secção>/`; um só vai directo para a pasta escolhida.
    pub subpasta: Option<String>,
    /// O nome de cada secção na língua do ecrã.
    #[serde(default)]
    pub seccoes: HashMap<String, String>,
    pub se_existir: Option<SeExistir>,
}

/// Um nome que o Windows aceita: sem os sinais proibidos, sem ponto nem espaço no fim, e nunca um dos reservados (CON, NUL…).
fn nome_seguro(nome: &str) -> String {
    let limpo: String = nome.chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '-' } else { c }).take(100).collect();
    let limpo = limpo.trim().trim_end_matches(['.', ' ']).trim_start_matches('.').to_string();
    let base = limpo.split('.').next().unwrap_or("").trim().to_uppercase();
    let numerado = |p: &str| base.strip_prefix(p).is_some_and(|n| n.len() == 1 && n.chars().all(|c| c.is_ascii_digit()));
    if limpo.is_empty() {
        "Ficheiro".into()
    } else if ["CON", "PRN", "AUX", "NUL"].contains(&base.as_str()) || numerado("COM") || numerado("LPT") {
        format!("_{limpo}")
    } else {
        limpo
    }
}

/// O nome dado no Hub e a extensão do ficheiro que lá se pôs.
fn nome_do_ficheiro(l: &Linha) -> (String, String) {
    let valida = |e: &str| (1..=5).contains(&e.len()) && e.chars().all(|c| c.is_ascii_alphanumeric());
    let original = l.ficheiro_original.as_deref().unwrap_or("");
    let ext = original.rsplit_once('.').map(|(_, e)| e.to_lowercase()).filter(|e| valida(e)).or_else(|| Some(l.formato().to_lowercase()).filter(|e| valida(e)));
    let nome = l.nome.as_deref().map(str::trim).filter(|n| !n.is_empty()).unwrap_or_else(|| original.rsplit_once('.').map_or(original, |(n, _)| n));
    let ext = ext.map(|e| format!(".{e}")).unwrap_or_default();
    let nome = match nome.len().checked_sub(ext.len()) {
        Some(n) if !ext.is_empty() && nome.is_char_boundary(n) && nome[n..].eq_ignore_ascii_case(&ext) => &nome[..n],
        _ => nome,
    };
    (nome_seguro(nome), ext)
}

fn numerado(base: &str, ext: &str, n: usize) -> String {
    if n < 2 { format!("{base}{ext}") } else { format!("{base} ({n}){ext}") }
}

struct Alvo {
    linha: Linha,
    /// `Marca/Logótipos`, ou vazio.
    dentro: PathBuf,
    base: String,
    ext: String,
    /// O número que já leva por haver outro com o mesmo nome neste lote.
    n: usize,
}

impl Alvo {
    fn nome(&self, n: usize) -> PathBuf {
        self.dentro.join(numerado(&self.base, &self.ext, n))
    }
}

/// Para comparar nomes: o Windows não distingue maiúsculas, e separa as pastas com `\`.
fn igual_a(nome: &str) -> String {
    nome.replace('\\', "/").to_lowercase()
}

fn planear(linhas: Vec<Linha>, p: &Pedido) -> Vec<Alvo> {
    let mut usados: HashSet<String> = p.ocupados.iter().map(|n| igual_a(n)).collect();
    linhas
        .into_iter()
        .map(|linha| {
            let dentro = p.subpasta.as_deref().map_or_else(PathBuf::new, |s| {
                Path::new(&nome_seguro(s)).join(nome_seguro(p.seccoes.get(&linha.seccao).unwrap_or(&linha.seccao)))
            });
            let (base, ext) = nome_do_ficheiro(&linha);
            let mut alvo = Alvo { linha, dentro, base, ext, n: 1 };
            while !usados.insert(igual_a(&alvo.nome(alvo.n).to_string_lossy())) {
                alvo.n += 1;
            }
            alvo
        })
        .collect()
}

/// O ficheiro por acabar: apaga-se, corra como correr, se não chegar a ter o nome final.
struct Parcial(PathBuf);
impl Drop for Parcial {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

const FIM_DO_PARCIAL: &str = ".hn-parcial";

static LIMPEZA: Once = Once::new();
/// Uma vez por arranque: o que ficou a meio se o Estúdio se fechou durante uma descarga. Só apaga o que ele próprio anotou.
pub fn limpar_restos(registos: &Path) {
    LIMPEZA.call_once(|| limpar(registos));
}

fn limpar(registos: &Path) {
    for r in std::fs::read_dir(registos).into_iter().flatten().flatten() {
        limpar_registo(&r.path());
    }
}

/// Apaga os ficheiros por acabar de um registo, e o registo se não ficou nenhum.
fn limpar_registo(registo: &Path) {
    let Ok(mut f) = std::fs::OpenOptions::new().read(true).write(true).open(registo) else { return };
    // Preso: é de uma descarga a correr noutra janela do Estúdio.
    if f.try_lock().is_err() {
        return;
    }
    let mut texto = String::new();
    let _ = std::io::Read::read_to_string(&mut f, &mut texto);
    let mut ficou = false;
    for c in texto.lines().filter(|l| l.ends_with(FIM_DO_PARCIAL)).map(Path::new) {
        // Com o disco desligado, nem a pasta se vê: fica anotado para a próxima.
        ficou |= std::fs::remove_file(c).is_err() && (c.exists() || !c.parent().is_some_and(Path::is_dir));
    }
    drop(f);
    if !ficou {
        let _ = std::fs::remove_file(registo);
    }
}

/// Anota os ficheiros por acabar e deixa o registo preso enquanto a descarga correr, para outra janela não os apagar.
fn anotar(registo: &Path, parciais: &[PathBuf]) -> std::io::Result<std::fs::File> {
    std::fs::create_dir_all(registo.parent().unwrap_or(registo))?;
    let mut f = std::fs::File::create(registo)?;
    f.lock()?;
    std::io::Write::write_all(&mut f, parciais.iter().map(|c| c.to_string_lossy()).collect::<Vec<_>>().join("\n").as_bytes())?;
    Ok(f)
}

static A_CORRER: Mutex<Option<HashMap<String, CancellationToken>>> = Mutex::new(None);

pub fn parar(descarga_id: &str) {
    // Se a descarga ainda não se registou, encontra o sinal já dado.
    A_CORRER.lock().unwrap().get_or_insert_default().entry(descarga_id.into()).or_default().cancel();
}

/// Tira a descarga da lista e arruma o que ela deixou, acabe como acabar.
struct Activa(String, PathBuf);
impl Drop for Activa {
    fn drop(&mut self) {
        if let Some(a) = A_CORRER.lock().unwrap().as_mut() {
            a.remove(&self.0);
        }
        limpar_registo(&self.1);
    }
}

/// Quantos se descarregam ao mesmo tempo.
const AO_MESMO_TEMPO: usize = 3;

pub async fn descarregar(hub: &ClienteDoHub, p: &Pedido, registos: &Path, avisar: &(dyn Fn(Progresso) + Send + Sync)) -> Result<Fim, Erro> {
    validar_codigo(&p.codigo).map_err(|e| erro("nao_existe", e))?;
    if !p.pasta.is_dir() {
        return Err(erro("pasta", p.pasta.display()));
    }
    // Conta desde já: «Parar» também vale enquanto se pergunta ao Hub.
    let parar = A_CORRER.lock().unwrap().get_or_insert_default().entry(p.descarga_id.clone()).or_default().clone();
    let lote = uuid::Uuid::new_v4();
    let registo = registos.join(format!("{lote}.txt"));
    let _activa = Activa(p.descarga_id.clone(), registo.clone());

    // Lê-se outra vez do Hub: um ficheiro retirado entretanto já não se descarrega.
    let tudo_parado = || Fim::Acabou {
        pasta: p.pasta.to_string_lossy().into_owned(),
        ficheiros: p.ids.iter().map(|id| Resultado { id: id.clone(), nome: String::new(), como: Como::Parado, erro: None }).collect(),
    };
    let lidas = tokio::select! {
        biased;
        _ = parar.cancelled() => return Ok(tudo_parado()),
        l = ler_ficheiros(hub, &p.codigo) => l?,
    };
    if lidas.is_empty() {
        confirmar_acesso(hub).await?; // perder o acesso não é os ficheiros terem saído
    }
    let mut do_hub: HashMap<String, Linha> = lidas.into_iter().map(|l| (l.id.clone(), l)).collect();
    let mut resultados = Vec::new();
    let mut linhas = Vec::new();
    for id in &p.ids {
        let falhou = |nome: String, codigo| Resultado { id: id.clone(), nome, como: Como::Falhou, erro: Some(erro(codigo, "")) };
        match do_hub.remove(id) {
            None => resultados.push(falhou(String::new(), "nao_existe")),
            Some(l) if l.no_drive().is_none() => resultados.push(falhou(l.nome.unwrap_or_default(), "so_ligacao")),
            Some(l) => linhas.push(l),
        }
    }
    let alvos = planear(linhas, p);
    let existem: Vec<String> =
        alvos.iter().map(|a| a.nome(a.n)).filter(|n| p.pasta.join(n).symlink_metadata().is_ok()).map(|n| n.to_string_lossy().into_owned()).collect();
    if p.se_existir.is_none() && !existem.is_empty() {
        return Ok(Fim::JaExistem { nomes: existem });
    }
    let a_trazer = || alvos.iter().filter(|a| p.se_existir != Some(SeExistir::Saltar) || p.pasta.join(a.nome(a.n)).symlink_metadata().is_err());
    let preciso: u64 = a_trazer().filter_map(|a| a.linha.tamanho).sum();
    if let Some(livre) = crate::corte::espaco::livre(&p.pasta).filter(|l| *l < preciso) {
        return Err(erro("sem_espaco", format!("{} MB > {} MB", preciso.div_ceil(1 << 20), livre >> 20)));
    }

    let parciais: Vec<PathBuf> = (0..alvos.len()).map(|i| p.pasta.join(format!(".{lote}-{i}{FIM_DO_PARCIAL}"))).collect();
    // Se não se conseguir anotar, a descarga faz-se na mesma: só fica por limpar o que um fecho a meio deixar.
    let _preso = anotar(&registo, &parciais);
    // As pastas que ainda não existiam: se nada lá chegar, tiram-se no fim.
    let mut novas: Vec<PathBuf> = alvos.iter().flat_map(|a| a.dentro.ancestors()).map(|d| p.pasta.join(d)).filter(|d| !d.exists()).collect();
    novas.sort_by_key(|d| std::cmp::Reverse(d.components().count()));
    novas.dedup();

    let total = alvos.len();
    let bytes_total = a_trazer().map(|a| a.linha.tamanho).sum::<Option<u64>>();
    let (feitos, bytes, ultimo) = (AtomicUsize::new(0), AtomicU64::new(0), Mutex::new(Instant::now()));
    let dizer = |sempre: bool| {
        let mut u = ultimo.lock().unwrap();
        if sempre || u.elapsed() > Duration::from_millis(150) {
            *u = Instant::now();
            let (feitos, bytes) = (feitos.load(Ordering::Relaxed), bytes.load(Ordering::Relaxed));
            avisar(Progresso { descarga_id: p.descarga_id.clone(), feitos, total, bytes, bytes_total });
        }
    };
    dizer(true);
    let (dizer, bytes, feitos, parar, alvos, parciais) = (&dizer, &bytes, &feitos, &parar, &alvos, &parciais);
    let mut trazidos: Vec<(usize, Resultado)> = futures_util::stream::iter(0..total)
        .map(|i| async move {
            let (a, parcial) = (&alvos[i], &parciais[i]);
            let chegaram = |n: u64| {
                bytes.fetch_add(n, Ordering::Relaxed);
                dizer(false);
            };
            let r = tokio::select! {
                biased;
                _ = parar.cancelled() => None,
                r = trazer(hub, a, parcial, p, &chegaram) => Some(r),
            };
            let nome = |c: &Path| c.to_string_lossy().into_owned();
            let (nome, como, erro) = match r {
                None => (nome(&a.nome(a.n)), Como::Parado, None),
                Some(Ok(Some(c))) => (nome(&c), Como::Descarregado, None),
                Some(Ok(None)) => (nome(&a.nome(a.n)), Como::Saltado, None),
                Some(Err(e)) => (nome(&a.nome(a.n)), Como::Falhou, Some(e)),
            };
            if como != Como::Parado {
                feitos.fetch_add(1, Ordering::Relaxed);
                dizer(true);
            }
            (i, Resultado { id: a.linha.id.clone(), nome, como, erro })
        })
        .buffer_unordered(AO_MESMO_TEMPO) // um vídeo grande não prende os outros
        .collect()
        .await;
    trazidos.sort_by_key(|(i, _)| *i);
    resultados.extend(trazidos.into_iter().map(|(_, r)| r));
    for d in novas {
        let _ = std::fs::remove_dir(d); // só sai se estiver vazia
    }
    Ok(Fim::Acabou { pasta: p.pasta.to_string_lossy().into_owned(), ficheiros: resultados })
}

/// Traz um ficheiro. Devolve o nome com que ficou, ou `None` se já existia e se mandou saltar.
async fn trazer(hub: &ClienteDoHub, a: &Alvo, parcial: &Path, p: &Pedido, chegaram: &(dyn Fn(u64) + Send + Sync)) -> Result<Option<PathBuf>, Erro> {
    let existe = |n: usize| p.pasta.join(a.nome(n)).symlink_metadata().is_ok();
    if p.se_existir == Some(SeExistir::Saltar) && existe(a.n) {
        return Ok(None);
    }
    let no_disco = |e: std::io::Error| erro("disco", e);
    let r = abrir_no_drive(hub, a.linha.no_drive().unwrap_or_default()).await?;
    let prometidos = r.content_length();
    let parcial = Parcial(parcial.to_path_buf());
    // Sem esperas: parar a meio de o criar deixava-o lá depois da limpeza.
    let mut f = tokio::fs::File::from_std(std::fs::File::create(&parcial.0).map_err(no_disco)?);
    let mut tenho = 0u64;
    let mut fluxo = r.bytes_stream();
    while let Some(b) = tokio::time::timeout(PARADA, fluxo.next()).await.map_err(|_| erro("sem_rede", ""))? {
        let b = b.map_err(|_| erro("sem_rede", ""))?;
        f.write_all(&b).await.map_err(no_disco)?;
        tenho += b.len() as u64;
        chegaram(b.len() as u64);
    }
    if tenho == 0 || prometidos.is_some_and(|t| t != tenho) {
        return Err(erro("incompleto", format!("{tenho} / {}", prometidos.unwrap_or(0))));
    }
    // O erro da última escrita só aparece aqui: sem isto, um disco cheio dava um ficheiro cortado por bom.
    f.flush().await.map_err(no_disco)?;
    f.sync_all().await.map_err(no_disco)?;
    drop(f.into_std().await);
    // A partir daqui não há esperas: parar já não deixa um nome reservado sem ficheiro.
    std::fs::create_dir_all(p.pasta.join(&a.dentro)).map_err(no_disco)?;
    let mut n = a.n;
    loop {
        let nome = a.nome(n);
        let destino = p.pasta.join(&nome);
        if p.se_existir != Some(SeExistir::Substituir) {
            // Reserva o nome: se outro programa o criou entretanto, não se escreve por cima.
            match std::fs::OpenOptions::new().write(true).create_new(true).open(&destino) {
                Ok(_) => {}
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => match p.se_existir {
                    Some(SeExistir::OutroNome) => {
                        n += 1;
                        continue;
                    }
                    Some(SeExistir::Saltar) => return Ok(None),
                    _ => return Err(erro("ja_existe", "")),
                },
                Err(e) => return Err(no_disco(e)),
            }
        }
        if let Err(e) = std::fs::rename(&parcial.0, &destino) {
            if p.se_existir != Some(SeExistir::Substituir) {
                let _ = std::fs::remove_file(&destino); // a reserva, vazia
            }
            return Err(no_disco(e));
        }
        return Ok(Some(nome));
    }
}

// ── Comandos para o ecrã ──

fn registos(app: &tauri::AppHandle) -> PathBuf {
    use tauri::Manager;
    app.path().app_cache_dir().unwrap_or_else(|_| std::env::temp_dir().join("hn-estudio")).join("marcas-a-meio")
}

/// As marcas que esta conta pode ver, como em Marketing › Marcas do Hub.
#[tauri::command]
pub async fn hub_marcas_lista(app: tauri::AppHandle, hub: tauri::State<'_, ClienteDoHub>) -> Result<Vec<MarcaResumida>, Erro> {
    limpar_restos(&registos(&app));
    listar(&hub).await
}

/// Uma marca inteira: cores, tom de voz e a lista dos ficheiros.
#[tauri::command]
pub async fn hub_marcas_ficha(hub: tauri::State<'_, ClienteDoHub>, codigo: String) -> Result<Ficha, Erro> {
    ler_ficha(&hub, &codigo).await
}

/// Os bytes para mostrar um ficheiro da última ficha lida (miniatura, ou a letra para a amostra).
#[tauri::command]
pub async fn hub_marcas_amostra(hub: tauri::State<'_, ClienteDoHub>, id: String) -> Result<tauri::ipc::Response, Erro> {
    amostra(&hub, &id).await.map(tauri::ipc::Response::new)
}

/// Descarrega ficheiros de uma marca para a pasta escolhida. O progresso chega por `hub://marcas-descarga`.
#[tauri::command]
pub async fn hub_marcas_descarregar(app: tauri::AppHandle, hub: tauri::State<'_, ClienteDoHub>, pedido: Pedido) -> Result<Fim, Erro> {
    let r = registos(&app);
    limpar_restos(&r);
    descarregar(&hub, &pedido, &r, &|x| {
        let _ = app.emit("hub://marcas-descarga", x);
    })
    .await
}

/// Pára uma descarga: o que já estava completo fica, o que ia a meio apaga-se.
#[tauri::command]
pub fn hub_marcas_parar(descarga_id: String) {
    parar(&descarga_id);
}

#[cfg(test)]
mod testes;
