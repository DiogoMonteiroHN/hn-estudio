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
use serde::{Deserialize, Serialize};

use super::bocados::{self, Guarda, Pago};

use crate::ia::{ligacao, objectivo};
use crate::projecto::{EstadoSugestao, Objectivo, Palavra, Sugestao, TipoSugestao};

pub const MODELO: &str = "claude-opus-5-5";

#[derive(Debug, Default, Serialize, Deserialize, schemars::JsonSchema)]
pub struct Resposta {
    /// Trechos a cortar por serem tentativas falhadas ou repetidas (fica a melhor, normalmente a última).
    pub takes: Vec<TakeProposto>,
    /// Correcções de ortografia ou de nomes de produtos, palavra a palavra.
    pub correccoes: Vec<Correccao>,
    /// Índice da primeira palavra de cada legenda, por ordem.
    pub inicios_de_legenda: Vec<u32>,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
pub struct TakeProposto {
    /// Índice da primeira palavra a cortar.
    pub primeira: u32,
    /// Índice da última palavra a cortar (inclusive).
    pub ultima: u32,
    /// Porquê, numa frase curta em português de Portugal, para o editor ler.
    pub motivo: String,
}

#[derive(Debug, Serialize, Deserialize, schemars::JsonSchema)]
pub struct Correccao {
    pub palavra: u32,
    /// O texto certo dessa palavra (uma só palavra, com a pontuação que tinha).
    pub texto: String,
}

const SISTEMA: &str = "És o assistente de montagem do HN Estúdio, o editor de vídeo dos vídeos da marca de unhas \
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
leiam de uma vez num telemóvel; nunca a meio de um nome. Ignora as palavras que propuseste cortar.\n\
\n\
Usa só índices que existem. Se não houver nada a corrigir ou a cortar, devolve listas vazias.";

/// Texto que o Claude lê: `índice|segundos|palavra`, com as pausas marcadas.
/// `primeira` é o índice da primeira palavra no bruto inteiro.
pub fn texto_para_o_claude(palavras: &[Palavra], primeira: usize) -> String {
    let mut s = String::new();
    let mut fim_anterior: Option<i64> = None;
    for (i, w) in palavras.iter().enumerate() {
        if let Some(f) = fim_anterior {
            let pausa = w.inicio_ms - f;
            if pausa >= 500 {
                s.push_str(&format!("[pausa {:.1} s]\n", pausa as f64 / 1000.0));
            }
        }
        s.push_str(&format!("{}|{:.2}|{}\n", primeira + i, w.inicio_ms as f64 / 1000.0, w.texto));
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

fn regras(o: &Objectivo) -> String {
    objectivo::instrucoes(SISTEMA, o, &objectivo::ficha(&o.codigo).corte)
}

/// Tudo o que muda uma leitura: o modelo, as regras por inteiro e as palavras. O nome do ficheiro também vai no pedido, mas nada nas regras
/// depende dele: o mesmo vídeo com outro nome lê-se igual.
fn trabalho(palavras: &[Palavra], o: &Objectivo) -> String {
    let regras = if objectivo::ficha(&o.codigo).por_partes { super::compacto::regras(o) } else { regras(o) };
    format!("lido {MODELO}\n{regras}\n{}", texto_para_o_claude(palavras, 0))
}

/// Onde fica a leitura deste texto com este objectivo (uma `Resposta`), para outra peça não a pagar outra vez.
pub fn leitura(raiz: &std::path::Path, palavras: &[Palavra], o: &Objectivo) -> Pago {
    Pago::novo(raiz, &trabalho(palavras, o))
}

/// O bruto inteiro. Se for comprido vai por partes, guardadas em `raiz` logo que chegam. O que já se leu igual não volta a ir à IA, a não ser
/// com `de_novo`. `andar`: quantas de quantas.
pub async fn analisar_tudo(cliente: &anthropic::Client, nome_bruto: &str, palavras: &[Palavra], o: &Objectivo, raiz: &std::path::Path, de_novo: bool, andar: impl Fn(usize, usize)) -> Result<Resposta, String> {
    let pago = leitura(raiz, palavras, o);
    if de_novo {
        // Já, e não só quando chegar a nova: se este pedido falhar, o seguinte recebia a leitura que se quis trocar.
        pago.esquecer();
    }
    if let Some(r) = pago.ler().filter(|_| !de_novo) {
        return Ok(r);
    }
    let guarda = Guarda::nova(raiz, &trabalho(palavras, o));
    let r = if objectivo::ficha(&o.codigo).por_partes {
        super::compacto::analisar(cliente, nome_bruto, palavras, o, &guarda, andar).await?
    } else {
        por_partes(cliente, nome_bruto, palavras, o, &guarda, andar).await?
    };
    pago.guardar(&r);
    guarda.acabou();
    Ok(r)
}

/// Cada parte lê também o fim da anterior, para se achar uma frase repetida que ficou dos dois lados.
async fn por_partes(cliente: &anthropic::Client, nome_bruto: &str, palavras: &[Palavra], o: &Objectivo, guarda: &Guarda, andar: impl Fn(usize, usize)) -> Result<Resposta, String> {
    let partes = bocados::do_texto(palavras, bocados::PALAVRAS_NO_MAXIMO);
    if partes.len() == 1 {
        return analisar(cliente, nome_bruto, palavras, 0, 0, o).await;
    }
    let mut tudo = Resposta::default();
    for (n, &(le, conta, fim)) in partes.iter().enumerate() {
        andar(n, partes.len());
        let r = guarda.parte(n, || analisar(cliente, nome_bruto, &palavras[le..fim], le, conta, o)).await
            .map_err(|e| if n > 0 { format!("{e} (li {n} de {} partes; ao pedir outra vez, continua daí)", partes.len()) } else { e })?;
        juntar(&mut tudo, r, conta, fim);
    }
    Ok(tudo)
}

/// Junta uma parte: conta o que é dela; uma repetição pode começar na anterior, desde que acabe nesta.
fn juntar(tudo: &mut Resposta, r: Resposta, conta: usize, fim: usize) {
    let dela = |i: u32| (conta..fim).contains(&(i as usize));
    tudo.takes.extend(r.takes.into_iter().filter(|t| dela(t.ultima)));
    tudo.correccoes.extend(r.correccoes.into_iter().filter(|c| dela(c.palavra)));
    tudo.inicios_de_legenda.extend(r.inicios_de_legenda.into_iter().filter(|&i| dela(i)));
}

/// Pede ao Claude a análise de um bruto, ou de uma parte dele: `palavras` começam no índice `primeira`, e até `conta` são
/// só contexto. `Err` com uma frase para o ecrã quando não há resposta utilizável
/// (recusa, corte, sem rede, chave errada); o chamador volta então às regras locais.
async fn analisar(cliente: &anthropic::Client, nome_bruto: &str, palavras: &[Palavra], primeira: usize, conta: usize, o: &Objectivo) -> Result<Resposta, String> {
    if palavras.is_empty() {
        return Ok(Resposta { takes: vec![], correccoes: vec![], inicios_de_legenda: vec![] });
    }
    let contexto = if conta > primeira {
        format!("É uma parte de um ficheiro comprido. As palavras antes do índice {conta} já foram tratadas e estão aqui só para dares por uma repetição que comece nelas e acabe depois.\n")
    } else {
        String::new()
    };
    let pedido = format!("Ficheiro: {nome_bruto}\n{contexto}\n{}", texto_para_o_claude(palavras, primeira));
    let params = MessageCreateParams::new(MODELO, [BetaMessageParam::user(pedido)], 16000)
        .system(regras(o))
        .output_config(BetaOutputConfig::new().effort(BetaEffortLevel::Medium))
        .add_beta("server-side-fallback-2026-07-01")
        .fallbacks(BetaFallbacksParam::Default);
    let espera = crate::corte::pesado::espera("A IA a ler o texto");
    let resposta = ligacao::com_segunda_vez(|| async { cliente.beta().messages().parse::<Resposta>(params.clone()).await.map_err(ligacao::frase) }).await?;
    drop(espera);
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
        let s = texto_para_o_claude(&[w("olá", 0), w("Davi", 1500)], 0);
        assert_eq!(s, "0|0.00|olá\n[pausa 1.2 s]\n1|1.50|Davi\n");
    }

    #[test]
    fn as_partes_juntam_se_sem_repetir_nem_mexer_no_que_e_da_outra() {
        let t = |a, b| TakeProposto { primeira: a, ultima: b, motivo: "x".into() };
        let c = |i| Correccao { palavra: i, texto: "y".into() };
        let mut tudo = Resposta::default();
        juntar(&mut tudo, Resposta { takes: vec![t(10, 20)], correccoes: vec![c(5)], inicios_de_legenda: vec![0, 1199] }, 0, 1200);
        // A segunda leu desde a 1120: uma repetição que começa lá e acaba aqui vale; o resto de trás já foi tratado.
        juntar(&mut tudo, Resposta { takes: vec![t(1130, 1140), t(1190, 1205)], correccoes: vec![c(1150), c(1300)], inicios_de_legenda: vec![1150, 1200] }, 1200, 2400);
        assert_eq!(tudo.takes.iter().map(|t| t.primeira).collect::<Vec<_>>(), [10, 1190]);
        assert_eq!(tudo.correccoes.iter().map(|c| c.palavra).collect::<Vec<_>>(), [5, 1300]);
        assert_eq!(tudo.inicios_de_legenda, [0, 1199, 1200]);
        assert!(texto_para_o_claude(&[w("olá", 0)], 1120).starts_with("1120|"));
    }

    /// A segunda peça com os mesmos vídeos pagava outra vez a leitura (28/12/2026). A IA é de mentira e numera as respostas.
    #[tokio::test]
    async fn o_mesmo_texto_para_o_mesmo_objectivo_so_se_le_uma_vez() {
        use axum::{routing::post, Json, Router};
        use std::sync::{atomic::{AtomicBool, AtomicU32, Ordering::SeqCst}, Arc};
        let (pedidos, sem_ia) = (Arc::new(AtomicU32::new(0)), Arc::new(AtomicBool::new(false)));
        let (n, cai) = (pedidos.clone(), sem_ia.clone());
        let app = Router::new().route("/v1/messages", post(move || async move {
            if cai.load(SeqCst) {
                return Json(serde_json::Value::Null);
            }
            let k = n.fetch_add(1, SeqCst);
            let texto = serde_json::json!({"takes": [], "correccoes": [], "inicios_de_legenda": [k], "termos": []}).to_string();
            Json(serde_json::json!({"id": "m", "type": "message", "role": "assistant", "model": MODELO, "stop_reason": "end_turn", "stop_sequence": null,
                "content": [{"type": "text", "text": texto}], "usage": {"input_tokens": 1, "output_tokens": 1}}))
        }));
        let porta = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let cliente = anthropic::ClientBuilder::new().api_key("chave-de-teste").base_url(format!("http://{}", porta.local_addr().unwrap())).build().unwrap();
        tokio::spawn(async move { axum::serve(porta, app).await.unwrap() });
        let raiz = std::env::temp_dir().join(format!("hn-lido-{}", crate::projecto::novo_id()));
        let p = vec![w("olá", 0), w("Davi", 1500)];
        let o = |codigo: &str, texto: &str| Objectivo { codigo: codigo.into(), texto: texto.into(), por: String::new() };
        let ler = async |nome: &str, p: &[Palavra], o: Objectivo, de_novo: bool| analisar_tudo(&cliente, nome, p, &o, &raiz, de_novo, |_, _| {}).await.unwrap().inicios_de_legenda;
        let quantos = || pedidos.load(SeqCst);

        assert_eq!(ler("C0001.MP4", &p, o("falar", ""), false).await, [0]);
        assert_eq!(ler("outro nome.mp4", &p, o("falar", ""), false).await, [0], "noutra peça serve a mesma");
        // O texto livre só vai no pedido no objectivo «outro».
        assert_eq!(ler("x", &p, o("falar", "um rascunho"), false).await, [0]);
        assert_eq!(quantos(), 1);
        // Pedido de novo, vai mesmo à IA, e fica a resposta nova.
        assert_eq!(ler("x", &p, o("falar", ""), true).await, [1]);
        assert_eq!(ler("x", &p, o("falar", ""), false).await, [1]);
        // Outras regras, ou outro texto, são outra leitura.
        ler("x", &p, o("produto", ""), false).await;
        ler("x", &p, o("outro", "um convite"), false).await;
        ler("x", &p, o("outro", "um desafio"), false).await;
        ler("x", &[w("olá", 0), w("Davi", 1600)], o("falar", ""), false).await;
        assert_eq!(quantos(), 6);
        // Uma aula lê-se noutra forma, e guarda-se da mesma maneira.
        ler("x", &p, o("aula", ""), false).await;
        ler("x", &p, o("aula", ""), false).await;
        assert_eq!(quantos(), 7);
        // Pedida de novo e sem resposta: ao insistir não volta a que se quis trocar.
        sem_ia.store(true, SeqCst);
        assert!(analisar_tudo(&cliente, "x", &p, &o("falar", ""), &raiz, true, |_, _| {}).await.is_err());
        sem_ia.store(false, SeqCst);
        assert_eq!(ler("x", &p, o("falar", ""), false).await, [7]);
        assert!(!trabalho(&p, &o("falar", "")).contains("C0001"));
        std::fs::remove_dir_all(raiz).unwrap();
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
