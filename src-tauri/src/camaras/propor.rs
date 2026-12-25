//! Propor que vários ficheiros são da mesma aula, e o que muda no projecto quando alguém confirma.

use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

use super::som::{self, acertar, Pista, TAXA};
use super::{calados, tem_imagem};
use crate::corte::{arquivo, copias, ferramentas, sugerir};
use crate::projecto::camaras::{Camara, Ficheiro, Gravacao};
use crate::projecto::{novo_id, Bruto, Clip, Projecto, TipoFaixa};

/// Um palpite pela hora só se faz se os dois tiverem estado a gravar ao mesmo tempo durante esta parte do mais curto.
const HORA_EM_COMUM: f64 = 0.5;
const PELA_HORA: &str = "Acertada pela hora do ficheiro, que pode estar errada: confirma pela imagem e acerta à mão.";

const SEM_PALPITE: &str = "Não sei quando começou: está posta no princípio. Acerta-a à mão, pela imagem.";

/// Um bruto e, se tiver som que se compare, a pista dele.
pub struct Ouvido<'a> {
    pub bruto: &'a Bruto,
    pub pista: Option<Pista>,
}

/// Quando começou a gravar (ms desde 1970), pela data do ficheiro: a câmara escreve-a quando acaba.
fn hora(b: &Bruto) -> Option<f64> {
    let fim = chrono::DateTime::parse_from_rfc3339(b.original.modificado_em.as_deref()?).ok()?;
    Some((fim.timestamp_millis() - b.media.duracao_ms) as f64)
}

/// Um ficheiro já com sítio: na aula `grupo`, a começar aos `inicio` (ms) e com o relógio `relogio`.
struct Posto {
    i: usize,
    grupo: usize,
    inicio: f64,
    relogio: f64,
    pela_hora: bool,
}

fn em_comum(a: (f64, f64), b: (f64, f64)) -> f64 {
    (a.1.min(b.1) - a.0.max(b.0)).max(0.0)
}

/// Os grupos de ficheiros gravados ao mesmo tempo. Nada fica confirmado.
pub fn propor(ouvidos: &[Ouvido], andar: &dyn Fn(f64)) -> Vec<Gravacao> {
    let dura = |i: usize| ouvidos[i].bruto.media.duracao_ms as f64;
    let mut ordem: Vec<usize> = (0..ouvidos.len()).collect();
    ordem.sort_by(|a, b| dura(*b).total_cmp(&dura(*a)));
    let com_som: Vec<usize> = ordem.iter().copied().filter(|i| ouvidos[*i].pista.is_some()).collect();
    let mut postos: Vec<Posto> = Vec::new();
    let mut grupos = 0;
    for (n, &i) in com_som.iter().enumerate() {
        andar(n as f64 / com_som.len().max(1) as f64);
        let pista = ouvidos[i].pista.as_ref().unwrap();
        // Contra os que já têm sítio, do mais comprido para o mais curto. Chega um de cada aula.
        let achado = postos.iter().find_map(|x| {
            let c = acertar(ouvidos[x.i].pista.as_ref()?, pista)?;
            Some(Posto { i, grupo: x.grupo, inicio: x.inicio + x.relogio * c.inicio_ms, relogio: x.relogio * c.relogio, pela_hora: false })
        });
        postos.push(achado.unwrap_or_else(|| {
            grupos += 1;
            Posto { i, grupo: grupos - 1, inicio: 0.0, relogio: 1.0, pela_hora: false }
        }));
    }
    // Quem ficou sozinho (sem som, ou sem certeza) pode ter um palpite pela hora.
    let sozinho = |postos: &[Posto], i: usize| postos.iter().find(|x| x.i == i).is_none_or(|x| postos.iter().filter(|y| y.grupo == x.grupo).count() == 1);
    for &i in ordem.iter().rev() {
        let Some(h) = hora(ouvidos[i].bruto).filter(|_| sozinho(&postos, i)) else { continue };
        let palpite = postos.iter().filter(|x| x.i != i && !x.pela_hora).find_map(|x| {
            let hx = hora(ouvidos[x.i].bruto)?;
            let comum = em_comum((h, h + dura(i)), (hx, hx + dura(x.i)));
            (comum >= HORA_EM_COMUM * dura(i).min(dura(x.i)) && comum >= 1000.0 * som::EM_COMUM_MINIMO_S).then_some((x.grupo, x.inicio + h - hx))
        });
        if let Some((grupo, inicio)) = palpite {
            postos.retain(|x| x.i != i);
            postos.push(Posto { i, grupo, inicio, relogio: 1.0, pela_hora: true });
        }
    }
    (0..grupos).filter_map(|g| gravacao(ouvidos, postos.iter().filter(|x| x.grupo == g).collect())).collect()
}

/// O que não muda entre dois ficheiros da mesma câmara: a pasta, a imagem e o princípio do nome.
fn marca(b: &Bruto) -> (Option<PathBuf>, Option<u32>, Option<u32>, Option<u32>, Option<u32>, String) {
    let m = &b.media;
    let letras = b.nome.chars().take_while(|c| c.is_alphabetic() || *c == '_').collect();
    (Path::new(&b.original.caminho).parent().map(Path::to_path_buf), m.largura, m.altura, m.fps_num, m.fps_den, letras)
}

fn gravacao(ouvidos: &[Ouvido], mut postos: Vec<&Posto>) -> Option<Gravacao> {
    if postos.len() < 2 {
        return None;
    }
    let intervalo = |x: &Posto| (x.inicio, x.inicio + x.relogio * ouvidos[x.i].bruto.media.duracao_ms as f64);
    postos.sort_by(|a, b| a.inicio.total_cmp(&b.inicio));
    // Ao mesmo tempo = câmaras diferentes. A seguir um ao outro e com a mesma marca = a mesma, que parou e recomeçou.
    let mut grupos: Vec<Vec<&Posto>> = Vec::new();
    for x in postos {
        let b = ouvidos[x.i].bruto;
        let da_mesma = grupos.iter().position(|g| g.iter().all(|y| marca(ouvidos[y.i].bruto) == marca(b) && em_comum(intervalo(x), intervalo(y)) < 500.0));
        match da_mesma {
            Some(k) => grupos[k].push(x),
            None => grupos.push(vec![x]),
        }
    }
    if grupos.len() < 2 {
        return None;
    }
    grupos.sort_by_key(|g| g.iter().map(|x| x.i).min());
    // O microfone: o mais limpo dos que gravaram quase tudo. Um gravador à parte costuma estar mais perto de quem fala.
    let tempo = |g: &[&Posto]| g.iter().map(|x| ouvidos[x.i].bruto.media.duracao_ms as f64).sum::<f64>();
    let maior = grupos.iter().map(|g| tempo(g)).fold(1.0, f64::max);
    let nota = |g: &Vec<&Posto>| {
        let limpo = g.iter().filter_map(|x| ouvidos[x.i].pista.as_ref()).map(Pista::limpeza_db).fold(f64::MAX, f64::min);
        let tem = g.iter().all(|x| ouvidos[x.i].pista.is_some() && !x.pela_hora);
        let gravador = if g.iter().all(|x| !tem_imagem(ouvidos[x.i].bruto)) { 3.0 } else { 0.0 };
        if tem { limpo + gravador - if tempo(g) < 0.8 * maior { 40.0 } else { 0.0 } } else { f64::MIN }
    };
    let som = (0..grupos.len()).max_by(|a, b| nota(&grupos[*a]).total_cmp(&nota(&grupos[*b])))?;
    // O tempo da aula é o do microfone.
    let (i0, r0) = (grupos[som][0].inicio, grupos[som][0].relogio);
    let mut numero = 0;
    let camaras: Vec<Camara> = grupos
        .iter()
        .map(|g| {
            let nome = if g.iter().all(|x| !tem_imagem(ouvidos[x.i].bruto)) {
                "Gravador".to_string()
            } else {
                numero += 1;
                format!("Câmara {numero}")
            };
            let ficheiros = g
                .iter()
                .map(|x| Ficheiro {
                    bruto_id: ouvidos[x.i].bruto.id.clone(),
                    inicio_ms: (x.inicio - i0) / r0,
                    relogio: x.relogio / r0,
                    acerto: if x.pela_hora { "hora" } else { "som" }.into(),
                    aviso: x.pela_hora.then(|| PELA_HORA.to_string()),
                })
                .collect();
            Camara { id: novo_id(), nome, cor: None, ficheiros }
        })
        .collect();
    Some(Gravacao { id: novo_id(), confirmada: false, recusada: false, som: camaras[som].id.clone(), camaras })
}

/// O projecto com esta gravação confirmada (ou mudada: outro nome, outro microfone, outro acerto). A linha do tempo passa a
/// estar presa ao microfone dela, e cada plano continua a mostrar a câmara que mostrava.
pub fn confirmar(p: &Projecto, g: &Gravacao) -> Projecto {
    let mut q = p.clone();
    q.gravacoes.retain(|x| x.id != g.id);
    q.gravacoes.push(Gravacao { confirmada: true, recusada: false, ..g.clone() });
    let depois = q.clone();
    let dos_calados = calados(&depois);
    if let Some(f) = q.linha_do_tempo.faixas.iter_mut().find(|f| f.tipo == TipoFaixa::Video && !f.mudo) {
        f.clips.sort_by_key(|c| c.posicao_ms);
        let mut ficam: Vec<Clip> = Vec::new();
        for c in f.clips.drain(..) {
            let c = if dos_calados.contains(&c.bruto_id) { presa_ao_som(&depois, &c).unwrap_or(c) } else { c };
            // O mesmo momento, que vinha uma vez de cada câmara, fica uma vez só.
            let repetido = ficam.iter().any(|x| x.bruto_id == c.bruto_id && 2 * (x.saida_ms.min(c.saida_ms) - x.entrada_ms.max(c.entrada_ms)) > c.saida_ms - c.entrada_ms);
            if !repetido {
                ficam.push(c);
            }
        }
        encostar(&mut ficam);
        f.clips = ficam;
    }
    acertar_o_corte(&mut q);
    q
}

/// Junta à gravação um ficheiro que ficou de fora: pelo som do microfone, senão pela hora, senão no princípio, para alguém
/// o acertar à mão.
pub fn juntar(p: &Projecto, id: &str, bruto_id: &str, ouvir: &dyn Fn(&Bruto) -> Option<Pista>) -> Result<Projecto, String> {
    let mut g = p.gravacoes.iter().find(|g| g.id == id).cloned().ok_or("esta aula já não está no projecto")?;
    let bruto_de = |id: &str| p.brutos.iter().find(|b| b.id == id);
    let novo = bruto_de(bruto_id).ok_or("este vídeo já não está no projecto")?;
    if p.gravacoes.iter().filter(|x| x.confirmada || x.id == id).flat_map(|x| &x.camaras).flat_map(|c| &c.ficheiros).any(|f| f.bruto_id == bruto_id) {
        return Err("este vídeo já é de uma aula".into());
    }
    let microfone: Vec<(&Ficheiro, &Bruto)> =
        g.camaras.iter().filter(|c| c.id == g.som).flat_map(|c| &c.ficheiros).filter(|f| f.serve()).filter_map(|f| Some((f, bruto_de(&f.bruto_id)?))).collect();
    let pista = ouvir(novo);
    let pelo_som = pista.as_ref().and_then(|x| {
        microfone.iter().find_map(|(f, b)| {
            let c = acertar(&ouvir(b)?, x)?;
            Some(Ficheiro { bruto_id: bruto_id.into(), inicio_ms: f.na_aula(c.inicio_ms), relogio: f.relogio * c.relogio, acerto: "som".into(), aviso: None })
        })
    });
    let dura = novo.media.duracao_ms as f64;
    let ficheiro = pelo_som.or_else(|| {
        let h = hora(novo)?;
        microfone.iter().find_map(|(f, b)| {
            let hx = hora(b)?;
            (em_comum((h, h + dura), (hx, hx + b.media.duracao_ms as f64)) > 0.0)
                .then(|| Ficheiro { bruto_id: bruto_id.into(), inicio_ms: f.inicio_ms + h - hx, relogio: 1.0, acerto: "hora".into(), aviso: Some(PELA_HORA.into()) })
        })
    });
    let ficheiro = ficheiro.unwrap_or_else(|| Ficheiro { bruto_id: bruto_id.into(), inicio_ms: 0.0, relogio: 1.0, acerto: "mao".into(), aviso: Some(SEM_PALPITE.into()) });
    let intervalo = |f: &Ficheiro, b: &Bruto| (f.inicio_ms, f.na_aula(b.media.duracao_ms as f64));
    let dela = g.camaras.iter().position(|c| {
        c.id != g.som && c.ficheiros.iter().all(|f| bruto_de(&f.bruto_id).is_some_and(|b| marca(b) == marca(novo) && em_comum(intervalo(f, b), intervalo(&ficheiro, novo)) < 500.0))
    });
    match dela {
        Some(k) => {
            g.camaras[k].ficheiros.push(ficheiro);
            g.camaras[k].ficheiros.sort_by(|a, b| a.inicio_ms.total_cmp(&b.inicio_ms));
        }
        None => {
            let nome = if tem_imagem(novo) { format!("Câmara {}", g.camaras.iter().filter(|c| c.nome != "Gravador").count() + 1) } else { "Gravador".into() };
            g.camaras.push(Camara { id: novo_id(), nome, cor: None, ficheiros: vec![ficheiro] });
        }
    }
    Ok(confirmar(p, &g))
}

/// O projecto sem esta gravação: cada ficheiro volta a ser por si. Com `recusada`, não se volta a propor.
pub fn separar(p: &Projecto, id: &str) -> Projecto {
    let mut q = p.clone();
    q.gravacoes.iter_mut().filter(|g| g.id == id).for_each(|g| (g.confirmada, g.recusada) = (false, true));
    acertar_o_corte(&mut q);
    q
}

/// As sugestões passam a ser só do que dá som; e, enquanto ninguém editou à mão, a linha do tempo monta-se outra vez.
fn acertar_o_corte(q: &mut Projecto) {
    let regras = crate::ia::objectivo::afinacao(q);
    q.corte.sugestoes = sugerir::por_decidir(q, &regras);
    if !q.linha_do_tempo.editada_a_mao {
        q.linha_do_tempo = crate::ia::por_cima::montada(q, &regras);
    }
}

fn encostar(clips: &mut [Clip]) {
    let mut t = 0;
    for c in clips {
        c.posicao_ms = t;
        t += c.duracao_ms();
    }
}

/// O mesmo momento, contado no ficheiro do microfone. `None` = o microfone não gravava aí: o plano fica com o som dele.
fn presa_ao_som(p: &Projecto, c: &Clip) -> Option<Clip> {
    let (g, camara, de) = super::de(p, &c.bruto_id)?;
    let microfone = g.camaras.iter().find(|x| x.id == g.som)?;
    let (a, b) = (de.na_aula(c.entrada_ms as f64), de.na_aula(c.saida_ms as f64));
    microfone.ficheiros.iter().filter(|f| f.serve()).find_map(|f| {
        let dura = p.brutos.iter().find(|b| b.id == f.bruto_id)?.media.duracao_ms;
        let e = f.no_ficheiro(a).round() as i64;
        let s = e + (f.no_ficheiro(b) - f.no_ficheiro(a)).round() as i64;
        (e >= 0 && s <= dura && s > e).then(|| Clip {
            bruto_id: f.bruto_id.clone(), entrada_ms: e, saida_ms: s,
            camara: Some(c.camara.clone().unwrap_or_else(|| camara.id.clone())), ..c.clone()
        })
    })
}

/// O som de um bruto a 8 kHz, tirado uma vez e guardado na cache.
pub(super) fn ouvir(pasta: &Path, b: &Bruto, cancelar: &AtomicBool) -> Result<Option<Pista>, String> {
    if b.media.audio.is_none() || b.media.duracao_ms < (som::EM_COMUM_MINIMO_S * 1000.0) as i64 {
        return Ok(None);
    }
    let fonte = arquivo::fonte(b)?.caminho().to_path_buf();
    let m = std::fs::metadata(&fonte).map_err(|e| format!("não consegui ler {}: {e}", b.nome))?;
    let quando = m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs());
    let f = pasta.join(format!("acerto-{:016x}.mp4", copias::fnv1a(&format!("{}|{}|{quando}", fonte.display(), m.len()))));
    if !f.is_file() {
        std::fs::create_dir_all(pasta).map_err(|e| format!("não consegui criar a cache: {e}"))?;
        let parcial = crate::corte::exportar::Parcial(f.with_extension("parcial.mp4"));
        let mut c = ferramentas::comando("ffmpeg");
        c.args(["-v", "error", "-y", "-i"]).arg(&fonte);
        // `async` e `first_pts`: o som fica com os tempos do ficheiro, mesmo que comece depois da imagem.
        c.args(["-map", "0:a:0", "-af", "aresample=48000:async=1:first_pts=0,aresample=8000", "-ac", "1", "-c:a", "alac"]).arg(&parcial.0);
        let (bem, erros) = crate::corte::exportar::correr(c, cancelar, &|_| {})?;
        if !bem {
            return Err(format!("não consegui ouvir {}: {}", b.nome, erros.lines().last().unwrap_or("?")));
        }
        std::fs::rename(&parcial.0, &f).map_err(|e| e.to_string())?;
    }
    copias::marcar_uso(&f);
    let r = ferramentas::comando("ffmpeg").args(["-v", "error", "-i"]).arg(&f).args(["-f", "s16le", "-ar", &TAXA.to_string(), "-ac", "1", "-"]).output().map_err(|e| e.to_string())?;
    if !r.status.success() {
        return Err(format!("não consegui ouvir {}", b.nome));
    }
    Ok(Some(Pista::nova(r.stdout.chunks_exact(2).map(|x| f32::from(i16::from_le_bytes([x[0], x[1]])) / 32768.0).collect())).filter(|p| !p.muda()))
}

/// O que se achou, e o que não se conseguiu ouvir.
#[derive(Debug, Clone, serde::Serialize)]
pub struct Procurado {
    pub gravacoes: Vec<Gravacao>,
    pub erros: Vec<String>,
}

/// Procura, entre os brutos que ainda não são de nenhuma gravação confirmada, os que foram gravados ao mesmo tempo.
pub fn procurar(p: &Projecto, pasta: &Path, cancelar: &AtomicBool, andar: &dyn Fn(f64)) -> Procurado {
    let arrumados: Vec<&str> = p.gravacoes.iter().filter(|g| g.confirmada).flat_map(|g| &g.camaras).flat_map(|c| &c.ficheiros).map(|f| f.bruto_id.as_str()).collect();
    let brutos: Vec<&Bruto> = p.brutos.iter().filter(|b| !arrumados.contains(&b.id.as_str())).collect();
    let mut erros = Vec::new();
    let mut ouvidos = Vec::new();
    for (i, b) in brutos.iter().enumerate() {
        andar(0.7 * i as f64 / brutos.len().max(1) as f64);
        let pista = ouvir(pasta, b, cancelar).unwrap_or_else(|e| {
            erros.push(e);
            None
        });
        ouvidos.push(Ouvido { bruto: b, pista });
    }
    // Uma aula que alguém já disse que não é não se propõe outra vez.
    let dela = |g: &Gravacao| {
        let mut v: Vec<String> = g.camaras.iter().flat_map(|c| &c.ficheiros).map(|f| f.bruto_id.clone()).collect();
        v.sort();
        v
    };
    let recusadas: Vec<Vec<String>> = p.gravacoes.iter().filter(|g| g.recusada).map(dela).collect();
    let gravacoes = propor(&ouvidos, &|f| andar(0.7 + 0.3 * f)).into_iter().filter(|g| !recusadas.contains(&dela(g))).collect();
    Procurado { gravacoes, erros }
}

#[cfg(test)]
#[path = "propor_testes.rs"]
mod testes;
