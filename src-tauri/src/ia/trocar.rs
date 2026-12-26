//! Outros planos para o lugar de um que está no vídeo, entre os que a IA já viu nos brutos desta peça. Não chama a IA nem custa nada. Quem os põe
//! lá é o ecrã (`trocarPlano`, em `src/ecras/corte/noMesmoSitio.ts`). A `reserva` de `acabado.rs` é outra coisa: corrige sozinha, e por isso só
//! aceita o mesmo papel; aqui escolhe uma pessoa, e o plano tem de encher o lugar todo.

use serde::Serialize;

use super::acabado::{livre, papel};
use super::montar::{self, em_comum, Pedaco};
use super::objectivo;
use crate::camaras;
use crate::projecto::ia::TrechoDoBruto;
use crate::projecto::{EstadoSugestao, Projecto};

const NO_MAXIMO: usize = 6;

#[derive(Debug, Serialize, PartialEq)]
pub struct Alternativa {
    pub trecho: TrechoDoBruto,
    pub descricao: String,
    /// O que convém saber antes de o escolher; vazio = nada.
    pub nota: &'static str,
}

#[derive(Debug, Default, Serialize)]
pub struct Alternativas {
    pub planos: Vec<Alternativa>,
    /// Porque não há nenhuma, numa frase para o ecrã.
    pub falta: &'static str,
}

/// Os que podem ir para o lugar deste plano, o melhor primeiro. O que se vê nele, e em qualquer outro do vídeo, não vem. `tapa`: por cima de quem
/// fala não é preciso encher o lugar, e vêm trechos entre estas duas durações.
pub fn alternativas(p: &Projecto, clip_id: &str, tapa: Option<(i64, i64)>) -> Alternativas {
    let nada = |falta| Alternativas { planos: vec![], falta };
    let vistos = camaras::inteiros(camaras::imagens(p));
    let Some(sai) = vistos.iter().find(|c| c.id == clip_id) else { return nada("Este plano já não está no vídeo.") };
    if p.ia.planos.is_empty() {
        return nada("A IA ainda não viu os vídeos desta peça. Procura um plano em «Procurar um plano».");
    }
    let (minimo, dura) = tapa.map_or((sai.duracao_ms(), sai.duracao_ms()), |(i, f)| (i.min(sai.duracao_ms()), f.min(sai.duracao_ms())));
    let a = objectivo::afinacao(p);
    let solto = montar::sem_o_que_a_ia_pode_refazer(p, &a);
    let era = montar::pedaco(p, &sai.bruto_id, sai.entrada_ms, sai.saida_ms);
    let (quer, etiquetas) = (papel(&era).unwrap_or_default().to_string(), etiquetas(&era));
    // O que quem montou deixou de fora, e porquê.
    let saiu = |porque: &str| -> Vec<(&str, (i64, i64))> {
        let ids: Vec<&String> = p.ia.decisoes.iter().filter(|d| d.saiu == porque && d.estado == "feita").flat_map(|d| &d.sugestao_ids).collect();
        p.corte.sugestoes.iter().filter(|s| s.estado == EstadoSugestao::Aceite && ids.contains(&&s.id)).map(|s| (s.bruto_id.as_str(), (s.inicio_ms, s.fim_ms))).collect()
    };
    let mut fora = saiu("nao_serve");
    fora.extend(vistos.iter().map(|c| (c.bruto_id.as_str(), (c.entrada_ms, c.saida_ms))));
    // O que a IA viu de mal no vídeo acabado, e ninguém disse que ficava.
    let maus = p.ia.visto.iter().flat_map(|v| &v.defeitos).filter(|d| d.estado != "aceite" && !matches!(d.tipo.as_str(), "frase" | "por_medir" | "repetido"));
    fora.extend(maus.map(|d| d.imagem.as_ref().unwrap_or(&d.trecho)).map(|t| (t.bruto_id.as_str(), (t.inicio_ms, t.fim_ms))));
    let repetem = saiu("repete");

    let mut v = Vec::new();
    for (n, x) in montar::pedacos(&solto, &a).into_iter().enumerate() {
        let com_imagem = p.brutos.iter().any(|b| b.id == x.bruto_id && camaras::tem_imagem(b));
        if !x.ouve.is_empty() || x.nao_presta() || !com_imagem || matches!(papel(&x), None | Some("descartar" | "fala")) {
            continue;
        }
        let mut dele: Vec<(i64, i64)> = x.planos.iter().flat_map(|y| y.a_evitar()).collect();
        dele.extend(fora.iter().filter(|t| t.0 == x.bruto_id).map(|t| t.1));
        let melhores = x.melhores();
        for (k, t) in livre((x.inicio_ms, x.fim_ms), &dele).into_iter().filter(|t| t.1 - t.0 >= minimo).enumerate() {
            let melhor = melhores.iter().copied().find(|m| (t.0..t.1).contains(m));
            let (i, f) = montar::a_volta_de(t, melhor.unwrap_or((t.0 + t.1) / 2), dura);
            // Outro bocado do mesmo plano contínuo, ou de um que saiu por ser igual a outro, mostra o mesmo.
            let continua = |b: &str, u: (i64, i64)| b == x.bruto_id && x.planos.iter().any(|z| [u, (i, f)].iter().all(|t| em_comum((z.inicio_ms, z.fim_ms), *t) > 0));
            let do_proprio = continua(&sai.bruto_id, (sai.entrada_ms, sai.saida_ms));
            let repete = vistos.iter().filter(|c| c.id != sai.id).any(|c| continua(&c.bruto_id, (c.entrada_ms, c.saida_ms))) || repetem.iter().any(|r| r.0 == x.bruto_id && em_comum(r.1, (i, f)) > 0);
            let nao_cabe = x.cabe(p).is_some_and(|c| c < montar::CABE);
            let outro_papel = papel(&x) != Some(quer.as_str());
            let comuns = self::etiquetas(&x).iter().filter(|e| etiquetas.contains(e)).count();
            let no_video = vistos.iter().any(|c| c.bruto_id == x.bruto_id && c.id != sai.id);
            let nota = if repete {
                "Parecido com outro que já está no vídeo"
            } else if do_proprio {
                "Outro bocado do mesmo plano"
            } else if nao_cabe {
                "Corta-se um pouco dos lados"
            } else {
                ""
            };
            // Primeiro um de cada pedaço; só depois, se faltarem, o segundo bocado do mesmo.
            let vale = (k, repete, do_proprio, outro_papel, f - i < dura, nao_cabe, std::cmp::Reverse(comuns), melhor.is_none(), no_video, n);
            v.push((vale, Alternativa { descricao: descricao(&x, (i, f)), trecho: TrechoDoBruto { bruto_id: x.bruto_id.clone(), inicio_ms: i, fim_ms: f }, nota }));
        }
    }
    v.sort_by(|a, b| a.0.cmp(&b.0));
    let planos: Vec<Alternativa> = v.into_iter().take(NO_MAXIMO).map(|x| x.1).collect();
    let falta = if planos.is_empty() { "Não sobra nenhum plano que chegue para este lugar." } else { "" };
    Alternativas { planos, falta }
}

fn etiquetas(x: &Pedaco) -> Vec<String> {
    x.planos.iter().flat_map(|y| y.etiquetas.clone()).collect()
}
/// O que a IA disse do plano que mais ocupa este trecho.
fn descricao(x: &Pedaco, t: (i64, i64)) -> String {
    x.planos.iter().max_by_key(|y| em_comum((y.inicio_ms, y.fim_ms), t)).map(|y| y.descricao.clone()).unwrap_or_default()
}

#[tauri::command]
pub async fn ia_alternativas(projecto: Projecto, clip_id: String, tapa: Option<(i64, i64)>) -> Result<Alternativas, String> {
    tauri::async_runtime::spawn_blocking(move || alternativas(&projecto, &clip_id, tapa)).await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod testes {
    use super::super::acabado::testes::{material, montada};
    use super::*;
    use crate::corte::exportar::clips_de_video;
    use crate::projecto::ia::{Defeito, Visto};
    use crate::projecto::{PorCima, Trecho};

    fn de(p: &Projecto, k: usize) -> Alternativas {
        alternativas(p, &clips_de_video(p)[k].id, None)
    }
    fn brutos(r: &Alternativas) -> Vec<&str> {
        r.planos.iter().map(|x| x.trecho.bruto_id.as_str()).collect()
    }

    #[test]
    fn enchem_o_lugar_e_nao_repetem_o_que_se_ve() {
        let p = montada(&material(8), &[1, 2, 3, 4, 5, 6], &[]);
        for (k, c) in clips_de_video(&p).iter().enumerate() {
            let r = de(&p, k);
            assert!(!r.planos.is_empty() && r.planos.len() <= NO_MAXIMO && r.falta.is_empty());
            for x in &r.planos {
                let t = (x.trecho.inicio_ms, x.trecho.fim_ms);
                assert_eq!(t.1 - t.0, c.duracao_ms(), "a duração é a do lugar");
                assert!(clips_de_video(&p).iter().all(|y| y.bruto_id != x.trecho.bruto_id || em_comum((y.entrada_ms, y.saida_ms), t) == 0));
            }
            // Os dois ficheiros que não estão no vídeo vêm primeiro, com a melhor imagem lá dentro.
            assert_eq!(brutos(&r)[..2], ["b6", "b7"]);
            assert!(r.planos[..2].iter().all(|x| x.nota.is_empty() && (x.trecho.inicio_ms..x.trecho.fim_ms).contains(&6000)));
            assert!(r.planos[2..].iter().all(|x| !x.nota.is_empty()));
        }
    }

    #[test]
    fn o_que_nao_presta_nao_vem_e_o_mesmo_papel_vem_primeiro() {
        let mut p = montada(&material(8), &[1, 2, 3, 4], &[]);
        p.ia.planos[4].papel = "descartar".into();
        p.ia.planos[5].papel = "espaco".into();
        p.ia.planos[6].preparacao = vec![Trecho { inicio_ms: 0, fim_ms: 9500 }];
        assert_eq!(brutos(&de(&p, 0))[..2], ["b7", "b5"], "{:?}", brutos(&de(&p, 0)));
        assert!(!brutos(&de(&p, 0)).contains(&"b4") && !brutos(&de(&p, 0)).contains(&"b6"));
        // Nem o que a IA viu mal no vídeo acabado, a não ser que alguém tenha dito que ficava.
        let mal = |estado: &str| Defeito { tipo: "maos".into(), estado: estado.into(), trecho: TrechoDoBruto { bruto_id: "b7".into(), inicio_ms: 0, fim_ms: 10_000 }, ..Default::default() };
        p.ia.visto = Some(Visto { defeitos: vec![mal("")], ..Default::default() });
        assert!(!brutos(&de(&p, 0)).contains(&"b7"));
        p.ia.visto = Some(Visto { defeitos: vec![mal("aceite")], ..Default::default() });
        assert_eq!(brutos(&de(&p, 0))[0], "b7");
    }

    #[test]
    fn por_cima_de_quem_fala_conta_o_que_se_ve_e_o_tempo_dos_lados_todos() {
        let mut p = montada(&material(8), &[1, 2, 3, 4], &[]);
        let c = p.linha_do_tempo.faixas[0].clips.clone();
        for (k, inicio_ms) in [(0, 1000), (1, 1000 + c[0].duracao_ms())] {
            p.linha_do_tempo.faixas[0].clips[k].por_cima = Some(PorCima { bruto_id: "b7".into(), inicio_ms, ..Default::default() });
        }
        let r = de(&p, 1);
        let dura = c[0].duracao_ms() + c[1].duracao_ms();
        assert!(!r.planos.is_empty() && r.planos.iter().all(|x| x.trecho.fim_ms - x.trecho.inicio_ms == dura));
        assert!(r.planos.iter().filter(|x| x.trecho.bruto_id == "b7").all(|x| x.trecho.inicio_ms >= 1000 + dura || x.trecho.fim_ms <= 1000));
    }

    /// Uma frase de 9 s não precisa de um plano de 9 s: tapa-se um bocado.
    #[test]
    fn para_tapar_quem_fala_chega_um_bocado() {
        let mut p = montada(&material(8), &[1, 2, 3, 4], &[]);
        p.linha_do_tempo.faixas[0].clips[0].saida_ms = p.linha_do_tempo.faixas[0].clips[0].entrada_ms + 60_000;
        let id = clips_de_video(&p)[0].id.clone();
        assert!(alternativas(&p, &id, None).planos.is_empty());
        let r = alternativas(&p, &id, Some((1500, 4000)));
        assert!(!r.planos.is_empty() && r.planos.iter().all(|x| (1500..=4000).contains(&(x.trecho.fim_ms - x.trecho.inicio_ms))), "{r:?}");
    }

    /// O que se vê mal por cima de quem fala é a imagem, e não a fala.
    #[test]
    fn a_imagem_ma_nao_volta_a_ser_proposta() {
        let mut p = montada(&material(8), &[1, 2, 3, 4], &[]);
        let trecho = TrechoDoBruto { bruto_id: "b0".into(), inicio_ms: 0, fim_ms: 1000 };
        let imagem = Some(TrechoDoBruto { bruto_id: "b7".into(), inicio_ms: 0, fim_ms: 10_000 });
        p.ia.visto = Some(Visto { defeitos: vec![Defeito { tipo: "maos".into(), trecho, imagem, ..Default::default() }], ..Default::default() });
        assert!(!brutos(&de(&p, 0)).contains(&"b7"));
    }

    #[test]
    fn sem_nada_que_sirva_diz_porque() {
        let mut p = montada(&material(4), &[1, 2, 3, 4], &[]);
        assert!(alternativas(&p, "nao-ha", None).falta.starts_with("Este plano já não"));
        p.ia.planos.iter_mut().for_each(|x| x.papel = "descartar".into());
        assert!(de(&p, 0).planos.is_empty() && de(&p, 0).falta.starts_with("Não sobra"));
        p.ia.planos.clear();
        assert!(de(&p, 0).falta.starts_with("A IA ainda não viu"));
    }
}
