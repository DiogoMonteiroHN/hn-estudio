//! «Este computador»: um ensaio curto que diz que placa há, o que ela faz e onde se vai o tempo. O resultado copia-se em texto
//! e não leva nomes de ficheiros, caminhos nem nada da pessoa: só formatos, tempos e o nome da placa.
//!
//! As velocidades são em fotogramas por segundo, em pedaços de poucos segundos, e cada linha é a cadeia até ali (ler; ler e
//! tratar; ler, tratar e gravar): as etapas correm ao mesmo tempo, por isso os tempos não se somam.

use std::path::{Path, PathBuf};
use std::time::Instant;

use serde::Serialize;
use tauri::Manager;

use super::{arquivo, copias, cor, exportar, ferramentas, pesado, placa};
use crate::projecto::Bruto;

#[derive(Debug, Clone, Serialize)]
pub struct Linha {
    /// Vazio: é só uma frase, a da `nota`.
    pub nome: String,
    /// `None` = não deu; `nota` diz porquê.
    pub por_segundo: Option<f64>,
    /// Núcleos do processador ocupados, em média.
    pub nucleos: Option<f64>,
    pub nota: String,
}

impl Linha {
    fn de(nome: impl Into<String>, r: Result<placa::Medida, String>, nota: &str) -> Self {
        let nome = nome.into();
        match r {
            Ok(m) => Linha { nome, por_segundo: Some(f64::from(m.fotogramas) / m.relogio_s.max(1e-3)), nucleos: Some(m.processador_s / m.relogio_s.max(1e-3)), nota: nota.into() },
            Err(e) => Linha { nome, por_segundo: None, nucleos: None, nota: e.lines().rfind(|l| !l.trim().is_empty()).unwrap_or_default().chars().take(160).collect() },
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Grupo {
    pub titulo: String,
    pub linhas: Vec<Linha>,
}

#[derive(Debug, Serialize)]
pub struct Ensaio {
    pub placas: Vec<String>,
    pub nucleos: usize,
    pub grava: String,
    /// Quem lê o vídeo do ensaio daqui em diante.
    pub le: String,
    pub grupos: Vec<Grupo>,
    pub feitos: Vec<pesado::Feito>,
    pub demorou_s: f64,
    /// Para o «Copiar resultado».
    pub texto: String,
}

/// Um vídeo 4K para ensaiar sem brutos, com o codificador que houver.
fn video_de_ensaio(pasta: &Path) -> Result<PathBuf, String> {
    let f = pasta.join("ensaio.mp4");
    let r = ferramentas::comando("ffmpeg")
        .args(["-v", "error", "-nostdin", "-y", "-f", "lavfi", "-i", "testsrc2=s=3840x2160:r=25:d=3,noise=alls=6:allf=t"])
        .args(copias::args_codificador(exportar::codificador(), 25))
        .args(["-b:v", "60M", "-pix_fmt", "yuv420p"])
        .arg(&f)
        .output()
        .map_err(|e| e.to_string())?;
    if r.status.success() { Ok(f) } else { Err(placa::porque_falhou(&String::from_utf8_lossy(&r.stderr))) }
}

/// A que velocidade o ficheiro chega, sem o descodificar: numa NAS pode ser a rede a mandar, e não o processador.
fn chegada(video: &Path, duracao_ms: i64) -> Option<Grupo> {
    use std::io::{Read, Seek};
    let mut f = std::fs::File::open(video).ok()?;
    let tamanho = f.metadata().ok()?.len();
    // Longe do princípio: esse já se leu, e o Windows guarda-o em memória.
    f.seek(std::io::SeekFrom::Start(tamanho / 5 * 3)).ok()?;
    let (mut b, mut lidos, inicio) = (vec![0u8; 4 << 20], 0u64, std::time::Instant::now());
    while lidos < 256 << 20 && inicio.elapsed().as_secs() < 8 {
        match f.read(&mut b) {
            Ok(0) | Err(_) => break,
            Ok(n) => lidos += n as u64,
        }
    }
    let chega = lidos as f64 * 8e-6 / inicio.elapsed().as_secs_f64().max(1e-6);
    let precisa = tamanho as f64 * 8e-3 / duracao_ms.max(1) as f64;
    (lidos > 0 && duracao_ms > 0).then(|| Grupo { titulo: "De onde o vídeo vem (rede ou disco)".into(), linhas: vec![Linha { nome: String::new(), por_segundo: None, nucleos: None, nota: frase_da_chegada(chega, precisa) }] })
}
fn frase_da_chegada(chega: f64, precisa: f64) -> String {
    let vezes = chega / precisa.max(1e-6);
    let e = if vezes < 1.0 { "a ligação é mais lenta do que o próprio vídeo, e é ela que manda" } else if vezes < 2.0 { "à justa: a ligação pode ser o travão" } else { "chega e sobra" };
    format!("{chega:.0} Mbps; um segundo deste vídeo são {precisa:.0} Mb ({e})")
}

/// A conversão e o quadro da exportação, sem cor nem acabamento.
fn filtro_da_exportacao(log: bool) -> String {
    let antes = if log { "scale=in_color_matrix=bt709:in_range=tv,format=gbrp16le,lut3d=file=ensaio.cube:interp=tetrahedral," } else { "" };
    let entra = if log { "" } else { ":in_color_matrix=bt709" };
    format!("{antes}scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos{entra}:out_color_matrix=bt709:out_range=tv,crop=1080:1920,format=yuv420p")
}

/// Uma conta feita a `n` fotogramas de 1080×1920, com os núcleos todos, como na exportação.
fn em_fios(nome: &str, n: usize, bytes: usize, nota: &str, conta: &(dyn Fn(usize, &mut Vec<u8>, &mut crate::imagem::motor::Rascunho) + Sync)) -> Linha {
    let fios = std::thread::available_parallelism().map(|x| x.get()).unwrap_or(4);
    let inicio = Instant::now();
    let seguinte = std::sync::atomic::AtomicUsize::new(0);
    std::thread::scope(|s| {
        for _ in 0..fios {
            s.spawn(|| {
                let (mut img, mut r) = (vec![90u8; bytes], Default::default());
                loop {
                    let k = seguinte.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                    if k >= n {
                        break;
                    }
                    conta(k, &mut img, &mut r);
                }
            });
        }
    });
    Linha { nome: nome.into(), por_segundo: Some(n as f64 / inicio.elapsed().as_secs_f64()), nucleos: Some(fios as f64), nota: nota.into() }
}

/// O acabamento (motor da imagem) em 1080×1920.
fn motor() -> Linha {
    use crate::imagem::motor::{Motor, Trecho};
    use crate::projecto::imagem::ImagemDoClip;
    let i = ImagemDoClip { nitidez: 50.0, cantos: 30.0, grao: 50.0, ..Default::default() };
    let n = 24;
    let m = Motor::novo(1080, 1920, vec![Trecho::novo(n, Some(&i), vec![])], vec![]);
    em_fios("Acabamento (grão, nitidez, cantos), no processador", n, m.bytes_por_imagem(), "só nos planos que o usam", &|k, img, r| m.tratar(k, img, r))
}

/// Uma passagem inteira entre dois planos, em 1080×1920.
fn passagem() -> Linha {
    use crate::imagem::transicoes::{juntar, Codigo, Janela};
    let n = 18;
    let j = Janela {
        clip_id: String::new(), sai_id: String::new(), codigo: Codigo::Movimento, inicio_ms: 0.0, corte_ms: 300.0, fim_ms: 600.0,
        inicio: 0, corte: 9, fim: n, direcao: 180.0, centro: [0.5, 0.5], aceleracao: 4.0,
    };
    let bytes = 1080 * 1920 * 3;
    let outro = vec![150u8; bytes];
    em_fios("Passagem entre planos (movimento), no processador", n, bytes, "18 fotogramas são uma passagem", &|k, img, _| juntar(img, &outro, 1080, 1920, &j, k))
}

fn ensaiar(pasta: &Path, bruto: Option<&Bruto>) -> Result<Ensaio, String> {
    let _vez = pesado::vez("Ensaio deste computador", "", pesado::Peso::Urgente, None);
    let inicio = Instant::now();
    std::fs::create_dir_all(pasta).map_err(|e| e.to_string())?;
    let video = match bruto {
        Some(b) => arquivo::fonte(b)?.caminho(),
        None => video_de_ensaio(pasta)?,
    };
    let f = placa::formato(&video).ok_or("não consegui ler este vídeo")?;
    let log = bruto.is_some_and(|b| b.media.cor.curva.as_deref() == Some("s-log3"));
    std::fs::write(pasta.join("ensaio.cube"), cor::lut_cube(Some("s-gamut3.cine"), 33)).map_err(|e| e.to_string())?;
    let n = 100;
    let cod = exportar::codificador();
    let mut grupos = Vec::new();
    if let Some(g) = bruto.and_then(|b| chegada(&video, b.media.duracao_ms)) {
        grupos.push(g);
    }

    // Ler.
    let mut ler = vec![Linha::de("No processador", placa::medir(&[], &video, &[], n).map(|x| x.0), "")];
    ler.extend(placa::leitores().iter().map(|l| Linha::de(l.nome.clone(), placa::experimentar(l, &video, &f, n), "a mesma imagem")));
    grupos.push(Grupo { titulo: format!("Ler o vídeo ({} {} {}×{})", f.codec, f.pixeis, f.largura, f.altura), linhas: ler });

    // A cadeia, com e sem placa a ler.
    let escolhido = placa::leitor_para(&video);
    let quadro = filtro_da_exportacao(log);
    let leve = format!("{},{}", copias::filtro(log.then_some("s-log3"), None).replace("sgamut3cine.cube", "ensaio.cube"), cor::ETIQUETAS_709);
    let como = |l: &Option<placa::Leitor>| if l.is_some() { "lê a placa" } else { "lê o processador" };
    let mut cadeia = Vec::new();
    for l in [None, escolhido.clone()].into_iter().take(1 + usize::from(escolhido.is_some())) {
        let args = l.as_ref().map(|l| l.args.clone()).unwrap_or_default();
        let com = |filtro: &str, codificar: &[String]| {
            let mut d: Vec<&str> = vec!["-vf", filtro];
            d.extend(codificar.iter().map(String::as_str));
            // Corre na pasta da tabela de cor: os dois pontos de «C:» não cabem num filtro.
            placa::medir_na_pasta(Some(pasta), &args, &video, &d, n).map(|x| x.0)
        };
        cadeia.push(Linha::de(format!("Cópia leve para o visor: ler, reduzir e gravar ({})", como(&l)), com(&leve, &copias::args_codificador(cod, 12)), ""));
        cadeia.push(Linha::de(format!("Exportar: ler e tratar ({})", como(&l)), com(&quadro, &[]), if log { "com S-Log3 para Rec.709" } else { "" }));
        cadeia.push(Linha::de(format!("Exportar: ler, tratar e gravar ({})", como(&l)), com(&quadro, &exportar::args_codificador(cod)), ""));
    }
    grupos.push(Grupo { titulo: "Trabalhos inteiros".into(), linhas: cadeia });

    // Gravar.
    let gravar = placa::ordenar(&exportar::CODIFICADORES)
        .into_iter()
        .filter(|c| !cfg!(windows) || *c != "libx264")
        .map(|c| {
            let nome = format!("{} ({c}){}", placa::nome_do_codificador(c), if c == cod { ", o que se usa" } else { "" });
            match exportar::experimentar_codificador(c) {
                Err(e) => Linha { nome, por_segundo: None, nucleos: None, nota: e },
                Ok(()) => {
                    let d: Vec<String> = exportar::args_codificador(c);
                    let mut d: Vec<&str> = d.iter().map(String::as_str).collect();
                    d.extend(["-pix_fmt", "yuv420p"]);
                    let fonte = ["-f", "lavfi"].map(String::from);
                    Linha::de(nome, placa::medir(&fonte, Path::new("testsrc2=s=1080x1920:r=30"), &d, 150).map(|x| x.0), "")
                }
            }
        })
        .collect();
    grupos.push(Grupo { titulo: "Gravar o vídeo final (1080×1920)".into(), linhas: gravar });

    // O que ainda não está na placa.
    let mut fora = vec![motor(), passagem()];
    if !log && placa::placas().first().is_some_and(|p| p.nome.contains("NVIDIA")) {
        let args = ["-hwaccel", "cuda", "-hwaccel_output_format", "cuda"].map(String::from);
        fora.push(Linha::de("Reduzir também na placa (só ensaio, o editor não o usa)", placa::medir(&args, &video, &["-vf", "scale_cuda=-2:720:format=nv12,hwdownload,format=nv12"], n).map(|x| x.0), ""));
    }
    grupos.push(Grupo { titulo: "Ainda fora da placa".into(), linhas: fora });

    let mut e = Ensaio {
        placas: placa::placas().iter().map(|p| format!("{}{}", p.nome, if p.dedicada() { " (dedicada)" } else { "" })).collect(),
        nucleos: std::thread::available_parallelism().map(|x| x.get()).unwrap_or(0),
        grava: placa::nome_do_codificador(cod).into(),
        le: placa::como_se_leu(&[escolhido]),
        grupos,
        feitos: pesado::feitos(),
        demorou_s: inicio.elapsed().as_secs_f64(),
        texto: String::new(),
    };
    e.texto = em_texto(&e);
    Ok(e)
}

fn em_texto(e: &Ensaio) -> String {
    let v = |x: f64| if x >= 10.0 { format!("{x:.0}") } else { format!("{x:.1}").replace('.', ",") };
    let mut t = format!(
        "HN Estúdio {} · Este computador\nPlacas: {}\nProcessador: {} núcleos\nGrava: {}\nEste vídeo: {}\n",
        env!("CARGO_PKG_VERSION"),
        if e.placas.is_empty() { "nenhuma encontrada".into() } else { e.placas.join("; ") },
        e.nucleos,
        e.grava,
        e.le
    );
    for g in &e.grupos {
        t.push_str(&format!("\n{}\n", g.titulo));
        for l in &g.linhas {
            if l.nome.is_empty() {
                t.push_str(&format!("- {}\n", l.nota));
                continue;
            }
            let r = match (l.por_segundo, l.nucleos) {
                (Some(p), Some(n)) => format!("{} fotogramas/s, {} núcleos", v(p), v(n)),
                _ => "não deu".into(),
            };
            t.push_str(&format!("- {}: {r}{}\n", l.nome, if l.nota.is_empty() { String::new() } else { format!(" ({})", l.nota) }));
        }
    }
    if !e.feitos.is_empty() {
        t.push_str("\nÚltimos trabalhos\n");
        for f in &e.feitos {
            t.push_str(&format!("- {}{}: {} s{}\n", f.tipo, if f.espera_da_ia { " (à espera da internet)" } else { "" }, v(f.segundos), if f.nota.is_empty() { String::new() } else { format!(" ({})", f.nota) }));
        }
    }
    t
}

/// Ensaia este computador com um bruto do projecto ou, sem ele, com um vídeo feito na altura. Leva cerca de um minuto.
#[tauri::command]
pub async fn computador_ensaiar(app: tauri::AppHandle, bruto: Option<Bruto>) -> Result<Ensaio, String> {
    let pasta = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("ensaio");
    tauri::async_runtime::spawn_blocking(move || {
        let r = ensaiar(&pasta, bruto.as_ref());
        let _ = std::fs::remove_dir_all(&pasta);
        r
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn diz_se_a_rede_e_o_travao() {
        assert_eq!(frase_da_chegada(109.0, 140.0), "109 Mbps; um segundo deste vídeo são 140 Mb (a ligação é mais lenta do que o próprio vídeo, e é ela que manda)");
        assert!(frase_da_chegada(200.0, 140.0).contains("à justa") && frase_da_chegada(3000.0, 140.0).contains("sobra"));
        let f = std::env::temp_dir().join(format!("hn-chegada-{}", crate::projecto::novo_id()));
        std::fs::write(&f, vec![1u8; 1 << 20]).unwrap();
        assert!(chegada(&f, 1000).unwrap().linhas[0].nota.contains("são 8 Mb"));
        std::fs::remove_file(f).unwrap();
    }

    #[test]
    fn ensaia_sem_brutos_e_nao_diz_nomes_nem_caminhos() {
        let pasta = std::env::temp_dir().join(format!("hn-ensaio-{}", crate::projecto::novo_id()));
        let e = ensaiar(&pasta, None).unwrap();
        std::fs::remove_dir_all(&pasta).unwrap();
        println!("{}\n{:.0} s", e.texto, e.demorou_s);
        assert!(e.grupos.iter().take(2).flat_map(|g| &g.linhas).filter(|l| l.nome.contains("processador")).all(|l| l.por_segundo.is_some_and(|p| p > 0.0)), "{:?}", e.grupos);
        assert!(!e.texto.contains("ensaio.mp4") && !e.texto.contains(pasta.to_str().unwrap()));
        let feito = pesado::Feito { tipo: "Cópia leve", de: "C0001 da Ana.MP4".into(), segundos: 2.0, espera_da_ia: false, nota: "lido no processador".into() };
        let t = em_texto(&Ensaio { feitos: vec![feito], ..e });
        assert!(t.contains("- Cópia leve: 2,0 s (lido no processador)") && !t.contains("Ana"));
    }
}
