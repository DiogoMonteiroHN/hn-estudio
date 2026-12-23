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

/// Onde está o ffmpeg: `HN_FFMPEG` (para testes) ou o mesmo sítio que a F1 usa
/// (`corte::ferramentas`: ao lado do editor, o que o instalador lá põe; senão o PATH).
pub fn localizar_ffmpeg() -> PathBuf {
    match std::env::var("HN_FFMPEG") {
        Ok(p) if !p.is_empty() => PathBuf::from(p),
        _ => crate::corte::ferramentas::caminho("ffmpeg"),
    }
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

/// Lê o QR de um bruto. `Ok(None)` = não há claquete nos primeiros segundos. `duracao_ms`: a do bruto, se já se souber.
///
/// Primeiro só as imagens-chave: numa câmara há uma a cada meio segundo, e o ffmpeg salta o resto sem o ler do disco
/// (medido a 23/12/2026 num 4K a 100 Mbit/s: 8 MB em vez de 2 × 107 MB, 0,4 s em vez de 4,9 s). Num vídeo com poucas
/// (telemóvel, gravação de ecrã) lê-se como antes, tudo: 4 fotogramas/s reduzidos a 1280 px e, se nada e o bruto for
/// maior do que isso, 2 fotogramas/s até 3840 px.
pub fn ler_qr_do_bruto(ffmpeg: &Path, bruto: &Path, duracao_ms: Option<i64>) -> Result<Option<RefClaquete>, String> {
    if let Ok(p) = pelas_chaves(ffmpeg, bruto) {
        let procurados = duracao_ms.filter(|d| *d > 0).map_or(SEGUNDOS_A_PROCURAR as f64, |d| (d as f64 / 1000.0).min(SEGUNDOS_A_PROCURAR as f64));
        if p.achado.is_some() || (p.fotogramas > 0 && p.fotogramas as f64 >= procurados * CHAVES_QUE_CHEGAM) {
            return Ok(p.achado);
        }
    }
    let p = passagem(ffmpeg, bruto, FOTOGRAMAS_POR_SEGUNDO, LARGURA_MAXIMA)?;
    if p.achado.is_some() || p.largura < LARGURA_MAXIMA as usize {
        return Ok(p.achado);
    }
    Ok(passagem(ffmpeg, bruto, 2, LARGURA_SEGUNDA_PASSAGEM)?.achado)
}

/// Imagens-chave por segundo que chegam para não perder uma claquete (a 2.ª passagem também via 2 por segundo).
const CHAVES_QUE_CHEGAM: f64 = 1.5;

const LARGURA_SEGUNDA_PASSAGEM: u32 = 3840;

/// O que uma leitura viu: o QR (se houver), quantos fotogramas e a largura deles.
#[derive(Debug, PartialEq)]
struct Passagem {
    achado: Option<RefClaquete>,
    fotogramas: usize,
    largura: usize,
}

/// Uma leitura dos primeiros segundos, com todas as imagens.
fn passagem(ffmpeg: &Path, bruto: &Path, fps: u32, largura_max: u32) -> Result<Passagem, String> {
    let filtro = format!("fps={fps},scale='min({largura_max},iw)':-2,format=gray");
    correr(ffmpeg, bruto, &[], &filtro, &mut |l, a, px| procurar_qr(l, a, px))
}

/// Só as imagens-chave, no máximo duas por segundo (há câmaras em que todas o são), no tamanho original até 3840 px. Cada uma
/// procura-se primeiro reduzida, que é rápido, e logo a seguir inteira: um QR pequeno só se lê assim.
fn pelas_chaves(ffmpeg: &Path, bruto: &Path) -> Result<Passagem, String> {
    let filtro = format!("select='isnan(prev_selected_t)+gte(t-prev_selected_t,0.45)',scale='min({LARGURA_SEGUNDA_PASSAGEM},iw)':-2,format=gray");
    correr(ffmpeg, bruto, &["-discard:v", "nokey", "-skip_frame", "nokey"], &filtro, &mut |l, a, px| {
        let vezes = l.div_ceil(LARGURA_MAXIMA as usize);
        if vezes > 1 {
            let (l2, a2, menor) = reduzir(l, a, &px, vezes);
            if let Some(r) = procurar_qr(l2, a2, menor) {
                return Some(r);
            }
        }
        procurar_qr(l, a, px)
    })
}

/// Média de quadrados `n`×`n`.
fn reduzir(l: usize, a: usize, px: &[u8], n: usize) -> (usize, usize, Vec<u8>) {
    let (l2, a2) = (l / n, a / n);
    let mut out = Vec::with_capacity(l2 * a2);
    for y in 0..a2 {
        for x in 0..l2 {
            let soma: u32 = (0..n).map(|dy| px[(y * n + dy) * l + x * n..][..n].iter().map(|p| *p as u32).sum::<u32>()).sum();
            out.push((soma / (n * n) as u32) as u8);
        }
    }
    (l2, a2, out)
}

/// Corre o ffmpeg nos primeiros segundos e entrega os fotogramas a `procurar`, até ele achar.
fn correr(
    ffmpeg: &Path,
    bruto: &Path,
    antes: &[&str],
    filtro: &str,
    procurar: &mut dyn FnMut(usize, usize, Vec<u8>) -> Option<RefClaquete>,
) -> Result<Passagem, String> {
    let mut filho = comando(ffmpeg)
        .args(["-hide_banner", "-loglevel", "error", "-nostdin"])
        .args(antes)
        .arg("-t")
        .arg(SEGUNDOS_A_PROCURAR.to_string())
        .arg("-i")
        .arg(bruto)
        .args(["-an", "-vf", filtro, "-fps_mode", "passthrough", "-f", "image2pipe", "-vcodec", "pgm", "-"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("não consegui abrir o ffmpeg ({}): {e}", ffmpeg.display()))?;

    let mut saida = BufReader::new(filho.stdout.take().expect("stdout com pipe"));
    let mut p = Passagem { achado: None, fotogramas: 0, largura: 0 };
    while let Some((l, a, pixeis)) = ler_pgm(&mut saida)? {
        p.fotogramas += 1;
        p.largura = p.largura.max(l);
        p.achado = procurar(l, a, pixeis);
        if p.achado.is_some() {
            let _ = filho.kill();
            let _ = filho.wait();
            return Ok(p);
        }
    }
    let mut erro = String::new();
    if let Some(mut e) = filho.stderr.take() {
        let _ = e.read_to_string(&mut erro);
    }
    let estado = filho.wait().map_err(|e| e.to_string())?;
    if !estado.success() && p.fotogramas == 0 {
        let erro = erro.lines().last().unwrap_or("").trim().to_string();
        return Err(format!("o ffmpeg não conseguiu ler o ficheiro: {erro}"));
    }
    Ok(p)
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
pub fn procurar_qr(largura: usize, altura: usize, pixeis: Vec<u8>) -> Option<RefClaquete> {
    // 1. como veio; 2. contraste esticado (log lavado, pouca luz); 3. + suavizado 3×3 (grão);
    // 4. ampliado 2× (QR pequeno: quadrados com 2–3 px não chegam ao detector).
    let mut img = pixeis;
    if let Some(r) = ler_grelhas(largura, altura, &img) {
        return Some(r);
    }
    esticar_contraste(&mut img);
    if let Some(r) = ler_grelhas(largura, altura, &img) {
        return Some(r);
    }
    let suave = suavizar(largura, altura, &img);
    if let Some(r) = ler_grelhas(largura, altura, &suave) {
        return Some(r);
    }
    if largura * altura <= 1600 * 1200 {
        let (l2, a2, maior) = ampliar_2x(largura, altura, &img);
        if let Some(r) = ler_grelhas(l2, a2, &maior) {
            return Some(r);
        }
    }
    None
}

fn ler_grelhas(largura: usize, altura: usize, pixeis: &[u8]) -> Option<RefClaquete> {
    let mut img = rqrr::PreparedImage::prepare_from_greyscale(largura, altura, |x, y| pixeis[y * largura + x]);
    img.detect_grids()
        .into_iter()
        .filter_map(|g| g.decode().ok())
        .find_map(|(_, texto)| RefClaquete::ler(&texto))
}

/// Média 3×3 (tira o grão do ISO alto sem apagar quadrados de 3 px ou mais).
fn suavizar(l: usize, a: usize, px: &[u8]) -> Vec<u8> {
    let mut out = px.to_vec();
    if l < 3 || a < 3 {
        return out;
    }
    for y in 1..a - 1 {
        for x in 1..l - 1 {
            let mut soma = 0u32;
            for dy in 0..3 {
                let linha = (y + dy - 1) * l + x - 1;
                soma += px[linha] as u32 + px[linha + 1] as u32 + px[linha + 2] as u32;
            }
            out[y * l + x] = (soma / 9) as u8;
        }
    }
    out
}

/// Ampliação bilinear 2×.
fn ampliar_2x(l: usize, a: usize, px: &[u8]) -> (usize, usize, Vec<u8>) {
    let (l2, a2) = (l * 2, a * 2);
    let mut out = vec![0u8; l2 * a2];
    for y in 0..a2 {
        let fy = ((y as f32 + 0.5) / 2.0 - 0.5).max(0.0);
        let y0 = (fy as usize).min(a - 1);
        let y1 = (y0 + 1).min(a - 1);
        let wy = fy - y0 as f32;
        for x in 0..l2 {
            let fx = ((x as f32 + 0.5) / 2.0 - 0.5).max(0.0);
            let x0 = (fx as usize).min(l - 1);
            let x1 = (x0 + 1).min(l - 1);
            let wx = fx - x0 as f32;
            let p = |xx: usize, yy: usize| px[yy * l + xx] as f32;
            let v = p(x0, y0) * (1.0 - wx) * (1.0 - wy) + p(x1, y0) * wx * (1.0 - wy) + p(x0, y1) * (1.0 - wx) * wy + p(x1, y1) * wx * wy;
            out[y * l2 + x] = v.round() as u8;
        }
    }
    (l2, a2, out)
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

    /// Fotograma «difícil»: QR rodado `graus`, com `modulo` px por quadrado, preto/branco dados,
    /// ruído (±`ruido`) e desfocado (caixa 3×3) se pedido. Amostragem inversa da rotação.
    fn fotograma_dificil(texto: &str, graus: f32, modulo: f32, escuro: u8, claro: u8, ruido: i32, desfocar: bool) -> (usize, usize, Vec<u8>) {
        let qr = QrCode::new(texto.as_bytes()).unwrap();
        let n = qr.width() as i32;
        let cores = qr.to_colors();
        let (l, a) = (960usize, 720usize);
        let (cx, cy) = (l as f32 / 2.0, a as f32 / 2.0);
        let (sen, cos) = graus.to_radians().sin_cos();
        let lado = (n + 8) as f32 * modulo; // com margem branca de 4 módulos
        let fundo = ((escuro as u16 + claro as u16) / 2) as u8;
        let mut semente = 12345u32;
        let mut px = vec![0u8; l * a];
        for y in 0..a {
            for x in 0..l {
                let (dx, dy) = (x as f32 - cx, y as f32 - cy);
                let (u, v) = (dx * cos + dy * sen + lado / 2.0, -dx * sen + dy * cos + lado / 2.0);
                let mut val = if u < 0.0 || v < 0.0 || u >= lado || v >= lado {
                    fundo
                } else {
                    let (mx, my) = ((u / modulo) as i32 - 4, (v / modulo) as i32 - 4);
                    if mx >= 0 && my >= 0 && mx < n && my < n && cores[(my * n + mx) as usize] == qrcode::Color::Dark { escuro } else { claro }
                } as i32;
                if ruido > 0 {
                    semente = semente.wrapping_mul(1103515245).wrapping_add(12345);
                    val += (semente >> 16) as i32 % (2 * ruido + 1) - ruido;
                }
                px[y * l + x] = val.clamp(0, 255) as u8;
            }
        }
        if desfocar {
            let orig = px.clone();
            for y in 1..a - 1 {
                for x in 1..l - 1 {
                    let mut soma = 0u32;
                    for dy in 0..3 {
                        for dx in 0..3 {
                            soma += orig[(y + dy - 1) * l + x + dx - 1] as u32;
                        }
                    }
                    px[y * l + x] = (soma / 9) as u8;
                }
            }
        }
        (l, a, px)
    }

    #[test]
    fn le_qr_dificeis() {
        let r = RefClaquete { peca_id: "6f1c0a2e-1111-4222-8333-944455556666".into(), cena: 12, plano: 3, take: 27 };
        let t = r.texto();
        let casos: [(&str, f32, f32, u8, u8, i32, bool); 7] = [
            ("inclinado 25°", 25.0, 6.0, 0, 255, 0, false),
            ("inclinado 45°", 45.0, 6.0, 0, 255, 0, false),
            ("pouca luz", 10.0, 6.0, 8, 40, 3, false),
            ("log lavado e com grão", 0.0, 6.0, 95, 160, 12, false),
            ("pequeno (3 px por quadrado)", 0.0, 3.0, 0, 255, 0, false),
            ("desfocado", 15.0, 6.0, 0, 255, 0, true),
            ("pouca luz, inclinado e desfocado", 20.0, 5.0, 10, 55, 4, true),
        ];
        let mut falhas = vec![];
        for (nome, g, m, e, c, ru, d) in casos {
            let (l, a, px) = fotograma_dificil(&t, g, m, e, c, ru, d);
            if procurar_qr(l, a, px) != Some(r.clone()) {
                falhas.push(nome);
            }
        }
        assert!(falhas.is_empty(), "não leu: {falhas:?}");
    }

    #[test]
    #[ignore]
    fn limites_explorar() {
        let r = RefClaquete { peca_id: "6f1c0a2e-1111-4222-8333-944455556666".into(), cena: 12, plano: 3, take: 27 };
        let t = r.texto();
        for m in [1.5f32, 2.0, 2.5] { let (l,a,px)=fotograma_dificil(&t,0.0,m,0,255,0,false); println!("modulo {m}: {}", procurar_qr(l,a,px).is_some()); }
        for (e,c) in [(20u8,30u8),(20,40),(100,125),(100,140)] { let (l,a,px)=fotograma_dificil(&t,0.0,6.0,e,c,3,false); println!("contraste {e}-{c}: {}", procurar_qr(l,a,px).is_some()); }
        for g in [60.0f32, 80.0] { let (l,a,px)=fotograma_dificil(&t,g,6.0,0,255,0,false); println!("{g}°: {}", procurar_qr(l,a,px).is_some()); }
        for m in [3.0f32,4.0] { let (l,a,px)=fotograma_dificil(&t,0.0,m,0,255,0,true); println!("desfocado modulo {m}: {}", procurar_qr(l,a,px).is_some()); }
        for ru in [25, 40] { let (l,a,px)=fotograma_dificil(&t,0.0,5.0,60,140,ru,false); println!("grão {ru}: {}", procurar_qr(l,a,px).is_some()); }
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
        assert_eq!(ler_qr_do_bruto(&ffmpeg, &video, None).unwrap(), Some(r));

        // QR pequeno num 4K: quadrados de 5 px no original, ~1,7 px depois de reduzido a 1280 (só a 2.ª passagem lê).
        let pequeno = RefClaquete { peca_id: "exemplo-1".into(), cena: 1, plano: 2, take: 9 };
        let qrp = QrCode::new(pequeno.texto().as_bytes()).unwrap();
        let n = qrp.width();
        let cores = qrp.to_colors();
        let (mod4k, lado) = (5usize, (n + 8) * 5);
        let mut f = format!("P5\n{lado} {lado}\n255\n").into_bytes();
        for y in 0..lado {
            for x in 0..lado {
                let (mx, my) = ((x / mod4k) as isize - 4, (y / mod4k) as isize - 4);
                let escuro = mx >= 0 && my >= 0 && (mx as usize) < n && (my as usize) < n && cores[my as usize * n + mx as usize] == qrcode::Color::Dark;
                f.push(if escuro { 20 } else { 200 });
            }
        }
        let pgm4k = pasta.join("qr4k.pgm");
        std::fs::write(&pgm4k, f).unwrap();
        let video4k = pasta.join("bruto4k.mp4");
        let estado = Command::new(&ffmpeg)
            .args(["-y", "-loglevel", "error", "-loop", "1", "-t", "2", "-r", "25", "-i"])
            .arg(&pgm4k)
            .args(["-vf", "pad=3840:2160:1700:900:gray,format=yuv420p", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "18", "-g", "12"])
            .arg(&video4k)
            .status()
            .unwrap();
        assert!(estado.success());
        let primeira = passagem(&ffmpeg, &video4k, FOTOGRAMAS_POR_SEGUNDO, LARGURA_MAXIMA).unwrap();
        assert_eq!((primeira.achado, primeira.largura), (None, 1280), "este caso tem de precisar do tamanho inteiro");
        let chaves = pelas_chaves(&ffmpeg, &video4k).unwrap();
        assert_eq!((chaves.achado.as_ref(), chaves.fotogramas), (Some(&pequeno), 1), "acha-se logo na primeira imagem-chave");
        let inicio = std::time::Instant::now();
        assert_eq!(ler_qr_do_bruto(&ffmpeg, &video4k, Some(2000)).unwrap(), Some(pequeno));
        eprintln!("4K: lido em {:?}", inicio.elapsed());

        let sem = pasta.join("sem.mp4");
        Command::new(&ffmpeg)
            .args(["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=s=320x240:d=2:r=10", "-c:v", "libx264", "-pix_fmt", "yuv420p"])
            .arg(&sem)
            .status()
            .unwrap();
        assert_eq!(ler_qr_do_bruto(&ffmpeg, &sem, None).unwrap(), None);
        assert!(ler_qr_do_bruto(&ffmpeg, &pasta.join("nao-existe.mp4"), None).is_err());
        let _ = std::fs::remove_dir_all(&pasta);
    }
}
