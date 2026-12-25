//! Para que serve o vídeo: uma aula não se vê, corta nem confere como uma piada. As fichas estão todas em
//! `objectivos.json`, que o ecrã também lê: o que muda de objectivo para objectivo muda-se só lá.
//!
//! Cada pedido à IA leva uma base comum e a ficha. O que não pode depender de a IA obedecer (a ordem de uma aula, as frases
//! de um testemunho) confirma-se em código, com os campos da ficha.

use std::sync::LazyLock;

use serde::Deserialize;

use crate::corte::sugerir::Afinacao;
use crate::projecto::{Objectivo, Projecto, Transcricao};

#[derive(Debug, Clone, Deserialize)]
pub struct Ficha {
    pub codigo: String,
    pub nome: String,
    /// Quando um vídeo é deste objectivo e não de outro parecido (`perceber.rs`).
    pub quando: String,
    /// O que procurar nas imagens e o que deve ficar enquadrado.
    pub ver: String,
    pub foco: String,
    /// Estrutura, ritmo, e o que nunca se corta.
    pub montar: String,
    /// O que é, ou não é, uma repetição a cortar na fala.
    pub corte: String,
    /// Um silêncio com imagem destes papéis, e com esta duração, é um plano e não uma pausa.
    pub papeis: Vec<String>,
    pub silencio_ms: i64,
    /// A ordem de filmagem nunca se troca.
    pub ordem_fixa: bool,
    /// Tirar fala é sempre uma pergunta ao Davi.
    pub fala_com_pergunta: bool,
    /// A duração do destino não manda.
    pub sem_limite: bool,
    pub capitulos: bool,
    /// Uma frase curta por ideia, por cima do vídeo e longe do que interessa. O clique só as põe se se provar de onde vêm (`ecras/motion/pecas.ts`)
    /// e, fora de um vídeo de produto, se ninguém falar.
    #[serde(default)]
    pub frases: bool,
    /// Material comprido: a fala lê-se numa forma compacta, com as legendas feitas por regras, e monta-se por partes (`aula.rs`).
    pub por_partes: bool,
    /// As intenções das versões que se propõem do mesmo material (`propostas.rs`).
    pub versoes: Vec<Versao>,
    /// Que transições se podem propor (`passagens.rs`).
    pub passagens: Passagens,
    /// Que movimentos de câmara se podem propor (`movimentos.rs`).
    pub movimentos: Movimentos,
    /// Os planos de perto ficam todos com o mesmo enquadramento (`enquadrar.rs`).
    #[serde(default)]
    pub mesmo_enquadramento: bool,
    /// Nos cortes a meio da fala, quanto se aproxima um plano sim, outro não (`saltos.rs`); 0 = nunca.
    #[serde(default)]
    pub saltos: f64,
    /// Se se pode abrandar ou acelerar dentro de um plano (`velocidades.rs`).
    pub velocidades: Movimentos,
    pub pausa_minima_ms: i64,
    pub margem_ms: i64,
    /// Os «hum» de quem procura a palavra saem com as pausas (`corte/sugerir.rs`).
    #[serde(default)]
    pub tira_hesitacoes: bool,
    /// Quanto do trabalho se mostra por cima de quem fala (`por_cima.rs`); sem isto, nada.
    #[serde(default)]
    pub por_cima: Option<PorCimaDaFicha>,
    /// Sem ninguém a explicar, monta-se como um anúncio (`publicidade.rs`).
    #[serde(default)]
    pub publicidade: Option<super::publicidade::Publicidade>,
    /// Os tempos dos planos quando ninguém fala; sem isto, são os que a IA escolher.
    #[serde(default)]
    pub sem_voz: Option<super::publicidade::Publicidade>,
    /// Depois de acabado, a IA vê o vídeo tal como sai, e só então se diz que está pronto (`acabado.rs`). Paga-se.
    #[serde(default)]
    pub ver_no_fim: bool,
    /// Sobe quando `ver` muda ao ponto de valer a pena ver outra vez o que já se viu com esta ficha (`guardado.rs`). Nunca se faz sozinho.
    #[serde(default)]
    pub regras_de_ver: u32,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Versao {
    pub nome: String,
    pub como: String,
    /// É a que se monta como um anúncio (`publicidade`). As outras têm a intenção delas.
    #[serde(default)]
    pub anuncio: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PorCimaDaFicha {
    /// A duração mínima e a máxima de cada plano.
    pub dura_ms: [i64; 2],
    /// Que parte da fala pode ficar tapada, no máximo (0 a 1).
    pub parte: f64,
    /// Quanto tempo se vê a cara entre dois.
    pub cara_ms: i64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Passagens {
    /// Vazio = sempre corte seco.
    pub quais: Vec<String>,
    pub por_minuto: u32,
    /// No vídeo todo; 0 = só conta `por_minuto`.
    pub no_maximo: usize,
    /// Só entre dois capítulos.
    pub so_em_capitulos: bool,
    pub como: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Movimentos {
    /// Vazio = câmara sempre parada.
    pub quais: Vec<String>,
    pub por_minuto: u32,
    pub no_maximo: usize,
    pub como: String,
}

/// Quantos cabem num vídeo deste tamanho.
pub fn quantos_cabem(quais: &[String], por_minuto: u32, no_maximo: usize, total_ms: i64) -> usize {
    if quais.is_empty() {
        return 0;
    }
    let n = ((total_ms as f64 / 60_000.0 * f64::from(por_minuto)).ceil() as usize).max(1);
    if no_maximo > 0 { n.min(no_maximo) } else { n }
}

static FICHAS: LazyLock<Vec<Ficha>> = LazyLock::new(|| serde_json::from_str(include_str!("objectivos.json")).expect("objectivos.json"));

/// A ficha de um objectivo; por definir, ou um código que esta versão não conhece, é a neutra.
pub fn ficha(codigo: &str) -> &'static Ficha {
    FICHAS.iter().find(|f| f.codigo == codigo).unwrap_or_else(|| FICHAS.last().expect("há fichas"))
}

pub fn do_projecto(p: &Projecto) -> &'static Ficha {
    ficha(&p.objectivo.codigo)
}

/// A IA leu este texto com regras de repetição que não são as deste objectivo.
pub fn lido_para_outro(p: &Projecto, t: &Transcricao) -> bool {
    t.claude.as_ref().is_some_and(|c| ficha(&c.objectivo).corte != do_projecto(p).corte)
}

/// As regras do corte para este vídeo. Por definir = as de sempre.
pub fn afinacao(p: &Projecto) -> Afinacao {
    let f = do_projecto(p);
    Afinacao { pausa_minima_ms: f.pausa_minima_ms, margem_ms: f.margem_ms, tira_hesitacoes: f.tira_hesitacoes, ..Default::default() }
}

/// A base comum com a parte da ficha que interessa a este pedido.
pub fn instrucoes(base: &str, o: &Objectivo, parte: &str) -> String {
    let f = ficha(&o.codigo);
    let mut s = format!("{base}\n\nObjectivo deste vídeo: {}. Quando ele pedir outra coisa que a regra geral, vale o que está aqui.\n{parte}", f.nome);
    let texto = super::montar::curto(o.texto.trim(), 200);
    if f.codigo == "outro" && !texto.is_empty() {
        s.push_str(&format!("\nO Davi descreve-o assim: «{texto}»."));
    }
    s
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn as_fichas_estao_completas_e_a_neutra_e_a_ultima() {
        assert_eq!(FICHAS.len(), 10);
        assert_eq!(FICHAS.last().unwrap().codigo, "outro");
        for f in FICHAS.iter() {
            assert!(!f.nome.is_empty() && !f.ver.is_empty() && !f.foco.is_empty() && !f.montar.is_empty(), "{}", f.codigo);
            assert!(f.pausa_minima_ms >= 250 && f.margem_ms * 2 <= f.pausa_minima_ms, "{}", f.codigo);
            assert!(f.papeis.iter().all(|p| super::super::ver::papel_existe(p)), "{}: {:?}", f.codigo, f.papeis);
            assert!((2..=3).contains(&f.versoes.len()), "{}", f.codigo);
            assert!(f.passagens.quais.iter().all(|q| crate::imagem::transicoes::Codigo::de(q).is_some()) && !f.passagens.como.is_empty(), "{}", f.codigo);
            assert!(f.movimentos.quais.iter().all(|q| super::super::movimentos::TIPOS.contains(&q.as_str())) && !f.movimentos.como.is_empty(), "{}", f.codigo);
            assert!(f.velocidades.quais.iter().all(|q| super::super::velocidades::TIPOS.contains(&q.as_str())) && !f.velocidades.como.is_empty(), "{}", f.codigo);
            assert_eq!(FICHAS.iter().filter(|x| x.codigo == f.codigo).count(), 1);
        }
        assert_eq!((ficha("").codigo.as_str(), ficha("de-uma-versao-nova").codigo.as_str()), ("outro", "outro"));
    }

    /// Num testemunho a hesitação é de quem fala, na graça é o tempo dela, e num evento é a sala.
    #[test]
    fn os_hum_ficam_onde_fazem_parte() {
        let tira: Vec<&str> = FICHAS.iter().filter(|f| f.tira_hesitacoes).map(|f| f.codigo.as_str()).collect();
        assert_eq!(tira, ["tecnica", "produto", "falar", "aula", "promocao", "aviso"]);
    }

    #[test]
    fn um_projecto_antigo_abre_por_definir_e_com_o_corte_de_sempre() {
        let mut v = serde_json::to_value(crate::projecto::novo("x", None)).unwrap();
        v.as_object_mut().unwrap().remove("objectivo");
        let p: Projecto = serde_json::from_value(v).unwrap();
        assert_eq!(p.objectivo, Objectivo::default());
        assert_eq!(serde_json::to_value(afinacao(&p)).unwrap(), serde_json::to_value(Afinacao::default()).unwrap());
    }

    #[test]
    fn so_se_propoe_ler_outra_vez_quando_as_regras_mudam() {
        let mut p = crate::projecto::novo("x", None);
        let lido = |o: &str| Transcricao { claude: Some(crate::projecto::AnaliseClaude { objectivo: o.into(), ..Default::default() }), ..Default::default() };
        p.objectivo.codigo = "aula".into();
        assert!(lido_para_outro(&p, &lido("")) && lido_para_outro(&p, &lido("humor")));
        assert!(!lido_para_outro(&p, &lido("aula")) && !lido_para_outro(&p, &Transcricao::default()), "por ler não é ler outra vez");
        p.objectivo.codigo = "evento".into();
        assert!(!lido_para_outro(&p, &lido("outro")), "nenhum dos dois tem regras próprias");
    }

    #[test]
    fn as_instrucoes_mudam_com_o_objectivo_e_o_texto_livre_so_vale_no_outro() {
        let o = |c: &str, t: &str| Objectivo { codigo: c.into(), texto: t.into(), por: String::new() };
        let faz = |x: &Objectivo| instrucoes("BASE", x, &ficha(&x.codigo).montar);
        let (aula, humor) = (faz(&o("aula", "x y z")), faz(&o("humor", "")));
        assert!(aula.starts_with("BASE\n\nObjectivo deste vídeo: Aula ou curso.") && aula.contains("`capitulos`") && !aula.contains("x y z"));
        assert!(humor.contains("pausa antes da piada") && !humor.contains("capitulos"));
        assert!(faz(&o("outro", "receita de bolo")).contains("«receita de bolo»"));
    }
}
