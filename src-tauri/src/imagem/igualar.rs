//! Igualar a cor dos planos à de um que se escolheu. O que se compara é a **pele**, que é a mesma em todos: comparar a imagem
//! toda punha uma flor vermelha em grande plano a puxar o resto para o verde. O sítio do verniz fica fora da conta.
//!
//! O que se muda são os ajustes simples de cada plano (exposição e temperatura), à vista no separador Cor e sem mais contas
//! novas: o visor e o vídeo já os fazem iguais. Mede-se na cópia leve, que já está em Rec.709.
//!
//! **Medido em planos verdadeiros da mesma mão com a mesma luz (22/12/2026):** a temperatura da pele varia ±20 e a tinta ±45,
//! porque uma ponta do dedo é mais rosada do que a palma. Por isso a tinta não se acerta, e a temperatura só acima disso.
//!
//! **Sozinho** (`igualar_sozinho`, quando a IA acaba o vídeo) ninguém diz que plano está certo. Num vídeo de produto quase nunca há
//! pele: compara-se o **branco** da embalagem (a tampa, o bordo do frasco). A cor certa é a do plano em que ele se vê mais branco, e a
//! do produto vem atrás; a luz é a do plano do meio. Se o branco for creme em todos, fica creme: a mesma cor em todos já está igual.
//! O branco mede-se na maior mancha clara e lisa. **Medido a 24/12/2026:** os pontos com menos cor da imagem, sem mais nada, eram os
//! contornos do logótipo e o aro, e diziam branca uma tampa verde-menta. Depois de acertar mede-se outra vez, e o que ainda se nota diz-se.
//!
//! Pela pele também só se corrige um bocado, porque ninguém disse que é a mesma pessoa; e num plano de fundo branco a luz não desce: para
//! ficar com a pele de um plano escuro, um macro de unhas em fundo branco perdia 0,8 stops e o branco saía cinzento (ensaio de 24/12/2026).

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::corte::cor;
use crate::corte::{copias, ferramentas};
use crate::projecto::{AjusteDeCor, Bruto};

/// O lado mais curto da imagem em que se mede, e em quantos instantes do plano.
const LADO: usize = 160;
const INSTANTES: usize = 4;
/// Com menos pele do que isto (parte da imagem) não se compara.
const PELE_MINIMA: f64 = 0.03;
/// Até onde se corrige: mais do que isto já não é a mesma luz, ou é outra pessoa. Stops e temperatura.
const LIMITES: [f64; 2] = [0.8, 90.0];
/// Abaixo disto é o que a pele já varia sozinha.
const JA_IGUAL: [f64; 2] = [0.15, 22.0];

/// O branco é a parte menos viva da imagem (esta parte dela), se for mesmo quase sem cor: num fundo rosa claro sem mais nada, o menos
/// vivo ainda é rosa, e «corrigi-lo» punha o vídeo cinzento.
const BRANCO_MINIMO: f64 = 0.02;
const QUASE_SEM_COR: f64 = 0.11;
/// Um ponto liso não difere dos vizinhos mais do que isto em nenhum canal: fora disso é um contorno, que mistura duas cores.
const LISO: f64 = 0.06;
/// Que parte da imagem tem de ser a mancha para ser a tampa; a partir de quanto se confia mesmo na cor dela; e acima de quanto já é o fundo,
/// que só serve se não houver mais nenhuma.
const TAMPA: f64 = 0.01;
const TAMPA_GRANDE: f64 = 0.03;
const JA_E_FUNDO: f64 = 0.35;
/// Abaixo disto (0 a 1, como se vê) é cinzento ou sombra: diz a cor da luz, mas não quanta há.
const BRANCO_CLARO: f64 = 0.72;
/// O branco de um vídeo acabado não é cinzento: num anúncio, se nenhum plano chega aqui, sobem todos na direcção disto.
const BRANCO_LIMPO: f64 = 0.85;
/// Até onde se corrige pelo branco: stops, temperatura e tinta. E abaixo de quanto não se nota.
/// A tinta é a mais prudente: a tampa branca de um frasco cor-de-rosa apanha-lhe a cor, e tirá-la toda esverdeava o resto.
const LIMITES_DO_BRANCO: [f64; 3] = [0.35, 50.0, 30.0];
const NEM_SE_NOTA: [f64; 3] = [0.07, 6.0, 8.0];
/// O fundo é branco se for esta parte da imagem. Aqui um branco estoirado também conta.
const FUNDO_BRANCO: f64 = 0.15;
/// Mas verde não vem de um frasco cor-de-rosa: numa tampa grande, esse tira-se quase todo.
const VERDE_NUMA_TAMPA: f64 = 60.0;
/// Depois de acertado, a partir daqui a diferença ainda se vê de um plano para o outro: temperatura e tinta.
const AINDA_SE_NOTA: [f64; 2] = [18.0, 24.0];

#[derive(Debug, Clone, Deserialize)]
pub struct PlanoAIgualar {
    pub clip_id: String,
    pub bruto_id: String,
    pub de_ms: i64,
    pub ate_ms: i64,
    pub cor: Option<AjusteDeCor>,
    /// Onde está o verniz ou o produto (x, y, largura, altura, 0–1 do fotograma): não conta como pele.
    pub fora: Option<[f64; 4]>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Acerto {
    pub clip_id: String,
    /// `acertar`, `igual` (não se nota diferença), `sem_pele` ou `longe` (a diferença é grande demais: decide o Davi).
    pub estado: &'static str,
    /// Os ajustes do plano para ficar igual; só com `acertar`.
    pub cor: Option<AjusteDeCor>,
    /// Quanto muda em relação ao que se vê agora: stops e temperatura.
    pub muda: [f64; 2],
    /// Só em `igualar_sozinho`: mesmo depois disto, o branco deste plano ainda se vê de outra cor.
    pub nota_se: bool,
}

/// O branco que se vê num plano, em luz linear. `grande`: medido numa tampa que se vê bem, e não em contornos.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Branco {
    cor: [f64; 3],
    grande: bool,
}

/// Tom de pele, da mais clara à mais escura: do laranja ao rosado, nem cinzento nem vivo.
fn e_pele([r, g, b]: [f64; 3]) -> bool {
    if !(r > g && g > b && r > 0.2 && r < 0.97) {
        return false;
    }
    let (croma, tom) = (r - b, 60.0 * (g - b) / (r - b));
    (0.1..0.7).contains(&(croma / r)) && (2.0..50.0).contains(&tom)
}

/// A cor da pele (luz linear) em fotogramas RGB de 8 bits, sem o que está em `fora`. Conta só a metade com mais luz, sem os
/// brilhos: na sombra a pele satura e toma a cor do que está ao lado.
fn pele(imagens: &[u8], (l, a): (usize, usize), fora: Option<[f64; 4]>) -> Option<[f64; 3]> {
    let dentro_de = |k: usize| {
        let (x, y) = ((k % l) as f64 / l as f64, (k / l % a) as f64 / a as f64);
        fora.is_some_and(|[fx, fy, fl, fa]| (fx..fx + fl).contains(&x) && (fy..fy + fa).contains(&y))
    };
    let mut v: Vec<[f64; 3]> = imagens
        .chunks_exact(3)
        .enumerate()
        .filter(|(k, _)| !dentro_de(*k))
        .map(|(_, p)| [p[0], p[1], p[2]].map(|x| x as f64 / 255.0))
        .filter(|c| e_pele(*c))
        .map(|c| c.map(cor::linear_709))
        .collect();
    let n = v.len();
    if n < 40 || (n as f64) < (imagens.len() / 3) as f64 * PELE_MINIMA {
        return None;
    }
    v.sort_unstable_by(|a, b| a[1].total_cmp(&b[1]));
    let v = &v[n / 2..n * 95 / 100];
    let meio = |f: &dyn Fn(&[f64; 3]) -> f64| {
        let mut x: Vec<f64> = v.iter().map(f).collect();
        let k = x.len() / 2;
        *x.select_nth_unstable_by(k, |a, b| a.total_cmp(b)).1
    };
    let verde = meio(&|c| c[1]);
    Some([meio(&|c| c[0] / c[1]) * verde, verde, verde / meio(&|c| c[1] / c[2])])
}

fn sem_cor(c: [f64; 3]) -> f64 {
    let (maior, menor) = (c[0].max(c[1]).max(c[2]), c[0].min(c[1]).min(c[2]));
    (maior - menor) / maior.max(1e-3)
}

/// Nem sombra, nem um brilho estoirado, que é branco seja qual for a luz.
fn com_luz(c: [f64; 3]) -> bool {
    (0.45..0.965).contains(&c[0].max(c[1]).max(c[2]))
}

/// O valor do meio de cada canal, em luz linear.
fn cor_do_meio(v: &[[f64; 3]]) -> [f64; 3] {
    std::array::from_fn(|k| {
        let mut x: Vec<f64> = v.iter().map(|c| c[k]).collect();
        let meio = x.len() / 2;
        cor::linear_709(*x.select_nth_unstable_by(meio, f64::total_cmp).1)
    })
}

/// A cor do branco em fotogramas RGB de 8 bits, com estas medidas cada um, ou `None` se não há nada branco à vista.
fn branco(imagens: &[u8], (l, a): (usize, usize)) -> Option<Branco> {
    let v: Vec<[f64; 3]> = imagens.chunks_exact(3).map(|p| [p[0], p[1], p[2]].map(|x| f64::from(x) / 255.0)).collect();
    let (mut da_tampa, mut parte) = (Vec::new(), 0.0);
    for f in v.chunks_exact(l * a) {
        let liso = |k: usize| {
            let (x, y) = (k % l, k / l);
            let perto = (y.saturating_sub(1)..=(y + 1).min(a - 1)).flat_map(|y| (x.saturating_sub(1)..=(x + 1).min(l - 1)).map(move |x| y * l + x));
            let (mut menor, mut maior) = ([f64::MAX; 3], [f64::MIN; 3]);
            for q in perto {
                (0..3).for_each(|i| (menor[i], maior[i]) = (menor[i].min(f[q][i]), maior[i].max(f[q][i])));
            }
            (0..3).all(|i| maior[i] - menor[i] < LISO)
        };
        // Com folga na cor: uma mancha não se parte por ser mais viva numa ponta. O que conta é a cor do meio dela.
        let mascara: Vec<bool> = (0..f.len()).map(|k| com_luz(f[k]) && sem_cor(f[k]) < 2.0 * QUASE_SEM_COR && liso(k)).collect();
        let mut brancas: Vec<Vec<[f64; 3]>> = super::textura::manchas_de(&mascara, l)
            .into_iter()
            .map(|(_, pontos)| pontos.into_iter().map(|k| f[k]).collect::<Vec<_>>())
            .filter(|m| m.len() as f64 >= TAMPA * f.len() as f64 && sem_cor(cor_do_meio(m).map(cor::oetf_709)) <= QUASE_SEM_COR)
            .collect();
        brancas.sort_by_key(|m| (m.len() as f64 > JA_E_FUNDO * f.len() as f64, std::cmp::Reverse(m.len())));
        if let Some(m) = brancas.into_iter().next() {
            parte += m.len() as f64 / v.len() as f64;
            da_tampa.extend(m);
        }
    }
    if !da_tampa.is_empty() {
        return Some(Branco { cor: cor_do_meio(&da_tampa), grande: parte >= TAMPA_GRANDE });
    }
    // Sem tampa à vista, o que houver com menos cor: um bordo, umas letras.
    let quantos = (v.len() as f64 * BRANCO_MINIMO) as usize;
    let mut v: Vec<(f64, [f64; 3])> = v.into_iter().filter(|c| com_luz(*c)).map(|c| (sem_cor(c), c)).collect();
    if quantos < 40 || v.len() <= quantos {
        return None;
    }
    let ultimo = v.select_nth_unstable_by(quantos, |a, b| a.0.total_cmp(&b.0)).1 .0;
    if ultimo > QUASE_SEM_COR {
        return None;
    }
    Some(Branco { cor: cor_do_meio(&v[..quantos].iter().map(|x| x.1).collect::<Vec<_>>()), grande: false })
}

/// Uns fotogramas do plano, em RGB pequeno, uns a seguir aos outros; e as medidas de cada um.
fn ler(ficheiro: &Path, medidas: (u32, u32), p: &PlanoAIgualar) -> Result<(Vec<u8>, (usize, usize)), String> {
    let (bl, ba) = (medidas.0.max(1) as f64, medidas.1.max(1) as f64);
    let k = LADO as f64 / bl.min(ba);
    let (l, a) = (((bl * k / 2.0).round() as usize) * 2, ((ba * k / 2.0).round() as usize) * 2);
    let mut imagens = Vec::new();
    for n in 0..INSTANTES {
        let ms = p.de_ms as f64 + (p.ate_ms - p.de_ms) as f64 * (n as f64 + 0.5) / INSTANTES as f64;
        let o = ferramentas::comando("ffmpeg")
            .args(["-v", "error", "-ss", &format!("{:.3}", ms.max(0.0) / 1000.0), "-i"])
            .arg(ficheiro)
            .args(["-an", "-frames:v", "1", "-vf", &format!("scale={l}:{a}:flags=area:in_color_matrix=bt709:in_range=tv:out_range=pc,format=gbrp,format=rgb24"), "-f", "rawvideo", "-"])
            .output()
            .map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
        if o.stdout.len() == l * a * 3 {
            imagens.extend(o.stdout);
        }
    }
    if imagens.is_empty() {
        return Err("não consegui ler um dos planos".into());
    }
    Ok((imagens, (l, a)))
}

const LUMA: [f64; 3] = [0.2126, 0.7152, 0.0722];

/// A luz e a temperatura da pele com estes ajustes, em stops e nos números do cursor.
fn como_se_ve(pele: [f64; 3], a: &AjusteDeCor) -> [f64; 2] {
    let g = cor::ganhos(a);
    let c: [f64; 3] = std::array::from_fn(|k| pele[k] * g[k]);
    [c.iter().zip(LUMA).map(|(c, l)| c * l).sum::<f64>().log2(), (c[0] / c[2]).log2() / 2.0 / cor::TEMPERATURA_STOPS * 100.0]
}

fn acertar(certa: ([f64; 3], AjusteDeCor), p: &PlanoAIgualar, esta: Option<[f64; 3]>) -> Acerto {
    let sem = |estado, muda| Acerto { clip_id: p.clip_id.clone(), estado, cor: None, muda, nota_se: false };
    let Some(esta) = esta else { return sem("sem_pele", [0.0; 2]) };
    let tem = p.cor.map(AjusteDeCor::limitado).unwrap_or_default();
    let alvo = como_se_ve(certa.0, &certa.1);
    // Parte-se do tratamento do plano certo (contraste, saturação e tinta) com a luz e a temperatura que este já tem.
    let mut novo = AjusteDeCor { exposicao: tem.exposicao, temperatura: tem.temperatura, ..certa.1 };
    let falta = alvo[1] - como_se_ve(esta, &novo)[1];
    if falta.abs() > JA_IGUAL[1] {
        novo.temperatura = (novo.temperatura + falta).round();
    }
    let falta = alvo[0] - como_se_ve(esta, &novo)[0];
    if falta.abs() > JA_IGUAL[0] {
        novo.exposicao = ((novo.exposicao + falta) * 100.0).round() / 100.0;
    }
    let muda = [novo.exposicao - tem.exposicao, novo.temperatura - tem.temperatura];
    // O limite conta-se a partir do que se filmou, com os mesmos ajustes do plano certo.
    if (novo.exposicao - certa.1.exposicao).abs() > LIMITES[0] || (novo.temperatura - certa.1.temperatura).abs() > LIMITES[1] || novo.limitado() != novo {
        return sem("longe", muda);
    }
    if novo == tem {
        return sem("igual", muda);
    }
    Acerto { cor: Some(novo), ..sem("acertar", muda) }
}

/// Quatro de cada vez: cada plano são quatro leituras curtas, e num vídeo longo há dezenas.
fn a_quatro<R: Send>(planos: &[PlanoAIgualar], f: impl Fn(&PlanoAIgualar) -> Result<R, String> + Sync) -> Vec<Result<R, String>> {
    let f = &f;
    planos
        .chunks(4)
        .flat_map(|grupo| {
            std::thread::scope(|s| {
                let fios: Vec<_> = grupo.iter().map(|p| s.spawn(move || f(p))).collect();
                fios.into_iter().map(|x| x.join().unwrap_or_else(|_| Err("não consegui medir um dos planos".into()))).collect::<Vec<_>>()
            })
        })
        .collect()
}

fn do_bruto(brutos: &[Bruto], p: &PlanoAIgualar, onde: &(impl Fn(&Bruto) -> Result<PathBuf, String> + Sync)) -> Result<(Vec<u8>, (usize, usize)), String> {
    let b = brutos.iter().find(|b| b.id == p.bruto_id).ok_or("falta um dos vídeos")?;
    ler(&onde(b)?, b.media.medidas().unwrap_or((1080, 1920)), p)
}

/// O que falta a cada plano para a pele ficar como em `certo`. `onde` diz que ficheiro se lê de cada bruto.
pub fn igualar(brutos: &[Bruto], certo: &PlanoAIgualar, planos: &[PlanoAIgualar], onde: impl Fn(&Bruto) -> Result<PathBuf, String> + Sync) -> Result<Vec<Acerto>, String> {
    let medir = |p: &PlanoAIgualar| do_bruto(brutos, p, &onde).map(|(v, m)| pele(&v, m, p.fora));
    let Some(certa) = medir(certo)? else { return Err("Neste plano não se vê pele que chegue para comparar. Escolhe um com uma mão ou uma cara.".to_string()) };
    let certa = (certa, certo.cor.map(AjusteDeCor::limitado).unwrap_or_default());
    planos.iter().zip(a_quatro(planos, medir)).map(|(p, m)| Ok(acertar(certa, p, m?))).collect()
}

/// O do meio, pela ordem de `f`.
fn do_meio<T: Copy>(v: &[T], f: impl Fn(&T) -> f64) -> Option<T> {
    let mut v = v.to_vec();
    v.sort_by(|a, b| f(a).total_cmp(&f(b)));
    v.get(v.len() / 2).copied()
}

fn luma(c: [f64; 3]) -> f64 {
    c.iter().zip(LUMA).map(|(c, l)| c * l).sum()
}

/// Quanto falta a esta cor para ser a `certa`, em temperatura e tinta.
fn falta(esta: [f64; 3], certa: [f64; 3]) -> [f64; 2] {
    let azul = |c: [f64; 3]| (c[2] / c[0]).log2() / 2.0;
    let verde = |c: [f64; 3]| (c[1] / (c[0] * c[2]).sqrt()).log2();
    [(azul(esta) - azul(certa)) / cor::TEMPERATURA_STOPS * 100.0, (verde(esta) - verde(certa)) / cor::TINTA_STOPS * 100.0]
}

/// Os ajustes que põem este branco como o `certo`, com a luz de `alvo` (stops); cada um só até onde se confia.
fn pelo_branco(esta: Branco, certo: [f64; 3], alvo: Option<f64>) -> [f64; 3] {
    let cabe = |v: f64, k: usize| if v.abs() < NEM_SE_NOTA[k] { 0.0 } else { v.clamp(-LIMITES_DO_BRANCO[k], if k == 2 && esta.grande { VERDE_NUMA_TAMPA } else { LIMITES_DO_BRANCO[k] }) };
    let [temperatura, tinta] = falta(esta.cor, certo);
    let luz = alvo.map_or(0.0, |a| cabe(a - luma(esta.cor).log2(), 0));
    [(luz * 100.0).round() / 100.0, cabe(temperatura, 1).round(), cabe(tinta, 2).round()]
}

/// Ninguém disse que plano está certo. Compara-se o que houver em mais planos, o branco ou a pele. Só muda os que ainda não têm cor
/// escolhida; os outros contam para a média, como se vêem. `entram`: os que acabaram de entrar num vídeo já acertado. Acertam-se pelos que lá
/// estavam e não dizem qual é a cor certa: com o branco mais limpo de todos, ficavam como vieram e eram os outros a parecer de outra cor.
pub fn igualar_sozinho(brutos: &[Bruto], planos: &[PlanoAIgualar], entram: &[String], limpo: bool, onde: impl Fn(&Bruto) -> Result<PathBuf, String> + Sync) -> Result<Vec<Acerto>, String> {
    let vistos = a_quatro(planos, |p| do_bruto(brutos, p, &onde)).into_iter().collect::<Result<Vec<_>, _>>()?;
    let medidos: Vec<_> = planos.iter().zip(&vistos).map(|(p, (v, m))| (branco(v, *m), pele(v, *m, p.fora))).collect();
    let entrou = |p: &PlanoAIgualar| entram.contains(&p.clip_id);
    let ja_la: Vec<bool> = planos.iter().map(|p| !entrou(p) || planos.iter().all(entrou)).collect();
    let mut acertos = decidir_sozinho(planos, &medidos, &ja_la, limpo);
    let pela_pele = !compara_se_o_branco(&medidos, &ja_la);
    for (a, (v, _)) in acertos.iter_mut().zip(&vistos) {
        if let Some(fundo) = fundo_branco(v) {
            sem_o_sujar(a, fundo, pela_pele, limpo);
        }
    }
    ver_se_ainda_se_nota(planos, &vistos, &ja_la, &mut acertos);
    Ok(acertos)
}

/// A cor do fundo, em luz linear, se for branco.
fn fundo_branco(imagens: &[u8]) -> Option<[f64; 3]> {
    let brancos: Vec<[f64; 3]> = imagens
        .chunks_exact(3)
        .map(|p| [p[0], p[1], p[2]].map(|x| f64::from(x) / 255.0))
        .filter(|c| c[0].max(c[1]).max(c[2]) >= BRANCO_CLARO && sem_cor(*c) <= QUASE_SEM_COR)
        .collect();
    (brancos.len() as f64 >= FUNDO_BRANCO * (imagens.len() / 3) as f64).then(|| cor_do_meio(&brancos))
}

/// Um fundo branco não escurece para ficar com a luz dos outros, nem passa de frio a quente (ou ao contrário): pára no branco. Quem se acertou
/// pelo branco já tem a cor medida nele; e num anúncio (`limpo`) a luz também, que aí os brancos nunca descem de `BRANCO_LIMPO`.
fn sem_o_sujar(a: &mut Acerto, fundo: [f64; 3], pela_pele: bool, limpo: bool) {
    let Some(c) = &mut a.cor else { return };
    if pela_pele || !limpo {
        c.exposicao = c.exposicao.max(0.0);
    }
    if pela_pele {
        let ate_ao_branco = falta(fundo, [1.0; 3])[0].round();
        c.temperatura = c.temperatura.clamp(ate_ao_branco.min(0.0), ate_ao_branco.max(0.0));
    }
    a.muda = [c.exposicao, c.temperatura];
    if *c == AjusteDeCor::default() {
        (a.cor, a.estado) = (None, "igual");
    }
}

/// Mede outra vez, já com os ajustes: o que passou do limite, ou não se corrige com temperatura e tinta, diz-se a quem edita.
fn ver_se_ainda_se_nota(planos: &[PlanoAIgualar], vistos: &[(Vec<u8>, (usize, usize))], ja_la: &[bool], acertos: &mut [Acerto]) {
    let depois: Vec<Option<Branco>> = planos
        .iter()
        .zip(vistos)
        .zip(acertos.iter())
        .map(|((p, (v, m)), a)| {
            let ajuste = a.cor.or(p.cor).map(AjusteDeCor::limitado).unwrap_or_default();
            let curva: Vec<[f64; 3]> = (0..256).map(|v| cor::curva_do_ajuste(&ajuste, v as f64 / 255.0)).collect();
            let v: Vec<u8> = v.iter().enumerate().map(|(k, x)| (curva[*x as usize][k % 3] * 255.0).round() as u8).collect();
            branco(&v, *m).filter(|b| b.grande)
        })
        .collect();
    let Some(certo) = o_mais_branco(depois.iter().zip(ja_la).filter(|x| *x.1).filter_map(|x| Some(x.0.as_ref()?.cor))) else { return };
    for ((p, a), b) in planos.iter().zip(acertos).zip(&depois) {
        // Num plano a que ele escolheu a cor, a cor é a dele.
        a.nota_se = p.cor.is_none() && b.is_some_and(|b| falta(b.cor, certo).iter().zip(AINDA_SE_NOTA).any(|(f, max)| f.abs() > max));
    }
}

/// O que tem menos cor.
fn o_mais_branco(v: impl Iterator<Item = [f64; 3]>) -> Option<[f64; 3]> {
    v.min_by(|a, b| sem_cor(*a).total_cmp(&sem_cor(*b)))
}

/// O que houver em mais planos: o branco ou a pele.
fn compara_se_o_branco(medidos: &[(Option<Branco>, Option<[f64; 3]>)], ja_la: &[bool]) -> bool {
    let quantos = |tem: fn(&(Option<Branco>, Option<[f64; 3]>)) -> bool| medidos.iter().zip(ja_la).filter(|x| *x.1 && tem(x.0)).count();
    quantos(|m| m.0.is_some()) >= quantos(|m| m.1.is_some())
}

/// `ja_la`: os que dizem qual é a cor certa.
fn decidir_sozinho(planos: &[PlanoAIgualar], medidos: &[(Option<Branco>, Option<[f64; 3]>)], ja_la: &[bool], limpo: bool) -> Vec<Acerto> {
    let ajuste = |p: &PlanoAIgualar| p.cor.map(AjusteDeCor::limitado).unwrap_or_default();
    let sem = |p: &PlanoAIgualar, estado| Acerto { clip_id: p.clip_id.clone(), estado, cor: None, muda: [0.0; 2], nota_se: false };
    let juntos = || planos.iter().zip(medidos);
    let os_de_la = || juntos().zip(ja_la).filter(|x| *x.1).map(|x| x.0);
    if compara_se_o_branco(medidos, ja_la) {
        let como_se_ve = |(p, m): (&PlanoAIgualar, &(Option<Branco>, _))| {
            let g = cor::ganhos(&ajuste(p));
            m.0.map(|b| Branco { cor: std::array::from_fn(|k| b.cor[k] * g[k]), ..b })
        };
        let brancos: Vec<Branco> = os_de_la().filter_map(como_se_ve).collect();
        // Um contorno é sempre pouco vivo: só diz qual é o branco certo se não houver uma tampa que o diga.
        let ha_tampa = brancos.iter().any(|b| b.grande);
        let Some(certo) = o_mais_branco(brancos.iter().filter(|b| b.grande || !ha_tampa).map(|b| b.cor)) else {
            return planos.iter().map(|p| sem(p, "sem_pele")).collect();
        };
        let luzes: Vec<f64> = brancos.iter().map(|b| luma(b.cor)).filter(|l| *l > cor::linear_709(BRANCO_CLARO)).map(f64::log2).collect();
        let alvo = do_meio(&luzes, |l| *l).map(|l| if limpo { l.max(cor::linear_709(BRANCO_LIMPO).log2()) } else { l });
        return juntos()
            .map(|(p, m)| match m.0 {
                None => sem(p, "sem_pele"),
                Some(_) if p.cor.is_some() => sem(p, "igual"),
                Some(b) => {
                    let [exposicao, temperatura, tinta] = pelo_branco(b, certo, alvo.filter(|_| luma(b.cor) > cor::linear_709(BRANCO_CLARO)));
                    if [exposicao, temperatura, tinta] == [0.0; 3] {
                        return sem(p, "igual");
                    }
                    Acerto { cor: Some(AjusteDeCor { exposicao, temperatura, tinta, ..Default::default() }), muda: [exposicao, temperatura], ..sem(p, "acertar") }
                }
            })
            .collect();
    }
    let peles: Vec<([f64; 3], AjusteDeCor)> = os_de_la().filter_map(|(p, m)| Some((m.1?, ajuste(p)))).collect();
    let Some(certa) = do_meio(&peles, |(c, a)| como_se_ve(*c, a)[0]) else { return planos.iter().map(|p| sem(p, "sem_pele")).collect() };
    juntos()
        .map(|(p, m)| {
            if p.cor.is_some() {
                return sem(p, "igual");
            }
            let mut a = acertar(certa, p, m.1);
            if let Some(c) = &mut a.cor {
                let [luz, temperatura, _] = LIMITES_DO_BRANCO;
                c.exposicao = c.exposicao.clamp(certa.1.exposicao - luz, certa.1.exposicao + luz);
                c.temperatura = c.temperatura.clamp(certa.1.temperatura - temperatura, certa.1.temperatura + temperatura);
                a.muda = [c.exposicao, c.temperatura];
            }
            a
        })
        .collect()
}

/// Nada se aplica aqui: o ecrã mostra e o Davi decide.
#[tauri::command]
pub async fn imagem_igualar(app: tauri::AppHandle, brutos: Vec<Bruto>, certo: PlanoAIgualar, planos: Vec<PlanoAIgualar>) -> Result<Vec<Acerto>, String> {
    com_as_copias(app, brutos, move |brutos, onde| igualar(brutos, &certo, &planos, onde)).await
}

/// O mesmo sem ninguém escolher o plano certo, para quando a IA acaba o vídeo.
#[tauri::command]
pub async fn imagem_igualar_sozinho(app: tauri::AppHandle, brutos: Vec<Bruto>, planos: Vec<PlanoAIgualar>, entram: Vec<String>, limpo: bool) -> Result<Vec<Acerto>, String> {
    com_as_copias(app, brutos, move |brutos, onde| igualar_sozinho(brutos, &planos, &entram, limpo, onde)).await
}

async fn com_as_copias<F>(app: tauri::AppHandle, brutos: Vec<Bruto>, f: F) -> Result<Vec<Acerto>, String>
where
    F: FnOnce(&[Bruto], &(dyn Fn(&Bruto) -> Result<PathBuf, String> + Sync)) -> Result<Vec<Acerto>, String> + Send + 'static,
{
    let pasta = copias::pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        // As cópias primeiro, uma a uma: as que faltarem passam pela fila delas.
        let mut feitas = std::collections::HashMap::new();
        for b in &brutos {
            feitas.insert(b.id.clone(), PathBuf::from(copias::fazer(&pasta, b, &|_| {})?.caminho));
        }
        let _vez = crate::corte::pesado::vez("Comparar a cor dos planos", "", crate::corte::pesado::Peso::Urgente, None);
        f(&brutos, &|b| feitas.get(&b.id).cloned().ok_or_else(|| "falta um dos vídeos".to_string()))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod testes {
    use super::*;

    /// Todos contam para dizer qual é a cor certa.
    fn decidir(planos: &[PlanoAIgualar], medidos: &[(Option<Branco>, Option<[f64; 3]>)], limpo: bool) -> Vec<Acerto> {
        decidir_sozinho(planos, medidos, &vec![true; planos.len()], limpo)
    }

    /// Uma mão de tons parecidos sobre um fundo azulado, com verniz encarnado; `ganho` é a luz do plano, por canal.
    fn cena(ganho: [f64; 3], com_flor: bool) -> Vec<u8> {
        (0..80 * 100)
            .flat_map(|k| {
                let (x, y) = (k % 80, k / 80);
                let c = if com_flor && y < 60 { [0.62, 0.02, 0.05] } else if (20..50).contains(&x) && y > 30 { [0.5 + (x + y) as f64 / 900.0, 0.30 + (x + y) as f64 / 1300.0, 0.20 + (x + y) as f64 / 1700.0] } else { [0.30, 0.33, 0.38] };
                std::array::from_fn::<u8, 3, _>(|i| (cor::oetf_709(c[i] * ganho[i]) * 255.0).round() as u8)
            })
            .collect()
    }
    fn plano(cor: Option<AjusteDeCor>) -> PlanoAIgualar {
        PlanoAIgualar { clip_id: "b".into(), bruto_id: "b".into(), de_ms: 0, ate_ms: 1000, cor, fora: None }
    }
    fn de(v: &[u8]) -> Option<[f64; 3]> {
        pele(v, (80, 100), None)
    }

    #[test]
    fn a_mesma_mao_noutra_luz_fica_igual() {
        let certa = de(&cena([1.0; 3], false)).unwrap();
        for (ganho, dela) in [([0.8, 0.95, 1.1], AjusteDeCor::default()), ([1.25, 0.95, 0.85], AjusteDeCor { exposicao: 0.2, temperatura: 12.0, contraste: 1.1, ..Default::default() })] {
            let esta = de(&cena(ganho, false)).unwrap();
            let a = acertar((certa, dela), &plano(None), Some(esta));
            assert_eq!(a.estado, "acertar", "{a:?}");
            let novo = a.cor.unwrap();
            assert_eq!((novo.contraste, novo.tinta), (dela.contraste, dela.tinta));
            let (x, y) = (como_se_ve(esta, &novo), como_se_ve(certa, &dela));
            assert!((x[0] - y[0]).abs() <= JA_IGUAL[0] && (x[1] - y[1]).abs() < 1.0, "{x:?} {y:?}");
            // Depois de acertado, já não há nada a fazer.
            assert_eq!(acertar((certa, dela), &plano(Some(novo)), Some(esta)).estado, "igual");
        }
        // Uma diferença pequena é da própria pele: não se mexe.
        assert_eq!(acertar((certa, AjusteDeCor::default()), &plano(None), de(&cena([0.97, 1.0, 1.05], false))).estado, "igual");
    }

    /// Um que entra num vídeo já acertado não puxa a cor para ele, mesmo que tenha o branco mais limpo.
    #[test]
    fn quem_entra_acerta_se_por_quem_la_estava() {
        let com = |cor: [f64; 3]| (Some(Branco { cor: cor.map(|x| cor::linear_709(x / 255.0)), grande: true }), None);
        let medidos = [com([232.0, 222.0, 208.0]), com([231.0, 222.0, 209.0]), com([228.0, 228.0, 226.0])];
        let planos = [plano(None), plano(None), plano(None)];
        let todos = decidir_sozinho(&planos, &medidos, &[true; 3], false);
        assert_eq!(todos[2].cor, None, "sem se dizer quem entrou, a cor certa é a dele");
        let v = decidir_sozinho(&planos, &medidos, &[true, true, false], false);
        let novo = v[2].cor.expect("acerta-se pelos outros");
        assert!(novo.temperatura > 10.0, "{novo:?}");
        assert!(v[..2].iter().all(|a| a.cor.is_none_or(|c| c.temperatura.abs() < 5.0)), "{v:?}");
    }

    #[test]
    fn uma_flor_vermelha_nao_puxa_a_cor() {
        let certa = de(&cena([1.0; 3], false)).unwrap();
        let a = acertar((certa, AjusteDeCor::default()), &plano(None), de(&cena([1.0; 3], true)));
        assert_eq!(a.estado, "igual", "{a:?}");
    }

    /// Uma tampa branca num fundo rosa, vista com a luz `ganho`.
    fn tampa(ganho: [f64; 3], com_tampa: bool) -> Vec<u8> {
        (0..80 * 100)
            .flat_map(|k| {
                let c = if com_tampa && k % 80 < 20 && k / 80 < 40 { [0.80; 3] } else { [0.78, 0.42, 0.52] };
                std::array::from_fn::<u8, 3, _>(|i| (cor::oetf_709((c[i] * ganho[i]).min(1.0)) * 255.0).round() as u8)
            })
            .collect()
    }

    #[test]
    fn num_produto_acerta_se_pelo_branco_e_a_cor_vem_atras() {
        let luzes = [[1.0; 3], [0.99, 0.96, 1.03], [0.86, 0.83, 0.88], [1.06, 1.0, 0.94]];
        let planos: Vec<_> = (0..4).map(|k| PlanoAIgualar { clip_id: k.to_string(), ..plano(None) }).collect();
        let medidos: Vec<_> = luzes.iter().map(|g| (branco(&tampa(*g, true), (80, 100)), None)).collect();
        let v = decidir(&planos, &medidos, false);
        let vistas: Vec<[f64; 3]> = v.iter().zip(&medidos).map(|(a, m)| {
            let g = cor::ganhos(&a.cor.unwrap_or_default());
            std::array::from_fn(|k| m.0.unwrap().cor[k] * g[k])
        }).collect();
        for c in &vistas {
            assert!((c[0] / c[2]).log2().abs() < 0.05 && (c[1] / c[0]).log2().abs() < 0.05, "o branco não ficou neutro: {vistas:?}");
            assert!((luma(*c) / luma(vistas[0])).log2().abs() < 0.09, "a luz não ficou igual: {vistas:?}");
        }
        // O que o Davi já escolheu não muda; e o que já está igual também não.
        let escolhido = PlanoAIgualar { cor: Some(AjusteDeCor { exposicao: 0.1, ..Default::default() }), ..planos[1].clone() };
        assert_eq!(decidir(&[planos[0].clone(), escolhido], &medidos[..2], false)[1].cor, None);
        // Um branco que é creme em todos os planos já está igual: não se torna branco à força.
        let creme = (branco(&tampa([1.03, 1.0, 0.95], true), (80, 100)), None);
        assert!(decidir(&planos[..2], &[creme, creme], false).iter().all(|a| a.estado == "igual"));
    }

    /// Os brancos do vídeo de 23/12/2026 andavam pelos 197: todos iguais, e todos cinzentos.
    #[test]
    fn brancos_cinzentos_sobem_e_os_claros_ficam() {
        let planos: Vec<_> = (0..2).map(|k| PlanoAIgualar { clip_id: k.to_string(), ..plano(None) }).collect();
        let de = |v: f64| (Some(Branco { cor: [cor::linear_709(v); 3], grande: true }), None);
        let com = |v: f64, limpo| decidir(&planos, &[de(v), de(v)], limpo).iter().map(|a| a.muda[0]).collect::<Vec<_>>();
        let muda = |v: f64| com(v, true);
        assert!(muda(0.77).iter().all(|m| (0.25..=0.35).contains(m)), "{:?}", muda(0.77));
        assert_eq!(muda(0.9), [0.0; 2]);
        assert_eq!(muda(0.6), [0.0; 2], "isto já não é o branco da luz");
        assert_eq!(com(0.77, false), [0.0; 2], "só num anúncio: noutro vídeo, iguais entre si já estão bem");
    }

    /// Uma tampa com um logótipo cinzento por cima e um aro, num fundo rosa: `cor` é a da tampa, como se vê.
    fn tampa_com_letras(cor_dela: [u8; 3]) -> Vec<u8> {
        (0..80 * 100)
            .flat_map(|k| {
                let (x, y) = (k % 80, k / 80);
                if (10..60).contains(&x) && (10..60).contains(&y) {
                    // As letras têm riscos sem cor nenhuma, e são uma boa parte da tampa.
                    if (30..42).contains(&y) && x % 3 == 0 { [170; 3] } else { cor_dela }
                } else { [226, 172, 184] }
            })
            .collect()
    }

    /// Na prova de 24/12/2026 a tampa era verde-menta num plano e branca no seguinte: mediam-se as letras, que são cinzentas em todos.
    #[test]
    fn a_tampa_mede_se_na_mancha_lisa_e_o_verde_tira_se_todo() {
        let m = (80, 100);
        let vistos = [(tampa_com_letras([199, 200, 201]), m), (tampa_com_letras([185, 199, 197]), m)];
        let b = branco(&vistos[1].0, m).unwrap();
        assert!(b.grande && (cor::oetf_709(b.cor[0]) * 255.0 - 185.0).abs() < 1.5, "{b:?}");
        let planos: Vec<_> = (0..2).map(|k| PlanoAIgualar { clip_id: k.to_string(), ..plano(None) }).collect();
        let medidos: Vec<_> = vistos.iter().map(|(v, m)| (branco(v, *m), None)).collect();
        let mut v = decidir(&planos, &medidos, false);
        assert_eq!(v[0].estado, "igual");
        assert!(v[1].cor.unwrap().tinta > 40.0, "{:?}", v[1]);
        ver_se_ainda_se_nota(&planos, &vistos, &vec![true; planos.len()], &mut v);
        assert!(!v[0].nota_se && !v[1].nota_se, "{v:?}");
        // Um gel rosa vivo continua do mesmo tom, a menos de 3 graus.
        let gel = [232.0, 96.0, 172.0f64].map(|x| x / 255.0);
        let depois: [f64; 3] = std::array::from_fn(|k| cor::curva_do_ajuste(&v[1].cor.unwrap(), gel[k])[k]);
        // Vermelho é o maior: o tom conta-se do azul para trás.
        let tom_de = |c: [f64; 3]| 360.0 - 60.0 * (c[2] - c[1]) / (c[0] - c[1]);
        assert!((tom_de(gel) - tom_de(depois)).abs() < 3.0, "{} {}", tom_de(gel), tom_de(depois));
        // Rosa não se tira todo: é o do próprio frasco.
        let rosa = [(tampa_com_letras([199, 200, 201]), m), (tampa_com_letras([213, 195, 203]), m)];
        let medidos: Vec<_> = rosa.iter().map(|(v, m)| (branco(v, *m), None)).collect();
        let mut v = decidir(&planos, &medidos, false);
        assert_eq!(v[1].cor.unwrap().tinta, -30.0);
        ver_se_ainda_se_nota(&planos, &rosa, &vec![true; planos.len()], &mut v);
        assert!(v[1].nota_se && !v[0].nota_se, "o que não se corrigiu todo diz-se: {v:?}");
        // E num plano a que alguém escolheu a cor, não se diz nada.
        let dele = [planos[0].clone(), PlanoAIgualar { cor: Some(AjusteDeCor::default()), ..planos[1].clone() }];
        let mut v = decidir(&dele, &medidos, false);
        ver_se_ainda_se_nota(&dele, &rosa, &vec![true; dele.len()], &mut v);
        assert!(!v[1].nota_se);
    }

    #[test]
    fn um_fundo_branco_nao_fica_cinzento_para_igualar_a_pele() {
        // Uma mão num fundo branco frio, a 235–250; e as outras, mais escuras e quentes, sem ele.
        let mao = |ganho: f64, fundo: [f64; 3]| -> Vec<u8> {
            (0..80 * 100)
                .flat_map(|k| {
                    let c = if (20..50).contains(&(k % 80)) { [0.5 * ganho, 0.32 * ganho, 0.22 * ganho] } else { fundo };
                    std::array::from_fn::<u8, 3, _>(|i| (cor::oetf_709(c[i]) * 255.0).round() as u8)
                })
                .collect()
        };
        let (claro, escuro) = (mao(1.0, [0.85, 0.87, 0.95]), mao(0.62, [0.10, 0.11, 0.12]));
        let fundo = fundo_branco(&claro).unwrap();
        assert_eq!(fundo_branco(&escuro), None);
        let planos: Vec<_> = (0..3).map(|k| PlanoAIgualar { clip_id: k.to_string(), ..plano(None) }).collect();
        let medidos: Vec<_> = [&claro, &escuro, &escuro].map(|v| (None, de(v))).to_vec();
        let v = decidir(&planos, &medidos, false);
        assert_eq!(v[0].muda[0], -0.35, "sozinho, só até onde se confia: {:?}", v[0]);
        let com = |exposicao: f64, temperatura: f64| {
            let mut a = Acerto { cor: Some(AjusteDeCor { exposicao, temperatura, ..Default::default() }), muda: [exposicao, temperatura], ..v[0].clone() };
            sem_o_sujar(&mut a, fundo, true, false);
            (a.estado, a.muda)
        };
        assert_eq!(com(-0.35, 0.0), ("igual", [0.0; 2]));
        assert_eq!(com(0.2, 5.0), ("acertar", [0.2, 5.0]));
        assert_eq!(com(-0.35, -20.0), ("igual", [0.0; 2]), "já é frio: não fica mais");
        let (_, [luz, temperatura]) = com(-0.35, 50.0);
        assert!(luz == 0.0 && (1.0..45.0).contains(&temperatura) && falta(std::array::from_fn(|k| fundo[k] * cor::ganhos(&AjusteDeCor { temperatura, ..Default::default() })[k]), [1.0; 3])[0].abs() < 1.0, "aquece só até ser branco: {temperatura}");
        // Pelo branco, a cor já vem medida nele; e num anúncio a luz também: a tampa vista de perto desce até às outras.
        let pelo_branco = |limpo| {
            let mut a = Acerto { cor: Some(AjusteDeCor { exposicao: -0.26, temperatura: 33.0, ..Default::default() }), ..v[0].clone() };
            sem_o_sujar(&mut a, fundo, false, limpo);
            a.muda
        };
        assert_eq!((pelo_branco(true), pelo_branco(false)), ([-0.26, 33.0], [0.0, 33.0]));
    }

    #[test]
    fn um_fundo_rosa_claro_nao_passa_por_branco() {
        assert_eq!(branco(&tampa([1.0; 3], false), (80, 100)), None);
        assert!(branco(&tampa([1.0; 3], true), (80, 100)).is_some());
        assert_eq!(decidir(&[plano(None)], &[(None, None)], false)[0].estado, "sem_pele");
    }

    #[test]
    fn sem_pele_ou_longe_demais_nao_se_mexe() {
        let certa = (de(&cena([1.0; 3], false)).unwrap(), AjusteDeCor::default());
        let sem_mao: Vec<u8> = (0..8000).flat_map(|k| if k % 2 == 0 { [200, 20, 40] } else { [120, 125, 130] }).collect();
        assert_eq!(acertar(certa, &plano(None), de(&sem_mao)).estado, "sem_pele");
        let a = acertar(certa, &plano(None), de(&cena([0.5; 3], false)));
        assert_eq!((a.estado, a.cor), ("longe", None));
        // Com a mão toda na zona do verniz, também não há com que comparar.
        assert_eq!(pele(&cena([1.0; 3], false), (80, 100), Some([0.2, 0.2, 0.6, 0.8])), None);
    }
}
