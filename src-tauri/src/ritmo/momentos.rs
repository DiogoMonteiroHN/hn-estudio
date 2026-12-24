//! O som próprio de um vídeo de publicidade. Os cortes dele são secos, e por isso não tem os sons das transições: tem três momentos.
//!
//! - **A luz a acender**, nos primeiros instantes (`imagem/cena.rs`): um sopro grave e quente que cresce com ela.
//! - **A gama a entrar:** o último plano do vídeo. Um sopro que cresce até ao corte, feito da própria música tocada ao contrário numa
//!   sala grande, e uma pancada no corte.
//! - **O logótipo**, no cartão do fim: uma pancada com cauda. A música acaba aí, numa batida, e a cauda dela é a única coisa que se
//!   ouve depois: até ao fim do cartão é silêncio.
//!
//! O sítio de cada um sai sempre da linha do tempo: cortar, trocar ou tirar um plano leva o som atrás. Onde alguém fala não há nenhum.
//! Sem voz, o volume acerta-se pelo da música à volta. A exportação e o visor tocam o mesmo (`desenho.rs`); a descida da música no
//! fim faz-se em `corte/musica.rs` e em `ecras/corte/musicaNoVisor.ts`, com os tempos de `acaba`.

use serde::Serialize;

use super::desenho::{onde_se_fala, volume_do_som};
use super::encaixe::batidas_na_linha;
use super::sons::{acender, amostras, ao_nivel, impacto, mais_alto, sala, semente, Amostra, Pedaco};
use crate::corte::{exportar, musica};
use crate::motion;
use crate::projecto::{Clip, Projecto};

/// Quanto demora a luz a ficar toda acesa.
const ACENDE_MS: i64 = crate::imagem::cena::ACENDE_MS as i64;
/// Uma batida até aqui, antes ou depois de o cartão começar a entrar, ainda é o logótipo a aparecer: ele demora 700 ms a ver-se todo.
const NO_LOGOTIPO: (i64, i64) = (-60, 600);
/// Um cartão mais curto não dá para uma cauda.
const CARTAO_MINIMO_MS: i64 = 800;
/// A última nota ouve-se inteira durante um bocadinho, e depois a música desaparece por baixo da cauda.
const SEGURA_MS: i64 = 120;
const DESCE_MS: i64 = 280;
/// O silêncio que fica no fim do cartão, e o comprimento da cauda.
const SILENCIO_NO_FIM_MS: i64 = 400;
const CAUDA_MS: i64 = 2200;
/// O sopro que leva à gama.
const SOPRO_MS: i64 = 900;
/// Uma voz já no volume final. Com alguém a falar no vídeo, ou sem música, é por ela que os sons se acertam.
pub(super) const VOZ_DBFS: f32 = -17.0;
/// Limites do volume da música por que os sons se acertam: numa pausa não desaparecem, e num pico não rebentam.
const MUSICA_DBFS: (f32, f32) = (-28.0, -8.0);

/// O vídeo tem a luz de publicidade (`ePublicidade`, em `ecras/imagem/acabamento.ts`).
pub fn publicidade(p: &Projecto) -> bool {
    p.imagem.acabamento.as_ref().is_some_and(|a| a.cena > 0.0)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Que {
    Luz,
    Gama,
    Logotipo,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Momento {
    pub que: Que,
    /// Na linha do tempo: onde a luz começa a acender, o corte da gama, e a batida do logótipo.
    pub ms: i64,
    pub volume_db: f32,
}

fn dura(clips: &[Clip]) -> i64 {
    clips.iter().map(|c| c.duracao_ms()).sum()
}

/// Onde entra o último plano: a gama toda. Dois pedaços seguidos do mesmo plano contam como um. `None` se o vídeo é um plano só.
pub fn onde_entra_a_gama(clips: &[Clip]) -> Option<i64> {
    let mut i = clips.len().checked_sub(1)?;
    while i > 0 && clips[i].bruto_id == clips[i - 1].bruto_id && clips[i].entrada_ms == clips[i - 1].saida_ms {
        i -= 1;
    }
    (i > 0).then(|| dura(&clips[..i]))
}

/// O instante do logótipo: a batida forte (senão, outra qualquer) que cai no cartão a entrar. Sem batidas, quando ele começa.
fn instante_do_logotipo(p: &Projecto, clips_ms: i64) -> i64 {
    let batidas = if musica::musica_do_projecto(p).is_some() { batidas_na_linha(p) } else { vec![] };
    let perto = |so_fortes: bool| {
        batidas.iter().filter(|b| b.1 || !so_fortes).map(|b| b.0).filter(|b| (NO_LOGOTIPO.0..=NO_LOGOTIPO.1).contains(&(b - clips_ms))).min_by_key(|b| (b - clips_ms).abs())
    };
    perto(true).or_else(|| perto(false)).unwrap_or(clips_ms)
}

/// Um instante da linha do tempo, ou porque é que ali não há som (para o Davi ler no cartão «Sons do vídeo»).
type Onde = Result<i64, &'static str>;
const SEM_CARTAO: &str = "o vídeo não acaba no cartão da marca";
const HA_VOZ: &str = "há voz nesse momento";

/// Em que instante a música acaba, se acaba no logótipo.
fn onde_a_musica_acaba(p: &Projecto, clips: &[Clip], fala: &[(i64, i64)]) -> Onde {
    let m = musica::musica_do_projecto(p).ok_or("o vídeo não tem música")?;
    let (clips_ms, cartao) = (dura(clips), motion::fecho_ms(p));
    if clips_ms <= 0 || cartao < CARTAO_MINIMO_MS {
        return Err(SEM_CARTAO);
    }
    // Com uma voz por cima do cartão, ela continua por baixo.
    if fala.iter().any(|(i, f)| *f > clips_ms && *i < clips_ms + cartao) {
        return Err("há voz por cima do cartão");
    }
    let ms = instante_do_logotipo(p, clips_ms);
    if m.duracao_ms - m.inicio_no_ficheiro_ms.max(0) < ms + SEGURA_MS + DESCE_MS {
        return Err("a música acaba antes do cartão");
    }
    Ok(ms)
}

fn fecho_da_musica(p: &Projecto, clips: &[Clip], fala: &[(i64, i64)]) -> Option<i64> {
    p.som.momentos.as_ref().filter(|m| m.fecho_da_musica && publicidade(p))?;
    onde_a_musica_acaba(p, clips, fala).ok()
}

/// De quando a quando a música desce para acabar no logótipo (ms na linha do tempo). `None` = acaba com a saída suave dela.
pub fn acaba(p: &Projecto) -> Option<(i64, i64)> {
    // O mais barato primeiro: isto pergunta-se em todas as exportações.
    p.som.momentos.as_ref().filter(|_| publicidade(p))?;
    let clips = exportar::clips_de_video(p);
    let fala = onde_se_fala(p, &clips, dura(&clips) + motion::fecho_ms(p));
    fecho_da_musica(p, &clips, &fala).map(|ms| (ms + SEGURA_MS, ms + SEGURA_MS + DESCE_MS))
}

/// Onde cai cada momento, liguem-no ou não.
fn onde(p: &Projecto, clips: &[Clip], fala: &[(i64, i64)]) -> [(Que, Onde); 3] {
    let clips_ms = dura(clips);
    // Quanto do momento se ouve antes e depois do instante dele: aí não pode falar ninguém.
    let sem_voz = |onde: Onde, antes: i64, depois: i64| onde.and_then(|ms| if fala.iter().any(|(i, f)| *i < ms + depois && *f > ms - antes) { Err(HA_VOZ) } else { Ok(ms) });
    let gama = match onde_entra_a_gama(clips) {
        None => Err("o vídeo só tem um plano"),
        // Muito perto do princípio ainda se está a acender a luz.
        Some(ms) if ms < 2 * SOPRO_MS => Err("o último plano entra logo no princípio"),
        Some(ms) => Ok(ms),
    };
    let logotipo = if clips_ms > 0 && motion::fecho_ms(p) >= CARTAO_MINIMO_MS { Ok(instante_do_logotipo(p, clips_ms)) } else { Err(SEM_CARTAO) };
    let luz = if clips_ms > 0 { Ok(0) } else { Err("o vídeo ainda não está montado") };
    [(Que::Luz, sem_voz(luz, 0, 1400)), (Que::Gama, sem_voz(gama, SOPRO_MS, 600)), (Que::Logotipo, sem_voz(logotipo, 0, 1000))]
}

/// Os momentos que soam neste vídeo, por ordem.
fn momentos(p: &Projecto, clips: &[Clip], fala: &[(i64, i64)]) -> Vec<Momento> {
    let Some(m) = p.som.momentos.as_ref().filter(|_| publicidade(p)) else { return vec![] };
    onde(p, clips, fala)
        .into_iter()
        .filter_map(|(que, onde)| {
            let som = match que {
                Que::Luz => &m.luz,
                Que::Gama => &m.gama,
                Que::Logotipo => &m.logotipo,
            };
            onde.ok().filter(|_| som.ligado).map(|ms| Momento { que, ms, volume_db: volume_do_som(som) })
        })
        .collect()
}

/// O que o cartão «Sons do vídeo» mostra de cada um: quando é, ou porque não se ouve.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct NoEcra {
    pub ms: Option<i64>,
    pub porque: Option<&'static str>,
}
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct MomentosNoEcra {
    pub luz: NoEcra,
    pub gama: NoEcra,
    pub logotipo: NoEcra,
    pub fecho_da_musica: NoEcra,
}

#[tauri::command]
pub fn ritmo_momentos(projecto: Projecto) -> MomentosNoEcra {
    let p = &projecto;
    let clips = exportar::clips_de_video(p);
    let fala = onde_se_fala(p, &clips, dura(&clips) + motion::fecho_ms(p));
    let ver = |x: Onde| NoEcra { ms: x.ok(), porque: x.err() };
    let [luz, gama, logotipo] = onde(p, &clips, &fala).map(|(_, x)| ver(x));
    MomentosNoEcra { luz, gama, logotipo, fecho_da_musica: ver(onde_a_musica_acaba(p, &clips, &fala)) }
}

/// O que há a tocar neste vídeo, já no sítio. Serve de chave: o mesmo dá sempre o mesmo som.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Plano {
    pub momentos: Vec<Momento>,
    pub fecho_ms: Option<i64>,
    /// O fim do cartão: nenhuma cauda passa daí.
    pub total_ms: i64,
    pub com_voz: bool,
    /// Este vídeo tem os sons próprios, ligados ou não: os das transições também se acertam pela música.
    pub pela_musica: bool,
}

impl Plano {
    pub fn vazio(&self) -> bool {
        self.momentos.is_empty() && self.fecho_ms.is_none()
    }
    /// Até onde a música toca, se acaba no logótipo.
    pub fn fecho_da_musica(&self) -> Option<i64> {
        self.fecho_ms.map(|f| f + SEGURA_MS + DESCE_MS)
    }
}

/// `fala` = onde alguém fala; `com_voz` = há palavras no vídeo, e a música está abaixo delas.
pub fn plano(p: &Projecto, clips: &[Clip], fala: &[(i64, i64)], com_voz: bool) -> Plano {
    Plano {
        momentos: momentos(p, clips, fala),
        fecho_ms: fecho_da_musica(p, clips, fala),
        total_ms: dura(clips) + motion::fecho_ms(p),
        com_voz,
        pela_musica: pela_musica(p),
    }
}

pub fn pela_musica(p: &Projecto) -> bool {
    p.som.momentos.is_some() && publicidade(p)
}

/// Lê a música de um instante a outro da linha do tempo (ms), já ao volume a que se ouve no vídeo. Vazio = não há.
pub type Musica<'a> = &'a dyn Fn(i64, i64) -> Result<Vec<Amostra>, String>;

fn em_db(som: &[Amostra]) -> f32 {
    20.0 * mais_alto(som).max(1e-6).log10()
}

/// O volume da música à volta de um instante: é por ele que os sons se acertam quando ninguém fala.
pub fn a_volta(musica: Musica, com_voz: bool, de: i64, ate: i64) -> Result<f32, String> {
    let v = if com_voz { vec![] } else { musica(de.max(0), ate)? };
    Ok(if v.is_empty() { VOZ_DBFS } else { em_db(&v).clamp(MUSICA_DBFS.0, MUSICA_DBFS.1) })
}

/// Um bocado da música, a apagar-se no fim para não acabar num corte.
fn nota(mut v: Vec<Amostra>) -> Vec<Amostra> {
    let n = v.len().max(1) as f32;
    v.iter_mut().enumerate().for_each(|(i, s)| *s = s.map(|x| x * (3.0 * (1.0 - i as f32 / n)).min(1.0) * (i as f32 / 240.0).min(1.0)));
    v
}

/// O que leva à gama: a cauda de `som` tocada ao contrário, a crescer até ao corte. Acaba nele.
fn sopro(som: &[Amostra]) -> Vec<Amostra> {
    let mut s = sala(som, amostras(SOPRO_MS + 400) as usize);
    s.reverse();
    // Os primeiros ecos demoram a chegar: ao contrário, isso era um buraco mesmo antes do corte.
    while s.last().is_some_and(|x| x[0].abs().max(x[1].abs()) < 1e-6) {
        s.pop();
    }
    let mut s = s.split_off(s.len().saturating_sub(amostras(SOPRO_MS) as usize));
    let n = s.len();
    for (i, x) in s.iter_mut().enumerate() {
        // Nasce do nada e fecha em 5 ms, para não estalar no corte.
        let g = (i as f32 / n as f32).powi(2) * ((n - i) as f32 / 240.0).min(1.0);
        *x = x.map(|y| y * g);
    }
    s
}

/// Os sons do plano.
pub fn sons(plano: &Plano, musica: Musica) -> Result<Vec<Pedaco>, String> {
    let volta = |de: i64, ate: i64| a_volta(musica, plano.com_voz, de, ate);
    let cauda = |ms: i64, quer: i64| amostras((plano.total_ms - SILENCIO_NO_FIM_MS - ms).clamp(0, quer)) as usize;
    let mut v = Vec::new();
    for m in &plano.momentos {
        let s = semente(m.ms + 1);
        match m.que {
            Que::Luz => {
                let n = volta(0, 2500)? + m.volume_db;
                v.push(Pedaco { inicio: amostras(m.ms), som: ao_nivel(acender(amostras(ACENDE_MS) as usize, amostras(1300) as usize, s), n - 14.0) });
            }
            Que::Gama => {
                let n = volta(m.ms - 600, m.ms + 1200)? + m.volume_db;
                let golpe = impacto(s);
                let tocado = nota(musica(m.ms, m.ms + 400)?);
                let sopro = sopro(if em_db(&tocado) < MUSICA_DBFS.0 { &golpe } else { &tocado });
                v.push(Pedaco { inicio: amostras(m.ms) - sopro.len() as i64, som: ao_nivel(sopro, n - 11.0) });
                v.push(Pedaco { inicio: amostras(m.ms), som: ao_nivel(sala(&golpe, cauda(m.ms, 1100)), n - 18.0) });
                v.push(Pedaco { inicio: amostras(m.ms), som: ao_nivel(golpe, n - 4.0) });
            }
            Que::Logotipo => {
                let n = volta(m.ms - 600, m.ms + SEGURA_MS)? + m.volume_db;
                let golpe = impacto(s);
                v.push(Pedaco { inicio: amostras(m.ms), som: ao_nivel(sala(&golpe, cauda(m.ms, CAUDA_MS)), n - 8.0) });
                v.push(Pedaco { inicio: amostras(m.ms), som: ao_nivel(golpe, n) });
            }
        }
    }
    // A cauda da última nota da música, com a harmonia dela. Vai com o fecho mesmo sem a pancada: senão era um corte.
    if let Some(ms) = plano.fecho_ms {
        let nota = nota(musica(ms - 60, ms + SEGURA_MS + DESCE_MS)?);
        let forte = em_db(&nota);
        if forte > -60.0 {
            v.push(Pedaco { inicio: amostras(ms - 60), som: ao_nivel(sala(&nota, cauda(ms, CAUDA_MS) + amostras(60) as usize), forte - 5.0) });
        }
    }
    v.retain(|p| !p.som.is_empty());
    Ok(v)
}

#[cfg(test)]
#[path = "momentos_testes.rs"]
mod testes;
