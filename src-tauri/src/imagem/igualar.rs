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
/// Abaixo disto (0 a 1, como se vê) é cinzento ou sombra: diz a cor da luz, mas não quanta há.
const BRANCO_CLARO: f64 = 0.72;
/// O branco de um vídeo acabado não é cinzento: num anúncio, se nenhum plano chega aqui, sobem todos na direcção disto.
const BRANCO_LIMPO: f64 = 0.85;
/// Até onde se corrige pelo branco: stops, temperatura e tinta. E abaixo de quanto não se nota.
/// A tinta é a mais prudente: a tampa branca de um frasco cor-de-rosa apanha-lhe a cor, e tirá-la toda esverdeava o resto.
const LIMITES_DO_BRANCO: [f64; 3] = [0.35, 50.0, 30.0];
const NEM_SE_NOTA: [f64; 3] = [0.07, 6.0, 8.0];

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

/// A cor do branco (luz linear) em fotogramas RGB de 8 bits, ou `None` se não há nada branco à vista.
fn branco(imagens: &[u8]) -> Option<[f64; 3]> {
    let quantos = (imagens.len() as f64 / 3.0 * BRANCO_MINIMO) as usize;
    let mut v: Vec<(f64, [f64; 3])> = imagens
        .chunks_exact(3)
        .map(|p| [p[0], p[1], p[2]].map(|x| f64::from(x) / 255.0))
        .filter_map(|c| {
            let (maior, menor) = (c[0].max(c[1]).max(c[2]), c[0].min(c[1]).min(c[2]));
            // Um brilho estoirado é branco seja qual for a luz.
            (0.45..0.965).contains(&maior).then(|| ((maior - menor) / maior, c))
        })
        .collect();
    if quantos < 40 || v.len() <= quantos {
        return None;
    }
    let ultimo = v.select_nth_unstable_by(quantos, |a, b| a.0.total_cmp(&b.0)).1 .0;
    if ultimo > QUASE_SEM_COR {
        return None;
    }
    Some(std::array::from_fn(|k| {
        let mut x: Vec<f64> = v[..quantos].iter().map(|(_, c)| c[k]).collect();
        cor::linear_709(*x.select_nth_unstable_by(quantos / 2, f64::total_cmp).1)
    }))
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
    let sem = |estado, muda| Acerto { clip_id: p.clip_id.clone(), estado, cor: None, muda };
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

/// Os ajustes que põem este branco como o `certo`, com a luz de `alvo` (stops); cada um só até onde se confia.
fn pelo_branco(esta: [f64; 3], certo: [f64; 3], alvo: Option<f64>) -> [f64; 3] {
    let cabe = |v: f64, k: usize| if v.abs() < NEM_SE_NOTA[k] { 0.0 } else { v.clamp(-LIMITES_DO_BRANCO[k], LIMITES_DO_BRANCO[k]) };
    let azul = |c: [f64; 3]| (c[2] / c[0]).log2() / 2.0;
    let verde = |c: [f64; 3]| (c[1] / (c[0] * c[2]).sqrt()).log2();
    let temperatura = cabe((azul(esta) - azul(certo)) / cor::TEMPERATURA_STOPS * 100.0, 1).round();
    let tinta = cabe((verde(esta) - verde(certo)) / cor::TINTA_STOPS * 100.0, 2).round();
    let luz = alvo.map_or(0.0, |a| cabe(a - luma(esta).log2(), 0));
    [(luz * 100.0).round() / 100.0, temperatura, tinta]
}

/// Ninguém disse que plano está certo. Compara-se o que houver em mais planos, o branco ou a pele. Só muda os que ainda não têm cor
/// escolhida; os outros contam para a média, como se vêem.
pub fn igualar_sozinho(brutos: &[Bruto], planos: &[PlanoAIgualar], limpo: bool, onde: impl Fn(&Bruto) -> Result<PathBuf, String> + Sync) -> Result<Vec<Acerto>, String> {
    let medidos = a_quatro(planos, |p| do_bruto(brutos, p, &onde).map(|(v, m)| (branco(&v), pele(&v, m, p.fora)))).into_iter().collect::<Result<Vec<_>, _>>()?;
    Ok(decidir_sozinho(planos, &medidos, limpo))
}

fn decidir_sozinho(planos: &[PlanoAIgualar], medidos: &[(Option<[f64; 3]>, Option<[f64; 3]>)], limpo: bool) -> Vec<Acerto> {
    let ajuste = |p: &PlanoAIgualar| p.cor.map(AjusteDeCor::limitado).unwrap_or_default();
    let sem = |p: &PlanoAIgualar, estado| Acerto { clip_id: p.clip_id.clone(), estado, cor: None, muda: [0.0; 2] };
    let (com_branco, com_pele) = (medidos.iter().filter(|m| m.0.is_some()).count(), medidos.iter().filter(|m| m.1.is_some()).count());
    let juntos = || planos.iter().zip(medidos);
    if com_branco >= com_pele {
        let como_se_ve = |(p, m): (&PlanoAIgualar, &(Option<[f64; 3]>, _))| {
            let g = cor::ganhos(&ajuste(p));
            m.0.map(|c| std::array::from_fn::<f64, 3, _>(|k| c[k] * g[k]))
        };
        let brancos: Vec<[f64; 3]> = juntos().filter_map(como_se_ve).collect();
        let cor_dele = |c: &[f64; 3]| c.iter().copied().fold(f64::MIN, f64::max) / c.iter().copied().fold(f64::MAX, f64::min);
        let Some(certo) = brancos.iter().copied().min_by(|a, b| cor_dele(a).total_cmp(&cor_dele(b))) else {
            return planos.iter().map(|p| sem(p, "sem_pele")).collect();
        };
        let luzes: Vec<f64> = brancos.iter().map(|c| luma(*c)).filter(|l| *l > cor::linear_709(BRANCO_CLARO)).map(f64::log2).collect();
        let alvo = do_meio(&luzes, |l| *l).map(|l| if limpo { l.max(cor::linear_709(BRANCO_LIMPO).log2()) } else { l });
        return juntos()
            .map(|(p, m)| match m.0 {
                None => sem(p, "sem_pele"),
                Some(_) if p.cor.is_some() => sem(p, "igual"),
                Some(c) => {
                    let [exposicao, temperatura, tinta] = pelo_branco(c, certo, alvo.filter(|_| luma(c) > cor::linear_709(BRANCO_CLARO)));
                    if [exposicao, temperatura, tinta] == [0.0; 3] {
                        return sem(p, "igual");
                    }
                    Acerto { cor: Some(AjusteDeCor { exposicao, temperatura, tinta, ..Default::default() }), muda: [exposicao, temperatura], ..sem(p, "acertar") }
                }
            })
            .collect();
    }
    let peles: Vec<([f64; 3], AjusteDeCor)> = juntos().filter_map(|(p, m)| Some((m.1?, ajuste(p)))).collect();
    let Some(certa) = do_meio(&peles, |(c, a)| como_se_ve(*c, a)[0]) else { return planos.iter().map(|p| sem(p, "sem_pele")).collect() };
    juntos().map(|(p, m)| if p.cor.is_some() { sem(p, "igual") } else { acertar(certa, p, m.1) }).collect()
}

/// Nada se aplica aqui: o ecrã mostra e o Davi decide.
#[tauri::command]
pub async fn imagem_igualar(app: tauri::AppHandle, brutos: Vec<Bruto>, certo: PlanoAIgualar, planos: Vec<PlanoAIgualar>) -> Result<Vec<Acerto>, String> {
    com_as_copias(app, brutos, move |brutos, onde| igualar(brutos, &certo, &planos, onde)).await
}

/// O mesmo sem ninguém escolher o plano certo, para quando a IA acaba o vídeo.
#[tauri::command]
pub async fn imagem_igualar_sozinho(app: tauri::AppHandle, brutos: Vec<Bruto>, planos: Vec<PlanoAIgualar>, limpo: bool) -> Result<Vec<Acerto>, String> {
    com_as_copias(app, brutos, move |brutos, onde| igualar_sozinho(brutos, &planos, limpo, onde)).await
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
        let medidos: Vec<_> = luzes.iter().map(|g| (branco(&tampa(*g, true)), None)).collect();
        let v = decidir_sozinho(&planos, &medidos, false);
        let vistas: Vec<[f64; 3]> = v.iter().zip(&medidos).map(|(a, m)| {
            let g = cor::ganhos(&a.cor.unwrap_or_default());
            std::array::from_fn(|k| m.0.unwrap()[k] * g[k])
        }).collect();
        for c in &vistas {
            assert!((c[0] / c[2]).log2().abs() < 0.05 && (c[1] / c[0]).log2().abs() < 0.05, "o branco não ficou neutro: {vistas:?}");
            assert!((luma(*c) / luma(vistas[0])).log2().abs() < 0.09, "a luz não ficou igual: {vistas:?}");
        }
        // O que o Davi já escolheu não muda; e o que já está igual também não.
        let escolhido = PlanoAIgualar { cor: Some(AjusteDeCor { exposicao: 0.1, ..Default::default() }), ..planos[1].clone() };
        assert_eq!(decidir_sozinho(&[planos[0].clone(), escolhido], &medidos[..2], false)[1].cor, None);
        // Um branco que é creme em todos os planos já está igual: não se torna branco à força.
        let creme = (branco(&tampa([1.03, 1.0, 0.95], true)), None);
        assert!(decidir_sozinho(&planos[..2], &[creme, creme], false).iter().all(|a| a.estado == "igual"));
    }

    /// Os brancos do vídeo de 23/12/2026 andavam pelos 197: todos iguais, e todos cinzentos.
    #[test]
    fn brancos_cinzentos_sobem_e_os_claros_ficam() {
        let planos: Vec<_> = (0..2).map(|k| PlanoAIgualar { clip_id: k.to_string(), ..plano(None) }).collect();
        let com = |v: f64, limpo| decidir_sozinho(&planos, &[(Some([cor::linear_709(v); 3]), None), (Some([cor::linear_709(v); 3]), None)], limpo).iter().map(|a| a.muda[0]).collect::<Vec<_>>();
        let muda = |v: f64| com(v, true);
        assert!(muda(0.77).iter().all(|m| (0.25..=0.35).contains(m)), "{:?}", muda(0.77));
        assert_eq!(muda(0.9), [0.0; 2]);
        assert_eq!(muda(0.6), [0.0; 2], "isto já não é o branco da luz");
        assert_eq!(com(0.77, false), [0.0; 2], "só num anúncio: noutro vídeo, iguais entre si já estão bem");
    }

    #[test]
    fn um_fundo_rosa_claro_nao_passa_por_branco() {
        assert_eq!(branco(&tampa([1.0; 3], false)), None);
        assert!(branco(&tampa([1.0; 3], true)).is_some());
        assert_eq!(decidir_sozinho(&[plano(None)], &[(None, None)], false)[0].estado, "sem_pele");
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
