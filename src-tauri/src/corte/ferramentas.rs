//! Onde estão o ffmpeg e o ffprobe, e como os chamar.
//!
//! No Windows vão dentro do instalador como «sidecar» do Tauri (`externalBin` em `tauri.windows.conf.json`): o
//! instalador põe `ffmpeg.exe` e `ffprobe.exe` ao lado de `hn-estudio.exe`. Builds LGPL (BtbN/FFmpeg-Builds),
//! ver `docs/licencas.md`. Em desenvolvimento (Linux/Mac) usa-se o que estiver no PATH.

use std::path::PathBuf;
use std::process::Command;

/// Nome do executável no sistema actual.
fn nome_exe(base: &str) -> String {
    if cfg!(windows) {
        format!("{base}.exe")
    } else {
        base.to_string()
    }
}

/// Caminho de uma ferramenta (`ffmpeg`, `ffprobe`, `whisper-cli`). A mesma régua da F2
/// (`claquete::leitor::localizar_ffmpeg`): variável `HN_FFMPEG` / `HN_FFPROBE` / `HN_WHISPER_CLI`, depois ao lado do
/// editor (ou na subpasta com o nome da ferramenta, caso do `whisper\`), depois o PATH.
pub fn caminho(base: &str) -> PathBuf {
    let var = format!("HN_{}", base.to_ascii_uppercase().replace('-', "_"));
    if let Ok(v) = std::env::var(&var) {
        if !v.is_empty() {
            return PathBuf::from(v);
        }
    }
    let nome = nome_exe(base);
    if let Ok(exe) = std::env::current_exe() {
        if let Some(pasta) = exe.parent() {
            // ffmpeg/ffprobe ficam ao lado do exe; o whisper-cli fica em `whisper\` com as DLLs dele.
            for p in [pasta.join(&nome), pasta.join(base.split('-').next().unwrap_or(base)).join(&nome)] {
                if p.is_file() {
                    return p;
                }
            }
        }
    }
    PathBuf::from(nome)
}

/// Comando pronto a correr, sem abrir janela de consola no Windows e abaixo da prioridade normal: usa o processador todo se
/// mais ninguém o quiser, mas o visor e os outros programas passam à frente.
pub fn comando(base: &str) -> Command {
    let mut c = Command::new(caminho(base));
    em_fundo(&mut c);
    c
}

/// Sem janela de consola e abaixo da prioridade normal (só no Windows).
pub fn em_fundo(#[allow(unused_variables)] c: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const BELOW_NORMAL_PRIORITY_CLASS: u32 = 0x0000_4000;
        c.creation_flags(CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY_CLASS);
    }
}

/// Versão do ffmpeg/ffprobe encontrado (primeira linha de `-version`), ou o erro.
pub fn versao(base: &str) -> Result<String, String> {
    let saida = comando(base)
        .arg("-version")
        .output()
        .map_err(|e| format!("não encontrei o {base} ({}): {e}", caminho(base).display()))?;
    let texto = String::from_utf8_lossy(&saida.stdout);
    Ok(texto.lines().next().unwrap_or("").to_string())
}
