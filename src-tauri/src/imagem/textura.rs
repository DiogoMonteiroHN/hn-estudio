//! Abrir o vídeo na textura. Num anúncio de produto, o que se vende é o que está dentro do frasco, e os primeiros instantes são os que fazem
//! parar; mas quem filma mostra quase sempre o frasco inteiro. Aqui procura-se, nas imagens dos planos escolhidos, a mancha de material (cor
//! viva dentro de um aro claro, ou uma zona toda ela textura) e mede-se a nitidez **dentro dela**: um frasco com o rótulo nítido e o gel
//! desfocado não serve para abrir.
//!
//! Se já há um pormenor nítido filmado, passa para a frente. Se não, faz-se um segundo enquadramento, apertado, do plano em que o material se
//! vê melhor, só para abrir. O plano inteiro continua no sítio dele. Se nada servir, fica tudo como está.
//!
//! Mede-se na cópia leve, sem IA. O recorte é o movimento `abrir` (`realizar.rs`); o trecho guarda-se na escolha (`PlanoQueAbre`).

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Stdio;

use serde::Serialize;

use super::realizar;
use crate::corte::{ferramentas, sugerir};
use crate::ia::objectivo;
use crate::projecto::ia::{Decisao, PlanoQueAbre, TrechoDoBruto};
use crate::projecto::{Clip, EstadoSugestao, ImagemDoClip, Movimento, Projecto, TipoFaixa};

/// Lado mais curto da imagem em que se mede a nitidez, e quantas vezes mais pequena é a em que se procuram as manchas.
const LADO: usize = 720;
const MENOR: usize = 3;
const PASSO_MS: i64 = 250;
/// Até onde se procura para cada lado do trecho escolhido: outro instante do mesmo plano não parece repetido.
const A_VOLTA_MS: i64 = 4000;

/// O aro claro à volta do material: claro e quase sem cor.
const ARO: (f32, f32) = (0.62, 0.17);
/// Quanto a mancha enche a caixa dela. Um disco enche 0,79; um rótulo, que é um rectângulo, enche tudo; letras enchem pouco.
const ENCHE: (f64, f64) = (0.62, 0.89);
/// Largura a dividir por altura, em píxeis: de um frasco visto de cima até um visto quase de lado.
const FEITIO: (f64, f64) = (0.6, 4.5);
/// Abaixo disto (parte da imagem) nem o maior recorte a enchia.
const PEQUENA_DEMAIS: f64 = 0.008;
/// Com menos cor do que isto não é o material: é a tampa, ou o próprio aro.
const COM_COR: f32 = 0.15;

/// Uma zona toda ela textura (um gel de purpurina sem aro à vista): quadrados em que metade dos pontos muda pelo menos isto (0–255) para o
/// lado. Em letras e riscos só mudam as arestas.
const QUADRADO: usize = 16;
const TEXTURA: f32 = 4.0;
const TEXTURA_COM_COR: f32 = 0.10;
/// Que parte da imagem, e do meio dela, tem de ser textura para, a sair pelas bordas, ser um plano filmado muito de perto: um frasco cortado
/// não a enche, e um frasco pousado num papel de purpurina deixa o buraco dele.
const ENCHE_O_QUADRO: f64 = 0.45;
const ENCHE_O_MEIO: f64 = 0.9;

/// Nítida: quanto o salto de um ponto para o seguinte vale do salto a quatro pontos (0,25 = tudo desfocado), e quanto saltam os 1 % que
/// mais saltam. **Medido a 24/12/2026:** gel desfocado 0,33 a 0,40 e 4 a 12; focado, 0,46 a 0,72 e 12 a 51.
const NITIDA: f32 = 0.45;
const SALTA: f32 = 11.0;
/// Quanto muda de um instante para o seguinte (0–255) para se dizer que alguma coisa mexe.
const MEXE: f32 = 3.0;

/// Que parte da largura do vídeo se quer que o material encha, a menos com que já se abre, e a partir de quanto já está filmado de perto.
const LARGURA: f64 = 0.65;
const LARGURA_MINIMA: f64 = 0.5;
const JA_DE_PERTO: f64 = 0.58;
/// Quanto dura a abertura, e o menos que vale a pena.
pub const DURA_MS: i64 = 1500;
const DURA_MINIMA_MS: i64 = 1250;
/// Até onde a música o pode encurtar. Esticar, nunca: a nitidez só se mediu ali, e a câmara acabava antes dele.
pub const NA_MUSICA_MS: i64 = 1100;
/// A luz vai até ao aro, e não só ao material.
const COM_O_ARO: f64 = 1.35;

/// Começo do nome da escolha: é por ele que uma abertura feita aqui se conhece, seja um recorte ou uma troca de ordem.
pub const DAQUI: &str = "abre-";

/// Uma mancha de material num instante. Medidas de 0 a 1 no fotograma.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Mancha {
    caixa: [f64; 4],
    viva: f32,
    nitida: f32,
    salta: f32,
    mexe: f32,
    /// É textura e sai do quadro, de tão perto: não há nada a recortar, já é um pormenor.
    enche: bool,
}

impl Mancha {
    fn meio(&self) -> (f64, f64) {
        (self.caixa[0] + self.caixa[2] / 2.0, self.caixa[1] + self.caixa[3] / 2.0)
    }
    fn focada(&self) -> bool {
        self.nitida >= NITIDA && self.salta >= SALTA
    }
    fn a_mesma(&self, x: &Mancha) -> bool {
        let ((a, b), (c, d)) = (self.meio(), x.meio());
        (a - c).abs() < 0.06 && (b - d).abs() < 0.06 && (self.caixa[2] / x.caixa[2]).max(x.caixa[2] / self.caixa[2]) < 1.25
    }
}

/// As manchas seguidas de uma máscara, sem as que tocam na borda: caixa (x, y, largura, altura) e os pontos.
pub(super) fn manchas_de(mascara: &[bool], l: usize) -> Vec<([usize; 4], Vec<usize>)> {
    let a = mascara.len() / l;
    let mut visto = vec![false; mascara.len()];
    let mut sai = Vec::new();
    for inicio in 0..mascara.len() {
        if !mascara[inicio] || visto[inicio] {
            continue;
        }
        visto[inicio] = true;
        let mut pontos = vec![inicio];
        let (mut x0, mut y0, mut x1, mut y1) = (l, a, 0, 0);
        let mut n = 0;
        while n < pontos.len() {
            let k = pontos[n];
            n += 1;
            let (x, y) = (k % l, k / l);
            (x0, y0, x1, y1) = (x0.min(x), y0.min(y), x1.max(x), y1.max(y));
            for (ha, q) in [(x > 0, k.wrapping_sub(1)), (x + 1 < l, k + 1), (y > 0, k.wrapping_sub(l)), (y + 1 < a, k + l)] {
                if ha && mascara[q] && !visto[q] {
                    visto[q] = true;
                    pontos.push(q);
                }
            }
        }
        sai.push(([x0, y0, x1 + 1 - x0, y1 + 1 - y0], pontos));
    }
    sai
}

/// Uma imagem com os lados `k` vezes mais pequenos, pela média.
fn reduzir(rgb: &[u8], l: usize, k: usize) -> (Vec<[f32; 3]>, usize) {
    let (a, pl) = (rgb.len() / 3 / l, l / k);
    let mut v = vec![[0.0f32; 3]; pl * (a / k)];
    for y in 0..(a / k) * k {
        for x in 0..pl * k {
            let c = &rgb[(y * l + x) * 3..][..3];
            let q = &mut v[y / k * pl + x / k];
            (0..3).for_each(|i| q[i] += c[i] as f32);
        }
    }
    let n = (k * k) as f32 * 255.0;
    v.iter_mut().for_each(|c| *c = c.map(|x| x / n));
    (v, pl)
}

fn maior_e_cor(c: &[f32; 3]) -> (f32, f32) {
    let m = c[0].max(c[1]).max(c[2]);
    (m, 1.0 - c[0].min(c[1]).min(c[2]) / m.max(1e-3))
}

const LUMA: [f32; 3] = [0.2126, 0.7152, 0.0722];

/// As manchas de material num fotograma RGB. `antes`: a luz do instante anterior, na imagem pequena, para se ver o que mexe.
fn manchas(rgb: &[u8], l: usize, antes: Option<&[f32]>) -> (Vec<Mancha>, Vec<f32>) {
    let a = rgb.len() / 3 / l;
    let luz: Vec<f32> = rgb.chunks_exact(3).map(|c| c.iter().zip(LUMA).map(|(c, p)| *c as f32 * p).sum()).collect();
    let (pequena, pl) = reduzir(rgb, l, MENOR);
    let pa = pequena.len() / pl;
    let luz_pequena: Vec<f32> = pequena.iter().map(|c| c.iter().zip(LUMA).map(|(c, p)| c * p).sum::<f32>() * 255.0).collect();
    let nao_e_aro: Vec<bool> = pequena.iter().map(|c| { let (m, s) = maior_e_cor(c); !(m > ARO.0 && s < ARO.1) }).collect();
    let mut caixas: Vec<([f64; 4], f32)> = Vec::new();
    let mut toda = None;
    let mut serve = |[x, y, w, h]: [usize; 4], n: usize, (l, a): (usize, usize), enche: (f64, f64), cor: f32| {
        let na_borda = x == 0 || y == 0 || x + w == l || y + h == a;
        let cheia = n as f64 / (w * h) as f64;
        let feitio = w as f64 / h as f64;
        if na_borda || (n as f64) < PEQUENA_DEMAIS * (l * a) as f64 || !(enche.0..enche.1).contains(&cheia) || !(FEITIO.0..FEITIO.1).contains(&feitio) {
            return;
        }
        let c = [x as f64 / l as f64, y as f64 / a as f64, w as f64 / l as f64, h as f64 / a as f64];
        let dentro = |(v, _): &([f64; 4], f32)| (v[0]..v[0] + v[2]).contains(&(c[0] + c[2] / 2.0)) && (v[1]..v[1] + v[3]).contains(&(c[1] + c[3] / 2.0));
        if !caixas.iter().any(dentro) {
            caixas.push((c, cor));
        }
    };
    for (c, pontos) in manchas_de(&nao_e_aro, pl) {
        serve(c, pontos.len(), (pl, pa), ENCHE, COM_COR);
    }
    let (quadrados, ql) = de_textura(&luz, l, rgb);
    let qa = quadrados.len() / ql;
    for (c, pontos) in manchas_de(&quadrados, ql) {
        serve(c, pontos.len(), (ql, qa), (ENCHE.0, 1.1), TEXTURA_COM_COR);
        let sai = c[0] == 0 || c[1] == 0 || c[0] + c[2] == ql || c[1] + c[3] == qa;
        let meio = |k: &&usize| (ql / 3..ql - ql / 3).contains(&(**k % ql)) && (qa / 3..qa - qa / 3).contains(&(**k / ql));
        let no_meio = pontos.iter().filter(meio).count() as f64 / ((ql - ql / 3 * 2) * (qa - qa / 3 * 2)) as f64;
        if sai && no_meio >= ENCHE_O_MEIO && pontos.len() as f64 >= ENCHE_O_QUADRO * quadrados.len() as f64 {
            toda = Some([c[0] as f64 / ql as f64, c[1] as f64 / qa as f64, c[2] as f64 / ql as f64, c[3] as f64 / qa as f64]);
        }
    }
    // Se se vê o aro de um frasco, a textura é o que está por trás dele.
    let toda = toda.filter(|_| caixas.is_empty());
    let v = caixas
        .into_iter()
        .map(|(caixa, cor)| (caixa, cor, false))
        .chain(toda.map(|caixa| (caixa, TEXTURA_COM_COR, true)))
        .filter_map(|(caixa, com_cor, enche)| {
            // Mede-se bem dentro: na ponta está o aro, que é nítido em qualquer frasco.
            let dentro = |l: usize, a: usize| {
                let (cx, cy) = ((caixa[0] + caixa[2] / 2.0) * l as f64, (caixa[1] + caixa[3] / 2.0) * a as f64);
                let (rx, ry) = (caixa[2] * l as f64 * 0.4, caixa[3] * a as f64 * 0.4);
                (((cy - ry).max(0.0) as usize)..((cy + ry) as usize).min(a.saturating_sub(5))).flat_map(move |y| {
                    let meia = rx * (1.0 - ((y as f64 - cy) / ry).powi(2)).max(0.0).sqrt();
                    ((cx - meia).max(0.0) as usize..((cx + meia) as usize).min(l.saturating_sub(5))).map(move |x| y * l + x)
                })
            };
            let mut cores: Vec<f32> = dentro(pl, pa).map(|k| maior_e_cor(&pequena[k]).1).collect();
            if cores.len() < 40 {
                return None;
            }
            let meio = cores.len() / 2;
            let viva = *cores.select_nth_unstable_by(meio, f32::total_cmp).1;
            if viva < com_cor {
                return None;
            }
            let mexe = antes.filter(|v| v.len() == luz_pequena.len()).map_or(0.0, |v| dentro(pl, pa).map(|k| (luz_pequena[k] - v[k]).abs()).sum::<f32>() / cores.len() as f32);
            let (mut um, mut quatro, mut saltos) = (0.0f64, 0.0f64, Vec::new());
            for k in dentro(l, a) {
                for passo in [1, l] {
                    let d = luz[k + passo] - luz[k];
                    um += f64::from(d * d);
                    quatro += f64::from(luz[k + 4 * passo] - luz[k]).powi(2);
                    saltos.push(d.abs());
                }
            }
            let quase_todos = saltos.len() * 99 / 100;
            let salta = *saltos.select_nth_unstable_by(quase_todos, f32::total_cmp).1;
            Some(Mancha { caixa, viva, nitida: (um / quatro.max(1e-6)).sqrt() as f32, salta, mexe, enche })
        })
        .collect();
    (v, luz_pequena)
}

/// Os quadrados que são todos textura, com os buracos de um só tapados.
fn de_textura(luz: &[f32], l: usize, rgb: &[u8]) -> (Vec<bool>, usize) {
    let a = luz.len() / l;
    let (ql, qa) = (l / QUADRADO, a / QUADRADO);
    let (cores, _) = reduzir(rgb, l, QUADRADO);
    let mut saltos = Vec::with_capacity(QUADRADO * QUADRADO);
    let v: Vec<bool> = (0..ql * qa)
        .map(|q| {
            if maior_e_cor(&cores[q]).1 < TEXTURA_COM_COR {
                return false;
            }
            saltos.clear();
            for y in 0..QUADRADO - 1 {
                for x in 0..QUADRADO - 1 {
                    let k = (q / ql * QUADRADO + y) * l + q % ql * QUADRADO + x;
                    saltos.push((luz[k + 1] - luz[k]).abs().max((luz[k + l] - luz[k]).abs()));
                }
            }
            let meio = saltos.len() / 2;
            *saltos.select_nth_unstable_by(meio, f32::total_cmp).1 >= TEXTURA
        })
        .collect();
    let ha = |x: isize, y: isize| x >= 0 && y >= 0 && x < ql as isize && y < qa as isize && v[y as usize * ql + x as usize];
    let tapados = (0..ql * qa).map(|k| { let (x, y) = ((k % ql) as isize, (k / ql) as isize); v[k] || (ha(x - 1, y) && ha(x + 1, y)) || (ha(x, y - 1) && ha(x, y + 1)) }).collect();
    (tapados, ql)
}

/// As manchas de `PASSO_MS` em `PASSO_MS`, entre `de` e `ate`. A primeira é mesmo a do primeiro fotograma (`round=up`; sem isso, a que o `fps`
/// dá é de 0,1 s depois, e um plano que ainda vinha a chegar parecia já nítido).
fn ver(ficheiro: &Path, (bl, ba): (u32, u32), (de, ate): (i64, i64)) -> Result<Vec<Vec<Mancha>>, String> {
    let k = LADO as f64 / bl.min(ba).max(1) as f64;
    let par = |v: u32| (v as f64 * k / 2.0).round() as usize * 2;
    let (l, a) = (par(bl), par(ba));
    let mut f = ferramentas::comando("ffmpeg")
        .args(["-v", "error", "-ss", &format!("{:.3}", de as f64 / 1000.0), "-t", &format!("{:.3}", (ate - de) as f64 / 1000.0), "-i"])
        .arg(ficheiro)
        .args(["-an", "-vf", &format!("fps=1000/{PASSO_MS}:round=up,scale={l}:{a}:flags=area:in_color_matrix=bt709:in_range=tv:out_range=pc,format=gbrp,format=rgb24"), "-f", "rawvideo", "-"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("não consegui ver o plano: {e}"))?;
    let mut sai = f.stdout.take().ok_or("não consegui ver o plano")?;
    let mut rgb = vec![0u8; l * a * 3];
    let (mut v, mut antes) = (Vec::new(), None::<Vec<f32>>);
    while sai.read_exact(&mut rgb).is_ok() {
        let (m, luz) = manchas(&rgb, l, antes.as_deref());
        v.push(m);
        antes = Some(luz);
    }
    let _ = f.wait();
    Ok(v)
}

/// Uma mancha que se vê durante o tempo todo de um trecho: a do meio dele, com o que se mediu nas outras.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Achado {
    trecho: (i64, i64),
    m: Mancha,
}

/// Os trechos de `dura` milésimos em que uma mancha focada nunca sai de vista. `inicio`: o instante da primeira amostra.
fn trechos(v: &[Vec<Mancha>], inicio: i64, dura: i64) -> Vec<Achado> {
    let n = (dura / PASSO_MS).max(1) as usize;
    let mut sai = Vec::new();
    for i in 0..(v.len() + 1).saturating_sub(n) {
        let janela = &v[i..i + n];
        for m in &janela[n / 2] {
            let iguais: Vec<Mancha> = janela.iter().filter_map(|x| x.iter().find(|y| y.a_mesma(m)).copied()).collect();
            // Uma amostra a falhar é um brilho a atravessar o aro; duas já é o frasco a sair.
            if iguais.len() + 1 < n || iguais.iter().filter(|x| x.focada()).count() + 1 < n {
                continue;
            }
            // A primeira imagem é a que faz parar: essa não pode ser a que falha, com a câmara ainda a chegar.
            if !janela[0].iter().any(|x| x.a_mesma(m) && x.focada()) {
                continue;
            }
            let meio = |f: &dyn Fn(&Mancha) -> f32| { let mut q: Vec<f32> = iguais.iter().map(f).collect(); let k = q.len() / 2; *q.select_nth_unstable_by(k, f32::total_cmp).1 };
            let de = inicio + i as i64 * PASSO_MS;
            sai.push(Achado { trecho: (de, de + dura), m: Mancha { caixa: m.caixa, viva: meio(&|x| x.viva), nitida: meio(&|x| x.nitida), salta: meio(&|x| x.salta), mexe: meio(&|x| x.mexe), enche: m.enche } });
        }
    }
    sai
}

fn em_comum(a: (i64, i64), b: (i64, i64)) -> i64 {
    (a.1.min(b.1) - a.0.max(b.0)).max(0)
}

/// O que há do mesmo plano à volta deste trecho e se pode usar: nem fraco, nem com alguém a falar, nem o que o Davi tirou.
fn a_volta(p: &Projecto, c: &Clip) -> (i64, i64) {
    let dele = (c.entrada_ms, c.saida_ms);
    let fim = p.brutos.iter().find(|b| b.id == c.bruto_id).map_or(c.saida_ms, |b| b.media.duracao_ms);
    let Some(v) = p.ia.planos.iter().filter(|v| v.bruto_id == c.bruto_id && em_comum((v.inicio_ms, v.fim_ms), dele) > 0).max_by_key(|v| em_comum((v.inicio_ms, v.fim_ms), dele)) else { return dele };
    let (mut de, mut ate) = (v.inicio_ms.max(c.entrada_ms - A_VOLTA_MS).max(0), v.fim_ms.min(c.saida_ms + A_VOLTA_MS).min(fim));
    let da_ia = |id: &String| p.ia.decisoes.iter().any(|d| d.area == "corte" && !d.trancada && !d.pedido && d.sugestao_ids.contains(id));
    let tirados = p.corte.sugestoes.iter().filter(|s| s.bruto_id == c.bruto_id && s.estado == EstadoSugestao::Aceite && !da_ia(&s.id)).map(|s| (s.inicio_ms, s.fim_ms));
    let ditos = p.corte.transcricoes.iter().filter(|t| t.bruto_id == c.bruto_id).flat_map(|t| &t.palavras).map(|w| (w.inicio_ms - 200, w.fim_ms + 200));
    for (i, f) in v.a_evitar().into_iter().chain(tirados).chain(ditos) {
        if f <= c.entrada_ms { de = de.max(f) } else if i >= c.saida_ms { ate = ate.min(i) }
    }
    (de.min(c.entrada_ms), ate.max(c.saida_ms))
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct Abertura {
    /// A escolha a juntar às da IA; `None` = o vídeo abre como estava.
    pub decisao: Option<Decisao>,
    /// O que falta para se poder fazer, dito a quem edita; vazio = nada a dizer.
    pub falta: String,
}

/// A largura do material no vídeo (0 a 1) sem recorte nenhum.
fn no_video(p: &Projecto, c: &Clip, m: &Mancha) -> f64 {
    let (_, (meia, _)) = realizar::caixa(p, c, m.caixa);
    2.0 * meia / p.destino.largura as f64
}

/// O recorte que põe o material a encher o quadro, se a imagem o aguentar e ele lá couber inteiro.
fn recorte(p: &Projecto, c: &Clip, m: &Mancha) -> Option<Movimento> {
    let quanto = (LARGURA * realizar::RECUA_AO_ABRIR / no_video(p, c, m)).min(realizar::ao_abrir(p, c));
    let fica = quanto / realizar::RECUA_AO_ABRIR;
    if no_video(p, c, m) * fica < LARGURA_MINIMA || fica < 1.15 {
        return None;
    }
    let (w, h) = (p.destino.largura as f64, p.destino.altura as f64);
    let ((cx, cy), (ml, ma)) = realizar::caixa(p, c, m.caixa);
    // Perto da borda do que se filmou, o recorte não chega a pôr o material ao meio: pelo menos que não o corte.
    let cabe = |centro: f64, meia: f64, lado: f64| { let v = lado / fica / 2.0; (centro - centro.clamp(v, lado - v)).abs() + meia <= v };
    if !cabe(cx, ml, w) || !cabe(cy, ma, h) {
        return None;
    }
    let (x, y) = m.meio();
    let certo = |v: f64| (v * 1000.0).round() / 1000.0;
    Some(Movimento {
        tipo: "abrir".into(), inicio_ms: 0, fim_ms: 0, quanto: (quanto * 100.0).floor() / 100.0, foco: [certo(x), certo(y)], alvo: Some([0.5, 0.5]),
        curva: Some([0.33, 0.33, 0.67, 0.67]), desfoque: false, porque: "Abre na textura, muito de perto, e recua devagar.".into(), por: "montagem".into(),
    })
}

/// Como há de abrir este vídeo, sem contar com a abertura que já cá tenha posto. `onde` diz que ficheiro se lê de cada bruto. Se se lhe pode
/// mexer, di-lo o ecrã (`podeAbrirNaTextura`, em `ia/publicidade.ts`).
pub fn abrir(p: &Projecto, onde: impl Fn(&str) -> Result<PathBuf, String>) -> Result<Abertura, String> {
    let nada = Abertura::default();
    let Some(r) = objectivo::do_projecto(p).publicidade.as_ref() else { return Ok(nada) };
    let antiga: Vec<String> = p.ia.decisoes.iter().filter_map(|d| d.abre.as_ref()).map(|x| x.clip_id.clone()).collect();
    let chumbados: Vec<TrechoDoBruto> = p.ia.decisoes.iter().filter_map(|d| d.abre.as_ref()).filter(|x| x.tirou_a_ia).map(|x| x.trecho.clone()).collect();
    let mut p = p.clone();
    p.ia.decisoes.retain(|d| !d.id.starts_with(DAQUI));
    let clips_de = |p: &Projecto| p.linha_do_tempo.faixas.iter().find(|f| f.tipo == TipoFaixa::Video).map(|f| f.clips.clone()).unwrap_or_default();
    let clips = clips_de(&Projecto { linha_do_tempo: sugerir::montar_linha_do_tempo(&p, &objectivo::afinacao(&p)), ..p.clone() });
    // O que se vê agora, já com os cortes na música, menos a abertura de antes.
    let vistos: Vec<Clip> = clips_de(&p).into_iter().filter(|c| !antiga.contains(&c.id)).collect();
    let agora: i64 = vistos.iter().map(Clip::duracao_ms).sum();
    // Montados outra vez, os planos têm nomes novos: cada um leva o recorte do que mostra o mesmo.
    for c in &clips {
        let comum = |a: &&Clip| if a.bruto_id == c.bruto_id { em_comum((a.entrada_ms, a.saida_ms), (c.entrada_ms, c.saida_ms)) } else { 0 };
        let pai = vistos.iter().filter(|a| comum(a) > 0).max_by_key(comum);
        if let Some(recorte) = pai.and_then(|a| p.imagem.clips.iter().find(|i| i.clip_id == a.id)).and_then(|i| i.recorte.clone()) {
            p.imagem.clips.push(ImagemDoClip { clip_id: c.id.clone(), recorte: Some(recorte), ..Default::default() });
        }
    }
    if clips.len() < 2 || clips.iter().any(|c| c.camara.is_some()) {
        return Ok(nada);
    }
    let mut achados: Vec<(usize, Achado)> = Vec::new();
    for (k, c) in clips.iter().enumerate() {
        let Some(b) = p.brutos.iter().find(|b| b.id == c.bruto_id) else { continue };
        let t = a_volta(&p, c);
        let vistas = ver(&onde(&b.id)?, b.media.medidas().unwrap_or((1080, 1920)), t)?;
        let chumbado = |x: &Achado| chumbados.iter().any(|t| t.bruto_id == c.bruto_id && em_comum(x.trecho, (t.inicio_ms, t.fim_ms)) > 0);
        let de = |dura: i64| trechos(&vistas, t.0, dura).into_iter().filter(|x| x.trecho.1 <= t.1 && !chumbado(x)).map(|x| (k, x)).collect::<Vec<_>>();
        let inteiros = de(DURA_MS);
        achados.extend(if inteiros.is_empty() { de(DURA_MINIMA_MS) } else { inteiros });
    }
    Ok(escolher(&p, &clips, &achados, r.total_ms.1 - agora))
}

/// `sobra`: quanto o vídeo ainda pode crescer.
fn escolher(p: &Projecto, clips: &[Clip], achados: &[(usize, Achado)], sobra: i64) -> Abertura {
    let no_trecho = |k: usize, x: &Achado| em_comum(x.trecho, (clips[k].entrada_ms, clips[k].saida_ms));
    // Num bruto deitado, o que está para os lados não se vê no vídeo.
    let no_quadro = |k: usize, x: &Achado| {
        let ((cx, cy), _) = realizar::caixa(p, &clips[k], x.m.caixa);
        (0.0..=p.destino.largura as f64).contains(&cx) && (0.0..=p.destino.altura as f64).contains(&cy)
    };
    let de_perto = |k: usize, x: &Achado| (x.m.enche || (no_video(p, &clips[k], &x.m) >= JA_DE_PERTO && no_quadro(k, x))) && no_trecho(k, x) * 4 >= (x.trecho.1 - x.trecho.0) * 3;
    if achados.iter().any(|(k, x)| *k == 0 && de_perto(0, x)) {
        return Abertura::default(); // já abre na textura
    }
    // Entre dois, o que tem alguma coisa a mexer; depois o de cor mais viva e mais focado.
    let vale = |x: &Achado| (x.m.mexe >= MEXE, (x.m.viva * (x.m.nitida / 0.6).min(1.0) * 20.0).round() as i32);
    let decisao = |titulo: &str, viu: &str, fez: String| Decisao {
        id: format!("{DAQUI}{}", crate::projecto::novo_id()), area: "corte".into(), titulo: titulo.into(), viu: viu.into(), fez, estado: "feita".into(), ..Default::default()
    };
    // Um pormenor já filmado passa para a frente, a não ser que a ordem seja a que ele pediu. O último é o fim do vídeo: fica.
    let ordem_dele = p.ia.decisoes.iter().rev().find(|d| d.estado == "feita" && !d.ordem.is_empty()).is_some_and(|d| d.trancada || d.pedido);
    if !ordem_dele {
        if let Some((k, x)) = achados.iter().filter(|(k, x)| *k + 1 < clips.len() && de_perto(*k, x)).max_by_key(|(k, x)| (vale(x), std::cmp::Reverse(*k))) {
            let mut ordem: Vec<TrechoDoBruto> = clips.iter().map(|c| TrechoDoBruto { bruto_id: c.bruto_id.clone(), inicio_ms: c.entrada_ms, fim_ms: c.saida_ms }).collect();
            let primeiro = ordem.remove(*k);
            ordem.insert(0, primeiro);
            let viu = if x.m.mexe >= MEXE { "Um plano já filmado muito de perto, nítido e com alguma coisa a mexer." } else { "Um plano já filmado muito de perto e nítido." };
            return Abertura { decisao: Some(Decisao { ordem, ..decisao("Abri com o pormenor", viu, "Passou para o princípio: é a primeira imagem que faz parar.".into()) }), ..Default::default() };
        }
    }
    let melhor = achados
        .iter()
        // Do primeiro plano só serve outro instante: colado ao mesmo, parecia repetido.
        .filter(|(k, x)| !x.m.enche && (*k > 0 || no_trecho(0, x) == 0))
        .filter_map(|(k, x)| Some((*k, x, recorte(p, &clips[*k], &x.m)?)))
        .max_by_key(|(k, x, _)| (vale(x), std::cmp::Reverse(no_trecho(*k, x)), (x.m.nitida * 100.0) as i32, std::cmp::Reverse(x.trecho.0)));
    let Some((k, x, movimento)) = melhor else { return Abertura::default() };
    if sobra < DURA_MINIMA_MS {
        return Abertura { falta: "O vídeo já está no tamanho máximo e por isso não abre na textura. Monta outra vez para lhe arranjar lugar".into(), ..Default::default() };
    }
    let dura = (x.trecho.1 - x.trecho.0).min(sobra);
    let c = &clips[k];
    let [cx, cy, cl, ca] = x.m.caixa;
    let (l, a) = (cl * COM_O_ARO, ca * COM_O_ARO);
    let (x0, y0) = ((cx + cl / 2.0 - l / 2.0).max(0.0), (cy + ca / 2.0 - a / 2.0).max(0.0));
    let certo = |v: f64| (v * 1000.0).round() / 1000.0;
    let vezes = format!("{:.1}", movimento.quanto).replace('.', ",");
    let abre = PlanoQueAbre {
        clip_id: crate::projecto::novo_id(),
        trecho: TrechoDoBruto { bruto_id: c.bruto_id.clone(), inicio_ms: x.trecho.0, fim_ms: x.trecho.0 + dura },
        movimento: Movimento { fim_ms: dura, ..movimento },
        produto: Some([x0, y0, l.min(1.0 - x0), a.min(1.0 - y0)].map(certo)),
        tirou_a_ia: false,
    };
    let segundos = format!("{:.1}", dura as f64 / 1000.0).replace('.', ",");
    let fez = format!("Um recorte de {vezes} vezes desse plano, durante {segundos} s, antes de todos. O plano inteiro continua no sítio dele.");
    Abertura { decisao: Some(Decisao { clip_ids: vec![abre.clip_id.clone()], abre: Some(abre), ..decisao("Abri na textura", "O material vê-se nítido num dos planos, mas ao longe. O primeiro plano não o mostrava bem.", fez) }), ..Default::default() }
}

#[cfg(test)]
#[path = "textura_testes.rs"]
mod testes;
