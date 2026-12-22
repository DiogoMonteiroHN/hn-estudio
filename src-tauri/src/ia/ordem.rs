//! Pôr os planos pela ordem que a IA escolheu (ou que o Davi lhe pediu). Os clips já vêm sem o que se tirou.

use crate::projecto::ia::TrechoDoBruto;
use crate::projecto::Clip;

/// Arruma os clips pela ordem dos trechos. Um clip que apanhe dois trechos parte-se; o que não está em trecho nenhum (um
/// corte que o Davi desfez depois) fica ao pé do que lhe está mais perto no mesmo bruto. Dois seguidos que no bruto são
/// seguidos voltam a ser um.
pub fn ordenar(clips: Vec<Clip>, ordem: &[TrechoDoBruto]) -> Vec<Clip> {
    if ordem.is_empty() {
        return clips;
    }
    let mut v: Vec<Clip> = Vec::new();
    let mut por_por: Vec<Clip> = clips;
    for t in ordem {
        let mut resto = Vec::new();
        for c in por_por {
            let (i, f) = (c.entrada_ms.max(t.inicio_ms), c.saida_ms.min(t.fim_ms));
            if c.bruto_id != t.bruto_id || f <= i {
                resto.push(c);
                continue;
            }
            if c.entrada_ms < i {
                resto.push(Clip { id: crate::projecto::novo_id(), saida_ms: i, ..c.clone() });
            }
            if c.saida_ms > f {
                resto.push(Clip { id: crate::projecto::novo_id(), entrada_ms: f, ..c.clone() });
            }
            v.push(Clip { entrada_ms: i, saida_ms: f, ..c });
        }
        por_por = resto;
    }
    for c in por_por {
        let depois_de = (0..v.len()).filter(|&i| v[i].bruto_id == c.bruto_id && v[i].saida_ms <= c.entrada_ms).max_by_key(|&i| v[i].saida_ms);
        let antes_de = (0..v.len()).filter(|&i| v[i].bruto_id == c.bruto_id && v[i].entrada_ms >= c.saida_ms).min_by_key(|&i| v[i].entrada_ms);
        let onde = depois_de.map(|i| i + 1).or(antes_de).unwrap_or(v.len());
        v.insert(onde, c);
    }
    let mut juntos: Vec<Clip> = Vec::with_capacity(v.len());
    for c in v {
        match juntos.last_mut() {
            Some(u) if u.bruto_id == c.bruto_id && u.saida_ms == c.entrada_ms && u.velocidade == c.velocidade => u.saida_ms = c.saida_ms,
            _ => juntos.push(c),
        }
    }
    let mut posicao = 0;
    for c in &mut juntos {
        c.posicao_ms = posicao;
        posicao += c.duracao_ms();
    }
    juntos
}

#[cfg(test)]
mod testes {
    use super::*;

    fn clip(b: &str, e: i64, s: i64) -> Clip {
        Clip { id: crate::projecto::novo_id(), bruto_id: b.into(), entrada_ms: e, saida_ms: s, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None }
    }
    fn t(b: &str, i: i64, f: i64) -> TrechoDoBruto {
        TrechoDoBruto { bruto_id: b.into(), inicio_ms: i, fim_ms: f }
    }
    fn ver(v: &[Clip]) -> Vec<(&str, i64, i64, i64)> {
        v.iter().map(|c| (c.bruto_id.as_str(), c.entrada_ms, c.saida_ms, c.posicao_ms)).collect()
    }

    #[test]
    fn comeca_pelo_resultado_partindo_o_clip() {
        let v = ordenar(vec![clip("a", 0, 10_000), clip("b", 0, 3000)], &[t("a", 8000, 10_000), t("b", 0, 3000), t("a", 0, 8000)]);
        assert_eq!(ver(&v), vec![("a", 8000, 10_000, 0), ("b", 0, 3000, 2000), ("a", 0, 8000, 5000)]);
        let ids: std::collections::HashSet<_> = v.iter().map(|c| &c.id).collect();
        assert_eq!(ids.len(), 3, "nenhum id repetido");
    }

    #[test]
    fn a_ordem_natural_nao_parte_nada_e_o_que_volta_fica_ao_pe() {
        assert_eq!(ver(&ordenar(vec![clip("a", 0, 9000)], &[t("a", 0, 4000), t("a", 4000, 9000)])), vec![("a", 0, 9000, 0)]);
        // 4–6 s tinha saído e o Davi repô-lo: volta para depois do que lhe vinha antes, não para o fim.
        let v = ordenar(vec![clip("a", 0, 9000), clip("b", 0, 1000)], &[t("a", 6000, 9000), t("a", 0, 4000), t("b", 0, 1000)]);
        assert_eq!(ver(&v), vec![("a", 6000, 9000, 0), ("a", 0, 6000, 3000), ("b", 0, 1000, 9000)]);
        // Um bruto que a ordem não conhece entra no fim.
        assert_eq!(ver(&ordenar(vec![clip("z", 0, 500), clip("a", 0, 500)], &[t("a", 0, 500)]))[1].0, "z");
    }
}
