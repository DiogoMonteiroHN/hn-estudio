//! O módulo Marcas: as marcas que a pessoa pode ver, a ficha de cada uma e a descarga dos ficheiros. Só lê do Hub, onde as
//! marcas continuam a ser geridas.
//!
//! - A lista é a mesma do Hub (`marketing_marcas_resumo`). Sem acesso ao Marketing o Hub devolve zero linhas em vez de
//!   um erro, por isso uma lista vazia só vale depois de `has_module_permission` dizer que a conta tem acesso.
//! - Ir buscar os ficheiros ao Drive e descarregá-los é comum à Biblioteca: `descargas.rs`.
//! - A capa, as legendas e o Vídeo lêem a marca por `marca.rs`, que não muda.
//!
//! Os erros vão para o ecrã com um código, para ele os dizer nas cinco línguas.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::Emitter;

use super::cliente::ClienteDoHub;
use super::descargas::{abrir_no_drive, confirmar_acesso, erro, ler, ler_ate, limpar_restos, miniatura, nome_seguro, numerar, parar, registos, ver_a_pasta, Activa, Alvo, Como, Erro, Fim, Lote, Progresso, Resultado, SeExistir};
use super::marca::{formato_do_ficheiro, validar_codigo, validar_id};

// ── Ler do Hub ──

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
        miniatura(hub, drive_id, 480).await?
    };
    ler_ate(r, limite).await
}

// ── Descarregar para uma pasta ──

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

fn planear(linhas: Vec<Linha>, p: &Pedido) -> Vec<Alvo> {
    let mut alvos: Vec<Alvo> = linhas
        .into_iter()
        .map(|l| {
            let dentro = p.subpasta.as_deref().map_or_else(PathBuf::new, |s| Path::new(&nome_seguro(s)).join(nome_seguro(p.seccoes.get(&l.seccao).unwrap_or(&l.seccao))));
            let (base, ext) = nome_do_ficheiro(&l);
            Alvo { drive_id: l.no_drive().unwrap_or_default().into(), id: l.id, tamanho: l.tamanho, dentro, base, ext, n: 1 }
        })
        .collect();
    numerar(&mut alvos, &p.ocupados);
    alvos
}

pub async fn descarregar(hub: &ClienteDoHub, p: &Pedido, registos: &Path, avisar: &(dyn Fn(Progresso) + Send + Sync)) -> Result<Fim, Erro> {
    validar_codigo(&p.codigo).map_err(|e| erro("nao_existe", e))?;
    ver_a_pasta(&p.pasta)?;
    let activa = Activa::nova(&p.descarga_id, registos);

    // Lê-se outra vez do Hub: um ficheiro retirado entretanto já não se descarrega.
    let tudo_parado = || Fim::Acabou {
        pasta: p.pasta.to_string_lossy().into_owned(),
        ficheiros: p.ids.iter().map(|id| Resultado { id: id.clone(), nome: String::new(), como: Como::Parado, erro: None }).collect(),
    };
    let lidas = tokio::select! {
        biased;
        _ = activa.parar.cancelled() => return Ok(tudo_parado()),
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
    activa.descarregar(hub, &Lote { pasta: &p.pasta, se_existir: p.se_existir }, planear(linhas, p), resultados, avisar).await
}

// ── Comandos para o ecrã ──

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
