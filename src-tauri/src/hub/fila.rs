//! A fila de quem entrou: as peças em nome dele, por prazo, com o roteiro, a marca, o destino
//! e a pasta do Drive.
//!
//! 🔴 Nada disto é novo no Hub (regra 15). Junta o que o Hub já tem:
//! - `marketing_as_minhas_pecas()` — a mesma lista do «As minhas peças» do Hub (só as peças
//!   em nome de quem pergunta, sem as aprovadas/publicadas/canceladas, por prazo);
//! - `marketing_creatives` — marca, destino, redes e pasta do Drive (lidos com as regras do Hub);
//! - `linha_editorial_conteudos.roteiro` — o roteiro do conteúdo ligado à peça;
//! - `marketing_creative_comments` — a última nota (é onde o «Pedir ajuste» do Hub a escreve);
//! - `marketing_creative_time_entries` — o cronómetro do Hub: aberto = «em edição».

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use super::cliente::ClienteDoHub;

/// Uma linha de `marketing_as_minhas_pecas()`.
#[derive(Clone, Debug, Deserialize)]
pub struct PecaDoHub {
    pub id: String,
    pub titulo: Option<String>,
    pub briefing: Option<String>,
    pub tipo_de_peca: Option<String>,
    pub tipo_nome: Option<String>,
    pub estado: Option<String>,
    pub prazo: Option<String>,
    pub prazo_nota: Option<String>,
    pub pedida_por: Option<String>,
    pub contas: Option<Vec<String>>,
    pub lancamento: Option<String>,
}

/// O que se lê de `marketing_creatives` para cada peça.
#[derive(Clone, Debug, Deserialize, Default)]
pub struct DetalheDaPeca {
    pub id: String,
    pub status: Option<String>,
    pub marca: Option<String>,
    pub destino: Option<String>,
    pub destino_redes: Option<Vec<String>>,
    pub destino_website: Option<String>,
    pub drive_folder_id: Option<String>,
    pub drive_folder_url: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct ConteudoDaPeca {
    pub criativo_id: String,
    pub roteiro: Option<String>,
    pub referencia: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct NotaDaPeca {
    pub creative_id: String,
    pub body: String,
    pub created_at: String,
}

#[derive(Clone, Debug, Deserialize)]
pub struct CronometroAberto {
    pub id: String,
    pub creative_id: String,
    pub started_at: String,
}

/// O estado da peça como o editor o mostra.
#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum EstadoNoEditor {
    PorFazer,
    EmEdicao,
    ParaAprovar,
    AlteracoesPedidas,
    Aprovado,
    Publicado,
    Rejeitado,
    Cancelado,
    Desconhecido,
}

impl EstadoNoEditor {
    /// Do estado da peça no Hub (`marketing_creatives.status`) e do cronómetro.
    pub fn de(status: &str, cronometro_aberto: bool) -> Self {
        match status {
            "draft" | "changes_requested" if cronometro_aberto => Self::EmEdicao,
            "draft" => Self::PorFazer,
            "changes_requested" => Self::AlteracoesPedidas,
            "pending_review" => Self::ParaAprovar,
            "approved" => Self::Aprovado,
            "published" => Self::Publicado,
            "rejected" => Self::Rejeitado,
            "cancelled" => Self::Cancelado,
            _ => Self::Desconhecido,
        }
    }
}

/// Uma peça da fila, já junta.
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct PecaNaFila {
    pub id: String,
    pub titulo: String,
    pub tipo: Option<String>,
    pub tipo_codigo: Option<String>,
    /// Reels, stories ou vídeo — as peças que se editam no HN Estúdio.
    pub e_video: bool,
    pub briefing: Option<String>,
    pub roteiro: Option<String>,
    pub referencia: Option<String>,
    /// Código da marca (`marketing_marcas.codigo`).
    pub marca: Option<String>,
    /// De onde veio a marca: `peca` (gravada na peça), `contas` (a única marca das contas onde
    /// a peça sai) ou nada (não se sabe).
    pub marca_de_onde: Option<String>,
    /// Quando as contas da peça são de marcas diferentes: as marcas possíveis. O editor pergunta
    /// ao Davi qual usar — não se escolhe sozinho.
    pub marcas_possiveis: Vec<String>,
    pub destino: Option<String>,
    pub redes: Vec<String>,
    pub website: Option<String>,
    pub contas: Vec<String>,
    pub prazo: Option<String>,
    pub prazo_nota: Option<String>,
    pub pedida_por: Option<String>,
    pub lancamento: Option<String>,
    /// Estado no Hub, tal como está gravado (`draft`, `pending_review`, …).
    pub estado_no_hub: String,
    pub estado: EstadoNoEditor,
    /// A última nota da peça quando há alterações pedidas (texto; o Hub não guarda o tempo
    /// do vídeo a que a nota se refere).
    pub nota: Option<String>,
    pub pasta_do_drive_id: Option<String>,
    pub pasta_do_drive_url: Option<String>,
}

pub fn e_tipo_de_video(codigo: Option<&str>) -> bool {
    matches!(codigo, Some(c) if c == "reels" || c == "stories" || c.starts_with("video_"))
}

/// Junta as quatro leituras numa fila. A ordem é a do Hub (prazo, depois criação).
pub fn juntar(
    pecas: Vec<PecaDoHub>,
    detalhes: Vec<DetalheDaPeca>,
    conteudos: Vec<ConteudoDaPeca>,
    notas: Vec<NotaDaPeca>,
    cronometros: &[CronometroAberto],
) -> Vec<PecaNaFila> {
    let detalhes: HashMap<String, DetalheDaPeca> = detalhes.into_iter().map(|d| (d.id.clone(), d)).collect();

    // Uma peça pode ter mais do que um conteúdo; fica o primeiro com roteiro.
    let mut roteiros: HashMap<String, ConteudoDaPeca> = HashMap::new();
    for c in conteudos {
        let tem = c.roteiro.as_deref().map(|r| !r.trim().is_empty()).unwrap_or(false);
        match roteiros.get(&c.criativo_id) {
            Some(existente) if existente.roteiro.as_deref().map(|r| !r.trim().is_empty()).unwrap_or(false) => {}
            _ if tem || !roteiros.contains_key(&c.criativo_id) => {
                roteiros.insert(c.criativo_id.clone(), c);
            }
            _ => {}
        }
    }

    // A nota mais recente de cada peça.
    let mut ultimas: HashMap<String, NotaDaPeca> = HashMap::new();
    for n in notas {
        match ultimas.get(&n.creative_id) {
            Some(e) if e.created_at >= n.created_at => {}
            _ => {
                ultimas.insert(n.creative_id.clone(), n);
            }
        }
    }

    pecas
        .into_iter()
        .map(|p| {
            let d = detalhes.get(&p.id).cloned().unwrap_or_default();
            let status = d.status.clone().or(p.estado.clone()).unwrap_or_default();
            let aberto = cronometros.iter().any(|c| c.creative_id == p.id);
            let conteudo = roteiros.get(&p.id);
            let nota = if status == "changes_requested" {
                ultimas.get(&p.id).map(|n| n.body.clone())
            } else {
                None
            };
            PecaNaFila {
                titulo: p.titulo.clone().unwrap_or_else(|| "(sem título)".into()),
                tipo: p.tipo_nome.clone(),
                e_video: e_tipo_de_video(p.tipo_de_peca.as_deref()),
                tipo_codigo: p.tipo_de_peca.clone(),
                briefing: p.briefing.clone().filter(|b| !b.trim().is_empty()),
                roteiro: conteudo.and_then(|c| c.roteiro.clone()).filter(|r| !r.trim().is_empty()),
                referencia: conteudo.and_then(|c| c.referencia.clone()).filter(|r| !r.trim().is_empty()),
                marca: d.marca.clone().filter(|m| !m.trim().is_empty()),
                marca_de_onde: d.marca.as_deref().filter(|m| !m.trim().is_empty()).map(|_| "peca".to_string()),
                marcas_possiveis: vec![],
                destino: d.destino.clone(),
                redes: d.destino_redes.clone().unwrap_or_default(),
                website: d.destino_website.clone(),
                contas: p.contas.clone().unwrap_or_default(),
                prazo: p.prazo.clone(),
                prazo_nota: p.prazo_nota.clone(),
                pedida_por: p.pedida_por.clone(),
                lancamento: p.lancamento.clone(),
                estado: EstadoNoEditor::de(&status, aberto),
                estado_no_hub: status,
                nota,
                pasta_do_drive_id: d.drive_folder_id.clone(),
                pasta_do_drive_url: d.drive_folder_url.clone(),
                id: p.id,
            }
        })
        .collect()
}

#[derive(Clone, Debug, Deserialize)]
pub struct ContaDaMarca {
    pub codigo: String,
    pub marca: Option<String>,
}

/// Peças sem marca gravada: a marca tira-se das contas onde a peça sai
/// (`linha_editorial_contas.marca`). Uma só marca → essa. Várias → ficam em `marcas_possiveis`
/// e a marca fica vazia (o Davi escolhe). Nenhuma → fica vazia.
pub fn resolver_marcas(fila: &mut [PecaNaFila], contas: &[ContaDaMarca]) {
    for p in fila.iter_mut().filter(|p| p.marca.is_none()) {
        let mut marcas: Vec<String> = p
            .contas
            .iter()
            .filter_map(|c| contas.iter().find(|x| &x.codigo == c))
            .filter_map(|c| c.marca.clone().filter(|m| !m.trim().is_empty()))
            .collect();
        marcas.sort();
        marcas.dedup();
        match marcas.len() {
            0 => {}
            1 => {
                p.marca = marcas.pop();
                p.marca_de_onde = Some("contas".into());
            }
            _ => p.marcas_possiveis = marcas,
        }
    }
}

fn codigos_seguros(codigos: &[String]) -> String {
    let mut v: Vec<String> = codigos
        .iter()
        .filter(|c| !c.is_empty() && c.chars().all(|x| x.is_ascii_alphanumeric() || x == '_' || x == '-'))
        .cloned()
        .collect();
    v.sort();
    v.dedup();
    v.join(",")
}

fn lista_de_ids(ids: &[String]) -> String {
    // Os ids são uuid devolvidos pelo próprio Hub; mesmo assim só passam caracteres de uuid.
    ids.iter()
        .filter(|i| i.chars().all(|c| c.is_ascii_hexdigit() || c == '-'))
        .cloned()
        .collect::<Vec<_>>()
        .join(",")
}

pub async fn cronometros_abertos(hub: &ClienteDoHub, utilizador: &str) -> Result<Vec<CronometroAberto>, String> {
    hub.ler_tabela(&format!(
        "marketing_creative_time_entries?select=id,creative_id,started_at&user_id=eq.{utilizador}&ended_at=is.null"
    ))
    .await
}

pub async fn ler_fila(hub: &ClienteDoHub) -> Result<Vec<PecaNaFila>, String> {
    let sessao = hub.sessao_valida().await?;
    let pecas: Vec<PecaDoHub> = hub.chamar("marketing_as_minhas_pecas", serde_json::json!({})).await?;
    if pecas.is_empty() {
        return Ok(vec![]);
    }
    let ids = lista_de_ids(&pecas.iter().map(|p| p.id.clone()).collect::<Vec<_>>());
    let q_detalhes = format!(
        "marketing_creatives?select=id,status,marca,destino,destino_redes,destino_website,drive_folder_id,drive_folder_url&id=in.({ids})"
    );
    let q_conteudos = format!(
        "linha_editorial_conteudos?select=criativo_id,roteiro,referencia&criativo_id=in.({ids})&arquivado_em=is.null"
    );
    let q_notas = format!(
        "marketing_creative_comments?select=creative_id,body,created_at&creative_id=in.({ids})&order=created_at.desc"
    );
    let (detalhes, conteudos, notas, cronometros) = tokio::try_join!(
        hub.ler_tabela::<Vec<DetalheDaPeca>>(&q_detalhes),
        hub.ler_tabela::<Vec<ConteudoDaPeca>>(&q_conteudos),
        hub.ler_tabela::<Vec<NotaDaPeca>>(&q_notas),
        cronometros_abertos(hub, &sessao.utilizador_id),
    )?;
    let mut fila = juntar(pecas, detalhes, conteudos, notas, &cronometros);
    let contas = codigos_seguros(
        &fila.iter().filter(|p| p.marca.is_none()).flat_map(|p| p.contas.clone()).collect::<Vec<_>>(),
    );
    if !contas.is_empty() {
        // Se não se conseguir ler as contas, a fila vem na mesma (só sem marca).
        if let Ok(c) = hub
            .ler_tabela::<Vec<ContaDaMarca>>(&format!("linha_editorial_contas?select=codigo,marca&codigo=in.({contas})"))
            .await
        {
            resolver_marcas(&mut fila, &c);
        }
    }
    Ok(fila)
}

#[cfg(test)]
mod testes {
    use super::*;

    fn peca(id: &str, estado: &str, tipo: &str) -> PecaDoHub {
        PecaDoHub {
            id: id.into(),
            titulo: Some(format!("Peça {id}")),
            briefing: Some("  ".into()),
            tipo_de_peca: Some(tipo.into()),
            tipo_nome: Some("Reels".into()),
            estado: Some(estado.into()),
            prazo: Some("2026-12-23".into()),
            prazo_nota: None,
            pedida_por: None,
            contas: Some(vec!["hn_pt".into()]),
            lancamento: None,
        }
    }

    #[test]
    fn estados() {
        assert_eq!(EstadoNoEditor::de("draft", false), EstadoNoEditor::PorFazer);
        assert_eq!(EstadoNoEditor::de("draft", true), EstadoNoEditor::EmEdicao);
        assert_eq!(EstadoNoEditor::de("changes_requested", true), EstadoNoEditor::EmEdicao);
        assert_eq!(EstadoNoEditor::de("changes_requested", false), EstadoNoEditor::AlteracoesPedidas);
        // Entregue: o cronómetro esquecido aberto não volta a pôr «em edição».
        assert_eq!(EstadoNoEditor::de("pending_review", true), EstadoNoEditor::ParaAprovar);
        assert_eq!(EstadoNoEditor::de("approved", false), EstadoNoEditor::Aprovado);
        assert_eq!(EstadoNoEditor::de("xpto", false), EstadoNoEditor::Desconhecido);
    }

    #[test]
    fn tipos_de_video() {
        assert!(e_tipo_de_video(Some("reels")));
        assert!(e_tipo_de_video(Some("stories")));
        assert!(e_tipo_de_video(Some("video_hero")));
        assert!(!e_tipo_de_video(Some("carrossel")));
        assert!(!e_tipo_de_video(None));
    }

    #[test]
    fn junta_detalhe_roteiro_nota_e_cronometro() {
        let pecas = vec![peca("a", "changes_requested", "reels"), peca("b", "draft", "carrossel")];
        let detalhes = vec![DetalheDaPeca {
            id: "a".into(),
            status: Some("changes_requested".into()),
            marca: Some("hn".into()),
            destino: Some("redes_sociais".into()),
            destino_redes: Some(vec!["instagram".into()]),
            drive_folder_id: Some("pasta-a".into()),
            ..Default::default()
        }];
        let conteudos = vec![
            ConteudoDaPeca { criativo_id: "a".into(), roteiro: None, referencia: None },
            ConteudoDaPeca {
                criativo_id: "a".into(),
                roteiro: Some("Cena 1: mãos".into()),
                referencia: Some("https://exemplo".into()),
            },
        ];
        let notas = vec![
            NotaDaPeca { creative_id: "a".into(), body: "antiga".into(), created_at: "2026-12-01T10:00:00Z".into() },
            NotaDaPeca { creative_id: "a".into(), body: "Ajuste pedido: legenda".into(), created_at: "2026-12-20T10:00:00Z".into() },
            NotaDaPeca { creative_id: "b".into(), body: "comentário".into(), created_at: "2026-12-20T10:00:00Z".into() },
        ];
        let cron = vec![CronometroAberto { id: "t".into(), creative_id: "b".into(), started_at: "x".into() }];
        let fila = juntar(pecas, detalhes, conteudos, notas, &cron);

        assert_eq!(fila.len(), 2);
        assert_eq!(fila[0].id, "a");
        assert_eq!(fila[0].estado, EstadoNoEditor::AlteracoesPedidas);
        assert_eq!(fila[0].nota.as_deref(), Some("Ajuste pedido: legenda"));
        assert_eq!(fila[0].roteiro.as_deref(), Some("Cena 1: mãos"));
        assert_eq!(fila[0].marca.as_deref(), Some("hn"));
        assert_eq!(fila[0].redes, vec!["instagram".to_string()]);
        assert_eq!(fila[0].pasta_do_drive_id.as_deref(), Some("pasta-a"));
        assert!(fila[0].e_video);
        assert_eq!(fila[0].briefing, None);

        // Sem detalhe: usa o estado da lista; nota só aparece com alterações pedidas.
        assert_eq!(fila[1].estado, EstadoNoEditor::EmEdicao);
        assert_eq!(fila[1].nota, None);
        assert!(!fila[1].e_video);
        assert_eq!(fila[1].pasta_do_drive_id, None);
    }

    #[test]
    fn marca_pelas_contas() {
        let mut fila = juntar(
            vec![peca("a", "draft", "reels"), peca("b", "draft", "reels"), peca("c", "draft", "reels")],
            vec![DetalheDaPeca { id: "c".into(), marca: Some("academy".into()), ..Default::default() }],
            vec![],
            vec![],
            &[],
        );
        fila[0].contas = vec!["hn_pt".into(), "hn_tiktok".into()];
        fila[1].contas = vec!["hn_pt".into(), "academy_group".into()];
        let contas = vec![
            ContaDaMarca { codigo: "hn_pt".into(), marca: Some("hit_nails".into()) },
            ContaDaMarca { codigo: "hn_tiktok".into(), marca: Some("hit_nails".into()) },
            ContaDaMarca { codigo: "academy_group".into(), marca: Some("academy".into()) },
        ];
        resolver_marcas(&mut fila, &contas);
        assert_eq!(fila[0].marca.as_deref(), Some("hit_nails"));
        assert_eq!(fila[0].marca_de_onde.as_deref(), Some("contas"));
        assert_eq!(fila[1].marca, None);
        assert_eq!(fila[1].marcas_possiveis, vec!["academy".to_string(), "hit_nails".to_string()]);
        // A marca gravada na peça ganha sempre.
        assert_eq!(fila[2].marca.as_deref(), Some("academy"));
        assert_eq!(fila[2].marca_de_onde.as_deref(), Some("peca"));
        assert_eq!(codigos_seguros(&["hn_pt".into(), "x),y".into(), "hn_pt".into()]), "hn_pt");
    }

    #[test]
    fn ids_sem_caracteres_estranhos() {
        assert_eq!(
            lista_de_ids(&["0a-1b".into(), "x),y".into(), "ff".into()]),
            "0a-1b,ff"
        );
    }
}
