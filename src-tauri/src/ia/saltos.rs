//! Os cortes a meio da fala: quem fala está sempre no mesmo sítio, e tirar um bocado do que disse faz a imagem dar um salto. Com um plano
//! inteiro e o seguinte um pouco mais perto, parece outra câmara. Faz-se no computador, com a cara que a IA já viu: não se paga nada.
//!
//! Só num plano livre: um movimento escolhido, tirado ou desfeito por quem edita fica como está, e o da IA também.

use serde::Serialize;

use super::{movimentos, objectivo};
use crate::corte::exportar::clips_de_video;
use crate::imagem::{estabilizar, realizar};
use crate::projecto::ia::MovimentoDoClip;
use crate::projecto::imagem::Movimento;
use crate::projecto::{Clip, Projecto};

/// Saltar mais do que isto no bruto já é outro momento: não parece um engano.
const SALTO_MS: i64 = 20_000;
/// Menos do que isto não é um corte que se veja (o mesmo plano partido em dois).
const SEGUIDO_MS: i64 = 120;
/// Menos do que isto parece um engano, e não outra câmara.
const MINIMO: f64 = 1.05;
/// A que altura da cara ficam os olhos, a contar de cima.
const OLHOS: f64 = 0.4;
/// Entre a cara e a borda do quadro (parte dele).
const FOLGA: f64 = 0.02;

#[derive(Debug, Default, Serialize)]
pub struct Saltos {
    pub planos: Vec<MovimentoDoClip>,
    /// Quantos cortes ficam disfarçados.
    pub cortes: usize,
}

/// Um movimento que saiu daqui.
fn e_meu(m: &Movimento) -> bool {
    m.tipo == "fixar" && m.por == "montagem"
}

fn com_fala(p: &Projecto, c: &Clip) -> bool {
    p.corte.transcricoes.iter().filter(|t| t.bruto_id == c.bruto_id).flat_map(|t| &t.palavras).any(|w| w.inicio_ms < c.saida_ms && w.fim_ms > c.entrada_ms && !w.texto.trim().is_empty())
}

/// Chega-se à cara sem ela mudar de altura; `None` se o bruto não tem pontos que cheguem, se a cara se cortava, ou se não se sabe onde está.
fn chegar(p: &Projecto, visto: &Clip, quanto: f64) -> Option<Movimento> {
    let comum = |x: &crate::projecto::ia::PlanoVisto| x.fim_ms.min(visto.saida_ms) - x.inicio_ms.max(visto.entrada_ms);
    let x = p.ia.planos.iter().filter(|x| x.bruto_id == visto.bruto_id && comum(x) > 0).max_by_key(|x| comum(x))?;
    let [fx, fy, fl, fa] = x.foco.filter(|f| f[2] > 0.0 && f[3] > 0.0)?;
    if matches!(x.papel.as_str(), "quadro" | "grafismo" | "descartar") {
        return None;
    }
    let (w, h) = (f64::from(p.destino.largura), f64::from(p.destino.altura));
    let vista = realizar::parte_vista(p, visto);
    let firme = estabilizar::do_plano(p, visto).map_or(1.0, |e| e.escala);
    let em = |ponto: [f64; 2]| { let (x, y) = vista.no_quadro(ponto); [x / w, y / h] };
    let foco = [fx + fl / 2.0, fy + fa * OLHOS];
    let (olhos, canto, outro) = (em(foco), em([fx, fy]), em([fx + fl, fy + fa]));
    let mut q = quanto.min(realizar::dos_pixeis(p, visto));
    for k in 0..2 {
        // Cresce à volta dos olhos: cada lado da cara afasta-se deles até à borda, e não mais.
        for (olho, lado) in [(olhos[k], canto[k]), (1.0 - olhos[k], 1.0 - outro[k])] {
            q = q.min((olho - FOLGA) / ((olho - lado) * firme).max(1e-6));
        }
    }
    let q = (q * 100.0 + 1e-6).floor() / 100.0;
    let certo = |v: f64| (v * 10_000.0).round() / 10_000.0;
    // Sem `alvo`: os olhos ficam onde estavam, mesmo que depois se mude a parte que se vê.
    (q >= MINIMO).then(|| Movimento {
        tipo: "fixar".into(), inicio_ms: 0, fim_ms: visto.duracao_ms(), quanto: q, foco: foco.map(certo),
        desfoque: false, porque: "Um pouco mais perto do que o plano antes, para o corte a meio da fala não dar um salto.".into(), por: "montagem".into(), ..Default::default()
    })
}

pub fn escolher(p: &Projecto) -> Saltos {
    let quanto = objectivo::do_projecto(p).saltos;
    let mut r = Saltos::default();
    if quanto < MINIMO {
        return r;
    }
    let mut p = p.clone();
    p.imagem.clips.iter_mut().filter(|i| i.movimento.as_ref().is_some_and(e_meu)).for_each(|i| i.movimento = None);
    let p = &p;
    let clips = clips_de_video(p);
    let vistos: Vec<Clip> = clips.iter().map(|c| crate::camaras::imagem(p, c)).collect();
    // O que está por cima de quem fala não é a cara dele.
    let tapa = |i: usize| clips[i - 1].por_cima.is_some() || clips[i].por_cima.is_some();
    let passa = |c: &Clip| p.imagem.transicoes.iter().any(|t| t.clip_id == c.id);
    let ja_perto = |c: &Clip| p.imagem.clips.iter().find(|i| i.clip_id == c.id).and_then(|i| i.movimento.as_ref()).is_some_and(|m| m.quanto > 1.0);
    // De um clip para o seguinte: `None` = outro assunto, outra câmara ou uma transição; senão, quanto se saltou do bruto.
    let salto = |i: usize| {
        let (a, b) = (&vistos[i - 1], &vistos[i]);
        let s = b.entrada_ms - a.saida_ms;
        (!tapa(i) && a.bruto_id == b.bruto_id && s.abs() < SALTO_MS && s > -SEGUIDO_MS && !passa(&clips[i]) && com_fala(p, &clips[i - 1]) && com_fala(p, &clips[i])).then_some(s)
    };
    let mut perto = false;
    let mut i = 0;
    while i < clips.len() {
        let corte = if i > 0 { salto(i) } else { None };
        // Um plano partido em dois sem se tirar nada vê-se como um só: ou se chegam os dois, ou nenhum.
        let ate = (i + 1..clips.len()).find(|&k| salto(k).is_none_or(|s| s >= SEGUIDO_MS)).unwrap_or(clips.len());
        let antes = perto;
        perto = (i..ate).any(|k| ja_perto(&clips[k]));
        if corte.is_some() && !antes && !perto && (i..ate).all(|k| !movimentos::do_davi(p, &clips[k].id)) {
            let inteiro = Clip { saida_ms: vistos[ate - 1].saida_ms, ..vistos[i].clone() };
            if let Some(m) = chegar(p, &inteiro, quanto) {
                r.planos.extend((i..ate).map(|k| MovimentoDoClip { clip_id: clips[k].id.clone(), movimento: Movimento { fim_ms: clips[k].duracao_ms(), ..m.clone() } }));
                // O corte por onde se entra, e o de saída, se o que vem a seguir é a mesma pessoa.
                r.cortes += 1 + usize::from(ate < clips.len() && salto(ate).is_some() && !ja_perto(&clips[ate]));
                perto = true;
            }
        }
        i = ate;
    }
    r
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::projecto::{ia::{Decisao, PlanoVisto}, novo, Bruto, ImagemDoClip, Media, Original, Palavra, TipoFaixa, Transcricao};

    /// Alguém a falar sem parar num bruto em 4K ao alto, com a cara em `cara`, e os pedaços que ficaram.
    fn projecto(clips: &[(&str, i64, i64)], cara: [f64; 4]) -> Projecto {
        let mut p = novo("x", None);
        p.objectivo.codigo = "falar".into();
        for b in ["b", "outro"] {
            p.brutos.push(Bruto {
                id: b.into(), nome: format!("{b}.mp4"), original: Original { caminho: format!("/{b}"), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
                comprimido: None, media: Media { duracao_ms: 100_000, largura: Some(2160), altura: Some(3840), ..Default::default() }, claquete: None, ruido_da_sala: None,
            });
            p.ia.planos.push(PlanoVisto { id: format!("p-{b}"), bruto_id: b.into(), inicio_ms: 0, fim_ms: 100_000, papel: "fala".into(), foco: Some(cara), ..Default::default() });
            let palavras = (0..200).map(|k| Palavra { texto: "pronto".into(), inicio_ms: k * 500, fim_ms: k * 500 + 400, ..Default::default() }).collect();
            p.corte.transcricoes.push(Transcricao { bruto_id: b.into(), palavras, ..Default::default() });
        }
        let v: Vec<_> = clips.iter().enumerate().map(|(n, (b, de, ate))| serde_json::json!({ "id": format!("c{n}"), "bruto_id": b, "entrada_ms": de, "saida_ms": ate, "posicao_ms": n * 10_000 })).collect();
        p.linha_do_tempo.faixas.iter_mut().find(|f| f.tipo == TipoFaixa::Video).unwrap().clips = serde_json::from_value(v.into()).unwrap();
        p
    }
    const CARA: [f64; 4] = [0.35, 0.25, 0.3, 0.2];
    const SEIS: [(&str, i64, i64); 6] = [("b", 0, 3000), ("b", 5000, 8000), ("b", 9000, 12_000), ("b", 14_000, 17_000), ("b", 18_000, 21_000), ("b", 23_000, 26_000)];
    fn quais(p: &Projecto) -> Vec<String> {
        escolher(p).planos.into_iter().map(|m| m.clip_id).collect()
    }
    fn por(p: &mut Projecto, id: &str, i: ImagemDoClip) {
        p.imagem.clips.retain(|x| x.clip_id != id);
        p.imagem.clips.push(ImagemDoClip { clip_id: id.into(), ..i });
    }

    #[test]
    fn um_sim_um_nao_a_comecar_no_plano_inteiro() {
        let p = projecto(&SEIS, CARA);
        let r = escolher(&p);
        assert_eq!((r.planos.iter().map(|m| m.clip_id.as_str()).collect::<Vec<_>>(), r.cortes), (vec!["c1", "c3", "c5"], 5));
        assert!(r.planos.iter().all(|m| m.movimento.quanto == 1.25 && m.movimento.tipo == "fixar" && m.movimento.por == "montagem"));
        // Outra vez, com os de antes ainda lá: o mesmo.
        let mut q = p.clone();
        for m in r.planos {
            por(&mut q, &m.clip_id, ImagemDoClip { movimento: Some(m.movimento), ..Default::default() });
        }
        assert_eq!(quais(&q), ["c1", "c3", "c5"]);
    }

    #[test]
    fn os_olhos_ficam_a_mesma_altura_e_a_cara_inteira() {
        let p = projecto(&SEIS, CARA);
        let m = &escolher(&p).planos[0].movimento;
        let c = &clips_de_video(&p)[1];
        let (q, (dx, dy)) = realizar::Camara::nova(&p, c, m, None).unwrap().em(500.0);
        let fica = |ponto| { let (x, y) = realizar::parte_vista(&p, c).no_quadro(ponto); (540.0 + (x - 540.0) * q + dx, 960.0 + (y - 960.0) * q + dy) };
        let olhos = [0.5, 0.33];
        let (antes, depois) = (realizar::parte_vista(&p, c).no_quadro(olhos), fica(olhos));
        assert!((antes.0 - depois.0).hypot(antes.1 - depois.1) < 1.0, "{antes:?} {depois:?}");
        // Uma cara junto ao cimo só cresce até lá; se já lá toca, fica o plano inteiro.
        assert_eq!(escolher(&projecto(&SEIS, [0.3, 0.03, 0.4, 0.3])).planos[0].movimento.quanto, 1.08);
        assert!(quais(&projecto(&SEIS, [0.3, 0.0, 0.4, 0.3])).is_empty());
        assert!(quais(&projecto(&SEIS, [0.0, 0.2, 1.0, 0.5])).is_empty());
    }

    #[test]
    fn so_com_pixeis_e_com_o_que_o_objectivo_deixa() {
        let com = |l, a, codigo: &str| {
            let mut p = projecto(&SEIS, CARA);
            p.brutos.iter_mut().for_each(|b| (b.media.largura, b.media.altura) = (Some(l), Some(a)));
            p.objectivo.codigo = codigo.into();
            escolher(&p).planos.first().map(|m| m.movimento.quanto)
        };
        assert_eq!(com(1080, 1920, "falar"), Some(1.15), "num 1080 vai-se até onde ainda se aguenta");
        assert_eq!(com(1000, 1778, "falar"), Some(1.06), "só até onde o bruto dá");
        assert_eq!(com(960, 1706, "falar"), None, "menos de 1,05 não se põe");
        assert_eq!(com(2160, 3840, "testemunho"), Some(1.15));
        assert_eq!((com(2160, 3840, "aula"), com(2160, 3840, "evento")), (None, None));
    }

    #[test]
    fn so_nos_cortes_a_meio_da_mesma_fala() {
        // Outra câmara ou outro bruto, um salto grande, e voltar atrás: recomeça-se no plano inteiro.
        assert_eq!(quais(&projecto(&[("b", 0, 3000), ("outro", 5000, 8000), ("b", 5000, 8000), ("b", 9000, 12_000)], CARA)), ["c3"]);
        assert_eq!(quais(&projecto(&[("b", 0, 3000), ("b", 30_000, 33_000), ("b", 35_000, 38_000)], CARA)), ["c2"]);
        assert_eq!(quais(&projecto(&[("b", 10_000, 13_000), ("b", 0, 3000), ("b", 4000, 7000)], CARA)), ["c2"]);
        // O mesmo plano partido em dois não é um corte: chegam-se os dois, ou nenhum.
        let r = escolher(&projecto(&[("b", 0, 3000), ("b", 5000, 6000), ("b", 6000, 8000), ("b", 9000, 12_000)], CARA));
        assert_eq!((r.planos.iter().map(|m| (m.clip_id.as_str(), m.movimento.fim_ms)).collect::<Vec<_>>(), r.cortes), (vec![("c1", 1000), ("c2", 2000)], 2));
        // Sem ninguém a falar não há fala a disfarçar.
        let mut p = projecto(&SEIS, CARA);
        p.corte.transcricoes.clear();
        assert!(quais(&p).is_empty());
        // Por baixo de um plano do trabalho não há salto: nem ele se aproxima, nem quem fala logo a seguir.
        let mut p = projecto(&SEIS[..4], CARA);
        p.linha_do_tempo.faixas.iter_mut().find(|f| f.tipo == TipoFaixa::Video).unwrap().clips[1].por_cima = Some(crate::projecto::PorCima { bruto_id: "b".into(), inicio_ms: 3500, ..Default::default() });
        assert_eq!(quais(&p), ["c3"]);
        // Uma transição já disfarça.
        let mut p = projecto(&SEIS[..3], CARA);
        p.imagem.transicoes.push(serde_json::from_value(serde_json::json!({ "clip_id": "c1", "codigo": "foco", "duracao_ms": 600 })).unwrap());
        assert_eq!(quais(&p), ["c2"]);
    }

    #[test]
    fn nao_mexe_no_que_ja_esta_escolhido() {
        let mov = |por: &str| ImagemDoClip { movimento: Some(Movimento { tipo: "aproximar".into(), fim_ms: 3000, quanto: 1.1, por: por.into(), ..Default::default() }), ..Default::default() };
        // Depois de um plano que já se aproxima fica o inteiro, e segue-se a partir daí.
        let mut p = projecto(&SEIS, CARA);
        por(&mut p, "c1", mov("ia"));
        assert_eq!(quais(&p), ["c3", "c5"]);
        por(&mut p, "c2", mov("davi"));
        assert_eq!(quais(&p), ["c4"]);
        // Parado porque ele quis, ou um movimento da IA que ele desfez: não se mexe, e o seguinte pode chegar-se.
        let mut p = projecto(&SEIS[..3], CARA);
        por(&mut p, "c1", ImagemDoClip { parada: true, ..Default::default() });
        assert_eq!(quais(&p), ["c2"]);
        let mut p = projecto(&SEIS[..2], CARA);
        p.ia.decisoes.push(Decisao { area: "movimento".into(), estado: "desfeita".into(), movimento: Some(MovimentoDoClip { clip_id: "c1".into(), ..Default::default() }), ..Default::default() });
        assert!(quais(&p).is_empty());
    }
}
