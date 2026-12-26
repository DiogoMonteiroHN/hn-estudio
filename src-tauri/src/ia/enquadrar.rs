//! O mesmo enquadramento de passo para passo: numa técnica, a unha fica no mesmo sítio e do mesmo tamanho nos planos de perto, e o
//! desenho parece crescer sozinho. Faz-se no computador, com a caixa que a IA já viu em cada plano: não se paga nada.
//!
//! A caixa da IA é só aproximada. Por isso, planos que já se vêem quase iguais (a mesma câmara, no mesmo sítio) levam todos
//! exactamente o mesmo acerto: um acerto para cada um punha saltos onde não os havia.
//!
//! Só se amplia, e nunca além dos píxeis do bruto. Um plano que não chega ao sítio dos outros fica como foi filmado.

use serde::Serialize;

use super::objectivo;
use crate::corte::exportar::clips_de_video;
use crate::imagem::{estabilizar, realizar};
use crate::projecto::ia::{Decisao, MovimentoDoClip};
use crate::projecto::imagem::Movimento;
use crate::projecto::{novo_id, Projecto};

/// Mais perto do que isto (parte da largura do quadro) é o mesmo sítio; e até esta diferença, o mesmo tamanho.
const PERTO: f64 = 0.06;
const TAMANHO: f64 = 1.2;
/// Uma unha e uma mão inteira não têm a mesma forma: não se acertam uma pela outra.
const FORMA: f64 = 1.6;
/// Menos do que isto não se nota.
const NADA: f64 = 1.01;
/// Folga entre a unha e a borda do quadro.
const FOLGA: f64 = 0.97;

type Ponto = (f64, f64);

/// Planos que já se vêem iguais, com a caixa do meio de todos, em píxeis do quadro (centro e metade das medidas).
struct Grupo {
    clips: Vec<usize>,
    centro: Ponto,
    meia: Ponto,
    maximo: f64,
}

impl Grupo {
    fn tamanho(&self) -> f64 {
        (self.meia.0 * self.meia.1).sqrt()
    }
    fn forma(&self) -> f64 {
        self.meia.0 / self.meia.1
    }
}

/// O que fazer ao projecto; o ecrã junta-o num passo do «Desfazer».
#[derive(Debug, Default, Serialize)]
pub struct Enquadramento {
    /// Clips de que sai o acerto anterior.
    pub tirar: Vec<String>,
    /// A escolha nova. Aplica-se aos `clip_ids`; os outros de `enquadramentos` são os que o Davi tirou, e ficam como ele quis.
    pub decisao: Option<Decisao>,
}

fn razao(a: f64, b: f64) -> f64 {
    (a / b).max(b / a)
}

pub(super) fn meio(mut v: Vec<f64>) -> f64 {
    v.sort_by(f64::total_cmp);
    let n = v.len();
    if n % 2 == 1 { v[n / 2] } else { (v[n / 2 - 1] + v[n / 2]) / 2.0 }
}

/// Quanto ampliar para `g` ficar com o centro em `alvo` e o tamanho `t`; `None` se não chega lá perto ou se cortava a unha.
fn acerto(g: &Grupo, alvo: Ponto, t: f64, forma: f64, (w, h): (f64, f64)) -> Option<f64> {
    if razao(g.forma(), forma) > FORMA {
        return None;
    }
    let cresce = (t / g.tamanho()).max(1.0);
    // Para ir de `f` a `a` sem se ver a borda, cada lado do quadro tem de ficar tapado.
    let para = |f: f64, a: f64, lado: f64| if f <= 0.0 || f >= lado { f64::MAX } else { (a / f).max((lado - a) / (lado - f)) };
    let precisa = para(g.centro.0, alvo.0, w).max(para(g.centro.1, alvo.1, h));
    let q = precisa.max(cresce).min(g.maximo).min(cresce * TAMANHO);
    let (dx, dy) = realizar::fixado(g.centro, alvo, q, 1.0, (w, h));
    let fica = (w / 2.0 + (g.centro.0 - w / 2.0) * q + dx, h / 2.0 + (g.centro.1 - h / 2.0) * q + dy);
    let cabe = |c: f64, meia: f64, lado: f64| (c - lado / 2.0).abs() + meia * q <= lado / 2.0 * FOLGA;
    ((fica.0 - alvo.0).hypot(fica.1 - alvo.1) <= PERTO * w && razao(g.tamanho() * q, t) <= TAMANHO && cabe(fica.0, g.meia.0, w) && cabe(fica.1, g.meia.1, h)).then_some(q)
}

pub fn escolher(p: &Projecto) -> Enquadramento {
    let minha = |d: &&Decisao| d.area == "enquadramento";
    // Trancado ou desfeito pelo Davi: não se volta ao assunto.
    if p.ia.decisoes.iter().filter(minha).any(|d| d.trancada || d.estado != "feita") {
        return Enquadramento::default();
    }
    let clips = clips_de_video(p);
    let movimento = |id: &str| p.imagem.clips.iter().find(|x| x.clip_id == id).and_then(|x| x.movimento.as_ref());
    let e_meu = |m: &Movimento| m.tipo == "fixar" && m.por == "ia";
    let tirar: Vec<String> = clips.iter().filter(|c| movimento(&c.id).is_some_and(e_meu)).map(|c| c.id.clone()).collect();
    // O acerto que ele tirou a um plano, no separador Plano.
    let recusados: Vec<MovimentoDoClip> =
        p.ia.decisoes.iter().filter(minha).flat_map(|d| &d.enquadramentos).filter(|e| clips.iter().any(|c| c.id == e.clip_id) && movimento(&e.clip_id).is_none()).cloned().collect();
    let nada = |tirar| Enquadramento { tirar, decisao: None };
    if !objectivo::do_projecto(p).mesmo_enquadramento {
        return nada(tirar);
    }

    let (w, h) = (f64::from(p.destino.largura), f64::from(p.destino.altura));
    let mut grupos: Vec<(Grupo, Vec<realizar::Caixa>)> = Vec::new();
    // Os lados de um plano por cima que atravessa um corte da fala vêem-se como um só, e levam o mesmo acerto.
    let vistos = crate::camaras::inteiros(crate::camaras::imagens_de(p, &clips));
    for (i, c) in clips.iter().enumerate() {
        if recusados.iter().any(|r| r.clip_id == c.id) || movimento(&c.id).is_some_and(|m| !e_meu(m)) {
            continue;
        }
        let visto = &vistos[i];
        let planos: Vec<_> = p
            .ia
            .planos
            .iter()
            .filter(|x| x.bruto_id == visto.bruto_id && !x.papel.is_empty() && x.fim_ms.min(visto.saida_ms) - x.inicio_ms.max(visto.entrada_ms) > 200)
            .collect();
        // Um plano que mostra duas coisas não tem um só sítio.
        let [x] = planos[..] else { continue };
        let Some(foco) = x.foco.filter(|f| f[2] > 0.0 && f[3] > 0.0) else { continue };
        if !matches!(x.papel.as_str(), "processo" | "resultado" | "demonstracao") || x.assunto_desfocado || !x.duvida.is_empty() {
            continue;
        }
        let firme = estabilizar::do_plano(p, visto).map_or(1.0, |e| e.escala);
        let ((cx, cy), (ml, ma)) = realizar::caixa(p, visto, foco);
        let caixa = ((w / 2.0 + (cx - w / 2.0) * firme, h / 2.0 + (cy - h / 2.0) * firme), (ml * firme, ma * firme));
        let maximo = realizar::dos_pixeis(p, visto).max(1.0);
        let novo = Grupo { clips: vec![i], centro: caixa.0, meia: caixa.1, maximo };
        let igual = |g: &Grupo| (g.centro.0 - novo.centro.0).hypot(g.centro.1 - novo.centro.1) <= PERTO * w && razao(g.tamanho(), novo.tamanho()) <= TAMANHO && razao(g.forma(), novo.forma()) <= FORMA;
        match grupos.iter_mut().find(|(g, _)| igual(g)) {
            None => grupos.push((novo, vec![caixa])),
            Some((g, caixas)) => {
                caixas.push(caixa);
                let m = |f: fn(&realizar::Caixa) -> f64| meio(caixas.iter().map(f).collect());
                g.clips.push(i);
                g.centro = (m(|c| c.0 .0), m(|c| c.0 .1));
                g.meia = (m(|c| c.1 .0), m(|c| c.1 .1));
                g.maximo = g.maximo.min(maximo);
            }
        }
    }
    let grupos: Vec<Grupo> = grupos.into_iter().map(|x| x.0).collect();

    // O sítio e o tamanho que servem a mais planos, com o menos ampliado possível.
    let mut melhor: (f64, Ponto, Vec<(usize, f64)>) = (0.0, (0.0, 0.0), vec![]);
    let centros = grupos.iter().map(|g| g.centro).chain([(w / 2.0, h / 2.0)]);
    for alvo in centros {
        for de in &grupos {
            for mais in [1.0, 1.1, 1.25] {
                let v: Vec<(usize, f64)> = grupos.iter().enumerate().filter_map(|(k, g)| Some((k, acerto(g, alvo, de.tamanho() * mais, de.forma(), (w, h))?))).collect();
                let vale: f64 = v.iter().map(|&(k, q)| grupos[k].clips.len() as f64 * (1.0 - 0.8 * (q - 1.0))).sum();
                if v.len() > 1 && vale > melhor.0 + 1e-9 {
                    melhor = (vale, alvo, v);
                }
            }
        }
    }
    let (_, alvo, acertos) = melhor;
    let certo = |v: f64| (v * 1000.0).round() / 1000.0;
    let mut feitos: Vec<(usize, MovimentoDoClip)> = Vec::new();
    for &(k, q) in acertos.iter().filter(|x| x.1 >= NADA) {
        let g = &grupos[k];
        // O mesmo acerto para o grupo todo: cada plano leva o centro do grupo, no fotograma do bruto dele.
        for &i in &g.clips {
            let visto = &vistos[i];
            let firme = estabilizar::do_plano(p, visto).map_or(1.0, |e| e.escala);
            let foco = realizar::parte_vista(p, visto).no_bruto((w / 2.0 + (g.centro.0 - w / 2.0) / firme, h / 2.0 + (g.centro.1 - h / 2.0) / firme));
            let movimento = Movimento {
                tipo: "fixar".into(), inicio_ms: 0, fim_ms: clips[i].duracao_ms(), quanto: certo(q), foco: foco.map(certo), alvo: Some([certo(alvo.0 / w), certo(alvo.1 / h)]),
                desfoque: false, porque: "A unha fica no mesmo sítio e do mesmo tamanho que nos outros passos.".into(), por: "ia".into(), ..Default::default()
            };
            feitos.push((i, MovimentoDoClip { clip_id: clips[i].id.clone(), movimento }));
        }
    }
    if feitos.is_empty() {
        return nada(tirar);
    }
    feitos.sort_by_key(|x| x.0);
    let todos: usize = acertos.iter().map(|x| grupos[x.0].clips.len()).sum();
    let maior = acertos.iter().map(|x| x.1).fold(1.0, f64::max);
    let n = feitos.len();
    let decisao = Decisao {
        id: novo_id(), area: "enquadramento".into(), titulo: "Pus a unha sempre no mesmo sítio".into(), estado: "feita".into(),
        viu: format!("{todos} planos de perto, com a unha em sítios ou tamanhos diferentes."),
        fez: format!(
            "Acertei {}, para o trabalho parecer que cresce sozinho. Aproximei até {}×, dentro do que o vídeo filmado aguenta.",
            if n == 1 { "1 plano pelos outros".to_string() } else { format!("{n} planos uns pelos outros") },
            format!("{maior:.2}").replace('.', ",")
        ),
        clip_ids: feitos.iter().map(|x| x.1.clip_id.clone()).collect(),
        enquadramentos: feitos.into_iter().map(|x| x.1).chain(recusados).collect(),
        ..Default::default()
    };
    Enquadramento { tirar, decisao: Some(decisao) }
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::projecto::{ia::PlanoVisto, novo, Bruto, Clip, ImagemDoClip, Media, Original};

    /// Um plano por bruto, em pé, com esta caixa.
    fn projecto(medidas: (u32, u32), v: &[(&str, [f64; 4])]) -> Projecto {
        let mut p = novo("x", None);
        p.objectivo.codigo = "tecnica".into();
        let mut clips = vec![];
        for (n, (papel, foco)) in v.iter().enumerate() {
            let b = format!("b{n}");
            p.brutos.push(Bruto {
                id: b.clone(), nome: format!("{b}.mp4"), original: Original { caminho: format!("/{b}"), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
                comprimido: None, media: Media { duracao_ms: 4000, largura: Some(medidas.0), altura: Some(medidas.1), ..Default::default() }, claquete: None, ruido_da_sala: None,
            });
            p.ia.planos.push(PlanoVisto { id: format!("p{n}"), bruto_id: b.clone(), inicio_ms: 0, fim_ms: 4000, papel: (*papel).into(), foco: Some(*foco), ..Default::default() });
            clips.push(serde_json::json!({ "id": format!("c{n}"), "bruto_id": b, "entrada_ms": 500, "saida_ms": 3000, "posicao_ms": n * 2500 }));
        }
        let clips: Vec<Clip> = serde_json::from_value(clips.into()).unwrap();
        p.linha_do_tempo.faixas.iter_mut().find(|f| f.tipo == crate::projecto::TipoFaixa::Video).unwrap().clips = clips;
        p
    }
    /// Onde a unha fica no quadro, e de que tamanho, depois do acerto.
    fn fica(p: &Projecto, e: &Enquadramento, n: usize) -> (f64, f64, f64) {
        let c = &clips_de_video(p)[n];
        let ((x, y), (l, a)) = realizar::caixa(p, c, p.ia.planos[n].foco.unwrap());
        let m = e.decisao.as_ref().and_then(|d| d.enquadramentos.iter().find(|x| x.clip_id == c.id));
        let (q, (dx, dy)) = m.map_or((1.0, (0.0, 0.0)), |m| realizar::Camara::nova(p, c, &m.movimento, None).unwrap().em(0.0));
        (540.0 + (x - 540.0) * q + dx, 960.0 + (y - 960.0) * q + dy, (l * a).sqrt() * q)
    }
    fn com(p: &mut Projecto, e: &Enquadramento) {
        p.imagem.clips.retain(|c| !e.tirar.contains(&c.clip_id));
        let d = e.decisao.as_ref().unwrap();
        p.imagem.clips.extend(d.enquadramentos.iter().filter(|x| d.clip_ids.contains(&x.clip_id)).map(|x| ImagemDoClip { clip_id: x.clip_id.clone(), movimento: Some(x.movimento.clone()), ..Default::default() }));
        p.ia.decisoes = vec![d.clone()];
    }

    #[test]
    fn a_unha_fica_no_mesmo_sitio_em_todos_os_passos() {
        let p = projecto((2160, 3840), &[
            ("processo", [0.35, 0.40, 0.30, 0.22]), ("processo", [0.28, 0.44, 0.24, 0.18]), ("processo", [0.46, 0.36, 0.25, 0.18]), ("resultado", [0.34, 0.41, 0.31, 0.22]),
            // Uma mão inteira, e o frasco: não são o mesmo plano.
            ("resultado", [0.05, 0.30, 0.90, 0.20]), ("produto", [0.20, 0.20, 0.30, 0.20]),
        ]);
        let e = escolher(&p);
        let d = e.decisao.as_ref().expect("há o que acertar");
        assert!(!d.clip_ids.contains(&"c4".into()) && !d.clip_ids.contains(&"c5".into()), "{:?}", d.clip_ids);
        let v: Vec<_> = (0..4).map(|n| fica(&p, &e, n)).collect();
        for x in &v {
            assert!((x.0 - v[0].0).hypot(x.1 - v[0].1) < 90.0 && razao(x.2, v[0].2) < 1.25, "{v:?}");
        }
        assert!(d.enquadramentos.iter().all(|x| x.movimento.quanto <= 1.6 && x.movimento.por == "ia"));
        assert!(d.fez.contains("planos uns pelos outros"), "{}", d.fez);
    }

    #[test]
    fn o_que_ja_se_ve_igual_fica_como_esta_ou_leva_todo_o_mesmo_acerto() {
        // A mesma câmara parada: a caixa da IA varia, a imagem não.
        let quase = [("processo", [0.35, 0.40, 0.30, 0.22]), ("processo", [0.36, 0.41, 0.29, 0.21]), ("processo", [0.34, 0.40, 0.31, 0.22])];
        assert!(escolher(&projecto((2160, 3840), &quase)).decisao.is_none());
        let mut mais = quase.to_vec();
        mais.push(("resultado", [0.30, 0.35, 0.40, 0.30]));
        let p = projecto((2160, 3840), &mais);
        let d = escolher(&p).decisao.unwrap();
        let tres: Vec<_> = d.enquadramentos.iter().filter(|x| x.clip_id != "c3").map(|x| &x.movimento).collect();
        assert!(tres.len() == 3 && tres.iter().all(|m| *m == tres[0]), "{tres:?}");
    }

    #[test]
    fn nao_estraga_a_imagem_nem_corta_a_unha() {
        // Um 1080 só dá 1,15: metade do tamanho não chega lá, e fica como foi filmado.
        let longe = [("processo", [0.30, 0.35, 0.40, 0.30]), ("processo", [0.40, 0.42, 0.20, 0.15])];
        assert!(escolher(&projecto((1080, 1920), &longe)).decisao.is_none());
        assert!(escolher(&projecto((2160, 3840), &longe)).decisao.is_none(), "o dobro também passa do que um 4K dá");
        for v in [[0.0, 0.40, 0.30, 0.22], [0.70, 0.76, 0.28, 0.22]] {
            let p = projecto((2160, 3840), &[("processo", [0.35, 0.40, 0.30, 0.22]), ("processo", v)]);
            let e = escolher(&p);
            for n in 0..2 {
                let c = &clips_de_video(&p)[n];
                let (_, (l, a)) = realizar::caixa(&p, c, p.ia.planos[n].foco.unwrap());
                let (x, y, _) = fica(&p, &e, n);
                if e.decisao.as_ref().is_some_and(|d| d.clip_ids.contains(&c.id)) {
                    assert!(x - l >= 0.0 && x + l <= 1080.0 && y - a >= 0.0 && y + a <= 1920.0);
                }
            }
        }
    }

    #[test]
    fn so_nas_tecnicas_e_o_que_o_davi_tira_nao_volta() {
        let v = [("processo", [0.35, 0.40, 0.30, 0.22]), ("processo", [0.28, 0.44, 0.24, 0.18]), ("resultado", [0.46, 0.36, 0.25, 0.18])];
        let mut p = projecto((2160, 3840), &v);
        let e = escolher(&p);
        let ids = e.decisao.as_ref().unwrap().clip_ids.clone();
        assert!(e.tirar.is_empty() && ids.len() >= 2, "{ids:?}");
        com(&mut p, &e);
        // Outra vez, sem mudar nada: o mesmo.
        let outra = escolher(&p);
        assert_eq!((&outra.tirar, &outra.decisao.as_ref().unwrap().clip_ids), (&ids, &ids));
        // Tirou-o de um plano: esse fica fora, e continua fora da vez seguinte.
        p.imagem.clips.iter_mut().find(|c| c.clip_id == ids[0]).unwrap().movimento = None;
        for _ in 0..2 {
            let e = escolher(&p);
            let Some(d) = &e.decisao else { break };
            assert!(!d.clip_ids.contains(&ids[0]) && d.enquadramentos.iter().any(|x| x.clip_id == ids[0]));
            com(&mut p, &e);
        }
        // Outro objectivo: sai o que lá estava. Desfeito ou trancado: não se mexe.
        let mut q = p.clone();
        q.objectivo.codigo = "evento".into();
        assert!(escolher(&q).decisao.is_none() && !escolher(&q).tirar.is_empty());
        for (estado, trancada) in [("desfeita", false), ("feita", true)] {
            let mut q = p.clone();
            q.ia.decisoes = vec![Decisao { area: "enquadramento".into(), estado: estado.into(), trancada, ..Default::default() }];
            let e = escolher(&q);
            assert!(e.decisao.is_none() && e.tirar.is_empty());
        }
    }
}
