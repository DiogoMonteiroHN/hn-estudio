//! Exportar em blocos (aulas longas, vídeos com muitos cortes).
//!
//! Num ffmpeg só, cada corte lê o bruto desde o princípio: medido em `docs/aulas-longas.md`, 60 s de vídeo com 150 cortes
//! demoravam mais de 3 minutos, e a partir de uns 66 cortes as instruções já não cabiam na linha de comando do Windows.
//! Aqui o vídeo parte-se em blocos de até 2 minutos e cada bloco salta logo para o sítio dele no bruto. O que está feito
//! fica guardado: depois de cancelar, de fechar o editor ou de mudar um corte, só se fazem os blocos que mudaram.
//!
//! O som não se parte em ficheiros comprimidos (ouvia-se nas juntas): sai de cada bloco sem perdas e só no fim passa a AAC.

use std::ops::Range;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, SystemTime};

use super::placa::Leitor;
use crate::projecto::Clip;

const PEDACOS_POR_BLOCO: usize = 20;
const BLOCO_MS: i64 = 120_000;
/// Até aqui faz-se tudo num ffmpeg só, como sempre se fez.
const NUM_SO: (usize, i64) = (PEDACOS_POR_BLOCO, 5 * 60_000);
/// Pedaços do mesmo bruto a menos disto uns dos outros lêem-se de uma vez; mais longe, salta-se.
const SALTO_MS: i64 = 15_000;
/// Lê-se um pouco antes e depois do que é preciso.
const FOLGA_MS: i64 = 500;
/// Blocos de uma exportação que ninguém retomou.
const ABANDONADOS: Duration = Duration::from_secs(7 * 24 * 3600);

/// Um clip, ou uma parte dele se for mais comprido do que um bloco.
#[derive(Debug, Clone, PartialEq)]
pub struct Pedaco {
    pub clip: Clip,
    /// De que clip da linha do tempo vem, e quantas imagens dele já ficaram para trás.
    pub de: usize,
    pub desde: usize,
    pub imagens: usize,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Bloco {
    pub pedacos: Vec<Pedaco>,
    pub inicio_ms: i64,
    pub fim_ms: i64,
    pub primeira_imagem: usize,
}

impl Bloco {
    pub fn imagens(&self) -> usize {
        self.pedacos.iter().map(|p| p.imagens).sum()
    }
    pub fn clips(&self) -> Vec<Clip> {
        self.pedacos.iter().map(|p| p.clip.clone()).collect()
    }
}

/// Os blocos, ou `None` se o vídeo se faz bem num ffmpeg só.
pub fn dividir(clips: &[Clip], fps: f64) -> Option<Vec<Bloco>> {
    let total: i64 = clips.iter().map(Clip::duracao_ms).sum();
    (clips.len() > NUM_SO.0 || total > NUM_SO.1).then(|| dividir_sempre(clips, fps))
}

pub(super) fn dividir_sempre(clips: &[Clip], fps: f64) -> Vec<Bloco> {
    let n = |ms: i64| (ms as f64 / 1000.0 * fps).round() as usize;
    let mut blocos: Vec<Bloco> = Vec::new();
    let mut ms = 0;
    let mut imagem = 0;
    for (de, c) in clips.iter().enumerate() {
        let (inicio, dura) = (ms, c.duracao_ms());
        let mut feito = 0;
        let mut desde = 0;
        while feito < dura || (dura == 0 && feito == 0 && desde == 0) {
            let aberto = blocos.last().filter(|b| b.pedacos.len() < PEDACOS_POR_BLOCO && b.fim_ms - b.inicio_ms < BLOCO_MS).is_some();
            if !aberto {
                blocos.push(Bloco { pedacos: vec![], inicio_ms: ms, fim_ms: ms, primeira_imagem: imagem });
            }
            let b = blocos.last_mut().unwrap();
            // Um clip que cabe num bloco novo não se parte a meio só para encher este.
            let cabe = if dura <= BLOCO_MS { dura } else { BLOCO_MS - (b.fim_ms - b.inicio_ms) };
            let mut parte = (dura - feito).min(cabe);
            if dura - feito - parte < 1000 {
                parte = dura - feito; // nunca sobra um resto de nada
            }
            let no_bruto = |t: i64| c.entrada_ms + (t as f64 * c.velocidade).round() as i64;
            let fim = if feito + parte >= dura { c.saida_ms } else { no_bruto(feito + parte) };
            // Pelo tempo acumulado, como em `imagens_por_clip`: as partes somam sempre as imagens do clip.
            let imagens = (n(inicio + feito + parte) - n(inicio + feito)).max(1);
            b.pedacos.push(Pedaco {
                clip: Clip { entrada_ms: no_bruto(feito), saida_ms: fim, posicao_ms: ms, ..c.clone() },
                de, desde, imagens,
            });
            feito += parte.max(1);
            desde += imagens;
            imagem += imagens;
            ms += parte;
            b.fim_ms = ms;
        }
    }
    blocos
}

/// Uma leitura do bruto: a partir de `inicio_ms`, durante `dura_ms`.
#[derive(Debug, Clone, PartialEq)]
pub struct Leitura {
    pub bruto_id: String,
    pub inicio_ms: i64,
    pub dura_ms: i64,
}

/// O que é preciso ler para estes pedaços, e que leitura serve a cada um.
pub fn leituras(clips: &[Clip]) -> (Vec<Leitura>, Vec<usize>) {
    let mut v: Vec<Leitura> = Vec::new();
    let mut qual = Vec::with_capacity(clips.len());
    for c in clips {
        let junta = v.last().is_some_and(|l| {
            let fim = l.inicio_ms + l.dura_ms - FOLGA_MS;
            l.bruto_id == c.bruto_id && c.entrada_ms >= fim && c.entrada_ms - fim <= SALTO_MS
        });
        if !junta {
            v.push(Leitura { bruto_id: c.bruto_id.clone(), inicio_ms: (c.entrada_ms - FOLGA_MS).max(0), dura_ms: 0 });
        }
        let l = v.last_mut().unwrap();
        l.dura_ms = c.saida_ms + FOLGA_MS - l.inicio_ms;
        qual.push(v.len() - 1);
    }
    (v, qual)
}

/// `leitores`: quem lê a imagem de cada leitura (`placa`); vazio para o som.
pub fn entradas(cmd: &mut Command, leituras: &[Leitura], ficheiro: &dyn Fn(&str) -> PathBuf, leitores: &[Option<Leitor>]) {
    for (k, l) in leituras.iter().enumerate() {
        cmd.args(leitores.get(k).into_iter().flatten().flat_map(|x| &x.args));
        cmd.args(["-ss", &segundos(l.inicio_ms), "-t", &segundos(l.dura_ms), "-i"]).arg(ficheiro(&l.bruto_id));
    }
}

fn segundos(ms: i64) -> String {
    format!("{:.3}", ms as f64 / 1000.0)
}

/// Lista para o `-f concat`. Os nomes são nossos (sem plicas nem espaços) e estão todos na mesma pasta.
pub fn lista(ficheiros: &[(String, f64)]) -> String {
    ficheiros.iter().map(|(f, dura)| format!("file {f}\nduration {dura:.6}\n")).collect::<String>()
}

/// Pasta dos blocos deste projecto. Arruma os que ninguém retomou e os que já não servem a esta exportação.
pub fn preparar(raiz: &Path, projecto_id: &str, servem: &[String]) -> Result<PathBuf, String> {
    // Nunca o identificador tal e qual: vem de um ficheiro, e esta pasta apaga-se no fim.
    let nome = format!("{:016x}", super::copias::fnv1a(projecto_id));
    let agora = SystemTime::now();
    for e in std::fs::read_dir(raiz).into_iter().flatten().flatten() {
        let velha = e.metadata().and_then(|m| m.modified()).is_ok_and(|t| agora.duration_since(t).is_ok_and(|d| d > ABANDONADOS));
        if velha && e.file_name() != nome.as_str() {
            let _ = std::fs::remove_dir_all(e.path());
        }
    }
    let pasta = raiz.join(&nome);
    std::fs::create_dir_all(&pasta).map_err(|e| format!("não consegui criar a pasta da exportação: {e}"))?;
    for e in std::fs::read_dir(&pasta).into_iter().flatten().flatten() {
        if !servem.iter().any(|s| e.file_name() == s.as_str()) {
            let _ = std::fs::remove_file(e.path());
        }
    }
    Ok(pasta)
}

/// Os pedaços do intervalo `[a, b)` que caem em cada trecho: para cortar por imagens o que o motor da imagem preparou.
pub fn cortar<T: Clone>(v: &[T], r: Range<usize>) -> Vec<T> {
    v.get(r.start.min(v.len())..r.end.min(v.len())).unwrap_or_default().to_vec()
}

#[cfg(test)]
mod testes {
    use super::*;

    fn clip(i: usize, entrada: i64, saida: i64) -> Clip {
        Clip { id: format!("c{i}"), bruto_id: "b".into(), entrada_ms: entrada, saida_ms: saida, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }
    }

    #[test]
    fn um_video_curto_fica_num_so() {
        let v: Vec<_> = (0..20).map(|i| clip(i, i as i64 * 3000, i as i64 * 3000 + 2000)).collect();
        assert!(dividir(&v, 30.0).is_none());
        let mais: Vec<_> = (0..21).map(|i| clip(i, i as i64 * 3000, i as i64 * 3000 + 2000)).collect();
        assert_eq!(dividir(&mais, 30.0).unwrap().len(), 2);
    }

    /// Nada se perde nem se repete, em imagens e em milissegundos, mesmo com durações tortas e um clip de uma hora.
    #[test]
    fn os_blocos_somam_a_linha_do_tempo() {
        let mut v: Vec<_> = (0..90).map(|i| clip(i, i as i64 * 5000 + 13, i as i64 * 5000 + 390 + (i as i64 * 37) % 3211)).collect();
        v.push(clip(90, 1_000, 3_601_237));
        v.push(Clip { velocidade: 1.5, ..clip(91, 500, 400_777) });
        for fps in [25.0, 30.0, 29.97] {
            let b = dividir(&v, fps).unwrap();
            let por_clip = super::super::exportar::imagens_por_clip(&v, fps);
            assert_eq!(b.iter().map(Bloco::imagens).sum::<usize>(), por_clip.iter().sum::<usize>());
            assert_eq!(b.last().unwrap().fim_ms, v.iter().map(Clip::duracao_ms).sum::<i64>());
            for (i, c) in v.iter().enumerate() {
                let partes: Vec<_> = b.iter().flat_map(|b| &b.pedacos).filter(|p| p.de == i).collect();
                assert_eq!((partes[0].clip.entrada_ms, partes.last().unwrap().clip.saida_ms), (c.entrada_ms, c.saida_ms));
                assert!(partes.windows(2).all(|w| w[0].clip.saida_ms == w[1].clip.entrada_ms && w[0].desde + w[0].imagens == w[1].desde));
                assert_eq!(partes.iter().map(|p| p.imagens).sum::<usize>(), por_clip[i]);
            }
            let mut imagem = 0;
            for x in &b {
                assert_eq!(x.primeira_imagem, imagem);
                assert!(x.pedacos.len() <= PEDACOS_POR_BLOCO && x.fim_ms - x.inicio_ms <= 2 * BLOCO_MS, "{} ms", x.fim_ms - x.inicio_ms);
                imagem += x.imagens();
            }
        }
    }

    #[test]
    fn le_de_seguida_o_que_esta_perto_e_salta_o_que_esta_longe() {
        let v = [clip(0, 100, 2000), clip(1, 5000, 7000), clip(2, 60_000, 61_000), clip(3, 3000, 4000)];
        let (l, qual) = leituras(&v);
        assert_eq!(qual, vec![0, 0, 1, 2]);
        assert_eq!((l[0].inicio_ms, l[0].dura_ms), (0, 7500));
        assert_eq!((l[1].inicio_ms, l[1].dura_ms), (59_500, 2000));
    }

    #[test]
    fn so_ficam_os_blocos_que_servem() {
        let raiz = std::env::temp_dir().join(format!("hn-blocos-{}", crate::projecto::novo_id()));
        let p = preparar(&raiz, "../../fora", &[]).unwrap();
        assert_eq!(p.parent(), Some(raiz.as_path()));
        for f in ["a.mp4", "velho.mp4"] {
            std::fs::write(p.join(f), b"x").unwrap();
        }
        preparar(&raiz, "../../fora", &["a.mp4".into(), "b.mp4".into()]).unwrap();
        assert!(p.join("a.mp4").exists() && !p.join("velho.mp4").exists());
        std::fs::remove_dir_all(raiz).unwrap();
    }
}
