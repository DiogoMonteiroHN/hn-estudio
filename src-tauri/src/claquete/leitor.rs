//! Ler o QR da claquete nos primeiros segundos de um bruto.
//!
//! O ffmpeg tira fotogramas a cinzento (4 por segundo, nos primeiros 8 s) para um tubo em PGM;
//! cada fotograma tem o contraste esticado (o S-Log3 sai lavado) e passa pelo `rqrr`.
//! Pára no primeiro QR do HN Estúdio que encontrar.

use std::io::{BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use super::codigo_qr::RefClaquete;

/// Segundos do início do bruto em que se procura a claquete.
pub const SEGUNDOS_A_PROCURAR: u32 = 8;
const FOTOGRAMAS_POR_SEGUNDO: u32 = 4;
const LARGURA_MAXIMA: u32 = 1280;

/// Onde está o ffmpeg: `HN_FFMPEG`, ao lado do executável do editor, ou no PATH.
/// ⚠️ A F1 também precisa do ffmpeg; quando ela decidir como o instala, isto passa a usar o mesmo sítio.
pub fn localizar_ffmpeg() -> PathBuf {
    if let Ok(p) = std::env::var("HN_FFMPEG") {
        if !p.is_empty() {
            return PathBuf::from(p);
        }
    }
    let nome = if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" };
    if let Ok(exe) = std::env::current_exe() {
        if let Some(pasta) = exe.parent() {
            let junto = pasta.join(nome);
            if junto.exists() {
                return junto;
            }
        }
    }
    PathBuf::from(nome)
}

fn comando(ffmpeg: &Path) -> Command {
    #[allow(unused_mut)]
    let mut c = Command::new(ffmpeg);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        c.creation_flags(CREATE_NO_WINDOW);
    }
    c
}

/// Lê o QR de um bruto. `Ok(None)` = não há claquete nos primeiros segundos.
pub fn ler_qr_do_bruto(ffmpeg: &Path, bruto: &Path) -> Result<Option<RefClaquete>, String> {
    let filtro = format!(
        "fps={FOTOGRAMAS_POR_SEGUNDO},scale='min({LARGURA_MAXIMA},iw)':-2,format=gray"
    );
    let mut filho = comando(ffmpeg)
        .args(["-hide_banner", "-loglevel", "error", "-nostdin", "-t"])
        .arg(SEGUNDOS_A_PROCURAR.to_string())
        .arg("-i")
        .arg(bruto)
        .args(["-an", "-vf", &filtro, "-f", "image2pipe", "-vcodec", "pgm", "-"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("não consegui abrir o ffmpeg ({}): {e}", ffmpeg.display()))?;

    let mut saida = BufReader::new(filho.stdout.take().expect("stdout com pipe"));
    let mut achado = None;
    let mut algum_fotograma = false;
    while let Some((l, a, pixeis)) = ler_pgm(&mut saida)? {
        algum_fotograma = true;
        if let Some(r) = procurar_qr(l, a, pixeis) {
            achado = Some(r);
            break;
        }
    }
    if achado.is_some() {
        let _ = filho.kill();
        let _ = filho.wait();
        return Ok(achado);
    }
    let mut erro = String::new();
    if let Some(mut e) = filho.stderr.take() {
        let _ = e.read_to_string(&mut erro);
    }
    let estado = filho.wait().map_err(|e| e.to_string())?;
    if !estado.success() && !algum_fotograma {
        let erro = erro.lines().last().unwrap_or("").trim().to_string();
        return Err(format!("o ffmpeg não conseguiu ler o ficheiro: {erro}"));
    }
    Ok(None)
}

/// Lê um PGM binário (P5) do tubo. `Ok(None)` no fim do tubo.
fn ler_pgm(r: &mut impl Read) -> Result<Option<(usize, usize, Vec<u8>)>, String> {
    let mut campos: Vec<usize> = Vec::with_capacity(3);
    let mut magia = [0u8; 2];
    match r.read_exact(&mut magia) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => return Ok(None),
        Err(e) => return Err(e.to_string()),
    }
    if &magia != b"P5" {
        return Err("o ffmpeg devolveu um fotograma num formato inesperado".into());
    }
    // largura, altura, máximo — separados por espaços; comentários (#) não aparecem no ffmpeg.
    let mut atual: Option<usize> = None;
    let mut byte = [0u8; 1];
    while campos.len() < 3 {
        r.read_exact(&mut byte).map_err(|e| e.to_string())?;
        let b = byte[0];
        if b.is_ascii_digit() {
            atual = Some(atual.unwrap_or(0) * 10 + (b - b'0') as usize);
        } else if b.is_ascii_whitespace() {
            if let Some(v) = atual.take() {
                campos.push(v);
            }
        } else {
            return Err("cabeçalho PGM inválido".into());
        }
    }
    let (l, a, max) = (campos[0], campos[1], campos[2]);
    if max != 255 || l == 0 || a == 0 {
        return Err("fotograma PGM não suportado".into());
    }
    let mut pixeis = vec![0u8; l * a];
    r.read_exact(&mut pixeis).map_err(|e| e.to_string())?;
    Ok(Some((l, a, pixeis)))
}

/// Estica o contraste (do 1 % mais escuro ao 1 % mais claro): o log deixa o preto cinzento.
fn esticar_contraste(pixeis: &mut [u8]) {
    let mut hist = [0usize; 256];
    for &p in pixeis.iter() {
        hist[p as usize] += 1;
    }
    let corte = pixeis.len() / 100;
    let (mut baixo, mut soma) = (0usize, 0usize);
    for (i, &h) in hist.iter().enumerate() {
        soma += h;
        if soma > corte {
            baixo = i;
            break;
        }
    }
    let (mut alto, mut soma) = (255usize, 0usize);
    for (i, &h) in hist.iter().enumerate().rev() {
        soma += h;
        if soma > corte {
            alto = i;
            break;
        }
    }
    if alto <= baixo + 8 {
        return;
    }
    let escala = 255.0 / (alto - baixo) as f32;
    for p in pixeis.iter_mut() {
        let v = ((*p as f32 - baixo as f32) * escala).clamp(0.0, 255.0);
        *p = v as u8;
    }
}

/// Procura um QR do HN Estúdio num fotograma a cinzento.
pub fn procurar_qr(largura: usize, altura: usize, mut pixeis: Vec<u8>) -> Option<RefClaquete> {
    for tentativa in 0..2 {
        if tentativa == 1 {
            esticar_contraste(&mut pixeis);
        }
        let mut img = rqrr::PreparedImage::prepare_from_greyscale(largura, altura, |x, y| pixeis[y * largura + x]);
        for grelha in img.detect_grids() {
            if let Ok((_, texto)) = grelha.decode() {
                if let Some(r) = RefClaquete::ler(&texto) {
                    return Some(r);
                }
            }
        }
    }
    None
}

#[cfg(test)]
mod testes {
    use super::*;
    use qrcode::QrCode;

    /// Desenha um QR numa imagem cinzenta maior, com o «aspecto log» (preto a 90, branco a 170).
    fn fotograma_com_qr(texto: &str, lavado: bool) -> (usize, usize, Vec<u8>) {
        let qr = QrCode::new(texto.as_bytes()).unwrap();
        let n = qr.width();
        let cores = qr.to_colors();
        let (escuro, claro, fundo) = if lavado { (90u8, 170u8, 128u8) } else { (0, 255, 128) };
        let (l, a, modulo, x0, y0) = (640usize, 480usize, 8usize, 150usize, 60usize);
        let mut px = vec![fundo; l * a];
        // margem branca de 4 módulos à volta, como num ecrã de telemóvel
        for y in 0..(n + 8) * modulo {
            for x in 0..(n + 8) * modulo {
                px[(y0 + y) * l + x0 + x] = claro;
            }
        }
        for my in 0..n {
            for mx in 0..n {
                if cores[my * n + mx] == qrcode::Color::Dark {
                    for dy in 0..modulo {
                        for dx in 0..modulo {
                            px[(y0 + (my + 4) * modulo + dy) * l + x0 + (mx + 4) * modulo + dx] = escuro;
                        }
                    }
                }
            }
        }
        (l, a, px)
    }

    #[test]
    fn le_qr_nitido_e_lavado() {
        let r = RefClaquete { peca_id: "exemplo-1".into(), cena: 3, plano: 2, take: 7 };
        for lavado in [false, true] {
            let (l, a, px) = fotograma_com_qr(&r.texto(), lavado);
            assert_eq!(procurar_qr(l, a, px), Some(r.clone()), "lavado={lavado}");
        }
    }

    #[test]
    fn ignora_qr_de_fora() {
        let (l, a, px) = fotograma_com_qr("https://exemplo.pt", false);
        assert_eq!(procurar_qr(l, a, px), None);
    }

    #[test]
    fn le_pgm_do_tubo() {
        let mut dados = b"P5\n3 2\n255\n".to_vec();
        dados.extend_from_slice(&[1, 2, 3, 4, 5, 6]);
        dados.extend_from_slice(b"P5\n1 1\n255\n");
        dados.push(9);
        let mut c = std::io::Cursor::new(dados);
        assert_eq!(ler_pgm(&mut c).unwrap(), Some((3, 2, vec![1, 2, 3, 4, 5, 6])));
        assert_eq!(ler_pgm(&mut c).unwrap(), Some((1, 1, vec![9])));
        assert_eq!(ler_pgm(&mut c).unwrap(), None);
    }

    /// Teste de ponta a ponta com o ffmpeg verdadeiro: faz um vídeo de 3 s com o QR no segundo 1
    /// (antes disso, imagem lisa) e lê-o. Salta se não houver ffmpeg na máquina.
    #[test]
    fn ponta_a_ponta_com_ffmpeg() {
        let ffmpeg = localizar_ffmpeg();
        if Command::new(&ffmpeg).arg("-version").output().is_err() {
            eprintln!("sem ffmpeg: teste saltado");
            return;
        }
        let pasta = std::env::temp_dir().join(format!("hn-claquete-{}", std::process::id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let r = RefClaquete { peca_id: "exemplo-2".into(), cena: 2, plano: 1, take: 3 };
        let (l, a, px) = fotograma_com_qr(&r.texto(), true);
        let pgm = pasta.join("qr.pgm");
        let mut f = format!("P5\n{l} {a}\n255\n").into_bytes();
        f.extend_from_slice(&px);
        std::fs::write(&pgm, f).unwrap();
        let video = pasta.join("bruto.mp4");
        let estado = Command::new(&ffmpeg)
            .args(["-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=gray:s=640x480:d=1:r=25", "-loop", "1", "-t", "2", "-r", "25", "-i"])
            .arg(&pgm)
            .args(["-filter_complex", "[1:v]format=yuv420p[q];[0:v]format=yuv420p[c];[c][q]concat=n=2:v=1[v]", "-map", "[v]", "-c:v", "libx264", "-pix_fmt", "yuv420p"])
            .arg(&video)
            .status()
            .unwrap();
        assert!(estado.success());
        assert_eq!(ler_qr_do_bruto(&ffmpeg, &video).unwrap(), Some(r));

        let sem = pasta.join("sem.mp4");
        Command::new(&ffmpeg)
            .args(["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=s=320x240:d=2:r=10", "-c:v", "libx264", "-pix_fmt", "yuv420p"])
            .arg(&sem)
            .status()
            .unwrap();
        assert_eq!(ler_qr_do_bruto(&ffmpeg, &sem).unwrap(), None);
        assert!(ler_qr_do_bruto(&ffmpeg, &pasta.join("nao-existe.mp4")).is_err());
        let _ = std::fs::remove_dir_all(&pasta);
    }
}
