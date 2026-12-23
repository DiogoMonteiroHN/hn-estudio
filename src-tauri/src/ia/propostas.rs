//! Versões do mesmo material com intenções diferentes («rápida», «emotiva», «explicada»), num só pedido e sem voltar a ver os
//! brutos. As intenções de cada objectivo estão na ficha. O computador confirma que são mesmo diferentes: duas iguais com nomes
//! diferentes não são uma escolha.

use std::collections::BTreeSet;

use anthropic::types::beta::messages::{BetaEffortLevel, BetaFallbacksParam, BetaMessageParam, BetaOutputConfig, MessageCreateParams};
use serde::{Deserialize, Serialize};

use super::custo::Gasto;
use super::montar::{self, curto, em_comum, Montagem, Pedaco};
use super::{aprender, objectivo};
use crate::corte::sugerir::{self, Afinacao};
use crate::projecto::ia::{Proposta, TrechoDoBruto};
use crate::projecto::{novo_id, Objectivo, Projecto, TipoFaixa};

/// Com mais pedaços do que isto, três respostas não cabem num pedido.
const PEDACOS_NO_MAXIMO: usize = 250;
/// Duas versões com pelo menos isto em comum, e o mesmo começo, são a mesma.
const IGUAIS: f64 = 0.9;

#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
pub struct Resposta {
    pub versoes: Vec<VersaoPedida>,
    /// Se vieram menos do que as pedidas: porquê, numa frase para o Davi. Senão, vazio.
    pub porque_menos: String,
}

#[derive(Debug, Clone, Deserialize, schemars::JsonSchema)]
pub struct VersaoPedida {
    /// O nome da intenção, tal como foi pedida.
    pub nome: String,
    /// O que esta versão tem que as outras não têm, numa frase para o Davi.
    pub ideia: String,
    pub montagem: Montagem,
}

#[derive(Debug, Serialize)]
pub struct Feitas {
    pub propostas: Vec<Proposta>,
    pub nota: String,
}

pub fn chega(v: &[Pedaco]) -> Result<(), String> {
    match v.len() {
        0 => Err("Ainda não há nada para montar: faz antes o primeiro corte, para os brutos serem ouvidos.".into()),
        1 | 2 => Err("Há material a menos para versões diferentes: só dá uma montagem.".into()),
        n if n > PEDACOS_NO_MAXIMO => Err("O material é comprido demais para pedir versões de uma vez.".into()),
        _ => Ok(()),
    }
}

pub fn instrucoes(o: &Objectivo) -> String {
    let f = objectivo::ficha(&o.codigo);
    let quais: Vec<String> = f.versoes.iter().map(|v| format!("- {}: {}.", v.nome, v.como)).collect();
    let parte = format!(
        "{}\n\nDesta vez fazes {} montagens do MESMO material, cada uma completa e com a sua intenção:\n{}\n\
Têm de se notar diferentes a quem as vê seguidas: outros pedaços, outro começo, outro ritmo ou outra duração, e não a mesma com um \
pedaço a menos. A intenção de cada versão vale mais do que a regra do objectivo sobre o que se tira e sobre a duração, mas nunca muda \
o sentido do que se diz, nem a ordem quando o objectivo a fixa. Se o material não dá para todas, faz só as que dão e diz porquê em \
`porque_menos`. Em `ideia`, diz o que essa versão tem de seu, sem elogios.",
        f.montar,
        f.versoes.len(),
        quais.join("\n")
    );
    objectivo::instrucoes(montar::SISTEMA, o, &parte)
}

pub async fn pedir(cliente: &anthropic::Client, o: &Objectivo, texto: String) -> Result<(Result<Resposta, String>, Gasto), String> {
    let params = MessageCreateParams::new(crate::corte::claude::MODELO, [BetaMessageParam::user(texto)], 16000)
        .system(instrucoes(o))
        .output_config(BetaOutputConfig::new().effort(BetaEffortLevel::Medium))
        .add_beta("server-side-fallback-2026-07-01")
        .fallbacks(BetaFallbacksParam::Default);
    let espera = crate::corte::pesado::espera("A IA a propor");
    let r = cliente.beta().messages().parse::<Resposta>(params).await.map_err(super::ligacao::frase)?;
    drop(espera);
    let mut gasto = Gasto::default();
    gasto.juntar(r.message.model.as_ref(), &r.message.usage);
    let resposta = r.parsed_output.map_err(|e| match e {
        anthropic::types::beta::messages::BetaOutputError::Refusal(_) => "a IA recusou montar este vídeo".to_string(),
        e => format!("a resposta da IA veio estragada ({e})"),
    });
    Ok((resposta, gasto))
}

fn iguais(a: &Proposta, b: &Proposta) -> bool {
    let comum: i64 = a
        .clips
        .iter()
        .flat_map(|x| b.clips.iter().filter(move |y| x.bruto_id == y.bruto_id).map(move |y| em_comum((x.inicio_ms, x.fim_ms), (y.inicio_ms, y.fim_ms))))
        .sum();
    let comeco = |p: &Proposta| p.clips.first().map(|c| (c.bruto_id.clone(), c.inicio_ms / 1000));
    comum as f64 >= IGUAIS * a.duracao_ms.max(b.duracao_ms) as f64 && comeco(a) == comeco(b)
}

/// Faz as montagens pedidas, já validadas como qualquer outra. `p` e `v` são os que se mandaram.
pub fn fazer(p: &Projecto, v: &[Pedaco], r: Resposta, regras: &BTreeSet<String>, a: &Afinacao) -> Result<Feitas, String> {
    let ficha = objectivo::do_projecto(p);
    let mut feitas: Vec<Proposta> = Vec::new();
    let mut repetidas = 0;
    let mut falta_filmar = None;
    for (k, x) in r.versoes.into_iter().take(ficha.versoes.len()).enumerate() {
        let mut m = x.montagem;
        aprender::antes(&mut m, v, regras);
        montar::pela_melhor_imagem(v, &mut m);
        let pedida = ficha.versoes.iter().find(|y| y.nome.eq_ignore_ascii_case(x.nome.trim())).unwrap_or(&ficha.versoes[k]);
        if pedida.anuncio {
            falta_filmar = super::publicidade::acertar(p, v, &mut m, regras);
        }
        // Aqui não se pergunta frase a frase: o Davi compara as versões e vê o que cada uma deixou por dizer (`fala_fora`).
        let Ok(mut montado) = montar::aplicar_com(p, v, &m, true, false) else { continue };
        aprender::depois(p, &mut montado, regras, a);
        let mut q = p.clone();
        q.corte.sugestoes = montado.sugestoes.clone();
        q.ia.decisoes = montado.decisoes.clone();
        let clips: Vec<TrechoDoBruto> = sugerir::montar_linha_do_tempo(&q, a)
            .faixas
            .iter()
            .filter(|f| f.tipo == TipoFaixa::Video)
            .flat_map(|f| &f.clips)
            .map(|c| TrechoDoBruto { bruto_id: c.bruto_id.clone(), inicio_ms: c.entrada_ms, fim_ms: c.saida_ms })
            .collect();
        if clips.is_empty() {
            continue;
        }
        let ficou = |x: &Pedaco| {
            let t: i64 = clips.iter().filter(|c| c.bruto_id == x.bruto_id).map(|c| em_comum((c.inicio_ms, c.fim_ms), (x.inicio_ms, x.fim_ms))).sum();
            t * 2 >= x.dura()
        };
        let nome = curto(x.nome.trim(), 40);
        let nova = Proposta {
            id: novo_id(),
            nome: if nome.is_empty() { ficha.versoes[feitas.len()].nome.clone() } else { nome },
            ideia: curto(x.ideia.trim(), 180),
            duracao_ms: clips.iter().map(|c| c.fim_ms - c.inicio_ms).sum(),
            fala_fora: v.iter().filter(|x| !x.ouve.is_empty() && !ficou(x)).map(|x| x.ouve.clone()).collect(),
            clips,
            sugestoes: montado.sugestoes,
            decisoes: montado.decisoes,
            capitulos: montado.capitulos,
            frases: montado.frases,
        };
        if feitas.iter().any(|f| iguais(f, &nova)) {
            repetidas += 1;
        } else {
            feitas.push(nova);
        }
    }
    if feitas.is_empty() {
        return Err("a IA não conseguiu fazer nenhuma versão com este material".into());
    }
    let porque = curto(r.porque_menos.trim(), 200);
    let nota = match (feitas.len() < ficha.versoes.len(), porque.is_empty(), repetidas) {
        (false, ..) => String::new(),
        (true, false, _) => porque,
        (true, true, 0) => "O material não deu para mais versões diferentes.".into(),
        (true, true, _) => "As outras saíam quase iguais, por isso não as mostro.".into(),
    };
    let nota = [nota, falta_filmar.unwrap_or_default()].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" ");
    Ok(Feitas { propostas: feitas, nota })
}

#[cfg(test)]
mod testes {
    use super::super::montar::testes::{com, exemplo, montado};
    use super::*;
    use crate::projecto::EstadoSugestao;

    fn base(codigo: &str) -> (Projecto, Vec<Pedaco>, Afinacao) {
        let mut p = exemplo();
        p.objectivo.codigo = codigo.into();
        let a = objectivo::afinacao(&p);
        let p = montar::sem_o_que_a_ia_pode_refazer(&p, &a);
        let v = montar::pedacos(&p, &a);
        (p, v, a)
    }
    fn versao(nome: &str, ordem: &[u32]) -> VersaoPedida {
        VersaoPedida { nome: nome.into(), ideia: "x".into(), montagem: Montagem { ordem: ordem.to_vec(), ..Default::default() } }
    }
    fn faz(b: &(Projecto, Vec<Pedaco>, Afinacao), versoes: Vec<VersaoPedida>, porque: &str) -> Feitas {
        fazer(&b.0, &b.1, Resposta { versoes, porque_menos: porque.into() }, &BTreeSet::new(), &b.2).unwrap()
    }

    #[test]
    fn as_versoes_sao_diferentes_e_cada_uma_da_o_video_que_mostra() {
        let b = base("tecnica");
        let resultado = b.1.iter().position(|x| x.bruto_id == "b").unwrap() as u32 + 1;
        let f = faz(&b, vec![versao("Rápida", &[resultado, 2]), versao("Passo a passo", &[1, 2, 3, 4]), versao("Só as mãos", &[1, 2, 3, 4])], "");
        assert_eq!(f.propostas.iter().map(|x| x.nome.as_str()).collect::<Vec<_>>(), ["Rápida", "Passo a passo"], "a terceira era a segunda com outro nome");
        assert!(f.nota.contains("quase iguais"));
        for x in &f.propostas {
            let mut q = com(&b.0, montar::Montado { sugestoes: x.sugestoes.clone(), decisoes: x.decisoes.clone(), avisos: vec![], capitulos: vec![], frases: vec![] });
            assert_eq!(montado(&q), x.clips.iter().map(|c| (c.bruto_id.clone(), c.inicio_ms, c.fim_ms)).collect::<Vec<_>>());
            assert!(x.sugestoes.iter().all(|s| s.estado != EstadoSugestao::Pendente || x.decisoes.iter().any(|d| d.estado == "pergunta" && d.sugestao_ids.contains(&s.id))));
            q.ia.propostas = f.propostas.clone();
            crate::projecto::validar(&q).unwrap();
        }
        assert_eq!(f.propostas[0].clips[0].bruto_id, "b");
        assert!(f.propostas[0].fala_fora.iter().any(|t| t.starts_with("hoje vamos")) && f.propostas[1].fala_fora.is_empty());
    }

    #[test]
    fn numa_aula_nenhuma_versao_troca_a_ordem_e_num_testemunho_ve_se_o_que_ficou_por_dizer() {
        let b = base("aula");
        let f = faz(&b, vec![versao("Completa", &[4, 3, 2, 1]), versao("Excerto", &[2])], "Só dá duas.");
        assert!(f.propostas.iter().all(|x| x.clips.windows(2).all(|c| c[0].bruto_id != c[1].bruto_id || c[0].inicio_ms < c[1].inicio_ms)));
        assert_eq!(f.nota, "Só dá duas.");
        let b = base("testemunho");
        let f = faz(&b, vec![versao("Essencial", &[2]), versao("Completa", &[1, 2, 3, 4])], "");
        assert_eq!(f.propostas.len(), 2);
        assert_eq!(f.propostas[0].fala_fora.len(), 2, "{:?}", f.propostas[0].fala_fora);
        assert!(f.propostas[0].decisoes.iter().all(|d| !d.titulo.starts_with("A IA tirava")));
    }

    #[test]
    fn material_a_mais_ou_a_menos_diz_se_antes_de_pagar() {
        let (_, v, _) = base("tecnica");
        assert!(chega(&v).is_ok() && chega(&v[..2]).is_err() && chega(&[]).is_err());
        assert!(chega(&vec![v[0].clone(); PEDACOS_NO_MAXIMO + 1]).is_err());
        let o = |c: &str| instrucoes(&Objectivo { codigo: c.into(), ..Default::default() });
        assert!(o("aula").contains("- Excerto: um só assunto") && o("aviso").contains("fazes 2 montagens") && o("humor").contains("pausa antes da piada"));
    }
}
