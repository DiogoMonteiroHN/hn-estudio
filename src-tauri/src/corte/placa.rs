//! A placa gráfica: que placas há, qual codifica, e se compensa ela ler um bruto em vez do processador.
//!
//! Ler um bruto 4K é o que mais processador gasta na cópia leve: 86 % num HEVC de 10 bits, 70 % num H.264 4:2:2 (medido a
//! 22/12/2026, sem placa). Aqui só se escolhem os argumentos que vão antes do `-i`; os filtros ficam no processador e a
//! imagem é a mesma: ao decidir, comparam-se fotogramas lidos dos dois modos, e um só bit diferente afasta a placa.
//!
//! Nada disto é obrigatório: o que a placa não souber ler (muitas não lêem o 4:2:2 da Sony), ler mal ou não compensar, lê-o o
//! processador; e se falhar a meio de um trabalho, repete-se sem ela (`com_volta`). `HN_PLACA=0` desliga tudo.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use super::ferramentas;

const NVIDIA: u32 = 0x10de;
const AMD: u32 = 0x1002;
const INTEL: u32 = 0x8086;
/// O desenho por software do Windows aparece como se fosse uma placa.
const MICROSOFT: u32 = 0x1414;

#[derive(Debug, Clone, PartialEq)]
pub struct Placa {
    /// A posição dela no Windows (DXGI).
    pub indice: usize,
    pub fabricante: u32,
    pub nome: String,
}

impl Placa {
    /// Dedicada, tanto quanto o nome deixa saber. Nos portáteis o Windows costuma pôr a integrada primeiro.
    pub fn dedicada(&self) -> bool {
        let n = self.nome.replace("(TM)", "").replace("(R)", "");
        match self.fabricante {
            NVIDIA => true,
            AMD => n.contains(" RX ") || n.contains("Radeon Pro"),
            // «Arc A770» é uma placa; «Arc Graphics» vem dentro do processador.
            INTEL => n.split_whitespace().any(|p| p.len() == 4 && p.starts_with(['A', 'B']) && p[1..].chars().all(|c| c.is_ascii_digit())),
            _ => false,
        }
    }
}

/// «Using device 10de:2520 (NVIDIA GeForce RTX 3060 Laptop GPU).», como o ffmpeg o escreve.
fn ler_placa(indice: usize, erros: &str) -> Option<Placa> {
    let t = &erros[erros.find("Using device ")? + 13..];
    let (ids, resto) = t.split_once(" (")?;
    let nome = &resto[..resto.find(").").or_else(|| resto.rfind(')'))?];
    let fabricante = u32::from_str_radix(ids.split(':').next()?, 16).ok()?;
    (fabricante != MICROSOFT).then(|| Placa { indice, fabricante, nome: nome.trim().into() })
}

fn desligada() -> bool {
    std::env::var("HN_PLACA").is_ok_and(|v| v == "0")
}

/// As placas deste computador, as dedicadas primeiro.
pub fn placas() -> &'static [Placa] {
    static P: OnceLock<Vec<Placa>> = OnceLock::new();
    P.get_or_init(|| {
        let mut v: Vec<Placa> = Vec::new();
        if !cfg!(windows) || desligada() {
            return v;
        }
        for i in 0..6 {
            let r = ferramentas::comando("ffmpeg")
                .args(["-hide_banner", "-nostdin", "-v", "verbose", "-init_hw_device", &format!("d3d11va=p:{i}"), "-f", "lavfi", "-i", "nullsrc=s=64x64:d=0.04", "-f", "null", "-"])
                .output();
            let Ok(r) = r else { break };
            if !r.status.success() {
                break;
            }
            v.extend(ler_placa(i, &String::from_utf8_lossy(&r.stderr)));
        }
        v.sort_by_key(|p| !p.dedicada());
        v
    })
}

// ─── Codificar ──────────────────────────────────────────────────────────────

fn fabricante_de(codec: &str) -> Option<u32> {
    Some(match codec.rsplit('_').next()? {
        "nvenc" => NVIDIA,
        "qsv" => INTEL,
        "amf" => AMD,
        _ => return None,
    })
}

/// A ordem por que se experimentam: os da placa dedicada antes dos da integrada; o resto como vinha.
fn por_ordem<'a>(codecs: &[&'a str], placas: &[Placa]) -> Vec<&'a str> {
    let mut v = codecs.to_vec();
    v.sort_by_key(|c| match fabricante_de(c) {
        Some(f) => usize::from(!placas.iter().any(|p| p.fabricante == f && p.dedicada())),
        None if c.starts_with("libx264") => 0, // só em desenvolvimento
        None => 2,
    });
    v
}
pub fn ordenar<'a>(codecs: &[&'a str]) -> Vec<&'a str> {
    por_ordem(codecs, placas())
}

/// «placa NVIDIA», para o ecrã.
pub fn nome_do_codificador(codec: &str) -> &'static str {
    match fabricante_de(codec) {
        Some(NVIDIA) => "placa NVIDIA",
        Some(INTEL) => "placa Intel",
        Some(AMD) => "placa AMD",
        _ if codec.ends_with("_mf") => "Windows",
        _ => "processador",
    }
}

/// Porque é que um codificador não serviu, em palavras.
pub fn porque_falhou(erros: &str) -> String {
    let e = erros.to_lowercase();
    let minimo = erros.split("minimum required Nvidia driver for nvenc is ").nth(1).and_then(|t| t.split_whitespace().next());
    if let Some(v) = minimo {
        return format!("o controlador da NVIDIA é antigo: precisa da versão {v} ou mais nova");
    }
    if e.contains("does not support the required nvenc api") {
        return "o controlador da NVIDIA é antigo: actualiza-o".into();
    }
    if ["cannot load", "could not dynamically load", "failed to open", "no device", "no capable devices", "unknown encoder", "error creating a mfx session", "amfrt"].iter().any(|t| e.contains(t)) {
        return "não há essa placa neste computador, ou falta o controlador dela".into();
    }
    if e.contains("out of memory") || e.contains("openencodesession") {
        return "a placa está ocupada com outros vídeos".into();
    }
    if e.contains("not support") || e.contains("unsupported") {
        return "a placa não sabe gravar neste formato".into();
    }
    erros.lines().map(str::trim).rfind(|l| !l.is_empty()).map(|l| l.chars().take(160).collect()).unwrap_or_else(|| "não disse porquê".into())
}

// ─── Ler ────────────────────────────────────────────────────────────────────

/// Um modo de a placa ler.
#[derive(Debug, Clone, PartialEq)]
pub struct Leitor {
    /// Vão antes do `-i`.
    pub args: Vec<String>,
    pub nome: String,
}

pub fn leitores() -> Vec<Leitor> {
    leitores_de(placas())
}
fn leitores_de(placas: &[Placa]) -> Vec<Leitor> {
    let mut v = Vec::new();
    for p in placas {
        if p.fabricante == NVIDIA {
            v.push(Leitor { args: ["-hwaccel", "cuda"].map(String::from).to_vec(), nome: format!("{} (cuda)", p.nome) });
        }
        v.push(Leitor { args: vec!["-hwaccel".into(), "d3d11va".into(), "-hwaccel_device".into(), p.indice.to_string()], nome: format!("{} (d3d11va)", p.nome) });
    }
    v
}

/// O que decide se a placa sabe ler: dois brutos iguais nisto lêem-se da mesma maneira.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Formato {
    pub codec: String,
    pub pixeis: String,
    pub largura: u32,
    pub altura: u32,
}

pub fn formato(f: &Path) -> Option<Formato> {
    let r = ferramentas::comando("ffprobe")
        .args(["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name,pix_fmt,width,height", "-of", "default=nw=1"])
        .arg(f)
        .output()
        .ok()?;
    let t = String::from_utf8_lossy(&r.stdout).into_owned();
    let v = |n: &str| t.lines().find_map(|l| l.trim().strip_prefix(n)?.strip_prefix('=').map(String::from));
    Some(Formato { codec: v("codec_name")?, pixeis: v("pix_fmt")?, largura: v("width")?.parse().ok()?, altura: v("height")?.parse().ok()? })
}

/// Quanto custou ler: segundos de relógio e de processador (todos os núcleos somados).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Medida {
    pub fotogramas: u32,
    pub relogio_s: f64,
    pub processador_s: f64,
}

fn ler_medida(erros: &str) -> Option<(f64, f64)> {
    let l = erros.lines().rfind(|l| l.contains("bench: utime="))?;
    let v = |n: &str| l.split(n).nth(1)?.split('s').next()?.parse::<f64>().ok();
    Some((v("rtime=")?, v("utime=")? + v("stime=")?))
}

/// Corre um ffmpeg até ao fim (ou até `n` fotogramas) e mede-o. Devolve também o que ele escreveu.
pub fn medir(antes: &[String], ficheiro: &Path, depois: &[&str], n: u32) -> Result<(Medida, String), String> {
    medir_na_pasta(None, antes, ficheiro, depois, n)
}
pub fn medir_na_pasta(pasta: Option<&Path>, antes: &[String], ficheiro: &Path, depois: &[&str], n: u32) -> Result<(Medida, String), String> {
    let mut c = ferramentas::comando("ffmpeg");
    if let Some(p) = pasta {
        c.current_dir(p);
    }
    let r = c
        .args(["-hide_banner", "-nostdin", "-y", "-v", "verbose", "-benchmark"])
        .args(antes)
        .arg("-i")
        .arg(ficheiro)
        .args(["-map", "0:v:0", "-frames:v", &n.to_string()])
        .args(depois)
        .args(["-f", "null", "-"])
        .output()
        .map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    let erros = String::from_utf8_lossy(&r.stderr).replace('\r', "\n");
    let (relogio_s, processador_s) = ler_medida(&erros).filter(|_| r.status.success()).ok_or_else(|| erros.clone())?;
    let fotogramas = erros.rsplit("frame=").next().and_then(|t| t.split_whitespace().next()?.parse().ok()).unwrap_or(n);
    Ok((Medida { fotogramas, relogio_s, processador_s }, erros))
}

/// O formato em que os fotogramas chegam aos filtros. Da placa vêm noutra arrumação (nv12, p010…): é assim que se sabe que
/// foi ela a ler, porque o ffmpeg volta ao processador sem se queixar.
fn chega_em(erros: &str) -> Option<&str> {
    erros.lines().find(|l| l.contains("input from stream") || l.contains("in@") || l.contains("pixfmt:"))?.split("pixfmt:").nth(1)?.split_whitespace().next()
}

/// O resumo dos primeiros fotogramas, na arrumação `pixeis`.
fn resumo(antes: &[String], ficheiro: &Path, pixeis: &str) -> Option<String> {
    let r = ferramentas::comando("ffmpeg")
        .args(["-v", "error", "-nostdin"])
        .args(antes)
        .arg("-i")
        .arg(ficheiro)
        .args(["-map", "0:v:0", "-frames:v", "12", "-vf", &format!("format={pixeis}"), "-f", "md5", "-"])
        .output()
        .ok()?;
    r.status.success().then(|| String::from_utf8_lossy(&r.stdout).trim().to_string()).filter(|t| !t.is_empty())
}

/// Lê um pedaço pela placa. `Err` diz porque não serve.
pub fn experimentar(l: &Leitor, ficheiro: &Path, f: &Formato, n: u32) -> Result<Medida, String> {
    let (m, erros) = medir(&l.args, ficheiro, &[], n).map_err(|_| "a placa não abriu".to_string())?;
    if chega_em(&erros).is_none_or(|p| p == f.pixeis) {
        return Err("a placa não lê este formato".into());
    }
    match (resumo(&[], ficheiro, &f.pixeis), resumo(&l.args, ficheiro, &f.pixeis)) {
        (Some(a), Some(b)) if a == b => Ok(m),
        _ => Err("a placa não dá exactamente a mesma imagem".into()),
    }
}

/// A placa ganha se poupar processador a sério (é ele que faz os filtros a seguir) sem demorar muito mais a ler. Abrir a
/// placa custa umas décimas, que num pedaço curto pesam e num bruto inteiro não.
pub fn compensa(placa: Medida, processador: Medida) -> bool {
    placa.processador_s < 0.6 * processador.processador_s && placa.relogio_s <= (1.5 * processador.relogio_s).max(processador.relogio_s + 0.8)
}

/// Abaixo disto o processador lê depressa (a cópia leve tem 0,9 milhões de pontos).
const PONTOS_QUE_PESAM: u32 = 1_500_000;
/// Fotogramas da experiência.
pub const EXPERIENCIA: u32 = 75;

static ESCOLHAS: Mutex<Option<HashMap<Formato, Option<Leitor>>>> = Mutex::new(None);

/// Quem deve ler este ficheiro: uma placa, ou `None` para o processador. Experimenta-se uma vez por formato.
pub fn leitor_para(ficheiro: &Path) -> Option<Leitor> {
    leitor_entre(ficheiro, &leitores())
}
fn leitor_entre(ficheiro: &Path, leitores: &[Leitor]) -> Option<Leitor> {
    if leitores.is_empty() {
        return None;
    }
    let f = formato(ficheiro)?;
    if f.largura * f.altura < PONTOS_QUE_PESAM {
        return None;
    }
    if let Some(e) = ESCOLHAS.lock().unwrap().get_or_insert_default().get(&f) {
        return e.clone();
    }
    let cpu = medir(&[], ficheiro, &[], EXPERIENCIA).ok()?.0;
    let melhor = leitores
        .iter()
        .filter_map(|l| experimentar(l, ficheiro, &f, EXPERIENCIA).ok().filter(|m| compensa(*m, cpu)).map(|m| (l, m)))
        .min_by(|a, b| a.1.relogio_s.total_cmp(&b.1.relogio_s))
        .map(|(l, _)| l.clone());
    ESCOLHAS.lock().unwrap().get_or_insert_default().insert(f, melhor.clone());
    melhor
}

/// Corre um trabalho com a placa a ler os ficheiros que compensarem e, se falhar, outra vez só com o processador (que fica
/// a ler esse formato até se fechar o editor). `trabalho` recebe um leitor por ficheiro, pela mesma ordem.
pub fn com_volta<T>(ficheiros: &[PathBuf], cancelada: &str, trabalho: impl FnMut(&[Option<Leitor>]) -> Result<T, String>) -> Result<T, String> {
    let leitores = leitores();
    com_volta_entre(ficheiros, &leitores, cancelada, trabalho)
}
fn com_volta_entre<T>(ficheiros: &[PathBuf], leitores: &[Leitor], cancelada: &str, mut trabalho: impl FnMut(&[Option<Leitor>]) -> Result<T, String>) -> Result<T, String> {
    // Cada vídeo aberto ocupa memória da placa: os que passarem de quatro lêem-se no processador.
    let mut livres = 4;
    let escolhidos: Vec<Option<Leitor>> = ficheiros
        .iter()
        .map(|f| {
            let l = if livres > 0 { leitor_entre(f, leitores) } else { None };
            livres -= usize::from(l.is_some());
            l
        })
        .collect();
    let r = trabalho(&escolhidos);
    match &r {
        Err(e) if e != cancelada && escolhidos.iter().any(Option::is_some) => {
            let sem: Vec<Option<Leitor>> = vec![None; ficheiros.len()];
            let r = trabalho(&sem);
            // Só se a culpa era da placa: sem ela correu bem.
            if r.is_ok() {
                for f in ficheiros.iter().zip(&escolhidos).filter(|(_, l)| l.is_some()).filter_map(|(f, _)| formato(f)) {
                    ESCOLHAS.lock().unwrap().get_or_insert_default().insert(f, None);
                }
            }
            r
        }
        _ => r,
    }
}

/// O mesmo que `como_se_leu`, antes de começar e com a razão: com uma placa parada ao lado, é a primeira pergunta.
pub fn quem_le(l: &[Option<Leitor>], ficheiro: &Path) -> String {
    let sem_placa = l.iter().all(Option::is_none);
    match formato(ficheiro).filter(|_| sem_placa && !leitores().is_empty()) {
        Some(f) => format!("{}: {}", como_se_leu(l), porque_nao_a_placa(&f)),
        None => como_se_leu(l),
    }
}
fn porque_nao_a_placa(f: &Formato) -> &'static str {
    if f.pixeis.contains("422") {
        "o vídeo é 4:2:2 e a placa não o lê"
    } else if f.codec == "h264" && f.pixeis.contains("10") {
        "o vídeo é H.264 de 10 bits e a placa não o lê"
    } else if f.largura * f.altura < PONTOS_QUE_PESAM {
        "é pequeno e pesa pouco"
    } else {
        "com este formato, a placa não ajudava"
    }
}

/// «pela placa NVIDIA GeForce…» ou «no processador».
pub fn como_se_leu(l: &[Option<Leitor>]) -> String {
    match l.iter().flatten().next() {
        None => "lido no processador".into(),
        Some(x) => format!("lido pela placa {}", x.nome.split(" (").next().unwrap_or(&x.nome)),
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    fn p(indice: usize, fabricante: u32, nome: &str) -> Placa {
        Placa { indice, fabricante, nome: nome.into() }
    }

    #[test]
    fn le_as_placas_que_o_ffmpeg_diz() {
        let t = "[AVHWDeviceContext @ 0001] Using device 10de:2520 (NVIDIA GeForce RTX 3060 Laptop GPU).\nInput #0";
        assert_eq!(ler_placa(1, t), Some(p(1, NVIDIA, "NVIDIA GeForce RTX 3060 Laptop GPU")));
        assert_eq!(ler_placa(0, "Using device 8086:46a6 (Intel(R) Iris(R) Xe Graphics).\n"), Some(p(0, INTEL, "Intel(R) Iris(R) Xe Graphics")));
        assert_eq!(ler_placa(2, "Using device 1414:008c (Microsoft Basic Render Driver)."), None);
        assert_eq!(ler_placa(0, "nada"), None);
    }

    #[test]
    fn a_dedicada_passa_a_frente() {
        for (f, n, d) in [
            (NVIDIA, "NVIDIA GeForce RTX 3060", true), (AMD, "AMD Radeon RX 7800 XT", true), (AMD, "AMD Radeon(TM) Graphics", false),
            (INTEL, "Intel(R) Arc(TM) A770 Graphics", true), (INTEL, "Intel(R) Arc(TM) Graphics", false), (INTEL, "Intel(R) UHD Graphics 770", false),
        ] {
            assert_eq!(p(0, f, n).dedicada(), d, "{n}");
        }
        let todos = ["h264_nvenc", "h264_qsv", "h264_amf", "h264_mf"];
        let portatil_amd = [p(1, AMD, "AMD Radeon RX 6700M"), p(0, INTEL, "Intel(R) UHD Graphics")];
        assert_eq!(por_ordem(&todos, &portatil_amd), ["h264_amf", "h264_nvenc", "h264_qsv", "h264_mf"]);
        assert_eq!(por_ordem(&todos, &[]), todos);
        assert_eq!(por_ordem(&["hevc_nvenc", "hevc_qsv", "libsvtav1"], &[p(0, INTEL, "Intel(R) UHD")]), ["hevc_nvenc", "hevc_qsv", "libsvtav1"]);
        let l = leitores_de(&[p(1, NVIDIA, "RTX"), p(0, INTEL, "UHD")]);
        assert_eq!(l.iter().map(|x| x.args.join(" ")).collect::<Vec<_>>(), ["-hwaccel cuda", "-hwaccel d3d11va -hwaccel_device 1", "-hwaccel d3d11va -hwaccel_device 0"]);
    }

    #[test]
    fn diz_porque_falhou() {
        let antigo = "Driver does not support the required nvenc API version. Required: 13.0 Found: 12.1\nThe minimum required Nvidia driver for nvenc is 570.0 or newer\nError";
        assert_eq!(porque_falhou(antigo), "o controlador da NVIDIA é antigo: precisa da versão 570.0 ou mais nova");
        assert!(porque_falhou("Cannot load nvcuda.dll").starts_with("não há essa placa"));
        assert_eq!(porque_falhou("  \n coisa estranha \n\n"), "coisa estranha");
    }

    #[test]
    fn so_compensa_se_aliviar_o_processador() {
        let m = |r, c| Medida { fotogramas: 75, relogio_s: r, processador_s: c };
        assert!(compensa(m(1.0, 1.0), m(2.1, 7.7)));
        assert!(compensa(m(1.2, 0.5), m(0.7, 2.7)), "abrir a placa não conta contra ela");
        assert!(!compensa(m(4.0, 0.5), m(2.0, 7.0)), "lenta demais");
        assert!(!compensa(m(1.0, 5.0), m(1.1, 6.0)), "não alivia");
    }

    fn video(nome: &str, pixeis: &str) -> PathBuf {
        let f = std::env::temp_dir().join(format!("hn-placa-{}-{nome}.mp4", crate::projecto::novo_id()));
        let ok = std::process::Command::new("ffmpeg")
            .args(["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=1920x1080:r=25:d=0.6", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", pixeis])
            .arg(&f)
            .status()
            .unwrap();
        assert!(ok.success());
        f
    }

    #[test]
    fn mede_e_reconhece_quem_leu() {
        let v = video("mede", "yuv422p10le");
        let f = formato(&v).unwrap();
        assert_eq!((f.codec.as_str(), f.pixeis.as_str(), f.largura), ("h264", "yuv422p10le", 1920));
        let (m, erros) = medir(&[], &v, &[], 10).unwrap();
        assert!(m.fotogramas == 10 && m.relogio_s > 0.0 && m.processador_s > 0.0, "{m:?}");
        assert_eq!(chega_em(&erros), Some("yuv422p10le"));
        // «auto» num computador sem placa: o ffmpeg abre na mesma e lê no processador, calado. Não conta como placa.
        let calado = Leitor { args: ["-hwaccel", "auto"].map(String::from).to_vec(), nome: "x".into() };
        assert_eq!(experimentar(&calado, &v, &f, 5).unwrap_err(), "a placa não lê este formato");
        let nenhuma = Leitor { args: ["-hwaccel", "nao-existe"].map(String::from).to_vec(), nome: "x".into() };
        assert_eq!(experimentar(&nenhuma, &v, &f, 5).unwrap_err(), "a placa não abriu");
        assert_eq!(leitor_entre(&v, &[calado, nenhuma]), None);
        std::fs::remove_file(v).unwrap();
    }

    #[test]
    fn se_a_placa_falhar_a_meio_repete_no_processador() {
        let v = video("volta", "yuv420p");
        let l = Leitor { args: vec!["-hwaccel".into(), "cuda".into()], nome: "RTX (cuda)".into() };
        ESCOLHAS.lock().unwrap().get_or_insert_default().insert(formato(&v).unwrap(), Some(l.clone()));
        let tudo = [l];
        let mut vezes = Vec::new();
        let r = com_volta_entre(std::slice::from_ref(&v), &tudo, "cancelada", |x| {
            vezes.push(como_se_leu(x));
            if x[0].is_some() { Err("rebentou".into()) } else { Ok(7) }
        });
        assert_eq!((r, vezes), (Ok(7), vec!["lido pela placa RTX".to_string(), "lido no processador".into()]));
        assert_eq!(leitor_entre(&v, &tudo), None, "não volta a tentar");
        // Cancelar não é falhar; e um erro que não é da placa não a afasta.
        ESCOLHAS.lock().unwrap().get_or_insert_default().insert(formato(&v).unwrap(), Some(tudo[0].clone()));
        let mut n = 0;
        assert!(com_volta_entre::<()>(std::slice::from_ref(&v), &tudo, "cancelada", |_| { n += 1; Err("cancelada".into()) }).is_err());
        assert_eq!(n, 1);
        assert!(com_volta_entre::<()>(std::slice::from_ref(&v), &tudo, "cancelada", |_| Err("disco cheio".into())).is_err());
        assert!(leitor_entre(&v, &tudo).is_some());
        std::fs::remove_file(v).unwrap();
    }

    /// O que a placa entrega (nv12, p010, p210) dá a mesma imagem depois dos filtros do editor.
    #[test]
    fn a_arrumacao_da_placa_nao_muda_a_imagem() {
        for (nosso, da_placa) in [("yuv420p", "nv12"), ("yuv420p10le", "p010le"), ("yuv422p10le", "p210le")] {
            let v = video(da_placa, nosso);
            let sem = super::super::copias::filtro(None, None);
            let tira = |f: String| {
                let r = std::process::Command::new("ffmpeg").args(["-v", "error", "-i"]).arg(&v).args(["-vf", &f, "-f", "md5", "-"]).output().unwrap();
                assert!(r.status.success(), "{}", String::from_utf8_lossy(&r.stderr));
                r.stdout
            };
            assert_eq!(tira(sem.clone()), tira(format!("format={da_placa},{sem}")), "{da_placa}");
            std::fs::remove_file(v).unwrap();
        }
    }
}
