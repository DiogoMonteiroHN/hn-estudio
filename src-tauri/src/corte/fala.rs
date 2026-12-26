//! O que é fala numa transcrição. Os motores escrevem também etiquetas de som sem fala («[música de fundo]», «(risos)»),
//! e o whisper parte-as em palavras. É esta a única regra que as tira, para legendas, pausas, takes, Claude e música.
//!
//! Só sai o que está entre um parêntese aberto e o seu fecho. Um parêntese por fechar não apaga nada.

use crate::projecto::{Palavra, Projecto};

/// Uma etiqueta é curta. Um par que apanhe mais palavras do que isto é um parêntese perdido, com fala pelo meio.
const MAX_PALAVRAS: usize = 12;

/// Para cada texto: igual, sem a parte que era etiqueta, ou `None` se não sobra fala.
fn tirar(textos: &[&str]) -> Vec<Option<String>> {
    // Sinais por fechar (tipo, palavra, posição) e troços a tirar em cada palavra.
    let mut abertos: Vec<(char, usize, usize)> = Vec::new();
    let mut fora: Vec<Vec<(usize, usize)>> = vec![Vec::new(); textos.len()];
    for (i, t) in textos.iter().enumerate() {
        for (pos, c) in t.char_indices() {
            let par = match c {
                '[' | '(' => {
                    abertos.push((c, i, pos));
                    continue;
                }
                ']' => '[',
                ')' => '(',
                _ => continue,
            };
            // O par é o aberto mais próximo do mesmo tipo; os que ficaram abertos lá dentro saem com ele.
            let Some(n) = abertos.iter().rposition(|a| a.0 == par) else { continue };
            let (_, i0, pos0) = abertos[n];
            if i - i0 >= MAX_PALAVRAS {
                continue;
            }
            abertos.truncate(n);
            for (k, f) in fora.iter_mut().enumerate().take(i + 1).skip(i0) {
                f.push((if k == i0 { pos0 } else { 0 }, if k == i { pos + 1 } else { textos[k].len() }));
            }
        }
    }
    textos
        .iter()
        .zip(fora)
        .map(|(t, f)| {
            if f.is_empty() {
                return Some(t.to_string());
            }
            let resto: String = t.char_indices().filter(|(p, _)| !f.iter().any(|(a, b)| p >= a && p < b)).map(|(_, c)| c).collect();
            // Só o ponto que vinha a seguir à etiqueta não é uma palavra.
            resto.chars().any(char::is_alphanumeric).then(|| resto.trim().to_string())
        })
        .collect()
}

/// As palavras ditas, sem as etiquetas de som.
pub fn sem_etiquetas(palavras: Vec<Palavra>) -> Vec<Palavra> {
    let textos = tirar(&palavras.iter().map(|w| w.texto.as_str()).collect::<Vec<_>>());
    palavras.into_iter().zip(textos).filter_map(|(w, t)| t.map(|texto| Palavra { texto, ..w })).collect()
}

/// Limpa um projecto gravado antes desta regra: transcrições e blocos de legenda (a etiqueta pode atravessar blocos).
pub fn limpar_projecto(p: &mut Projecto) {
    for t in &mut p.corte.transcricoes {
        t.palavras = sem_etiquetas(std::mem::take(&mut t.palavras));
    }
    let textos: Vec<&str> = p.legendas.blocos.iter().flat_map(|b| b.palavras.iter().map(|w| w.texto.as_str())).collect();
    let mut limpos = tirar(&textos).into_iter();
    p.legendas.blocos.retain_mut(|b| {
        let antes = std::mem::take(&mut b.palavras);
        if antes.is_empty() {
            return true;
        }
        b.palavras = antes.iter().filter_map(|w| limpos.next()?.map(|texto| Palavra { texto, ..w.clone() })).collect();
        if b.palavras != antes {
            b.texto = b.palavras.iter().map(|w| w.texto.as_str()).collect::<Vec<_>>().join(" ");
        }
        !b.palavras.is_empty()
    });
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::corte::{legendas, sugerir};
    use crate::projecto::*;

    /// Uma palavra por espaço, 300 ms cada.
    fn ws(frase: &str) -> Vec<Palavra> {
        frase
            .split_whitespace()
            .enumerate()
            .map(|(i, t)| Palavra { texto: t.into(), inicio_ms: i as i64 * 300, fim_ms: i as i64 * 300 + 250, confianca: None })
            .collect()
    }
    fn fica(frase: &str) -> String {
        sem_etiquetas(ws(frase)).iter().map(|w| w.texto.as_str()).collect::<Vec<_>>().join(" ")
    }

    #[test]
    fn tira_etiquetas_de_uma_e_de_varias_palavras() {
        assert_eq!(fica("olá [Música] a todas"), "olá a todas");
        assert_eq!(fica("olá (risos) a todas"), "olá a todas");
        assert_eq!(fica("[música de fundo] olá a todas"), "olá a todas");
        assert_eq!(fica("olá (som de fundo) a [Som de futebol]. todas"), "olá a todas");
        assert_eq!(fica("[música (de fundo) alta] olá"), "olá");
        // Colada à fala, sai só a etiqueta.
        assert_eq!(fica("olá[Som de futebol] a (risos)todas"), "olá a todas");
    }

    #[test]
    fn parentese_por_fechar_nao_apaga_fala() {
        for f in ["olá [música a todas", "olá (a todas", "olá a) todas", "olá ] a [ todas", "olá (a todas]"] {
            assert_eq!(fica(f), f);
        }
        // O que ficou aberto não se casa com a etiqueta que vem depois.
        assert_eq!(fica("olá (a todas (risos) hoje"), "olá (a todas hoje");
        // Nem com um fecho perdido lá à frente, com fala pelo meio.
        let longe = format!("olá (a {} todas) fim", "fala ".repeat(15).trim());
        assert_eq!(fica(&longe), longe);
    }

    #[test]
    fn os_tempos_da_fala_nao_mudam() {
        let v = sem_etiquetas(ws("olá [música de fundo] todas"));
        assert_eq!(v.iter().map(|w| (w.inicio_ms, w.fim_ms)).collect::<Vec<_>>(), vec![(0, 250), (1200, 1450)]);
    }

    fn projecto(frase: &str) -> Projecto {
        let mut p = novo("x", None);
        p.brutos.push(Bruto {
            id: "b".into(), nome: "b".into(),
            original: Original { caminho: "b".into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
            comprimido: None, media: Media { duracao_ms: 6000, ..Default::default() }, claquete: None,
            ruido_da_sala: None,
        });
        p.corte.transcricoes.push(Transcricao { bruto_id: "b".into(), motor: "whisper".into(), feita_em: String::new(), lingua: None,
            palavras: ws(frase), silencios_ms: vec![], claude: None });
        p.linha_do_tempo = sugerir::montar_linha_do_tempo(&p, &sugerir::Afinacao::default());
        let v = legendas::palavras_na_linha_do_tempo(&p);
        p.legendas.blocos = legendas::blocos(&v, &p.legendas.estilo, &Default::default());
        p
    }

    #[test]
    fn projecto_ja_gravado_abre_sem_etiquetas() {
        let p = projecto("olá a todas as meninas [música de fundo muito alta] hoje");
        assert!(p.legendas.blocos.len() > 1);
        let p = de_json(&serde_json::to_string(&p).unwrap()).unwrap();
        let ditas = |v: Vec<Palavra>| v.into_iter().map(|w| w.texto).collect::<Vec<_>>().join(" ");
        assert_eq!(ditas(p.corte.transcricoes[0].palavras.clone()), "olá a todas as meninas hoje");
        assert_eq!(p.legendas.blocos.iter().map(|b| b.texto.as_str()).collect::<Vec<_>>().join(" ").to_lowercase(), "olá a todas as meninas hoje");
        assert_eq!(ditas(legendas::palavras_na_linha_do_tempo(&p)), "olá a todas as meninas hoje");
    }

    #[test]
    fn so_etiquetas_da_zero_legendas_e_o_plano_fica() {
        let p = de_json(&serde_json::to_string(&projecto("[Som de futebol] (música)")).unwrap()).unwrap();
        assert!(p.corte.transcricoes[0].palavras.is_empty() && p.legendas.blocos.is_empty());
        let v = legendas::palavras_na_linha_do_tempo(&p);
        let b = legendas::blocos(&v, &p.legendas.estilo, &Default::default());
        assert!(b.is_empty() && legendas::verificar(&v, &b).is_empty());
        assert!(sugerir::sugerir(&p, &sugerir::Afinacao::default()).is_empty());
        let l = sugerir::montar_linha_do_tempo(&p, &sugerir::Afinacao::default());
        assert_eq!(l.faixas[0].clips.iter().map(|c| c.saida_ms - c.entrada_ms).sum::<i64>(), 6000);
    }
}
