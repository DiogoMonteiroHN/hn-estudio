//! Que nome tem uma parte da exportação que se guarda (`blocos.rs`): a assinatura do que se entrega a quem a faz, e não uma
//! lista de campos escolhidos à mão. Os comandos do ffmpeg já trazem a cor, os cortes, os tempos e os títulos; o motor da imagem
//! traz os efeitos. Uma opção nova entra por aqui sem ninguém se lembrar dela, e um instalador novo refaz tudo.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{LazyLock, Mutex};
use std::time::SystemTime;

/// Quem faz: este programa (com as letras e as folhas de efeitos lá dentro) e o ffmpeg.
pub fn programas() -> String {
    let editor = std::env::current_exe().map(|f| ficheiro(&f)).unwrap_or_default();
    format!("{editor}\n{}", ficheiro(Path::new(&super::ferramentas::caminho("ffmpeg"))))
}

/// Um ficheiro grande: nome, tamanho e data. A pasta não conta, para um disco que mudou de letra não refazer tudo; sem data não há
/// como o distinguir de outro, e aí conta.
pub fn ficheiro(f: &Path) -> String {
    let m = std::fs::metadata(f).ok();
    let quando = m.as_ref().and_then(|m| m.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis());
    let nome = match quando {
        Some(_) => f.file_name().unwrap_or_default().to_string_lossy(),
        None => f.to_string_lossy(),
    };
    format!("{nome}|{:?}|{quando:?}", m.map(|m| m.len()))
}

/// O que um comando do ffmpeg vai fazer. `pasta` é a dele, que muda de exportação para exportação e por isso não conta: conta o que
/// lá está dentro e ele lê.
pub fn comando(c: &Command, pasta: &Path) -> String {
    let mut v: Vec<String> = Vec::new();
    for a in c.get_args() {
        let a = a.to_string_lossy();
        v.push(match v.last().map(String::as_str) {
            // Um filtro comprido vai num ficheiro (`exportar::com_filtro`).
            Some("-/filter_complex") => std::fs::read_to_string(pasta.join(&*a)).unwrap_or_default(),
            // Um título volta a gravar-se com outra data sem ter mudado: vale o que lá está desenhado.
            Some("-i") if a.ends_with(".png") => std::fs::read(&*a).map_or_else(|_| a.to_string(), |b| super::copias::fnv1a_bytes(&b).to_string()),
            Some("-i") if a != "pipe:0" => ficheiro(Path::new(&*a)),
            _ => a.into_owned(),
        });
    }
    v.join("\n")
}

/// O nome para uma receita. O tamanho vai junto, para duas diferentes não calharem no mesmo.
pub fn nome(receita: &str) -> String {
    format!("{:016x}{:08x}", super::copias::fnv1a(receita), receita.len())
}

/// Ao saltar para o meio de um bruto bom, o ffmpeg queixa-se de não ter as imagens de antes, que ninguém vai ver. Medido a
/// 26/12/2026 num H.264 de grupos abertos, em 2 de 5 saltos; a imagem sai igual.
const SEM_MAL: [&str; 7] = [
    "mmco: unref short failure",
    "reference picture missing during reorder",
    "Missing reference picture",
    "co located POCs unavailable",
    "Could not find ref with POC",
    "number of reference frames",
    "Last message repeated",
];

/// O que o ffmpeg disse de um ficheiro que leu mal (`-v error`), mesmo tendo acabado bem: imagens paradas ou som cortado. O que
/// saiu daí usa-se, mas nunca se guarda: da próxima vez o disco pode já estar bom.
pub fn queixa(dito: &str) -> Option<String> {
    dito.lines().map(str::trim).find(|l| !l.is_empty() && !SEM_MAL.iter().any(|x| l.contains(x))).map(str::to_string)
}

/// O que se faz uma vez e fica na cache (o som tratado, a pista dos sons) também se pode ter lido mal. Serve na mesma, mas com este nome:
/// é o que diz que se tem de fazer outra vez. Ao lado, num `.txt`, o que o ffmpeg disse.
const MAL_LIDO: &str = "-mal";
/// Um mal lido antes disto volta a tentar-se: ao abrir o editor e em cada exportação. Não se apaga: o visor pode estar a tocá-lo.
static TENTAR_DESDE: LazyLock<Mutex<SystemTime>> = LazyLock::new(|| Mutex::new(SystemTime::now()));

fn de_mal(final_: &Path) -> PathBuf {
    let nome = final_.file_stem().unwrap_or_default().to_string_lossy();
    final_.with_file_name(format!("{nome}{MAL_LIDO}.mp4"))
}

/// Já está feito? O bom ou, à falta dele, o que se leu mal desta vez.
pub fn ja_feito(final_: &Path) -> Option<PathBuf> {
    if final_.is_file() {
        return Some(final_.into());
    }
    let desde = *TENTAR_DESDE.lock().unwrap_or_else(|e| e.into_inner());
    Some(de_mal(final_)).filter(|f| std::fs::metadata(f).and_then(|m| m.modified()).is_ok_and(|t| t >= desde))
}

/// Põe na cache o que se acabou de fazer.
pub fn acabar(feito: &Path, final_: &Path, queixa: Option<String>) -> std::io::Result<PathBuf> {
    let f = match queixa {
        Some(q) => {
            let f = de_mal(final_);
            std::fs::write(f.with_extension("txt"), q)?;
            f
        }
        None => final_.to_path_buf(),
    };
    std::fs::rename(feito, &f)?;
    Ok(f)
}

/// O que o ffmpeg disse deste ficheiro da cache, se se leu mal.
pub fn mal_lido(f: &Path) -> Option<String> {
    let nome = f.file_stem()?.to_string_lossy();
    nome.ends_with(MAL_LIDO).then(|| std::fs::read_to_string(f.with_extension("txt")).unwrap_or_else(|_| "leu-se mal".into()))
}

/// O disco pode já estar bom: o que se leu mal até agora volta a tentar-se.
pub fn tentar_os_maus() {
    *TENTAR_DESDE.lock().unwrap_or_else(|e| e.into_inner()) = SystemTime::now();
}

/// Dá o nome final a uma parte feita. Só depois de estar mesmo escrita no disco: o nome é o que diz que está inteira.
pub fn guardar(feita: &Path, com_nome: &Path) -> Result<(), String> {
    let e = |e: std::io::Error| format!("não consegui guardar uma parte do vídeo: {e}");
    std::fs::OpenOptions::new().append(true).open(feita).and_then(|f| f.sync_all()).map_err(e)?;
    std::fs::rename(feita, com_nome).map_err(e)
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn a_receita_e_o_que_se_le_e_nao_onde_esta() {
        let d = std::env::temp_dir().join(format!("hn-receita-{}", crate::projecto::novo_id()));
        let (a, b) = (d.join("a"), d.join("b"));
        for p in [&a, &b] {
            std::fs::create_dir_all(p).unwrap();
            std::fs::write(p.join("f.txt"), "crop=1:1").unwrap();
            std::fs::write(p.join("titulo.png"), "desenho").unwrap();
        }
        std::fs::write(a.join("C1.MP4"), "bruto").unwrap();
        let quando = std::fs::metadata(a.join("C1.MP4")).unwrap().modified().unwrap();
        std::fs::write(b.join("C1.MP4"), "bruto").unwrap();
        std::fs::File::options().append(true).open(b.join("C1.MP4")).unwrap().set_modified(quando).unwrap();
        let de = |p: &Path, crf: &str| {
            let mut c = Command::new("ffmpeg");
            c.current_dir(p).arg("-i").arg(p.join("C1.MP4")).arg("-i").arg(p.join("titulo.png")).args(["-i", "pipe:0", "-/filter_complex", "f.txt", "-crf", crf]);
            comando(&c, p)
        };
        let antes = de(&a, "18");
        assert_eq!(antes, de(&b, "18"), "o mesmo bruto e o mesmo desenho noutra pasta");
        assert_ne!(antes, de(&a, "19"));
        std::fs::write(b.join("f.txt"), "crop=2:2").unwrap();
        assert_ne!(antes, de(&b, "18"), "o filtro que vai em ficheiro também conta");
        std::fs::write(b.join("f.txt"), "crop=1:1").unwrap();
        std::fs::write(b.join("titulo.png"), "outro").unwrap();
        assert_ne!(antes, de(&b, "18"));
        std::fs::write(a.join("C1.MP4"), "outro").unwrap();
        assert_ne!(antes, de(&a, "18"), "o mesmo nome e tamanho, noutro instante");
        assert!(ficheiro(&d.join("nao-ha.mp4")).contains(&*d.to_string_lossy()), "sem data, conta o caminho todo");
        std::fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn so_se_queixa_do_que_faz_mal() {
        assert_eq!(queixa("[h264 @ 0x55] mmco: unref short failure\n    Last message repeated 1 times\n"), None);
        assert_eq!(queixa(""), None);
        assert_eq!(queixa("[h264 @ 1] mmco: unref short failure\n[mov @ 2] stream 0, offset 0xfc: partial file\n").as_deref(), Some("[mov @ 2] stream 0, offset 0xfc: partial file"));
    }
}
