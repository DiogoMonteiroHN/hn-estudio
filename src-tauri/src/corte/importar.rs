//! Importar brutos do computador: um `Bruto` do projecto por ficheiro, com os metadados lidos pelo ffprobe.
//! Os originais não se copiam nem se mexem: fica o caminho (normalmente no disco externo do Davi).

use std::path::Path;

use serde::Serialize;

use super::sondar;
use crate::projecto::{novo_id, Bruto, Original};

/// Resultado de importar um ficheiro: o bruto, ou o erro a mostrar ao Davi.
#[derive(Debug, Serialize)]
pub struct Importado {
    pub caminho: String,
    pub bruto: Option<Bruto>,
    pub erro: Option<String>,
}

/// Importa um ficheiro (corre o ffprobe; pode demorar um pouco em discos lentos).
pub fn importar_um(caminho: &Path) -> Result<Bruto, String> {
    let meta = std::fs::metadata(caminho).map_err(|e| format!("não consegui abrir o ficheiro: {e}"))?;
    if !meta.is_file() {
        return Err("não é um ficheiro".into());
    }
    let mut media = sondar::sondar(caminho)?;
    if media.cor.curva.is_none() {
        media.cor = sondar::cor_pela_imagem(caminho, &media).unwrap_or(media.cor);
    }
    // Só som também entra: um gravador à parte pode ser o microfone de uma aula (`camaras`).
    if media.largura.is_none() && media.audio.is_none() {
        return Err("o ficheiro não tem imagem nem som".into());
    }
    let modificado_em = meta
        .modified()
        .ok()
        .map(|t| chrono::DateTime::<chrono::Utc>::from(t).to_rfc3339_opts(chrono::SecondsFormat::Secs, true));
    Ok(Bruto {
        id: novo_id(),
        nome: caminho.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        original: Original {
            caminho: caminho.to_string_lossy().into_owned(),
            disco: etiqueta_do_disco(caminho),
            tamanho_bytes: meta.len(),
            modificado_em,
            resumo: crate::ia::guardado::chave(caminho).ok(),
        },
        comprimido: None,
        media,
        claquete: None,
        ruido_da_sala: None,
    })
}

pub fn importar(caminhos: &[String]) -> Vec<Importado> {
    caminhos
        .iter()
        .map(|c| match importar_um(Path::new(c)) {
            Ok(b) => Importado { caminho: c.clone(), bruto: Some(b), erro: None },
            Err(e) => Importado { caminho: c.clone(), bruto: None, erro: Some(e) },
        })
        .collect()
}

/// O ficheiro está num disco de rede? Ler daí depende da ligação, e o ecrã avisa.
#[cfg(windows)]
pub fn na_rede(caminho: &Path) -> bool {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{GetDriveTypeW, GetVolumePathNameW};
    const REMOTO: u32 = 4; // DRIVE_REMOTE
    let largo: Vec<u16> = caminho.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let mut raiz = [0u16; 261];
    // SAFETY: buffers válidos, tamanho passado correctamente, cadeias terminadas em zero.
    unsafe { GetVolumePathNameW(largo.as_ptr(), raiz.as_mut_ptr(), raiz.len() as u32) != 0 && GetDriveTypeW(raiz.as_ptr()) == REMOTO }
}

#[cfg(not(windows))]
pub fn na_rede(_caminho: &Path) -> bool {
    false
}

/// Etiqueta (nome) do disco onde está o ficheiro, no Windows. Serve para dizer «liga o disco X» ao reabrir.
#[cfg(windows)]
pub fn etiqueta_do_disco(caminho: &Path) -> Option<String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{GetVolumeInformationW, GetVolumePathNameW};

    let largo: Vec<u16> = caminho.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let mut raiz = [0u16; 261];
    // SAFETY: buffers válidos, tamanhos passados correctamente, cadeias terminadas em zero.
    let ok = unsafe { GetVolumePathNameW(largo.as_ptr(), raiz.as_mut_ptr(), raiz.len() as u32) };
    if ok == 0 {
        return None;
    }
    let mut nome = [0u16; 261];
    let ok = unsafe {
        GetVolumeInformationW(
            raiz.as_ptr(),
            nome.as_mut_ptr(),
            nome.len() as u32,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            0,
        )
    };
    if ok == 0 {
        return None;
    }
    let fim = nome.iter().position(|&c| c == 0).unwrap_or(nome.len());
    let etiqueta = String::from_utf16_lossy(&nome[..fim]);
    let raiz_fim = raiz.iter().position(|&c| c == 0).unwrap_or(raiz.len());
    let letra = String::from_utf16_lossy(&raiz[..raiz_fim]);
    Some(if etiqueta.is_empty() { letra } else { etiqueta })
}

#[cfg(not(windows))]
pub fn etiqueta_do_disco(_caminho: &Path) -> Option<String> {
    None
}

#[cfg(test)]
mod testes {
    use super::*;
    use std::process::Command;

    /// Precisa do ffmpeg no PATH (existe na máquina de desenvolvimento; no Windows vai no instalador).
    #[test]
    fn importa_um_video_gerado() {
        let pasta = std::env::temp_dir().join(format!("hn-importar-{}", novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let video = pasta.join("teste.mp4");
        let ok = Command::new("ffmpeg")
            .args(["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=25", "-f", "lavfi", "-i",
                   "sine=frequency=440:sample_rate=48000", "-t", "2", "-pix_fmt", "yuv420p", "-shortest"])
            .arg(&video)
            .status();
        if !matches!(ok, Ok(s) if s.success()) {
            eprintln!("ffmpeg indisponível: teste ignorado");
            return;
        }
        let r = importar(&[video.to_string_lossy().into_owned(), pasta.join("nao-existe.mp4").to_string_lossy().into_owned()]);
        let b = r[0].bruto.as_ref().expect("devia importar");
        assert_eq!(b.nome, "teste.mp4");
        assert_eq!((b.media.largura, b.media.altura), (Some(320), Some(240)));
        assert_eq!((b.media.fps_num, b.media.fps_den), (Some(25), Some(1)));
        assert!((b.media.duracao_ms - 2000).abs() < 100, "duração {}", b.media.duracao_ms);
        assert_eq!(b.media.audio.as_ref().unwrap().taxa_hz, 48_000);
        assert!(r[1].bruto.is_none() && r[1].erro.is_some());
        std::fs::remove_dir_all(pasta).unwrap();
    }
}
