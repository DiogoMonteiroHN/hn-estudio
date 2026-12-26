//! Regras (docs/regras-de-edicao.md): MP4 H.264, imagens por segundo do destino (Reels: 30), AAC 48 kHz,
//! −14 LUFS. Com música, a voz fica sempre por cima (`musica.rs`: a música baixa debaixo da voz).
//!
//! Exportar a linha do tempo para o ficheiro do destino (fase 1: 1080×1920, H.264, AAC, −14 LUFS) no próprio
//! computador, com o ffmpeg que vem no instalador.
//!
//! O que entra no filtro, por clip da faixa «Vídeo 1»: cortar (trim), S-Log3 → Rec.709 (LUT gerada em `cor.rs`)
//! quando o bruto é log, encher o quadro do destino (escalar e recortar ao centro), imagens por segundo do destino.
//! Depois: juntar (concat), queimar as legendas (ASS, `legendas.rs`) e o volume: mede-se tudo
//! primeiro e aplica-se um ganho fixo com limitador de picos, para chegar a −14 LUFS e −1 dBTP (`volume_final`).
//!
//! Codificador H.264: a build LGPL não traz o libx264, por isso usa-se o primeiro que funcionar de
//! `libx264` (só em desenvolvimento), `h264_nvenc` (NVIDIA), `h264_qsv` (Intel), `h264_amf` (AMD), `h264_mf` (Windows).

use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;

use serde::{Deserialize, Serialize};

use super::blocos::{self, Bloco};
use super::{cor, ferramentas, legendas, musica, placa, receita, som, sons as soltos};
use crate::camaras; // várias câmaras
use crate::imagem; // frente «imagem»
use crate::motion; // F4
use crate::ritmo::desenho; // ritmo
use crate::projecto::{BlocoLegenda, Bruto, Clip, Projecto, TipoFaixa};

#[derive(Debug, Clone, Serialize)]
pub struct Relatorio {
    pub ficheiro: String,
    /// O que o Davi tem de saber (ex.: ficou com outro nome). `null` se correu como pedido.
    pub aviso: Option<String>,
    pub duracao_ms: i64,
    pub codificador: String,
    /// Quem fez o trabalho, para o ecrã: «gravado: placa NVIDIA; lido pela placa NVIDIA GeForce…».
    pub feito_por: String,
    /// Volume integrado medido ANTES de normalizar (LUFS). `null` também quando o som já estava feito.
    pub volume_original_lufs: Option<f64>,
    pub volume_alvo_lufs: f64,
    pub legendas: usize,
    /// Em quantas partes se fez (as da imagem e o som) e quantas foi preciso fazer agora.
    pub partes: usize,
    pub refeitas: usize,
}

/// Bruto a usar: o original se estiver acessível; senão a cópia comprimida.
fn ficheiro_do_bruto(b: &Bruto) -> Result<PathBuf, String> {
    super::arquivo::fonte(b).map(super::arquivo::Fonte::caminho)
}

pub(crate) fn clips_de_video(p: &Projecto) -> Vec<Clip> {
    let mut v: Vec<Clip> = p
        .linha_do_tempo
        .faixas
        .iter()
        .filter(|f| f.tipo == TipoFaixa::Video && !f.mudo)
        .take(1)
        .flat_map(|f| f.clips.clone())
        .collect();
    v.sort_by_key(|c| c.posicao_ms);
    v
}

fn seg(ms: i64) -> String {
    format!("{:.3}", ms as f64 / 1000.0)
}

/// `atempo` só aceita 0,5–2: encadeia vários para outras velocidades.
fn atempo(vel: f64) -> String {
    let mut v = vel;
    let mut partes = Vec::new();
    while v > 2.0 {
        partes.push("atempo=2.0".to_string());
        v /= 2.0;
    }
    while v < 0.5 {
        partes.push("atempo=0.5".to_string());
        v /= 0.5;
    }
    partes.push(format!("atempo={v:.6}"));
    partes.join(",")
}

/// As tabelas de cor de um clip (ajuste simples e cor profissional), ou `None` se a cor não muda.
fn cor_do_clip(p: &Projecto, c: &Clip) -> Option<imagem::tabelas::Tabelas> {
    imagem::tabelas::do_clip(c.cor_a_aplicar().as_ref(), imagem::do_clip(p, c).as_ref())
}

/// Quantas imagens do destino tem cada clip, a partir do tempo ACUMULADO (ver `grafo`).
pub(crate) fn imagens_por_clip(clips: &[Clip], fps: f64) -> Vec<usize> {
    let mut ms = 0i64;
    let n = |ms: i64| (ms as f64 / 1000.0 * fps).round();
    clips
        .iter()
        .map(|c| {
            let antes = n(ms);
            ms += c.duracao_ms();
            (n(ms) - antes).max(1.0) as usize
        })
        .collect()
}

/// Que fotograma do bruto se vê em cada imagem do vídeo. A regra é uma só, no visor (`imagemEm`, em `visorTempo.ts`) e aqui: a
/// imagem `n` do vídeo mostra o que a linha do tempo tem no instante `n / fps`, e do bruto vê-se o último fotograma que já passou.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Conta {
    pub imagens: usize,
    /// O instante da primeira imagem, em ms a contar do princípio do plano (até meia imagem para cada lado).
    pub desvio_ms: f64,
    /// Continua o que vinha de trás (um plano partido em blocos, ou por cima de um corte da fala): pode mostrar um fotograma de antes da entrada.
    pub emenda: bool,
    /// O plano muda de velocidade a meio.
    pub tempo: Option<imagem::tempo::Tempo>,
}

/// Um pedaço de um plano a começar num instante do bruto que quase nunca é um ms certo: o que falta vai no desvio, porque
/// meio ms já chega para calhar o fotograma do lado.
pub(crate) fn a_partir_de(c: &Clip, no_bruto: f64, saida_ms: i64, imagens: usize) -> (Clip, Conta) {
    let entrada_ms = no_bruto.max(0.0).floor() as i64;
    let vel = if c.velocidade > 0.0 { c.velocidade } else { 1.0 };
    (Clip { entrada_ms, saida_ms, ..c.clone() }, Conta { imagens, desvio_ms: (no_bruto.max(0.0) - entrada_ms as f64) / vel, emenda: true, tempo: None })
}

/// Folga nas contas dos instantes, igual no visor. Meio ms, e não um: a 25 e a 50 os fotogramas caem em ms certos, como os cortes,
/// e uma folga certa dava empates.
pub(crate) const FOLGA_DO_INSTANTE_MS: f64 = 0.5;

/// O instante do bruto que se vê na imagem `i` de um plano (negativa = antes dele, numa passagem). A primeira nunca é de antes da
/// entrada, que podia ser outra cena; a não ser que o plano continue a imagem do de antes.
pub(crate) fn no_bruto(c: &Clip, tempo: Option<&imagem::tempo::Tempo>, i: i64, desvio_ms: f64, fps: f64) -> f64 {
    let vel = if c.velocidade > 0.0 { c.velocidade } else { 1.0 };
    let t = i as f64 / fps * 1000.0 + desvio_ms;
    let t = if i == 0 && !c.continua() { t.max(0.0) } else { t };
    c.entrada_ms as f64 + tempo.map_or(t, |x| x.mostra(t)) * vel
}

/// `clips` como se vêem (`camaras::imagens`).
pub(crate) fn contas(p: &Projecto, clips: &[Clip], fps: f64) -> Vec<Conta> {
    let (mut ms, mut imagem) = (0i64, 0usize);
    clips
        .iter()
        .zip(imagens_por_clip(clips, fps))
        .map(|(c, imagens)| {
            let conta = Conta { imagens, desvio_ms: imagem as f64 / fps * 1000.0 - ms as f64, emenda: c.continua(), tempo: imagem::tempo::do_plano(p, c) };
            (ms, imagem) = (ms + c.duracao_ms(), imagem + imagens);
            conta
        })
        .collect()
}

/// Os clips com a saída no que se lê do bruto: um plano acelerado passa da dele.
fn ate_ao_fim(p: &Projecto, clips: &[Clip]) -> Vec<Clip> {
    clips.iter().map(|c| Clip { saida_ms: c.saida_ms.max(imagem::tempo::saida(p, c).ceil() as i64), ..c.clone() }).collect()
}

/// Em que entrada do ffmpeg está cada clip, e a que instante do bruto (ms) corresponde o zero dessa entrada.
type Onde<'a> = &'a dyn Fn(usize) -> (usize, i64);

/// O vídeo dos clips, juntos, até `[vc]`, com as imagens de cada um (`contas`). `rgb` = sai em `gbrp` para o motor da imagem, em
/// vez de `yuv420p`. `desde` = imagens que já ficaram para trás (0, a não ser num bloco).
fn grafo_do_video(p: &Projecto, clips: &[Clip], contas: &[Conta], onde: Onde, rgb: bool, desde: usize) -> Vec<String> {
    let d = &p.destino;
    let fps = if d.fps > 0.0 { d.fps } else { 30.0 };
    let mut g = Vec::new();
    let mut juntar = String::new();
    for ((i, c), conta) in clips.iter().enumerate().zip(contas) {
        let (imagens, (k, zero)) = (conta.imagens, onde(i));
        let b = p.brutos.iter().find(|b| b.id == c.bruto_id).unwrap();
        let vel = if c.velocidade > 0.0 { c.velocidade } else { 1.0 };
        // Começa no fotograma que está à vista na entrada, que quase nunca começa nesse instante; e o `fps` escolhe, para cada
        // imagem, o último que já passou. Vem antes de tudo o resto: o que não se usa não se trata.
        let um = match (b.media.fps_num, b.media.fps_den) {
            (Some(n), Some(d)) if n > 0 && d > 0 => 1000.0 * d as f64 / n as f64,
            _ => 40.0,
        };
        let entrada = (c.entrada_ms - zero) as f64 + FOLGA_DO_INSTANTE_MS;
        let desde_ms = (entrada - um * if conta.emenda { 3.0 } else { 1.0 } + 0.1).max(0.0);
        let ate = c.saida_ms.max(imagem::tempo::saida(p, c).ceil() as i64) - zero;
        let quando = match &conta.tempo {
            None => format!("(PTS-{:.6}/TB)/{vel}", entrada / 1000.0),
            Some(t) => format!("st(0,(T-{:.6})/{vel});({})/TB", entrada / 1000.0, t.expressao()),
        };
        let mut f = format!(
            "[{k}:v]trim=start={:.6}:end={},setpts='{quando}-({:.6})/TB',fps={fps}:round=up:start_time=0",
            desde_ms / 1000.0, seg(ate), conta.desvio_ms / 1000.0,
        );
        // `in_range=tv` mesmo que o ficheiro venha marcado `pc`: a LUT conta os códigos do S-Log3 a partir da gama
        // legal (CV = 64 + x·876), por isso o que interessa é o código gravado e não a etiqueta.
        let log = b.media.cor.curva.as_deref() == Some("s-log3");
        if log {
            let lut = if b.media.cor.gamut.as_deref() == Some("s-gamut3") { "sgamut3.cube" } else { "sgamut3cine.cube" };
            f.push_str(&format!(",{}scale=in_color_matrix=bt709:in_range=tv,format=gbrp16le,lut3d=file={lut}:interp=tetrahedral", cor::codigos_do_log(b.media.bits)));
        }
        // Matriz explícita: sem isto o ffmpeg volta de RGB para YUV em BT.601 e o ficheiro, marcado BT.709, sai com
        // as cores desviadas (defeito 3, 22/12/2026). As Sony codificam o S-Log3 com a matriz 709; um bruto que já
        // é Rec.709 entra e sai em 709, por isso não muda.
        let cor = cor_do_clip(p, c);
        let entra = if log { "" } else { ":in_color_matrix=bt709" };
        let sai = if rgb { "" } else { ":out_color_matrix=bt709:out_range=tv" };
        let formato = if rgb { "gbrp" } else { "yuv420p" };
        let (w, h) = (d.largura, d.altura);
        let quadro = |matriz: String| format!(",scale={w}:{h}:force_original_aspect_ratio=increase:flags=lanczos{matriz}");
        // O que sobra corta-se onde o recorte do plano mandar (no visor, `motor.ts`).
        let canto = imagem::realizar::parte_vista(p, c).canto.map_or(String::new(), |(x, y)| format!(":{x}:{y}"));
        let ajustar = format!("crop={w}:{h}{canto},setsar=1");
        match cor {
            // A cor faz-se já no tamanho do vídeo final, como no visor: num bruto 4K são 4× menos píxeis.
            Some(t) => f.push_str(&format!("{},format=gbrp16le,{ajustar},{},scale=w=iw:h=ih{sai},format={formato}", quadro(entra.into()), t.filtro())),
            None => f.push_str(&format!("{},{ajustar},format={formato}", quadro(format!("{entra}{sai}")))),
        }
        f.push_str(&format!(",tpad=stop_mode=clone:stop={imagens},trim=end_frame={imagens},setpts=PTS-STARTPTS[v{i}]"));
        g.push(f);
        juntar.push_str(&format!("[v{i}]"));
    }
    let hora = if desde > 0 { format!(",setpts=(N+{desde})/{fps}/TB") } else { String::new() };
    g.push(format!("{juntar}concat=n={}:v=1:a=0{hora}[vc]", clips.len()));
    g
}

/// O mesmo, para o motor, sem ler os planos que ele vai receber em grande (`ler_grandes`): nesses entra preto, que não se usa.
/// `quais` = a posição de cada um dos `clips` na linha do tempo `todos`.
fn grafo_sem_os_grandes(p: &Projecto, clips: &[Clip], contas: &[Conta], onde: Onde, todos: &[Clip], quais: impl Iterator<Item = usize>) -> Vec<String> {
    let fps = if p.destino.fps > 0.0 { p.destino.fps } else { 30.0 };
    let mut g = grafo_do_video(p, clips, contas, onde, true, 0);
    let grandes: Vec<usize> = imagem::realizar::grandes(p, todos, &imagens_por_clip(todos, fps)).map(|x| x.1.into_iter().map(|q| q.0).collect()).unwrap_or_default();
    for (i, _) in quais.enumerate().filter(|(_, k)| grandes.contains(k)) {
        g[i] = format!("color=black:size={}x{}:rate={fps},format=gbrp,setsar=1,trim=end_frame={},setpts=PTS-STARTPTS[v{i}]", p.destino.largura, p.destino.altura, contas[i].imagens);
    }
    g
}

/// De onde vem o vídeo no grafo.
#[derive(Clone, Copy, PartialEq)]
enum Video {
    Nao,
    Clips,
    /// Já tratado pelo motor da imagem: entra em `gbrp` por esta entrada do ffmpeg.
    Motor(usize),
}

/// Grafo de filtros. `com_video = false` dá só o som (primeira passagem do volume). `entrada_do_som` diz em que entrada do
/// ffmpeg está o som de cada bruto: a do próprio bruto, a do som tratado (`som.rs`), ou nenhuma.
pub fn grafo(p: &Projecto, clips: &[Clip], entradas: &[String], entrada_do_som: &dyn Fn(&str) -> Option<usize>, com_video: bool, com_legendas: bool, camadas: &[motion::Camada], fecho_ms: i64, audio_final: &str) -> String {
    let video = if com_video { Video::Clips } else { Video::Nao };
    grafo_com(p, clips, entradas, entrada_do_som, video, com_legendas, camadas, fecho_ms, audio_final)
}

#[allow(clippy::too_many_arguments)]
fn grafo_com(p: &Projecto, clips: &[Clip], entradas: &[String], entrada_do_som: &dyn Fn(&str) -> Option<usize>, video: Video, com_legendas: bool, camadas: &[motion::Camada], fecho_ms: i64, audio_final: &str) -> String {
    let d = &p.destino;
    let fps = if d.fps > 0.0 { d.fps } else { 30.0 };
    let vistos = camaras::imagens_de(p, clips);
    let onde = |i: usize| (entradas.iter().position(|e| *e == vistos[i].bruto_id).unwrap(), 0);
    let mut g = match video {
        Video::Nao => Vec::new(),
        Video::Clips => grafo_do_video(p, &vistos, &contas(p, &vistos, fps), &onde, false, 0),
        Video::Motor(k) => vec![do_motor(k, "")],
    };
    let clips_ms: i64 = clips.iter().map(|c| c.duracao_ms()).sum();
    let calados = legendas::calados(p);
    g.extend(grafo_do_som(clips, &|i| entrada_do_som(&clips[i].bruto_id).filter(|_| !calados.contains(&clips[i].id)).map(|k| (k, 0)), fecho_ms));
    if video != Video::Nao {
        // Pela ordem de `entradas_args`: brutos, sons tratados, música e só depois os PNG.
        let tratados = entradas.iter().filter_map(|e| entrada_do_som(e)).filter(|s| *s >= entradas.len()).count();
        let primeira = entradas.len() + tratados + usize::from(musica::musica_do_projecto(p).is_some()) + usize::from(!soltos::a_tocar(p).is_empty());
        let ass = com_legendas.then_some(LEGENDAS);
        g.extend(motion::filtros(camadas, primeira, d.altura, fps, imagens_do_fecho(clips_ms, fecho_ms, fps), 0, ass));
    }
    g.push(format!("[ac]{audio_final}[aout]"));
    g.join(";")
}

/// Que parte da exportação em blocos é a imagem; o resto é medir e juntar o som.
const VIDEO_FEITO: f64 = 0.9;
const LEGENDAS: &str = "ass=filename=legendas.ass:fontsdir=fontes";

/// Os fotogramas que vêm do motor da imagem, pela entrada `k`, até `[vc]`.
fn do_motor(k: usize, hora: &str) -> String {
    format!("[{k}:v]scale=out_color_matrix=bt709:out_range=tv,format=yuv420p{hora}[vc]")
}

fn imagens_do_fecho(clips_ms: i64, fecho_ms: i64, fps: f64) -> i64 {
    let n = |ms: i64| (ms as f64 / 1000.0 * fps).round();
    (n(clips_ms + fecho_ms) - n(clips_ms)) as i64
}

/// O som dos clips, junto, até `[ac]`. `onde` dá a entrada do som de cada clip e o instante do bruto que é o zero dela;
/// `None` = sem som.
fn grafo_do_som(clips: &[Clip], onde: &dyn Fn(usize) -> Option<(usize, i64)>, fecho_ms: i64) -> Vec<String> {
    let mut g = Vec::new();
    let mut juntar_som = String::new();
    // Imagens e amostras de cada clip a partir do tempo ACUMULADO (não do clip sozinho): assim os arredondamentos
    // não se somam e, com muitos cortes, o vídeo, o som e as legendas não se desviam (defeito 2, 22/12/2026).
    let mut acumulado_ms = 0i64;
    for (i, c) in clips.iter().enumerate() {
        let t0 = acumulado_ms as f64 / 1000.0;
        acumulado_ms += c.duracao_ms();
        let t1 = acumulado_ms as f64 / 1000.0;
        let amostras = ((t1 * 48_000.0).round() - (t0 * 48_000.0).round()).max(1.0) as i64;
        let vel = if c.velocidade > 0.0 { c.velocidade } else { 1.0 };
        if let Some((s, zero)) = onde(i) {
            let (ini, fim) = (seg(c.entrada_ms - zero), seg(c.saida_ms - zero));
            let mut f = format!("[{s}:a]atrim=start={ini}:end={fim},asetpts=PTS-STARTPTS");
            if (vel - 1.0).abs() > 1e-6 {
                f.push(',');
                f.push_str(&atempo(vel));
            }
            f.push_str(&format!(
                ",aformat=sample_rates=48000:channel_layouts=stereo,apad=whole_len={amostras},atrim=end_sample={amostras},asetpts=N/SR/TB[a{i}]"
            ));
            g.push(f);
        } else {
            g.push(format!("anullsrc=r=48000:cl=stereo,atrim=end_sample={amostras},asetpts=N/SR/TB[a{i}]"));
        }
        juntar_som.push_str(&format!("[a{i}]"));
    }
    // O fecho do Motion (F4) acrescenta tempo no fim: silêncio no som, a última imagem parada no vídeo.
    let mut n_som = clips.len();
    let (t0, t1) = (acumulado_ms as f64 / 1000.0, (acumulado_ms + fecho_ms) as f64 / 1000.0);
    if fecho_ms > 0 {
        let amostras = ((t1 * 48_000.0).round() - (t0 * 48_000.0).round()) as i64;
        g.push(format!("anullsrc=r=48000:cl=stereo,atrim=end_sample={amostras},asetpts=N/SR/TB[af]"));
        juntar_som.push_str("[af]");
        n_som += 1;
    }
    // Vídeo e som juntam-se em separado: um concat conjunto alinha cada segmento pelo mais longo dos dois, e as
    // diferenças de uma fracção de imagem somavam-se a cada corte.
    // `asetnsamples`: com planos do mesmo bruto fora de ordem, o `amix` que vem a seguir (música, efeitos) dava este som por
    // acabado no primeiro corte, e a câmara calava-se (22/12/2026: com o ffmpeg 6.1 sim, com o 9.1 do instalador não).
    g.push(format!("{juntar_som}concat=n={n_som}:v=0:a=1,asetnsamples=n=1024:p=0[ac]"));
    g
}

/// Primeiro codificador H.264 que funciona neste computador (guardado para as próximas exportações).
pub fn codificador() -> &'static str {
    static ESCOLHIDO: OnceLock<&'static str> = OnceLock::new();
    ESCOLHIDO.get_or_init(|| {
        // O da placa dedicada primeiro, mesmo que o computador tenha outra.
        placa::ordenar(&CODIFICADORES).into_iter().find(|c| experimentar_codificador(c).is_ok()).unwrap_or("h264_mf")
    })
}

pub(super) const CODIFICADORES: [&str; 5] = ["libx264", "h264_nvenc", "h264_qsv", "h264_amf", "h264_mf"];

/// Grava uns fotogramas com os argumentos da exportação. O erro diz porque não deu.
pub(super) fn experimentar_codificador(c: &str) -> Result<(), String> {
    let r = ferramentas::comando("ffmpeg")
        .args(["-v", "error", "-nostdin", "-f", "lavfi", "-i", "color=c=black:s=1080x1920:r=30:d=0.2"])
        .args(args_codificador(c))
        .args(["-pix_fmt", "yuv420p", "-f", "null", "-"])
        .output()
        .map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    if r.status.success() { Ok(()) } else { Err(placa::porque_falhou(&String::from_utf8_lossy(&r.stderr))) }
}

pub(crate) fn args_codificador(c: &str) -> Vec<String> {
    let v: &[&str] = match c {
        "libx264" => &["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-profile:v", "high"],
        "h264_nvenc" => &["-c:v", "h264_nvenc", "-preset", "p6", "-rc", "vbr", "-cq", "19", "-b:v", "12M", "-maxrate", "16M", "-bufsize", "24M", "-profile:v", "high"],
        "h264_qsv" => &["-c:v", "h264_qsv", "-preset", "slow", "-global_quality", "20", "-b:v", "12M", "-maxrate", "16M"],
        "h264_amf" => &["-c:v", "h264_amf", "-quality", "quality", "-rc", "vbr_peak", "-b:v", "12M", "-maxrate", "16M"],
        _ => &["-c:v", "h264_mf", "-b:v", "12M", "-rate_control", "quality", "-quality", "90"],
    };
    let mut v: Vec<String> = v.iter().map(|s| s.to_string()).collect();
    // Só há x264 nos testes: o ffmpeg do instalador não o traz. No Windows, com AVX-512, nem sempre escreve o mesmo de imagens iguais (26/12/2026:
    // 14 vezes em 720, até com um fio só; sem AVX-512, 0 em 360), e há testes que comparam dois vídeos ao bit.
    if cfg!(test) && c == "libx264" {
        v.extend(["-x264-params", "asm=AVX2"].map(String::from));
    }
    v
}

#[derive(Deserialize)]
struct Medida {
    input_i: String,
    input_tp: String,
}

fn medida_do_loudnorm(stderr: &str) -> Option<Medida> {
    let i = stderr.rfind('{')?;
    let f = stderr[i..].find('}')? + i + 1;
    serde_json::from_str(&stderr[i..f]).ok()
}

/// O limitador trabalha um pouco abaixo do pico pedido: o AAC volta a subir os picos umas décimas.
const FOLGA_DO_PICO_DB: f64 = 0.5;

/// Ganho fixo e limitador de picos. O limitador corre a 192 kHz para apanhar os picos reais entre amostras. O ganho não
/// passa de 40 dB: acima disso só se estava a levantar o ruído de uma gravação quase muda. `sons` = as transições, que já
/// vêm ao volume final e entram entre os dois.
fn volume_final(ganho_db: f64, pico_dbtp: f64, sons: &str) -> String {
    let limite = 10f64.powf((pico_dbtp - FOLGA_DO_PICO_DB) / 20.0).clamp(0.0625, 1.0);
    format!(
        "volume={:.2}dB,{sons}aresample=192000,alimiter=limit={limite:.4}:attack=5:release=50:level=false,aresample=48000",
        ganho_db.min(40.0)
    )
}

/// Problemas que impedem exportar, em frases para o Davi (vazio = pode exportar). Verifica-se antes de gastar
/// tempo a medir o volume.
pub fn verificar(p: &Projecto) -> Vec<String> {
    let mut v = Vec::new();
    // Ordem do trabalho: primeiro o corte (que o Davi decide), depois as legendas e a exportação.
    let pendentes = p.corte.sugestoes.iter().filter(|s| s.estado == crate::projecto::EstadoSugestao::Pendente).count();
    if pendentes > 0 {
        v.push(format!(
            "Há {pendentes} sugest{} de corte por decidir: aceita ou recusa primeiro — as legendas fazem-se do corte decidido.",
            if pendentes == 1 { "ão" } else { "ões" }
        ));
    }
    let clips = clips_de_video(p);
    if clips.is_empty() {
        v.push("A linha do tempo está vazia: analisa os brutos e aceita as sugestões (ou monta a linha do tempo).".into());
    }
    let imagens = camaras::imagens(p);
    let so_som = |id: &str| camaras::de(p, id).is_some() && p.brutos.iter().any(|b| b.id == id && !camaras::tem_imagem(b));
    if imagens.iter().any(|c| so_som(&c.bruto_id)) {
        v.push("Há planos só com som: nenhuma câmara estava a gravar aí. Tira-os da linha do tempo ou acerta as câmaras.".into());
    }
    let mut vistos = std::collections::HashSet::new();
    let mut sem_cor: Vec<&str> = Vec::new();
    for c in clips.iter().chain(&imagens) {
        if !vistos.insert(c.bruto_id.clone()) {
            continue;
        }
        match p.brutos.iter().find(|b| b.id == c.bruto_id) {
            None => v.push(format!("Há um pedaço da linha do tempo de um bruto que já não está no projecto ({}).", c.bruto_id)),
            Some(b) => {
                if let Err(e) = ficheiro_do_bruto(b) {
                    v.push(format!("{}{}", e[..1].to_uppercase(), &e[1..]));
                }
                // O botão «Fazer o vídeo» pára antes de gastar, pela mesma lista (`semConversao`, em src/ecras/corte/corDosVizinhos.ts).
                match b.media.cor.curva.as_deref() {
                    _ if !imagens.iter().any(|c| c.bruto_id == b.id) => {} // só dá som
                    None => sem_cor.push(b.nome.as_str()),
                    Some(c) if CONVERTE.contains(&c) => {}
                    Some(outra) => v.push(format!(
                        "{}: o editor ainda não converte {} para Rec.709, e o vídeo sairia com as cores erradas. Se a etiqueta \
                         estiver enganada, escolhe S-Log3 ou Rec.709 na lista dos brutos.",
                        b.nome,
                        outra.to_uppercase()
                    )),
                }
            }
        }
    }
    match sem_cor[..] {
        [] => {}
        [nome] => v.push(format!("{nome}: a cor está «por saber». Escolhe S-Log3 ou Rec.709 na lista dos brutos.")),
        [nome, ..] => v.push(format!("{} brutos estão com a cor «por saber» ({nome} e outros). Escolhe S-Log3 ou Rec.709 na lista dos brutos.", sem_cor.len())),
    }
    if let Some(m) = musica::musica_do_projecto(p) {
        v.extend(musica::problemas(m));
    }
    v.extend(soltos::problemas(p));
    v.extend(motion::problemas(p, clips.iter().map(|c| c.duracao_ms()).sum())); // F4
    let d = &p.destino;
    if d.largura == 0 || d.altura == 0 || d.largura % 2 == 1 || d.altura % 2 == 1 {
        v.push(format!("O destino tem medidas inválidas ({}×{}).", d.largura, d.altura));
    }
    v
}

/// Exporta a partir do FICHEIRO do projecto (o que um computador de render faz: abre o .hnestudio e renderiza).
pub fn exportar_ficheiro(projecto: &Path, saida: &Path, pasta_tmp: &Path, fontes: Option<&Path>, cancelar: &AtomicBool, progresso: &dyn Fn(f64)) -> Result<Relatorio, String> {
    let p = crate::projecto::abrir(projecto).map_err(|e| e.to_string())?;
    exportar(&p, saida, pasta_tmp, fontes, cancelar, progresso)
}

/// O erro que `exportar` devolve quando o Davi cancela (o ecrã não o mostra como falha).
pub const CANCELADA: &str = "exportação cancelada";

/// `Reel.mp4` → `Reel.parte.mp4`: escreve-se aqui e só no fim se muda o nome.
fn caminho_parcial(saida: &Path) -> PathBuf {
    saida.with_extension("parte.mp4")
}

/// Os dois caminhos são o mesmo ficheiro? Compara os caminhos canónicos (`..`, atalhos, maiúsculas no Windows); se
/// algum não existir, compara o texto.
fn mesmo_ficheiro(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(x), Ok(y)) => x == y,
        _ if cfg!(windows) => a.to_string_lossy().replace('/', "\\").eq_ignore_ascii_case(&b.to_string_lossy().replace('/', "\\")),
        _ => a == b,
    }
}

/// Recusa gravar por cima de um bruto do projecto (o original ou a cópia comprimida).
fn recusar_se_for_bruto(p: &Projecto, saida: &Path) -> Result<(), String> {
    let e_este = |c: &Path| mesmo_ficheiro(saida, c) || mesmo_ficheiro(&caminho_parcial(saida), c);
    let e_o_som = |c: &str| e_este(Path::new(c)) || e_este(&super::sitios::do_som(c));
    for b in &p.brutos {
        // O caminho do projecto e o sítio onde está agora: o disco pode ter mudado de letra.
        let copia = b.comprimido.as_ref().and_then(|c| c.caminho.as_ref()).map(PathBuf::from);
        for c in [Some(PathBuf::from(&b.original.caminho)), Some(super::arquivo::original(b)), copia].into_iter().flatten() {
            if e_este(&c) {
                return Err(format!("esse ficheiro é o bruto {}: escolhe outro nome, para não apagar o original", b.nome));
            }
        }
    }
    // A música também: pode ter vindo de um .mp4 (mesmo em mudo, é um original do Davi).
    for m in p.linha_do_tempo.faixas.iter().filter_map(|f| f.musica.as_ref()) {
        if e_o_som(&m.caminho) {
            return Err(format!("esse ficheiro é a música «{}»: escolhe outro nome, para não a apagar", m.nome));
        }
    }
    if let Some(s) = p.sons.iter().find(|s| e_o_som(&s.caminho)) {
        return Err(format!("esse ficheiro é o som «{}»: escolhe outro nome, para não o apagar", s.nome));
    }
    Ok(())
}

/// Põe o vídeo pronto no sítio. Se o nome pedido estiver preso (o vídeo antigo aberto no leitor), guarda-o ao lado com
/// o primeiro nome livre: `Reel (2).mp4`. Se nem isso der, o parcial fica onde está — um render pronto nunca se perde.
/// Devolve o caminho final e o aviso a mostrar.
fn guardar_pronto(parcial: Parcial, saida: &Path) -> Result<(PathBuf, Option<String>), String> {
    // O `rename` troca o ficheiro que lá estiver (também no Windows).
    let Err(e) = std::fs::rename(&parcial.0, saida) else { return Ok((saida.to_path_buf(), None)) };
    let nome = saida.file_stem().unwrap_or_default().to_string_lossy().into_owned();
    let livre = (2..100).map(|n| saida.with_file_name(format!("{nome} ({n}).mp4"))).find(|c| !c.exists());
    if let Some(outro) = livre {
        if std::fs::rename(&parcial.0, &outro).is_ok() {
            let aviso = format!(
                "Não consegui substituir {} (está aberto noutro programa?). O vídeo novo ficou guardado como {}.",
                saida.display(),
                outro.display()
            );
            return Ok((outro, Some(aviso)));
        }
    }
    let onde = parcial.0.display().to_string();
    std::mem::forget(parcial); // não apagar: é o vídeo pronto
    Err(format!("o vídeo ficou pronto mas não consegui dar-lhe o nome final ({e}); está em {onde}"))
}

/// Apaga o ficheiro parcial se a exportação não chegar ao fim (erro ou cancelada).
pub(crate) struct Parcial(pub(crate) PathBuf);
impl Drop for Parcial {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

/// Corre o ffmpeg até ao fim, passando cada linha do stdout, e mata-o se `cancelar` passar a verdadeiro.
/// Devolve (correu bem, stderr).
pub(crate) fn correr(mut c: std::process::Command, cancelar: &AtomicBool, linha: &dyn Fn(&str)) -> Result<(bool, String), String> {
    c.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut filho = c.spawn().map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    let (stdout, stderr) = (filho.stdout.take().unwrap(), filho.stderr.take().unwrap());
    let erros = std::thread::spawn(move || {
        let mut b = Vec::new();
        let _ = std::io::Read::read_to_end(&mut BufReader::new(stderr), &mut b);
        String::from_utf8_lossy(&b).into_owned()
    });
    let (enviar, receber) = std::sync::mpsc::channel::<String>();
    let leitor = std::thread::spawn(move || {
        for l in BufReader::new(stdout).lines().map_while(Result::ok) {
            if enviar.send(l).is_err() {
                break;
            }
        }
    });
    // O canal fecha quando o ffmpeg fecha o stdout; até lá, olha-se para o cancelamento 10 vezes por segundo.
    loop {
        if cancelar.load(Ordering::Relaxed) {
            let _ = filho.kill();
            let _ = filho.wait();
            return Err(CANCELADA.into());
        }
        match receber.recv_timeout(std::time::Duration::from_millis(100)) {
            Ok(l) => linha(&l),
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
    let estado = filho.wait().map_err(|e| e.to_string())?;
    let _ = leitor.join();
    Ok((estado.success(), erros.join().unwrap_or_default()))
}

/// Exporta. `progresso` recebe 0–1 durante a segunda passagem; `cancelar` a verdadeiro pára o ffmpeg.
/// Escreve em `<nome>.parte.mp4` e só muda o nome no fim: uma falha não estraga o ficheiro que lá estava.
pub fn exportar(p: &Projecto, saida: &Path, pasta_tmp: &Path, fontes: Option<&Path>, cancelar: &AtomicBool, progresso: &dyn Fn(f64)) -> Result<Relatorio, String> {
    exportar_com(p, saida, pasta_tmp, &pasta_tmp.join("som"), fontes, cancelar, progresso)
}

/// As curvas que o editor sabe tratar: S-Log3 (convertido) e as que já são para ecrã.
pub(crate) const CONVERTE: [&str; 3] = ["s-log3", "rec709", "s-cinetone"];

/// Um filtro comprido vai num ficheiro: a linha de comando do Windows não passa das 32 767 letras.
pub(super) const FILTRO_COMPRIDO: usize = 20_000;
fn com_filtro(c: &mut std::process::Command, g: &str, pasta: &Path, nome: &str) -> Result<(), String> {
    if g.len() < FILTRO_COMPRIDO {
        c.args(["-filter_complex", g]);
        return Ok(());
    }
    std::fs::write(pasta.join(nome), g).map_err(|e| e.to_string())?;
    c.args(["-/filter_complex", nome]);
    Ok(())
}

/// O mesmo, com a pasta onde ficam os sons tratados (a cache das cópias: o visor já lá pôs os que se ouviram).
pub fn exportar_com(p: &Projecto, saida: &Path, pasta_tmp: &Path, sons: &Path, fontes: Option<&Path>, cancelar: &AtomicBool, progresso: &dyn Fn(f64)) -> Result<Relatorio, String> {
    exportar_assim(p, saida, pasta_tmp, sons, fontes, cancelar, progresso, true)
}

/// O projecto sem o que não se ouve: é dele que se faz o som, e é ele que dá nome ao som guardado. Assim o som não pode depender de
/// uma coisa que ficou fora do nome. As legendas ficam: é nelas que se diz que a fala de um plano era para se ouvir.
fn o_que_se_ouve(p: &Projecto) -> Projecto {
    let mut s = p.clone();
    (s.revisao, s.gravado_em, s.capa) = (0, String::new(), None);
    s.corte.sugestoes.clear();
    (s.ia.visto, s.ia.critica) = Default::default();
    s
}

/// O nome com que se guarda o som de `s` (`o_que_se_ouve`).
fn nome_do_som(s: &Projecto) -> Result<String, String> {
    let mut v = vec!["r1".to_string(), receita::programas()];
    let clips = clips_de_video(s);
    for b in s.brutos.iter().filter(|b| clips.iter().any(|c| c.bruto_id == b.id)) {
        v.push(receita::ficheiro(&ficheiro_do_bruto(b)?));
    }
    v.extend(musica::musica_do_projecto(s).map(|m| receita::ficheiro(&super::sitios::deste_som(&m.caminho, m.duracao_ms))));
    v.extend(soltos::nome_da_pista(s));
    // A cópia que sobe ao Drive vai-se escrevendo no projecto: o que conta é o ficheiro que se lê, que já lá está em cima.
    let mut s = s.clone();
    s.brutos.iter_mut().for_each(|b| b.comprimido = None);
    v.push(serde_json::to_string(&s).map_err(|e| e.to_string())?);
    Ok(format!("{SOM_GUARDADO}{}.mp4", receita::nome(&v.join("\n"))))
}

/// `em_blocos = false` faz tudo num ffmpeg só. É com isso que os testes comparam o que se junta.
#[allow(clippy::too_many_arguments)]
fn exportar_assim(p: &Projecto, saida: &Path, pasta_tmp: &Path, sons: &Path, fontes: Option<&Path>, cancelar: &AtomicBool, progresso: &dyn Fn(f64), em_blocos: bool) -> Result<Relatorio, String> {
    let problemas = verificar(p);
    if !problemas.is_empty() {
        return Err(problemas.join(" "));
    }
    recusar_se_for_bruto(p, saida)?;
    let clips = clips_de_video(p);
    // Com várias câmaras, a imagem de um plano pode vir de outro ficheiro; o som vem sempre do plano.
    let vistos = camaras::imagens(p);
    crate::camadas::garantir(p, &vistos, cancelar)?;
    let d = &p.destino;
    let clips_ms: i64 = clips.iter().map(|c| c.duracao_ms()).sum();
    // F4: o fecho do Motion acrescenta tempo; a música toca até ao fim dele.
    let (camadas, fecho_ms) = (motion::camadas(p, clips_ms), motion::fecho_ms(p));
    let duracao_ms = clips_ms + fecho_ms;

    let fps = if d.fps > 0.0 { d.fps } else { 30.0 };
    let cod = codificador();

    std::fs::create_dir_all(pasta_tmp).map_err(|e| e.to_string())?;
    // LUTs e legendas na pasta temporária (o ffmpeg corre lá dentro: nomes relativos evitam escapar caminhos do Windows).
    std::fs::write(pasta_tmp.join("sgamut3cine.cube"), cor::lut_cube(Some("s-gamut3.cine"), 33)).map_err(|e| e.to_string())?;
    std::fs::write(pasta_tmp.join("sgamut3.cube"), cor::lut_cube(Some("s-gamut3"), 33)).map_err(|e| e.to_string())?;
    for t in vistos.iter().filter_map(|c| cor_do_clip(p, c)) {
        t.gravar(pasta_tmp).map_err(|e| e.to_string())?;
    }
    let blocos = if p.legendas.blocos.is_empty() || !p.legendas.estilo.ligadas {
        legendas::blocos(&legendas::palavras_das_legendas(p).0, &p.legendas.estilo, &legendas::quebras_na_linha_do_tempo(p))
    } else {
        p.legendas.blocos.clone()
    };
    std::fs::write(pasta_tmp.join("legendas.ass"), legendas::ass(&blocos, &p.legendas.estilo, d.largura, d.altura)).map_err(|e| e.to_string())?;
    let pasta_fontes = pasta_tmp.join("fontes");
    std::fs::create_dir_all(&pasta_fontes).map_err(|e| e.to_string())?;
    if let Some(f) = fontes {
        if let Ok(lista) = std::fs::read_dir(f) {
            for e in lista.flatten() {
                let _ = std::fs::copy(e.path(), pasta_fontes.join(e.file_name()));
            }
        }
    }
    let relatorio = |ficheiro: PathBuf, aviso: Option<String>, lido: &str, medida: Option<f64>, (partes, refeitas): (usize, usize)| Relatorio {
        ficheiro: ficheiro.to_string_lossy().into_owned(),
        aviso,
        duracao_ms,
        codificador: cod.to_string(),
        feito_por: format!("gravado: {}; {lido}", placa::nome_do_codificador(cod)),
        volume_original_lufs: medida,
        volume_alvo_lufs: d.volume_lufs,
        legendas: blocos.len(),
        partes,
        refeitas,
    };
    // Todo o som se faz deste, para o nome com que se guarda valer.
    let que_se_ouve = o_que_se_ouve(p);
    // Em blocos, a imagem vai primeiro: é o que demora. Quem cancela e volta não espera por ela outra vez.
    let feito = if em_blocos {
        let partes = blocos::dividir(&vistos, fps, blocos::lado(&vistos));
        let som = nome_do_som(&que_se_ouve)?;
        let feito = VideoEmBlocos { p, clips: &vistos, passagens: imagem::transicoes::janelas(p), partes: &partes, legendas: &blocos, camadas: &camadas, fecho_ms, fps, cod, tmp: pasta_tmp }
            .fazer(&sons.join(blocos::PASTA), &som, cancelar, &|f| progresso(f * VIDEO_FEITO))?;
        if feito.pasta.join(&som).is_file() {
            let (ficheiro, aviso) = juntar(&feito, &som, saida, cancelar)?;
            progresso(1.0);
            return Ok(relatorio(ficheiro, feito.aviso(aviso), &feito.lido(), None, (partes.len() + 1, feito.refeitas)));
        }
        Some((feito, som, partes.len() + 1))
    } else {
        None
    };
    let p_da_imagem = p;
    let p = &que_se_ouve;
    // O som que se leu mal da outra vez tenta-se de novo: o disco pode já estar bom.
    receita::tentar_os_maus();
    // Entradas: um -i por bruto usado.
    let mut entradas: Vec<String> = Vec::new();
    let mut ficheiros: Vec<PathBuf> = Vec::new();
    for c in clips.iter().chain(&vistos) {
        if !entradas.contains(&c.bruto_id) {
            let b = p.brutos.iter().find(|b| b.id == c.bruto_id).ok_or("clip sem bruto")?;
            ficheiros.push(ficheiro_do_bruto(b)?);
            entradas.push(c.bruto_id.clone());
        }
    }
    // Som de cada bruto: o dele ou, com «limpar» ou «realçar» ligados, o tratado, que entra a seguir aos brutos.
    let mut tratados: Vec<PathBuf> = Vec::new();
    let mut mal_tratado = None;
    let mut onde_esta_o_som: Vec<Option<usize>> = Vec::new();
    for (k, id) in entradas.iter().enumerate() {
        let b = p.brutos.iter().find(|b| &b.id == id).ok_or("clip sem bruto")?;
        if !clips.iter().any(|c| &c.bruto_id == id) {
            onde_esta_o_som.push(None); // só dá imagem
            continue;
        }
        // Até onde se vai ouvir este bruto, com a cauda que um corte pode levar (`ritmo/desenho.rs`).
        let ate_ms = clips.iter().filter(|c| &c.bruto_id == id).map(|c| c.saida_ms).max().unwrap_or(0) + 500;
        onde_esta_o_som.push(match som::tratado_ate(sons, b, &p.som, som::voz_de(p, b), ate_ms, cancelar)? {
            Some(f) => {
                mal_tratado = mal_tratado.or_else(|| som::falta_som(&f, b, ate_ms));
                tratados.push(f);
                Some(entradas.len() + tratados.len() - 1)
            }
            None => b.media.audio.is_some().then_some(k),
        });
    }
    let com_som = |id: &str| entradas.iter().position(|e| e == id).and_then(|k| onde_esta_o_som[k]);

    let musica_da_peca = musica::musica_do_projecto(p);
    // Com equalizador, compressor ou eco na música, entra a tratada: a mesma que se ouve no visor.
    let ficheiro_da_musica = musica_da_peca.map(|m| musica::a_tocar(sons, m, &p.som.musica, cancelar)).transpose()?;
    // Efeitos e vozes soltas: uma pista só, já com cada som no sítio. É a mesma que o visor toca.
    let pista_dos_sons = soltos::pista(sons, p)?;
    let som_de = |id: &str| com_som(id).and_then(|k| ficheiros.iter().chain(&tratados).nth(k).cloned());
    let mut mal_lido = None;
    if em_blocos {
        // O som de cada bruto: o tratado, se houver, ou o dele. Sem som, cala-se. As durações são as mesmas da imagem.
        let partes = blocos::dividir(&clips, fps, blocos::BLOCO_MS);
        let inteiro = |id: &str| {
            p.brutos.iter().find(|b| b.id == id).is_some_and(|b| {
                let mp3 = b.media.audio.as_ref().and_then(|a| a.codec.as_deref()).is_none_or(|c| c == "mp3");
                !mp3 || som_de(id).is_some_and(|f| som::da_o_som_todo(&f, b.media.duracao_ms))
            })
        };
        mal_lido = som_em_blocos(&partes, &som_de, &inteiro, &legendas::calados(p), fecho_ms, pasta_tmp, cancelar)?;
        // Também o que se tratou antes, num ficheiro que está inteiro mas a que falta som.
        mal_lido = mal_lido.or(mal_tratado).or_else(|| ficheiro_da_musica.iter().chain(&pista_dos_sons).find_map(|f| receita::mal_lido(f)));
    }
    // Onde acabam os sons dos brutos, nas entradas de quem mede e mistura.
    let base = if em_blocos { 1 } else { entradas.len() + tratados.len() };
    let grafo_som = |fim: &str| match em_blocos {
        true => format!("[0:a]asetnsamples=n=1024:p=0,{fim}[aout]"),
        false => grafo(p, &clips, &entradas, &com_som, false, false, &[], fecho_ms, fim),
    };
    // `leitores`: quem lê a imagem de cada bruto (`placa`). Nas medições do som não há nenhum: a imagem não se lê.
    let entradas_args = |cmd: &mut std::process::Command, leitores: &[Option<placa::Leitor>]| {
        if em_blocos {
            cmd.args(["-f", "concat", "-i", SOM_JUNTO]);
        } else {
            for (k, f) in ficheiros.iter().chain(&tratados).enumerate() {
                cmd.args(leitores.get(k).into_iter().flatten().flat_map(|l| &l.args)).arg("-i").arg(f);
            }
        }
        // Depois, a música e a pista dos sons soltos, se houver.
        for f in ficheiro_da_musica.iter().chain(&pista_dos_sons) {
            cmd.arg("-i").arg(f);
        }
    };
    // Ambiente entre planos e sons das transições (ritmo::desenho), do tamanho do vídeo.
    let falhas = receita::Falhas::default();
    let do_ambiente = desenho::ambiente_para_exportar(p, &clips, duracao_ms, pasta_tmp, &som_de, &falhas, cancelar)?;
    // São as últimas entradas; `primeira` é a posição delas, que muda da medição para a exportação.
    let ambiente = |primeira: usize| do_ambiente.as_ref().map(|_| desenho::juntar(primeira, "ambiente")).unwrap_or_default();
    let na_medicao = base + usize::from(musica_da_peca.is_some()) + usize::from(pista_dos_sons.is_some());
    // Com música: medir a voz e a música em separado, para as misturar a partir do mesmo volume.
    let medidas_feitas = std::cell::Cell::new(0);
    let medir_tudo = |entrada: Option<&Path>, g: &str| -> Result<Option<(f64, f64)>, String> {
        if em_blocos {
            medidas_feitas.set(medidas_feitas.get() + 1);
            progresso((VIDEO_FEITO + 0.01 * medidas_feitas.get() as f64).min(0.98));
        }
        let mut c = ferramentas::comando("ffmpeg");
        c.current_dir(pasta_tmp).args(["-hide_banner", "-nostats", "-y"]);
        match entrada {
            Some(f) => {
                c.arg("-i").arg(f);
            }
            None => {
                entradas_args(&mut c, &[]);
                do_ambiente.iter().for_each(|f| {
                    c.arg("-i").arg(f);
                });
            }
        }
        com_filtro(&mut c, g, pasta_tmp, "medir.txt")?;
        c.args(["-map", "[aout]", "-f", "null", "-"]);
        let (bem, stderr) = correr(c, cancelar, &|_| {})?;
        if !bem {
            return Err(format!("a medição do volume falhou: {}", stderr.lines().rev().take(3).collect::<Vec<_>>().join(" / ")));
        }
        // Medida só até onde o disco deu, a música entrava com outro volume.
        falhas.ver(stderr.as_bytes());
        Ok(medida_do_loudnorm(&stderr).and_then(|m| Some((m.input_i.parse().ok()?, m.input_tp.parse().ok()?))))
    };
    let medir = |entrada: Option<&Path>, g: &str| medir_tudo(entrada, g).map(|m| m.map(|(i, _)| i));
    let medir_camara = |antes: &str| medir(None, &grafo_som(&format!("{}{antes}loudnorm=print_format=json", ambiente(na_medicao))));
    // A voz mede-se só onde há palavras; sem fala, a música é o som principal.
    let voz = match musica::so_a_fala(&legendas::palavras_na_linha_do_tempo(p), duracao_ms).filter(|_| musica_da_peca.is_some()) {
        Some(so_fala) => musica::e_voz(medir_camara(&so_fala)?),
        None => None,
    };
    let sons = desenho::sons_para_exportar(p, &clips, duracao_ms, pasta_tmp, musica_da_peca.map(|_| voz.is_some()), ficheiro_da_musica.as_deref(), &falhas, cancelar)?;
    let do_desenho: Vec<&PathBuf> = do_ambiente.iter().chain(&sons.ficheiro).collect();
    let transicoes = |primeira: usize| sons.ficheiro.as_ref().map(|_| format!("{}{}", sons.calar, desenho::juntar(primeira + usize::from(do_ambiente.is_some()), "transicoes"))).unwrap_or_default();
    let com_musica = match musica_da_peca {
        Some(m) => {
            // Num vídeo de publicidade a música acaba no logótipo, e não com o cartão.
            let acaba = crate::ritmo::momentos::acaba(p);
            let medidas = musica::Medidas {
                camara: match voz {
                    Some(v) => musica::SomDaCamara::Voz(v),
                    None => musica::SomDaCamara::SemFala(medir_camara("")?),
                },
                musica: medir(ficheiro_da_musica.as_deref(), &musica::grafo_da_medida(m, acaba.map_or(duracao_ms, |a| a.1)))?,
            };
            musica::antes_do_volume(m, medidas, p.som.voz_db, base, duracao_ms, acaba, &musica::curva(p, duracao_ms))
        }
        None => String::new(),
    };

    let com_musica = match &pista_dos_sons {
        Some(_) => {
            // Os sons acertam-se pelo volume do que já lá está (voz e música).
            let fundo = medir(None, &grafo_som(&format!("{}{com_musica}loudnorm=print_format=json", ambiente(na_medicao))))?;
            let k = base + usize::from(musica_da_peca.is_some());
            format!("{com_musica}{}", soltos::antes_do_volume(p, fundo, k, duracao_ms))
        }
        None => com_musica,
    };

    // Volume: ganho FIXO do princípio ao fim e um limitador para os picos. Não se usa o `loudnorm` para aplicar: com
    // fala real o pico nunca deixa o modo linear, ele passa ao dinâmico sem avisar, e as pausas (sala, música) sobem e
    // descem. Medido a 22/12/2026 com fala real: o dinâmico dava −15,3 LUFS e o ganho nas pausas variava 2 a 5 dB;
    // assim dá −14,4 LUFS e varia 0,1 dB. O limitador tira um pouco de volume, por isso mede-se outra vez e corrige-se.
    let medir_som = |fim: &str| medir_tudo(None, &grafo_som(&format!("{}{com_musica}{fim}loudnorm=print_format=json", ambiente(na_medicao))));
    let medida = medir_som("")?.filter(|(i, _)| i.is_finite());
    // As entradas do desenho de som vêm depois de todas as outras: dos PNG e dos fotogramas do motor.
    let passagens = imagem::transicoes::janelas(p);
    let com_motor = !passagens.is_empty() || vistos.iter().any(|c| imagem::do_clip(p, c).is_some_and(|i| i.precisa_do_motor()));
    let no_fim = if em_blocos { na_medicao } else { na_medicao + camadas.len() + usize::from(com_motor) };
    let audio_final = match medida {
        Some((volume, pico)) => {
            let mut ganho = d.volume_lufs - volume;
            if pico + ganho > d.pico_real_dbtp - FOLGA_DO_PICO_DB {
                for _ in 0..3 {
                    let Some((obtido, _)) = medir_som(&format!("{},", volume_final(ganho, d.pico_real_dbtp, "")))? else { break };
                    let falta = d.volume_lufs - obtido;
                    if !falta.is_finite() || falta.abs() <= 0.5 {
                        break;
                    }
                    ganho += falta;
                }
            }
            volume_final(ganho, d.pico_real_dbtp, &transicoes(no_fim))
        }
        // Silêncio total (ou medida ilegível): não mexe no volume.
        None => format!("{}anull", transicoes(no_fim)),
    };

    // 2.ª passagem: tudo.
    let medida = medida.map(|(i, _)| i);
    if let Some((mut feito, som, partes)) = feito {
        // O som passa a AAC de uma vez e fica guardado ao pé dos blocos; a imagem não se volta a codificar.
        let parcial = Parcial(caminho_parcial(&feito.pasta.join(&som)));
        let mut c = ferramentas::comando("ffmpeg");
        c.current_dir(pasta_tmp).args(["-hide_banner", "-nostats", "-v", "error", "-y"]);
        entradas_args(&mut c, &[]);
        do_desenho.iter().for_each(|f| {
            c.arg("-i").arg(f);
        });
        com_filtro(&mut c, &grafo_som(&format!("{}{com_musica}{audio_final}", ambiente(no_fim))), pasta_tmp, "juntar.filtro")?;
        c.args(["-map", "[aout]", "-c:a", "aac", "-b:a", "192k", "-ar", "48000"]).arg(&parcial.0);
        let (bem, erros) = correr(c, cancelar, &|_| {})?;
        if !bem {
            return Err(format!("não consegui juntar o som: {}", ultimas(&erros)));
        }
        let da_musica = || musica_da_peca.is_none_or(|m| som::da_o_som_todo(&super::sitios::deste_som(&m.caminho, m.duracao_ms), m.duracao_ms));
        let som = match mal_lido.or_else(|| falhas.uma()).or_else(|| receita::queixa(&som::sem_restos(&erros, da_musica))) {
            None => som,
            Some(q) => {
                feito.queixas.push(("o som".into(), q));
                format!("{SO_DESTA_VEZ}som.mp4")
            }
        };
        receita::guardar(&parcial.0, &feito.pasta.join(&som))?;
        feito.refeitas += 1;
        let (ficheiro, aviso) = juntar(&feito, &som, saida, cancelar)?;
        progresso(1.0);
        return Ok(relatorio(ficheiro, feito.aviso(aviso), &feito.lido(), medida, (partes, feito.refeitas)));
    }
    let p = p_da_imagem;
    let parcial = Parcial(caminho_parcial(saida));
    // Com acabamento ou efeitos, o vídeo passa pelo motor da imagem a meio; sem isso, faz-se tudo num ffmpeg só.
    // Os fotogramas do motor entram depois dos brutos, dos sons, da música e dos PNG.
    let entrada_do_motor = na_medicao + camadas.len();
    let video = if com_motor { Video::Motor(entrada_do_motor) } else { Video::Clips };
    let g2 = grafo_com(p, &clips, &entradas, &com_som, video, !blocos.is_empty(), &camadas, fecho_ms, &format!("{}{com_musica}{audio_final}", ambiente(no_fim)));
    let g2 = format!("{g2};[vout]{}[vfim]", cor::ETIQUETAS_709);
    let lido = placa::com_volta(&ficheiros, CANCELADA, |leitores| {
        let mut c2 = ferramentas::comando("ffmpeg");
        c2.current_dir(pasta_tmp).args(["-hide_banner", "-nostats", "-y", "-progress", "pipe:1"]);
        // Com o motor, os brutos lêem-se no outro ffmpeg; aqui só entram pelo som.
        entradas_args(&mut c2, if com_motor { &[] } else { leitores });
        motion::entradas(&mut c2, &camadas, fps); // F4: depois da música
        if com_motor {
            c2.args(["-f", "rawvideo", "-pix_fmt", "gbrp", "-video_size", &format!("{}x{}", d.largura, d.altura), "-framerate", &fps.to_string(), "-i", "pipe:0"]);
        }
        for f in &do_desenho {
            c2.arg("-i").arg(f);
        }
        com_filtro(&mut c2, &g2, pasta_tmp, "tudo.filtro")?;
        c2.args(["-map", "[vfim]", "-map", "[aout]"]);
        codificar(&mut c2, cod);
        c2.args(["-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart"]);
        c2.arg(&parcial.0);
        let ao_andar = |linha: &str| {
            if let Some(us) = linha.strip_prefix("out_time_us=").and_then(|v| v.parse::<f64>().ok()) {
                progresso((us / 1000.0 / duracao_ms.max(1) as f64).clamp(0.0, 1.0));
            }
        };
        let falha = if com_motor {
            let mut c1 = ferramentas::comando("ffmpeg");
            c1.current_dir(pasta_tmp).args(["-hide_banner", "-nostats", "-v", "error"]);
            for (f, l) in ficheiros.iter().zip(leitores) {
                c1.args(l.iter().flat_map(|l| &l.args)).arg("-i").arg(f);
            }
            let imagens = imagens_por_clip(&clips, fps);
            let onde = |i: usize| (entradas.iter().position(|e| *e == vistos[i].bruto_id).unwrap(), 0);
            para_o_motor(&mut c1, &grafo_sem_os_grandes(p, &vistos, &contas(p, &vistos, fps), &onde, &vistos, 0..vistos.len()).join(";"), pasta_tmp, "ler.filtro")?;
            let (trechos, folhas) = imagem::trechos(p, &vistos, &imagens);
            let sobras = ler_sobras(p, &passagens, 0..usize::MAX, pasta_tmp)?;
            let juntas = imagem::transicoes::com_trechos(&passagens, &vistos, &trechos);
            let motor = imagem::motor::Motor::novo(d.largura as usize, d.altura as usize, trechos, folhas).com_passagens(juntas, 0);
            let (grandes, motor) = ler_grandes(p, &vistos, fps, 0..usize::MAX, pasta_tmp, motor)?;
            imagem::ponte::correr(c1, sobras, grandes, c2, &motor, cancelar, &ao_andar).err()
        } else {
            let (bem, erros) = correr(c2, cancelar, &ao_andar)?;
            (!bem).then_some(erros)
        };
        match falha {
            None => Ok(placa::como_se_leu(leitores)),
            Some(e) if e == CANCELADA => Err(e),
            Some(e) => Err(format!("a exportação falhou ({cod}): {}", ultimas(&e))),
        }
    })?;
    let (ficheiro, aviso) = guardar_pronto(parcial, saida)?;
    progresso(1.0);
    Ok(relatorio(ficheiro, aviso, &lido, medida, (1, 1)))
}

/// Junta os blocos e o som, sem voltar a codificar nenhum, e tira o que não é para guardar.
fn juntar(feito: &Feito, som: &str, saida: &Path, cancelar: &AtomicBool) -> Result<(PathBuf, Option<String>), String> {
    let parcial = Parcial(caminho_parcial(saida));
    let mut c = ferramentas::comando("ffmpeg");
    c.current_dir(&feito.pasta).args(["-hide_banner", "-nostats", "-v", "error", "-y", "-i", som, "-f", "concat", "-i", LISTA_DO_VIDEO]);
    c.args(["-map", "1:v", "-map", "0:a", "-c", "copy", "-movflags", "+faststart"]).arg(std::path::absolute(&parcial.0).map_err(|e| e.to_string())?);
    let (bem, erros) = correr(c, cancelar, &|_| {})?;
    // Se falta um bloco a meio, o ffmpeg salta-o e diz que correu bem.
    let juntas = if bem { imagens_no_ficheiro(&parcial.0).unwrap_or(0) } else { 0 };
    if juntas < feito.imagens {
        return Err(format!("não consegui juntar o vídeo ({juntas} de {} imagens). Exporta outra vez. {}", feito.imagens, ultimas(&erros)));
    }
    let pronto = guardar_pronto(parcial, saida)?;
    if feito.comprido {
        let _ = std::fs::remove_dir_all(&feito.pasta);
    }
    for e in std::fs::read_dir(&feito.pasta).into_iter().flatten().flatten().filter(|e| e.file_name().to_string_lossy().starts_with(SO_DESTA_VEZ)) {
        let _ = std::fs::remove_file(e.path());
    }
    Ok(pronto)
}

/// Quantas imagens diz o índice de um MP4 que tem: não se lê o vídeo.
fn imagens_no_ficheiro(f: &Path) -> Option<i64> {
    let r = ferramentas::comando("ffprobe").args(["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=nb_frames", "-of", "csv=p=0"]).arg(f).output().ok()?;
    String::from_utf8_lossy(&r.stdout).trim().trim_end_matches(',').parse().ok()
}

fn ultimas(erros: &str) -> String {
    erros.lines().rev().take(4).collect::<Vec<_>>().join(" / ")
}

fn codificar(c: &mut std::process::Command, cod: &str) {
    c.args(args_codificador(cod));
    c.args(["-pix_fmt", "yuv420p", "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-color_range", "tv"]);
}

/// `passthrough`: tantos fotogramas quantos o grafo fez, sem repetir nem tirar nenhum.
fn para_o_motor(c: &mut std::process::Command, g: &str, pasta: &Path, nome: &str) -> Result<(), String> {
    com_filtro(c, g, pasta, nome)?;
    c.args(["-map", "[vc]", "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "gbrp", "pipe:1"]);
    Ok(())
}

/// Quem lê os planos com movimento de câmara com os píxeis todos do bruto, nas imagens `quais` do vídeo, e prepara o motor
/// para os receber. A imagem pequena desses planos não se lê (`grafo_sem_os_grandes`).
fn ler_grandes(p: &Projecto, clips: &[Clip], fps: f64, quais: std::ops::Range<usize>, pasta: &Path, motor: imagem::motor::Motor) -> Result<(Option<std::process::Command>, imagem::motor::Motor), String> {
    let Some((medidas, planos)) = imagem::realizar::grandes(p, clips, &imagens_por_clip(clips, fps)) else { return Ok((None, motor)) };
    let (mut partes, mut intervalos) = (Vec::new(), Vec::new());
    let contas = contas(p, clips, fps);
    for (k, r) in planos {
        let (de, ate) = (r.start.max(quais.start), r.end.min(quais.end));
        if de < ate {
            let c = &clips[k];
            let ms = |n: usize| no_bruto(c, None, (n - r.start) as i64, contas[k].desvio_ms, fps);
            let saida_ms = if ate == r.end { c.saida_ms } else { ms(ate).ceil() as i64 };
            // Do princípio do plano, com a conta dele: a primeira imagem prende-se à entrada, mas as outras não andam atrás dela. Um plano com a
            // velocidade mudada nunca se parte em blocos (`tempo::limite`), por isso é sempre aqui que se lê.
            partes.push(if de == r.start {
                (Clip { saida_ms, ..c.clone() }, Conta { imagens: ate - de, ..contas[k].clone() })
            } else {
                a_partir_de(c, ms(de), saida_ms, ate - de)
            });
            intervalos.push(de..ate);
        }
    }
    let mut grande = p.clone();
    (grande.destino.largura, grande.destino.altura) = (medidas.0 as u32, medidas.1 as u32);
    Ok((ler_a_mais(&grande, partes, pasta, "grandes.filtro")?, motor.com_grandes(medidas, intervalos)))
}

/// Quem lê o que as passagens usam a mais nas imagens `quais` do vídeo: um fotograma do outro plano por cada uma das delas.
fn ler_sobras(p: &Projecto, passagens: &[imagem::transicoes::Janela], quais: std::ops::Range<usize>, pasta: &Path) -> Result<Option<std::process::Command>, String> {
    ler_a_mais(p, imagem::transicoes::sobras(p, passagens, quais), pasta, "sobras.filtro")
}

/// Um ffmpeg que escreve estes pedaços de brutos, por ordem, no tamanho do destino de `p`.
fn ler_a_mais(p: &Projecto, partes: Vec<(Clip, Conta)>, pasta: &Path, nome: &str) -> Result<Option<std::process::Command>, String> {
    let (clips, contas): (Vec<Clip>, Vec<Conta>) = partes.into_iter().unzip();
    if clips.is_empty() {
        return Ok(None);
    }
    let (leituras, qual) = blocos::leituras(&ate_ao_fim(p, &clips));
    let ficheiro = |id: &str| p.brutos.iter().find(|x| x.id == id).and_then(|x| ficheiro_do_bruto(x).ok()).unwrap_or_default();
    let mut c = ferramentas::comando("ffmpeg");
    c.current_dir(pasta).args(["-hide_banner", "-nostats", "-v", "error"]);
    blocos::entradas(&mut c, &leituras, &ficheiro, &[]);
    let onde = |i: usize| (qual[i], leituras[qual[i]].inicio_ms);
    para_o_motor(&mut c, &grafo_do_video(p, &clips, &contas, &onde, true, 0).join(";"), pasta, nome)?;
    Ok(Some(c))
}

const SOM_JUNTO: &str = "som.lista";
const LISTA_DO_VIDEO: &str = "video.lista";
/// O som pronto, guardado ao pé dos blocos: isto e a receita dele.
pub(super) const SOM_GUARDADO: &str = "som-";
/// O que se leu mal: serve para esta exportação e apaga-se. Nunca é o nome de uma receita.
const SO_DESTA_VEZ: &str = "so-desta-vez-";

/// O som da linha do tempo, bloco a bloco e sem perdas (WAV de 24 bits; o FLAC não se deixa juntar pela lista), com o silêncio do fecho no fim.
/// Devolve a queixa do ffmpeg, se leu algum mal: o que falta sai em silêncio, com ele a dizer que correu bem.
/// `inteiro`: o ficheiro deste bruto dá o som todo (ver `som::sem_restos`).
fn som_em_blocos(partes: &[Bloco], som: &dyn Fn(&str) -> Option<PathBuf>, inteiro: &dyn Fn(&str) -> bool, calados: &std::collections::BTreeSet<String>, fecho_ms: i64, pasta: &Path, cancelar: &AtomicBool) -> Result<Option<String>, String> {
    let (mut lista, mut queixa) = (Vec::new(), None);
    for (n, b) in partes.iter().enumerate() {
        let clips = b.clips();
        // Só se lêem os que têm som.
        let ouve_se = |c: &Clip| !calados.contains(&c.id) && som(&c.bruto_id).is_some();
        let com: Vec<Clip> = clips.iter().filter(|c| ouve_se(c)).cloned().collect();
        let (leituras, qual) = blocos::leituras(&com);
        let onde = |i: usize| {
            ouve_se(&clips[i]).then_some(())?;
            let k = qual[clips[..i].iter().filter(|c| ouve_se(c)).count()];
            Some((k, leituras[k].inicio_ms))
        };
        let fecho = if n + 1 == partes.len() { fecho_ms } else { 0 };
        let mut g = grafo_do_som(&clips, &onde, fecho);
        // Com outra velocidade, os arredondamentos dos pedaços não podem mexer na duração do bloco.
        let amostras = (b.fim_ms - b.inicio_ms + fecho) * 48;
        g.push(format!("[ac]apad=whole_len={amostras},atrim=end_sample={amostras}[as]"));
        let mut c = ferramentas::comando("ffmpeg");
        c.current_dir(pasta).args(["-hide_banner", "-nostats", "-v", "error", "-y"]);
        blocos::entradas(&mut c, &leituras, &|id| som(id).unwrap_or_default(), &[]);
        com_filtro(&mut c, &g.join(";"), pasta, "som.filtro")?;
        let nome = format!("som-{n:04}.wav");
        c.args(["-map", "[as]", "-c:a", "pcm_s24le", &nome]);
        let (bem, erros) = correr(c, cancelar, &|_| {})?;
        if !bem {
            return Err(format!("não consegui juntar o som: {}", ultimas(&erros)));
        }
        queixa = queixa.or_else(|| receita::queixa(&som::sem_restos(&erros, || com.iter().all(|c| inteiro(&c.bruto_id)))));
        lista.push((nome, amostras as f64 / 48_000.0));
    }
    std::fs::write(pasta.join(SOM_JUNTO), blocos::lista(&lista)).map_err(|e| e.to_string())?;
    Ok(queixa)
}

/// A imagem do vídeo, feita e guardada bloco a bloco (ver `blocos.rs`).
struct VideoEmBlocos<'a> {
    p: &'a Projecto,
    clips: &'a [Clip],
    passagens: Vec<imagem::transicoes::Janela>,
    partes: &'a [Bloco],
    legendas: &'a [BlocoLegenda],
    camadas: &'a [motion::Camada],
    fecho_ms: i64,
    fps: f64,
    cod: &'a str,
    tmp: &'a Path,
}

/// A imagem pronta a juntar.
struct Feito {
    pasta: PathBuf,
    /// Quem leu os brutos.
    lido: String,
    refeitas: usize,
    /// Quantas tem o vídeo todo.
    imagens: i64,
    comprido: bool,
    /// O que se leu mal (os brutos, ou o som) e o que o ffmpeg disse.
    queixas: Vec<(String, String)>,
}
impl Feito {
    /// Para «Ver mais»: sem isto, uma parte que se refaz sempre não se explicava.
    fn lido(&self) -> String {
        self.queixas.iter().fold(self.lido.clone(), |t, (que, q)| format!("{t}; não guardei {que}: {q}"))
    }
    fn aviso(&self, outro: Option<String>) -> Option<String> {
        // Só quando de certeza falta imagem ou som; do resto não vale a pena assustar.
        const FALTA: [&str; 9] = ["Decoding error", "Error during demuxing", "Header missing", "Error submitting packet", "Input/output error", "partial file", "Invalid NAL unit size", "camadas de um plano", "ficou sem imagens"];
        let mau = self.queixas.iter().find(|(_, q)| FALTA.iter().any(|x| q.contains(x)));
        let mau = mau.map(|(que, _)| format!("Não consegui ler bem {que}: vê se o vídeo tem imagens paradas ou falta de som. Se tiver, vê se o disco está ligado e exporta outra vez."));
        outro.into_iter().chain(mau).reduce(|a, b| format!("{a} {b}"))
    }
}

/// O que se corre para fazer um bloco. Falta só dizer ao `gravar` em que ficheiro.
struct Montado {
    gravar: std::process::Command,
    /// Quem lê os brutos e o motor, se a imagem passar por ele.
    ler: Option<(std::process::Command, Option<std::process::Command>, Option<std::process::Command>, imagem::motor::Motor)>,
    /// O que se escreve em `legendas.ass`; vazio se não há nenhuma aqui.
    legendas: String,
}

impl VideoEmBlocos<'_> {
    /// Faz os blocos que ainda não há. `som` = o nome do som que também serve, se já estiver na pasta.
    fn fazer(&self, raiz: &Path, som: &str, cancelar: &AtomicBool, progresso: &dyn Fn(f64)) -> Result<Feito, String> {
        // Se um clip precisa do motor passam todos por ele, como num ffmpeg só: a passagem de um bloco ao outro não se nota.
        // Os efeitos contam-se pela linha do tempo inteira (as batidas, por exemplo) e só depois se cortam por bloco.
        let do_motor = self.do_motor();
        let mut servem = (0..self.partes.len()).map(|n| Ok(format!("{}.mp4", self.chave(n, do_motor.as_ref())?))).collect::<Result<Vec<_>, String>>()?;
        servem.push(som.into());
        let pasta = blocos::preparar(raiz, &self.p.id, &servem, blocos::de_antes(self.clips))?;
        let total: usize = self.partes.iter().map(Bloco::imagens).sum();
        let (mut andadas, mut lista) = (0, Vec::new());
        let mut feito = Feito { pasta, lido: "já estava feito".into(), refeitas: 0, imagens: 0, comprido: blocos::comprido(self.clips), queixas: vec![] };
        for (n, (b, mut nome)) in self.partes.iter().zip(servem).enumerate() {
            let ficheiro = feito.pasta.join(&nome);
            if !ficheiro.is_file() {
                let parcial = Parcial(caminho_parcial(&ficheiro));
                let (lido, queixa) = self.um(n, do_motor.as_ref(), &parcial.0, cancelar, &|imagens| progresso((andadas as f64 + imagens) / total as f64))?;
                feito.lido = lido;
                feito.refeitas += 1;
                if let Some(q) = queixa {
                    nome = format!("{SO_DESTA_VEZ}{n}.mp4");
                    feito.queixas.push((self.nomes_dos_brutos(n), q));
                }
                receita::guardar(&parcial.0, &feito.pasta.join(&nome))?;
            }
            andadas += b.imagens();
            progresso(andadas as f64 / total as f64);
            let imagens = b.imagens() as i64 + self.imagens_do_fecho(n);
            feito.imagens += imagens;
            lista.push((nome, imagens as f64 / self.fps));
        }
        std::fs::write(feito.pasta.join(LISTA_DO_VIDEO), blocos::lista(&lista)).map_err(|e| e.to_string())?;
        Ok(feito)
    }

    fn do_motor(&self) -> Option<Preparado> {
        let precisa = |c: &Clip| imagem::do_clip(self.p, c).is_some_and(|i| i.precisa_do_motor());
        let com_motor = !self.passagens.is_empty() || self.clips.iter().any(precisa);
        com_motor.then(|| imagem::trechos(self.p, self.clips, &imagens_por_clip(self.clips, self.fps)))
    }

    fn quais(&self, n: usize) -> std::ops::Range<usize> {
        let b = &self.partes[n];
        b.primeira_imagem..b.primeira_imagem + b.imagens()
    }

    fn e_o_ultimo(&self, n: usize) -> bool {
        n + 1 == self.partes.len()
    }

    fn imagens_do_fecho(&self, n: usize) -> i64 {
        if self.e_o_ultimo(n) { imagens_do_fecho(self.partes[n].fim_ms, self.fecho_ms, self.fps) } else { 0 }
    }

    fn nomes_dos_brutos(&self, n: usize) -> String {
        let nome = |c: Clip| self.p.brutos.iter().find(|b| b.id == c.bruto_id).map(|b| b.nome.clone());
        let nomes: std::collections::BTreeSet<String> = self.partes[n].clips().into_iter().filter_map(nome).collect();
        nomes.into_iter().collect::<Vec<_>>().join(" ou ")
    }

    /// Vê-se neste bloco? Com uma imagem de folga: o bloco corta-se por imagens, e isto conta-se em ms.
    fn aqui(&self, n: usize, inicio: i64, fim: i64) -> bool {
        let (b, folga) = (&self.partes[n], (1000.0 / self.fps) as i64 + 10);
        inicio < b.fim_ms + folga && fim > b.inicio_ms - folga
    }

    /// Os títulos que se vêem neste bloco.
    fn camadas(&self, n: usize) -> Vec<motion::Camada> {
        self.camadas
            .iter()
            .filter(|c| if c.fecho { self.e_o_ultimo(n) } else { self.aqui(n, c.inicio_ms, c.fim_ms) })
            // O que a marca pequena salta noutro bloco não muda este.
            .map(|c| motion::Camada { salta: c.salta.iter().copied().filter(|s| self.aqui(n, s.0, s.1)).collect(), ..c.clone() })
            .collect()
    }

    /// O nome de um bloco: a receita dele (`receita.rs`). Quem lê os brutos fica de fora, porque a placa só se usa se der o mesmo ao bit.
    fn chave(&self, n: usize, pelo_motor: Option<&Preparado>) -> Result<String, String> {
        let m = self.montar(n, pelo_motor, &[])?;
        let mut v = vec!["r1".to_string(), receita::programas(), receita::comando(&m.gravar, self.tmp), m.legendas];
        if let Some((ler, sobras, grandes, motor)) = &m.ler {
            v.extend([Some(ler), sobras.as_ref(), grandes.as_ref()].into_iter().flatten().map(|c| receita::comando(c, self.tmp)));
            v.push(motor.receita());
        }
        Ok(receita::nome(&v.join("\n")))
    }

    /// O que é preciso ler dos brutos para um bloco, que leitura serve a cada pedaço, e de que ficheiros.
    fn leituras(&self, n: usize) -> (Vec<blocos::Leitura>, Vec<usize>, Vec<PathBuf>) {
        let (leituras, qual) = blocos::leituras(&ate_ao_fim(self.p, &self.partes[n].clips()));
        let ficheiros = leituras.iter().map(|l| self.ficheiro(&l.bruto_id)).collect();
        (leituras, qual, ficheiros)
    }

    fn ficheiro(&self, id: &str) -> PathBuf {
        self.p.brutos.iter().find(|x| x.id == id).and_then(|x| ficheiro_do_bruto(x).ok()).unwrap_or_default()
    }

    fn montar(&self, n: usize, pelo_motor: Option<&Preparado>, leitores: &[Option<placa::Leitor>]) -> Result<Montado, String> {
        let (b, d, fps) = (&self.partes[n], &self.p.destino, self.fps);
        let clips = b.clips();
        let mut imagem = b.primeira_imagem;
        let contas: Vec<Conta> = b.pedacos.iter().map(|x| {
            // Pelo plano inteiro: a entrada de um pedaço dele está arredondada ao ms.
            let c = &self.clips[x.de];
            let comeca: i64 = self.clips[..x.de].iter().map(Clip::duracao_ms).sum();
            let vel = if c.velocidade > 0.0 { c.velocidade } else { 1.0 };
            let desvio_ms = imagem as f64 / fps * 1000.0 - comeca as f64 - (x.clip.entrada_ms - c.entrada_ms) as f64 / vel;
            let conta = Conta { imagens: x.imagens, desvio_ms, emenda: x.desde > 0 || c.continua(), tempo: imagem::tempo::do_plano(self.p, c) };
            imagem += x.imagens;
            conta
        }).collect();
        let (leituras, qual, _) = self.leituras(n);
        let onde = |i: usize| (qual[i], leituras[qual[i]].inicio_ms);
        let ficheiro = |id: &str| self.ficheiro(id);
        let camadas = self.camadas(n);

        // Só as legendas daqui: o nome do bloco sai delas, e uma palavra corrigida não refaz os outros.
        let aqui: Vec<BlocoLegenda> = self.legendas.iter().filter(|l| self.aqui(n, l.inicio_ms, l.fim_ms)).cloned().collect();
        let ass = legendas::ass(&aqui, &self.p.legendas.estilo, d.largura, d.altura);
        std::fs::write(self.tmp.join("legendas.ass"), &ass).map_err(|e| e.to_string())?;

        let mut gravar = ferramentas::comando("ffmpeg");
        gravar.current_dir(self.tmp).args(["-hide_banner", "-nostats", "-v", "error", "-y", "-progress", "pipe:1"]);
        let mut g = if pelo_motor.is_some() {
            let hora = if b.primeira_imagem > 0 { format!(",setpts=(N+{})/{fps}/TB", b.primeira_imagem) } else { String::new() };
            vec![self::do_motor(camadas.len(), &hora)]
        } else {
            blocos::entradas(&mut gravar, &leituras, &ficheiro, leitores);
            grafo_do_video(self.p, &clips, &contas, &onde, false, b.primeira_imagem)
        };
        motion::entradas(&mut gravar, &camadas, fps);
        if pelo_motor.is_some() {
            gravar.args(["-f", "rawvideo", "-pix_fmt", "gbrp", "-video_size", &format!("{}x{}", d.largura, d.altura), "-framerate", &fps.to_string(), "-i", "pipe:0"]);
        }
        let primeira = if pelo_motor.is_some() { 0 } else { leituras.len() };
        // Os tempos dos títulos e das legendas são os da linha do tempo; o ficheiro do bloco começa em zero. Havendo legendas nalgum
        // sítio do vídeo passam todos por elas: a conta da cor é a mesma de um bloco ao outro.
        let com_legendas = (!self.legendas.is_empty()).then_some(LEGENDAS);
        g.extend(motion::filtros(&camadas, primeira, d.altura, fps, self.imagens_do_fecho(n), b.primeira_imagem, com_legendas));
        g.push(format!("[vout]setpts=N/{fps}/TB,{}[vfim]", cor::ETIQUETAS_709));
        com_filtro(&mut gravar, &g.join(";"), self.tmp, "bloco.filtro")?;
        gravar.args(["-map", "[vfim]"]);
        codificar(&mut gravar, self.cod);
        gravar.args(["-video_track_timescale", "90000"]);

        let ler = if let Some((todos, folhas)) = pelo_motor {
            let mut c1 = ferramentas::comando("ffmpeg");
            c1.current_dir(self.tmp).args(["-hide_banner", "-nostats", "-v", "error"]);
            blocos::entradas(&mut c1, &leituras, &ficheiro, leitores);
            para_o_motor(&mut c1, &grafo_sem_os_grandes(self.p, &clips, &contas, &onde, self.clips, b.pedacos.iter().map(|x| x.de)).join(";"), self.tmp, "ler.filtro")?;
            let trechos = b.pedacos.iter().map(|x| {
                let t = &todos[x.de];
                let de = t.antes + x.desde;
                imagem::motor::Trecho { imagens: x.imagens, quadros: blocos::cortar(&t.quadros, de..de + x.imagens), antes: 0, ..t.clone() }
            });
            let motor = imagem::motor::Motor::novo(d.largura as usize, d.altura as usize, trechos.collect(), folhas.clone())
                .com_passagens(imagem::transicoes::com_trechos(&self.passagens, self.clips, todos), b.primeira_imagem);
            let sobras = ler_sobras(self.p, &self.passagens, self.quais(n), self.tmp)?;
            let (grandes, motor) = ler_grandes(self.p, self.clips, fps, self.quais(n), self.tmp, motor)?;
            Some((c1, sobras, grandes, motor))
        } else {
            None
        };
        Ok(Montado { gravar, ler, legendas: if aqui.is_empty() { String::new() } else { ass } })
    }

    /// Faz um bloco. `andou` recebe as imagens já feitas. Devolve quem leu os brutos, e a queixa se algum se leu mal.
    fn um(&self, n: usize, pelo_motor: Option<&Preparado>, saida: &Path, cancelar: &AtomicBool, andou: &dyn Fn(f64)) -> Result<(String, Option<String>), String> {
        let devidas = self.partes[n].imagens() as i64 + self.imagens_do_fecho(n);
        // O tipo de cada bruto só se experimenta uma vez; se a placa falhar a meio, repete-se este bloco sem ela.
        placa::com_volta(&self.leituras(n).2, CANCELADA, |leitores| {
            let Montado { mut gravar, ler, .. } = self.montar(n, pelo_motor, leitores)?;
            gravar.arg(saida);
            let gravadas = std::cell::Cell::new(0i64);
            let linha = |l: &str| {
                if let Some(q) = l.strip_prefix("frame=").and_then(|v| v.trim().parse().ok()) {
                    gravadas.set(q);
                    andou(q.min(devidas) as f64);
                }
            };
            let dito = match ler {
                Some((c1, sobras, grandes, motor)) => imagem::ponte::correr(c1, sobras, grandes, gravar, &motor, cancelar, &linha),
                None => correr(gravar, cancelar, &linha).and_then(|(bem, erros)| if bem { Ok(erros) } else { Err(erros) }),
            };
            let leu_se_mal = |quantas: String| {
                let s = self.partes[n].inicio_ms / 1000;
                Err(format!("o vídeo {} leu-se mal: faltam {quantas}imagens, a partir dos {s} s. Vê se o disco está ligado e se o ficheiro está inteiro, ou troca esse plano.", self.nomes_dos_brutos(n)))
            };
            match dito {
                // De um bruto incompleto pode não sair imagem nenhuma, com o ffmpeg a dizer que correu bem: o vídeo ficava parado aí.
                Ok(_) if gravadas.get() < devidas => leu_se_mal(format!("{} ", devidas - gravadas.get())),
                Err(e) if e == imagem::ponte::FALTAM_IMAGENS => leu_se_mal(String::new()),
                Ok(dito) => Ok((placa::como_se_leu(leitores), receita::queixa(&dito))),
                Err(e) if e == CANCELADA => Err(e),
                Err(e) => Err(format!("a exportação falhou ({}): {}", self.cod, ultimas(&e))),
            }
        })
    }
}

/// O que o motor da imagem precisa para a linha do tempo inteira: um trecho por clip e as folhas dos efeitos.
type Preparado = (Vec<imagem::motor::Trecho>, Vec<imagem::folhas::Folha>);

/// Gama, matriz, curva e primárias que o ficheiro diz ter.
#[cfg(test)]
pub(super) fn etiquetas_de_cor(f: &Path) -> String {
    let o = std::process::Command::new("ffprobe")
        .args(["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=color_range,color_space,color_transfer,color_primaries", "-of", "csv=p=0"])
        .arg(f).output().unwrap();
    String::from_utf8_lossy(&o.stdout).trim().to_string()
}

#[cfg(test)]
#[path = "exportar_testes.rs"]
mod partes_guardadas;

#[cfg(test)]
mod testes {
    use super::*;
    use crate::projecto::imagem as imagem_do;
    use crate::projecto::{AjusteDeCor, novo, Cor, Media, Original, Palavra, Transcricao};
    use std::process::Command;

    #[test]
    fn verificar_explica_o_que_falta() {
        let mut p = novo("x", None);
        assert!(verificar(&p)[0].contains("linha do tempo está vazia"));
        p.brutos.push(Bruto {
            id: "b".into(), nome: "C0009.MP4".into(),
            original: Original { caminho: "/nao/existe/C0009.MP4".into(), disco: Some("DAVI".into()), tamanho_bytes: 0, modificado_em: None, resumo: None },
            comprimido: None, media: Media { duracao_ms: 1000, ..Default::default() }, claquete: None,
        ruido_da_sala: None,
        });
        p.linha_do_tempo.faixas[0].clips.push(Clip { id: "c".into(), bruto_id: "b".into(), entrada_ms: 0, saida_ms: 500, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None });
        let v = verificar(&p);
        assert!(v.iter().any(|m| m.starts_with("Não encontro o bruto C0009.MP4") && m.contains("liga o disco DAVI")), "{v:?}");
        assert!(v.iter().any(|m| m.contains("cor está «por saber»")), "{v:?}");
    }

    fn duracao_stream(f: &std::path::Path, tipo: &str) -> f64 {
        let o = Command::new("ffprobe").args(["-v", "error", "-select_streams", tipo, "-show_entries", "stream=duration", "-of", "csv=p=0"])
            .arg(f).output().unwrap();
        String::from_utf8_lossy(&o.stdout).trim().parse().unwrap_or(-1.0)
    }

    pub(super) fn bruto_de_teste(pasta: &std::path::Path, fps: u32, segundos: u32) -> Option<Bruto> {
        let f = pasta.join("bruto.mp4");
        let ok = Command::new("ffmpeg")
            .args(["-v", "error", "-y", "-f", "lavfi", "-i", &format!("testsrc2=size=640x360:rate={fps}"), "-f", "lavfi", "-i",
                   "sine=frequency=300:sample_rate=48000,volume=0.1", "-t", &segundos.to_string(), "-pix_fmt", "yuv420p", "-c:v", "libx264", "-shortest"])
            .arg(&f).status().ok()?;
        ok.success().then(|| Bruto {
            id: "b".into(), nome: "bruto.mp4".into(),
            original: Original { caminho: f.to_string_lossy().into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
            comprimido: None,
            media: Media { duracao_ms: segundos as i64 * 1000, largura: Some(640), altura: Some(360),
                           cor: Cor { curva: Some("rec709".into()), gamut: None, fonte: None },
                           audio: Some(crate::projecto::AudioInfo { canais: 1, taxa_hz: 48000, codec: None }), ..Default::default() },
            claquete: None, ruido_da_sala: None,
        })
    }

    /// Um fotograma pequeno em cinzento por cada imagem do vídeo.
    pub(super) fn cinzentos(f: &Path) -> Vec<Vec<u8>> {
        let o = Command::new("ffmpeg").args(["-v", "error", "-i"]).arg(f)
            .args(["-vf", "scale=64:36", "-pix_fmt", "gray", "-f", "rawvideo", "-"]).output().unwrap();
        o.stdout.chunks(64 * 36).map(<[u8]>::to_vec).collect()
    }

    /// Em blocos sai o mesmo vídeo que num ffmpeg só: imagens, som, legendas, títulos e efeitos. E o que já está feito não
    /// se volta a fazer.
    #[test]
    fn em_blocos_sai_o_mesmo_video() {
        let pasta = std::env::temp_dir().join(format!("hn-em-blocos-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let Some(b) = bruto_de_teste(&pasta, 25, 60) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
        let mut p = novo("blocos", None);
        (p.destino.largura, p.destino.altura) = (640, 360);
        p.brutos.push(b);
        p.corte.transcricoes.push(Transcricao { bruto_id: "b".into(), motor: "t".into(), feita_em: String::new(), lingua: None, silencios_ms: vec![], claude: None,
            palavras: (0..150).map(|i| Palavra { texto: format!("p{i}"), inicio_ms: i * 400, fim_ms: i * 400 + 380, confianca: None }).collect() });
        let (mut pos, mut clips) = (0, Vec::new());
        for i in 0..27i64 {
            // Um deles volta atrás no bruto e outro vai mais depressa.
            let ent = if i == 9 { 1_000 } else { i * 2_100 + 13 };
            let velocidade = if i == 4 { 1.5 } else { 1.0 };
            let c = Clip { id: format!("c{i}"), bruto_id: "b".into(), entrada_ms: ent, saida_ms: ent + 377 + (i * 37) % 211, posicao_ms: pos, velocidade, cor: None, camara: None, por_cima: None };
            pos += c.duracao_ms();
            clips.push(c);
        }
        p.imagem.clips.push(serde_json::from_value(serde_json::json!({ "clip_id": "c22", "cantos": 60.0 })).unwrap());
        let partes = blocos::dividir(&clips, 30.0, blocos::lado(&clips));
        assert_eq!(partes.iter().map(|b| b.pedacos[0].de).collect::<Vec<_>>(), [0, 12, 22]);
        // A câmara a mexer: num plano acelerado, nos dois lados da junta de dois blocos (com a passagem por cima) e a acabar o vídeo.
        for (id, tipo) in [("c4", "aproximar"), ("c11", "golpe"), ("c12", "recuar"), ("c26", "aproximar")] {
            p.imagem.clips.push(serde_json::from_value(serde_json::json!({ "clip_id": id, "movimento": { "tipo": tipo, "inicio_ms": 0, "fim_ms": 300, "quanto": 1.4, "foco": [0.4, 0.6] } })).unwrap());
        }
        // E quieta, com o assunto posto noutro sítio, dos dois lados da mesma junta de planos.
        for id in ["c15", "c16"] {
            p.imagem.clips.push(serde_json::from_value(serde_json::json!({ "clip_id": id, "movimento": { "tipo": "fixar", "inicio_ms": 0, "fim_ms": 300, "quanto": 1.1, "foco": [0.4, 0.6], "alvo": [0.42, 0.58] } })).unwrap());
        }
        // Transições: a seguir a um plano acelerado, em cima de uma junta de blocos, e na outra junta a entrar num plano com cantos escuros.
        p.imagem.transicoes = [("c5", "aproximacao"), ("c12", "luz"), ("c22", "movimento")]
            .map(|(clip_id, codigo)| crate::projecto::Transicao { clip_id: clip_id.into(), codigo: codigo.into(), duracao_ms: 400, ..Default::default() })
            .to_vec();
        p.linha_do_tempo.faixas[0].clips = clips.clone();
        let junta = partes[1].primeira_imagem;
        let j = imagem::transicoes::janelas(&p);
        assert!(j.len() == 3 && j[1].inicio < junta && j[1].fim > junta, "{j:?}");
        // Um título a meio da passagem entre os dois blocos, o fecho no fim e música por baixo.
        let ff = |a: &[&str]| assert!(Command::new("ffmpeg").args(["-v", "error", "-y"]).args(a).status().unwrap().success());
        let (cartao, som) = (pasta.join("cartao.png"), pasta.join("musica.wav"));
        ff(&["-f", "lavfi", "-i", "color=c=red@0.6:s=640x360,format=rgba", "-frames:v", "1", cartao.to_str().unwrap()]);
        ff(&["-f", "lavfi", "-i", "sine=f=1200:r=48000:d=30", som.to_str().unwrap()]);
        let titulo = |inicio_ms: i64| crate::projecto::ElementoMotion {
            ligado: true, inicio_ms, duracao_ms: 1500, imagem: Some(cartao.to_string_lossy().into()), desenho: Some("x".into()), ..Default::default()
        };
        let passagem = partes[1].inicio_ms;
        (p.motion.abertura, p.motion.fecho) = (titulo(passagem - 700), titulo(0));
        musica::definir(&mut p, Some(musica::ler(&som).unwrap()));
        let (nao, sons) = (AtomicBool::new(false), pasta.join("sons"));
        let fazer = |nome: &str, p: &Projecto, em_blocos: bool| {
            let f = pasta.join(nome);
            exportar_assim(p, &f, &pasta.join(format!("tmp-{nome}")), &sons, None, &nao, &|_| {}, em_blocos).unwrap();
            f
        };
        let (um, dois) = (fazer("um.mp4", &p, false), fazer("dois.mp4", &p, true));
        let (a, b) = (cinzentos(&um), cinzentos(&dois));
        assert_eq!(a.len(), b.len(), "o mesmo número de imagens");
        let diferenca = |x: &[u8], y: &[u8]| x.iter().zip(y).map(|(a, b)| a.abs_diff(*b) as f64).sum::<f64>() / x.len() as f64;
        let outras: Vec<_> = a.iter().zip(&b).map(|(x, y)| diferenca(x, y)).enumerate().filter(|(_, d)| *d > 1.0).collect();
        // Quando a palavra acesa da legenda muda no instante exacto de uma imagem, pode acender uma imagem antes ou depois.
        assert!(outras.len() <= 1 && outras.iter().all(|(_, d)| *d < 4.0), "imagens diferentes: {outras:?}");
        for t in ["v:0", "a:0"] {
            assert!((duracao_stream(&um, t) - duracao_stream(&dois, t)).abs() < 0.03, "{t}: {} e {}", duracao_stream(&um, t), duracao_stream(&dois, t));
        }
        // O som, de 50 em 50 ms.
        let volumes = |f: &Path| super::super::som::testes::pcm(f).chunks(2400).map(|c| (c.iter().map(|x| x * x).sum::<f64>() / c.len() as f64).sqrt()).collect::<Vec<_>>();
        let (x, y) = (volumes(&um), volumes(&dois));
        let pior = x.iter().zip(&y).map(|(a, b)| (a - b).abs()).fold(0.0, f64::max);
        let alto = x.iter().copied().fold(0.0, f64::max);
        assert!(alto > 0.01 && pior < alto * 0.05, "o som é diferente: {pior:.4} em {alto:.4}");

        // Mudar o fim só refaz os blocos onde isso se vê: a passagem para o c22 começa ainda no bloco do meio.
        let fontes = pasta.join("retomar");
        std::fs::create_dir_all(&fontes).unwrap();
        let blocos_legendas = legendas::blocos(&legendas::palavras_das_legendas(&p).0, &p.legendas.estilo, &legendas::quebras_na_linha_do_tempo(&p));
        let nomes = |p: &Projecto, partes: &[Bloco]| {
            let v = VideoEmBlocos { p, clips: &clips, passagens: imagem::transicoes::janelas(p), partes, legendas: &blocos_legendas, camadas: &[], fecho_ms: 0, fps: 30.0, cod: "x", tmp: &fontes };
            let do_motor = v.do_motor();
            (0..partes.len()).map(|n| v.chave(n, do_motor.as_ref()).unwrap()).collect::<Vec<_>>()
        };
        let antes = nomes(&p, &partes);
        let mut q = p.clone();
        q.imagem.clips[0].cantos = 30.0;
        let depois = nomes(&q, &partes);
        assert_eq!(antes[0], depois[0]);
        assert!(antes[1] != depois[1] && antes[2] != depois[2]);
        // O que a IA viu num plano com a câmara a mexer muda até onde ela vai: esse bloco refaz-se.
        let mut q = p.clone();
        q.ia.planos = vec![crate::projecto::ia::PlanoVisto { bruto_id: "b".into(), inicio_ms: clips[4].entrada_ms, fim_ms: clips[4].saida_ms, foco: Some([0.1, 0.1, 0.8, 0.8]), ..Default::default() }];
        let depois = nomes(&q, &partes);
        assert_ne!(antes[0], depois[0]);
        assert_eq!(antes[1..], depois[1..]);
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Um plano que só tem recorte não passa pelo motor. Mudá-lo a meio de uma exportação que se cancelou refaz o bloco dele, e só esse.
    #[test]
    fn mudar_a_parte_que_se_ve_refaz_o_bloco() {
        let pasta = std::env::temp_dir().join(format!("hn-recorte-em-blocos-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let Some(b) = bruto_de_teste(&pasta, 25, 1) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
        let mut p = novo("recorte", None);
        (p.destino.largura, p.destino.altura) = (180, 320); // o bruto é deitado
        p.brutos.push(b);
        let clips: Vec<Clip> = (0..25).map(|i| Clip { id: format!("c{i}"), bruto_id: "b".into(), entrada_ms: 0, saida_ms: 500, posicao_ms: i * 500, velocidade: 1.0, cor: None, camara: None, por_cima: None }).collect();
        p.linha_do_tempo.faixas[0].clips = clips.clone();
        let partes = blocos::dividir(&clips, 30.0, blocos::lado(&clips));
        let nomes = |no_c3: Option<(f64, &str)>| {
            let mut q = p.clone();
            q.imagem.clips.extend(no_c3.map(|(x, bruto_id)| imagem_do::ImagemDoClip {
                clip_id: "c3".into(), recorte: Some(imagem_do::Recorte { centro: [x, 0.5], bruto_id: bruto_id.into(), por: "ia".into() }), ..Default::default()
            }));
            let v = VideoEmBlocos { p: &q, clips: &clips, passagens: vec![], partes: &partes, legendas: &[], camadas: &[], fecho_ms: 0, fps: 30.0, cod: "x", tmp: &pasta };
            [0, 1].map(|n| v.chave(n, None).unwrap())
        };
        let (ao_meio, um, outro) = (nomes(None), nomes(Some((0.25, "b"))), nomes(Some((0.75, "b"))));
        assert!(ao_meio[0] != um[0] && um[0] != outro[0] && outro[0] != ao_meio[0]);
        assert!(ao_meio[1] == um[1] && um[1] == outro[1]);
        assert_eq!(nomes(Some((0.25, "de-antes"))), ao_meio, "o recorte de outro bruto não conta");
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// O vídeo exportado de um plano tremido: mede-se o tremor que ainda lá está, no ficheiro final. Com o bruto do tamanho do
    /// vídeo e com um maior (lido em grande), a outra cadência, à velocidade normal e mais devagar.
    #[test]
    fn um_plano_tremido_sai_firme() {
        use imagem::estabilizar::{medir, testes::video};
        let pasta = std::env::temp_dir().join(format!("hn-firme-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let Some(base) = bruto_de_teste(&pasta, 30, 1) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
        let f = video(&pasta, "tremido.mkv", 1.0, 6.0).unwrap();
        let e = medir(&f, (360, 640), 4000, 0, 4000, &|_| {}).unwrap();
        for ((l, a), fps, velocidade) in [((360, 640), 30.0, 1.0), ((180, 320), 25.0, 1.0), ((360, 640), 30.0, 0.5)] {
            let mut p = novo("firme", None);
            (p.destino.largura, p.destino.altura, p.destino.fps) = (l, a, fps);
            let mut b = base.clone();
            b.original.caminho = f.to_string_lossy().into();
            (b.media.duracao_ms, b.media.largura, b.media.altura, b.media.audio) = (4000, Some(360), Some(640), None);
            p.brutos.push(b);
            p.linha_do_tempo.faixas[0].clips = vec![Clip { id: "c".into(), bruto_id: "b".into(), entrada_ms: 213, saida_ms: 3790, posicao_ms: 0, velocidade, cor: None, camara: None, por_cima: None }];
            let mut medido = |ligada: bool| {
                p.imagem.clips = vec![crate::projecto::ImagemDoClip { clip_id: "c".into(), estabilizar: Some(crate::projecto::Estabilizacao { ligada, forca: 75.0, bruto_id: "b".into(), ..e.clone() }), ..Default::default() }];
                let saida = pasta.join("saida.mp4");
                exportar_assim(&p, &saida, &pasta.join("tmp"), &pasta.join("sons"), None, &AtomicBool::new(false), &|_| {}, false).unwrap();
                medir(&saida, (l, a), 3500, 0, 3500, &|_| {}).unwrap().tremor
            };
            let (sem, com) = (medido(false), medido(true));
            eprintln!("{l}×{a} a {fps}, velocidade {velocidade}: tremor {sem:.3} % -> {com:.3} %");
            assert!(sem > 0.4 && com < sem * 0.2, "{sem} -> {com}");
        }
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Cada imagem do vídeo mostra o fotograma do bruto que o visor mostra nesse instante, com as cadências das câmaras.
    #[test]
    fn a_imagem_do_video_e_a_que_o_visor_mostra() {
        let pasta = std::env::temp_dir().join(format!("hn-cadencia-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let Some(base) = bruto_de_teste(&pasta, 25, 1) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
        for (n, d) in [(24000u32, 1001u32), (25, 1), (30000, 1001), (50, 1), (60000, 1001)] {
            // O número de cada fotograma, escrito em dez barras (uma por bit).
            let f = pasta.join(format!("{n}.mp4"));
            let fonte = format!("nullsrc=s=320x180:r={n}/{d}:d=8,format=gray,geq=lum='if(bitand(N,pow(2,floor(X/32))),235,16)',format=yuv420p");
            assert!(Command::new("ffmpeg").args(["-v", "error", "-y", "-f", "lavfi", "-i", &fonte, "-c:v", "libx264", "-preset", "ultrafast", "-qp", "8"]).arg(&f).status().unwrap().success());
            let mut p = novo("cadência", None);
            (p.destino.largura, p.destino.altura) = (320, 180);
            let mut b = base.clone();
            b.original.caminho = f.to_string_lossy().into();
            (b.media.duracao_ms, b.media.fps_num, b.media.fps_den, b.media.audio) = (8000, Some(n), Some(d), None);
            p.brutos.push(b);
            let mut pos = 0;
            p.linha_do_tempo.faixas[0].clips = [(0, 417, 1.0), (1013, 1590, 1.0), (3000, 4133, 1.5), (2217, 2801, 0.5), (5000, 5760, 1.0), (507, 2911, 1.0), (4013, 6113, 1.0)].iter().enumerate().map(|(i, &(e, s, velocidade))| {
                let c = Clip { id: format!("c{i}"), bruto_id: "b".into(), entrada_ms: e, saida_ms: s, posicao_ms: pos, velocidade, cor: None, camara: None, por_cima: None };
                pos += c.duracao_ms();
                c
            }).collect();
            // Um gesto a meia velocidade (onde o bruto tem imagens para isso) e uma espera ao dobro.
            p.imagem.clips = [("c5", 700, 1700, 0.5), ("c6", 500, 1300, 2.0)]
                .map(|(id, inicio_ms, fim_ms, quanto)| serde_json::from_value(serde_json::json!({ "clip_id": id, "velocidade": { "inicio_ms": inicio_ms, "fim_ms": fim_ms, "quanto": quanto } })).unwrap()).to_vec();
            let clips = clips_de_video(&p);
            for fps in [25.0, 30.0] {
                p.destino.fps = fps;
                for (nome, em_blocos) in [("inteiro", false), ("blocos", true)] {
                    let saida = pasta.join("saida.mp4");
                    exportar_assim(&p, &saida, &pasta.join("tmp"), &pasta.join("sons"), None, &AtomicBool::new(false), &|_| {}, em_blocos).unwrap();
                    let o = Command::new("ffmpeg").args(["-v", "error", "-i"]).arg(&saida).args(["-f", "rawvideo", "-pix_fmt", "gray", "-"]).output().unwrap().stdout;
                    let vistos: Vec<i64> = o.chunks(320 * 180).map(|q| (0..10).map(|k| i64::from(q[90 * 320 + k * 32 + 16] > 125) << k).sum()).collect();
                    let mut erros = vec![];
                    let mut comeca = 0;
                    let mudam: Vec<_> = contas(&p, &clips, fps).iter().map(|c| c.tempo.is_some()).collect();
                    assert_eq!((mudam[5], mudam[6]), (fps / (n as f64 / d as f64) <= 0.9, true), "{n}/{d} → {fps}");
                    for (c, conta) in clips.iter().zip(contas(&p, &clips, fps)) {
                        for i in comeca..comeca + conta.imagens {
                            let t = (i as f64 / fps * 1000.0 - c.posicao_ms as f64).max(0.0);
                            let no_bruto = c.entrada_ms as f64 + conta.tempo.as_ref().map_or(t, |x| x.mostra(t)) * c.velocidade;
                            // Os tempos do ficheiro vão em passos de umas centésimas de ms: num empate desses, servem os dois.
                            let em = |ms: f64| ((ms + FOLGA_DO_INSTANTE_MS) / 1000.0 * n as f64 / d as f64).floor() as i64;
                            let certo = em(no_bruto);
                            if !vistos.get(i).is_some_and(|v| (em(no_bruto - 0.1)..=em(no_bruto + 0.1)).contains(v)) {
                                erros.push((i, c.id.clone(), certo, vistos.get(i).copied()));
                            }
                        }
                        comeca += conta.imagens;
                    }
                    assert!(erros.is_empty() && vistos.len() == comeca, "{n}/{d} → {fps} ({nome}), {} imagens: {erros:?}", vistos.len());
                }
            }
        }
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Defeito 2 (revisão de 22/12): com muitos cortes, o arredondamento por clip fazia o vídeo e o som desviarem-se.
    #[test]
    fn quarenta_cortes_25_para_30_fps_sem_desvio() {
        let pasta = std::env::temp_dir().join(format!("hn-desvio-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let Some(b) = bruto_de_teste(&pasta, 25, 40) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
        let mut p = novo("desvio", None);
        p.brutos.push(b);
        // 40 pedaços de durações «tortas» (nenhuma múltipla de 1/30 s nem de 1/25 s).
        let mut pos = 0;
        let mut clips = Vec::new();
        for i in 0..40 {
            let ent = i * 1000 + 13;
            let dur = 377 + (i * 37) % 211;
            clips.push(Clip { id: format!("c{i}"), bruto_id: "b".into(), entrada_ms: ent, saida_ms: ent + dur, posicao_ms: pos, velocidade: 1.0, cor: None, camara: None, por_cima: None });
            pos += dur;
        }
        p.linha_do_tempo.faixas[0].clips = clips;
        let saida = pasta.join("final.mp4");
        exportar(&p, &saida, &pasta.join("tmp"), None, &AtomicBool::new(false), &|_| {}).unwrap();
        let (v, a) = (duracao_stream(&saida, "v:0"), duracao_stream(&saida, "a:0"));
        let esperado = pos as f64 / 1000.0;
        eprintln!("linha do tempo {esperado:.3} s · vídeo {v:.3} s · som {a:.3} s");
        // Tolerância: 1 imagem a 30 fps no vídeo; o AAC acrescenta até ~1 trama (21 ms) no fim.
        assert!((v - esperado).abs() <= 1.0 / 30.0 + 1e-3, "vídeo {v} vs {esperado}");
        assert!((a - esperado).abs() <= 0.05, "som {a} vs {esperado}");
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Defeito 3: depois da LUT, a conversão RGB→YUV tem de usar a matriz BT.709 (o ficheiro diz que é 709).
    /// Vermelho puro em gama limitada: Y ≈ 63 em 709, ≈ 81 em 601.
    #[test]
    fn vermelho_puro_sai_em_709() {
        let pasta = std::env::temp_dir().join(format!("hn-matriz-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let Some(mut b) = bruto_de_teste(&pasta, 30, 1) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
        b.media.cor.curva = Some("s-log3".into());
        let mut p = novo("matriz", None);
        p.brutos.push(b);
        p.linha_do_tempo.faixas[0].clips = vec![Clip { id: "c".into(), bruto_id: "b".into(), entrada_ms: 0, saida_ms: 500, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }];
        // LUT que transforma tudo em vermelho puro, no sítio da LUT da exportação.
        let mut lut = String::from("LUT_3D_SIZE 2\n");
        for _ in 0..8 { lut.push_str("1.0 0.0 0.0\n"); }
        std::fs::write(pasta.join("sgamut3cine.cube"), lut).unwrap();
        let g = grafo(&p, &clips_de_video(&p), &["b".into()], &|_| Some(0), true, false, &[], 0, "anull");
        let o = Command::new("ffmpeg").current_dir(&pasta)
            .args(["-v", "error", "-i", &p.brutos[0].original.caminho, "-filter_complex", &g, "-map", "[vout]", "-frames:v", "1",
                   "-f", "rawvideo", "-pix_fmt", "yuv420p", "-", "-map", "[aout]", "-f", "null", "/dev/null"])
            .output().unwrap();
        assert!(!o.stdout.is_empty(), "{}", String::from_utf8_lossy(&o.stderr));
        let y = o.stdout[1080 * 960 + 540] as i32;
        eprintln!("Y do vermelho puro: {y}");
        assert!((y - 63).abs() <= 2, "Y = {y} (81 seria BT.601)");
        std::fs::remove_dir_all(pasta).unwrap();
    }

    fn projecto_curto(pasta: &std::path::Path) -> Option<Projecto> {
        let mut p = novo("curto", None);
        p.brutos.push(bruto_de_teste(pasta, 30, 1)?);
        p.linha_do_tempo.faixas[0].clips = vec![Clip { id: "c".into(), bruto_id: "b".into(), entrada_ms: 0, saida_ms: 900, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }];
        Some(p)
    }

    /// O ajuste de cor sai no vídeo com os valores da conta (a mesma do visor), e sem ajuste o grafo não muda.
    #[test]
    fn ajuste_de_cor_sai_no_video() {
        let pasta = std::env::temp_dir().join(format!("hn-ajuste-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let Some(mut p) = projecto_curto(&pasta) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
        // Uma cor lisa, sem perdas de compressão pelo meio.
        let liso = pasta.join("liso.mkv");
        assert!(Command::new("ffmpeg").args(["-v", "error", "-y", "-f", "lavfi", "-i",
            "color=c=0xCC5980:s=320x568:r=30:d=1,scale=out_color_matrix=bt709:out_range=tv,format=yuv444p10le", "-c:v", "ffv1"]).arg(&liso).status().unwrap().success());
        p.brutos[0].original.caminho = liso.to_string_lossy().into();
        p.brutos[0].media.cor.curva = Some("rec709".into());
        let entradas = vec!["b".to_string()];
        let g = |p: &Projecto| grafo(p, &clips_de_video(p), &entradas, &|_| None, true, false, &[], 0, "anull");
        let ver = |p: &Projecto| -> [f64; 3] {
            let o = Command::new("ffmpeg").current_dir(&pasta).args(["-v", "error", "-i"]).arg(&liso)
                .args(["-filter_complex", &format!("{};[vout]scale=in_color_matrix=bt709:in_range=tv,format=rgb24[r]", g(p)), "-map", "[r]", "-frames:v", "1", "-f", "rawvideo", "-", "-map", "[aout]", "-f", "null", "/dev/null"])
                .output().unwrap();
            assert!(!o.stdout.is_empty(), "{}", String::from_utf8_lossy(&o.stderr));
            let k = (1080 * 960 + 540) * 3;
            std::array::from_fn(|i| o.stdout[k + i] as f64)
        };
        let sem = g(&p);
        p.linha_do_tempo.faixas[0].clips[0].cor = Some(Default::default());
        assert_eq!(g(&p), sem, "um ajuste neutro não mexe em nada");
        assert!(ver(&p).iter().zip([204.0, 89.0, 128.0]).all(|(a, b)| (a - b).abs() <= 3.5), "{:?}", ver(&p));
        // Tolerância: o vídeo de teste passa por YUV de 8 bits, que já arredonda 2 a 3 níveis sem ajuste nenhum.
        for (a, espera) in [
            (AjusteDeCor { exposicao: 0.7, contraste: 1.2, temperatura: 40.0, tinta: -30.0, saturacao: 1.3 }, [1.0, 0.434_54, 0.640_59]),
            (AjusteDeCor { exposicao: -1.0, contraste: 0.8, temperatura: -60.0, tinta: 20.0, saturacao: 0.6 }, [0.432_76, 0.283_62, 0.358_84]),
        ] {
            p.linha_do_tempo.faixas[0].clips[0].cor = Some(a);
            cor_do_clip(&p, &clips_de_video(&p)[0]).unwrap().gravar(&pasta).unwrap();
            let v = ver(&p);
            assert!(v.iter().zip(espera).all(|(x, y): (&f64, f64)| (x - y * 255.0).abs() <= 4.0), "{v:?} em vez de {:?}", espera.map(|y: f64| y * 255.0));
        }
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Uma carta de cores com rampas, contornos e textura, sem perdas, no tamanho do destino pequeno dos testes.
    fn carta(pasta: &std::path::Path) -> Option<(Projecto, Vec<u8>)> {
        carta_de(pasta, "carta", 270)
    }

    /// A mesma com `l` de largura: mais do que os 270 do vídeo é um bruto deitado, de que só se vê uma parte.
    fn carta_de(pasta: &std::path::Path, nome: &str, l: usize) -> Option<(Projecto, Vec<u8>)> {
        let a = 480usize;
        let mut rgb = Vec::with_capacity(l * a * 3);
        for y in 0..a {
            for x in 0..l {
                let (u, v) = (x as f64 / (l - 1) as f64, y as f64 / (a - 1) as f64);
                let c = match y * 6 / a {
                    0 => [u; 3],
                    1 => [u, v * 6.0 - 1.0, 0.1],
                    2 => [0.75, 0.08 + 0.3 * u, 0.16],
                    3 => [u, 1.0 - u, (v * 24.0).fract()],
                    4 => if (x / 9 + y / 9) % 2 == 0 { [0.9, 0.7, 0.62] } else { [0.35, 0.05, 0.12] },
                    _ => { let r = ((x * 7919 + y * 104_729) % 251) as f64 / 250.0; [r, 0.5 * r + 0.2, 1.0 - r] }
                };
                rgb.extend(c.map(|z| (z.clamp(0.0, 1.0) * 255.0).round() as u8));
            }
        }
        std::fs::write(pasta.join(format!("{nome}.rgb")), &rgb).unwrap();
        let f = pasta.join(format!("{nome}.mkv"));
        // Um fotograma parado durante 1 s, em RGB: nem a compressão nem o YUV entram na comparação.
        let ok = Command::new("ffmpeg").args(["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-video_size", &format!("{l}x{a}"), "-framerate", "30", "-i"])
            .arg(pasta.join(format!("{nome}.rgb"))).args(["-vf", "tpad=stop_mode=clone:stop=29,format=gbrp", "-c:v", "ffv1"]).arg(&f).status().ok()?;
        if !ok.success() {
            return None;
        }
        let mut p = novo("carta", None);
        (p.destino.largura, p.destino.altura) = (270, a as u32);
        let mut b = bruto_de_teste(pasta, 30, 1)?;
        b.original.caminho = f.to_string_lossy().into();
        b.media.audio = None;
        (b.media.largura, b.media.altura) = (Some(l as u32), Some(a as u32));
        (b.media.fps_num, b.media.fps_den) = (Some(30), Some(1));
        p.brutos.push(b);
        p.linha_do_tempo.faixas[0].clips = vec![Clip { id: "c".into(), bruto_id: "b".into(), entrada_ms: 0, saida_ms: 500, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }];
        Some((p, rgb))
    }

    /// Os casos que o visor e a exportação têm de fazer igual.
    fn casos() -> Vec<(&'static str, Option<AjusteDeCor>, imagem_do::ImagemDoClip)> {
        use imagem_do::{Camada, Chave, ChaveDoFoco, Foco, ImagemDoClip, Luz, LuzDaCamada, MascaraDoEfeito, Movimento, Rodas, Seguimento, Separacao, UmaCor};
        let chave = |propriedade: &str, tempo_ms, valor| Chave { propriedade: propriedade.into(), tempo_ms, valor, curva: Some([0.42, 0.0, 0.58, 1.0]) };
        // Fotograma 3 = 100 ms: tudo a meio do movimento.
        let camada = |tipo: &str, mistura: &str, chaves: Vec<Chave>| Camada { id: tipo.into(), tipo: tipo.into(), ligada: true, texto: "Açaí 12".into(), mistura: mistura.into(), chaves, desfoque: true, ..Default::default() };
        let zoom = camada("zoom", "normal", vec![chave("escala", 0, 110.0), chave("rotacao", 0, 7.0), chave("x", 0, 4.0)]);
        let mistura_toda = vec![
            camada("brilho", "ecra", vec![chave("x", 0, -30.0), chave("x", 200, 30.0), chave("y", 0, -30.0), chave("escala", 0, 160.0)]),
            camada("brilho", "somar", vec![chave("x", 0, 25.0), chave("y", 0, 5.0), chave("opacidade", 0, 60.0), chave("rotacao", 0, 30.0)]),
            camada("nome", "normal", vec![chave("y", 0, -15.0), chave("escala", 0, 90.0), chave("rotacao", 0, -8.0)]),
            camada("nome", "escurecer", vec![chave("y", 0, 15.0), chave("opacidade", 0, 70.0)]),
            camada("nome", "sobrepor", vec![chave("y", 0, 30.0), chave("opacidade", 0, 80.0)]),
        ];
        let luz = Luz { ligada: true, forca: 90.0, escurecer: 60.0, temperatura: 50.0, tinta: -30.0, tamanho: 50.0, forma: 140.0, angulo: 25.0, x: 5.0, ..Default::default() };
        let seguir = Some(Seguimento { pontos: vec![[0.0, 0.4, 0.45], [500.0, 0.6, 0.5]], ..Default::default() });
        let ajuste = AjusteDeCor { exposicao: 0.4, contraste: 1.2, temperatura: 30.0, tinta: -20.0, saturacao: 1.2 };
        let rodas = Rodas { sombras: [-0.2, 0.0, 0.2, 0.1], meios: [0.2, 0.0, -0.1, -0.2], luzes: [0.2, 0.1, -0.2, 0.1] };
        let curva = vec![[0.0, 0.03], [0.25, 0.2], [0.5, 0.55], [0.75, 0.84], [1.0, 0.97]];
        let uma_cor = UmaCor { centro: 352.0, largura: 16.0, minimo: 0.35, tom: 30.0, forca: -40.0, luz: 20.0 };
        let i = ImagemDoClip { clip_id: "c".into(), ..Default::default() };
        let da = |camada: &str, tipo: &str, forca| LuzDaCamada { id: tipo.into(), camada: camada.into(), tipo: tipo.into(), forca, ..Default::default() };
        let luzes = vec![
            LuzDaCamada { relevo: 80.0, temperatura: 30.0, ..da("pessoa", "principal", 60.0) },
            LuzDaCamada { angulo: 320.0, ..da("pessoa", "contraluz", 80.0) },
            LuzDaCamada { tamanho: 90.0, x: 20.0, ..da("fundo", "principal", -60.0) },
            LuzDaCamada { cor: "#E60F7D".into(), tamanho: 140.0, x: -30.0, ..da("fundo", "cor", 70.0) },
            LuzDaCamada { relevo: 40.0, ..da("frente", "principal", -45.0) },
        ];
        // Um título por trás da pessoa, um nome só em cima dela e uma folha em tudo menos em quem está à frente.
        let so_em = |camada: &str, inverter, suavizar| Some(MascaraDoEfeito { camada: camada.into(), inverter, suavizar });
        let com_mascara = vec![
            Camada { texto: "NOVO".into(), mascara: so_em("fundo", false, 0.0), ..camada("titulo", "normal", vec![chave("x", 0, -9.0), chave("x", 300, 9.0)]) },
            Camada { mascara: so_em("pessoa", true, 0.0), ..camada("nome", "normal", vec![chave("y", 0, 14.0), chave("rotacao", 0, 20.0)]) },
            Camada { mascara: so_em("pessoa", false, 60.0), ..camada("nome", "normal", vec![chave("y", 0, -8.0), chave("escala", 0, 160.0)]) },
            Camada { mascara: so_em("frente", true, 0.0), ..camada("brilho", "ecra", vec![chave("escala", 0, 200.0)]) },
        ];
        let separacao = |desfocar, luzes| Some(Separacao { ligada: true, bruto_id: "b".into(), ate_ms: 500, qualidade: "boa".into(), forca: 100.0, desfocar, luzes, ..Default::default() });
        let com_foco = |chaves: Vec<(i64, Option<f64>, Option<[f64; 4]>)>, luzes| separacao(50.0, luzes).map(|s| Separacao {
            foco: Some(Foco { ligado: true, abertura: 90.0, chaves: chaves.into_iter().map(|(tempo_ms, onde, curva)| ChaveDoFoco { tempo_ms, onde, curva }).collect() }), ..s
        });
        vec![
            ("camadas-desfocar", None, ImagemDoClip { separacao: separacao(80.0, vec![]), ..i.clone() }),
            ("camadas-luzes", None, ImagemDoClip { separacao: separacao(0.0, luzes.clone()), ..i.clone() }),
            ("camadas-com-tudo", Some(ajuste), ImagemDoClip { separacao: separacao(45.0, luzes.clone()), camadas: mistura_toda.iter().chain([&zoom]).cloned().collect(), luz: vec![luz.clone()], seguir: seguir.clone(), nitidez: 30.0, cantos: 40.0, grao: 20.0, ..i.clone() }),
            ("camadas-texto", None, ImagemDoClip { separacao: separacao(60.0, luzes.clone()), camadas: com_mascara.clone(), ..i.clone() }),
            ("camadas-foco", None, ImagemDoClip { separacao: com_foco(vec![(0, Some(0.2), None), (200, None, None)], luzes.clone()), camadas: com_mascara.clone(), ..i.clone() }),
            ("camadas-foco-atras", None, ImagemDoClip { separacao: com_foco(vec![(0, Some(0.25), None)], vec![]), camadas: com_mascara[..1].to_vec(), ..i.clone() }),
            ("camadas-so-mascara", None, ImagemDoClip { separacao: separacao(0.0, vec![]), camadas: com_mascara, ..i.clone() }),
            ("ajuste", Some(ajuste), i.clone()),
            ("rodas-e-curvas", None, ImagemDoClip { rodas: Some(rodas), curvas: [curva.clone(), vec![], vec![], vec![[0.0, 0.1], [1.0, 0.9]]], ..i.clone() }),
            ("uma-cor", None, ImagemDoClip { uma_cor: Some(uma_cor), ..i.clone() }),
            ("nitidez", None, ImagemDoClip { nitidez: 70.0, ..i.clone() }),
            ("cantos", None, ImagemDoClip { cantos: 80.0, ..i.clone() }),
            ("grao", None, ImagemDoClip { grao: 60.0, ..i.clone() }),
            ("halo", None, ImagemDoClip { halo: 100.0, ..i.clone() }),
            ("profundidade", None, ImagemDoClip { profundidade: 100.0, ..i.clone() }),
            ("pelicula-com-tudo", Some(ajuste), ImagemDoClip { halo: 80.0, profundidade: 80.0, nitidez: 30.0, cantos: 30.0, grao: 20.0, camadas: mistura_toda.clone(), ..i.clone() }),
            ("zoom", None, ImagemDoClip { camadas: vec![zoom.clone()], nitidez: 30.0, ..i.clone() }),
            ("efeitos", None, ImagemDoClip { camadas: mistura_toda.clone(), ..i.clone() }),
            ("luz", None, ImagemDoClip { luz: vec![luz.clone()], seguir: seguir.clone(), ..i.clone() }),
            ("luz-com-tudo", Some(ajuste), ImagemDoClip { luz: vec![luz], seguir, camadas: mistura_toda.iter().chain([&zoom]).cloned().collect(), nitidez: 30.0, cantos: 40.0, grao: 20.0, ..i.clone() }),
            ("cena", None, ImagemDoClip { cena: 100.0, produto: Some([0.3, 0.35, 0.4, 0.3]), ..i.clone() }),
            ("cena-com-tudo", Some(ajuste), ImagemDoClip {
                cena: 80.0, halo: 60.0, grao: 10.0, nitidez: 20.0, camadas: mistura_toda.clone(),
                movimento: Some(Movimento { tipo: "aproximar".into(), inicio_ms: 0, fim_ms: 500, quanto: 1.2, foco: [0.4, 0.5], ..Default::default() }), ..i.clone()
            }),
            ("golpe", None, ImagemDoClip { movimento: Some(Movimento { tipo: "golpe".into(), inicio_ms: 40, fim_ms: 340, quanto: 1.15, foco: [0.3, 0.4], ..Default::default() }), nitidez: 40.0, ..i.clone() }),
            ("tudo", Some(ajuste), ImagemDoClip { rodas: Some(rodas), curvas: [curva, vec![], vec![], vec![]], uma_cor: Some(uma_cor), nitidez: 40.0, cantos: 40.0, grao: 30.0, ..i }),
        ]
    }

    /// Os do bruto deitado: o recorte fora do meio, sozinho e com o que se faz por cima dele em sítios do bruto.
    fn casos_deitados() -> Vec<(&'static str, Option<AjusteDeCor>, imagem_do::ImagemDoClip)> {
        use imagem_do::{Estabilizacao, ImagemDoClip, Luz, Movimento, Recorte, Seguimento};
        let i = |x: f64| ImagemDoClip { clip_id: "c".into(), recorte: Some(Recorte { centro: [x, 0.5], bruto_id: "b".into(), por: "ia".into() }), ..Default::default() };
        let treme = Estabilizacao { ligada: true, forca: 60.0, bruto_id: "b".into(), pontos: (0..40).map(|k| { let k = k as f64; [k * 33.3, 0.004 * (k * 1.3).sin(), 0.003 * (k * 0.9).cos(), 0.2 * (k * 1.1).sin()] }).collect(), tremor: 0.5, qualidade: "boa".into(), por: "ia".into() };
        let golpe = Movimento { tipo: "golpe".into(), inicio_ms: 40, fim_ms: 340, quanto: 1.15, foco: [0.22, 0.4], ..Default::default() };
        let luz = Luz { ligada: true, forca: 90.0, escurecer: 60.0, tamanho: 50.0, forma: 140.0, ..Default::default() };
        vec![
            ("recorte", None, i(0.25)),
            ("recorte-na-borda", None, i(1.0)),
            ("recorte-firme", None, ImagemDoClip { estabilizar: Some(treme.clone()), ..i(0.25) }),
            ("recorte-com-tudo", Some(AjusteDeCor { exposicao: 0.2, contraste: 1.1, temperatura: 10.0, tinta: 0.0, saturacao: 1.1 }), ImagemDoClip {
                estabilizar: Some(treme), movimento: Some(golpe), luz: vec![luz], seguir: Some(Seguimento { pontos: vec![[0.0, 0.2, 0.45], [500.0, 0.3, 0.5]], ..Default::default() }), ..i(0.25)
            }),
        ]
    }

    /// O fotograma `n` do vídeo tal como a exportação o faz antes de o comprimir (RGB).
    fn como_exporta(p: &Projecto, pasta: &std::path::Path, n: usize) -> Vec<u8> {
        let clips = camaras::imagens(p);
        for t in clips.iter().filter_map(|c| cor_do_clip(p, c)) {
            t.gravar(pasta).unwrap();
        }
        let onde = |i: usize| (p.brutos.iter().position(|b| b.id == clips[i].bruto_id).unwrap(), 0);
        let o = Command::new("ffmpeg").current_dir(pasta).args(["-v", "error"]).args(p.brutos.iter().flat_map(|b| ["-i", &b.original.caminho])).arg("-filter_complex")
            .arg(format!("{};[vc]trim=start_frame={n}:end_frame={}[um]", grafo_do_video(p, &clips, &contas(p, &clips, 30.0), &onde, true, 0).join(";"), n + 1))
            .args(["-map", "[um]", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gbrp", "-"]).output().unwrap();
        let mut f = o.stdout;
        assert_eq!(f.len(), 270 * 480 * 3, "{}", String::from_utf8_lossy(&o.stderr));
        let (trechos, folhas) = imagem::trechos(p, &clips, &imagens_por_clip(&clips, 30.0));
        imagem::motor::Motor::novo(270, 480, trechos, folhas).tratar(n, &mut f, &mut Default::default());
        let n = 270 * 480;
        (0..n).flat_map(|k| [f[2 * n + k], f[k], f[n + k]]).collect()
    }

    /// Quem fala é a carta a deslizar, a 30 imagens por segundo; por cima vê-se outro ficheiro, a 25, com a cor, a nitidez e a
    /// estabilização iguais dos dois lados do corte.
    fn com_por_cima(pasta: &std::path::Path, da_carta: &Projecto) -> Projecto {
        let faz = |nome: &str, args: &[&str]| {
            let f = pasta.join(nome);
            assert!(Command::new("ffmpeg").args(["-v", "error", "-y"]).args(args).args(["-c:v", "ffv1"]).arg(&f).status().unwrap().success());
            f.to_string_lossy().to_string()
        };
        let carta = pasta.join("carta.mkv");
        let cara = faz("cara.mkv", &["-i", carta.to_str().unwrap(), "-vf", "tpad=stop_mode=clone:stop=60,scroll=vertical=0.004,format=gbrp"]);
        let mesa = faz("mesa.mkv", &["-f", "lavfi", "-i", "testsrc2=size=270x480:rate=25:d=2,format=gbrp"]);
        let mut p = da_carta.clone();
        p.brutos = [("cara", cara, 30, 3000), ("mesa", mesa, 25, 2000)].map(|(id, caminho, fps, duracao_ms)| {
            let mut b = da_carta.brutos[0].clone();
            (b.id, b.nome, b.original.caminho) = (id.into(), id.into(), caminho);
            (b.media.fps_num, b.media.fps_den, b.media.duracao_ms) = (Some(fps), Some(1), duracao_ms);
            b
        }).to_vec();
        let cor = Some(AjusteDeCor { exposicao: 0.2, temperatura: 15.0, ..Default::default() });
        p.linha_do_tempo.faixas[0].clips = tapado(417, cor);
        let pontos = (0..60).map(|i| [i as f64 * 40.0, 0.004 * (i as f64 * 1.9).sin(), 0.003 * (i as f64 * 2.3).cos(), 0.2 * (i as f64 * 1.3).sin()]).collect();
        let estabilizar = Some(crate::projecto::Estabilizacao { ligada: true, forca: 75.0, bruto_id: "mesa".into(), pontos, qualidade: "boa".into(), ..Default::default() });
        p.imagem.clips = ["d-p0", "d-p1"].map(|id| crate::projecto::ImagemDoClip { clip_id: id.into(), estabilizar: estabilizar.clone(), nitidez: 20.0, cantos: 30.0, ..Default::default() }).to_vec();
        p
    }

    /// Fala, a «mesa» por cima de `entra` ms até ao fim da primeira frase e no princípio da segunda, e outra vez a cara.
    fn tapado(entra: i64, cor: Option<AjusteDeCor>) -> Vec<Clip> {
        let clip = |id: &str, entrada_ms, saida_ms, desde: Option<i64>| Clip {
            id: id.into(), bruto_id: "cara".into(), entrada_ms, saida_ms, posicao_ms: 0, velocidade: 1.0, cor: cor.filter(|_| desde.is_some()), camara: None,
            por_cima: desde.map(|inicio_ms| crate::projecto::PorCima { bruto_id: "mesa".into(), inicio_ms, plano: if inicio_ms < 800 { "a" } else { "b" }.into(), ..Default::default() }),
        };
        let mut v = vec![clip("a", 0, entra, None), clip("d-p0", entra, entra + 592, Some(212)), clip("d-p1", 1500, 2298, Some(804)), clip("b", 2298, 2891, None)];
        let mut posicao = 0;
        for c in &mut v {
            c.posicao_ms = posicao;
            posicao += c.duracao_ms();
        }
        v
    }

    /// O mesmo caso, com os mesmos números, em `testes/porCima.test.ts`: ao atravessar o corte a imagem não salta nem se repete.
    #[test]
    fn por_cima_de_um_corte_a_imagem_continua() {
        let mut p = novo("por cima", None);
        for id in ["cara", "mesa"] {
            p.brutos.push(Bruto { id: id.into(), nome: id.into(), original: Original { caminho: id.into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None }, comprimido: None, media: Media { duracao_ms: 60_000, ..Default::default() }, claquete: None, ruido_da_sala: None });
        }
        p.linha_do_tempo.faixas[0].clips = tapado(417, None);
        let clips = camaras::imagens(&p);
        assert_eq!(clips.iter().map(Clip::continua).collect::<Vec<_>>(), [false, false, true, false]);
        for fps in [24.0, 25.0, 30.0, 50.0] {
            let contas = contas(&p, &clips, fps);
            let vistos: Vec<f64> = (1..3).flat_map(|k| (0..contas[k].imagens as i64).map(move |i| (k, i))).map(|(k, i)| no_bruto(&clips[k], None, i, contas[k].desvio_ms, fps)).collect();
            assert!(vistos[1..].windows(2).all(|v| (v[1] - v[0] - 1000.0 / fps).abs() < 1e-6), "{fps}: {vistos:?}");
        }
        let contas = contas(&p, &clips, 25.0);
        let n: usize = contas[..2].iter().map(|c| c.imagens).sum();
        let em = |i: i64| ((no_bruto(&clips[2], None, i - n as i64, contas[2].desvio_ms, 25.0) + FOLGA_DO_INSTANTE_MS) * 10.0).round() / 10.0;
        assert_eq!([em(25), em(26)], [795.5, 835.5]);
    }

    /// O ficheiro que sai, lido fotograma a fotograma: cada ficheiro traz o número da imagem escrito em barras. O plano de cima entra e sai
    /// onde se pediu, ao atravessar o corte não salta nem repete, quem fala volta no sítio, e o som é o mesmo sem ele.
    #[test]
    fn por_cima_de_quem_fala_o_som_nao_muda() {
        let pasta = std::env::temp_dir().join(format!("hn-por-cima-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let Some(base) = bruto_de_teste(&pasta, 25, 1) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
        for (n, d) in [(25u32, 1u32), (30000, 1001)] {
            let mut p = novo("por cima", None);
            (p.destino.largura, p.destino.altura) = (320, 180);
            // Dez barras, uma por bit; quem fala começa a contar em 512. O de cima é maior do que o vídeo e tem outro som, que não se ouve.
            for (id, soma, lado, som) in [("cara", 512, 32, "aevalsrc='0.2*sin(2*PI*(200+150*t)*t)':s=48000"), ("mesa", 0, 64, "sine=f=2000:r=48000")] {
                let f = pasta.join(format!("{id}.mp4"));
                let fonte = format!("nullsrc=s={}x{}:r={n}/{d}:d=4,format=gray,geq=lum='if(bitand(N+{soma},pow(2,floor(X/{lado}))),235,16)',format=yuv420p", lado * 10, lado * 45 / 8);
                assert!(Command::new("ffmpeg").args(["-v", "error", "-y", "-f", "lavfi", "-i", &fonte, "-f", "lavfi", "-i", som, "-c:v", "libx264", "-preset", "ultrafast", "-qp", "8", "-t", "4"]).arg(&f).status().unwrap().success());
                let mut b = base.clone();
                (b.id, b.nome, b.original.caminho) = (id.into(), id.into(), f.to_string_lossy().into());
                (b.media.duracao_ms, b.media.fps_num, b.media.fps_den, b.media.largura, b.media.altura) = (4000, Some(n), Some(d), Some(lado * 10), Some(lado * 45 / 8));
                p.brutos.push(b);
            }
            let fazer = |p: &Projecto, em_blocos: bool| {
                let saida = pasta.join("saida.mp4");
                exportar_assim(p, &saida, &pasta.join("tmp"), &pasta.join("sons"), None, &AtomicBool::new(false), &|_| {}, em_blocos).unwrap();
                let o = Command::new("ffmpeg").args(["-v", "error", "-i"]).arg(&saida).args(["-f", "rawvideo", "-pix_fmt", "gray", "-"]).output().unwrap().stdout;
                let vistos: Vec<i64> = o.chunks(320 * 180).map(|q| (0..10).map(|k| i64::from(q[90 * 320 + k * 32 + 16] > 125) << k).sum()).collect();
                (vistos, super::super::som::testes::pcm(&saida))
            };
            let clips = tapado(417, None);
            for fps in [25.0, 30.0] {
                p.destino.fps = fps;
                let imagem = |x: serde_json::Value| ["d-p0", "d-p1"].map(|id| { let mut x = x.clone(); x["clip_id"] = id.into(); serde_json::from_value(x).unwrap() }).to_vec();
                let perto = serde_json::json!({ "movimento": { "tipo": "fixar", "inicio_ms": 0, "fim_ms": 300, "quanto": 1.04, "foco": [0.5, 0.5], "alvo": [0.5, 0.5] } });
                for (nome, visual, em_blocos) in [
                    ("num ffmpeg só", vec![], false),
                    ("pelo motor", imagem(serde_json::json!({ "cantos": 20.0 })), false),
                    ("de mais perto", imagem(perto), false),
                    ("em blocos", imagem(serde_json::json!({ "cantos": 20.0 })), true),
                ] {
                    p.imagem.clips = visual;
                    // A fala inteira, como estava antes de se pôr o plano por cima.
                    let so_a_fala = crate::ia::por_cima::levantar(&clips, |_| true).0;
                    assert_eq!(so_a_fala.len(), 2);
                    p.linha_do_tempo.faixas[0].clips = so_a_fala.clone();
                    let (_, som) = fazer(&p, em_blocos);
                    p.linha_do_tempo.faixas[0].clips = clips.clone();
                    let (vistos, agora) = fazer(&p, em_blocos);
                    // O que se devia ver em cada instante, contado à mão: a cara, a mesa sem parar de 417 a 1807, e a cara onde ela já vai.
                    let certo = |i: usize| {
                        let t = i as f64 / fps * 1000.0;
                        let comeca = |ms: i64| (ms as f64 / 1000.0 * fps).round() as usize;
                        let em = |ms: f64| ((ms + FOLGA_DO_INSTANTE_MS) / 1000.0 * n as f64 / d as f64).floor() as i64;
                        if i < comeca(417) { 512 + em(t) } else if i < comeca(1807) { em(212.0 + (t - 417.0).max(0.0)) } else { 512 + em(2298.0 + (t - 1807.0).max(0.0)) }
                    };
                    let devia: Vec<i64> = (0..(2.4 * fps) as usize).map(certo).collect();
                    assert_eq!(vistos, devia, "{n}/{d} → {fps} ({nome})");
                    assert!(agora.len() == som.len() && agora.iter().zip(&som).all(|(a, b)| (a - b).abs() < 1e-3), "{n}/{d} → {fps} ({nome}): o som mudou");
                }
            }
        }
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Escreve a carta, as tabelas que o visor recebe e o que a exportação faz com elas, para o
    /// `scripts/comparar-imagem/comparar.mjs` as passar pelo programa do visor. Só corre a pedido dele.
    #[test]
    #[ignore = "é chamado por scripts/comparar-imagem/comparar.mjs"]
    fn escrever_a_referencia_do_visor() {
        let pasta = PathBuf::from(std::env::var("HN_REFERENCIA").expect("HN_REFERENCIA = pasta de saída"));
        let (mut p, _) = carta(&pasta).expect("falta o ffmpeg");
        let f = crate::camadas::de_prova(&pasta, &p.brutos[0], 500);
        std::fs::write(pasta.join("mascara"), crate::camadas::fotogramas_para_o_visor(&f, &[3]).unwrap()).unwrap();
        for (nome, cor, i) in casos() {
            std::fs::write(pasta.join(format!("{nome}.tabelas")), imagem::tabelas::para_o_visor(cor, Some(i.clone()), false)).unwrap();
            p.linha_do_tempo.faixas[0].clips[0].cor = cor;
            p.imagem.clips = vec![i];
            std::fs::write(pasta.join(format!("{nome}.rgb")), como_exporta(&p, &pasta, 3)).unwrap();
            std::fs::write(pasta.join(format!("{nome}.quadros")), imagem::quadros_para_o_visor(&p, "c")).unwrap();
        }
        // Um plano por cima de quem fala, que atravessa um corte da fala: o visor diz que ficheiro e que fotograma se vêem, e têm de ser estes.
        let q = com_por_cima(&pasta, &p);
        std::fs::write(pasta.join("por-cima.json"), serde_json::to_vec(&q).unwrap()).unwrap();
        for c in camaras::imagens(&q) {
            std::fs::write(pasta.join(format!("por-cima-{}.tabelas", c.id)), imagem::tabelas::para_o_visor(c.cor, imagem::do_clip(&q, &c), false)).unwrap();
            std::fs::write(pasta.join(format!("por-cima-{}.quadros", c.id)), imagem::quadros_para_o_visor(&q, &c.id)).unwrap();
        }
        // O último e o primeiro de cada plano, e um a meio.
        for n in [12, 13, 29, 30, 40, 53, 54] {
            std::fs::write(pasta.join(format!("por-cima-{n}.rgb")), como_exporta(&q, &pasta, n)).unwrap();
        }
        // Um bruto deitado, com o recorte de cada plano.
        let (mut p, _) = carta_de(&pasta, "deitada", 854).unwrap();
        for (nome, cor, i) in casos_deitados() {
            std::fs::write(pasta.join(format!("{nome}.tabelas")), imagem::tabelas::para_o_visor(cor, Some(i.clone()), false)).unwrap();
            p.linha_do_tempo.faixas[0].clips[0].cor = cor;
            p.imagem.clips = vec![i];
            std::fs::write(pasta.join(format!("{nome}.rgb")), como_exporta(&p, &pasta, 3)).unwrap();
            std::fs::write(pasta.join(format!("{nome}.quadros")), imagem::quadros_para_o_visor(&p, "c")).unwrap();
        }
        // As transições: da carta para a mesma ao contrário e com os canais trocados, em quatro instantes de cada.
        std::fs::write(pasta.join("neutro.tabelas"), imagem::tabelas::para_o_visor(None, None, false)).unwrap();
        let carta = std::fs::read(pasta.join("carta.rgb")).unwrap();
        let n = 270 * 480;
        let outra: Vec<u8> = (0..n).rev().flat_map(|k| [carta[3 * k + 2], carta[3 * k], carta[3 * k + 1]]).collect();
        std::fs::write(pasta.join("outra.rgb"), &outra).unwrap();
        let gbrp = |v: &[u8]| -> Vec<u8> { [1, 2, 0].iter().flat_map(|&c| (0..n).map(move |k| (k, c))).map(|(k, c)| v[3 * k + c]).collect() };
        use imagem::transicoes::{juntar, Codigo, Janela};
        for (nome, codigo, direcao) in [("movimento", Codigo::Movimento, 180.0), ("movimento-baixo", Codigo::Movimento, 90.0), ("aproximacao", Codigo::Aproximacao, 0.0), ("foco", Codigo::Foco, 0.0), ("luz", Codigo::Luz, 20.0)] {
            let j = Janela {
                clip_id: "c".into(), sai_id: "a".into(), codigo, inicio_ms: 0.0, corte_ms: 0.0, fim_ms: 0.0, inicio: 10, corte: 20, fim: 34, direcao, centro: [0.4, 0.55], aceleracao: 4.0,
            };
            std::fs::write(pasta.join(format!("{nome}.janela")), serde_json::to_vec(&j).unwrap()).unwrap();
            for q in [13, 18, 20, 26] {
                let (mut fica, outro) = if q < 20 { (gbrp(&carta), gbrp(&outra)) } else { (gbrp(&outra), gbrp(&carta)) };
                juntar(&mut fica, &outro, 270, 480, &j, q);
                let f: Vec<u8> = (0..n).flat_map(|k| [fica[2 * n + k], fica[k], fica[n + k]]).collect();
                std::fs::write(pasta.join(format!("{nome}-{q}.rgb")), f).unwrap();
            }
            if codigo == Codigo::Aproximacao {
                // Dois planos do mesmo bruto deitado, cada um com o seu recorte.
                std::fs::write(pasta.join("recortes.janela"), serde_json::to_vec(&j).unwrap()).unwrap();
                let [um, outro] = ["recorte", "recorte-na-borda"].map(|n| gbrp(&std::fs::read(pasta.join(format!("{n}.rgb"))).unwrap()));
                for q in [13, 18, 20, 26] {
                    let (mut fica, sai) = if q < 20 { (um.clone(), &outro) } else { (outro.clone(), &um) };
                    juntar(&mut fica, sai, 270, 480, &j, q);
                    let f: Vec<u8> = (0..n).flat_map(|k| [fica[2 * n + k], fica[k], fica[n + k]]).collect();
                    std::fs::write(pasta.join(format!("recortes-{q}.rgb")), f).unwrap();
                }
            }
        }
        for (k, chave) in ["estrela", "nome|#E60F7D|Açaí 12", "titulo|#FFFFFF|NOVO"].iter().enumerate() {
            std::fs::write(pasta.join(format!("folha-{k}")), imagem::folha_para_o_visor(chave, 270)).unwrap();
        }
    }

    /// O vídeo que passa pelo motor sai com as mesmas imagens, a mesma duração e a cor do que o motor fez; sem
    /// acabamento nenhum continua a fazer-se num ffmpeg só.
    #[test]
    fn exporta_pelo_motor_da_imagem() {
        let pasta = std::env::temp_dir().join(format!("hn-pelo-motor-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let Some((mut p, _)) = carta(&pasta) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
        // Dois clips com contas que não dão imagens certas, e só o segundo com acabamento.
        let clip = |id: &str, posicao: i64, dura: i64| Clip { id: id.into(), bruto_id: "b".into(), entrada_ms: 0, saida_ms: dura, posicao_ms: posicao, velocidade: 1.0, cor: None, camara: None, por_cima: None };
        p.linha_do_tempo.faixas[0].clips = vec![clip("a", 0, 417), clip("c", 417, 511)];
        let cor = casos().pop().unwrap().2;
        let referencia = {
            let mut q = p.clone();
            q.linha_do_tempo.faixas[0].clips.remove(0);
            q.imagem.clips = vec![crate::projecto::ImagemDoClip { grao: 0.0, ..cor.clone() }];
            como_exporta(&q, &pasta, 3)
        };
        p.imagem.clips = vec![crate::projecto::ImagemDoClip { grao: 0.0, ..cor }];
        let saida = pasta.join("final.mp4");
        exportar(&p, &saida, &pasta.join("tmp"), None, &AtomicBool::new(false), &|_| {}).unwrap();
        let o = Command::new("ffmpeg").args(["-v", "error", "-i"]).arg(&saida)
            .args(["-vf", "scale=in_color_matrix=bt709:in_range=tv,format=rgb24", "-fps_mode", "passthrough", "-f", "rawvideo", "-"]).output().unwrap();
        let tamanho = 270 * 480 * 3;
        assert_eq!(o.stdout.len() / tamanho, 28, "0,928 s a 30 fps");
        assert_eq!(etiquetas_de_cor(&saida), "tv,bt709,bt709,bt709");
        // Longe dos contornos finos (o 4:2:0 mistura-os), a cor é a do motor.
        let ver = |f: &[u8], x: usize, y: usize| -> [f64; 3] { std::array::from_fn(|i| f[(y * 270 + x) * 3 + i] as f64) };
        let ultimo = &o.stdout[27 * tamanho..];
        for (x, y) in [(60, 40), (135, 40), (200, 40), (60, 200), (200, 200), (135, 120)] {
            let (a, b) = (ver(ultimo, x, y), ver(&referencia, x, y));
            assert!(a.iter().zip(b).all(|(a, b)| (a - b).abs() <= 6.0), "({x}, {y}): {a:?} em vez de {b:?}");
        }
        // O primeiro clip não tem nada: o cinzento da carta fica como estava.
        assert!((ver(&o.stdout, 135, 40)[0] - 128.0).abs() <= 3.0, "{:?}", ver(&o.stdout, 135, 40));
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// De um bruto deitado sai a parte que o recorte de cada plano manda: sem motor, com ele, e quando ele lê o bruto em grande.
    #[test]
    fn o_recorte_de_cada_plano_sai_no_video() {
        use crate::projecto::{ImagemDoClip, Movimento, Recorte};
        let pasta = std::env::temp_dir().join(format!("hn-recorte-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let Some(mut b) = bruto_de_teste(&pasta, 30, 1) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
        // Cinzento, com um quadrado vermelho a um quarto da largura e outro azul encostado à direita.
        let f = pasta.join("deitado.mp4");
        let vf = "drawbox=x=280:y=380:w=200:h=200:color=red:t=fill,drawbox=x=1320:y=380:w=200:h=200:color=blue:t=fill";
        assert!(Command::new("ffmpeg").args(["-v", "error", "-y", "-f", "lavfi", "-i", "color=gray:size=1520x960:rate=30:duration=2", "-vf", vf, "-c:v", "libx264", "-pix_fmt", "yuv420p"]).arg(&f).status().unwrap().success());
        b.original.caminho = f.to_string_lossy().into();
        (b.media.largura, b.media.altura, b.media.duracao_ms, b.media.audio) = (Some(1520), Some(960), 2000, None);
        let mut p = novo("recorte", None);
        (p.destino.largura, p.destino.altura) = (270, 480);
        p.brutos.push(b);
        let clip = |k: i64| Clip { id: format!("c{k}"), bruto_id: "b".into(), entrada_ms: 0, saida_ms: 200, posicao_ms: k * 200, velocidade: 1.0, cor: None, camara: None, por_cima: None };
        let em = |k: i64, x: f64| ImagemDoClip { clip_id: format!("c{k}"), recorte: Some(Recorte { centro: [x, 0.5], bruto_id: "b".into(), por: "ia".into() }), ..Default::default() };
        let perto = Movimento { tipo: "fixar".into(), fim_ms: 200, quanto: 1.5, foco: [0.25, 0.5], por: "ia".into(), ..Default::default() };
        // O meio, a marca vermelha, a borda direita e, só com o motor, outra vez a vermelha de mais perto.
        for com_motor in [false, true] {
            p.linha_do_tempo.faixas[0].clips = (0..if com_motor { 4 } else { 3 }).map(clip).collect();
            p.imagem.clips = vec![em(1, 0.25), em(2, 1.0)];
            if com_motor {
                p.imagem.clips.push(ImagemDoClip { movimento: Some(perto.clone()), ..em(3, 0.25) });
            }
            let saida = pasta.join("final.mp4");
            exportar(&p, &saida, &pasta.join("tmp"), None, &AtomicBool::new(false), &|_| {}).unwrap();
            let o = Command::new("ffmpeg").args(["-v", "error", "-i"]).arg(&saida)
                .args(["-vf", "scale=in_color_matrix=bt709:in_range=tv,format=rgb24", "-fps_mode", "passthrough", "-f", "rawvideo", "-"]).output().unwrap().stdout;
            // A meio de cada plano: de que coluna a que coluna vai a marca, na linha do meio.
            let marca = |k: usize, canal: usize| {
                let q = &o[(k * 6 + 3) * 270 * 480 * 3..];
                let dela = |x: &usize| { let c = &q[(240 * 270 + x) * 3..][..3]; c[canal] > 170 && c[(canal + 1) % 3] < 90 };
                ((0..270).find(dela), (0..270).rfind(dela))
            };
            assert_eq!((marca(0, 0), marca(0, 2)), ((None, None), (None, None)), "sem recorte vê-se o meio");
            let perto_de = |v: (Option<usize>, Option<usize>), (de, ate): (i64, i64)| matches!(v, (Some(a), Some(b)) if (a as i64 - de).abs() <= 2 && (b as i64 - ate).abs() <= 2);
            assert!(perto_de(marca(1, 0), (85, 184)), "{:?}", marca(1, 0));
            assert!(perto_de(marca(2, 2), (170, 269)), "{:?}", marca(2, 2));
            if com_motor {
                assert!(perto_de(marca(3, 0), (60, 209)), "{:?}", marca(3, 0));
            }
        }
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Cancelar a meio, com os dois ffmpeg a trabalhar, pára depressa e não deixa restos.
    #[test]
    fn cancelar_pelo_motor_da_imagem() {
        let pasta = std::env::temp_dir().join(format!("hn-cancelar-motor-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let Some(b) = bruto_de_teste(&pasta, 30, 60) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
        let mut p = novo("cancelar", None);
        (p.destino.largura, p.destino.altura) = (270, 480);
        p.brutos.push(b);
        p.linha_do_tempo.faixas[0].clips = vec![Clip { id: "c".into(), bruto_id: "b".into(), entrada_ms: 0, saida_ms: 60_000, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }];
        p.imagem.clips = vec![crate::projecto::ImagemDoClip { clip_id: "c".into(), cantos: 50.0, ..Default::default() }];
        let saida = pasta.join("final.mp4");
        let cancelar = AtomicBool::new(false);
        let r = exportar(&p, &saida, &pasta.join("tmp"), None, &cancelar, &|_| cancelar.store(true, Ordering::Relaxed));
        assert_eq!(r.unwrap_err(), CANCELADA);
        assert!(!saida.exists() && !caminho_parcial(&saida).exists());
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Defeito 4: curvas que o editor não sabe converter não podem sair sem conversão e sem aviso.
    #[test]
    fn curvas_sem_conversao_sao_recusadas() {
        let pasta = std::env::temp_dir().join(format!("hn-curvas-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let Some(mut p) = projecto_curto(&pasta) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
        for ma in ["hlg", "s-log2", "pq", "curva-inventada"] {
            p.brutos[0].media.cor.curva = Some(ma.into());
            let v = verificar(&p);
            assert!(v.iter().any(|m| m.contains("bruto.mp4") && m.contains("ainda não")), "{ma}: {v:?}");
        }
        for boa in ["s-log3", "rec709", "s-cinetone"] {
            p.brutos[0].media.cor.curva = Some(boa.into());
            assert!(verificar(&p).is_empty(), "{boa}: {:?}", verificar(&p));
        }
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Defeito 5: exportar para cima de um bruto apagava o original.
    #[test]
    fn nunca_grava_por_cima_de_um_bruto() {
        let pasta = std::env::temp_dir().join(format!("hn-porcima-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(pasta.join("sub")).unwrap();
        let Some(p) = projecto_curto(&pasta) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
        let original = pasta.join("bruto.mp4");
        let antes = std::fs::read(&original).unwrap();
        // O mesmo ficheiro, escrito de outra maneira.
        let r = exportar(&p, &pasta.join("sub").join("..").join("bruto.mp4"), &pasta.join("tmp"), None, &AtomicBool::new(false), &|_| {});
        assert!(std::fs::read(&original).unwrap() == antes, "o bruto original foi alterado");
        assert!(r.unwrap_err().contains("bruto"));
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// A música pode vir de um .mp4: exportar com o nome dela não a pode apagar (nem com a faixa em mudo).
    #[test]
    fn nunca_grava_por_cima_da_musica() {
        let pasta = std::env::temp_dir().join(format!("hn-porcima-musica-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let Some(mut p) = projecto_curto(&pasta) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
        let mus = pasta.join("musica.mp4");
        assert!(Command::new("ffmpeg").args(["-v", "error", "-f", "lavfi", "-i", "sine=d=3", "-c:a", "aac"]).arg(&mus).status().unwrap().success());
        let antes = std::fs::read(&mus).unwrap();
        musica::definir(&mut p, Some(musica::ler(&mus).unwrap()));
        for mudo in [false, true] {
            p.linha_do_tempo.faixas.last_mut().unwrap().mudo = mudo;
            let r = exportar(&p, &mus, &pasta.join("tmp"), None, &AtomicBool::new(false), &|_| {});
            assert!(std::fs::read(&mus).unwrap() == antes, "a música foi alterada (mudo: {mudo})");
            assert!(r.unwrap_err().contains("é a música"));
        }
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Defeito 5: uma exportação que falha não estraga a exportação anterior nem deixa restos.
    #[test]
    fn falha_nao_estraga_o_ficheiro_anterior() {
        let pasta = std::env::temp_dir().join(format!("hn-falha-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let Some(mut p) = projecto_curto(&pasta) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
        let saida = pasta.join("final.mp4");
        std::fs::write(&saida, b"versao anterior").unwrap();
        // Medidas pares mas impossíveis para o H.264: a 2.ª passagem falha.
        p.destino.largura = 40_000;
        assert!(exportar(&p, &saida, &pasta.join("tmp"), None, &AtomicBool::new(false), &|_| {}).is_err());
        assert_eq!(std::fs::read(&saida).unwrap(), b"versao anterior");
        let restos: Vec<_> = std::fs::read_dir(&pasta).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().contains(".parte.")).collect();
        assert!(restos.is_empty(), "{restos:?}");
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Defeito 16: cancelar mata o ffmpeg depressa, não deixa restos e mantém a exportação anterior.
    #[test]
    fn cancelar_para_e_nao_deixa_restos() {
        let pasta = std::env::temp_dir().join(format!("hn-cancelar-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let mut p = novo("cancelar", None);
        let Some(b) = bruto_de_teste(&pasta, 30, 60) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
        p.brutos.push(b);
        p.linha_do_tempo.faixas[0].clips = vec![Clip { id: "c".into(), bruto_id: "b".into(), entrada_ms: 0, saida_ms: 60_000, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }];
        let saida = pasta.join("final.mp4");
        std::fs::write(&saida, b"versao anterior").unwrap();
        let cancelar = AtomicBool::new(false);
        // Cancela assim que a 2.ª passagem dá o primeiro sinal de progresso.
        let r = exportar(&p, &saida, &pasta.join("tmp"), None, &cancelar, &|_| cancelar.store(true, Ordering::Relaxed));
        assert_eq!(r.unwrap_err(), CANCELADA);
        assert_eq!(std::fs::read(&saida).unwrap(), b"versao anterior");
        assert!(!caminho_parcial(&saida).exists());
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Se o nome final não se puder gravar (vídeo antigo aberto no leitor), o render não se perde: fica com outro nome.
    #[test]
    fn nome_ocupado_guarda_ao_lado() {
        let pasta = std::env::temp_dir().join(format!("hn-ocupado-{}", crate::projecto::novo_id()));
        // Uma pasta com coisas dentro, no sítio do ficheiro: o `rename` falha como falharia com o ficheiro preso.
        std::fs::create_dir_all(pasta.join("final.mp4").join("x")).unwrap();
        let Some(p) = projecto_curto(&pasta) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
        std::fs::write(pasta.join("final (2).mp4"), b"outro").unwrap();
        let r = exportar(&p, &pasta.join("final.mp4"), &pasta.join("tmp"), None, &AtomicBool::new(false), &|_| {}).unwrap();
        assert!(r.ficheiro.ends_with("final (3).mp4"), "{}", r.ficheiro);
        assert!(duracao_stream(Path::new(&r.ficheiro), "v:0") > 0.5);
        assert_eq!(std::fs::read(pasta.join("final (2).mp4")).unwrap(), b"outro");
        assert!(!pasta.join("final.parte.mp4").exists());
        std::fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn sem_nome_livre_o_parcial_nao_se_apaga() {
        let pasta = std::env::temp_dir().join(format!("hn-semnome-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let parcial = pasta.join("final.parte.mp4");
        std::fs::write(&parcial, b"video pronto").unwrap();
        // A pasta de destino não existe: falham o nome pedido e todos os alternativos.
        let e = guardar_pronto(Parcial(parcial.clone()), &pasta.join("nao-existe").join("final.mp4")).unwrap_err();
        assert!(e.contains("final.parte.mp4"), "{e}");
        assert_eq!(std::fs::read(&parcial).unwrap(), b"video pronto");
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// O mesmo cinzento S-Log3 (CV 420 em 10 bits = 105 em 8) dá a mesma saída com o ficheiro marcado `tv` ou `pc`.
    #[test]
    fn slog3_nao_depende_da_etiqueta_de_gama() {
        let pasta = std::env::temp_dir().join(format!("hn-gama-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        std::fs::write(pasta.join("sgamut3cine.cube"), cor::lut_cube(Some("s-gamut3.cine"), 33)).unwrap();
        let mut ys = Vec::new();
        for (nome, completa) in [("tv", "0"), ("pc", "1")] {
            let Some(mut b) = bruto_de_teste(&pasta, 30, 1) else { eprintln!("sem ffmpeg/libx264: ignorado"); return };
            let f = pasta.join(format!("{nome}.mp4"));
            let ok = Command::new("ffmpeg")
                .args(["-v", "error", "-i", &b.original.caminho, "-vf", "geq=lum=105:cb=128:cr=128", "-c:v", "libx264", "-qp", "1",
                       "-bsf:v", &format!("h264_metadata=video_full_range_flag={completa}")])
                .arg(&f).status().unwrap();
            assert!(ok.success());
            b.original.caminho = f.to_string_lossy().into();
            b.media.cor.curva = Some("s-log3".into());
            b.media.bits = Some(8);
            let mut p = novo("gama", None);
            p.brutos.push(b);
            p.linha_do_tempo.faixas[0].clips = vec![Clip { id: "c".into(), bruto_id: "b".into(), entrada_ms: 0, saida_ms: 500, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }];
            let g = grafo(&p, &clips_de_video(&p), &["b".into()], &|_| Some(0), true, false, &[], 0, "anull");
            let o = Command::new("ffmpeg").current_dir(&pasta)
                .args(["-v", "error", "-i", &p.brutos[0].original.caminho, "-filter_complex", &g, "-map", "[vout]", "-frames:v", "1",
                       "-f", "rawvideo", "-pix_fmt", "yuv420p", "-", "-map", "[aout]", "-f", "null", "/dev/null"])
                .output().unwrap();
            assert!(!o.stdout.is_empty(), "{}", String::from_utf8_lossy(&o.stderr));
            ys.push(o.stdout[1080 * 960 + 540] as i32);
        }
        eprintln!("cinzento médio, tv e pc: {ys:?}");
        assert!((ys[0] - ys[1]).abs() <= 1, "{ys:?}");
        // 41% em gama legal: 16 + 0,409 × 219 ≈ 106.
        assert!((ys[0] - 106).abs() <= 2, "{ys:?}");
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Volume (dB RMS) de um trecho de um ficheiro.
    fn rms_db(f: &str, inicio: f64, segundos: f64) -> f64 {
        let o = Command::new("ffmpeg")
            .args(["-v", "error", "-ss", &inicio.to_string(), "-t", &segundos.to_string(), "-i", f, "-vn", "-ac", "1", "-f", "f32le", "-"])
            .output().unwrap();
        let v: Vec<f64> = o.stdout.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]) as f64).collect();
        10.0 * (v.iter().map(|x| x * x).sum::<f64>() / v.len().max(1) as f64 + 1e-12).log10()
    }

    /// O volume sobe por igual do princípio ao fim: fala forte, fala fraca e o ruído da sala nas pausas. O loudnorm
    /// caía no modo dinâmico (o pico ou o LRA não deixavam o linear) e as pausas subiam e desciam.
    #[test]
    fn volume_com_ganho_igual_do_principio_ao_fim() {
        let pasta = std::env::temp_dir().join(format!("hn-volume-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        // De 4 em 4 s: 3 s de «fala» em sílabas e 1 s de pausa com ruído de sala; fraca dos 8 aos 16 s; estalos de
        // pico alto uma vez por segundo durante a fala.
        let som = "aevalsrc='if(lt(mod(t,4),3),0.1*if(between(t,8,16),0.15,1)*sin(2*PI*300*t)*(0.55+0.45*sin(2*PI*4*t))\
                   +if(lt(mod(t,1),0.004),0.6*sin(2*PI*900*t),0),0)+0.001*sin(2*PI*220*t)':s=48000:d=24";
        let f = pasta.join("fala.mp4");
        let ok = Command::new("ffmpeg")
            .args(["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=30", "-f", "lavfi", "-i", som, "-t", "24", "-pix_fmt",
                   "yuv420p", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-b:a", "256k"])
            .arg(&f).status();
        if !matches!(ok, Ok(s) if s.success()) { eprintln!("sem ffmpeg/libx264: ignorado"); return }
        let Some(mut p) = projecto_curto(&pasta) else { return };
        p.brutos[0].original.caminho = f.to_string_lossy().into();
        p.brutos[0].media.duracao_ms = 24_000;
        p.linha_do_tempo.faixas[0].clips[0].saida_ms = 24_000;
        (p.destino.largura, p.destino.altura) = (180, 320); // só interessa o som
        let saida = pasta.join("final.mp4");
        exportar(&p, &saida, &pasta.join("tmp"), None, &AtomicBool::new(false), &|_| {}).unwrap();
        let (antes, depois) = (f.to_string_lossy().into_owned(), saida.to_string_lossy().into_owned());
        let ganho = |t: f64| rms_db(&depois, t, 0.6) - rms_db(&antes, t, 0.6);
        let pausas: Vec<f64> = [3.3, 7.3, 11.3, 15.3, 19.3].iter().map(|&t| ganho(t)).collect();
        let o = Command::new("ffmpeg").args(["-hide_banner", "-nostats", "-i", &depois, "-vn", "-af", "loudnorm=print_format=json", "-f", "null", "-"]).output().unwrap();
        let m = medida_do_loudnorm(&String::from_utf8_lossy(&o.stderr)).unwrap();
        let (i, tp): (f64, f64) = (m.input_i.parse().unwrap(), m.input_tp.parse().unwrap());
        eprintln!("ganho nas pausas {pausas:.1?} · {i} LUFS · pico {tp} dBTP");
        let (min, max) = pausas.iter().fold((f64::MAX, f64::MIN), |(a, b), &x| (a.min(x), b.max(x)));
        assert!(max - min < 1.0, "o ganho varia nas pausas: {pausas:.1?}");
        assert!((i + 14.0).abs() <= 1.0, "{i} LUFS");
        assert!(tp <= -0.9, "pico {tp} dBTP");
        std::fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn atempo_encadeia() {
        assert_eq!(atempo(0.25), "atempo=0.5,atempo=0.500000");
        assert_eq!(atempo(1.5), "atempo=1.500000");
    }

    /// Exportação de ponta a ponta com o ffmpeg do PATH: um bruto «log» 4K horizontal com som → 1080×1920, −14 LUFS.
    #[test]
    fn exporta_de_ponta_a_ponta() {
        let pasta = std::env::temp_dir().join(format!("hn-exportar-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let bruto = pasta.join("C0001.MP4");
        let ok = Command::new("ffmpeg")
            .args(["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=25", "-f", "lavfi", "-i",
                   "sine=frequency=300:sample_rate=48000,volume=0.05", "-t", "4", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-shortest"])
            .arg(&bruto)
            .status();
        if !matches!(ok, Ok(s) if s.success()) {
            eprintln!("ffmpeg com libx264 indisponível: teste ignorado");
            return;
        }
        let mut p = novo("teste", None);
        p.brutos.push(Bruto {
            id: "b".into(), nome: "C0001.MP4".into(),
            original: Original { caminho: bruto.to_string_lossy().into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
            comprimido: None,
            media: Media { duracao_ms: 4000, largura: Some(1280), altura: Some(720),
                           cor: Cor { curva: Some("s-log3".into()), gamut: Some("s-gamut3.cine".into()), fonte: None },
                           audio: Some(crate::projecto::AudioInfo { canais: 1, taxa_hz: 48000, codec: None }), ..Default::default() },
            claquete: None,
        ruido_da_sala: None,
        });
        p.corte.transcricoes.push(Transcricao { bruto_id: "b".into(), motor: "t".into(), feita_em: String::new(), lingua: None, silencios_ms: vec![], claude: None,
            palavras: vec![Palavra { texto: "olá".into(), inicio_ms: 200, fim_ms: 600, confianca: None }] });
        p.linha_do_tempo.faixas[0].clips = vec![
            Clip { id: "c1".into(), bruto_id: "b".into(), entrada_ms: 0, saida_ms: 1000, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None },
            Clip { id: "c2".into(), bruto_id: "b".into(), entrada_ms: 2000, saida_ms: 3000, posicao_ms: 1000, velocidade: 1.0, cor: None, camara: None, por_cima: None },
        ];
        let saida = pasta.join("final.mp4");
        // Render a partir do ficheiro do projecto, como faria um computador de render.
        let proj = pasta.join("teste.hnestudio");
        crate::projecto::gravar(&proj, &p).unwrap();
        let r = exportar_ficheiro(&proj, &saida, &pasta.join("tmp"), None, &AtomicBool::new(false), &|_| {}).unwrap();
        assert_eq!(r.legendas, 1);
        let media = super::super::sondar::sondar(&saida).unwrap();
        assert_eq!((media.largura, media.altura), (Some(1080), Some(1920)));
        assert_eq!(etiquetas_de_cor(&saida), "tv,bt709,bt709,bt709");
        assert!((media.duracao_ms - 2000).abs() < 150, "duração {}", media.duracao_ms);
        // Volume final medido de novo: −14 ± 1 LUFS.
        let m = Command::new("ffmpeg").args(["-hide_banner", "-nostats", "-i"]).arg(&saida)
            .args(["-af", "ebur128", "-f", "null", "-"]).output().unwrap();
        let t = String::from_utf8_lossy(&m.stderr);
        let i: f64 = t.rsplit("I:").next().unwrap().split_whitespace().next().unwrap().parse().unwrap();
        assert!((i + 14.0).abs() < 1.0, "volume final {i} LUFS");
        if std::env::var("HN_MANTER").is_ok() {
            eprintln!("ficou em {}", pasta.display());
        } else {
            std::fs::remove_dir_all(pasta).unwrap();
        }
    }
}
