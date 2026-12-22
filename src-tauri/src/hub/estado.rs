//! O estado da peça, entre o editor e o Hub.
//!
//! 🔴 O editor não inventa estados nem refaz a aprovação (regra do Diogo, 21/12/2026). Usa o
//! que o Hub já tem:
//! - **«em edição»** = o cronómetro da peça (`marketing_creative_time_entries`) aberto, o mesmo
//!   que o botão ▶ do Hub abre (`useCreativeTimer.iniciar`). O Hub mostra-o no cartão e conta
//!   o tempo de edição sozinho — é a ideia 8 do plano, sem nada novo;
//! - **«para aprovar»** = `marketing_entregar_a_minha_peca` (a única passagem que quem faz pode
//!   fazer; só a peça em nome de quem entrega, só de «por fazer» ou «alterações pedidas»);
//! - **«aprovado» / «alterações pedidas»** e a nota = lidos da peça; quem aprova continua a
//!   fazê-lo no Hub, como hoje.

use chrono::{DateTime, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};

use super::cliente::ClienteDoHub;
use super::fila::{cronometros_abertos, EstadoNoEditor, NotaDaPeca};

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct EstadoDaPeca {
    pub peca_id: String,
    pub estado_no_hub: String,
    pub estado: EstadoNoEditor,
    pub nota: Option<String>,
    pub nota_em: Option<String>,
    pub em_edicao_desde: Option<String>,
}

#[derive(Deserialize)]
struct LinhaDoEstado {
    status: Option<String>,
}

#[derive(Deserialize)]
struct LinhaDoCronometro {
    #[allow(dead_code)]
    id: String,
}

/// Segundos entre o início do cronómetro e `fim` (nunca negativo).
pub fn duracao(inicio: &str, fim: DateTime<Utc>) -> Result<i64, String> {
    let i = DateTime::parse_from_rfc3339(inicio)
        .map_err(|e| format!("Hora do cronómetro ilegível ({inicio}): {e}"))?;
    Ok((fim - i.with_timezone(&Utc)).num_seconds().max(0))
}

pub fn instante(t: DateTime<Utc>) -> String {
    t.to_rfc3339_opts(SecondsFormat::Millis, true)
}

fn validar_id(peca_id: &str) -> Result<(), String> {
    if peca_id.len() == 36 && peca_id.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        Ok(())
    } else {
        Err("Identificador de peça inválido.".into())
    }
}

/// O estado da peça tal como o Hub o guarda (`draft`, `approved`…).
pub(super) async fn status_da_peca(hub: &ClienteDoHub, peca_id: &str) -> Result<String, String> {
    validar_id(peca_id)?;
    let linhas: Vec<LinhaDoEstado> = hub
        .ler_tabela(&format!("marketing_creatives?select=status&id=eq.{peca_id}"))
        .await?;
    Ok(linhas
        .into_iter()
        .next()
        .ok_or("A peça não existe no Hub ou a tua conta não a pode ver.")?
        .status
        .unwrap_or_default())
}

pub async fn ler_estado(hub: &ClienteDoHub, peca_id: &str) -> Result<EstadoDaPeca, String> {
    let s = hub.sessao_valida().await?;
    let status = status_da_peca(hub, peca_id).await?;
    let notas: Vec<NotaDaPeca> = hub
        .ler_tabela(&format!(
            "marketing_creative_comments?select=creative_id,body,created_at&creative_id=eq.{peca_id}&order=created_at.desc&limit=1"
        ))
        .await?;
    let abertos = cronometros_abertos(hub, &s.utilizador_id).await?;
    let aberto = abertos.iter().find(|c| c.creative_id == peca_id);
    let nota = notas.into_iter().next().filter(|_| status == "changes_requested");
    Ok(EstadoDaPeca {
        peca_id: peca_id.into(),
        estado: EstadoNoEditor::de(&status, aberto.is_some()),
        estado_no_hub: status,
        nota_em: nota.as_ref().map(|n| n.created_at.clone()),
        nota: nota.map(|n| n.body),
        em_edicao_desde: aberto.map(|c| c.started_at.clone()),
    })
}

/// Abre o cronómetro da peça (fica «em edição» no Hub). Se já estiver aberto, não faz nada.
pub async fn comecar_edicao(hub: &ClienteDoHub, peca_id: &str) -> Result<EstadoDaPeca, String> {
    validar_id(peca_id)?;
    let s = hub.sessao_valida().await?;
    let abertos = cronometros_abertos(hub, &s.utilizador_id).await?;
    if !abertos.iter().any(|c| c.creative_id == peca_id) {
        let _: Vec<LinhaDoCronometro> = hub
            .escrever(
                reqwest::Method::POST,
                "marketing_creative_time_entries?select=id",
                serde_json::json!({
                    "creative_id": peca_id,
                    "user_id": s.utilizador_id,
                    "started_at": instante(Utc::now()),
                }),
            )
            .await?;
    }
    ler_estado(hub, peca_id).await
}

/// Fecha o cronómetro da peça (como o «pausar» do Hub). Sem cronómetro aberto, não faz nada.
pub async fn parar_edicao(hub: &ClienteDoHub, peca_id: &str) -> Result<EstadoDaPeca, String> {
    validar_id(peca_id)?;
    let s = hub.sessao_valida().await?;
    let agora = Utc::now();
    for c in cronometros_abertos(hub, &s.utilizador_id)
        .await?
        .into_iter()
        .filter(|c| c.creative_id == peca_id)
    {
        let segundos = duracao(&c.started_at, agora)?;
        let _: Vec<LinhaDoCronometro> = hub
            .escrever(
                reqwest::Method::PATCH,
                &format!("marketing_creative_time_entries?id=eq.{}&select=id", c.id),
                serde_json::json!({ "ended_at": instante(agora), "duration_seconds": segundos }),
            )
            .await?;
    }
    ler_estado(hub, peca_id).await
}

/// Entrega a peça para aprovação: fecha o cronómetro e passa-a a «para aprovar» pela função
/// do Hub. A aprovação continua a ser feita no Hub.
pub async fn entregar(hub: &ClienteDoHub, peca_id: &str) -> Result<EstadoDaPeca, String> {
    parar_edicao(hub, peca_id).await?;
    let _: serde_json::Value = hub
        .chamar(
            "marketing_entregar_a_minha_peca",
            serde_json::json!({ "p_peca": peca_id }),
        )
        .await?;
    ler_estado(hub, peca_id).await
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn duracao_do_cronometro() {
        let fim = DateTime::parse_from_rfc3339("2026-12-21T15:10:00Z").unwrap().with_timezone(&Utc);
        assert_eq!(duracao("2026-12-21T15:04:44.678+00:00", fim).unwrap(), 315);
        assert_eq!(duracao("2026-12-21T16:00:00+01:00", fim).unwrap(), 600);
        assert_eq!(duracao("2026-12-21T15:20:00Z", fim).unwrap(), 0);
        assert!(duracao("ontem", fim).is_err());
    }

    #[test]
    fn instante_em_utc_com_milissegundos() {
        let t = DateTime::parse_from_rfc3339("2026-12-21T15:04:44.678Z").unwrap().with_timezone(&Utc);
        assert_eq!(instante(t), "2026-12-21T15:04:44.678Z");
    }

    #[test]
    fn ids_validos() {
        assert!(validar_id("912c5b94-0000-4000-8000-000000000000").is_ok());
        assert!(validar_id("912c5b94").is_err());
        assert!(validar_id("912c5b94-0000-4000-8000-00000000000)").is_err());
    }
}
