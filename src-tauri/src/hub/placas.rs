//! O que o Vetor lê do Hub: a lista das marcas e os pedidos de placa de prémio. Só leitura.
//!
//! Os pedidos lêem-se em `grafica_pedidos` com a tarefa de cada um, com as regras do Hub: vê o pedido quem vê a tarefa.
//! Não se usa `placas_o_estado()`: só responde a quem gere parceiros, e quem desenha a placa pode não gerir. O parceiro e
//! o escalão tiram-se da descrição, que é a `placa_pedir()` do Hub que a escreve; se um dia mudar de forma, ficam vazios
//! e a pessoa escreve-os: nunca se adivinham.

use serde::{Deserialize, Serialize};

use super::cliente::ClienteDoHub;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct MarcaNaLista {
    pub codigo: String,
    pub nome: String,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct PedidoDePlaca {
    pub id: String,
    pub titulo: String,
    pub parceiro: Option<String>,
    pub escalao: Option<String>,
    pub ano: Option<i64>,
    pub prazo: Option<String>,
    pub feito: bool,
}

#[derive(Deserialize)]
struct Linha {
    id: String,
    dados: Option<serde_json::Value>,
    tarefa: Option<Tarefa>,
}

#[derive(Deserialize)]
struct Tarefa {
    name: String,
    description: Option<String>,
    status: Option<String>,
    due_date: Option<String>,
}

fn entre<'a>(texto: &'a str, antes: &str, depois: &str) -> Option<&'a str> {
    let resto = &texto[texto.find(antes)? + antes.len()..];
    let dentro = resto[..resto.find(depois).unwrap_or(resto.len())].trim();
    (!dentro.is_empty() && !dentro.contains('\n')).then_some(dentro)
}

fn pedido(l: Linha) -> Option<PedidoDePlaca> {
    let t = l.tarefa?;
    let d = t.description.unwrap_or_default();
    Some(PedidoDePlaca {
        id: l.id,
        parceiro: entre(&d, "Parceiro: ", "\n").map(Into::into),
        escalao: entre(&d, "Placa de prémio do escalão ", " (a partir de").map(Into::into),
        ano: l.dados.and_then(|x| x["ano"].as_i64()),
        prazo: t.due_date,
        feito: matches!(t.status.as_deref(), Some("completed" | "cancelled")),
        titulo: t.name,
    })
}

pub async fn listar_marcas(hub: &ClienteDoHub) -> Result<Vec<MarcaNaLista>, String> {
    hub.ler_tabela("marketing_marcas?select=codigo,nome&activa=is.true&order=ordem.asc.nullslast").await
}

pub async fn listar_placas(hub: &ClienteDoHub) -> Result<Vec<PedidoDePlaca>, String> {
    let linhas: Vec<Linha> = hub
        .ler_tabela("grafica_pedidos?select=id,dados,tarefa:personal_tasks(name,description,status,due_date)&tipo=eq.placa&order=pedido_em.desc&limit=50")
        .await?;
    Ok(linhas.into_iter().filter_map(pedido).collect())
}

#[cfg(test)]
mod testes {
    use super::*;

    fn linha(descricao: &str) -> Linha {
        serde_json::from_value(serde_json::json!({
            "id": "1", "dados": {"ano": 2026},
            "tarefa": {"name": "Placa Ouro — Loja Exemplo", "description": descricao, "status": "completed", "due_date": "2026-12-30"}
        }))
        .unwrap()
    }

    #[test]
    fn tira_o_parceiro_e_o_escalao_da_descricao_do_hub() {
        let p = pedido(linha("Placa de prémio do escalão Ouro 50K (a partir de 50.000,00 €).\nParceiro: Loja Exemplo\nComprou este ano: 1,00 €")).unwrap();
        assert_eq!((p.parceiro.as_deref(), p.escalao.as_deref(), p.ano, p.feito), (Some("Loja Exemplo"), Some("Ouro 50K"), Some(2026), true));
    }

    #[test]
    fn descricao_de_outra_forma_fica_por_preencher() {
        let p = pedido(linha("Escrita à mão")).unwrap();
        assert_eq!((p.parceiro, p.escalao), (None, None));
        assert!(pedido(serde_json::from_value(serde_json::json!({"id": "1", "dados": null, "tarefa": null})).unwrap()).is_none());
    }
}
