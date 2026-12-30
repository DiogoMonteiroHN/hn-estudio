//! A marca da peça (Marketing → Marcas do Hub), para a capa e as legendas. Lê-se, nunca se copia.
//!
//! - `marketing_marcas` (nome, sigla, cor de fundo e de letra), `marketing_marca_cores` e os
//!   logotipos em `marketing_marca_ficheiros` (secção `logotipos`, não retirados) — tudo com as
//!   regras do Hub (precisa de acesso ao Marketing).
//! - O ficheiro do logo descarrega-se como o próprio Hub o faz (`marcasDoMarketing.ts`): pelo
//!   link público do Drive (`uc?export=download`), porque a `google-drive-upload` deixa os
//!   ficheiros legíveis por quem tiver o link. Só depois de o Hub confirmar que a linha existe
//!   e que quem pede a pode ver.

use serde::{Deserialize, Serialize};

use super::cliente::ClienteDoHub;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct CorDaMarca {
    pub nome: String,
    pub grupo: String,
    pub hex: String,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct LogoDaMarca {
    pub id: String,
    pub nome: String,
    pub uso: Option<String>,
    pub formato: String,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct MarcaDoHub {
    pub codigo: String,
    pub nome: String,
    pub sigla: Option<String>,
    pub cor_fundo: Option<String>,
    pub cor_letra: Option<String>,
    pub cores: Vec<CorDaMarca>,
    pub logotipos: Vec<LogoDaMarca>,
}

#[derive(Deserialize)]
struct LinhaDaMarca {
    codigo: String,
    nome: String,
    sigla: Option<String>,
    cor_fundo: Option<String>,
    cor_letra: Option<String>,
}

#[derive(Deserialize)]
struct LinhaDaCor {
    nome: Option<String>,
    grupo: Option<String>,
    hex: Option<String>,
}

#[derive(Deserialize)]
struct LinhaDoFicheiro {
    id: String,
    nome: Option<String>,
    uso: Option<String>,
    formato: Option<String>,
    mime_type: Option<String>,
    ficheiro_original: Option<String>,
    drive_file_id: Option<String>,
}

/// O formato do ficheiro (PNG, SVG…): o guardado no Hub, senão pela extensão, senão pelo tipo.
pub fn formato_do_ficheiro(formato: Option<&str>, original: Option<&str>, mime: Option<&str>) -> String {
    if let Some(f) = formato.map(str::trim).filter(|f| !f.is_empty()) {
        return f.to_uppercase();
    }
    if let Some(ext) = original.and_then(|o| o.rsplit_once('.')).map(|(_, e)| e.trim()).filter(|e| !e.is_empty()) {
        return ext.to_uppercase();
    }
    match mime.unwrap_or("") {
        "image/png" => "PNG",
        "image/svg+xml" => "SVG",
        "image/jpeg" => "JPG",
        "image/webp" => "WEBP",
        "application/pdf" => "PDF",
        _ => "?",
    }
    .into()
}

pub(super) fn validar_codigo(codigo: &str) -> Result<(), String> {
    if !codigo.is_empty() && codigo.len() <= 64 && codigo.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        Ok(())
    } else {
        Err("Código de marca inválido.".into())
    }
}

pub(super) fn validar_id(id: &str) -> Result<(), String> {
    if id.len() == 36 && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        Ok(())
    } else {
        Err("Identificador de ficheiro inválido.".into())
    }
}

pub async fn ler_marca(hub: &ClienteDoHub, codigo: &str) -> Result<MarcaDoHub, String> {
    validar_codigo(codigo)?;
    let q_marca = format!("marketing_marcas?select=codigo,nome,sigla,cor_fundo,cor_letra&codigo=eq.{codigo}");
    let q_cores = format!("marketing_marca_cores?select=nome,grupo,hex&marca_codigo=eq.{codigo}&order=ordem.asc.nullslast");
    let q_logos = format!(
        "marketing_marca_ficheiros?select=id,nome,uso,formato,mime_type,ficheiro_original,drive_file_id&marca_codigo=eq.{codigo}&seccao=eq.logotipos&retirado_em=is.null&order=criado_em.asc"
    );
    let (marcas, cores, logos) = tokio::try_join!(
        hub.ler_tabela::<Vec<LinhaDaMarca>>(&q_marca),
        hub.ler_tabela::<Vec<LinhaDaCor>>(&q_cores),
        hub.ler_tabela::<Vec<LinhaDoFicheiro>>(&q_logos),
    )?;
    let m = marcas
        .into_iter()
        .next()
        .ok_or_else(|| format!("A marca «{codigo}» não existe no Hub ou a tua conta não a pode ver."))?;
    Ok(MarcaDoHub {
        codigo: m.codigo,
        nome: m.nome,
        sigla: m.sigla,
        cor_fundo: m.cor_fundo,
        cor_letra: m.cor_letra,
        cores: cores
            .into_iter()
            .filter_map(|c| {
                Some(CorDaMarca {
                    hex: c.hex?.trim().to_string(),
                    nome: c.nome.unwrap_or_default(),
                    grupo: c.grupo.unwrap_or_else(|| "secundaria".into()),
                })
            })
            .collect(),
        logotipos: logos
            .into_iter()
            .filter(|f| f.drive_file_id.as_deref().map(|d| !d.is_empty()).unwrap_or(false))
            .map(|f| LogoDaMarca {
                formato: formato_do_ficheiro(f.formato.as_deref(), f.ficheiro_original.as_deref(), f.mime_type.as_deref()),
                nome: f.nome.unwrap_or_else(|| "Logótipo".into()),
                uso: f.uso,
                id: f.id,
            })
            .collect(),
    })
}

/// Tamanho máximo de um logo que o editor descarrega.
const LIMITE_DO_LOGO: usize = 25 * 1_048_576;

/// Os bytes de um ficheiro da marca (por id da linha em `marketing_marca_ficheiros`).
pub async fn ler_ficheiro_da_marca(hub: &ClienteDoHub, id: &str) -> Result<Vec<u8>, String> {
    validar_id(id)?;
    let linhas: Vec<LinhaDoFicheiro> = hub
        .ler_tabela(&format!(
            "marketing_marca_ficheiros?select=id,nome,uso,formato,mime_type,ficheiro_original,drive_file_id&id=eq.{id}&retirado_em=is.null"
        ))
        .await?;
    let drive_id = linhas
        .into_iter()
        .next()
        .and_then(|l| l.drive_file_id)
        .filter(|d| !d.is_empty() && d.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'))
        .ok_or("Esse ficheiro da marca não existe no Hub (ou foi retirado).")?;
    let r = hub
        .http
        .get(format!("https://drive.google.com/uc?export=download&id={drive_id}"))
        .timeout(std::time::Duration::from_secs(60))
        .send()
        .await
        .map_err(|e| format!("Não consegui descarregar o logo do Drive: {}", super::cliente::sem_resposta(&e)))?;
    let estado = r.status().as_u16();
    if !(200..300).contains(&estado) {
        return Err(format!(
            "O Drive recusou o logo (erro {estado}). Pode não estar partilhado por link — vê-o em Marketing → Marcas no Hub."
        ));
    }
    let tipo = r
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let bytes = r.bytes().await.map_err(|e| format!("O logo chegou cortado: {e}"))?;
    if bytes.len() > LIMITE_DO_LOGO {
        return Err("O logo é demasiado grande para a capa.".into());
    }
    // Sem partilha por link, o Drive devolve a página de entrada em vez do ficheiro.
    if tipo.starts_with("text/html") {
        return Err("O Drive não deu o ficheiro do logo (não está partilhado por link). Vê-o em Marketing → Marcas no Hub.".into());
    }
    Ok(bytes.to_vec())
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn formato() {
        assert_eq!(formato_do_ficheiro(Some("png"), None, None), "PNG");
        assert_eq!(formato_do_ficheiro(None, Some("Logo HN.svg"), None), "SVG");
        assert_eq!(formato_do_ficheiro(Some(" "), None, Some("image/jpeg")), "JPG");
        assert_eq!(formato_do_ficheiro(None, None, None), "?");
    }

    #[test]
    fn codigos_e_ids() {
        assert!(validar_codigo("hit_nails").is_ok());
        assert!(validar_codigo("x&select=*").is_err());
        assert!(validar_codigo("").is_err());
        assert!(validar_id("912c5b94-0000-4000-8000-000000000000").is_ok());
        assert!(validar_id("abc").is_err());
    }
}
