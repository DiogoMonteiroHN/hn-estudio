//! O que se mede num bruto sem IA nenhuma: onde a imagem corta, onde está desfocada e onde está preta. Um só passo do
//! ffmpeg entrega os fotogramas pequenos e a cinzento; as contas fazem-se aqui, iguais em todas as versões do ffmpeg.
//!
//! O foco mede-se pela largura das arestas: numa aresta nítida o salto de luz faz-se quase todo entre dois pontos; numa
//! desfocada ou tremida espalha-se por muitos. Não depende da luz nem do contraste. Mede-se por quadrados e conta o que
//! fica a dois quintos do melhor: o fundo desfocado atrás de uma unha nítida é de propósito.
//! ⚠️ Isto diz que NADA está nítido. Se o foco caiu no sítio errado (a toalha nítida e a unha não), só quem vê o sabe.

use std::io::Read;
use std::path::Path;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};

use crate::corte::ferramentas;
use crate::projecto::Trecho;

/// Fotogramas por segundo que se lêem.
pub(super) const FPS: usize = 25;
/// O foco mede-se num fotograma em cada tantos (0,2 s).
const PASSO: usize = 5;
/// Lado maior do fotograma medido.
const LADO: u32 = 640;
const QUADRADO: usize = 40;
/// Lado do quadrado da miniatura usada para encontrar os cortes.
const MINI: usize = 8;

/// Metade da janela, em pontos, onde se mede cada aresta.
const RAIO: usize = 6;
/// Diferença de luz mínima na janela para haver aresta (pele e fundos lisos não dizem nada sobre o foco).
const ARESTA_MINIMA: u8 = 30;
/// Abaixo disto (0 = desfocado, 1 = nítido) o fotograma conta como desfocado ou tremido. Afinado a 22/12/2026 com
/// fotogramas de vídeos de unhas de licença livre, avaliados a olho sem ver o número. Prefere falhar um a acusar um bom.
pub const NITIDEZ_MINIMA: f32 = 0.21;
/// Um desfoque mais curto do que isto é uma mão a passar, não um problema.
const DESFOQUE_MINIMO_MS: i64 = 600;
/// Luz média (0–255) abaixo da qual a imagem é preta, com quase nada a sobressair.
const PRETO_MEDIO: f32 = 20.0;
const PRETO_MINIMO_MS: i64 = 300;

/// Uma medida a cada 0,2 s.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Amostra {
    pub ms: i64,
    /// 0 desfocado, 1 nítido; `None` se a imagem é lisa e não dá para dizer.
    pub nitidez: Option<f32>,
    pub preto: bool,
}

#[derive(Debug, Clone, Default)]
pub struct Medidas {
    pub duracao_ms: i64,
    /// Onde a imagem corta (o primeiro fotograma do plano novo).
    pub cortes_ms: Vec<i64>,
    pub amostras: Vec<Amostra>,
    /// Quanto a imagem muda de um fotograma para o seguinte (0–255), por fotograma.
    pub mudanca: Vec<f32>,
    /// A imagem reduzida a uns 16×9 pontos, uma por amostra: serve para comparar o que se vê em dois momentos.
    pub quadros: Vec<Vec<f32>>,
}

fn ms_do_fotograma(n: usize) -> i64 {
    (n * 1000 / FPS) as i64
}

/// Nitidez de um quadrado numa direcção (o meio das arestas que lá há), ou `None` se quase não tem arestas.
/// `passo` anda ao longo da linha; `outro` muda de linha; `resto` são os pontos que há na linha a partir do quadrado.
fn quadrado(img: &[u8], base: usize, passo: usize, outro: usize, resto: usize) -> Option<f32> {
    const NIVEIS: usize = 100;
    let mut conta = [0u32; NIVEIS + 1];
    let mut n = 0u32;
    let ate = QUADRADO.min((resto + 1).saturating_sub(2 * RAIO));
    for l in 0..QUADRADO {
        let linha = base + l * outro;
        for k in 0..ate {
            let (mut min, mut max, mut salto) = (u8::MAX, 0u8, 0u8);
            let mut antes = img[linha + k * passo];
            for j in 0..2 * RAIO {
                let v = img[linha + (k + j) * passo];
                min = min.min(v);
                max = max.max(v);
                salto = salto.max(v.abs_diff(antes));
                antes = v;
            }
            if max - min > ARESTA_MINIMA {
                conta[usize::from(salto) * NIVEIS / usize::from(max - min)] += 1;
                n += 1;
            }
        }
    }
    if n <= QUADRADO as u32 {
        return None;
    }
    let mut ate_aqui = 0;
    conta.iter().position(|c| {
        ate_aqui += c;
        ate_aqui * 2 >= n
    }).map(|i| i as f32 / NIVEIS as f32)
}

/// 0 desfocado, 1 nítido. Contam as duas direcções e vale a pior: uma câmara a andar de lado só estraga uma.
pub fn nitidez(img: &[u8], larg: usize, alt: usize) -> Option<f32> {
    let por_direcao = |deitado: bool| -> Option<f32> {
        let mut v: Vec<f32> = Vec::new();
        for y in (0..=alt - QUADRADO).step_by(QUADRADO) {
            for x in (0..=larg - QUADRADO).step_by(QUADRADO) {
                let base = y * larg + x;
                v.extend(if deitado { quadrado(img, base, 1, larg, larg - x) } else { quadrado(img, base, larg, 1, alt - y) });
            }
        }
        if v.len() < 3 {
            return None;
        }
        v.sort_by(f32::total_cmp);
        Some(v[(v.len() - 1) * 3 / 5])
    };
    match (por_direcao(true), por_direcao(false)) {
        (Some(a), Some(b)) => Some(a.min(b)),
        (a, b) => a.or(b),
    }
}

/// Sem uma única aresta mas com zonas claras e escuras: não é um fundo liso, é tudo desfocado.
fn sem_arestas(mini: &[f32]) -> Option<f32> {
    let mut m = mini.to_vec();
    m.sort_by(f32::total_cmp);
    (m[m.len() * 19 / 20] - m[m.len() / 20] > 60.0).then_some(0.0)
}

fn miniatura(img: &[u8], larg: usize, alt: usize) -> Vec<f32> {
    let mut m = Vec::with_capacity((larg / MINI) * (alt / MINI));
    for y in 0..alt / MINI {
        for x in 0..larg / MINI {
            let soma: u32 = (0..MINI).map(|l| img[(y * MINI + l) * larg + x * MINI..][..MINI].iter().map(|&p| u32::from(p)).sum::<u32>()).sum();
            m.push(soma as f32 / (MINI * MINI) as f32);
        }
    }
    m
}

/// A miniatura em quadrados de 5×5.
fn reduzir(mini: &[f32], larg: usize, alt: usize) -> Vec<f32> {
    let lado = 5;
    let mut v = Vec::with_capacity((larg / lado) * (alt / lado));
    for y in (0..alt / lado * lado).step_by(lado) {
        for x in (0..larg / lado * lado).step_by(lado) {
            v.push((0..lado).map(|k| mini[(y + k) * larg + x..][..lado].iter().sum::<f32>()).sum::<f32>() / (lado * lado) as f32);
        }
    }
    v
}

/// Menos do que isto de um fotograma para o seguinte não é um corte.
pub(super) const SALTO: f32 = 12.0;

/// Cortes: um salto grande de um fotograma para o outro, muito acima do que a imagem mudava à volta (uma câmara que
/// anda depressa muda muito em todos).
pub fn cortes(mudanca: &[f32]) -> Vec<usize> {
    const VEZES: f32 = 3.0;
    let mut v: Vec<usize> = Vec::new();
    for (i, &d) in mudanca.iter().enumerate().skip(1) {
        if d < SALTO {
            continue;
        }
        let (a, b) = (i.saturating_sub(6).max(1), (i + 7).min(mudanca.len()));
        let mut vizinhos: Vec<f32> = (a..b).filter(|&j| j != i).map(|j| mudanca[j]).collect();
        if vizinhos.is_empty() || mudanca[a..b].iter().any(|&x| x > d) {
            continue;
        }
        vizinhos.sort_by(f32::total_cmp);
        let quase_maior = vizinhos[vizinhos.len() * 3 / 4];
        if d >= VEZES * quase_maior {
            v.push(i);
        }
    }
    v
}

/// Lê o vídeo todo e mede. `progresso` recebe 0–1; `cancelar` mata o ffmpeg.
pub fn medir(video: &Path, duracao_ms: i64, cancelar: &AtomicBool, progresso: &dyn Fn(f64)) -> Result<Medidas, String> {
    let (larg, alt) = medidas_do_video(video)?;
    let f = f64::from(LADO) / f64::from(larg.max(alt));
    let par = |x: u32| (((f64::from(x) * f) as usize) / MINI * MINI).max(QUADRADO);
    let (l, a) = (par(larg), par(alt));
    let mut filho = ferramentas::comando("ffmpeg")
        .args(["-v", "error", "-nostdin", "-i"])
        .arg(video)
        .args(["-map", "0:v:0", "-an", "-vf", &format!("fps={FPS},scale={l}:{a}:flags=area,format=gray"), "-f", "rawvideo", "pipe:1"])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    let mut erros = filho.stderr.take().unwrap();
    let leitor = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = erros.read_to_string(&mut s);
        s
    });
    let mut saida = std::io::BufReader::with_capacity(l * a * 4, filho.stdout.take().unwrap());
    let mut img = vec![0u8; l * a];
    let (mut antes, mut mudanca, mut amostras, mut quadros) = (Vec::<f32>::new(), Vec::new(), Vec::new(), Vec::new());
    let mut n = 0usize;
    while saida.read_exact(&mut img).is_ok() {
        if cancelar.load(Ordering::Relaxed) {
            let _ = filho.kill();
            let _ = filho.wait();
            return Err(CANCELADO.into());
        }
        let m = miniatura(&img, l, a);
        mudanca.push(if antes.is_empty() { 0.0 } else { m.iter().zip(&antes).map(|(x, y)| (x - y).abs()).sum::<f32>() / m.len() as f32 });
        if n % PASSO == 0 {
            let media = m.iter().sum::<f32>() / m.len() as f32;
            // Preto a sério: também não há um canto claro (um plano de fundo preto com uma mão não é preto).
            let claros = m.iter().filter(|&&x| x > 40.0).count();
            let preto = media < PRETO_MEDIO && claros * 100 < m.len();
            amostras.push(Amostra { ms: ms_do_fotograma(n), nitidez: if preto { None } else { nitidez(&img, l, a).or_else(|| sem_arestas(&m)) }, preto });
            quadros.push(reduzir(&m, l / MINI, a / MINI));
            if n % (PASSO * 10) == 0 && duracao_ms > 0 {
                progresso((ms_do_fotograma(n) as f64 / duracao_ms as f64).min(1.0));
            }
        }
        antes = m;
        n += 1;
    }
    let estado = filho.wait().map_err(|e| e.to_string())?;
    let erros = leitor.join().unwrap_or_default();
    if n == 0 || !estado.success() {
        return Err(format!("o ffmpeg não conseguiu ler a imagem: {}", erros.lines().last().unwrap_or("sem fotogramas")));
    }
    let fim = if duracao_ms > 0 { duracao_ms } else { ms_do_fotograma(n) };
    Ok(Medidas { duracao_ms: fim, cortes_ms: cortes(&mudanca).into_iter().map(ms_do_fotograma).filter(|&c| c < fim).collect(), amostras, mudanca, quadros })
}

pub const CANCELADO: &str = "cancelado";

/// Largura e altura como se vêem (a rotação do ficheiro já contada, como o ffmpeg entrega).
pub(super) fn medidas_do_video(video: &Path) -> Result<(u32, u32), String> {
    let m = crate::corte::sondar::sondar(video)?;
    match (m.largura, m.altura) {
        (Some(l), Some(a)) if l > 0 && a > 0 => Ok(if m.rotacao.rem_euclid(180) == 90 { (a, l) } else { (l, a) }),
        _ => Err("o vídeo não tem imagem".into()),
    }
}

/// Junta amostras seguidas que obedecem a `e` em trechos. Uma amostra solta pelo meio não parte o trecho.
fn trechos(m: &Medidas, minimo_ms: i64, e: impl Fn(&Amostra) -> Option<bool>) -> Vec<Trecho> {
    let passo = ms_do_fotograma(PASSO);
    let mut v: Vec<Trecho> = Vec::new();
    let mut falhas = 0;
    let mut aberto = false;
    for a in &m.amostras {
        let corta = m.cortes_ms.iter().any(|&c| c > a.ms - passo && c <= a.ms);
        if corta {
            aberto = false;
        }
        match e(a) {
            Some(true) => {
                falhas = 0;
                match v.last_mut() {
                    Some(t) if aberto => t.fim_ms = a.ms + passo,
                    _ => v.push(Trecho { inicio_ms: a.ms, fim_ms: a.ms + passo }),
                }
                aberto = true;
            }
            // Sem pormenor para dizer: não abre nem fecha.
            None => {}
            Some(false) => {
                falhas += 1;
                if falhas > 1 {
                    aberto = false;
                }
            }
        }
    }
    v.iter_mut().for_each(|t| t.fim_ms = t.fim_ms.min(m.duracao_ms));
    v.retain(|t| t.fim_ms - t.inicio_ms >= minimo_ms);
    v
}

pub fn desfocados(m: &Medidas) -> Vec<Trecho> {
    trechos(m, DESFOQUE_MINIMO_MS, |a| a.nitidez.map(|x| x < NITIDEZ_MINIMA))
}

/// Arranque e fim de cada take em que a câmara ainda não acertou: bem menos nítido do que o resto do mesmo take, sem chegar a
/// contar como desfocado. Só nas pontas: a meio, menos nitidez é muitas vezes um gesto.
pub fn a_acertar(m: &Medidas) -> Vec<Trecho> {
    const PARTE: f32 = 0.6;
    const MINIMO_MS: i64 = 400;
    const MAXIMO_MS: i64 = 4000;
    let mut marcas = vec![0];
    marcas.extend(&m.cortes_ms);
    marcas.push(m.duracao_ms);
    let mut v = Vec::new();
    for par in marcas.windows(2) {
        let (i, f) = (par[0], par[1]);
        let mut n: Vec<(i64, f32)> = m.amostras.iter().filter(|a| a.ms >= i && a.ms < f).filter_map(|a| Some((a.ms, a.nitidez?))).collect();
        let mut soltas: Vec<f32> = n.iter().map(|x| x.1).collect();
        soltas.sort_by(f32::total_cmp);
        let Some(&bom) = soltas.get(soltas.len() * 3 / 4).filter(|&&x| x >= NITIDEZ_MINIMA) else { continue };
        let mut serve = |t: Trecho| {
            if (MINIMO_MS..=MAXIMO_MS).contains(&(t.fim_ms - t.inicio_ms)) {
                v.push(t);
            }
        };
        if let Some(x) = n.iter().find(|x| x.1 >= PARTE * bom) {
            serve(Trecho { inicio_ms: i, fim_ms: x.0 });
        }
        n.reverse();
        if let Some(x) = n.iter().find(|x| x.1 >= PARTE * bom) {
            serve(Trecho { inicio_ms: x.0 + ms_do_fotograma(PASSO), fim_ms: f });
        }
    }
    v
}

pub fn pretos(m: &Medidas) -> Vec<Trecho> {
    trechos(m, PRETO_MINIMO_MS, |a| Some(a.preto))
}

#[cfg(test)]
mod testes {
    use super::*;

    /// 2 s nítidos, 2 s desfocados, corte para outra imagem 2 s, preto 1 s.
    #[test]
    fn encontra_o_corte_o_desfoque_e_o_preto() {
        let pasta = std::env::temp_dir().join(format!("hn-medir-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let v = pasta.join("v.mkv");
        let ok = std::process::Command::new("ffmpeg")
            .args(["-v", "error", "-f", "lavfi", "-i", "mandelbrot=s=1280x720:r=25:end_scale=0.2", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=25"])
            .args(["-f", "lavfi", "-i", "color=black:s=1280x720:r=25", "-filter_complex"])
            .arg("[0]trim=start=4:duration=4,setpts=PTS-STARTPTS,gblur=sigma=12:enable='gte(t,2)',format=yuv420p,setsar=1[a];[1]trim=duration=2,format=yuv420p,setsar=1[b];[2]trim=duration=1,format=yuv420p,setsar=1[c];[a][b][c]concat=n=3")
            .args(["-c:v", "ffv1"])
            .arg(&v)
            .status();
        if !matches!(ok, Ok(s) if s.success()) {
            eprintln!("ffmpeg indisponível: teste ignorado");
            return;
        }
        let m = medir(&v, 7000, &AtomicBool::new(false), &|_| {}).unwrap();
        assert!(m.cortes_ms.contains(&4000) && m.cortes_ms.contains(&6000), "{:?}", m.cortes_ms);
        let d = desfocados(&m);
        assert_eq!(d.len(), 1, "{d:?}");
        assert!((d[0].inicio_ms - 2000).abs() <= 200 && (d[0].fim_ms - 4000).abs() <= 200, "{d:?}");
        assert_eq!(pretos(&m), vec![Trecho { inicio_ms: 6000, fim_ms: 7000 }]);
        // Parar a meio pára mesmo.
        assert_eq!(medir(&v, 7000, &AtomicBool::new(true), &|_| {}).unwrap_err(), CANCELADO);
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Para afinar com um vídeo a sério, fora do git: `HN_VIDEO=<ficheiro> cargo test --lib mede_um_video -- --ignored --nocapture`.
    #[test]
    #[ignore = "precisa de um vídeo em HN_VIDEO"]
    fn mede_um_video() {
        let v = std::env::var("HN_VIDEO").expect("HN_VIDEO");
        let t = std::time::Instant::now();
        let dur = crate::corte::sondar::sondar(Path::new(&v)).unwrap().duracao_ms;
        let m = medir(Path::new(&v), dur, &AtomicBool::new(false), &|_| {}).unwrap();
        println!("DEMOROU {} ms para {dur} ms", t.elapsed().as_millis());
        println!("CORTES {:?}", m.cortes_ms);
        println!("PRETOS {:?}", pretos(&m).iter().map(|t| (t.inicio_ms, t.fim_ms)).collect::<Vec<_>>());
        println!("DESFOCADOS {:?}", desfocados(&m).iter().map(|t| (t.inicio_ms, t.fim_ms)).collect::<Vec<_>>());
        for a in &m.amostras {
            println!("A {} {:.3} {}", a.ms, a.nitidez.unwrap_or(-1.0), a.preto);
        }
        for (i, d) in m.mudanca.iter().enumerate() {
            println!("M {} {d:.2}", ms_do_fotograma(i));
        }
    }
}
