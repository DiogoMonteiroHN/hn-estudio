//! Tirar um vídeo curto de uma gravação comprida (`ia/curtos.rs`): corta-se do original só o bocado escolhido e faz-se um projecto com ele. Assim
//! só esse minuto se vê, se mede, se paga e se copia, e o resto do editor não sabe que houve uma gravação de hora e meia.
//!
//! A imagem não se volta a comprimir. Por isso não pode começar onde se quer: começa no fotograma inteiro que vem antes (`Corte::de_s`). O que
//! está entre ele e a primeira palavra fica no ficheiro, com o som calado, e sai do vídeo como uma pausa do princípio. O som passa a PCM, para
//! começar mesmo onde a imagem começa. Medido a 26/12/2026 em nove ficheiros (H.264 e HEVC, 24 a 59,94 imagens, 4:2:2 de 10 bits, MKV, telemóvel
//! rodado): todos os fotogramas iguais aos do original e o som no sítio, com 1 ms no pior (um MKV, que só guarda milésimos).

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::Deserialize;
use tauri::Manager;

use super::{arquivo, espaco, ferramentas, importar, pesado, sugerir};
use crate::projecto::camaras::Gravacao;
use crate::projecto::ia::Curto;
use crate::projecto::{novo, novo_id, Bruto, Destino, Objectivo, Origem, Palavra, Peca, Projecto, TextoCorrigido, Transcricao};

/// O respiro que se guarda antes da primeira palavra e depois da última, se ninguém estiver a falar.
const ANTES_MS: i64 = 400;
const DEPOIS_MS: i64 = 900;
/// Entre a palavra de fora e o que se deixa ouvir.
const FOLGA_MS: i64 = 30;
/// A imagem corta-se um pouco depois do fim: as últimas podem vir com falhas, porque não estão escritas pela ordem em que se vêem.
const SOBRA_MS: f64 = 150.0;
/// Menos do que isto de uma câmara não dá para a mostrar.
const CAMARA_MINIMA_MS: f64 = 1000.0;
/// Num ficheiro que não se sabe onde tem os fotogramas inteiros, até onde se procura para trás.
const PROCURA_S: f64 = 12.0;

/// Onde se ouve, no bruto do som: o respiro à volta das palavras, sem apanhar as de fora.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Margens {
    pub de_ms: i64,
    pub ate_ms: i64,
}

pub fn margens(palavras: &[Palavra], c: &Curto, duracao_ms: i64) -> Margens {
    let antes = palavras.iter().filter(|w| w.fim_ms <= c.inicio_ms).map(|w| w.fim_ms).max().map_or(0, |f| f + FOLGA_MS);
    let depois = palavras.iter().filter(|w| w.inicio_ms >= c.fim_ms).map(|w| w.inicio_ms).min().map_or(i64::MAX, |i| i - FOLGA_MS);
    let acaba = if duracao_ms > 0 { duracao_ms } else { i64::MAX };
    Margens { de_ms: (c.inicio_ms - ANTES_MS).max(antes).clamp(0, c.inicio_ms), ate_ms: (c.fim_ms + DEPOIS_MS).min(acaba).min(depois).max(c.fim_ms) }
}

/// O que se tira de um ficheiro, em ms dele.
#[derive(Debug, Clone, PartialEq)]
pub struct APedir {
    pub bruto_id: String,
    pub de_ms: f64,
    pub ate_ms: f64,
}

/// Os ficheiros de que é preciso um bocado: o que dá o som e, numa aula com várias câmaras, o que cada uma estava a gravar.
pub fn a_pedir(p: &Projecto, c: &Curto, m: Margens) -> Vec<APedir> {
    let (de, ate) = (m.de_ms as f64, m.ate_ms as f64);
    let mut v = vec![APedir { bruto_id: c.bruto_id.clone(), de_ms: de, ate_ms: ate }];
    let Some((g, sua, som)) = crate::camaras::de(p, &c.bruto_id) else { return v };
    for f in g.camaras.iter().filter(|x| x.id != sua.id).flat_map(|x| &x.ficheiros).filter(|f| f.serve()) {
        let Some(b) = p.brutos.iter().find(|b| b.id == f.bruto_id) else { continue };
        let dela = |ms: f64| f.no_ficheiro(som.na_aula(ms)).clamp(0.0, b.media.duracao_ms as f64);
        if dela(ate) - dela(de) >= CAMARA_MINIMA_MS {
            v.push(APedir { bruto_id: b.id.clone(), de_ms: dela(de), ate_ms: dela(ate) });
        }
    }
    v
}

#[derive(Debug, Deserialize)]
struct Pacotes {
    #[serde(default)]
    packets: Vec<Pacote>,
    format: Option<Formato>,
}
#[derive(Debug, Deserialize)]
struct Pacote {
    pts_time: Option<String>,
    #[serde(default)]
    flags: String,
}
#[derive(Debug, Deserialize)]
struct Formato {
    start_time: Option<String>,
}

fn segundos(t: &Option<String>) -> Option<f64> {
    t.as_ref().and_then(|x| x.parse::<f64>().ok()).filter(|x| x.is_finite())
}

/// Os pacotes da imagem num intervalo, e onde o ficheiro diz que começa.
fn pacotes(f: &Path, intervalo: &str) -> Result<(Vec<(f64, bool)>, f64), String> {
    let o = ferramentas::comando("ffprobe")
        .args(["-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time,flags:format=start_time", "-read_intervals", intervalo, "-of", "json"])
        .arg(f)
        .output()
        .map_err(|e| format!("não consegui correr o ffprobe: {e}"))?;
    let x: Pacotes = serde_json::from_slice(&o.stdout).map_err(|_| "não consegui ler o vídeo".to_string())?;
    let comeca = x.format.as_ref().and_then(|f| segundos(&f.start_time)).unwrap_or(0.0);
    Ok((x.packets.iter().filter_map(|p| Some((segundos(&p.pts_time)?, p.flags.contains('K')))).collect(), comeca))
}

/// Quanto a imagem pode começar depois do som num ficheiro, em segundos.
const IMAGEM_ATRASADA_S: f64 = 1.0;

/// O último fotograma inteiro até este instante, em segundos do ficheiro (a contar do princípio dele, como o editor os conta), e quanto depois
/// disso aparece a primeira imagem: só não é zero no princípio de um ficheiro em que o som começa antes dela.
fn inteiro_antes(f: &Path, s: f64) -> Result<(f64, f64), String> {
    // Pedido um instante, o ficheiro abre no fotograma inteiro anterior: basta o primeiro pacote.
    let (primeiro, comeca) = pacotes(f, "%+#1")?;
    let alvo = s + comeca;
    let serve = |v: &[(f64, bool)]| v.iter().filter(|(t, k)| *k && *t <= alvo + 0.0005).map(|x| x.0).fold(None, |m: Option<f64>, t| Some(m.map_or(t, |m| m.max(t))));
    if let Some(t) = serve(&pacotes(f, &format!("{alvo:.6}%+#1"))?.0) {
        return Ok(((t - comeca).max(0.0), 0.0));
    }
    if let Some((t, _)) = primeiro.first().filter(|(t, k)| *k && *t > alvo && *t - comeca <= IMAGEM_ATRASADA_S) {
        return Ok((0.0, t - comeca));
    }
    // Há ficheiros sem índice, que abrem onde calha: lê-se o que está para trás.
    let (v, _) = pacotes(f, &format!("{:.6}%{:.6}", (alvo - PROCURA_S).max(comeca), alvo + 0.05))?;
    // E há os que, ao saltar, abrem no fotograma inteiro a seguir (MTS): perto do princípio serve o primeiro do ficheiro, que já se leu.
    let do_principio = || serve(&primeiro).filter(|t| alvo - t <= PROCURA_S);
    serve(&v).or_else(do_principio).map(|t| ((t - comeca).max(0.0), 0.0)).ok_or_else(|| "não encontrei onde começar a cortar este vídeo".into())
}

/// Um bocado já cortado.
#[derive(Debug, Clone)]
pub struct Corte {
    /// O bruto de onde saiu.
    pub bruto_id: String,
    pub novo: Bruto,
    /// O instante do bruto que é o zero do ficheiro novo, em ms.
    pub de_ms: f64,
}

/// Corta um bocado de um ficheiro para `pasta`, sem tocar na imagem. Se não ficar bem, não fica nada no disco.
pub fn cortar(f: &Path, tem_imagem: bool, x: &APedir, pasta: &Path, nome: &str) -> Result<(PathBuf, f64), String> {
    let (de, ate) = (x.de_ms / 1000.0, x.ate_ms / 1000.0);
    let (k, atraso) = if tem_imagem { inteiro_antes(f, de)? } else { (de, 0.0) };
    let calar = format!(
        "aresample=async=1:first_pts=0,afade=t=in:st={:.3}:d=0.015,afade=t=out:st={:.3}:d=0.03",
        (de - k - 0.015).max(0.0),
        (ate - k - 0.03).max(0.0)
    );
    let mut erro = String::new();
    // O MKV é para o que não cabe num MOV (um ecrã gravado em VP9, por exemplo).
    for extensao in if tem_imagem { &["mov", "mkv"][..] } else { &["wav"][..] } {
        let saida = pasta.join(format!("{nome}.{extensao}"));
        let mut c = ferramentas::comando("ffmpeg");
        c.args(["-v", "error", "-nostdin", "-y", "-ss", &format!("{k:.6}"), "-i"]).arg(f).args(["-t", &format!("{:.3}", ate - k + SOBRA_MS / 1000.0)]);
        if tem_imagem {
            c.args(["-map", "0:v:0", "-c:v", "copy", "-video_track_timescale", "90000"]);
        }
        c.args(["-map", if tem_imagem { "0:a:0?" } else { "0:a:0" }, "-af", &calar, "-c:a", "pcm_s24le"]).arg(&saida);
        let o = c.output().map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
        let comeca_bem = || !tem_imagem || pacotes(&saida, "%+#1").is_ok_and(|(v, _)| v.first().is_some_and(|(t, k)| *k && (-0.002..atraso + 0.002).contains(t)));
        if o.status.success() && comeca_bem() {
            return Ok((saida, k * 1000.0));
        }
        erro = String::from_utf8_lossy(&o.stderr).lines().last().unwrap_or("o bocado não começa onde devia").trim().to_string();
        let _ = std::fs::remove_file(&saida);
    }
    Err(format!("não consegui cortar este bocado do vídeo ({erro})"))
}

/// O que se disse no trecho, em tempo do ficheiro novo. O que se calou passa a silêncio.
fn transcricao(t: &Transcricao, c: &Curto, m: Margens, corte: &Corte) -> Transcricao {
    let k = corte.de_ms.round() as i64;
    let dura = corte.novo.media.duracao_ms;
    let silencios_ms = if t.silencios_ms.is_empty() {
        vec![]
    } else {
        let mut v: Vec<[i64; 2]> = t.silencios_ms.iter().map(|s| [s[0].max(m.de_ms) - k, s[1].min(m.ate_ms) - k]).filter(|s| s[1] > s[0]).collect();
        v.extend([[0, m.de_ms - k], [m.ate_ms - k, dura]].into_iter().filter(|s| s[1] > s[0]));
        v.sort_unstable();
        let mut juntos: Vec<[i64; 2]> = Vec::new();
        for s in v {
            match juntos.last_mut().filter(|u| s[0] <= u[1] + FOLGA_MS) {
                Some(u) => u[1] = u[1].max(s[1]),
                None => juntos.push(s),
            }
        }
        juntos
    };
    Transcricao {
        bruto_id: corte.novo.id.clone(),
        palavras: ditas(&t.palavras, c).map(|w| Palavra { inicio_ms: w.inicio_ms - k, fim_ms: w.fim_ms - k, ..w.clone() }).collect(),
        silencios_ms,
        // A IA lê-o outra vez, com as regras do que o vídeo passou a ser: uma aula e uma pessoa a falar não se cortam da mesma maneira.
        claude: None,
        ..t.clone()
    }
}

fn ditas<'a>(palavras: &'a [Palavra], c: &'a Curto) -> impl Iterator<Item = &'a Palavra> {
    palavras.iter().filter(|w| w.inicio_ms >= c.inicio_ms && w.fim_ms <= c.fim_ms)
}

/// O projecto do vídeo curto, ainda por gravar: os bocados cortados, o que se disse neles e o que da gravação continua a valer.
pub fn projecto(p: &Projecto, c: &Curto, caminho: &str, m: Margens, cortes: &[Corte]) -> Projecto {
    let do_som = cortes.iter().find(|x| x.bruto_id == c.bruto_id);
    // Uma gravação deitada (YouTube, aula) dá curtos ao alto.
    let ao_alto = p.destino.altura > p.destino.largura;
    let mut q = novo(&c.titulo, Some(if ao_alto { p.destino.clone() } else { Destino::reels() }));
    if ao_alto {
        q.cadencia_por = p.cadencia_por.clone();
    }
    q.peca = Peca { marca: p.peca.marca.clone(), ..q.peca };
    // Foi escolhido com isto à vista: não volta a mudar sozinho, por se ver um quadro ou ouvir uma aula.
    q.objectivo = Objectivo { codigo: c.objectivo.clone(), texto: String::new(), por: "davi".into() };
    q.brutos = cortes.iter().map(|x| x.novo.clone()).collect();
    q.legendas.estilo = p.legendas.estilo.clone();
    q.origem = Some(Origem { caminho: caminho.into(), titulo: p.peca.titulo.clone(), inicio_ms: c.inicio_ms, fim_ms: c.fim_ms, ..Default::default() });
    let Some(som) = do_som else { return q };
    let k = som.de_ms.round() as i64;
    if let Some(o) = &mut q.origem {
        o.bruto_id = som.novo.id.clone();
        o.ouve_se_ms = [(m.de_ms - k).max(0), m.ate_ms - k];
    }
    q.corte.transcricoes = p.corte.transcricoes.iter().filter(|t| t.bruto_id == c.bruto_id).map(|t| transcricao(t, c, m, som)).collect();
    q.legendas.textos = p
        .legendas
        .textos
        .iter()
        .filter(|x| x.bruto_id == c.bruto_id && (c.inicio_ms..c.fim_ms).contains(&x.inicio_ms))
        .map(|x| TextoCorrigido { bruto_id: som.novo.id.clone(), inicio_ms: x.inicio_ms - k, ..x.clone() })
        .collect();
    if let Some((g, _, som_na_aula)) = crate::camaras::de(p, &c.bruto_id) {
        q.gravacoes = vec![gravacao(g, cortes, som_na_aula.na_aula(som.de_ms))];
    }
    // Como fica um projecto depois de se ouvir: as pausas propostas, por decidir, e o trecho inteiro na linha do tempo.
    let a = crate::ia::objectivo::afinacao(&q);
    q.corte.sugestoes = sugerir::por_decidir(&q, &a);
    q.linha_do_tempo = sugerir::montar_linha_do_tempo(&q, &a);
    q
}

/// A mesma aula com os ficheiros já cortados; o tempo dela passa a contar do princípio do bocado do som.
fn gravacao(g: &Gravacao, cortes: &[Corte], zero_ms: f64) -> Gravacao {
    let novos: BTreeMap<&str, &Corte> = cortes.iter().map(|x| (x.bruto_id.as_str(), x)).collect();
    let mut g = g.clone();
    g.id = novo_id();
    for c in &mut g.camaras {
        c.ficheiros = c
            .ficheiros
            .iter()
            .filter_map(|f| {
                let x = novos.get(f.bruto_id.as_str())?;
                let mut n = f.clone();
                (n.bruto_id, n.inicio_ms) = (x.novo.id.clone(), f.na_aula(x.de_ms) - zero_ms);
                Some(n)
            })
            .collect();
    }
    g.camaras.retain(|c| !c.ficheiros.is_empty());
    g
}

fn curto<'a>(p: &'a Projecto, id: &str) -> Result<&'a Curto, String> {
    p.ia.curtos.iter().find(|c| c.id == id).ok_or_else(|| "esse vídeo curto já não está na lista".into())
}
fn bruto<'a>(p: &'a Projecto, id: &str) -> Result<&'a Bruto, String> {
    p.brutos.iter().find(|b| b.id == id).ok_or_else(|| "a gravação já não está no projecto".into())
}
/// De onde a onde houve imagem no bruto do som, à volta deste trecho; `None` = nenhum ficheiro o cobre do princípio ao fim. Com um gravador a dar o
/// som, um plano só tem imagem se couber inteiro num ficheiro de uma câmara (`camaras::trecho`), e um plano só com som não se exporta.
fn com_imagem(p: &Projecto, bruto_id: &str, de_ms: i64, ate_ms: i64) -> Option<(i64, i64)> {
    use crate::camaras::{tem_imagem, FOLGA_MS as FOLGA};
    if bruto(p, bruto_id).is_ok_and(tem_imagem) {
        return Some((0, i64::MAX));
    }
    let (g, sua, som) = crate::camaras::de(p, bruto_id)?;
    g.camaras
        .iter()
        .filter(|x| x.id != sua.id)
        .flat_map(|x| &x.ficheiros)
        .filter(|f| f.serve())
        .filter_map(|f| {
            let b = bruto(p, &f.bruto_id).ok().filter(|b| tem_imagem(b))?;
            Some((som.no_ficheiro(f.na_aula(0.0)), som.no_ficheiro(f.na_aula(b.media.duracao_ms as f64))))
        })
        .filter(|(i, f)| *i <= de_ms as f64 + FOLGA && *f >= ate_ms as f64 - FOLGA)
        .max_by(|a, b| (a.1 - a.0).total_cmp(&(b.1 - b.0)))
        .map(|(i, f)| (i.ceil() as i64, f.floor() as i64))
}
pub fn ve_se(p: &Projecto, bruto_id: &str, de_ms: i64, ate_ms: i64) -> bool {
    com_imagem(p, bruto_id, de_ms, ate_ms).is_some()
}

fn margens_de(p: &Projecto, c: &Curto) -> Result<Margens, String> {
    let palavras = p.corte.transcricoes.iter().find(|t| t.bruto_id == c.bruto_id).map(|t| t.palavras.as_slice()).unwrap_or_default();
    if ditas(palavras, c).next().is_none() {
        return Err("já não encontro o que se dizia neste trecho: procura outra vez os vídeos curtos".into());
    }
    let m = margens(palavras, c, bruto(p, &c.bruto_id)?.media.duracao_ms);
    let (i, f) = com_imagem(p, &c.bruto_id, c.inicio_ms, c.fim_ms).ok_or("nenhuma câmara gravou este trecho do princípio ao fim")?;
    // O respiro também se vê: vai só até onde há imagem.
    Ok(Margens { de_ms: m.de_ms.max(i).min(c.inicio_ms), ate_ms: m.ate_ms.min(f).max(c.fim_ms) })
}

/// `C0012 a 12m40s (3f2a)`: diz de onde veio, e dois curtos nunca ficam com o mesmo nome.
fn nome_do_ficheiro(b: &Bruto, de_ms: f64, id: &str) -> String {
    let base = Path::new(&b.nome).file_stem().map(|x| x.to_string_lossy().into_owned()).unwrap_or_default();
    let limpo: String = base.chars().filter(|c| c.is_alphanumeric() || " -_".contains(*c)).take(40).collect();
    let s = (de_ms / 1000.0) as i64;
    let id: String = id.chars().filter(|c| c.is_ascii_alphanumeric()).take(6).collect();
    format!("{} a {}m{:02}s ({id})", if limpo.trim().is_empty() { "gravação" } else { limpo.trim() }, s / 60, s % 60)
}

/// Corta e faz o projecto. Se um dos ficheiros falhar, os que já se cortaram apagam-se.
pub fn criar(p: &Projecto, id: &str, caminho: &str, pasta: &Path) -> Result<Projecto, String> {
    let c = curto(p, id)?;
    let m = margens_de(p, c)?;
    let mut cortes: Vec<Corte> = Vec::new();
    let mut feitos: Vec<PathBuf> = Vec::new();
    let r = a_pedir(p, c, m).iter().try_for_each(|x| {
        let b = bruto(p, &x.bruto_id)?;
        let f = arquivo::fonte(b)?.caminho();
        // Um id por cada vez: pedir outra vez o mesmo não escreve por cima de um ficheiro que já está num projecto.
        let (saida, de_ms) = cortar(&f, crate::camaras::tem_imagem(b), x, pasta, &nome_do_ficheiro(b, x.de_ms, &novo_id()))?;
        feitos.push(saida.clone());
        let mut novo = importar::importar_um(&saida)?;
        // A curva lê-se de um ficheiro ao lado do original, ou escolheu-se à mão: aqui já não se sabia.
        novo.media.cor = b.media.cor.clone();
        cortes.push(Corte { bruto_id: b.id.clone(), novo, de_ms });
        Ok::<(), String>(())
    });
    if let Err(e) = r {
        feitos.iter().for_each(|f| drop(std::fs::remove_file(f)));
        return Err(e);
    }
    Ok(projecto(p, c, caminho, m, &cortes))
}

/// Quanto ocupa no disco, em bytes. Conta-se pelo tamanho do original: a imagem não se volta a comprimir.
pub fn ocupa(p: &Projecto, id: &str) -> Result<u64, String> {
    let c = curto(p, id)?;
    let um = |x: &APedir| -> Result<u64, String> {
        let b = bruto(p, &x.bruto_id)?;
        // Mais dois segundos: o que vem antes, até ao fotograma inteiro. E o som, que sai sem compressão: 24 bits, quase sempre a 48 kHz e em estéreo.
        let ms = x.ate_ms - x.de_ms + 2000.0;
        Ok((b.original.tamanho_bytes as f64 * ms / b.media.duracao_ms.max(1) as f64 + ms * 288.0) as u64)
    };
    a_pedir(p, c, margens_de(p, c)?).iter().map(um).sum()
}

/// Um projecto como o que vai sair, sem cortar nada: serve para dizer quanto custa.
pub fn faz_de_conta(p: &Projecto, id: &str) -> Result<Projecto, String> {
    let c = curto(p, id)?;
    let m = margens_de(p, c)?;
    let cortes: Vec<Corte> = a_pedir(p, c, m)
        .iter()
        .filter_map(|x| {
            let mut b = bruto(p, &x.bruto_id).ok()?.clone();
            b.id = novo_id();
            b.original.caminho = String::new();
            b.original.tamanho_bytes = 0;
            b.comprimido = None;
            b.media.duracao_ms = (x.ate_ms - x.de_ms + SOBRA_MS) as i64;
            Some(Corte { bruto_id: x.bruto_id.clone(), novo: b, de_ms: x.de_ms })
        })
        .collect();
    Ok(projecto(p, c, "", m, &cortes))
}

/// Fora dos Documentos, como as cópias comprimidas (`arquivo::pasta`): o OneDrive subia-os. E fora da cache: são os brutos destes vídeos.
pub fn pasta(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let p = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("curtos");
    std::fs::create_dir_all(&p).map_err(|e| format!("não consegui criar a pasta dos vídeos curtos: {e}"))?;
    Ok(p)
}

/// Corta o trecho escolhido e devolve o projecto dele, por gravar. `caminho` é o da gravação.
#[tauri::command]
pub async fn curto_criar(app: tauri::AppHandle, projecto: Projecto, caminho: String, curto_id: String) -> Result<Projecto, String> {
    let pasta = pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _espera = pesado::espera("A cortar um vídeo curto");
        let bytes = ocupa(&projecto, &curto_id)?;
        if let Some(l) = espaco::livre(&pasta).filter(|l| *l < bytes + espaco::FOLGA) {
            return Err(format!("não há espaço no disco do computador: são precisos {} e há {} livres", espaco::gb(bytes + espaco::FOLGA), espaco::gb(l)));
        }
        criar(&projecto, &curto_id, &caminho, &pasta)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
#[path = "excerto_testes.rs"]
mod testes;
