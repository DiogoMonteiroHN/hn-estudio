//! Estabilizar um plano filmado à mão, no computador e com código nosso (o vid.stab é GPL e não vem no nosso ffmpeg).
//!
//! 1. **Medir** (`medir`, uma vez, fica no projecto): em cada fotograma da cópia leve segue-se uma grelha de pontos para o
//!    seguinte e procura-se o movimento em que a maior parte concorda, espalhada pelo quadro: é o da câmara. As mãos a
//!    mexer concordam entre elas mas não enchem o quadro; e se um bom bocado está quieto, a câmara está quieta.
//! 2. **Alisar** (`Estavel`, ao desenhar): o caminho da câmara sem o tremor. O que falta entre os dois corrige-se, com a
//!    imagem ampliada o bastante para nunca se ver a borda. Onde não chega, corrige-se menos, sem saltos.
//!
//! O desfoque que o tremor deixou em cada fotograma não se tira, nem a ondulação do sensor.

use std::io::{BufRead, BufReader, Read};
use std::path::Path;
use std::process::Stdio;

use super::seguir::{piramide, seguir_ponto, Cinza};
use crate::corte::{exportar::FOLGA_DO_INSTANTE_MS, ferramentas, pesado};
use crate::projecto::{Clip, Estabilizacao, Projecto};

/// Lado menor da imagem em que se mede.
const LADO: f64 = 360.0;
/// Pontos ao longo do lado menor.
const PONTOS: usize = 12;
/// Distância (píxeis da imagem pequena) até à qual um ponto concorda com o movimento, e abaixo da qual está quieto.
const CONCORDA: f32 = 0.7;
const QUIETO: f32 = 0.15;
/// Mede-se também antes e depois do plano: alisa-se melhor nas pontas, e o plano pode crescer um pouco.
const MARGEM_MS: i64 = 2000;
/// Mais do que isto é uma aula em tripé, e o caminho pesava no projecto.
const MAXIMO_MS: i64 = 5 * 60 * 1000;
/// O que é tremor e o que é a câmara a andar: abaixo deste tempo, é tremor.
const TREMOR_MS: f64 = 300.0;
/// Fracção de fotogramas em que não se percebeu a câmara, a partir da qual não se confia.
const DEMASIADAS_FALHAS: f64 = 0.35;
/// Passo entre dois fotogramas (parte da largura) a partir do qual, fora do plano, já se estava a mudar a câmara de sítio.
const A_MUDAR_DE_SITIO: f32 = 0.02;

// ── Medir ──

type Par = ((f32, f32), (f32, f32));

/// O movimento (rotação e escala em torno do centro, e desvio) que leva os primeiros pontos aos segundos.
fn ajustar<'a>(pares: impl Iterator<Item = &'a Par> + Clone) -> Option<[f32; 4]> {
    let n = pares.clone().count() as f32;
    let (mut px, mut py, mut qx, mut qy) = (0.0, 0.0, 0.0, 0.0);
    for (p, q) in pares.clone() {
        (px, py, qx, qy) = (px + p.0 / n, py + p.1 / n, qx + q.0 / n, qy + q.1 / n);
    }
    let (mut a, mut b, mut s) = (0.0, 0.0, 0.0);
    for (p, q) in pares {
        let (x, y, u, v) = (p.0 - px, p.1 - py, q.0 - qx, q.1 - qy);
        (a, b, s) = (a + x * u + y * v, b + x * v - y * u, s + x * x + y * y);
    }
    if s < 1.0 {
        return None;
    }
    let (a, b) = (a / s, b / s);
    Some([a, b, qx - a * px + b * py, qy - b * px - a * py])
}

fn erro(m: &[f32; 4], (p, q): &Par) -> f32 {
    (m[0] * p.0 - m[1] * p.1 + m[2] - q.0).hypot(m[1] * p.0 + m[0] * p.1 + m[3] - q.1)
}

/// Quanto a câmara andou (píxeis) e rodou (radianos) de um fotograma para o outro; `None` se não se percebe.
fn camara(de: &[Cinza], para: &[Cinza]) -> Option<(f32, f32, f32)> {
    let (l, a) = de[0].medidas();
    let passo = l.min(a) as f32 / PONTOS as f32;
    let (nx, ny) = ((l as f32 / passo) as usize, (a as f32 / passo) as usize);
    let (mx, my) = (l as f32 / 2.0, a as f32 / 2.0);
    let pares: Vec<Par> = (0..nx * ny)
        .filter_map(|k| {
            let p = ((k % nx) as f32 * passo + passo / 2.0, (k / nx) as f32 * passo + passo / 2.0);
            let q = seguir_ponto(de, para, p)?;
            let volta = seguir_ponto(para, de, q)?;
            // Só os que, ao voltar atrás, dão ao mesmo sítio.
            ((volta.0 - p.0).hypot(volta.1 - p.1) < 1.0).then_some(((p.0 - mx, p.1 - my), (q.0 - mx, q.1 - my)))
        })
        .collect();
    if pares.len() < 12 {
        return None;
    }
    // As duplas saem sempre as mesmas: o mesmo plano dá o mesmo resultado.
    let (mut melhor, mut quantos) = ([1.0, 0.0, 0.0, 0.0], 0);
    let mut acaso = 0x2545_f491u32;
    let mut tirar = || {
        acaso ^= acaso << 13;
        acaso ^= acaso >> 17;
        acaso ^= acaso << 5;
        acaso as usize % pares.len()
    };
    for _ in 0..80 {
        let dois = [pares[tirar()], pares[tirar()]];
        if (dois[0].0 .0 - dois[1].0 .0).hypot(dois[0].0 .1 - dois[1].0 .1) < passo * 2.5 {
            continue;
        }
        let Some(m) = ajustar(dois.iter()) else { continue };
        let n = pares.iter().filter(|p| erro(&m, p) < CONCORDA).count();
        if n > quantos {
            (melhor, quantos) = (m, n);
        }
    }
    let quietos: Vec<&Par> = pares.iter().filter(|(p, q)| (p.0 - q.0).hypot(p.1 - q.1) < QUIETO).collect();
    // Uma câmara que treme não deixa quase nada parado: com um bom bocado quieto, o que mexe é o que se está a filmar.
    if quietos.len() * 10 >= pares.len() * 3 && quietos.len() * 2 >= quantos && espalhados(quietos.iter().copied(), (l, a)) {
        return Some((0.0, 0.0, 0.0));
    }
    for _ in 0..2 {
        let m = melhor;
        melhor = ajustar(pares.iter().filter(|p| erro(&m, p) < CONCORDA))?;
    }
    let bons = pares.iter().filter(|p| erro(&melhor, p) < CONCORDA);
    if bons.clone().count() * 10 < pares.len() * 4 || !espalhados(bons, (l, a)) {
        return None;
    }
    let (dx, dy, roda) = (melhor[2], melhor[3], melhor[1].atan2(melhor[0]));
    // Um salto destes entre dois fotogramas é um corte dentro do ficheiro, não a câmara.
    (dx.abs() < l as f32 * 0.2 && dy.abs() < a as f32 * 0.2 && roda.abs() < 0.15).then_some((dx, dy, roda))
}

/// Estão em mais de metade das nove partes do quadro?
fn espalhados<'a>(pares: impl Iterator<Item = &'a Par>, (l, a): (usize, usize)) -> bool {
    let mut partes = [0; 9];
    for (p, _) in pares {
        let em = |v: f32, max: usize| (((v / max as f32 + 0.5) * 3.0) as usize).min(2);
        partes[em(p.1, a) * 3 + em(p.0, l)] += 1;
    }
    partes.iter().filter(|n| **n >= 2).count() >= 5
}

/// Mede o caminho da câmara de `de_ms` a `ate_ms` (tempos do ficheiro) mais a margem. Não decide se se estabiliza.
pub fn medir(ficheiro: &Path, medidas: (u32, u32), dura_ms: i64, de_ms: i64, ate_ms: i64, andar: &dyn Fn(f64)) -> Result<Estabilizacao, String> {
    if ate_ms - de_ms > MAXIMO_MS {
        return Err("o plano tem mais de cinco minutos: corta-o em planos mais curtos".into());
    }
    let (de, ate) = ((de_ms - MARGEM_MS).max(0), (ate_ms + MARGEM_MS).min(dura_ms.max(ate_ms)));
    let (bl, ba) = (medidas.0.max(1) as f64, medidas.1.max(1) as f64);
    let k = (LADO / bl.min(ba)).min(1.0);
    let par = |v: f64| ((v * k / 2.0).round() as usize * 2).max(16);
    let (l, a) = (par(bl), par(ba));
    let s = |ms: i64| format!("{:.3}", ms as f64 / 1000.0);
    let mut filho = ferramentas::comando("ffmpeg")
        // Os tempos de cada fotograma são os do ficheiro: a correcção de um não serve ao do lado.
        .args(["-hide_banner", "-nostats", "-nostdin", "-copyts", "-start_at_zero", "-ss", &s(de), "-to", &s(ate), "-i"])
        .arg(ficheiro)
        .args(["-map", "0:v:0", "-vf", &format!("scale={l}:{a}:flags=area:out_range=pc,format=gray,showinfo=checksum=0"), "-fps_mode", "passthrough", "-f", "rawvideo", "-"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    let erros = filho.stderr.take().unwrap();
    let tempos = std::thread::spawn(move || {
        let linhas = BufReader::new(erros).lines().map_while(Result::ok);
        linhas.filter_map(|x| x.split("pts_time:").nth(1)?.split_whitespace().next()?.parse::<f64>().ok()).map(|t| t * 1000.0).collect::<Vec<_>>()
    });
    let mut saida = filho.stdout.take().unwrap();
    let fios = std::thread::available_parallelism().map_or(4, |n| n.get()).min(8);
    // Aos bocados: guardado tudo, um plano comprido ocupava gigabytes.
    let bocado = fios * 8;
    let (mut passos, mut ultima): (Vec<Option<(f32, f32, f32)>>, Option<Vec<Cinza>>) = (vec![], None);
    let mut lidos = 0usize;
    loop {
        let mut brutas = Vec::with_capacity(bocado);
        while brutas.len() < bocado {
            let mut b = vec![0u8; l * a];
            if saida.read_exact(&mut b).is_err() {
                break;
            }
            brutas.push(b);
        }
        if brutas.is_empty() {
            break;
        }
        lidos += brutas.len();
        let mut imagens: Vec<Vec<Cinza>> = ultima.take().into_iter().collect();
        imagens.extend(em_fios(fios, &brutas, |b| piramide(l, a, b)));
        let pares: Vec<&[Vec<Cinza>]> = imagens.windows(2).collect();
        passos.extend(em_fios(fios, &pares, |p| camara(&p[0], &p[1])));
        ultima = imagens.pop();
        // Não se sabe ao certo quantos faltam: conta-se a 25 por segundo, que chega para a barra andar.
        andar((lidos as f64 / ((ate - de) as f64 / 40.0).max(1.0)).min(0.99));
    }
    drop(saida);
    let _ = filho.wait();
    let tempos = tempos.join().unwrap_or_default();
    if lidos < 5 || tempos.len() < lidos {
        return Err("não consegui ler este plano".into());
    }
    let dentro = so_o_que_serve(&passos, &tempos[..lidos], l as f32, (de_ms as f64, ate_ms as f64));
    let (mut x, mut y, mut roda) = (0.0f64, 0.0f64, 0.0f64);
    let certo = |v: f64, casas: f64| (v * casas).round() / casas;
    let mut pontos = vec![[certo(tempos[dentro.start], 100.0), 0.0, 0.0, 0.0]];
    for (p, ms) in passos[dentro.clone()].iter().zip(&tempos[dentro.start + 1..]) {
        let (dx, dy, r) = p.unwrap_or_default();
        (x, y, roda) = (x + f64::from(dx) / l as f64, y + f64::from(dy) / l as f64, roda + f64::from(r).to_degrees());
        pontos.push([certo(*ms, 100.0), certo(x, 1e6), certo(y, 1e6), certo(roda, 1e4)]);
    }
    let do_plano: Vec<_> = passos.iter().zip(&tempos[1..]).filter(|(_, t)| **t > de_ms as f64 && **t < ate_ms as f64).map(|(p, _)| p.is_none()).collect();
    let falhas = do_plano.iter().filter(|f| **f).count() as f64 / do_plano.len().max(1) as f64;
    let tremor = tremor(&pontos, de_ms, ate_ms);
    let qualidade = if falhas > DEMASIADAS_FALHAS { "fraca" } else { "boa" };
    Ok(Estabilizacao { pontos, tremor: certo(tremor, 1e3), qualidade: qualidade.into(), ..Default::default() })
}

/// Que passos ficam (`passos[i]` vai do fotograma `i` ao seguinte): os do plano, e à volta dele só enquanto a câmara está no sítio.
/// Antes e depois de um plano bom é quando se enquadra e se pega na câmara. Contado, isso dava o plano por mal medido, e ele ficava a
/// tremer; e ampliava-o por causa de um movimento que nem se vê.
fn so_o_que_serve(passos: &[Option<(f32, f32, f32)>], tempos: &[f64], largura: f32, (de, ate): (f64, f64)) -> std::ops::Range<usize> {
    let quieta = |p: &Option<(f32, f32, f32)>| p.is_some_and(|(x, y, r)| x.hypot(y) < largura * A_MUDAR_DE_SITIO && r.abs() < 0.03);
    // O fotograma que se vê no princípio do plano é o último que já passou.
    let a = tempos.partition_point(|t| *t <= de).saturating_sub(1).min(passos.len());
    let z = tempos.partition_point(|t| *t < ate).saturating_sub(1).clamp(a, passos.len());
    let antes = passos[..a].iter().rev().take_while(|p| quieta(p)).count();
    let depois = passos[z..].iter().take_while(|p| quieta(p)).count();
    a - antes..z + depois
}

/// O mesmo a cada um, repartido pelos fios e pela ordem em que vinham.
fn em_fios<T: Sync, R: Send>(fios: usize, v: &[T], f: impl Fn(&T) -> R + Sync) -> Vec<R> {
    std::thread::scope(|s| {
        let partes: Vec<_> = v.chunks(v.len().div_ceil(fios).max(1)).map(|p| s.spawn(|| p.iter().map(&f).collect::<Vec<_>>())).collect();
        partes.into_iter().flat_map(|p| p.join().unwrap()).collect()
    })
}

/// Quanto a imagem treme, em % da largura do bruto (valor eficaz), dentro do plano.
fn tremor(pontos: &[[f64; 4]], de_ms: i64, ate_ms: i64) -> f64 {
    let liso = alisar(pontos, TREMOR_MS);
    let v: Vec<f64> = pontos.iter().zip(&liso).filter(|(p, _)| p[0] >= de_ms as f64 && p[0] < ate_ms as f64)
        // Rodar um grau mexe a borda 0,9 % da largura; conta metade, que é o que mexe a meio caminho dela.
        .map(|(p, z)| (p[1] - z[0]).powi(2) + (p[2] - z[1]).powi(2) + ((p[3] - z[2]).to_radians() * 0.25).powi(2)).collect();
    (v.iter().sum::<f64>() / v.len().max(1) as f64).sqrt() * 100.0
}

// ── Alisar ──

/// O caminho sem o que é mais rápido do que `sigma_ms`: em cada instante, a recta que melhor passa pelos pontos à volta. Com uma
/// média, um plano que acaba a meio de um movimento ficava para trás na ponta.
fn alisar(p: &[[f64; 4]], sigma_ms: f64) -> Vec<[f64; 3]> {
    let mut de = 0;
    p.iter()
        .map(|c| {
            while c[0] - p[de][0] > 2.5 * sigma_ms {
                de += 1;
            }
            let (mut s, mut st, mut stt) = (0.0, 0.0, 0.0);
            let (mut sy, mut sty) = ([0.0; 3], [0.0; 3]);
            for q in p[de..].iter().take_while(|q| q[0] - c[0] <= 2.5 * sigma_ms) {
                let t = (q[0] - c[0]) / sigma_ms;
                let w = (-t * t / 2.0).exp();
                (s, st, stt) = (s + w, st + w * t, stt + w * t * t);
                for k in 0..3 {
                    sy[k] += w * q[k + 1];
                    sty[k] += w * t * q[k + 1];
                }
            }
            let det = s * stt - st * st;
            std::array::from_fn(|k| if det > 1e-9 { (stt * sy[k] - st * sty[k]) / det } else { c[k + 1] })
        })
        .collect()
}

/// A correcção de cada fotograma do bruto, pronta a desenhar.
pub struct Estavel {
    /// Instante no bruto, rotação (radianos) e desvio (píxeis do vídeo, já ampliado).
    passos: Vec<(f64, f64, (f64, f64))>,
    /// Quanto se amplia o plano inteiro para nunca se ver a borda.
    pub escala: f64,
}

/// Quanto é preciso ampliar para tapar o quadro com esta rotação e este desvio (antes de ampliar).
fn precisa((w, h): (f64, f64), roda: f64, (x, y): (f64, f64)) -> f64 {
    let (s, c) = roda.sin_cos();
    let (dx, dy) = ((c * x + s * y).abs() / (w / 2.0), (c * y - s * x).abs() / (h / 2.0));
    let (s, c) = (s.abs(), c.abs());
    ((c + h / w * s) / (1.0 - dx.min(0.9))).max((c + w / h * s) / (1.0 - dy.min(0.9)))
}

impl Estavel {
    /// `quadro`: as medidas do vídeo; `largura`: a do bruto depois de encher o quadro.
    pub fn nova(e: &Estabilizacao, quadro: (f64, f64), largura: f64) -> Option<Self> {
        if !e.faz_alguma_coisa() {
            return None;
        }
        let f = e.forca / 100.0;
        let maximo = 1.04 + 0.16 * f;
        let liso = alisar(&e.pontos, 1800.0 * f.powf(1.3));
        let mut quer: Vec<(f64, f64, (f64, f64))> =
            e.pontos.iter().zip(&liso).map(|(p, z)| (p[0], (z[2] - p[3]).to_radians(), ((z[0] - p[1]) * largura, (z[1] - p[2]) * largura))).collect();
        // Rodar gasta muito mais contas na exportação: abaixo disto não se vê.
        if quer.iter().all(|q| q.1.abs() < 0.0004) {
            quer.iter_mut().for_each(|q| q.1 = 0.0);
        }
        // Que parte da correcção cabe em cada instante.
        let cabe: Vec<f64> = quer
            .iter()
            .map(|&(_, r, (x, y))| {
                if precisa(quadro, r, (x, y)) <= maximo {
                    return 1.0;
                }
                let (mut a, mut z) = (0.0, 1.0);
                for _ in 0..20 {
                    let m = (a + z) / 2.0;
                    if precisa(quadro, r * m, (x * m, y * m)) <= maximo { a = m } else { z = m }
                }
                a
            })
            .collect();
        // O pior à volta, e depois a média disso: nunca passa do que cabe, e muda devagar.
        let volta = |i: usize| {
            let t = quer[i].0;
            (quer.partition_point(|q| q.0 < t - 400.0), quer.partition_point(|q| q.0 <= t + 400.0))
        };
        let voltas: Vec<_> = (0..quer.len()).map(volta).collect();
        let pior: Vec<f64> = voltas.iter().map(|&(a, z)| cabe[a..z].iter().copied().fold(1.0, f64::min)).collect();
        let parte: Vec<f64> = voltas.iter().map(|&(a, z)| pior[a..z].iter().sum::<f64>() / (z - a) as f64).collect();
        let feitas: Vec<_> = quer.iter().zip(parte).map(|(&(t, r, (x, y)), k)| (t, r * k, (x * k, y * k))).collect();
        // Conta o caminho inteiro e não só o plano: cortado ao meio, as duas metades ficam do mesmo tamanho.
        let escala = feitas.iter().map(|q| precisa(quadro, q.1, q.2)).fold(1.0, f64::max);
        let passos = feitas.into_iter().map(|(t, r, (x, y))| (t, r, (x * escala, y * escala))).collect();
        Some(Estavel { passos, escala })
    }

    /// A do fotograma que se vê neste instante do bruto: o último que já passou, como na exportação e no visor.
    pub fn do_fotograma(&self, ms: f64) -> (f64, (f64, f64)) {
        let i = self.passos.partition_point(|p| p.0 <= ms + FOLGA_DO_INSTANTE_MS);
        let p = self.passos[i.saturating_sub(1)];
        (p.1, p.2)
    }

    /// Entre fotogramas, a direito: para o que se desenha por cima e anda com a imagem.
    pub fn entre(&self, ms: f64) -> (f64, (f64, f64)) {
        let i = self.passos.partition_point(|p| p.0 <= ms);
        match (i.checked_sub(1).map(|k| self.passos[k]), self.passos.get(i)) {
            (Some(a), Some(b)) => {
                let q = (ms - a.0) / (b.0 - a.0).max(1e-9);
                (a.1 + (b.1 - a.1) * q, (a.2 .0 + (b.2 .0 - a.2 .0) * q, a.2 .1 + (b.2 .1 - a.2 .1) * q))
            }
            (Some(p), None) => (p.1, p.2),
            (None, Some(p)) => (p.1, p.2),
            _ => (0.0, (0.0, 0.0)),
        }
    }

    /// Os instantes dos fotogramas entre dois do bruto, com um a mais de cada lado.
    pub fn instantes(&self, de: f64, ate: f64) -> impl Iterator<Item = f64> + '_ {
        let a = self.passos.partition_point(|p| p.0 < de).saturating_sub(1);
        self.passos[a..].iter().map(|p| p.0).take_while(move |t| *t <= ate + 100.0)
    }
}

/// A estabilização deste plano (já como se vê), se estiver ligada e for deste bruto.
pub fn do_plano(p: &Projecto, clip: &Clip) -> Option<Estavel> {
    let e = p.imagem.clips.iter().find(|i| i.clip_id == clip.id)?.estabilizar.as_ref().filter(|e| e.bruto_id == clip.bruto_id)?.clone().limitada();
    let ((largura, _), _) = super::realizar::encher(p, clip);
    Estavel::nova(&e, (p.destino.largura as f64, p.destino.altura as f64), largura)
}

/// Mede um plano na cópia leve do visor (faz-se se ainda não existir).
#[tauri::command]
pub async fn imagem_estabilizar(app: tauri::AppHandle, bruto: crate::projecto::Bruto, de_ms: i64, ate_ms: i64) -> Result<Estabilizacao, String> {
    let pasta = crate::corte::copias::pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let copia = crate::corte::copias::fazer(&pasta, &bruto, &|_| {})?;
        let vez = pesado::vez("Medir o tremor", &bruto.nome, pesado::Peso::Urgente, None);
        let medidas = (bruto.media.largura.unwrap_or(1080), bruto.media.altura.unwrap_or(1920));
        let e = medir(Path::new(&copia.caminho), medidas, bruto.media.duracao_ms, de_ms, ate_ms, &|f| {
            if let Some(v) = &vez {
                v.andar(f);
            }
        })?;
        Ok(Estabilizacao { bruto_id: bruto.id, ..e })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
pub(crate) mod testes {
    use super::*;
    use crate::projecto::{novo, Bruto, ImagemDoClip, Media, Original};
    use std::process::Command;

    const L: usize = 360;
    const A: usize = 640;

    fn manchas(x: f64, y: f64) -> f64 {
        128.0 + 35.0 * (x * 0.31).sin() * (y * 0.23).cos() + 30.0 * (x * 0.11 + y * 0.17).sin() + 25.0 * (y * 0.41 - x * 0.07).cos()
    }

    /// O caminho verdadeiro: onde vai parar, no fotograma, um ponto da cena (a contar do centro). `anda`: a câmara também desliza.
    pub(crate) fn verdade(t: f64, treme: f64, anda: f64) -> (f64, f64, f64) {
        let s = |f: f64, fase: f64| (t * f * std::f64::consts::TAU + fase).sin();
        (treme * (4.0 * s(2.3, 0.3) + 2.0 * s(5.1, 1.0)) + anda * t, treme * (5.0 * s(1.9, 2.0) + 1.5 * s(6.3, 0.0)), treme * 0.008 * s(2.7, 0.7))
    }

    /// 4 s a 30: a cena com a câmara a mexer, e por cima duas «mãos» grandes a mexer noutro sentido.
    pub(crate) fn video(pasta: &Path, nome: &str, treme: f64, anda: f64) -> Option<std::path::PathBuf> {
        let mut b = Vec::with_capacity(L * A * 120);
        for i in 0..120 {
            let t = i as f64 / 30.0;
            let (dx, dy, r) = verdade(t, treme, anda);
            let (s, c) = r.sin_cos();
            let mao = (30.0 * (t * 3.0).sin(), 40.0 * (t * 2.0).cos());
            for y in 0..A {
                for x in 0..L {
                    let (u, v) = (x as f64 + 0.5 - 180.0 - dx, y as f64 + 0.5 - 320.0 - dy);
                    let (u, v) = (c * u + s * v, c * v - s * u);
                    let (mu, mv) = (u - mao.0, v - 60.0 - mao.1);
                    let dentro = (mu / 95.0).powi(2) + (mv / 150.0).powi(2) < 1.0;
                    b.push((if dentro { manchas(mu * 1.3 + 900.0, mv * 1.2) + 20.0 } else { manchas(u, v) }).clamp(0.0, 255.0) as u8);
                }
            }
        }
        let (cru, f) = (pasta.join("v.gray"), pasta.join(nome));
        std::fs::write(&cru, &b).ok()?;
        let ok = Command::new("ffmpeg").args(["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-video_size", "360x640", "-framerate", "30", "-i"]).arg(&cru).args(["-c:v", "ffv1"]).arg(&f).status().ok()?;
        ok.success().then_some(f)
    }

    fn projecto(e: Estabilizacao) -> (Projecto, Clip) {
        let mut p = novo("x", None);
        p.brutos.push(Bruto {
            id: "b".into(), nome: "b.mp4".into(), original: Original { caminho: "/b".into(), disco: None, tamanho_bytes: 0, modificado_em: None },
            comprimido: None, media: Media { duracao_ms: 4000, largura: Some(2160), altura: Some(3840), ..Default::default() }, claquete: None, ruido_da_sala: None,
        });
        p.imagem.clips.push(ImagemDoClip { clip_id: "c".into(), estabilizar: Some(Estabilizacao { bruto_id: "b".into(), ligada: true, ..e }), ..Default::default() });
        (p, serde_json::from_value(serde_json::json!({ "id": "c", "bruto_id": "b", "entrada_ms": 0, "saida_ms": 4000, "posicao_ms": 0 })).unwrap())
    }

    /// O que sobra de tremor nos pontos da cena, no vídeo já estabilizado, em % da largura; e confere que nunca se vê a borda.
    fn sobra(p: &Projecto, c: &Clip, treme: f64, anda: f64) -> f64 {
        let (w, h) = (p.destino.largura as f64, p.destino.altura as f64);
        let k = w / L as f64;
        let mapas = super::super::efeitos::correccoes(p, c, 0, 0..120).0;
        assert!(mapas.len() >= 119);
        let mut pior = 0.0f64;
        for (px, py) in [(0.0, 0.0), (-120.0, -200.0), (130.0, 180.0)] {
            let caminho: Vec<[f64; 4]> = mapas.iter().map(|m| {
                for (x, y) in [(0.0, 0.0), (w, 0.0), (0.0, h), (w, h)] {
                    let (u, v) = (m[1] * x + m[2] * y + m[3], m[4] * x + m[5] * y + m[6]);
                    assert!(u > -0.01 && v > -0.01 && u < w + 0.01 && v < h + 0.01, "vê-se a borda aos {} ms: {u} {v}", m[0]);
                }
                let (dx, dy, r) = verdade(m[0] / 1000.0, treme, anda);
                let (s, co) = r.sin_cos();
                let (x, y) = ((co * px - s * py + dx) * k + w / 2.0 - m[3], (s * px + co * py + dy) * k + h / 2.0 - m[6]);
                let det = m[1] * m[5] - m[2] * m[4];
                [m[0], (m[5] * x - m[2] * y) / det / w, (m[1] * y - m[4] * x) / det / w, 0.0]
            }).collect();
            pior = pior.max(tremor(&caminho, 0, 4000));
        }
        pior
    }

    #[test]
    fn tira_o_tremor_sem_ir_atras_das_maos_nem_mostrar_a_borda() {
        let pasta = std::env::temp_dir().join(format!("hn-estavel-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        for (treme, anda) in [(1.0, 0.0), (1.0, 12.0), (0.0, 0.0)] {
            let Some(f) = video(&pasta, "v.mkv", treme, anda) else { eprintln!("sem ffmpeg: ignorado"); return };
            let e = medir(&f, (360, 640), 4000, 0, 4000, &|_| {}).unwrap();
            assert_eq!((e.pontos.len(), e.qualidade.as_str()), (120, "boa"));
            if treme == 0.0 {
                assert!(e.tremor < 0.02, "só as mãos mexem, e mediu {}", e.tremor);
                continue;
            }
            let antes = {
                let v: Vec<[f64; 4]> = e.pontos.iter().map(|p| { let (x, y, r) = verdade(p[0] / 1000.0, treme, anda); [p[0], x / 360.0, y / 360.0, r.to_degrees()] }).collect();
                tremor(&v, 0, 4000)
            };
            assert!((e.tremor - antes).abs() < antes * 0.15, "mediu {} e era {antes}", e.tremor);
            for (forca, no_maximo) in [(35.0, 0.35), (75.0, 0.25)] {
                let (p, c) = projecto(Estabilizacao { forca, ..e.clone() });
                let z = do_plano(&p, &c).unwrap();
                let depois = sobra(&p, &c, treme, anda);
                eprintln!("anda {anda} força {forca}: tremor {antes:.3} % -> {depois:.3} %, ampliado {:.3}", z.escala);
                assert!(depois < antes * no_maximo);
                assert!(z.escala < 1.04 + 0.16 * forca / 100.0 + 0.001);
            }
        }
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// À volta de um plano bom enquadra-se e pega-se na câmara: isso não conta para o plano, nem entra no caminho dele.
    #[test]
    fn o_que_se_mexeu_antes_e_depois_do_plano_nao_o_estraga() {
        let tempos: Vec<f64> = (0..200).map(|i| i as f64 * 40.0).collect();
        let passo = |i: usize| match i {
            0..=39 => None,                      // a mão à frente da câmara
            40..=44 => Some((60.0, 0.0, 0.0)),   // a câmara a ser posta no sítio
            150..=199 => Some((0.0, 25.0, 0.0)), // a câmara a sair
            i => Some((if i % 2 == 0 { 1.0 } else { -1.0 }, 0.0, 0.0)),
        };
        let passos: Vec<_> = (0..199).map(passo).collect();
        assert_eq!(so_o_que_serve(&passos, &tempos, 360.0, (2400.0, 5600.0)), 45..150);
        // Um plano que já apanha uma falha fica inteiro à mesma; e um ao princípio do ficheiro também.
        assert_eq!(so_o_que_serve(&passos, &tempos, 360.0, (1200.0, 5600.0)), 30..150);
        assert_eq!(so_o_que_serve(&passos, &tempos, 360.0, (0.0, 1000.0)), 0..24);
    }

    /// Um solavanco que não cabe no que se pode ampliar: corrige-se o que dá, sem saltos novos.
    #[test]
    fn um_solavanco_enorme_nao_mostra_a_borda_nem_faz_saltar() {
        let pontos: Vec<[f64; 4]> = (0..120).map(|i| {
            let t = i as f64 / 30.0;
            [t * 1000.0, 0.4 * (-((t - 2.0) / 0.15).powi(2)).exp(), 0.0, 0.0]
        }).collect();
        let (p, c) = projecto(Estabilizacao { forca: 75.0, pontos: pontos.clone(), ..Default::default() });
        let e = do_plano(&p, &c).unwrap();
        assert!(e.escala <= 1.161);
        let w = p.destino.largura as f64;
        let salto = |v: Vec<f64>| v.windows(2).map(|x| (x[1] - x[0]).abs()).fold(0.0, f64::max);
        let antes = salto(pontos.iter().map(|q| q[1] * w).collect());
        let depois = salto(pontos.iter().map(|q| q[1] * w + e.do_fotograma(q[0]).1 .0 / e.escala).collect());
        assert!(depois <= antes * 1.05, "{antes} -> {depois}");
        for q in &pontos {
            let (r, d) = e.do_fotograma(q[0]);
            assert!(precisa((w, p.destino.altura as f64), r, (d.0 / e.escala, d.1 / e.escala)) <= e.escala + 1e-9);
        }
    }

    #[test]
    fn so_conta_no_bruto_em_que_se_mediu_e_se_estiver_ligada() {
        let e = Estabilizacao { forca: 50.0, pontos: (0..50).map(|i| [i as f64 * 33.0, (i % 2) as f64 * 0.01, 0.0, 0.0]).collect(), ..Default::default() };
        let (mut p, c) = projecto(e);
        assert!(do_plano(&p, &c).is_some() && p.imagem.clips[0].muda_alguma_coisa());
        p.imagem.clips[0].estabilizar.as_mut().unwrap().bruto_id = "outro".into();
        assert!(do_plano(&p, &c).is_none());
        let z = p.imagem.clips[0].estabilizar.as_mut().unwrap();
        (z.bruto_id, z.ligada) = ("b".into(), false);
        assert!(do_plano(&p, &c).is_none() && !p.imagem.clips[0].muda_alguma_coisa());
        // Um projecto de antes abre igual, e sem isto não se escreve nada a mais.
        let i: ImagemDoClip = serde_json::from_str(r#"{"clip_id":"c"}"#).unwrap();
        assert!(i.estabilizar.is_none() && !serde_json::to_string(&i).unwrap().contains("estabilizar"));
    }
}
