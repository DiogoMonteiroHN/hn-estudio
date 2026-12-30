//! O que as Marcas e a Biblioteca têm em comum: ler do Hub com o motivo da falha em código, ir buscar um ficheiro ao Drive
//! pelo link público, e descarregar vários para uma pasta com progresso, paragem e sem escrever por cima sem perguntar.
//!
//! Os ficheiros vêm do Drive pelo link público, como no Hub. Acima de uns 100 MB o Drive responde primeiro com uma página
//! de aviso, com um formulário «descarregar mesmo assim».

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Mutex, Once};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use tokio::io::AsyncWriteExt;
use tokio_util::sync::CancellationToken;

use super::cliente::{explicar_erro, sem_resposta, ClienteDoHub};
use super::config::CHAVE_PUBLICA;

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Erro {
    pub codigo: &'static str,
    /// O que o Hub, o Drive ou o Windows disseram; pode vir vazio.
    pub detalhe: String,
}

pub(super) fn erro(codigo: &'static str, detalhe: impl ToString) -> Erro {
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

// ── Ler do Drive ──

pub(super) const ESPERA: Duration = if cfg!(test) { Duration::from_millis(5) } else { Duration::from_secs(2) };
/// Sem um byte durante este tempo, a descarga parou.
const PARADA: Duration = Duration::from_secs(60);

pub(super) fn drive(hub: &ClienteDoHub) -> (String, String) {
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

pub(super) async fn pedir_ao_drive(hub: &ClienteDoHub, url: &str) -> Result<reqwest::Response, Erro> {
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
pub(super) fn e_pagina(r: &reqwest::Response) -> bool {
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

/// A resposta inteira, para mostrar no ecrã, se couber no limite.
pub(super) async fn ler_ate(r: reqwest::Response, limite: usize) -> Result<Vec<u8>, Erro> {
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

/// A miniatura que o Drive faz de um ficheiro, pelo id.
pub(super) async fn miniatura(hub: &ClienteDoHub, id: &str, largura: u32) -> Result<reqwest::Response, Erro> {
    let r = pedir_ao_drive(hub, &format!("{}/thumbnail?id={id}&sz=w{largura}", drive(hub).0)).await?;
    if !r.status().is_success() || e_pagina(&r) {
        return Err(erro("sem_miniatura", ""));
    }
    Ok(r)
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

/// Um nome que o Windows aceita: sem os sinais proibidos, sem ponto nem espaço no fim, e nunca um dos reservados (CON, NUL…).
pub(super) fn nome_seguro(nome: &str) -> String {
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

pub(super) fn numerado(base: &str, ext: &str, n: usize) -> String {
    if n < 2 { format!("{base}{ext}") } else { format!("{base} ({n}){ext}") }
}

/// Um ficheiro a trazer e o sítio onde fica.
#[derive(Clone)]
pub(super) struct Alvo {
    pub id: String,
    pub drive_id: String,
    pub tamanho: Option<u64>,
    /// A partir da pasta escolhida: `Marca/Logótipos`, ou vazio.
    pub dentro: PathBuf,
    pub base: String,
    /// Com o ponto, ou vazia.
    pub ext: String,
    /// O número que já leva por haver outro com o mesmo nome neste lote.
    pub n: usize,
}

impl Alvo {
    pub fn nome(&self, n: usize) -> PathBuf {
        self.dentro.join(numerado(&self.base, &self.ext, n))
    }
}

/// Dá um número aos que ficariam com o mesmo nome. `ocupados`: os nomes que outros já têm.
pub(super) fn numerar(alvos: &mut [Alvo], ocupados: &[String]) {
    let mut usados: HashSet<String> = ocupados.iter().map(|n| igual_a(n)).collect();
    for a in alvos {
        while !usados.insert(igual_a(&a.nome(a.n).to_string_lossy())) {
            a.n += 1;
        }
    }
}

/// Para comparar nomes: o Windows não distingue maiúsculas, e separa as pastas com `\`.
fn igual_a(nome: &str) -> String {
    nome.replace('\\', "/").to_lowercase()
}

/// O ficheiro por acabar: apaga-se, corra como correr, se não chegar a ter o nome final.
struct Parcial(PathBuf);
impl Drop for Parcial {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

pub(super) const FIM_DO_PARCIAL: &str = ".hn-parcial";

static LIMPEZA: Once = Once::new();
/// Uma vez por arranque: o que ficou a meio se o Estúdio se fechou durante uma descarga. Só apaga o que ele próprio anotou.
pub fn limpar_restos(registos: &Path) {
    LIMPEZA.call_once(|| limpar(registos));
}

pub(super) fn limpar(registos: &Path) {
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

/// Um registo preso. Solta-se de propósito, e não só ao fechar: fora do Windows, um programa lançado nesse instante (o `df` que
/// mede o espaço) herda o ficheiro aberto, e o registo continuava preso e ficava por apagar.
pub(super) struct Preso(std::fs::File);
impl Drop for Preso {
    fn drop(&mut self) {
        let _ = self.0.unlock();
    }
}

/// Anota os ficheiros por acabar e deixa o registo preso enquanto a descarga correr, para outra janela não os apagar.
pub(super) fn anotar(registo: &Path, parciais: &[PathBuf]) -> std::io::Result<Preso> {
    std::fs::create_dir_all(registo.parent().unwrap_or(registo))?;
    let mut f = std::fs::File::create(registo)?;
    f.lock()?;
    std::io::Write::write_all(&mut f, parciais.iter().map(|c| c.to_string_lossy()).collect::<Vec<_>>().join("\n").as_bytes())?;
    Ok(Preso(f))
}

static A_CORRER: Mutex<Option<HashMap<String, CancellationToken>>> = Mutex::new(None);

pub fn parar(descarga_id: &str) {
    // Se a descarga ainda não se registou, encontra o sinal já dado.
    A_CORRER.lock().unwrap().get_or_insert_default().entry(descarga_id.into()).or_default().cancel();
}
#[cfg(test)]
pub(super) fn a_correr(descarga_id: &str) -> bool {
    A_CORRER.lock().unwrap().as_ref().is_some_and(|a| a.contains_key(descarga_id))
}

/// Uma descarga em curso. Ao acabar, corra como correr, sai da lista e arruma o que deixou.
pub(super) struct Activa {
    descarga_id: String,
    registo: PathBuf,
    pub parar: CancellationToken,
}
impl Activa {
    /// Conta desde já: «Parar» também vale enquanto se pergunta ao Hub.
    pub fn nova(descarga_id: &str, registos: &Path) -> Self {
        let parar = A_CORRER.lock().unwrap().get_or_insert_default().entry(descarga_id.into()).or_default().clone();
        Self { descarga_id: descarga_id.into(), registo: registos.join(format!("{}.txt", uuid::Uuid::new_v4())), parar }
    }
}
impl Drop for Activa {
    fn drop(&mut self) {
        if let Some(a) = A_CORRER.lock().unwrap().as_mut() {
            a.remove(&self.descarga_id);
        }
        limpar_registo(&self.registo);
    }
}

/// Quantos se descarregam ao mesmo tempo.
const AO_MESMO_TEMPO: usize = 3;

pub(super) struct Lote<'a> {
    pub pasta: &'a Path,
    pub se_existir: Option<SeExistir>,
}

pub(super) fn ver_a_pasta(pasta: &Path) -> Result<(), Erro> {
    if pasta.is_dir() { Ok(()) } else { Err(erro("pasta", pasta.display())) }
}

impl Activa {
    /// Traz os `alvos` já numerados. `resultados`: os que se sabe à partida que não vêm.
    pub async fn descarregar(&self, hub: &ClienteDoHub, p: &Lote<'_>, alvos: Vec<Alvo>, mut resultados: Vec<Resultado>, avisar: &(dyn Fn(Progresso) + Send + Sync)) -> Result<Fim, Erro> {
        let existem: Vec<String> =
            alvos.iter().map(|a| a.nome(a.n)).filter(|n| p.pasta.join(n).symlink_metadata().is_ok()).map(|n| n.to_string_lossy().into_owned()).collect();
        if p.se_existir.is_none() && !existem.is_empty() {
            return Ok(Fim::JaExistem { nomes: existem });
        }
        let a_trazer = || alvos.iter().filter(|a| p.se_existir != Some(SeExistir::Saltar) || p.pasta.join(a.nome(a.n)).symlink_metadata().is_err());
        let preciso: u64 = a_trazer().filter_map(|a| a.tamanho).sum();
        if let Some(livre) = crate::corte::espaco::livre(&p.pasta).filter(|l| *l < preciso) {
            return Err(erro("sem_espaco", format!("{} MB > {} MB", preciso.div_ceil(1 << 20), livre >> 20)));
        }

        let lote = uuid::Uuid::new_v4();
        let parciais: Vec<PathBuf> = (0..alvos.len()).map(|i| p.pasta.join(format!(".{lote}-{i}{FIM_DO_PARCIAL}"))).collect();
        // Se não se conseguir anotar, a descarga faz-se na mesma: só fica por limpar o que um fecho a meio deixar.
        let _preso = anotar(&self.registo, &parciais);
        // As pastas que ainda não existiam: se nada lá chegar, tiram-se no fim.
        let mut novas: Vec<PathBuf> = alvos.iter().flat_map(|a| a.dentro.ancestors()).map(|d| p.pasta.join(d)).filter(|d| !d.exists()).collect();
        novas.sort_by_key(|d| std::cmp::Reverse(d.components().count()));
        novas.dedup();

        let total = alvos.len();
        let bytes_total = a_trazer().map(|a| a.tamanho).sum::<Option<u64>>();
        let (feitos, bytes, ultimo) = (AtomicUsize::new(0), AtomicU64::new(0), Mutex::new(Instant::now()));
        let dizer = |sempre: bool| {
            let mut u = ultimo.lock().unwrap();
            if sempre || u.elapsed() > Duration::from_millis(150) {
                *u = Instant::now();
                let (feitos, bytes) = (feitos.load(Ordering::Relaxed), bytes.load(Ordering::Relaxed));
                avisar(Progresso { descarga_id: self.descarga_id.clone(), feitos, total, bytes, bytes_total });
            }
        };
        dizer(true);
        let (dizer, bytes, feitos, parar, alvos, parciais) = (&dizer, &bytes, &feitos, &self.parar, &alvos, &parciais);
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
                (i, Resultado { id: a.id.clone(), nome, como, erro })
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
}

/// Traz um ficheiro. Devolve o nome com que ficou, ou `None` se já existia e se mandou saltar.
pub(super) async fn trazer(hub: &ClienteDoHub, a: &Alvo, parcial: &Path, p: &Lote<'_>, chegaram: &(dyn Fn(u64) + Send + Sync)) -> Result<Option<PathBuf>, Erro> {
    let existe = |n: usize| p.pasta.join(a.nome(n)).symlink_metadata().is_ok();
    if p.se_existir == Some(SeExistir::Saltar) && existe(a.n) {
        return Ok(None);
    }
    let no_disco = |e: std::io::Error| erro("disco", e);
    let r = abrir_no_drive(hub, &a.drive_id).await?;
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
    if (tenho == 0 && a.tamanho != Some(0)) || prometidos.is_some_and(|t| t != tenho) {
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

pub(super) fn registos(app: &tauri::AppHandle) -> PathBuf {
    use tauri::Manager;
    app.path().app_cache_dir().unwrap_or_else(|_| std::env::temp_dir().join("hn-estudio")).join("marcas-a-meio")
}
