//! A versão de ensaio, instalada ao lado do editor de sempre (`tauri.ensaio.conf.json`): identificador, pasta em Documentos e
//! chaves do cofre próprios. É ensaio quando o identificador acaba em `.ensaio`; o editor de sempre fica como estava.
//!
//! Dos projectos que já existem trabalha-se numa cópia: o Montar grava sozinho, e gravava por cima do original.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use tauri::Manager;

static ENSAIO: OnceLock<bool> = OnceLock::new();

fn e_de_ensaio(identificador: &str) -> bool {
    identificador.ends_with(".ensaio")
}

/// A primeira coisa do arranque: o resto pergunta `ligado()`.
pub fn arrancar(app: &tauri::App) {
    let _ = ENSAIO.set(e_de_ensaio(&app.config().identifier));
}

pub fn ligado() -> bool {
    *ENSAIO.get().unwrap_or(&false)
}

fn nome(ensaio: bool) -> &'static str {
    if ensaio { "HN Estúdio (ensaio)" } else { "HN Estúdio" }
}

/// `Documentos/HN Estúdio`, ou a do ensaio.
pub fn pasta_nos_documentos(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let documentos = app.path().document_dir().map_err(|e| format!("não encontrei a pasta Documentos: {e}"))?;
    Ok(documentos.join(nome(ligado())))
}

/// O nome de um serviço no cofre do sistema. Com o mesmo, entrar no ensaio tirava a sessão ao editor de sempre.
pub fn no_cofre(servico: &str) -> String {
    format!("{} · {servico}", nome(ligado()))
}

/// Copia um projecto de fora da pasta do ensaio para lá, com um nome livre. Um que já é de lá fica onde está.
fn trazer(caminho: &Path, pasta: &Path) -> Result<PathBuf, String> {
    if caminho.starts_with(pasta) {
        return Ok(caminho.to_path_buf());
    }
    let falhou = |e: std::io::Error| format!("Não consegui copiar {} para o ensaio: {e}", caminho.display());
    std::fs::create_dir_all(pasta).map_err(falhou)?;
    let base = caminho.file_stem().unwrap_or_default().to_string_lossy();
    let extensao = caminho.extension().unwrap_or_default().to_string_lossy();
    let mut origem = std::fs::File::open(caminho).map_err(falhou)?;
    for n in 1.. {
        let destino = pasta.join(if n == 1 { format!("{base}.{extensao}") } else { format!("{base} ({n}).{extensao}") });
        match std::fs::File::create_new(&destino) {
            Ok(mut f) => {
                if let Err(e) = std::io::copy(&mut origem, &mut f) {
                    let _ = std::fs::remove_file(&destino);
                    return Err(falhou(e));
                }
                return Ok(destino);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(falhou(e)),
        }
    }
    unreachable!("há sempre um número a seguir")
}

/// O ficheiro que o Montar deve abrir quando lhe pedem este. Nos testes automáticos os projectos são todos de teste, e
/// abrem-se onde estão.
#[tauri::command]
pub fn projecto_a_abrir(app: tauri::AppHandle, caminho: String) -> Result<String, String> {
    if !ligado() || std::env::var_os("HN_TESTE_IMPORTAR").is_some() {
        return Ok(caminho);
    }
    let c = trazer(Path::new(&caminho), &pasta_nos_documentos(&app)?.join("Projectos"))?;
    Ok(c.to_string_lossy().into_owned())
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn so_o_identificador_de_ensaio_e_ensaio() {
        assert!(e_de_ensaio("com.hnhitnails.estudio.ensaio"));
        assert!(!e_de_ensaio("com.hnhitnails.estudio"));
        // Sem arrancar (e no editor de sempre) os nomes são os de sempre: mudá-los perdia a sessão e os projectos.
        assert_eq!(no_cofre("Hub"), "HN Estúdio · Hub");
        assert_eq!((nome(false), nome(true)), ("HN Estúdio", "HN Estúdio (ensaio)"));
    }

    #[test]
    fn a_configuracao_de_ensaio_nao_e_a_de_sempre() {
        let ler = |t: &str| serde_json::from_str::<serde_json::Value>(t).unwrap();
        let (sempre, ensaio) = (ler(include_str!("../tauri.conf.json")), ler(include_str!("../tauri.ensaio.conf.json")));
        assert!(!e_de_ensaio(sempre["identifier"].as_str().unwrap()));
        assert!(e_de_ensaio(ensaio["identifier"].as_str().unwrap()));
        assert_ne!(sempre["productName"], ensaio["productName"]);
        // O instalador fecha os processos com o nome do executável: com o mesmo, fechava o editor de sempre.
        assert!(ensaio["mainBinaryName"].is_string() && sempre["mainBinaryName"].is_null());
        // As listas não se juntam, trocam-se: fora o título, a janela tem de ser igual.
        let mut janela = ensaio["app"]["windows"][0].clone();
        janela["title"] = sempre["app"]["windows"][0]["title"].clone();
        assert_eq!(janela, sempre["app"]["windows"][0]);
    }

    #[test]
    fn o_projecto_de_sempre_abre_como_copia_e_nao_muda() {
        let raiz = std::env::temp_dir().join(format!("hn-copia-{}", crate::projecto::novo_id()));
        let (sempre, ensaio) = (raiz.join("HN Estúdio"), raiz.join("HN Estúdio (ensaio)"));
        std::fs::create_dir_all(&sempre).unwrap();
        let original = sempre.join("a.hnestudio");
        std::fs::write(&original, "um").unwrap();

        let copia = trazer(&original, &ensaio).unwrap();
        assert_eq!(copia, ensaio.join("a.hnestudio"));
        std::fs::write(&copia, "mudado").unwrap();
        assert_eq!(std::fs::read_to_string(&original).unwrap(), "um");
        // Outra vez: não pisa o que já se fez na primeira cópia.
        let outra = trazer(&original, &ensaio).unwrap();
        assert_eq!(outra, ensaio.join("a (2).hnestudio"));
        assert_eq!(std::fs::read_to_string(&copia).unwrap(), "mudado");
        // O que já é do ensaio abre onde está, e um que não existe não deixa um vazio.
        assert_eq!(trazer(&copia, &ensaio).unwrap(), copia);
        assert!(trazer(&sempre.join("nao-ha.hnestudio"), &ensaio).is_err());
        assert_eq!(std::fs::read_dir(&ensaio).unwrap().count(), 2);
        std::fs::remove_dir_all(&raiz).unwrap();
    }
}
