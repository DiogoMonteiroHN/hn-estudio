//! O projecto guardado com a peça, na pasta dela no Drive, e as versões entregues.
//!
//! Só usa funções que o Hub já tem (regra 15): `google-drive-list`, `google-drive-find-or-create-folder`,
//! `google-drive-upload` e `google-drive-delete` (para o LIXO do Drive, nunca de vez). Sobe com
//! `x-acesso: equipa` (ninguém o abre só com o link) e lê-se pela `marketing-ficheiro-da-peca`, com a sessão.
//!
//! Na pasta da peça:
//! - `Projecto/projecto · r42 · <quem> · <chave>.hnestudio` — o projecto; o mais recente é o que vale;
//! - `Versões/v2 · <quem>.hnestudio` — o projecto que fez o vídeo entregue «<título> v2.mp4».
//!
//! 🔴 Vivem em SUBPASTAS e nada aqui escreve na peça: guardar o projecto não muda a arte, não toca numa
//! peça aprovada ou programada e não entra na escolha dos ficheiros que vão para as redes. (Só a pasta da
//! peça é criada e gravada nela, como no Hub, se ainda não existir.) A única escrita na arte é a do vídeo
//! entregue, pela regra do Hub, e uma peça aprovada recusa-a ANTES de subir.
//!
//! 🔴 Nunca se escolhe sozinho entre dois projectos diferentes. Ao lado do projecto fica `<ficheiro>.hub`,
//! que diz que ficheiro do Hub é a base desta cópia. Se o do Hub já não é essa base, alguém gravou noutro
//! computador: devolve-se `Diferentes` e decide quem está no ecrã; o que perde fica sempre guardado.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::cliente::ClienteDoHub;
use super::config::{DRIVE_DO_MARKETING, PASTA_DAS_VERSOES, PASTA_DO_PROJECTO};
use super::drive::{self, encontrar_ou_criar, enviar_so_para_a_equipa, garantir_pasta, ler_peca, validar_id, TipoDeFicheiro};
use crate::projecto::{self, Projecto, EXTENSAO};

const SEPARADOR: &str = " · ";
const MIME: &str = "application/json";

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct NoDrive {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub created_time: Option<String>,
    #[serde(default, deserialize_with = "drive::tamanho_flexivel")]
    pub size: Option<u64>,
}

#[derive(Deserialize)]
struct Listagem {
    files: Vec<NoDrive>,
}

/// O que está numa pasta. `tipo`: `files` ou `folders`. A função do Hub dá no máximo 100.
pub(super) async fn listar(hub: &ClienteDoHub, pasta: &str, tipo: &str) -> Result<Vec<NoDrive>, String> {
    let l: Listagem = hub
        .funcao(
            "google-drive-list",
            serde_json::json!({ "folderId": pasta, "type": tipo, "department_code": DRIVE_DO_MARKETING }),
        )
        .await?;
    Ok(l.files)
}

/// Uma subpasta da peça, se já existir (não cria nada).
pub(super) async fn subpasta(hub: &ClienteDoHub, pasta_da_peca: &str, nome: &str) -> Result<Option<String>, String> {
    Ok(listar(hub, pasta_da_peca, "folders").await?.into_iter().find(|p| p.name == nome).map(|p| p.id))
}

/// O que se sabe de um projecto guardado no Hub sem o descarregar.
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct NoHub {
    pub ficheiro_id: String,
    /// Quando chegou ao Drive (hora do servidor).
    pub em: Option<String>,
    pub quem: Option<String>,
    pub revisao: Option<u64>,
    #[serde(skip)]
    chave: String,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct NesteComputador {
    pub em: String,
    pub revisao: u64,
}

/// `<nome>.hub`: a que ficheiro do Hub corresponde o projecto deste computador.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
struct Ligacao {
    peca_id: String,
    projecto_id: String,
    /// O ficheiro do Hub que é a base desta cópia.
    ficheiro_id: Option<String>,
    revisao: u64,
    gravado_em: String,
    /// Quando ficou guardado no Hub.
    em: Option<String>,
    /// O que se estava a enviar. Se a resposta se perdeu mas o ficheiro chegou, reconhece-se por aqui.
    a_enviar: Option<(u64, String)>,
}

fn caminho_da_ligacao(caminho: &Path) -> PathBuf {
    let mut n = caminho.as_os_str().to_owned();
    n.push(".hub");
    PathBuf::from(n)
}

fn ler_ligacao(caminho: &Path, peca_id: &str, projecto_id: &str) -> Option<Ligacao> {
    let l: Ligacao = serde_json::from_str(&std::fs::read_to_string(caminho_da_ligacao(caminho)).ok()?).ok()?;
    (l.peca_id == peca_id && l.projecto_id == projecto_id).then_some(l)
}

fn gravar_ligacao(caminho: &Path, l: &Ligacao) -> Result<(), String> {
    let texto = serde_json::to_string(l).map_err(|e| e.to_string())?;
    std::fs::write(caminho_da_ligacao(caminho), texto)
        .map_err(|e| format!("Não consegui escrever ao lado do projecto: {e}"))
}

impl Ligacao {
    fn igual_a(&self, p: &Projecto) -> bool {
        self.ficheiro_id.is_some() && self.revisao == p.revisao && self.gravado_em == p.gravado_em
    }
}

fn abrir_da_peca(caminho: &Path, peca_id: &str) -> Result<Projecto, String> {
    let p = projecto::abrir(caminho).map_err(|e| e.to_string())?;
    if p.peca.id_hub.as_deref() != Some(peca_id) {
        return Err("Este projecto não é desta peça.".into());
    }
    Ok(p)
}

/// O nome de uma pessoa sem o que baralhava a leitura do nome do ficheiro.
fn limpo(nome: &str) -> String {
    let n: String = nome.chars().filter(|c| !matches!(c, '·' | '/' | '\\') && !c.is_control()).collect();
    n.trim().to_string()
}

/// O que distingue esta gravação de qualquer outra: vai no nome do ficheiro, para comparar sem o descarregar.
/// A primeira parte é o projecto, a segunda a gravação.
fn chave(projecto_id: &str, revisao: u64, gravado_em: &str) -> String {
    let id: String = projecto_id.chars().filter(|c| c.is_ascii_alphanumeric()).take(8).collect();
    let h = format!("{projecto_id}|{revisao}|{gravado_em}")
        .bytes()
        .fold(0xcbf2_9ce4_8422_2325u64, |h, b| (h ^ b as u64).wrapping_mul(0x0100_0000_01b3));
    format!("{id}-{h:016x}")
}

fn nome_do_projecto(p: &Projecto, quem: &str) -> String {
    let c = chave(&p.id, p.revisao, &p.gravado_em);
    format!("projecto{SEPARADOR}r{}{SEPARADOR}{}{SEPARADOR}{c}.{EXTENSAO}", p.revisao, limpo(quem))
}

/// (revisão, quem, chave)
fn ler_nome_do_projecto(nome: &str) -> Option<(u64, Option<String>, String)> {
    let mut partes = nome.strip_suffix(&format!(".{EXTENSAO}"))?.split(SEPARADOR);
    if partes.next()? != "projecto" {
        return None;
    }
    let r = partes.next()?.strip_prefix('r')?.parse().ok()?;
    let quem = partes.next().map(str::to_string).filter(|q| !q.is_empty());
    Some((r, quem, partes.next().unwrap_or_default().to_string()))
}

fn nome_da_versao(numero: u32, quem: &str) -> String {
    format!("v{numero}{SEPARADOR}{}.{EXTENSAO}", limpo(quem))
}

fn ler_nome_da_versao(nome: &str) -> Option<(u32, Option<String>)> {
    let mut partes = nome.strip_suffix(&format!(".{EXTENSAO}"))?.split(SEPARADOR);
    let n = partes.next()?.strip_prefix('v')?.parse().ok()?;
    Some((n, partes.next().map(str::to_string).filter(|q| !q.is_empty())))
}

/// O projecto mais recente que está no Hub para a peça.
async fn o_do_hub(hub: &ClienteDoHub, pasta_da_peca: Option<&str>) -> Result<Option<NoHub>, String> {
    let Some(pasta) = pasta_da_peca.filter(|p| !p.is_empty()) else { return Ok(None) };
    let Some(sub) = subpasta(hub, pasta, PASTA_DO_PROJECTO).await? else { return Ok(None) };
    Ok(listar(hub, &sub, "files")
        .await?
        .into_iter()
        .filter_map(|f| {
            let (revisao, quem, chave) = ler_nome_do_projecto(&f.name)?;
            Some(NoHub { ficheiro_id: f.id, em: f.created_time, quem, revisao: Some(revisao), chave })
        })
        .max_by(|a, b| a.em.cmp(&b.em)))
}

async fn descarregar_projecto(hub: &ClienteDoHub, ficheiro_id: &str, peca_id: &str) -> Result<Projecto, String> {
    let p = projecto::de_json(
        &hub.abrir_ficheiro_da_peca(peca_id, ficheiro_id, None)
            .await
            .map_err(|(_, e)| e)?
            .text()
            .await
            .map_err(|e| format!("O projecto chegou cortado: {e}"))?,
    )
        .map_err(|e| format!("O projecto que está no Hub não abre: {e}"))?;
    if p.peca.id_hub.as_deref() != Some(peca_id) {
        return Err("O projecto que está no Hub é de outra peça.".into());
    }
    Ok(p)
}

async fn quem_sou(hub: &ClienteDoHub) -> String {
    super::quem(hub).await.ok().and_then(|q| q.nome).unwrap_or_else(|| "sem nome".into())
}

/// Sobe o texto de um projecto para uma pasta (por um ficheiro temporário: o do Davi pode mudar a meio).
async fn subir_projecto(hub: &ClienteDoHub, peca_id: &str, pasta: &str, nome: &str, p: &Projecto) -> Result<drive::FicheiroNoDrive, String> {
    let texto = serde_json::to_vec(p).map_err(|e| e.to_string())?;
    let tmp = std::env::temp_dir().join(format!("hn-estudio-{}.json", projecto::novo_id()));
    tokio::fs::write(&tmp, &texto).await.map_err(|e| format!("Não consegui preparar o projecto para subir: {e}"))?;
    let r = enviar_so_para_a_equipa(hub, None, "projecto", peca_id, &tmp, texto.len() as u64, pasta, nome, MIME).await;
    let _ = tokio::fs::remove_file(&tmp).await;
    r
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(tag = "tipo", rename_all = "snake_case")]
pub enum Situacao {
    /// Não há projecto em lado nenhum.
    Nenhum,
    SoNesteComputador { local: NesteComputador },
    SoNoHub { hub: NoHub },
    /// O do Hub é a base deste. `por_enviar`: este tem mudanças que ainda não subiram.
    Certo { local: NesteComputador, hub: NoHub, por_enviar: bool },
    /// São diferentes e nenhum vem do outro: decide quem está no ecrã.
    Diferentes { local: NesteComputador, hub: NoHub, outro_projecto: bool },
}

/// Compara o projecto deste computador (se houver) com o que está na pasta da peça. Não muda nada no Hub.
pub async fn situacao(hub: &ClienteDoHub, peca_id: &str, caminho: Option<&Path>) -> Result<Situacao, String> {
    validar_id(peca_id)?;
    let local = match caminho.filter(|c| c.exists()) {
        Some(c) => Some((c, abrir_da_peca(c, peca_id)?)),
        None => None,
    };
    let peca = ler_peca(hub, peca_id).await?;
    let no_hub = o_do_hub(hub, peca.drive_folder_id.as_deref()).await?;
    let Some((caminho, p)) = local else {
        return Ok(no_hub.map_or(Situacao::Nenhum, |hub| Situacao::SoNoHub { hub }));
    };
    let aqui = NesteComputador { em: p.gravado_em.clone(), revisao: p.revisao };
    let Some(no_hub) = no_hub else { return Ok(Situacao::SoNesteComputador { local: aqui }) };
    comparar(peca_id, caminho, &p, aqui, no_hub)
}

fn comparar(
    peca_id: &str,
    caminho: &Path,
    p: &Projecto,
    local: NesteComputador,
    no_hub: NoHub,
) -> Result<Situacao, String> {
    let ligacao = ler_ligacao(caminho, peca_id, &p.id);
    if let Some(l) = ligacao.as_ref().filter(|l| l.ficheiro_id.as_deref() == Some(&no_hub.ficheiro_id)) {
        return Ok(Situacao::Certo { por_enviar: !l.igual_a(p), local, hub: no_hub });
    }
    // O do Hub não é a base conhecida. Pode ser o mesmo projecto (o `.hub` perdeu-se) ou um envio nosso que chegou
    // sem resposta: a chave no nome diz qual.
    let enviado = ligacao.and_then(|l| l.a_enviar);
    let nossa = [Some((p.revisao, p.gravado_em.clone())), enviado]
        .into_iter()
        .flatten()
        .find(|(r, em)| chave(&p.id, *r, em) == no_hub.chave);
    let Some((revisao, gravado_em)) = nossa else {
        let do_projecto = |c: &str| c.split('-').next().map(str::to_string);
        let outro_projecto = do_projecto(&no_hub.chave) != do_projecto(&chave(&p.id, 0, ""));
        return Ok(Situacao::Diferentes { local, hub: no_hub, outro_projecto });
    };
    let l = Ligacao {
        peca_id: peca_id.into(),
        projecto_id: p.id.clone(),
        ficheiro_id: Some(no_hub.ficheiro_id.clone()),
        revisao,
        gravado_em,
        em: no_hub.em.clone(),
        a_enviar: None,
    };
    gravar_ligacao(caminho, &l)?;
    Ok(Situacao::Certo { por_enviar: !l.igual_a(p), local, hub: no_hub })
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(tag = "tipo", rename_all = "snake_case")]
pub enum Envio {
    /// Está no Hub. `em`: quando lá ficou.
    Guardado { em: Option<String>, enviado_agora: bool },
    /// Ainda sem brutos e nunca guardado: abrir uma peça não cria nada no Drive.
    PorComecar,
    Diferentes { local: NesteComputador, hub: NoHub, outro_projecto: bool },
}

/// Guarda o projecto na pasta da peça. Se já lá está tal e qual, não fala com o Hub.
/// `por_cima_de`: o ficheiro do Hub que o utilizador decidiu deixar para trás (fica na pasta, não se apaga).
pub async fn enviar(hub: &ClienteDoHub, peca_id: &str, caminho: &Path, por_cima_de: Option<&str>) -> Result<Envio, String> {
    validar_id(peca_id)?;
    let p = abrir_da_peca(caminho, peca_id)?;
    if let Some(l) = ler_ligacao(caminho, peca_id, &p.id).filter(|l| l.igual_a(&p)) {
        return Ok(Envio::Guardado { em: l.em, enviado_agora: false });
    }
    if p.brutos.is_empty() && ler_ligacao(caminho, peca_id, &p.id).is_none() && por_cima_de.is_none() {
        return Ok(Envio::PorComecar);
    }
    let pasta = garantir_pasta(hub, peca_id).await?;
    if let Some(no_hub) = o_do_hub(hub, Some(&pasta.id)).await? {
        if por_cima_de != Some(no_hub.ficheiro_id.as_str()) {
            let local = NesteComputador { em: p.gravado_em.clone(), revisao: p.revisao };
            match comparar(peca_id, caminho, &p, local, no_hub)? {
                Situacao::Certo { por_enviar: false, hub, .. } => {
                    return Ok(Envio::Guardado { em: hub.em, enviado_agora: false })
                }
                Situacao::Diferentes { local, hub, outro_projecto } => {
                    return Ok(Envio::Diferentes { local, hub, outro_projecto })
                }
                _ => {}
            }
        }
    }
    let base = ler_ligacao(caminho, peca_id, &p.id);
    let anterior = base.as_ref().and_then(|l| l.ficheiro_id.clone());
    let mut l = base.unwrap_or(Ligacao { peca_id: peca_id.into(), projecto_id: p.id.clone(), ..Default::default() });
    l.a_enviar = Some((p.revisao, p.gravado_em.clone()));
    gravar_ligacao(caminho, &l)?;

    let sub = encontrar_ou_criar(hub, PASTA_DO_PROJECTO, Some(&pasta.id)).await?.id;
    let f = subir_projecto(hub, peca_id, &sub, &nome_do_projecto(&p, &quem_sou(hub).await), &p).await?;
    let em = Some(projecto::agora());
    gravar_ligacao(
        caminho,
        &Ligacao {
            ficheiro_id: Some(f.file_id.clone()),
            revisao: p.revisao,
            gravado_em: p.gravado_em.clone(),
            em: em.clone(),
            a_enviar: None,
            ..l
        },
    )?;
    // Só vai para o lixo o ficheiro que este mesmo projecto lá tinha posto, e só depois de o novo estar no Hub.
    if let Some(a) = anterior.filter(|a| *a != f.file_id && por_cima_de != Some(a.as_str())) {
        drive::para_o_lixo(hub, &a).await;
    }
    Ok(Envio::Guardado { em, enviado_agora: true })
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Trazido {
    pub caminho: String,
    /// Onde ficou a cópia do que estava neste computador, se havia.
    pub copia: Option<String>,
}

fn copia_de_seguranca(caminho: &Path) -> Result<PathBuf, String> {
    let base = caminho.with_extension("");
    let quando = chrono::Local::now().format("%Y-%m-%d %Hh%M");
    for n in 1.. {
        let sufixo = if n == 1 { String::new() } else { format!(" ({n})") };
        let destino = PathBuf::from(format!("{} · cópia de {quando}{sufixo}.{EXTENSAO}", base.display()));
        if !destino.exists() {
            std::fs::copy(caminho, &destino).map_err(|e| format!("Não consegui guardar a cópia do teu projecto: {e}"))?;
            return Ok(destino);
        }
    }
    unreachable!()
}

/// Traz o projecto do Hub para este computador. O que cá estava fica guardado numa cópia ao lado.
/// `caminho`: o projecto da peça neste computador, se houver; `pasta`: onde nascem os projectos.
pub async fn trazer(
    hub: &ClienteDoHub,
    peca_id: &str,
    ficheiro_id: &str,
    caminho: Option<&Path>,
    pasta: &Path,
) -> Result<Trazido, String> {
    validar_id(peca_id)?;
    let mut p = descarregar_projecto(hub, ficheiro_id, peca_id).await?;
    let mesmo = |c: &Path| projecto::abrir(c).map(|x| x.id == p.id).unwrap_or(false);
    // Outro projecto da mesma peça não se substitui: o do Hub fica no seu próprio ficheiro.
    let destino = match caminho {
        Some(c) if c.exists() && mesmo(c) => c.to_path_buf(),
        _ => pasta.join(format!("{}.{EXTENSAO}", nome_seguro(&p.id)?)),
    };
    // Já cá está a partir desse mesmo ficheiro (ex.: voltar ao projecto da peça depois de abrir uma versão antiga).
    if ler_ligacao(&destino, peca_id, &p.id).is_some_and(|l| l.ficheiro_id.as_deref() == Some(ficheiro_id)) && destino.exists() {
        return Ok(Trazido { caminho: texto(&destino), copia: None });
    }
    let mut copia = None;
    if destino.exists() {
        copia = Some(copia_de_seguranca(&destino)?);
        // A revisão continua a subir: um ecrã com a cópia antiga não passa por cima desta.
        if let Ok(antes) = projecto::abrir(&destino) {
            p.revisao = p.revisao.max(antes.revisao);
        } else {
            std::fs::remove_file(&destino).map_err(|e| e.to_string())?;
        }
    }
    let g = projecto::gravar(&destino, &p).map_err(|e| e.to_string())?;
    gravar_ligacao(
        &destino,
        &Ligacao {
            peca_id: peca_id.into(),
            projecto_id: g.id.clone(),
            ficheiro_id: Some(ficheiro_id.into()),
            revisao: g.revisao,
            gravado_em: g.gravado_em,
            em: Some(projecto::agora()),
            a_enviar: None,
        },
    )?;
    Ok(Trazido { caminho: texto(&destino), copia: copia.as_deref().map(texto) })
}

fn texto(c: &Path) -> String {
    c.to_string_lossy().into_owned()
}

/// O id vem de um ficheiro descarregado e vai para um caminho: só letras, números e hífenes.
fn nome_seguro(id: &str) -> Result<&str, String> {
    if !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        Ok(id)
    } else {
        Err("O projecto que está no Hub tem um identificador inválido.".into())
    }
}

// ── Versões entregues ──

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Versao {
    pub numero: u32,
    pub em: Option<String>,
    pub quem: Option<String>,
    /// O projecto que fez o vídeo.
    pub ficheiro_id: String,
    /// O vídeo desta versão na pasta da peça, se ainda lá estiver.
    pub video_id: Option<String>,
    pub video_nome: Option<String>,
}

/// O número da versão no nome do vídeo: «Título v3.mp4» → 3.
fn versao_do_video(nome: &str) -> Option<u32> {
    Path::new(nome).file_stem()?.to_str()?.rsplit(' ').next()?.strip_prefix('v')?.parse().ok()
}

/// As versões da peça, da mais nova para a mais antiga.
pub async fn versoes(hub: &ClienteDoHub, peca_id: &str) -> Result<Vec<Versao>, String> {
    validar_id(peca_id)?;
    let peca = ler_peca(hub, peca_id).await?;
    let Some(pasta) = peca.drive_folder_id.filter(|p| !p.is_empty()) else { return Ok(vec![]) };
    let Some(sub) = subpasta(hub, &pasta, PASTA_DAS_VERSOES).await? else { return Ok(vec![]) };
    let videos = listar(hub, &pasta, "files").await?;
    let mut v: Vec<Versao> = listar(hub, &sub, "files")
        .await?
        .into_iter()
        .filter_map(|f| {
            let (numero, quem) = ler_nome_da_versao(&f.name)?;
            let video = videos.iter().find(|x| versao_do_video(&x.name) == Some(numero));
            Some(Versao {
                numero,
                em: f.created_time,
                quem,
                ficheiro_id: f.id,
                video_id: video.map(|x| x.id.clone()),
                video_nome: video.map(|x| x.name.clone()),
            })
        })
        .collect();
    v.sort_by(|a, b| (b.numero, &b.em).cmp(&(a.numero, &a.em)));
    Ok(v)
}

#[derive(Clone, Debug, Serialize)]
pub struct Entregue {
    pub numero: u32,
    pub video: drive::FicheiroNoDrive,
    pub avisos: Vec<String>,
    /// Ver `ResultadoDaSubida::erro_ao_gravar`.
    pub erro_ao_gravar: Option<String>,
}

fn titulo_para_ficheiro(t: &str) -> String {
    let n: String = t
        .chars()
        .map(|c| if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control() { ' ' } else { c })
        .collect();
    let n = n.split_whitespace().collect::<Vec<_>>().join(" ");
    if n.is_empty() { "Vídeo".into() } else { n.chars().take(80).collect::<String>().trim().to_string() }
}

/// Sobe o vídeo e o projecto que o fez como a versão seguinte. Não entrega a peça (isso é `hub_entregar`).
pub async fn subir_versao(
    hub: &ClienteDoHub,
    app: Option<&tauri::AppHandle>,
    subida_id: &str,
    peca_id: &str,
    video: &Path,
    p: &Projecto,
) -> Result<Entregue, String> {
    validar_id(peca_id)?;
    if p.peca.id_hub.as_deref() != Some(peca_id) {
        return Err("O projecto que fez este vídeo não é desta peça.".into());
    }
    if !video.is_file() {
        return Err(format!("Não encontro o vídeo {}.", video.display()));
    }
    drive::recusar_se_nao_cabe(hub, std::fs::metadata(video).map_err(|e| e.to_string())?.len()).await?;
    // Antes de subir seja o que for: numa peça aprovada o Hub não deixa trocar o vídeo.
    drive::recusar_se_fechada(hub, peca_id).await?;
    let pasta = garantir_pasta(hub, peca_id).await?;
    let sub = encontrar_ou_criar(hub, PASTA_DAS_VERSOES, Some(&pasta.id)).await?.id;
    let versoes: Vec<(u32, String)> = listar(hub, &sub, "files").await?.into_iter().filter_map(|f| Some((ler_nome_da_versao(&f.name)?.0, f.id))).collect();
    // Um vídeo grande que ficou a meio (o editor fechou-se) continua com o mesmo número, e o projecto dele pode já lá estar.
    let a_meio = super::grande::a_meio(hub, &pasta.id, video).await.and_then(|a| Some((versao_do_video(&a.nome)?, a.nome)));
    let (numero, nome) = a_meio.unwrap_or_else(|| {
        let numero = versoes.iter().map(|v| v.0).max().unwrap_or(0) + 1;
        let extensao = video.extension().and_then(|e| e.to_str()).unwrap_or("mp4").to_lowercase();
        (numero, format!("{} v{numero}.{extensao}", titulo_para_ficheiro(&p.peca.titulo)))
    });
    let guardado = match versoes.into_iter().find(|v| v.0 == numero) {
        Some((_, id)) => id,
        None => subir_projecto(hub, peca_id, &sub, &nome_da_versao(numero, &quem_sou(hub).await), p).await?.file_id,
    };
    match drive::subir(hub, app, subida_id, peca_id, video, TipoDeFicheiro::Final, Some(nome)).await {
        Ok(r) => {
            let mut avisos = vec![];
            if !r.passou_a_arte_da_peca && r.erro_ao_gravar.is_none() {
                avisos.push("O vídeo subiu, mas a peça continua com o ficheiro que já tinha (não é um vídeo). Troca-o no Hub.".into());
            }
            Ok(Entregue { numero, video: r.ficheiro, avisos, erro_ao_gravar: r.erro_ao_gravar })
        }
        Err(e) => {
            // Uma versão sem vídeo não é uma versão.
            drive::para_o_lixo(hub, &guardado).await;
            Err(e)
        }
    }
}

/// Uma versão antiga como cópia para editar: outro projecto, da mesma peça. Não mexe no projecto actual.
pub async fn copiar_versao(hub: &ClienteDoHub, peca_id: &str, ficheiro_id: &str, pasta: &Path) -> Result<String, String> {
    validar_id(peca_id)?;
    let mut p = descarregar_projecto(hub, ficheiro_id, peca_id).await?;
    p.id = projecto::novo_id();
    p.revisao = 0;
    p.criado_em = projecto::agora();
    let destino = pasta.join(format!("{}.{EXTENSAO}", p.id));
    projecto::gravar(&destino, &p).map_err(|e| e.to_string())?;
    Ok(texto(&destino))
}

// ── O projecto que fez cada exportação ──

fn caminho_da_exportacao(pasta: &Path, video: &Path) -> Result<PathBuf, String> {
    let tamanho = std::fs::metadata(video).map_err(|e| format!("Não consegui ler {}: {e}", video.display()))?.len();
    let nome = video.file_name().and_then(|n| n.to_str()).ok_or("Nome de vídeo inválido.")?;
    Ok(pasta.join("Exportados").join(format!("{nome}.{tamanho}.{EXTENSAO}")))
}

/// Guarda o projecto como estava ao exportar: é ele que sobe com o vídeo, mesmo que se edite depois.
pub fn guardar_da_exportacao(pasta: &Path, video: &Path, p: &Projecto) -> Result<(), String> {
    let destino = caminho_da_exportacao(pasta, video)?;
    std::fs::create_dir_all(destino.parent().expect("tem pasta")).map_err(|e| e.to_string())?;
    let texto = serde_json::to_string(p).map_err(|e| e.to_string())?;
    std::fs::write(&destino, texto).map_err(|e| format!("Não consegui guardar o projecto da exportação: {e}"))
}

pub fn projecto_da_exportacao(pasta: &Path, video: &Path) -> Option<Projecto> {
    projecto::abrir(&caminho_da_exportacao(pasta, video).ok()?).ok()
}

#[cfg(test)]
mod testes;
