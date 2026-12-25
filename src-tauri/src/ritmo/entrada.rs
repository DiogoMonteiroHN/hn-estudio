//! Onde a música começa. Num vídeo de publicidade, escolhe-se para a entrada mais forte dela cair no primeiro instante da gama (o
//! último plano) ou, se não der, no logótipo. Nos outros, para o último golpe dela (`partes`) cair quando entra o cartão ou, sem cartão,
//! mesmo no fim: a música acaba com o vídeo, em vez de desaparecer a meio. Os planos são os mesmos: só anda a música, e os cortes que
//! estavam nas batidas continuam nelas. Numa música a sério as batidas não estão todas à mesma distância, e por isso cada corte acerta-se uns centésimos de segundo (`acertar`).
//!
//! Se o Davi escolheu o início à mão (`Ritmo::inicio_por`), não se lhe mexe.

use serde::Serialize;

use super::desenho::onde_se_fala;
use super::encaixe::{encaixar_ao_pe, Encaixe, NA_BATIDA};
use super::momentos::{onde_entra_a_gama, publicidade};
use crate::corte::{exportar, musica};
use crate::motion;
use crate::projecto::ritmo::Remate;
use crate::projecto::{Musica, Projecto};

/// Uma entrada a menos disto do corte sente-se como sendo nele.
const JUNTO_MS: i64 = 60;
/// Mais silêncio do que isto no princípio do vídeo parece um engano.
const CALADA_NO_PRINCIPIO_MS: i64 = 1000;
/// Tem de haver música para lá do fim, para acabar no logótipo sem ser cortada.
const FOLGA_NO_FIM_MS: i64 = 500;
/// Um corte a menos de uma imagem (a 25 por segundo) de uma batida ainda é o corte dela: acerta-se, e ninguém dá por isso.
const DA_BATIDA_MS: i64 = 40;
/// Quanto se afina para os cortes caírem todos ao pé das batidas deles.
const AFINAR_MS: i64 = 25;
/// Mais do que isto num corte já não é acertar: era outra batida.
const ACERTO_MAXIMO_MS: i64 = 2 * DA_BATIDA_MS;
/// A entrada suave de origem (`musica_entrada_ms`, em `projecto/modelo.rs`).
pub(super) const ENTRADA_SUAVE_MS: i64 = 1000;

/// A saída suave de origem (`musica_saida_ms`, em `projecto/modelo.rs`).
pub(super) const SAIDA_SUAVE_MS: i64 = 2000;
/// O último golpe pode cair até aqui, antes ou depois de o cartão começar a entrar; e, sem cartão, até isto antes do que devia.
const NO_CARTAO: (i64, i64) = (-60, 600);
const ANTES_DO_FIM_MS: i64 = 900;
/// O golpe ouve-se inteiro durante isto, e só depois começa a saída suave.
const SEGURA_MS: i64 = 400;
/// Começar fora de uma batida forte nota-se: vale mais o golpe cair um pouco ao lado.
const FORA_DO_COMPASSO_MS: i64 = 400;
/// Se a parte do fim for muito mais calma do que a que se ouvia, o vídeo perdia força.
const MAIS_CALMA_DB: f64 = 3.0;

pub const PELA_MONTAGEM: &str = "montagem";

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Comeco {
    pub inicio_ms: i64,
    pub entrada_ms: i64,
    pub saida_ms: i64,
    /// `gama` ou `logotipo`: onde a música entra com força. `fim`: onde ela dá o último golpe. `principio`: voltou a começar do princípio.
    pub cai_em: &'static str,
    /// Esse instante, na linha do tempo.
    pub ms: i64,
}

/// Os cortes, e as batidas da música: para onde ela pode andar sem os tirar de lá.
struct Grelha {
    batidas: Vec<i64>,
    cortes: Vec<i64>,
    /// Onde a música começa agora, e quantos cortes estão nas batidas dela.
    actual: i64,
    precisa: usize,
}
impl Grelha {
    fn de(p: &Projecto, m: &Musica) -> Self {
        let mut fim = 0;
        let cortes = exportar::clips_de_video(p).iter().map(|c| { fim += c.duracao_ms(); fim }).collect();
        let mut batidas = p.ritmo.batidas_ms.clone();
        batidas.sort_unstable();
        let mut g = Grelha { batidas, cortes, actual: m.inicio_no_ficheiro_ms.max(0), precisa: 0 };
        g.precisa = if p.ritmo.encaixar { g.nas_batidas(g.actual, NA_BATIDA) } else { 0 };
        g
    }
    fn fim(&self) -> i64 {
        self.cortes.last().copied().unwrap_or(0)
    }
    fn perto(&self, t: i64) -> Option<i64> {
        let i = self.batidas.partition_point(|b| *b < t);
        self.batidas[i.saturating_sub(1)..(i + 1).min(self.batidas.len())].iter().copied().min_by_key(|b| (b - t).abs())
    }
    fn nas_batidas(&self, inicio: i64, folga: i64) -> usize {
        self.cortes.iter().filter(|c| self.perto(inicio + **c).is_some_and(|b| (b - inicio - **c).abs() <= folga)).count()
    }
    /// A música pode começar aqui: há som logo, e os cortes ficam nas batidas.
    fn serve(&self, p: &Projecto, inicio: i64) -> bool {
        inicio >= 0
            && !p.ritmo.pausas_ms.iter().any(|[i, f]| *i <= inicio && *f > inicio + CALADA_NO_PRINCIPIO_MS)
            && self.nas_batidas(inicio, DA_BATIDA_MS) >= self.precisa
    }
}

/// `Err` = porque é que a música fica a começar onde estava. `a_pedido`: o Davi carregou no botão, e pode mudar o que ele tinha escolhido.
pub fn escolher(p: &Projecto, a_pedido: bool) -> Result<Comeco, &'static str> {
    let m = musica::musica_do_projecto(p).ok_or("o vídeo não tem música")?;
    let r = &p.ritmo;
    if r.ficheiro.as_deref() != Some(m.caminho.as_str()) {
        return Err("as batidas da música ainda não estão contadas");
    }
    let da_montagem = r.inicio_por.as_deref() == Some(PELA_MONTAGEM);
    if !a_pedido && !da_montagem && (r.inicio_por.is_some() || m.inicio_no_ficheiro_ms != 0) {
        return Err("foste tu que escolheste onde a música começa");
    }
    let g = Grelha::de(p, m);
    if !publicidade(p) {
        return no_fim(p, m, &g, da_montagem);
    }
    if r.entradas.is_empty() {
        return Err("esta música não tem um momento em que entre com força");
    }
    let (fim, actual) = (g.fim(), g.actual);
    let acaba = fim + if motion::fecho_ms(p) > 0 { FOLGA_NO_FIM_MS } else { 0 };
    let serve = |inicio: i64| m.duracao_ms - inicio >= acaba && g.serve(p, inicio);
    let mut entradas = r.entradas.clone();
    entradas.sort_by(|a, b| b.forca.total_cmp(&a.forca));
    let alvos = [("gama", onde_entra_a_gama(&exportar::clips_de_video(p))), ("logotipo", (fim > 0 && motion::fecho_ms(p) > 0).then_some(fim))];
    for (cai_em, alvo) in alvos.into_iter().filter_map(|(n, a)| a.map(|a| (n, a))) {
        for e in &entradas {
            // De batida em batida, para os cortes que estão nelas lá ficarem; ou em cheio, se nenhum estiver.
            let de_batida = g.perto(actual + alvo).map(|b| actual + e.ms - b);
            let melhor = de_batida
                .into_iter()
                .chain([e.ms - alvo])
                .flat_map(|x| (-AFINAR_MS..=AFINAR_MS).map(move |d| x + d))
                .filter(|x| (e.ms - x - alvo).abs() <= JUNTO_MS && serve(*x))
                .min_by_key(|x| (e.ms - x - alvo).abs());
            if let Some(inicio_ms) = melhor {
                // A saída que ficou de quando isto não era um anúncio era para o último golpe, e aqui cortava a música a meio.
                let do_golpe = da_montagem && r.remate.is_some_and(|x| m.saida_ms == saida_para(x));
                let saida_ms = if do_golpe { SAIDA_SUAVE_MS } else { m.saida_ms };
                return Ok(Comeco { inicio_ms, entrada_ms: entrada_suave(p, m, inicio_ms, da_montagem), saida_ms, cai_em, ms: e.ms - inicio_ms });
            }
        }
    }
    Err("nenhuma entrada da música chega à gama nem ao logótipo sem tirar os cortes das batidas")
}

/// O último golpe da música no fim do vídeo.
fn no_fim(p: &Projecto, m: &Musica, g: &Grelha, da_montagem: bool) -> Result<Comeco, &'static str> {
    let x = p.ritmo.remate.ok_or("esta música não acaba com um golpe: desaparece devagar, ou corta a meio")?;
    let fim = g.fim();
    if fim <= 0 {
        return Err("o vídeo ainda não está montado");
    }
    let total = fim + motion::fecho_ms(p);
    // Depois do golpe ainda tem de haver vídeo para ele se ouvir e se apagar.
    let ultimo = total - SEGURA_MS - saida_para(x);
    // Um cartão curto de mais para ela se apagar por baixo dele é como se não houvesse.
    let no_cartao = total > fim && ultimo >= fim + NO_CARTAO.0;
    let (de, ate, alvo) = if no_cartao { (fim + NO_CARTAO.0, ultimo.min(fim + NO_CARTAO.1), fim) } else { (ultimo - ANTES_DO_FIM_MS, ultimo, ultimo) };
    let calam_se = onde_se_fala(p, &exportar::clips_de_video(p), total).iter().map(|f| f.1).fold(0, i64::max);
    let de = de.max(calam_se).max(0);
    // Com a fala quase até ao fim, a música já não volta a subir (`musica::curva`): o golpe não se ouvia.
    if calam_se > 0 && (calam_se > ate || total - calam_se < musica::CALMA_NAS_PONTAS_MS) {
        return Err("fala-se até ao fim do vídeo");
    }
    if de > ate {
        return Err("o vídeo é curto de mais para o final da música");
    }
    let alvo = alvo.clamp(de, ate);
    let na_forte = |inicio: i64| p.ritmo.fortes_ms.iter().any(|f| (f - inicio).abs() <= JUNTO_MS);
    // De batida em batida, para os cortes que estão nelas lá ficarem; ou em cheio, se nenhum estiver. Afina-se o menos que se puder.
    // As batidas são as da música toda: ela pode ter de começar antes de onde começa agora, se o vídeo cresceu.
    let fase = g.actual - g.perto(g.actual).unwrap_or(g.actual);
    let (inicio_ms, ..) = g
        .batidas
        .iter()
        .flat_map(|b| [b - g.actual, x.ms - (b + fase)])
        .filter(|t| (de - AFINAR_MS..=ate + AFINAR_MS).contains(t))
        .chain([alvo])
        .flat_map(|t| (-AFINAR_MS..=AFINAR_MS).map(move |d| (x.ms - t + d, t, d)))
        .filter(|(i, ..)| (de..=ate).contains(&(x.ms - i)) && g.serve(p, *i))
        .min_by_key(|(i, t, d)| ((t - alvo).abs() + if na_forte(*i) { 0 } else { FORA_DO_COMPASSO_MS }, d.abs()))
        .ok_or("o final da música não chega ao fim do vídeo sem tirar os cortes das batidas")?;
    // Sem isto, começava do princípio.
    let ouvia_se = volume_medio(p, 0, fim);
    if volume_medio(p, inicio_ms, x.ms).zip(ouvia_se).is_some_and(|(fica, era)| fica < era - MAIS_CALMA_DB) {
        return Err("a parte do fim desta música é muito mais calma");
    }
    let da_casa = m.saida_ms == SAIDA_SUAVE_MS || (da_montagem && m.saida_ms == saida_para(x));
    Ok(Comeco { inicio_ms, entrada_ms: entrada_suave(p, m, inicio_ms, da_montagem), saida_ms: if da_casa { saida_para(x) } else { m.saida_ms }, cai_em: "fim", ms: x.ms - inicio_ms })
}

/// O volume médio (dBFS) dos compassos entre dois instantes do ficheiro.
fn volume_medio(p: &Projecto, de: i64, ate: i64) -> Option<f64> {
    let v: Vec<f64> = p.ritmo.compassos.iter().filter(|c| c.ms >= de && c.ms < ate).map(|c| 10f64.powf(f64::from(c.db) / 10.0)).collect();
    (!v.is_empty()).then(|| 10.0 * (v.iter().sum::<f64>() / v.len() as f64).log10())
}

/// A saída suave que a montagem põe quando a música acaba no último golpe: o que ele fica a soar, sem lhe tocar.
pub(super) fn saida_para(x: Remate) -> i64 {
    (x.cauda_ms - SEGURA_MS).clamp(200, 1400)
}

/// Mudou o vídeo, e o começo que a montagem escolheu já não serve: escolhe-se outro ou, se não houver, a música volta a começar do princípio.
/// (Num vídeo de publicidade fica onde estava, se a música ainda chegar ao fim: aí só se perde a pancada.)
pub fn outra_vez(p: &Projecto) -> Option<Comeco> {
    escolher(p, false).ok().or_else(|| {
        let m = musica::musica_do_projecto(p).filter(|_| p.ritmo.inicio_por.as_deref() == Some(PELA_MONTAGEM))?;
        let total = exportar::clips_de_video(p).iter().map(|c| c.duracao_ms()).sum::<i64>() + motion::fecho_ms(p);
        if publicidade(p) && m.duracao_ms - m.inicio_no_ficheiro_ms >= total {
            return None;
        }
        let mut m = m.clone();
        do_principio(p, &mut m);
        Some(Comeco { inicio_ms: 0, entrada_ms: m.entrada_ms, saida_ms: m.saida_ms, cai_em: "principio", ms: 0 })
    })
}

/// A música como estava antes de a montagem lhe escolher o começo. O que quem edita mudou à mão fica.
pub(super) fn do_principio(p: &Projecto, m: &mut Musica) {
    if m.entrada_ms == entrada_para(p, m.inicio_no_ficheiro_ms) {
        m.entrada_ms = ENTRADA_SUAVE_MS;
    }
    if p.ritmo.remate.is_some_and(|x| m.saida_ms == saida_para(x)) {
        m.saida_ms = SAIDA_SUAVE_MS;
    }
    m.inicio_no_ficheiro_ms = 0;
}

/// Se a música entra com força logo no princípio do vídeo, a entrada suave acaba antes: senão essa pancada saía a meio volume. Uma que
/// caia no primeiro instante fica com a entrada suave: sem ela, a música começava num estalo. Um valor que nem é o de origem nem o que a
/// montagem lá pôs é de quem edita, e fica.
fn entrada_suave(p: &Projecto, m: &Musica, inicio_ms: i64, da_montagem: bool) -> i64 {
    let da_casa = m.entrada_ms == ENTRADA_SUAVE_MS || (da_montagem && m.entrada_ms == entrada_para(p, m.inicio_no_ficheiro_ms));
    if da_casa { entrada_para(p, inicio_ms) } else { m.entrada_ms }
}

/// A entrada suave que a montagem põe quando a música começa em `inicio`.
pub(super) fn entrada_para(p: &Projecto, inicio: i64) -> i64 {
    p.ritmo.entradas.iter().map(|e| e.ms - inicio).filter(|t| (100..ENTRADA_SUAVE_MS).contains(t)).min().map_or(ENTRADA_SUAVE_MS, |t| t - 50)
}

/// Com a música a começar em `c`, os cortes vão outra vez às batidas. `None` = ficam como estão: já lá caem, o Davi editou-os à mão, ou
/// o encaixe queria levar algum para outra batida.
pub fn acertar(p: &Projecto, c: &Comeco) -> Option<Encaixe> {
    let m = musica::musica_do_projecto(p)?.clone();
    if !p.ritmo.encaixar || p.linha_do_tempo.editada_a_mao || m.inicio_no_ficheiro_ms == c.inicio_ms {
        return None;
    }
    let mut q = p.clone();
    musica::definir(&mut q, Some(Musica { inicio_no_ficheiro_ms: c.inicio_ms, ..m }));
    let quem_fala = |v: &[crate::projecto::Clip]| crate::ia::por_cima::levantar(v, |_| true).0;
    let antes = quem_fala(&exportar::clips_de_video(p));
    let fins = |v: &[crate::projecto::Clip]| v.iter().scan(0, |t, c| { *t += c.duracao_ms(); Some(*t) }).collect::<Vec<i64>>();
    let a = fins(&antes);
    let e = encaixar_ao_pe(&q, false, Some(&a));
    let d = fins(&quem_fala(&e.clips));
    (a != d && a.len() == d.len() && a.iter().zip(&d).all(|(a, d)| (a - d).abs() <= ACERTO_MAXIMO_MS)).then_some(e)
}

/// Para o ecrã: o começo escolhido e os cortes acertados a ele, ou porque ficou como estava.
#[derive(Debug, Clone, Serialize)]
pub struct Resposta {
    pub comeco: Option<Comeco>,
    pub encaixe: Option<Encaixe>,
    pub porque: Option<&'static str>,
}

#[tauri::command]
pub fn ritmo_entrada(projecto: Projecto, a_pedido: bool) -> Resposta {
    let r = escolher(&projecto, a_pedido);
    let porque = r.as_ref().err().copied();
    let comeco = r.ok().or_else(|| outra_vez(&projecto));
    Resposta { encaixe: comeco.as_ref().and_then(|c| acertar(&projecto, c)), porque, comeco }
}

#[cfg(test)]
#[path = "entrada_testes.rs"]
mod testes;
