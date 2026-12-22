//! Transcrições guardadas no disco logo que chegam. O Scribe e o Claude são pagos: se a aplicação fechar a meio de uma
//! análise, o que já se ouviu volta ao projecto sem se pagar outra vez.
//!
//! Vive na pasta de dados do editor, uma pasta por projecto e um ficheiro por bruto. `feita_em` diz qual é a mais nova:
//! as edições do Davi não lhe mexem, por isso uma cópia guardada nunca passa por cima de um projecto que já a tem.

use std::path::{Path, PathBuf};

use crate::projecto::{Projecto, Transcricao};

/// Um id que possa ser nome de ficheiro (os ids vêm do ficheiro do projecto: nada de «..» nem barras).
fn nome_seguro(id: &str) -> Option<&str> {
    (!id.is_empty() && id.len() <= 80 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')).then_some(id)
}

fn caminho(pasta: &Path, projecto_id: &str, bruto_id: &str) -> Option<PathBuf> {
    Some(pasta.join(nome_seguro(projecto_id)?).join(format!("{}.json", nome_seguro(bruto_id)?)))
}

/// Guarda (por cima da anterior do mesmo bruto). Primeiro num ficheiro ao lado: fechar a meio não estraga a que havia.
pub fn guardar(pasta: &Path, projecto_id: &str, t: &Transcricao) -> Result<(), String> {
    let f = caminho(pasta, projecto_id, &t.bruto_id).ok_or("o projecto tem um identificador estranho")?;
    let erro = |e: std::io::Error| e.to_string();
    std::fs::create_dir_all(f.parent().unwrap()).map_err(erro)?;
    let ao_lado = f.with_extension("parte");
    {
        use std::io::Write;
        let mut a = std::fs::File::create(&ao_lado).map_err(erro)?;
        a.write_all(&serde_json::to_vec(t).map_err(|e| e.to_string())?).map_err(erro)?;
        a.sync_all().map_err(erro)?;
    }
    std::fs::rename(&ao_lado, &f).map_err(erro)
}

/// A guardada traz alguma coisa que a do projecto não tem?
fn traz_mais(guardada: &Transcricao, no_projecto: Option<&Transcricao>) -> bool {
    let Some(p) = no_projecto else { return true };
    match guardada.feita_em.cmp(&p.feita_em) {
        std::cmp::Ordering::Greater => true,
        std::cmp::Ordering::Equal => guardada.claude.is_some() && p.claude.is_none(),
        std::cmp::Ordering::Less => false,
    }
}

/// As transcrições guardadas que o projecto ainda não tem. Um ficheiro ilegível salta-se.
pub fn por_recuperar(pasta: &Path, p: &Projecto) -> Vec<Transcricao> {
    p.brutos
        .iter()
        .filter_map(|b| {
            let texto = std::fs::read_to_string(caminho(pasta, &p.id, &b.id)?).ok()?;
            let t: Transcricao = serde_json::from_str(&texto).ok()?;
            let actual = p.corte.transcricoes.iter().find(|x| x.bruto_id == b.id);
            (t.bruto_id == b.id && traz_mais(&t, actual)).then_some(t)
        })
        .collect()
}

/// Põe as guardadas no projecto. Devolve os ids dos brutos a que voltaram.
pub fn recuperar(pasta: &Path, p: &mut Projecto) -> Vec<String> {
    let v = por_recuperar(pasta, p);
    let ids = v.iter().map(|t| t.bruto_id.clone()).collect();
    v.into_iter().for_each(|t| por(p, t));
    ids
}

/// Troca a transcrição do mesmo bruto, ou acrescenta-a.
pub fn por(p: &mut Projecto, t: Transcricao) {
    match p.corte.transcricoes.iter_mut().find(|x| x.bruto_id == t.bruto_id) {
        Some(antiga) => *antiga = t,
        None => p.corte.transcricoes.push(t),
    }
}

/// Apaga as que o projecto, como está no DISCO, já tem. Só se chama com um projecto acabado de abrir.
pub fn limpar(pasta: &Path, p: &Projecto) {
    let por_guardar: Vec<String> = por_recuperar(pasta, p).into_iter().map(|t| t.bruto_id).collect();
    for t in p.corte.transcricoes.iter().filter(|t| !por_guardar.contains(&t.bruto_id)) {
        if let Some(f) = caminho(pasta, &p.id, &t.bruto_id) {
            let _ = std::fs::remove_file(f);
        }
    }
}
