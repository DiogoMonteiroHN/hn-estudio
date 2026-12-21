//! O Claude trabalha em cima da TRANSCRIÇÃO (nunca do áudio — a API do Claude não recebe som). Decisão do Diogo,
//! 21/12/2026. Por cada bruto, numa só chamada com saída estruturada:
//! 1. marca takes repetidos/falhados e propõe o que cortar (o Davi aceita ou recusa — o agente sugere);
//! 2. corrige a ortografia em português de Portugal e os nomes dos produtos, SEM mexer nos tempos;
//! 3. parte o texto em legendas curtas.
//! O Claude só devolve ÍNDICES de palavras; os tempos vêm sempre do Scribe. Índices inválidos são deitados fora.
//!
//! SDK oficial `anthropic` (Rust), modelo `claude-opus-5-5`, `output_config.format` pelo `parse()`, fallback do lado
//! do servidor (`fallbacks: "default"`) e recusa tratada: sem resposta utilizável, o editor volta às regras locais.

use anthropic::types::beta::messages::{
    BetaEffortLevel, BetaFallbacksParam, BetaMessageParam, BetaOutputConfig, MessageCreateParams,
};
use serde::Deserialize;

use crate::projecto::{EstadoSugestao, Palavra, Sugestao, TipoSugestao};

pub const MODELO: &str = "claude-opus-5-5";

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct Resposta {
    /// Trechos a cortar por serem tentativas falhadas ou repetidas (fica a melhor, normalmente a última).
    pub takes: Vec<TakeProposto>,
    /// Correcções de ortografia ou de nomes de produtos, palavra a palavra.
    pub correccoes: Vec<Correccao>,
    /// Índice da primeira palavra de cada legenda, por ordem.
    pub inicios_de_legenda: Vec<u32>,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct TakeProposto {
    /// Índice da primeira palavra a cortar.
    pub primeira: u32,
    /// Índice da última palavra a cortar (inclusive).
    pub ultima: u32,
    /// Porquê, numa frase curta em português de Portugal, para o editor ler.
    pub motivo: String,
}

#[derive(Debug, Deserialize, schemars::JsonSchema)]
pub struct Correccao {
    pub palavra: u32,
    /// O texto certo dessa palavra (uma só palavra, com a pontuação que tinha).
    pub texto: String,
}

const SISTEMA: &str = "És o assistente de montagem do HN Estúdio, o editor de vídeo dos criativos da marca de unhas \
Hit Nails (Portugal). Recebes a transcrição de UM ficheiro filmado, palavra a palavra, no formato `índice|segundos|palavra`, \
com marcas [pausa X s] onde houve silêncio. A pessoa fala para a câmara e muitas vezes repete uma frase até lhe sair bem.\n\
\n\
Devolve três coisas:\n\
1. `takes`: cada tentativa falhada ou repetida que deve sair, como intervalo de índices [primeira, ultima], quando a mesma \
ideia volta a ser dita logo a seguir. Fica a ÚLTIMA tentativa COMPLETA de cada frase; uma tentativa incompleta depois dela também sai. Inclui falsos \
começos («o erro que... o erro que estraga»). Não proponhas cortar frases que só se parecem: só repetições da mesma ideia. \
O `motivo` diz o que se repete, em português de Portugal, numa frase curta.\n\
2. `correccoes`: só palavras mal escritas ou nomes de produtos mal transcritos, em português de Portugal (ex.: «ação» \
mantém-se, «facto» e não «fato», «telemóvel»). Nunca juntes nem partas palavras: uma correcção é sempre uma palavra.\n\
3. `inicios_de_legenda`: o índice da primeira palavra de cada legenda, para legendas curtas de 2 a 5 palavras que se \
leiam de uma vez num Reel; nunca a meio de um nome. Ignora as palavras que propuseste cortar.\n\
\n\
Usa só índices que existem. Se não houver nada a corrigir ou a cortar, devolve listas vazias.";

/// Texto que o Claude lê: `índice|segundos|palavra`, com as pausas marcadas.
pub fn texto_para_o_claude(palavras: &[Palavra]) -> String {
    let mut s = String::new();
    let mut fim_anterior: Option<i64> = None;
    for (i, w) in palavras.iter().enumerate() {
        if let Some(f) = fim_anterior {
            let pausa = w.inicio_ms - f;
            if pausa >= 500 {
                s.push_str(&format!("[pausa {:.1} s]\n", pausa as f64 / 1000.0));
            }
        }
        s.push_str(&format!("{i}|{:.2}|{}\n", w.inicio_ms as f64 / 1000.0, w.texto));
        fim_anterior = Some(w.fim_ms);
    }
    s
}

/// O que a resposta muda, já validado contra as palavras (índices fora do sítio ficam de fora).
#[derive(Debug, Default)]
pub struct Aplicado {
    pub sugestoes: Vec<Sugestao>,
    pub palavras_corrigidas: Vec<Palavra>,
    /// Tempos (no bruto) das palavras que começam uma legenda.
    pub inicios_de_legenda_ms: Vec<i64>,
    pub correccoes: usize,
    pub alteracoes: Vec<crate::projecto::Alteracao>,
}

/// Converte a resposta em sugestões e correcções. Cortar as palavras [a, b] = do início de `a` (menos `margem`) até
/// ao início da palavra a seguir a `b` (menos `margem`); se `b` for a última, até ao fim dela mais `margem`.
pub fn aplicar(bruto_id: &str, palavras: &[Palavra], r: &Resposta, margem_ms: i64) -> Aplicado {
    let n = palavras.len();
    let mut out = Aplicado { palavras_corrigidas: palavras.to_vec(), ..Default::default() };
    for c in &r.correccoes {
        let i = c.palavra as usize;
        let novo = c.texto.trim();
        if i < n && !novo.is_empty() && !novo.contains(char::is_whitespace) && novo != palavras[i].texto {
            out.palavras_corrigidas[i].texto = novo.to_string(); // os tempos ficam os do Scribe
            out.correccoes += 1;
            out.alteracoes.push(crate::projecto::Alteracao {
                inicio_ms: palavras[i].inicio_ms,
                antes: palavras[i].texto.clone(),
                depois: novo.to_string(),
            });
        }
    }
    let mut takes: Vec<&TakeProposto> = r.takes.iter().filter(|t| t.primeira <= t.ultima && (t.ultima as usize) < n).collect();
    takes.sort_by_key(|t| t.primeira);
    let mut ate = 0usize; // sem sobreposições
    for t in takes {
        let (a, b) = (t.primeira as usize, t.ultima as usize);
        if a < ate {
            continue;
        }
        ate = b + 1;
        let inicio = (palavras[a].inicio_ms - margem_ms).max(0);
        let fim = if b + 1 < n { palavras[b + 1].inicio_ms - margem_ms } else { palavras[b].fim_ms + margem_ms };
        if fim <= inicio {
            continue;
        }
        out.sugestoes.push(Sugestao {
            id: crate::projecto::novo_id(),
            tipo: TipoSugestao::TakeRepetido,
            bruto_id: bruto_id.to_string(),
            inicio_ms: inicio,
            fim_ms: fim,
            motivo: format!("{} (Claude)", t.motivo.trim()),
            estado: EstadoSugestao::Pendente,
        });
    }
    let mut inicios: Vec<u32> = r.inicios_de_legenda.iter().copied().filter(|&i| (i as usize) < n).collect();
    inicios.sort_unstable();
    inicios.dedup();
    out.inicios_de_legenda_ms = inicios.into_iter().map(|i| palavras[i as usize].inicio_ms).collect();
    out
}

/// Pede ao Claude a análise de um bruto. `Err` com uma frase para o ecrã quando não há resposta utilizável
/// (recusa, corte, sem rede, chave errada); o chamador volta então às regras locais.
pub async fn analisar(chave: &str, nome_bruto: &str, palavras: &[Palavra]) -> Result<Resposta, String> {
    if palavras.is_empty() {
        return Ok(Resposta { takes: vec![], correccoes: vec![], inicios_de_legenda: vec![] });
    }
    let cliente = anthropic::Client::new(chave.to_string()).map_err(|e| format!("não consegui preparar o Claude: {e}"))?;
    let pedido = format!("Ficheiro: {nome_bruto}\n\n{}", texto_para_o_claude(palavras));
    let params = MessageCreateParams::new(MODELO, [BetaMessageParam::user(pedido)], 16000)
        .system(SISTEMA)
        .output_config(BetaOutputConfig::new().effort(BetaEffortLevel::Medium))
        .add_beta("server-side-fallback-2026-07-01")
        .fallbacks(BetaFallbacksParam::Default);
    let resposta = cliente.beta().messages().parse::<Resposta>(params).await.map_err(|e| match e {
        anthropic::CallError::Api(e) if e.kind() == anthropic::ApiErrorKind::Authentication => {
            "a Anthropic recusou a chave: confirma-a nas definições do Corte".to_string()
        }
        anthropic::CallError::Api(e) if e.kind() == anthropic::ApiErrorKind::RateLimit => {
            "a Anthropic pede para esperar (limite de pedidos): tenta daqui a pouco".to_string()
        }
        outro => format!("não consegui falar com o Claude: {outro}"),
    })?;
    resposta.parsed_output.map_err(|e| match e {
        anthropic::types::beta::messages::BetaOutputError::Refusal(_) => {
            "o Claude recusou analisar este bruto; ficam as sugestões automáticas".to_string()
        }
        outro => format!("o Claude não deu uma resposta completa ({outro}); ficam as sugestões automáticas"),
    })
}

#[cfg(test)]
mod testes {
    use super::*;

    fn w(t: &str, i: i64) -> Palavra {
        Palavra { texto: t.into(), inicio_ms: i, fim_ms: i + 300, confianca: None }
    }

    #[test]
    fn texto_marca_pausas() {
        let s = texto_para_o_claude(&[w("olá", 0), w("Davi", 1500)]);
        assert_eq!(s, "0|0.00|olá\n[pausa 1.2 s]\n1|1.50|Davi\n");
    }

    #[test]
    fn aplica_takes_correccoes_e_legendas_sem_mexer_nos_tempos() {
        let p = vec![w("o", 0), w("erro", 400), w("o", 1500), w("erro", 1900), w("qe", 2300), w("estraga", 2700)];
        let r = Resposta {
            takes: vec![
                TakeProposto { primeira: 0, ultima: 1, motivo: "«o erro» repete-se".into() },
                TakeProposto { primeira: 1, ultima: 3, motivo: "sobreposto".into() }, // ignorado
                TakeProposto { primeira: 4, ultima: 99, motivo: "fora".into() },     // ignorado
            ],
            correccoes: vec![
                Correccao { palavra: 4, texto: "que".into() },
                Correccao { palavra: 5, texto: "duas palavras".into() }, // ignorada
                Correccao { palavra: 50, texto: "x".into() },             // ignorada
            ],
            inicios_de_legenda: vec![2, 99, 4, 2],
        };
        let a = aplicar("b", &p, &r, 50);
        assert_eq!(a.sugestoes.len(), 1);
        assert_eq!((a.sugestoes[0].inicio_ms, a.sugestoes[0].fim_ms), (0, 1450));
        assert!(a.sugestoes[0].motivo.ends_with("(Claude)"));
        assert_eq!(a.correccoes, 1);
        assert_eq!(a.palavras_corrigidas[4].texto, "que");
        assert_eq!(a.palavras_corrigidas[4].inicio_ms, 2300);
        assert_eq!(a.inicios_de_legenda_ms, vec![1500, 2300]);
    }
}
