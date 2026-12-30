//! Os trabalhos de cada módulo: `Documentos/HN Estúdio/Foto/<título>.hnfoto`, `…/Vetor/<título>.hnvetor`, e ao lado um
//! `.json` com o que o ecrã sabe dele (a peça, o destino, de onde veio, a miniatura).

use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;
use serde_json::Value;

use super::{Erro, Resultado};

/// Onde ficam os trabalhos de um módulo e como se chamam.
pub struct Tipo {
    /// O nome da pasta, que é também o de um trabalho sem título.
    pub nome: &'static str,
    pub extensao: &'static str,
}

#[derive(Debug, Serialize)]
pub struct Trabalho {
    pub caminho: String,
    /// Milissegundos desde 1970: a última vez que a imagem foi gravada.
    pub mexido_ms: u64,
    /// `null` se o `.json` falta ou está estragado: o trabalho abre na mesma.
    pub dados: Value,
}

pub fn pasta(tipo: &Tipo, app: &tauri::AppHandle) -> Resultado<PathBuf> {
    Ok(crate::ensaio::pasta_nos_documentos(app).map_err(|e| Erro::novo("outro", e))?.join(tipo.nome))
}

/// Um nome que o Windows aceita. Tira o que ele proíbe, os pontos e espaços do fim, e os nomes que ele guarda para si.
fn limpo(tipo: &Tipo, titulo: &str) -> String {
    let t: String = titulo.chars().map(|c| if c.is_control() || r#"\/:*?"<>|"#.contains(c) { ' ' } else { c }).take(80).collect();
    let t = t.split_whitespace().collect::<Vec<_>>().join(" ");
    let t = t.trim_end_matches(['.', ' ']);
    let base = t.split('.').next().unwrap_or_default().to_ascii_uppercase();
    let guardado = matches!(base.as_str(), "CON" | "PRN" | "AUX" | "NUL") || (base.len() == 4 && (base.starts_with("COM") || base.starts_with("LPT")) && base.ends_with(|c: char| c.is_ascii_digit()));
    match (t.is_empty(), guardado) {
        (true, _) => tipo.nome.into(),
        (_, true) => format!("_{t}"),
        _ => t.into(),
    }
}

/// `título.ext`, ou `título (2).ext` se já houver.
pub fn livre(tipo: &Tipo, pasta: &Path, titulo: &str, extensao: &str) -> PathBuf {
    let base = limpo(tipo, titulo);
    let mut c = pasta.join(format!("{base}.{extensao}"));
    let mut n = 2;
    while c.exists() {
        c = pasta.join(format!("{base} ({n}).{extensao}"));
        n += 1;
    }
    c
}

pub fn nome_livre(tipo: &Tipo, pasta: &Path, titulo: &str) -> Resultado<PathBuf> {
    std::fs::create_dir_all(pasta)?;
    Ok(livre(tipo, pasta, titulo, tipo.extensao))
}

/// O caminho, se for mesmo de um trabalho desta pasta.
pub fn nosso(tipo: &Tipo, pasta: &Path, caminho: &str) -> Resultado<PathBuf> {
    let c = PathBuf::from(caminho);
    let certo = c.parent() == Some(pasta) && c.file_name().is_some() && c.extension().is_some_and(|e| e == tipo.extensao);
    if certo { Ok(c) } else { Err(Erro::novo("pedido_invalido", caminho)) }
}

pub fn escrever_dados(trabalho: &Path, dados: &Value) -> Resultado<()> {
    let destino = trabalho.with_extension("json");
    let a_meio = trabalho.with_extension("json.novo");
    std::fs::write(&a_meio, dados.to_string())?;
    std::fs::rename(&a_meio, &destino)?;
    Ok(())
}

pub fn ler(caminho: &Path) -> Resultado<Trabalho> {
    let mexido = std::fs::metadata(caminho)?.modified()?;
    let dados = std::fs::read(caminho.with_extension("json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(Value::Null);
    let mexido_ms = mexido.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
    Ok(Trabalho { caminho: caminho.to_string_lossy().into_owned(), mexido_ms, dados })
}

pub fn listar(tipo: &Tipo, pasta: &Path) -> Resultado<Vec<Trabalho>> {
    let lista = match std::fs::read_dir(pasta) {
        Ok(l) => l,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e.into()),
    };
    let mut v: Vec<Trabalho> = lista
        .filter_map(|f| f.ok().map(|f| f.path()))
        .filter(|c| c.extension().is_some_and(|e| e == tipo.extensao))
        .filter_map(|c| ler(&c).ok())
        .collect();
    v.sort_by_key(|t| std::cmp::Reverse(t.mexido_ms));
    Ok(v)
}

#[cfg(test)]
mod testes {
    use super::*;

    const FOTO: Tipo = Tipo { nome: "Foto", extensao: "hnfoto" };

    #[test]
    fn os_nomes_servem_no_windows() {
        assert_eq!(limpo(&FOTO, "Story: gel 50% / verão?"), "Story gel 50% verão");
        assert_eq!(limpo(&FOTO, "  ... "), "Foto");
        assert_eq!(limpo(&FOTO, "con"), "_con");
        assert_eq!(limpo(&FOTO, "COM1.psd"), "_COM1.psd");
        assert_eq!(limpo(&FOTO, "Comum"), "Comum");
        assert_eq!(limpo(&FOTO, "fim. "), "fim");
    }

    #[test]
    fn cada_trabalho_no_seu_ficheiro_e_so_na_nossa_pasta() {
        let raiz = std::env::temp_dir().join(format!("hn-foto-{}", crate::projecto::novo_id()));
        let pasta = raiz.join("Foto");
        assert!(listar(&FOTO, &pasta).unwrap().is_empty());
        let a = nome_livre(&FOTO, &pasta, "Um").unwrap();
        std::fs::write(&a, "x").unwrap();
        let b = nome_livre(&FOTO, &pasta, "Um").unwrap();
        assert_eq!(b.file_name().unwrap(), "Um (2).hnfoto");
        std::fs::write(&b, "x").unwrap();
        escrever_dados(&a, &serde_json::json!({"titulo": "Um"})).unwrap();
        std::fs::write(b.with_extension("json"), "{estragado").unwrap();
        let v = listar(&FOTO, &pasta).unwrap();
        assert_eq!(v.len(), 2);
        let de = |c: &Path| v.iter().find(|t| Path::new(&t.caminho) == c).unwrap();
        assert_eq!(de(&a).dados["titulo"], "Um");
        assert!(de(&b).dados.is_null());
        assert!(nosso(&FOTO, &pasta, &a.to_string_lossy()).is_ok());
        for mau in [raiz.join("a.hnfoto"), pasta.join("a.psd"), pasta.join("..").join("a.hnfoto")] {
            assert!(nosso(&FOTO, &pasta, &mau.to_string_lossy()).is_err(), "{}", mau.display());
        }
        std::fs::remove_dir_all(raiz).unwrap();
    }
}
