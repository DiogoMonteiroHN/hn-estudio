//! Capa a partir de um fotograma: guardar o PNG 1080×1920 na pasta do projecto da peça.
//!
//! O ecrã desenha a capa em canvas e manda os bytes do PNG crus (sem JSON). Aqui:
//! - confirma-se que é mesmo um PNG 1080×1920 (o que a peça e as redes esperam);
//! - grava-se em `<projecto>/capa/capa-vN.png`, sempre numa versão nova: uma capa
//!   anterior (talvez já aprovada) nunca é substituída;
//! - com o projecto da peça (formato da F1, `docs/projecto.md`): grava ao lado do ficheiro, em
//!   `<pasta do projecto>/<nome do projecto>-capa/`, e escreve o campo `capa` do projecto
//!   (`tempo_ms`, `imagem`, `titulo`) pela gravação atómica da F1;
//! - sem projecto conhecido, vai para `Documentos/HN Estúdio/<peça>/capa`.

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::ipc::{InvokeBody, Request};
use tauri::Manager;

pub const LARGURA: u32 = 1080;
pub const ALTURA: u32 = 1920;

#[derive(Debug, Serialize, PartialEq)]
pub struct CapaGuardada {
    pub caminho: String,
    pub pasta: String,
    pub versao: u32,
    /// O campo `capa` do projecto ficou escrito.
    pub projecto_actualizado: bool,
    /// O PNG ficou gravado mas há algo a dizer (ex.: o projecto não foi actualizado e porquê).
    pub aviso: Option<String>,
}

/// Lê largura e altura do cabeçalho IHDR de um PNG.
pub fn medidas_png(bytes: &[u8]) -> Result<(u32, u32), String> {
    const ASSINATURA: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    if bytes.len() < 24 || bytes[..8] != ASSINATURA {
        return Err("o ficheiro não é um PNG".into());
    }
    if &bytes[12..16] != b"IHDR" {
        return Err("PNG sem cabeçalho IHDR".into());
    }
    let largura = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let altura = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
    Ok((largura, altura))
}

/// A capa tem de ser 1080×1920.
pub fn validar_capa(bytes: &[u8]) -> Result<(), String> {
    let (l, a) = medidas_png(bytes)?;
    if (l, a) != (LARGURA, ALTURA) {
        return Err(format!("a capa tem {l}×{a}; tem de ter {LARGURA}×{ALTURA}"));
    }
    Ok(())
}

/// Desfaz o `encodeURIComponent` do ecrã (os cabeçalhos HTTP só levam ASCII).
pub fn descodificar_percentagem(texto: &str) -> Result<String, String> {
    let b = texto.as_bytes();
    let mut saida = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let hex = texto
                .get(i + 1..i + 3)
                .ok_or_else(|| "cabeçalho mal codificado".to_string())?;
            let v = u8::from_str_radix(hex, 16).map_err(|_| "cabeçalho mal codificado".to_string())?;
            saida.push(v);
            i += 3;
        } else {
            saida.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(saida).map_err(|_| "cabeçalho não é UTF-8".into())
}

/// Nome de pasta seguro a partir do nome da peça (o ecrã já o manda simplificado; aqui garante-se).
pub fn nome_seguro(nome: &str) -> String {
    let limpo: String = nome
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' { c.to_ascii_lowercase() } else { '-' })
        .collect();
    let limpo = limpo.trim_matches('-').to_string();
    let limpo: String = limpo.chars().take(60).collect();
    if limpo.is_empty() || limpo.chars().all(|c| c == '-') {
        "sem-peca".into()
    } else {
        limpo
    }
}

/// Próxima versão livre: capa-v1.png, capa-v2.png… nunca escreve por cima.
pub fn proxima_versao(pasta: &Path) -> u32 {
    let mut maior = 0;
    if let Ok(entradas) = fs::read_dir(pasta) {
        for e in entradas.flatten() {
            let nome = e.file_name().to_string_lossy().to_string();
            if let Some(n) = nome
                .strip_prefix("capa-v")
                .and_then(|r| r.strip_suffix(".png"))
                .and_then(|n| n.parse::<u32>().ok())
            {
                maior = maior.max(n);
            }
        }
    }
    maior + 1
}

/// Valida e grava a capa em `pasta`, numa versão nova.
pub fn gravar_capa(pasta: &Path, bytes: &[u8]) -> Result<CapaGuardada, String> {
    validar_capa(bytes)?;
    fs::create_dir_all(pasta).map_err(|e| format!("não consegui criar a pasta {}: {e}", pasta.display()))?;
    // create_new: se outra gravação ganhar a mesma versão entre a leitura e a escrita, tenta a seguinte.
    for _ in 0..100 {
        let versao = proxima_versao(pasta);
        let caminho = pasta.join(format!("capa-v{versao}.png"));
        match fs::OpenOptions::new().write(true).create_new(true).open(&caminho) {
            Ok(mut f) => {
                use std::io::Write;
                f.write_all(bytes)
                    .and_then(|_| f.sync_all())
                    .map_err(|e| format!("não consegui gravar {}: {e}", caminho.display()))?;
                return Ok(CapaGuardada {
                    caminho: caminho.display().to_string(),
                    pasta: pasta.display().to_string(),
                    versao,
                    projecto_actualizado: false,
                    aviso: None,
                });
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("não consegui gravar {}: {e}", caminho.display())),
        }
    }
    Err("demasiadas capas na pasta".into())
}

fn cabecalho(request: &Request<'_>, nome: &str) -> Result<Option<String>, String> {
    match request.headers().get(nome) {
        None => Ok(None),
        Some(v) => {
            let texto = v.to_str().map_err(|_| format!("cabeçalho {nome} inválido"))?;
            Ok(Some(descodificar_percentagem(texto)?))
        }
    }
}

/// Pasta das capas de um projecto: ao lado do ficheiro, `<nome>-capa/`.
pub fn pasta_do_projecto(ficheiro: &Path) -> PathBuf {
    let nome = ficheiro
        .file_stem()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "projecto".into());
    ficheiro.parent().unwrap_or_else(|| Path::new(".")).join(format!("{nome}-capa"))
}

/// Escreve o campo `capa` do projecto (abrir + gravar da F1: atómico e recusa se o disco for mais novo).
pub fn registar_no_projecto(
    ficheiro: &Path,
    imagem: &str,
    tempo_ms: Option<i64>,
    titulo: Option<String>,
) -> Result<(), String> {
    let mut p = crate::projecto::abrir(ficheiro).map_err(|e| e.to_string())?;
    p.capa = Some(crate::projecto::Capa {
        tempo_ms,
        imagem: Some(imagem.to_string()),
        titulo: titulo.filter(|t| !t.trim().is_empty()),
    });
    crate::projecto::gravar(ficheiro, &p).map_err(|e| e.to_string())?;
    Ok(())
}

/// Grava o PNG da capa. Corpo: bytes do PNG. Cabeçalhos (percent-encoded):
/// `x-peca` (nome da peça), `x-projecto` (opcional, ficheiro `.hnestudio` da peça),
/// `x-tempo-ms` (opcional, fotograma escolhido), `x-titulo` (opcional).
#[tauri::command]
pub fn capa_guardar(app: tauri::AppHandle, request: Request<'_>) -> Result<CapaGuardada, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("a capa tem de chegar como bytes".into());
    };
    let peca = nome_seguro(&cabecalho(&request, "x-peca")?.unwrap_or_default());
    let projecto = cabecalho(&request, "x-projecto")?
        .filter(|p| !p.trim().is_empty())
        .map(PathBuf::from);
    let tempo_ms = cabecalho(&request, "x-tempo-ms")?.and_then(|t| t.parse::<i64>().ok());
    let titulo = cabecalho(&request, "x-titulo")?;

    let pasta = match &projecto {
        Some(ficheiro) => pasta_do_projecto(ficheiro),
        None => {
            let documentos = app
                .path()
                .document_dir()
                .map_err(|e| format!("não encontrei a pasta Documentos: {e}"))?;
            documentos.join("HN Estúdio").join(peca).join("capa")
        }
    };
    let mut guardada = gravar_capa(&pasta, bytes)?;
    if let Some(ficheiro) = projecto {
        match registar_no_projecto(&ficheiro, &guardada.caminho, tempo_ms, titulo) {
            Ok(()) => guardada.projecto_actualizado = true,
            Err(e) => {
                guardada.aviso = Some(format!("a imagem ficou gravada, mas o projecto não foi actualizado: {e}"))
            }
        }
    }
    Ok(guardada)
}

/// Abre a pasta no Explorador do Windows (ou no gestor de ficheiros noutros sistemas).
#[tauri::command]
pub fn capa_abrir_pasta(pasta: String) -> Result<(), String> {
    let caminho = PathBuf::from(&pasta);
    if !caminho.is_dir() {
        return Err(format!("a pasta {pasta} não existe"));
    }
    #[cfg(target_os = "windows")]
    let programa = "explorer";
    #[cfg(target_os = "macos")]
    let programa = "open";
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let programa = "xdg-open";
    std::process::Command::new(programa)
        .arg(&caminho)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("não consegui abrir a pasta: {e}"))
}

#[cfg(test)]
mod testes {
    use super::*;

    fn png(l: u32, a: u32) -> Vec<u8> {
        let mut b = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13];
        b.extend_from_slice(b"IHDR");
        b.extend_from_slice(&l.to_be_bytes());
        b.extend_from_slice(&a.to_be_bytes());
        b.extend_from_slice(&[8, 6, 0, 0, 0]);
        b
    }

    fn pasta_temporaria(nome: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("hn-estudio-teste-{nome}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        p
    }

    #[test]
    fn le_medidas_do_png() {
        assert_eq!(medidas_png(&png(1080, 1920)), Ok((1080, 1920)));
        assert!(medidas_png(b"nao e png nenhum, nem perto disso").is_err());
        assert!(medidas_png(&[0x89, b'P']).is_err());
    }

    #[test]
    fn so_aceita_1080x1920() {
        assert!(validar_capa(&png(1080, 1920)).is_ok());
        let erro = validar_capa(&png(1920, 1080)).unwrap_err();
        assert!(erro.contains("1920×1080"), "{erro}");
    }

    #[test]
    fn descodifica_cabecalhos() {
        assert_eq!(
            descodificar_percentagem("C%3A%5CUsers%5CUtilizador%5CV%C3%ADdeos").unwrap(),
            "C:\\Users\\Utilizador\\Vídeos"
        );
        assert_eq!(descodificar_percentagem("reel-exemplo").unwrap(), "reel-exemplo");
        assert!(descodificar_percentagem("%E").is_err());
        assert!(descodificar_percentagem("%ZZ").is_err());
    }

    #[test]
    fn nomes_seguros() {
        assert_eq!(nome_seguro("reel-exemplo-a"), "reel-exemplo-a");
        assert_eq!(nome_seguro("../../Windows"), "------windows".trim_matches('-'));
        assert_eq!(nome_seguro(""), "sem-peca");
        assert_eq!(nome_seguro("///"), "sem-peca");
    }

    #[test]
    fn grava_versoes_sem_substituir() {
        let pasta = pasta_temporaria("versoes");
        let a = gravar_capa(&pasta, &png(1080, 1920)).unwrap();
        let b = gravar_capa(&pasta, &png(1080, 1920)).unwrap();
        assert_eq!((a.versao, b.versao), (1, 2));
        assert!(pasta.join("capa-v1.png").is_file());
        assert!(pasta.join("capa-v2.png").is_file());
        // Um buraco (v1 apagada) não faz reutilizar números: segue a maior.
        fs::remove_file(pasta.join("capa-v1.png")).unwrap();
        assert_eq!(gravar_capa(&pasta, &png(1080, 1920)).unwrap().versao, 3);
        fs::remove_dir_all(&pasta).unwrap();
    }

    #[test]
    fn escreve_a_capa_no_projecto() {
        let pasta = pasta_temporaria("projecto");
        let ficheiro = pasta.join("abc.hnestudio");
        let p = crate::projecto::novo("Reel de exemplo", None);
        crate::projecto::gravar(&ficheiro, &p).unwrap();

        let capas = pasta_do_projecto(&ficheiro);
        assert_eq!(capas, pasta.join("abc-capa"));
        let g = gravar_capa(&capas, &png(1080, 1920)).unwrap();
        registar_no_projecto(&ficheiro, &g.caminho, Some(22_000), Some("Título".into())).unwrap();

        let lido = crate::projecto::abrir(&ficheiro).unwrap();
        let capa = lido.capa.expect("capa escrita");
        assert_eq!(capa.tempo_ms, Some(22_000));
        assert_eq!(capa.imagem.as_deref(), Some(g.caminho.as_str()));
        assert_eq!(capa.titulo.as_deref(), Some("Título"));
        fs::remove_dir_all(&pasta).unwrap();
    }

    #[test]
    fn recusa_medida_errada_sem_criar_ficheiro() {
        let pasta = pasta_temporaria("errada");
        assert!(gravar_capa(&pasta, &png(1080, 1080)).is_err());
        assert!(!pasta.exists());
    }
}
