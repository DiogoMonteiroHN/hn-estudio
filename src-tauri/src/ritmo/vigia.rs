//! A pasta vigiada: o Davi descarrega no site do Artlist ou do Envato, como sempre, e o editor repara no que lá apareceu.
//! O editor não descarrega nada nem fala com esses sites: as regras deles não deixam. Os ficheiros não se mexem.
//!
//! Só contam os que chegarem DEPOIS de se escolher a pasta: numa pasta de transferências há muita coisa que não é para aqui.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::Manager;

use super::biblioteca::{self, Item, NoEcra};
use super::disco;

/// Um ficheiro parado há menos do que isto (s) pode ainda estar a ser escrito.
const ASSENTAR_S: u64 = 3;
/// Os ZIP do Envato abrem-se numa pasta com outra lá dentro.
const FUNDO: usize = 3;
const MAXIMO: usize = 5000;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Vigia {
    pub pasta: Option<String>,
    /// Já vistos (id do caminho): os que lá estavam ao começar e os que já se mostraram.
    pub vistos: HashSet<String>,
}

fn escondido(p: &Path) -> bool {
    p.file_name().is_some_and(|n| n.to_string_lossy().starts_with('.'))
}

/// Músicas e vídeos da pasta, até `FUNDO` pastas para dentro.
fn ficheiros(pasta: &Path) -> Vec<PathBuf> {
    let (mut v, mut por_ver) = (Vec::new(), vec![(pasta.to_path_buf(), 0)]);
    while let Some((p, fundo)) = por_ver.pop() {
        for e in std::fs::read_dir(&p).into_iter().flatten().flatten() {
            let (c, Ok(tipo)) = (e.path(), e.file_type()) else { continue };
            if escondido(&c) || v.len() >= MAXIMO {
                continue;
            }
            // Atalhos não se seguem: podiam sair da pasta ou andar em círculo.
            if tipo.is_dir() && fundo + 1 < FUNDO {
                por_ver.push((c, fundo + 1));
            } else if tipo.is_file() && biblioteca::tipo_de(&c).is_some() {
                v.push(c);
            }
        }
    }
    v
}

/// O endereço de onde o Windows diz que o ficheiro veio (guardado ao lado dele, em «Zone.Identifier»).
fn endereco(caminho: &Path) -> String {
    if !cfg!(windows) {
        return String::new();
    }
    let mut c = caminho.as_os_str().to_owned();
    c.push(":Zone.Identifier");
    std::fs::read(PathBuf::from(c)).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default()
}

fn palpite(endereco: &str, nome: &str) -> Option<String> {
    let t = format!("{endereco} {nome}").to_lowercase();
    ["artlist", "envato"].into_iter().find(|s| t.contains(s)).map(String::from)
}

/// Escolhe (ou larga) a pasta. O que já lá está fica como visto.
pub fn mudar(estado: &Path, pasta: Option<&Path>) -> Result<Vigia, String> {
    if pasta.is_some_and(|p| !p.is_dir()) {
        return Err("não encontro essa pasta".into());
    }
    let v = Vigia {
        pasta: pasta.map(|p| p.to_string_lossy().into_owned()),
        vistos: pasta.map(ficheiros).unwrap_or_default().iter().map(|c| biblioteca::id_de(c)).collect(),
    };
    let _t = disco::trancar();
    disco::gravar(estado, &v)?;
    Ok(v)
}

/// Junta à biblioteca o que apareceu de novo e devolve o que falta perguntar. Um ficheiro que ainda não se lê (a meio de
/// descarregar) fica para a próxima vez.
pub fn ver(estado: &Path, lista: &Path) -> Result<Vec<Item>, String> {
    let ler = || {
        let _t = disco::trancar();
        disco::ler::<Vigia>(estado)
    };
    let v = ler()?;
    if let Some(pasta) = &v.pasta {
        let agora = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        let mut novos = Vec::new();
        for c in ficheiros(Path::new(pasta)).into_iter().filter(|c| !v.vistos.contains(&biblioteca::id_de(c))) {
            // A data pode vir do site (antiga) ou estar no futuro: só se espera por um ficheiro acabado de escrever.
            let assente = biblioteca::medida(&c).is_some_and(|(tam, s)| tam > 0 && agora.abs_diff(s) >= ASSENTAR_S);
            if !assente {
                continue;
            }
            if let Ok(item) = biblioteca::ler_item(&c) {
                novos.push(Item { por_perguntar: true, palpite: palpite(&endereco(&c), &item.nome), ..item });
            }
        }
        if !novos.is_empty() {
            let ids: Vec<String> = novos.iter().map(|n| n.id.clone()).collect();
            biblioteca::juntar(lista, novos)?;
            let _t = disco::trancar();
            let mut depois: Vigia = disco::ler(estado)?;
            // Se entretanto se escolheu outra pasta, a lista de vistos é a dela.
            if depois.pasta == v.pasta {
                depois.vistos.extend(ids);
                disco::gravar(estado, &depois)?;
            }
        }
    }
    let _t = disco::trancar();
    Ok(disco::ler::<Vec<Item>>(lista)?.into_iter().filter(|x| x.por_perguntar).collect())
}

fn estado(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(disco::pasta(app)?.join("pasta-vigiada.json"))
}

#[derive(Debug, Clone, Serialize)]
pub struct VigiaNoEcra {
    pub pasta: Option<String>,
    /// A pasta de transferências deste computador, para propor.
    pub sugestao: Option<String>,
    pub existe: bool,
}

fn no_ecra(app: &tauri::AppHandle, v: Vigia) -> VigiaNoEcra {
    VigiaNoEcra {
        sugestao: app.path().download_dir().ok().filter(|p| p.is_dir()).map(|p| p.to_string_lossy().into_owned()),
        existe: v.pasta.as_deref().is_some_and(|p| Path::new(p).is_dir()),
        pasta: v.pasta,
    }
}

#[tauri::command]
pub async fn vigia_ler(app: tauri::AppHandle) -> Result<VigiaNoEcra, String> {
    let f = estado(&app)?;
    let v = {
        let _t = disco::trancar();
        disco::ler(&f)?
    };
    Ok(no_ecra(&app, v))
}

#[tauri::command]
pub async fn vigia_mudar(app: tauri::AppHandle, pasta: Option<String>) -> Result<VigiaNoEcra, String> {
    let f = estado(&app)?;
    let v = tauri::async_runtime::spawn_blocking(move || mudar(&f, pasta.as_deref().map(Path::new))).await.map_err(|e| e.to_string())??;
    Ok(no_ecra(&app, v))
}

/// O que chegou à pasta e falta perguntar. O ecrã chama de poucos em poucos segundos.
#[tauri::command]
pub async fn vigia_ver(app: tauri::AppHandle) -> Result<Vec<NoEcra>, String> {
    let (e, l) = (estado(&app)?, biblioteca::ficheiro(&app)?);
    tauri::async_runtime::spawn_blocking(move || {
        // Uma volta de cada vez: a anterior pode ainda estar a ler um vídeo grande.
        static VOLTA: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let _v = VOLTA.lock().unwrap_or_else(|e| e.into_inner());
        ver(&e, &l).map(biblioteca::para_o_ecra)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::ritmo::biblioteca::{responder, Resposta, Tipo};

    fn gerar(f: &Path, video: bool) {
        std::fs::create_dir_all(f.parent().unwrap()).unwrap();
        let mut c = std::process::Command::new("ffmpeg");
        c.args(["-v", "error", "-y", "-f", "lavfi", "-i", if video { "color=s=64x64:d=1" } else { "sine=d=1" }]).arg(f);
        assert!(c.status().unwrap().success());
        envelhecer(f);
    }
    fn envelhecer(f: &Path) {
        let ha_pouco = std::time::SystemTime::now() - std::time::Duration::from_secs(60);
        std::fs::OpenOptions::new().append(true).open(f).unwrap().set_modified(ha_pouco).unwrap();
    }
    fn nomes(v: &[Item]) -> Vec<&str> {
        let mut n: Vec<&str> = v.iter().map(|x| x.nome.as_str()).collect();
        n.sort_unstable();
        n
    }

    #[test]
    fn repara_no_que_chega_depois_e_pergunta_uma_vez() {
        let raiz = std::env::temp_dir().join(format!("hn-vigia-{}", crate::projecto::novo_id()));
        let (pasta, estado, lista) = (raiz.join("Transferências"), raiz.join("vigia.json"), raiz.join("biblioteca.json"));
        gerar(&pasta.join("antiga.mp3"), false);
        assert_eq!(ver(&estado, &lista).unwrap(), [], "sem pasta escolhida não se olha para nada");
        assert!(mudar(&estado, Some(&raiz.join("não existe"))).is_err());
        mudar(&estado, Some(&pasta)).unwrap();
        assert_eq!(ver(&estado, &lista).unwrap(), [], "o que já lá estava não é para aqui");

        gerar(&pasta.join("Artlist - Neve.mp4"), true);
        gerar(&pasta.join("Pacote do Envato/Áudio/Leve.wav"), false);
        std::fs::write(pasta.join("documento.pdf"), b"x").unwrap();
        std::fs::write(pasta.join("a-descarregar.mp3.crdownload"), b"x").unwrap();
        std::fs::write(pasta.join("a-meio.mp3"), b"lixo").unwrap(); // acabado de escrever e ilegível
        let v = ver(&estado, &lista).unwrap();
        assert_eq!(nomes(&v), ["Artlist - Neve.mp4", "Leve.wav"]);
        let neve = v.iter().find(|x| x.tipo == Tipo::Video).unwrap();
        assert_eq!((neve.palpite.as_deref(), neve.origem.clone()), (Some("artlist"), None), "o palpite não é resposta");

        responder(&lista, &neve.id, Resposta { origem: Some("artlist".into()), licenca: None, feito_com_ia: true }).unwrap();
        assert_eq!(nomes(&ver(&estado, &lista).unwrap()), ["Leve.wav"]);
        // «Não é para aqui»: sai da lista e não volta a aparecer.
        let _t = disco::trancar();
        let mut b: Vec<Item> = disco::ler(&lista).unwrap();
        b.retain(|x| x.nome != "Leve.wav");
        disco::gravar(&lista, &b).unwrap();
        drop(_t);
        assert_eq!(ver(&estado, &lista).unwrap(), []);

        // Acabou de descarregar: agora lê-se.
        gerar(&pasta.join("a-meio.mp3"), false);
        assert_eq!(nomes(&ver(&estado, &lista).unwrap()), ["a-meio.mp3"]);
        assert_eq!(mudar(&estado, None).unwrap(), Vigia::default());
        std::fs::remove_dir_all(raiz).unwrap();
    }

    #[test]
    fn o_endereco_diz_de_onde_veio() {
        assert_eq!(palpite("[ZoneTransfer]\r\nReferrerUrl=https://artlist.io/song/1\r\n", "x.mp3").as_deref(), Some("artlist"));
        assert_eq!(palpite("HostUrl=https://elements.envato.com/", "x.wav").as_deref(), Some("envato"));
        assert_eq!(palpite("", "ferias.mp4"), None);
    }
}
