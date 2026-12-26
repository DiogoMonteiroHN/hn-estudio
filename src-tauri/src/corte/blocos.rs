//! Exportar em blocos, e guardar os que estão feitos.
//!
//! Numa aula, cada corte lia o bruto desde o princípio num ffmpeg só: medido em `docs/aulas-longas.md`, 60 s de vídeo com 150
//! cortes demoravam mais de 3 minutos, e a partir de uns 66 cortes as instruções já não cabiam na linha de comando do Windows.
//! Num bloco salta-se logo para o sítio dele no bruto.
//! Num vídeo curto ganha-se noutro lado: mudar um plano, uma frase ou a cor só refaz os blocos onde isso se vê. O que está feito
//! fica guardado, com o nome da receita dele (`receita.rs`), também depois de cancelar ou de fechar o editor.
//!
//! O som não se parte em ficheiros comprimidos (ouvia-se nas juntas): sai de cada bloco sem perdas e só no fim passa a AAC.

use std::ops::Range;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, SystemTime};

use super::placa::Leitor;
use crate::projecto::Clip;

const PEDACOS_POR_BLOCO: usize = 20;
pub(super) const BLOCO_MS: i64 = 120_000;
/// Num vídeo curto os blocos são pequenos, para se refazer pouco. Medido a 26/12/2026 em 12 planos de 1,5 s com motor: num ffmpeg
/// só, 46,0 s; em blocos de 4, 2 e 1 plano, 46,5, 48,5 e 49,6 s.
const BLOCO_CURTO_MS: i64 = 5_000;
/// Acima disto é um vídeo comprido: blocos grandes, e não se guardam depois de acabar (uma aula ocupa vários GB).
const COMPRIDO_MS: i64 = 5 * 60_000;
/// A pasta das exportações, dentro da cache das cópias.
pub const PASTA: &str = "exportar";
/// O que se guarda de versões anteriores de um vídeo curto: desfazer uma mudança, ou fazer a versão noutra língua, não refaz tudo.
const DE_ANTES: u64 = 1_000_000_000;
/// Pedaços do mesmo bruto a menos disto uns dos outros lêem-se de uma vez; mais longe, salta-se.
const SALTO_MS: i64 = 15_000;
/// Lê-se um pouco antes e depois do que é preciso.
const FOLGA_MS: i64 = 500;
const ABANDONADAS: Duration = Duration::from_secs(7 * 24 * 3600);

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

pub fn comprido(clips: &[Clip]) -> bool {
    clips.iter().map(Clip::duracao_ms).sum::<i64>() > COMPRIDO_MS
}

/// O lado da grelha da imagem.
pub fn lado(clips: &[Clip]) -> i64 {
    if comprido(clips) { BLOCO_MS } else { BLOCO_CURTO_MS }
}

/// Um bloco é o que começa na mesma casa de uma grelha fixa de `lado_ms`. Contar planos ou somar durações baralhava os blocos
/// todos dali para a frente quando se mexia num corte.
pub fn dividir(clips: &[Clip], fps: f64, lado_ms: i64) -> Vec<Bloco> {
    let n = |ms: i64| (ms as f64 / 1000.0 * fps).round() as usize;
    let mut blocos: Vec<Bloco> = Vec::new();
    let mut ms = 0;
    let mut imagem = 0;
    for (de, c) in clips.iter().enumerate() {
        let (inicio, dura) = (ms, c.duracao_ms());
        let mut feito = 0;
        let mut desde = 0;
        while feito < dura || (dura == 0 && feito == 0 && desde == 0) {
            let aberto = blocos.last().filter(|b| b.pedacos.len() < PEDACOS_POR_BLOCO && ms / lado_ms == b.inicio_ms / lado_ms).is_some();
            if !aberto {
                blocos.push(Bloco { pedacos: vec![], inicio_ms: ms, fim_ms: ms, primeira_imagem: imagem });
            }
            let b = blocos.last_mut().unwrap();
            // Um clip que cabe num bloco grande não se parte: nem para encher este, nem por a grelha ser pequena.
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

/// O que se guarda de versões anteriores deste vídeo, em bytes.
pub fn de_antes(clips: &[Clip]) -> u64 {
    if comprido(clips) { 0 } else { DE_ANTES }
}

/// Tira as pastas de projectos que há uma semana ninguém exporta, menos a de `este`. Só quando não há outra exportação a correr.
pub fn arrumar(raiz: &Path, este: Option<&Path>, agora: SystemTime) {
    for e in std::fs::read_dir(raiz).into_iter().flatten().flatten() {
        let velha = e.metadata().and_then(|m| m.modified()).is_ok_and(|t| agora.duration_since(t).is_ok_and(|d| d > ABANDONADAS));
        if velha && Some(e.path().as_path()) != este {
            let _ = std::fs::remove_dir_all(e.path());
        }
    }
}

/// Uma parte acabada e com nome de receita (`receita::nome`), e não uma que ficou a meio ou que se leu mal.
fn e_uma_parte(nome: &str) -> bool {
    let n = nome.strip_suffix(".mp4").unwrap_or_default();
    let n = n.strip_prefix(super::exportar::SOM_GUARDADO).unwrap_or(n);
    n.len() == 24 && n.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Pasta dos blocos deste projecto, já sem os que não servem. `servem` são os desta exportação; os de versões anteriores ficam até
/// ocuparem `de_antes` bytes, os mais novos primeiro.
pub fn preparar(raiz: &Path, projecto_id: &str, servem: &[String], de_antes: u64) -> Result<PathBuf, String> {
    // Nunca o identificador tal e qual: vem de um ficheiro, e desta pasta apagam-se coisas.
    let pasta = raiz.join(format!("{:016x}", super::copias::fnv1a(projecto_id)));
    arrumar(raiz, Some(&pasta), SystemTime::now());
    std::fs::create_dir_all(&pasta).map_err(|e| format!("não consegui criar a pasta da exportação: {e}"))?;
    let (mut outras, mut fora) = (Vec::new(), Vec::new());
    for e in std::fs::read_dir(&pasta).into_iter().flatten().flatten() {
        let nome = e.file_name().to_string_lossy().into_owned();
        match e.metadata() {
            _ if servem.contains(&nome) => {}
            Ok(m) if e_uma_parte(&nome) => outras.push((m.modified().unwrap_or(SystemTime::UNIX_EPOCH), m.len(), e.path())),
            _ => fora.push(e.path()),
        }
    }
    outras.sort_by_key(|x| std::cmp::Reverse(x.0));
    let mut total = 0;
    fora.extend(outras.into_iter().filter_map(|(_, bytes, f)| {
        total += bytes;
        (total > de_antes).then_some(f)
    }));
    for f in fora {
        let _ = std::fs::remove_file(f);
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
    fn mexer_num_corte_nao_baralha_os_outros_blocos() {
        // Vinte planos de 1,3 a 2,2 s.
        let v: Vec<_> = (0..20).map(|i| clip(i, i as i64 * 5000, i as i64 * 5000 + 1300 + (i as i64 * 370) % 900)).collect();
        let de = |v: &[Clip]| dividir(v, 30.0, lado(v));
        let antes = de(&v);
        assert!((6..=9).contains(&antes.len()), "{}", antes.len());
        let iguais = |v: &[Clip]| de(v).iter().filter(|b| antes.contains(b)).count();
        // Outro plano com a mesma duração.
        let mut q = v.clone();
        (q[4].entrada_ms, q[4].saida_ms) = (70_000, 70_000 + v[4].saida_ms - v[4].entrada_ms);
        assert_eq!(iguais(&q), antes.len() - 1);
        // Só o corte entre dois planos.
        let mut q = v.clone();
        (q[6].saida_ms, q[7].entrada_ms) = (q[6].saida_ms + 200, q[7].entrada_ms + 200);
        assert!(iguais(&q) >= antes.len() - 2);
        // Um plano comprido nunca se parte (podia ter a velocidade mudada), e fica com quem começou na mesma casa.
        let b = de(&[clip(0, 0, 1000), Clip { velocidade: 0.5, ..clip(1, 0, 30_000) }, clip(2, 0, 1000)]);
        assert_eq!(b.iter().map(|b| b.pedacos.len()).collect::<Vec<_>>(), [2, 1]);
    }

    /// Nada se perde nem se repete, em imagens e em milissegundos, mesmo com durações tortas e um clip de uma hora.
    #[test]
    fn os_blocos_somam_a_linha_do_tempo() {
        let mut v: Vec<_> = (0..90).map(|i| clip(i, i as i64 * 5000 + 13, i as i64 * 5000 + 390 + (i as i64 * 37) % 3211)).collect();
        v.push(clip(90, 1_000, 3_601_237));
        v.push(Clip { velocidade: 1.5, ..clip(91, 500, 400_777) });
        for (fps, lado_ms) in [(25.0, BLOCO_MS), (30.0, BLOCO_MS), (29.97, BLOCO_MS), (25.0, BLOCO_CURTO_MS), (29.97, BLOCO_CURTO_MS)] {
            let b = dividir(&v, fps, lado_ms);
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
        let p = preparar(&raiz, "../../fora", &[], 100).unwrap();
        assert_eq!(p.parent(), Some(raiz.as_path()));
        let (serve, de_antes, som) = (format!("{:024x}.mp4", 1), format!("{:024x}.mp4", 2), format!("{}{:024x}.mp4", super::super::exportar::SOM_GUARDADO, 3));
        let mal_lido = "so-desta-vez-0.mp4".to_string();
        let ha = |f: &String| p.join(f).exists();
        for f in [&serve, &de_antes, &som, &mal_lido] {
            std::fs::write(p.join(f), b"dez letras").unwrap();
        }
        std::fs::File::options().append(true).open(p.join(&de_antes)).unwrap().set_modified(SystemTime::now() - Duration::from_secs(60)).unwrap();
        preparar(&raiz, "../../fora", &[serve.clone()], 20).unwrap();
        assert!(ha(&serve) && ha(&de_antes) && ha(&som) && !ha(&mal_lido), "o que se leu mal nunca fica");
        preparar(&raiz, "../../fora", &[serve.clone()], 15).unwrap();
        assert!(ha(&serve) && ha(&som) && !ha(&de_antes), "a mais antiga sai primeiro");
        preparar(&raiz, "../../fora", &[serve.clone()], 0).unwrap();
        assert!(ha(&serve) && !ha(&som), "de um vídeo comprido só ficam os desta exportação");
        let depois = SystemTime::now() + ABANDONADAS + Duration::from_secs(60);
        arrumar(&raiz, Some(&p), depois);
        assert!(p.exists());
        arrumar(&raiz, None, depois);
        assert!(!p.exists(), "ao fim de uma semana sai tudo");
        std::fs::remove_dir_all(raiz).unwrap();
    }
}
