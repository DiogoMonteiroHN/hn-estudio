//! O que só a distância separa: as mãos e os objectos da mesa onde estão, e quem está à frente de quem.
//!
//! Uma mesa é uma superfície plana, e na distância que o modelo dá (mais = mais perto) um plano é uma conta linear. Acha-se o
//! plano que passa por mais pontos sem deixar quase nada por baixo; o que sobra por cima são as mãos e os objectos.

use super::analisar::{curva, encostar, julgar, Juntar, Leitor};
use super::contas::{fluxo, Img};
use super::ficheiro::{Escritor, Fotograma};
use super::Qualidade;

/// A que altura da mesa, em parte da distância toda do plano, começa e acaba a passagem para «em cima dela».
const EM_CIMA: (f32, f32) = (0.04, 0.16);
/// Quanto do quadro tem de ser mesa, e quanto pode ficar por baixo dela sem deixar de o ser.
const MESA_MINIMA: f32 = 0.22;
const ABAIXO: f32 = 0.04;
/// O que está em cima da mesa: menos do que isto é ruído, mais do que isto não é uma mesa.
const EM_CIMA_DELA: (f32, f32) = (0.02, 0.8);

/// Parte das linhas da imagem que o recorte pode encher de lado a lado. Mais do que isto, o que se recortou foi a própria mesa: o
/// desfoque acabava numa linha a direito a meio do quadro.
const LINHAS_CHEIAS: f32 = 0.25;

/// Quanto de uma imagem para a outra muda, onde nada se mexeu: perto de meio segundo a 25 por segundo.
const DEVAGAR: f32 = 0.12;

type Plano = [f64; 3];
type Ponto = [f64; 3];

fn no(p: &Plano, x: f64, y: f64) -> f64 {
    p[0] * x + p[1] * y + p[2]
}

/// Um em cada `salto` pontos, com o sítio de 0 a 1.
fn pontos(d: &Img, salto: usize) -> Vec<Ponto> {
    (salto / 2..d.a).step_by(salto).flat_map(|y| (salto / 2..d.l).step_by(salto).map(move |x| (x, y)))
        .map(|(x, y)| [x as f64 / d.l as f64, y as f64 / d.a as f64, d.v[y * d.l + x] as f64]).collect()
}

/// O plano que melhor passa por estes pontos.
fn melhor(p: &[Ponto]) -> Option<Plano> {
    // Mínimos quadrados: três equações, por Cramer.
    let mut m = [[0f64; 4]; 3];
    for [x, y, z] in p {
        for (i, a) in [*x, *y, 1.0].into_iter().enumerate() {
            for (j, b) in [*x, *y, 1.0, *z].into_iter().enumerate() {
                m[i][j] += a * b;
            }
        }
    }
    let det = |c: [usize; 3]| {
        let e = |i: usize, j: usize| m[i][c[j]];
        e(0, 0) * (e(1, 1) * e(2, 2) - e(1, 2) * e(2, 1)) - e(0, 1) * (e(1, 0) * e(2, 2) - e(1, 2) * e(2, 0)) + e(0, 2) * (e(1, 0) * e(2, 1) - e(1, 1) * e(2, 0))
    };
    let d = det([0, 1, 2]);
    let n = p.len() as f64;
    if n < 3.0 || d.abs() < 1e-9 * n * n * n {
        return None;
    }
    Some([det([3, 1, 2]) / d, det([0, 3, 2]) / d, det([0, 1, 3]) / d])
}

/// A mesa nestes pontos: o plano, a parte deles que está nela e a que está por baixo. `e` é a distância toda.
fn achar(p: &[Ponto], e: f64) -> Option<(Plano, f32, f32)> {
    let conta = |m: &Plano| {
        let (mut nela, mut abaixo) = (0usize, 0usize);
        for [x, y, z] in p {
            let r = z - no(m, *x, *y);
            nela += usize::from(r.abs() < 0.03 * e);
            abaixo += usize::from(r < -0.05 * e);
        }
        (nela as f32 / p.len() as f32, abaixo as f32 / p.len() as f32)
    };
    let mut s = 0x2545_F491_4F6C_DD1Du64;
    let mut acaso = || {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        (s >> 11) as usize % p.len().max(1)
    };
    let mut v: Option<(Plano, f32, f32)> = None;
    let nota = |x: &(Plano, f32, f32)| x.1 - 3.0 * x.2;
    for _ in 0..400 {
        let Some(m) = melhor(&[p[acaso()], p[acaso()], p[acaso()]]) else { continue };
        let (nela, abaixo) = conta(&m);
        if v.as_ref().is_none_or(|v| nela - 3.0 * abaixo > nota(v)) {
            v = Some((m, nela, abaixo));
        }
    }
    let (m, ..) = v?;
    let m = afinar(p, m, e).map_or(m, |x| x.0);
    let (nela, abaixo) = conta(&m);
    Some((m, nela, abaixo))
}

/// Encosta um plano aos pontos que já estão perto dele. Devolve também que parte deles está.
fn afinar(p: &[Ponto], mut m: Plano, e: f64) -> Option<(Plano, f32)> {
    let mut parte = 0.0;
    for _ in 0..3 {
        let v: Vec<Ponto> = p.iter().filter(|[x, y, z]| (-0.05 * e..0.03 * e).contains(&(z - no(&m, *x, *y)))).copied().collect();
        parte = v.len() as f32 / p.len().max(1) as f32;
        m = melhor(&v)?;
    }
    Some((m, parte))
}

/// Que parte das linhas da máscara está cheia de lado a lado.
fn linhas_cheias(m: &Img) -> f32 {
    m.v.chunks_exact(m.l).filter(|x| x.iter().sum::<f32>() > 0.93 * m.l as f32).count() as f32 / m.a as f32
}

fn espalhados(n: usize, quantos: usize) -> impl Iterator<Item = usize> {
    let q = quantos.min(n).max(1);
    (0..q).map(move |i| (2 * i + 1) * n / (2 * q))
}

/// Separa as mãos e os objectos da mesa. `None` = aqui não há mesa nenhuma.
pub(super) fn separar(mut leitor: Leitor, e: &mut Escritor, fotos: &mut [Fotograma], (dl, da): (usize, usize), andar: &mut dyn FnMut(f64)) -> Result<Option<Qualidade>, String> {
    let mut todos = vec![];
    for n in espalhados(fotos.len(), 24) {
        todos.extend(pontos(&e.reler_distancia(fotos[n].distancia, dl, da)?, 7));
    }
    let mut z: Vec<f64> = todos.iter().map(|p| p[2]).collect();
    z.sort_by(f64::total_cmp);
    let toda = z[z.len() * 98 / 100] - z[z.len() * 2 / 100];
    if toda < 0.05 {
        return Ok(None);
    }
    let Some((mut mesa, nela, abaixo)) = achar(&todos, toda) else { return Ok(None) };
    if nela < MESA_MINIMA || abaixo > ABAIXO {
        return Ok(None);
    }
    let mut juntar = Juntar::default();
    let mut antes: Option<(Img, Img)> = None;
    let (mut trocas, mut novos, mut perdida, mut area) = (vec![], vec![], vec![], 0f32);
    let mut cheias = 0f32;
    let total = fotos.len();
    for (n, foto) in fotos.iter().enumerate() {
        let Some(f) = leitor.seguinte() else { return Err("não consegui ler este plano até ao fim".into()) };
        let d = e.reler_distancia(foto.distancia, dl, da)?;
        // A câmara pode mexer-se: a mesa vai atrás, devagar.
        let boa = afinar(&pontos(&d, 5), mesa, toda).filter(|x| x.1 >= MESA_MINIMA * 0.6);
        if let Some((m, _)) = boa {
            mesa = std::array::from_fn(|k| mesa[k] + (m[k] - mesa[k]) * 0.35);
        }
        perdida.push(boa.is_none());
        let mut em_cima = d.clone();
        for (i, v) in em_cima.v.iter_mut().enumerate() {
            let alto = (*v as f64 - no(&mesa, (i % dl) as f64 / dl as f64, (i / dl) as f64 / da as f64)) / toda;
            *v = curva(alto as f32, EM_CIMA.0, EM_CIMA.1);
        }
        let pequena = f.luz.mudar(f.luz.l / 4, f.luz.a / 4);
        let mov = antes.as_ref().map(|v| fluxo(&pequena, &v.0));
        // Um objecto baixo está quase à altura da mesa, e a distância dele muda quando uma mão entra ou sai. Onde a imagem não
        // mudou, passa devagar de um lado para o outro; onde mudou, acredita-se logo.
        if let (Some(mov), Some((foto_de_antes, em_cima_antes))) = (&mov, &antes) {
            let mudou = pequena.com(&mov.levar(foto_de_antes), |x, y| (x - y).abs()).borrar(2.0).mudar(dl, da);
            let velha = mov.levar(em_cima_antes);
            for (v, (velha, mudou)) in em_cima.v.iter_mut().zip(velha.v.iter().zip(&mudou.v)) {
                *v = velha + (*v - velha) * (DEVAGAR + (1.0 - DEVAGAR) * curva(*mudou, 0.012, 0.045));
            }
        }
        let (m, troca) = juntar.passo(&f, &em_cima, None, false, mov.as_ref());
        antes = Some((pequena, em_cima.clone()));
        let m = encostar(&f, m);
        cheias += linhas_cheias(&m) / total as f32;
        area += m.v.iter().sum::<f32>() / m.v.len() as f32 / total as f32;
        trocas.push(troca);
        let mut nelas: Vec<f32> = d.v.iter().zip(&em_cima.v).filter(|(_, m)| **m > 0.7).map(|(d, _)| *d).collect();
        nelas.sort_by(f32::total_cmp);
        novos.push((e.mascara(&m)?, nelas.get(nelas.len() / 2).copied().unwrap_or(f32::NAN)));
        andar(n as f64 / total as f64);
    }
    if !(EM_CIMA_DELA.0..=EM_CIMA_DELA.1).contains(&area) {
        return Ok(None);
    }
    let (mut q, confianca) = julgar(&trocas, area, None, true);
    if cheias > LINHAS_CHEIAS && q.estado != "ma" {
        (q.estado, q.porque) = ("ma".into(), "Neste plano a mesa e o que está em cima dela não se separam: o fundo ficava cortado por uma linha.".into());
    }
    for (i, (foto, (assunto, onde_esta))) in fotos.iter_mut().zip(novos).enumerate() {
        (foto.assunto, foto.onde_esta) = (assunto, onde_esta);
        foto.confianca = if perdida[i] { 0.0 } else { confianca[i] };
    }
    Ok(Some(q))
}

/// O limite entre dois grupos de pessoas a distâncias diferentes, se os houver: `(limite, folga)`. `h` conta os pontos das
/// pessoas por distância, de −0,25 a 1,25.
fn dois_grupos(h: &[f64]) -> Option<(f32, f32)> {
    let total: f64 = h.iter().sum();
    let em = |i: usize| (i as f64 + 0.5) / h.len() as f64 * 1.5 - 0.25;
    let soma: f64 = h.iter().enumerate().map(|(i, x)| em(i) * x).sum();
    let (mut w, mut s, mut v) = (0.0, 0.0, None::<(f64, usize, f64, f64)>);
    for i in 0..h.len() - 1 {
        (w, s) = (w + h[i], s + em(i) * h[i]);
        if w <= 0.0 || w >= total {
            continue;
        }
        let (longe, perto) = (s / w, (soma - s) / (total - w));
        let entre = w * (total - w) * (perto - longe).powi(2);
        if v.is_none_or(|v| entre > v.0) {
            v = Some((entre, i, longe, perto));
        }
    }
    let (_, corte, longe, perto) = v?;
    // Tem de haver um vale a sério entre os dois: um braço esticado para a câmara não é outra pessoa.
    let alisado = |i: usize| h[i.saturating_sub(1)..(i + 2).min(h.len())].iter().sum::<f64>() / 3.0;
    let (de, ate) = ((0..=corte).max_by(|a, b| alisado(*a).total_cmp(&alisado(*b)))?, (corte + 1..h.len()).max_by(|a, b| alisado(*a).total_cmp(&alisado(*b)))?);
    let fundo = (de..=ate).min_by(|a, b| alisado(*a).total_cmp(&alisado(*b)))?;
    let atras: f64 = h[..=fundo].iter().sum::<f64>() / total;
    let serve = perto - longe > 0.22 && atras > 0.06 && atras < 0.94 && alisado(fundo) < 0.3 * alisado(de).min(alisado(ate));
    serve.then_some((em(fundo) as f32, ((perto - longe) * 0.12) as f32))
}

/// Numa aula, o público conta como pessoa: a distância diz quem está à frente. Guarda que parte de cada ponto é deles.
pub fn quem_esta_a_frente(e: &mut Escritor, fotos: &mut [Fotograma], (l, a): (usize, usize), (dl, da): (usize, usize)) -> Result<bool, String> {
    let mut h = [0f64; 60];
    for n in espalhados(fotos.len(), 24) {
        let (m, d) = (e.reler_mascara(fotos[n].assunto, l, a)?.mudar(dl, da), e.reler_distancia(fotos[n].distancia, dl, da)?);
        for (m, d) in m.v.iter().zip(&d.v).filter(|(m, _)| **m > 0.7) {
            h[(((d + 0.25) / 1.5 * 60.0) as usize).min(59)] += *m as f64;
        }
    }
    let Some((limite, folga)) = dois_grupos(&h) else { return Ok(false) };
    for f in fotos {
        let (m, d) = (e.reler_mascara(f.assunto, l, a)?.mudar(dl, da), e.reler_distancia(f.distancia, dl, da)?);
        let frente = d.cada(|x| curva(x, limite - folga, limite + folga));
        let mut atras: Vec<f32> = (0..d.v.len()).filter(|i| m.v[*i] > 0.7 && frente.v[*i] < 0.3).map(|i| d.v[i]).collect();
        atras.sort_by(f32::total_cmp);
        f.onde_esta = atras.get(atras.len() / 2).copied().unwrap_or(f32::NAN);
        f.frente = e.mascara(&frente)?;
    }
    Ok(true)
}

/// A distância passa devagar da pessoa para o fundo, e a máscara passa depressa: junto ao bordo o fundo parecia mais perto do que
/// está, e o foco deixava lá um rebordo. Aí, cada ponto fica com a distância do que há para dentro do seu lado.
pub fn acertar_o_bordo(e: &mut Escritor, fotos: &mut [Fotograma], (l, a): (usize, usize), (dl, da): (usize, usize)) -> Result<(), String> {
    for f in fotos {
        let (m, d) = (e.reler_mascara(f.assunto, l, a)?.mudar(dl, da), e.reler_distancia(f.distancia, dl, da)?);
        let perto = m.borrar(2.0);
        let lado = |certo: &dyn Fn(f32) -> bool| {
            let w = perto.cada(|x| if certo(x) { 1.0 } else { 0.0 });
            (d.com(&w, |d, w| d * w).borrar(4.0), w.borrar(4.0))
        };
        let (fora, dentro) = (lado(&|x| x < 0.02), lado(&|x| x > 0.98));
        let mut s = d.clone();
        for (i, s) in s.v.iter_mut().enumerate() {
            if (0.02..=0.98).contains(&perto.v[i]) {
                let (soma, peso) = if m.v[i] > 0.5 { &dentro } else { &fora };
                *s += (soma.v[i] / peso.v[i].max(1e-4) - *s) * curva(peso.v[i], 0.0, 0.03);
            }
        }
        f.distancia = e.distancia(&s)?;
    }
    Ok(())
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn acha_a_mesa_por_baixo_das_maos() {
        // Uma mesa inclinada com um monte em cima, e um pouco de tremor.
        let (l, a) = (120usize, 68usize);
        let verdade = [0.1, 0.5, 0.2];
        let d = Img {
            l, a,
            v: (0..l * a).map(|i| {
                let (x, y) = ((i % l) as f64 / l as f64, (i / l) as f64 / a as f64);
                let monte = if (x - 0.5).hypot(y - 0.6) < 0.28 { 0.3 } else { 0.0 };
                (no(&verdade, x, y) + monte + (i as f64 * 1.7).sin() * 0.004) as f32
            }).collect(),
        };
        let (m, nela, abaixo) = achar(&pontos(&d, 5), 0.8).unwrap();
        assert!(m.iter().zip(&verdade).all(|(a, b)| (a - b).abs() < 0.02), "{m:?}");
        assert!(nela > 0.6 && abaixo < 0.01, "{nela} {abaixo}");
    }

    #[test]
    fn um_recorte_que_leva_a_mesa_atras_nao_serve() {
        let com = |dentro: &dyn Fn(usize, usize) -> bool| linhas_cheias(&Img { l: 60, a: 100, v: (0..6000).map(|i| f32::from(u8::from(dentro(i % 60, i / 60)))).collect() });
        assert!(com(&|_, y| y > 40) > LINHAS_CHEIAS, "a mesa toda, da linha do horizonte para baixo");
        assert!(com(&|x, y| y > 40 && (8..52).contains(&x)) < 0.01, "um frasco grande");
        assert!(com(&|x, y| y > 85 || (y > 30 && x > 20)) < LINHAS_CHEIAS, "um braço que entra por baixo");
    }

    #[test]
    fn dois_grupos_so_com_um_vale_entre_eles() {
        let h = |f: &dyn Fn(f64) -> f64| (0..60).map(|i| f((i as f64 + 0.5) / 60.0 * 1.5 - 0.25)).collect::<Vec<_>>();
        let monte = |x: f64, c: f64, d: f64| (-(x - c).powi(2) / (2.0 * d * d)).exp();
        let (lim, _) = dois_grupos(&h(&|x| monte(x, 0.35, 0.05) + 2.0 * monte(x, 0.85, 0.07))).unwrap();
        assert!((0.45..0.75).contains(&lim), "{lim}");
        assert!(dois_grupos(&h(&|x| monte(x, 0.6, 0.12))).is_none(), "uma pessoa");
        assert!(dois_grupos(&h(&|x| monte(x, 0.4, 0.06) + 0.5 * monte(x, 0.6, 0.15) + 0.4 * monte(x, 0.8, 0.05))).is_none(), "um braço para a frente");
    }
}
