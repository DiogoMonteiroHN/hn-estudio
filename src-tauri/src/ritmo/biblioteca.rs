//! As músicas (e os vídeos) que o editor já conhece neste computador: de onde vieram, com que licença, se foram feitos
//! por IA, e as batidas já contadas. Só se guarda o caminho: os ficheiros nunca se copiam nem se apagam.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::{disco, Contagem};
use crate::corte::{copias, musica, sitios, sondar};

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Tipo {
    #[default]
    Musica,
    Video,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Item {
    /// Do caminho: o mesmo ficheiro é sempre o mesmo item.
    pub id: String,
    pub caminho: String,
    pub nome: String,
    pub tipo: Tipo,
    pub duracao_ms: i64,
    /// Se mudarem, o ficheiro é outro e as batidas voltam a contar-se.
    pub tamanho: u64,
    pub modificado_s: u64,
    /// `envato`, `hub`, `outra` (ou `artlist`, só em coisas antigas), ou `null` se ainda não se perguntou.
    pub origem: Option<String>,
    /// Como o Davi a escreveu (ex.: «comercial, até 12/2027»).
    pub licenca: Option<String>,
    /// O ficheiro do certificado da licença, se veio com ela.
    pub certificado: Option<String>,
    pub feito_com_ia: bool,
    /// Quando entrou (RFC 3339).
    pub entrou_em: String,
    pub contagem: Option<Contagem>,
    /// Apareceu na pasta vigiada e ainda não se disse de onde veio.
    pub por_perguntar: bool,
    /// De onde parece ter vindo (pelo endereço que o Windows guarda ou pelo nome). É só um palpite: pergunta-se à mesma.
    pub palpite: Option<String>,
}

/// O que o Davi responde sobre um ficheiro.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct Resposta {
    pub origem: Option<String>,
    pub licenca: Option<String>,
    #[serde(default)]
    pub feito_com_ia: bool,
}

const MUSICA: [&str; 8] = ["mp3", "wav", "m4a", "aac", "flac", "ogg", "aif", "aiff"];
const VIDEO: [&str; 6] = ["mp4", "mov", "m4v", "webm", "mkv", "mxf"];

pub fn tipo_de(caminho: &Path) -> Option<Tipo> {
    let e = caminho.extension()?.to_string_lossy().to_lowercase();
    if MUSICA.contains(&e.as_str()) {
        Some(Tipo::Musica)
    } else {
        VIDEO.contains(&e.as_str()).then_some(Tipo::Video)
    }
}

pub fn ficheiro(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(disco::pasta(app)?.join("biblioteca.json"))
}

pub fn id_de(caminho: &Path) -> String {
    format!("{:016x}", copias::fnv1a(&caminho.to_string_lossy()))
}

/// Tamanho e data (s) do ficheiro, esteja ele onde estiver agora.
pub fn medida(caminho: &Path) -> Option<(u64, u64)> {
    let m = std::fs::metadata(sitios::do_som(&caminho.to_string_lossy())).ok().filter(|m| m.is_file())?;
    let s = m.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_secs();
    Some((m.len(), s))
}

/// Lê um ficheiro novo: o que é e quanto dura.
pub fn ler_item(caminho: &Path) -> Result<Item, String> {
    let tipo = tipo_de(caminho).ok_or("não é música nem vídeo que o editor conheça")?;
    let (tamanho, modificado_s) = medida(caminho).ok_or("não encontro esse ficheiro")?;
    let duracao_ms = match tipo {
        Tipo::Musica => musica::ler(caminho)?.duracao_ms,
        Tipo::Video => sondar::sondar(&sitios::do_som(&caminho.to_string_lossy()))?.duracao_ms,
    };
    Ok(Item {
        id: id_de(caminho),
        caminho: caminho.to_string_lossy().into_owned(),
        nome: caminho.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        tipo,
        duracao_ms,
        tamanho,
        modificado_s,
        entrou_em: crate::projecto::agora(),
        ..Default::default()
    })
}

/// Junta ficheiros à lista (os mais novos primeiro). Um que já lá esteja fica com o que se sabia dele.
pub fn juntar(lista: &Path, novos: Vec<Item>) -> Result<Vec<Item>, String> {
    let _t = disco::trancar();
    let mut v: Vec<Item> = disco::ler(lista)?;
    for n in novos {
        match v.iter_mut().find(|x| x.id == n.id) {
            Some(x) if (x.tamanho, x.modificado_s) == (n.tamanho, n.modificado_s) => {}
            Some(x) => *x = Item { por_perguntar: x.origem.is_none() && n.por_perguntar, origem: x.origem.clone(), licenca: x.licenca.clone(), certificado: x.certificado.clone(), feito_com_ia: x.feito_com_ia, ..n },
            None => v.insert(0, n),
        }
    }
    disco::gravar(lista, &v)?;
    Ok(v)
}

pub fn responder(lista: &Path, id: &str, r: Resposta) -> Result<Vec<Item>, String> {
    let _t = disco::trancar();
    let mut v: Vec<Item> = disco::ler(lista)?;
    let x = v.iter_mut().find(|x| x.id == id).ok_or("esse ficheiro já não está na lista")?;
    let limpo = |t: Option<String>| t.map(|t| t.trim().to_string()).filter(|t| !t.is_empty());
    (x.origem, x.licenca, x.feito_com_ia, x.por_perguntar) = (limpo(r.origem), limpo(r.licenca), r.feito_com_ia, false);
    disco::gravar(lista, &v)?;
    Ok(v)
}

/// As batidas de uma música: as guardadas, se o ficheiro for o mesmo; senão conta-as e guarda-as.
pub fn contagem(lista: &Path, caminho: &Path) -> Result<Contagem, String> {
    let id = id_de(caminho);
    let agora = medida(caminho);
    let guardada = {
        let _t = disco::trancar();
        disco::ler::<Vec<Item>>(lista)?.into_iter().find(|x| x.id == id && Some((x.tamanho, x.modificado_s)) == agora).and_then(|x| x.contagem)
    };
    let guardada = guardada.filter(|c| c.versao >= super::VERSAO_DA_CONTAGEM);
    if let Some(c) = guardada {
        return Ok(c);
    }
    // Conta-se sem a tranca: leva segundos.
    let c = super::contar(caminho)?;
    let mut item = ler_item(caminho)?;
    item.contagem = Some(c.clone());
    let _t = disco::trancar();
    let mut v: Vec<Item> = disco::ler(lista)?;
    match v.iter_mut().find(|x| x.id == id) {
        Some(x) => (x.contagem, x.tamanho, x.modificado_s, x.duracao_ms) = (item.contagem, item.tamanho, item.modificado_s, item.duracao_ms),
        None => v.insert(0, item),
    }
    disco::gravar(lista, &v)?;
    Ok(c)
}

/// Um item e se o ficheiro está lá agora (o disco pode estar desligado).
#[derive(Debug, Clone, Serialize)]
pub struct NoEcra {
    #[serde(flatten)]
    pub item: Item,
    pub existe: bool,
    /// Onde está agora, se mudou de sítio: quem o importar de lá é o mesmo ficheiro, com a mesma origem e a mesma licença.
    pub mudou_para: Option<String>,
}

pub fn para_o_ecra(v: Vec<Item>) -> Vec<NoEcra> {
    let onde = |x: &Item| sitios::de(&x.caminho, x.tamanho).unwrap_or_else(|| sitios::do_som(&x.caminho));
    v.into_iter()
        .map(|item| {
            let f = onde(&item);
            NoEcra { existe: f.is_file(), mudou_para: (f != Path::new(&item.caminho)).then(|| f.to_string_lossy().into_owned()), item }
        })
        .collect()
}

#[tauri::command]
pub async fn biblioteca_ler(app: tauri::AppHandle) -> Result<Vec<NoEcra>, String> {
    let f = ficheiro(&app)?;
    // O disco externo pode demorar a responder: fora da linha do ecrã.
    tauri::async_runtime::spawn_blocking(move || {
        let v = {
            let _t = disco::trancar();
            disco::ler(&f)?
        };
        Ok(para_o_ecra(v))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Junta uma música escolhida à mão e conta-lhe as batidas.
#[tauri::command]
pub async fn biblioteca_juntar(app: tauri::AppHandle, caminho: String) -> Result<Vec<NoEcra>, String> {
    let f = ficheiro(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let c = Path::new(&caminho);
        sitios::e_este_agora(c)?;
        let item = ler_item(c)?;
        let musica = item.tipo == Tipo::Musica;
        let mut v = juntar(&f, vec![item])?;
        if musica {
            contagem(&f, c)?;
            let _t = disco::trancar();
            v = disco::ler(&f)?;
        }
        Ok(para_o_ecra(v))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn biblioteca_responder(app: tauri::AppHandle, id: String, resposta: Resposta) -> Result<Vec<NoEcra>, String> {
    let f = ficheiro(&app)?;
    tauri::async_runtime::spawn_blocking(move || responder(&f, &id, resposta).map(para_o_ecra)).await.map_err(|e| e.to_string())?
}

/// Tira da lista. O ficheiro fica onde está.
#[tauri::command]
pub async fn biblioteca_tirar(app: tauri::AppHandle, id: String) -> Result<Vec<NoEcra>, String> {
    let f = ficheiro(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _t = disco::trancar();
        let mut v: Vec<Item> = disco::ler(&f)?;
        v.retain(|x| x.id != id);
        disco::gravar(&f, &v)?;
        Ok(para_o_ecra(v))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Uma cópia leve da música, na cache que o ecrã pode abrir, para a ouvir antes de escolher.
#[tauri::command]
pub async fn biblioteca_ouvir(app: tauri::AppHandle, caminho: String) -> Result<String, String> {
    let pasta = copias::pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let m = musica::ler(Path::new(&caminho))?;
        musica::copia(&pasta, &m, &Default::default()).map(|c| c.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod testes {
    use super::*;

    fn tom(f: &Path, freq: u32) {
        let r = std::process::Command::new("ffmpeg")
            .args(["-v", "error", "-y", "-f", "lavfi", "-i", &format!("sine=f={freq}:d=6")]).arg(f).output().unwrap();
        assert!(r.status.success(), "{}", String::from_utf8_lossy(&r.stderr));
    }

    #[test]
    fn guarda_o_que_se_respondeu_e_so_conta_uma_vez_o_mesmo_ficheiro() {
        let pasta = std::env::temp_dir().join(format!("hn-biblioteca-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let (lista, m) = (pasta.join("biblioteca.json"), pasta.join("Leve.wav"));
        tom(&m, 300);
        let v = juntar(&lista, vec![ler_item(&m).unwrap()]).unwrap();
        assert_eq!((v.len(), v[0].tipo, v[0].duracao_ms, v[0].origem.clone()), (1, Tipo::Musica, 6000, None));
        let r = Resposta { origem: Some("artlist".into()), licenca: Some("  Pro ".into()), feito_com_ia: true };
        let v = responder(&lista, &v[0].id, r).unwrap();
        assert_eq!((v[0].licenca.as_deref(), v[0].feito_com_ia), (Some("Pro"), true));
        // Contou-se: um tom contínuo não tem batida, e isso também se guarda.
        assert_eq!(contagem(&lista, &m).unwrap().batidas_ms, Vec::<i64>::new());
        let mut v: Vec<Item> = disco::ler(&lista).unwrap();
        assert_eq!((v.len(), v[0].licenca.as_deref()), (1, Some("Pro")));
        v[0].contagem.as_mut().unwrap().bpm = Some(77.0); // marca: se voltasse a contar, desaparecia
        disco::gravar(&lista, &v).unwrap();
        assert_eq!(contagem(&lista, &m).unwrap().bpm, Some(77.0));
        // Outro ficheiro com o mesmo nome: conta-se outra vez, e a origem continua a ser a que se disse.
        std::fs::write(&m, []).unwrap();
        tom(&m, 200);
        std::fs::OpenOptions::new().append(true).open(&m).unwrap().set_modified(std::time::UNIX_EPOCH + std::time::Duration::from_secs(9)).unwrap();
        assert_eq!(contagem(&lista, &m).unwrap().bpm, None);
        let v = juntar(&lista, vec![ler_item(&m).unwrap()]).unwrap();
        assert_eq!((v.len(), v[0].origem.as_deref()), (1, Some("artlist")));
        assert!(ler_item(&pasta.join("texto.txt")).is_err());
        assert!(responder(&lista, "nada", Resposta::default()).is_err());
        std::fs::remove_dir_all(pasta).unwrap();
    }
}
