//! Os modelos das camadas: não vão no instalador (149 MB); descarregam-se na primeira vez para `<dados>/modelos/camadas/`, de
//! uma versão fixa, e só se usam se o resumo SHA-256 for o esperado. Licenças em `docs/licencas.md`.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::Emitter;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Modelo {
    /// PP-HumanSeg (OpenCV Zoo, Apache-2.0): onde está a pessoa.
    Pessoa,
    /// MODNet (Apache-2.0): o cabelo e o bordo.
    Bordo,
    /// Video Depth Anything Small (Apache-2.0): a distância. Só o Small tem esta licença.
    Distancia,
}

pub const TODOS: [Modelo; 3] = [Modelo::Pessoa, Modelo::Bordo, Modelo::Distancia];

struct Dados {
    ficheiro: &'static str,
    /// Repositório, versão e caminho no Hugging Face.
    url: &'static str,
    tamanho: u64,
    sha256: &'static str,
}

impl Modelo {
    fn dados(self) -> Dados {
        match self {
            Modelo::Pessoa => Dados {
                ficheiro: "pphumanseg-2023mar.onnx",
                url: "opencv/human_segmentation_pphumanseg/resolve/e876e63603f6c65c1a22576bfd5fc7c07ecf9eb9/human_segmentation_pphumanseg_2023mar.onnx",
                tamanho: 6_163_938,
                sha256: "552d8a984054e59b5d773d24b9b12022b22046ceb2bbc4c9aaeaceb36a9ddf24",
            },
            Modelo::Bordo => Dados {
                ficheiro: "modnet.onnx",
                url: "Xenova/modnet/resolve/fa2fa546052fba4c08921230a26cc69a333fca12/onnx/model.onnx",
                tamanho: 25_888_640,
                sha256: "07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9",
            },
            Modelo::Distancia => Dados {
                ficheiro: "video-depth-anything-small.onnx",
                url: "looplj/video-depth-anything-small-onnx/resolve/ff810849333df46d37ea18a885fc11689661fe96/video-depth-anything-small-dynamic-fp32.onnx",
                tamanho: 116_528_885,
                sha256: "eb5926ad36741e911c43cb010cc2f74604aa524744feeaf57979c178ede4bb99",
            },
        }
    }
    pub fn caminho(self, pasta: &Path) -> PathBuf {
        pasta.join(self.dados().ficheiro)
    }
    /// O ficheiro só ganha este nome depois de conferido.
    fn presente(self, pasta: &Path) -> bool {
        std::fs::metadata(self.caminho(pasta)).is_ok_and(|m| m.len() == self.dados().tamanho)
    }
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
pub struct Estado {
    pub prontos: bool,
    /// Bytes que faltam descarregar e os de todos.
    pub falta: u64,
    pub total: u64,
}

pub fn estado(pasta: &Path) -> Estado {
    let falta = TODOS.iter().filter(|m| !m.presente(pasta)).map(|m| m.dados().tamanho).sum();
    Estado { prontos: falta == 0, falta, total: TODOS.iter().map(|m| m.dados().tamanho).sum() }
}

fn resumo(f: &Path) -> Result<String, String> {
    let mut h = Sha256::new();
    std::io::copy(&mut std::fs::File::open(f).map_err(|e| e.to_string())?, &mut Escreve(&mut h)).map_err(|e| e.to_string())?;
    Ok(h.finalize().iter().map(|b| format!("{b:02x}")).collect())
}
struct Escreve<'a>(&'a mut Sha256);
impl std::io::Write for Escreve<'_> {
    fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
        self.0.update(b);
        Ok(b.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

const SEM_REDE: &str = "Para separar a pessoa do fundo preciso de descarregar uns ficheiros uma vez (149 MB), e agora não consegui. O resto do editor funciona na mesma. Tenta outra vez com internet.";

static A_DESCARREGAR: Mutex<()> = Mutex::new(());

/// Descarrega o que falta. Evento `camadas-modelos` { bytes, total }. Usar num fio à parte.
pub fn descarregar(app: &tauri::AppHandle, pasta: &Path) -> Result<(), String> {
    // Dois pedidos ao mesmo tempo: o segundo espera e encontra tudo feito.
    let _um = A_DESCARREGAR.lock().unwrap_or_else(|e| e.into_inner());
    let Estado { prontos, falta, .. } = estado(pasta);
    if prontos {
        return Ok(());
    }
    std::fs::create_dir_all(pasta).map_err(|e| e.to_string())?;
    let mut feitos = 0u64;
    for m in TODOS.into_iter().filter(|m| !m.presente(pasta)) {
        let d = m.dados();
        let parcial = m.caminho(pasta).with_extension("parcial");
        let aviso = |b: u64| {
            let _ = app.emit("camadas-modelos", serde_json::json!({ "bytes": feitos + b, "total": falta }));
        };
        let r = tauri::async_runtime::block_on(trazer(&format!("https://huggingface.co/{}", d.url), &parcial, d.tamanho, &aviso));
        let certo = r.and_then(|_| resumo(&parcial)).and_then(|s| if s == d.sha256 { Ok(()) } else { Err("o ficheiro veio diferente do esperado".into()) });
        if let Err(e) = certo {
            let _ = std::fs::remove_file(&parcial);
            return Err(format!("{SEM_REDE} ({e})"));
        }
        std::fs::rename(&parcial, m.caminho(pasta)).map_err(|e| e.to_string())?;
        feitos += d.tamanho;
    }
    Ok(())
}

async fn trazer(url: &str, para: &Path, tamanho: u64, aviso: &(dyn Fn(u64) + Sync)) -> Result<(), String> {
    let cliente = reqwest::Client::builder().connect_timeout(std::time::Duration::from_secs(20)).read_timeout(std::time::Duration::from_secs(60)).build().map_err(|e| e.to_string())?;
    let mut r = cliente.get(url).send().await.and_then(|r| r.error_for_status()).map_err(|e| e.without_url().to_string())?;
    let mut f = std::fs::File::create(para).map_err(|e| e.to_string())?;
    let (mut n, mut dito) = (0u64, 0u64);
    while let Some(b) = r.chunk().await.map_err(|e| e.without_url().to_string())? {
        n += b.len() as u64;
        if n > tamanho {
            return Err("o ficheiro veio maior do que o esperado".into());
        }
        std::io::Write::write_all(&mut f, &b).map_err(|e| e.to_string())?;
        if n - dito > 2_000_000 || n == tamanho {
            dito = n;
            aviso(n);
        }
    }
    Ok(())
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn diz_o_que_falta_e_so_aceita_o_tamanho_certo() {
        let p = std::env::temp_dir().join(format!("hn-modelos-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&p).unwrap();
        let vazio = estado(&p);
        assert!(!vazio.prontos && vazio.falta == vazio.total && vazio.total / 1_000_000 == 148);
        std::fs::write(Modelo::Bordo.caminho(&p), b"a meio").unwrap();
        assert_eq!(estado(&p), vazio);
        std::fs::write(p.join("x"), b"abc").unwrap();
        assert_eq!(resumo(&p.join("x")).unwrap(), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        let _ = std::fs::remove_dir_all(p);
    }
}
