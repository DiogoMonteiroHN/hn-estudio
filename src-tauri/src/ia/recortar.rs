//! Que parte se vê de cada plano que não tem a forma do vídeo: um bruto deitado num vídeo ao alto corta-se à volta do que interessa, e não
//! ao meio. Faz-se no computador, com a caixa que a IA já viu em cada plano: não se paga nada.
//!
//! A caixa é só aproximada, por isso os planos do mesmo bruto com o assunto quase no mesmo sítio levam todos o mesmo recorte: um para cada
//! um punha saltos onde não os havia.

use serde::Serialize;

use crate::corte::exportar::clips_de_video;
use crate::imagem::realizar;
use crate::projecto::{Clip, Projecto, Recorte};

/// Cortar até esta parte do bruto não se nota: fica ao meio.
const CORTA: f64 = 0.02;
/// Mais perto do que isto (parte do quadro) é o mesmo sítio.
const PERTO: f64 = 0.12;
/// Um plano visto que mal aparece no clip não conta para o sítio.
const MAL_APARECE_MS: i64 = 200;
/// Entre o que também se quer mostrar e a borda (parte do quadro).
const FOLGA: f64 = 0.03;
/// Tão perto do meio do bruto que não vale a pena guardar.
const NADA: f64 = 0.005;

/// O recorte que passa a ter um clip; `null` = o do meio.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RecorteDoClip {
    pub clip_id: String,
    pub recorte: Option<Recorte>,
}

/// Num eixo: onde o meio do quadro fica melhor, e entre que pontos pode andar sem cortar o que interessa.
#[derive(Clone, Copy)]
struct Eixo {
    centro: f64,
    de: f64,
    ate: f64,
}

impl Eixo {
    /// `parte`: a que se vê do bruto. Uma caixa maior do que ela enche o quadro inteiro.
    fn da_caixa(de: f64, tamanho: f64, parte: f64) -> Eixo {
        let (a, b) = (de + tamanho - parte / 2.0, de + parte / 2.0);
        Eixo { centro: de + tamanho / 2.0, de: a.min(b), ate: a.max(b) }
    }
    fn preso(self) -> f64 {
        self.centro.clamp(self.de, self.ate)
    }
    fn com(self, outro: Eixo) -> Option<Eixo> {
        let (de, ate) = (self.de.max(outro.de), self.ate.min(outro.ate));
        (de <= ate).then_some(Eixo { de, ate, ..self })
    }
}

/// O sítio que serve a um clip: manda o que se vê mais tempo, chegado para o lado só até caber também o resto.
fn sitio(p: &Projecto, visto: &Clip, parte: (f64, f64)) -> Option<[Eixo; 2]> {
    let mut v: Vec<(i64, [f64; 4])> = p
        .ia
        .planos
        .iter()
        .filter(|x| x.bruto_id == visto.bruto_id)
        .filter_map(|x| Some((x.fim_ms.min(visto.saida_ms) - x.inicio_ms.max(visto.entrada_ms), x.foco.filter(|f| f.iter().all(|n| n.is_finite()) && f[2] > 0.0 && f[3] > 0.0)?)))
        .filter(|x| x.0 > 0)
        .collect();
    v.sort_by_key(|x| -x.0);
    let (&(_, [x, y, l, a]), resto) = v.split_first()?;
    let mut eixos = [Eixo::da_caixa(x, l, parte.0), Eixo::da_caixa(y, a, parte.1)];
    for &(_, [x, y, l, a]) in resto.iter().filter(|x| x.0 > MAL_APARECE_MS) {
        let com = |e: Eixo, de: f64, tamanho: f64, parte: f64| {
            let folga = FOLGA * parte;
            if tamanho + 2.0 * folga > parte { None } else { e.com(Eixo::da_caixa(de - folga, tamanho + 2.0 * folga, parte)) }
        };
        eixos = [com(eixos[0], x, l, parte.0).unwrap_or(eixos[0]), com(eixos[1], y, a, parte.1).unwrap_or(eixos[1])];
    }
    Some(eixos.map(|e| Eixo { centro: e.preso(), ..e }))
}

struct Grupo {
    bruto_id: String,
    clips: Vec<usize>,
    centros: Vec<[f64; 2]>,
    eixos: [Eixo; 2],
}

/// Só os clips em que o recorte muda. O que o Davi escolheu fica como está.
pub fn escolher(p: &Projecto) -> Vec<RecorteDoClip> {
    let clips = clips_de_video(p);
    // Um plano por cima que atravessa um corte da fala leva o mesmo recorte dos dois lados.
    let vistos = crate::camaras::inteiros(crate::camaras::imagens(p));
    let actual = |c: &Clip| p.imagem.clips.iter().find(|i| i.clip_id == c.id).and_then(|i| i.recorte.as_ref());
    let do_davi = |v: &Clip| actual(v).is_some_and(|r| r.por == "davi" && r.bruto_id == v.bruto_id);
    // O recorte com que um anúncio abre é um pedaço de outro plano: leva o que esse levar.
    let abre = p.ia.abre().and_then(|a| clips.iter().position(|c| c.id == a.clip_id));
    let mut grupos: Vec<Grupo> = Vec::new();
    for (i, visto) in vistos.iter().enumerate() {
        if Some(i) == abre || do_davi(visto) {
            continue;
        }
        let parte = realizar::parte_vista(p, visto).parte();
        if 1.0 - parte.0.min(parte.1) <= CORTA {
            continue;
        }
        let Some(eixos) = sitio(p, visto, parte) else { continue };
        let centro = eixos.map(|e| e.centro);
        let perto = |g: &Grupo| {
            let meio = meio_de(&g.centros);
            g.bruto_id == visto.bruto_id && (meio[0] - centro[0]).abs() <= PERTO * parte.0 && (meio[1] - centro[1]).abs() <= PERTO * parte.1
        };
        let junto = grupos.iter_mut().filter(|g| perto(g)).find_map(|g| Some((g.eixos[0].com(eixos[0])?, g.eixos[1].com(eixos[1])?, g)));
        match junto {
            Some((x, y, g)) => {
                g.clips.push(i);
                g.centros.push(centro);
                g.eixos = [x, y];
            }
            None => grupos.push(Grupo { bruto_id: visto.bruto_id.clone(), clips: vec![i], centros: vec![centro], eixos }),
        }
    }
    let mut novos: Vec<Option<Recorte>> = vec![None; clips.len()];
    for g in &grupos {
        let meio = meio_de(&g.centros);
        let parte = realizar::parte_vista(p, &vistos[g.clips[0]]).parte();
        let em = |k: usize, parte: f64| {
            let c = Eixo { centro: meio[k], ..g.eixos[k] }.preso();
            if 1.0 - parte <= CORTA { 0.5 } else { (c.clamp(parte / 2.0, 1.0 - parte / 2.0) * 10_000.0).round() / 10_000.0 }
        };
        let centro = [em(0, parte.0), em(1, parte.1)];
        if centro.iter().any(|c| (c - 0.5).abs() > NADA) {
            for &i in &g.clips {
                novos[i] = Some(Recorte { centro, bruto_id: g.bruto_id.clone(), por: "ia".into() });
            }
        }
    }
    if let Some(i) = abre {
        let comum = |k: &usize| if vistos[*k].bruto_id == vistos[i].bruto_id { vistos[*k].saida_ms.min(vistos[i].saida_ms) - vistos[*k].entrada_ms.max(vistos[i].entrada_ms) } else { 0 };
        let pai = (0..clips.len()).filter(|k| *k != i && comum(k) > 0).max_by_key(comum);
        novos[i] = match pai {
            Some(k) if do_davi(&vistos[k]) => actual(&vistos[k]).cloned().map(|r| Recorte { por: "ia".into(), ..r }),
            Some(k) => novos[k].clone(),
            None => actual(&vistos[i]).cloned(),
        };
    }
    vistos
        .iter()
        .zip(novos)
        // Um dele que era de outro bruto só sai se houver o que pôr no lugar.
        .filter(|(v, novo)| !do_davi(v) && actual(v) != novo.as_ref() && (novo.is_some() || actual(v).is_none_or(|r| r.por != "davi")))
        .map(|(v, recorte)| RecorteDoClip { clip_id: v.id.clone(), recorte })
        .collect()
}

fn meio_de(v: &[[f64; 2]]) -> [f64; 2] {
    [0, 1].map(|k| super::enquadrar::meio(v.iter().map(|c| c[k]).collect()))
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::projecto::{ia::PlanoVisto, novo, Bruto, ImagemDoClip, Media, Original, TipoFaixa};

    /// Um bruto deitado num vídeo ao alto (vê-se 31,6 % da largura), os planos vistos nele e os clips que se usam.
    fn projecto(vistos: &[(i64, i64, Option<[f64; 4]>)], clips: &[(i64, i64)]) -> Projecto {
        let mut p = novo("x", None);
        p.brutos.push(Bruto {
            id: "b".into(), nome: "b.mp4".into(), original: Original { caminho: "/b".into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
            comprimido: None, media: Media { duracao_ms: 60_000, largura: Some(3840), altura: Some(2160), ..Default::default() }, claquete: None, ruido_da_sala: None,
        });
        p.ia.planos = vistos.iter().map(|&(de, ate, foco)| PlanoVisto { id: format!("p{de}"), bruto_id: "b".into(), inicio_ms: de, fim_ms: ate, papel: "fala".into(), foco, ..Default::default() }).collect();
        let v: Vec<_> = clips.iter().enumerate().map(|(n, (de, ate))| serde_json::json!({ "id": format!("c{n}"), "bruto_id": "b", "entrada_ms": de, "saida_ms": ate, "posicao_ms": n * 10_000 })).collect();
        p.linha_do_tempo.faixas.iter_mut().find(|f| f.tipo == TipoFaixa::Video).unwrap().clips = serde_json::from_value(v.into()).unwrap();
        p
    }
    fn x(p: &Projecto) -> Vec<Option<f64>> {
        let v = escolher(p);
        clips_de_video(p).iter().map(|c| v.iter().find(|r| r.clip_id == c.id).and_then(|r| r.recorte.as_ref()).map(|r| r.centro[0])).collect()
    }
    fn aplicar(p: &mut Projecto) {
        for r in escolher(p) {
            match p.imagem.clips.iter_mut().find(|i| i.clip_id == r.clip_id) {
                Some(i) => i.recorte = r.recorte,
                None => p.imagem.clips.push(ImagemDoClip { clip_id: r.clip_id, recorte: r.recorte, ..Default::default() }),
            }
        }
    }

    #[test]
    fn poe_o_que_interessa_ao_meio_e_nunca_passa_da_borda() {
        let em = |foco| x(&projecto(&[(0, 9000, foco)], &[(1000, 4000)]))[0];
        assert_eq!(em(Some([0.2, 0.2, 0.1, 0.3])), Some(0.25));
        // Encostado à borda: a janela vai até lá e pára.
        assert_eq!(em(Some([0.0, 0.2, 0.1, 0.3])), Some(0.1582));
        assert_eq!(em(Some([0.9, 0.2, 0.1, 0.3])), Some(0.8418));
        // Mais larga do que a janela: ao centro dela.
        assert_eq!(em(Some([0.1, 0.2, 0.5, 0.3])), Some(0.35));
        assert_eq!(em(Some([0.45, 0.2, 0.1, 0.3])), None, "já lá está");
        assert_eq!(em(None), None, "sem se saber o que interessa, fica ao meio");
        // Em altura não se corta nada: não se mexe.
        let p = projecto(&[(0, 9000, Some([0.2, 0.0, 0.1, 0.1]))], &[(1000, 4000)]);
        assert_eq!(escolher(&p)[0].recorte.as_ref().unwrap().centro[1], 0.5);
    }

    #[test]
    fn um_bruto_com_a_forma_do_video_fica_como_esta() {
        let mut p = projecto(&[(0, 9000, Some([0.0, 0.0, 0.1, 0.1]))], &[(1000, 4000)]);
        (p.brutos[0].media.largura, p.brutos[0].media.altura) = (Some(2160), Some(3840));
        assert!(escolher(&p).is_empty());
        // 1088 linhas em vez de 1080, como gravam algumas câmaras: não se corta nada que se note.
        (p.brutos[0].media.largura, p.brutos[0].media.altura) = (Some(1088), Some(1920));
        assert!(escolher(&p).is_empty());
        // Ao contrário: um bruto ao alto num vídeo deitado corta-se em altura.
        (p.brutos[0].media.largura, p.brutos[0].media.altura, p.destino.largura, p.destino.altura) = (Some(2160), Some(3840), 1920, 1080);
        assert_eq!(escolher(&p)[0].recorte.as_ref().unwrap().centro, [0.5, 0.1582]);
    }

    #[test]
    fn com_duas_coisas_no_plano_manda_a_que_se_ve_mais_e_a_outra_cabe_se_der() {
        // A 0,30 durante 3 s e a 0,44 durante 1 s: chega-se para o lado só o que faz falta.
        let p = projecto(&[(0, 4000, Some([0.25, 0.2, 0.1, 0.3])), (4000, 9000, Some([0.40, 0.2, 0.08, 0.3]))], &[(1000, 5000)]);
        let v = x(&p)[0].unwrap();
        assert!(v > 0.30 && v + 0.158 >= 0.48 && v - 0.158 <= 0.25, "{v}");
        // Longe demais: fica a que se vê mais tempo.
        let p = projecto(&[(0, 4000, Some([0.10, 0.2, 0.1, 0.3])), (4000, 9000, Some([0.80, 0.2, 0.1, 0.3]))], &[(1000, 5000), (3000, 8000)]);
        assert_eq!(x(&p), [Some(0.1582), Some(0.8418)]);
    }

    #[test]
    fn os_planos_com_o_assunto_quase_no_mesmo_sitio_levam_todos_o_mesmo() {
        let p = projecto(
            &[(0, 5000, Some([0.20, 0.2, 0.1, 0.3])), (5000, 10_000, Some([0.21, 0.2, 0.11, 0.3])), (10_000, 15_000, Some([0.18, 0.2, 0.1, 0.3])), (15_000, 20_000, Some([0.7, 0.2, 0.1, 0.3]))],
            &[(1000, 4000), (6000, 9000), (16_000, 19_000), (11_000, 14_000)],
        );
        let v = x(&p);
        assert_eq!((v[0], v[1], v[2]), (Some(0.25), Some(0.25), Some(0.75)));
        assert_eq!(v[3], v[0]);
    }

    #[test]
    fn um_plano_por_cima_leva_o_mesmo_recorte_dos_dois_lados_do_corte() {
        let mut p = projecto(&[(0, 9000, Some([0.2, 0.2, 0.1, 0.3])), (9000, 20_000, Some([0.7, 0.2, 0.1, 0.3]))], &[(30_000, 32_000), (40_000, 41_000)]);
        let mut fala = p.brutos[0].clone();
        fala.id = "fala".into();
        p.brutos.push(fala);
        let clips = &mut p.linha_do_tempo.faixas.iter_mut().find(|f| f.tipo == TipoFaixa::Video).unwrap().clips;
        for (c, inicio_ms) in clips.iter_mut().zip([7000, 9000]) {
            c.bruto_id = "fala".into();
            c.por_cima = Some(crate::projecto::PorCima { bruto_id: "b".into(), inicio_ms, ..Default::default() });
        }
        clips[1].posicao_ms = 2000;
        // De 7 s a 9 s à esquerda e de 9 s a 10 s à direita: manda o que se vê mais tempo, e a imagem não salta a meio.
        assert_eq!(x(&p), [Some(0.25), Some(0.25)]);
    }

    #[test]
    fn outra_vez_nao_muda_nada_e_o_que_o_davi_escolheu_fica() {
        let mut p = projecto(&[(0, 9000, Some([0.2, 0.2, 0.1, 0.3])), (9000, 20_000, Some([0.7, 0.2, 0.1, 0.3]))], &[(1000, 4000), (10_000, 14_000)]);
        aplicar(&mut p);
        assert!(escolher(&p).is_empty(), "já está feito");
        // Ele pôs um ao meio: fica ao meio.
        p.imagem.clips[0].recorte = Some(Recorte { centro: [0.5, 0.5], bruto_id: "b".into(), por: "davi".into() });
        assert!(escolher(&p).is_empty());
        // O que era de outro bruto já não vale, seja de quem for.
        p.imagem.clips[0].recorte.as_mut().unwrap().bruto_id = "outro".into();
        assert_eq!(x(&p)[0], Some(0.25));
        // O vídeo passou a ter a forma do bruto: sai o que a montagem pôs.
        (p.destino.largura, p.destino.altura) = (1920, 1080);
        assert_eq!(escolher(&p), [RecorteDoClip { clip_id: "c1".into(), recorte: None }]);
    }

    #[test]
    fn o_recorte_com_que_o_video_abre_leva_o_do_plano_de_onde_sai() {
        let mut p = projecto(&[(0, 9000, Some([0.2, 0.2, 0.1, 0.3]))], &[(2000, 3000), (1000, 4000)]);
        let abre: crate::projecto::ia::Decisao = serde_json::from_value(serde_json::json!({
            "id": "abre-1", "estado": "feita", "abre": { "clip_id": "c0", "trecho": { "bruto_id": "b", "inicio_ms": 2000, "fim_ms": 3000 }, "movimento": { "tipo": "abrir", "inicio_ms": 0, "fim_ms": 1000, "quanto": 2.0, "foco": [0.25, 0.3] } }
        })).unwrap();
        p.ia.decisoes.push(abre);
        assert_eq!(x(&p), [Some(0.25), Some(0.25)]);
        p.imagem.clips.push(ImagemDoClip { clip_id: "c1".into(), recorte: Some(Recorte { centro: [0.4, 0.5], bruto_id: "b".into(), por: "davi".into() }), ..Default::default() });
        let v = escolher(&p);
        assert_eq!((v.len(), v[0].clip_id.as_str(), v[0].recorte.as_ref().map(|r| (r.centro[0], r.por.as_str()))), (1, "c0", Some((0.4, "ia"))));
    }
}
