//! Para que serve o vídeo: uma aula não se vê, corta nem confere como uma piada. As fichas estão todas em
//! `objectivos.json`, que o ecrã também lê: o que muda de objectivo para objectivo muda-se só lá.
//!
//! Cada pedido à IA leva uma base comum e a ficha. O que não pode depender de a IA obedecer (a ordem de uma aula, as frases
//! de um testemunho) confirma-se em código, com os campos da ficha.

use std::sync::LazyLock;

use serde::Deserialize;

use crate::corte::sugerir::Afinacao;
use crate::projecto::{Objectivo, Projecto};

#[derive(Debug, Clone, Deserialize)]
pub struct Ficha {
    pub codigo: String,
    pub nome: String,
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
    pub pausa_minima_ms: i64,
    pub margem_ms: i64,
}

static FICHAS: LazyLock<Vec<Ficha>> = LazyLock::new(|| serde_json::from_str(include_str!("objectivos.json")).expect("objectivos.json"));

/// A ficha de um objectivo; por definir, ou um código que esta versão não conhece, é a neutra.
pub fn ficha(codigo: &str) -> &'static Ficha {
    FICHAS.iter().find(|f| f.codigo == codigo).unwrap_or_else(|| FICHAS.last().expect("há fichas"))
}

pub fn do_projecto(p: &Projecto) -> &'static Ficha {
    ficha(&p.objectivo.codigo)
}

/// O vídeo é de unhas? É outra coisa que o objectivo: uma aula pode ser de unhas ou de atendimento. Conta o título, o que se
/// diz e o que a IA viu. Sem nada disso ainda, sim: é o que a casa mais faz.
pub fn de_unhas(p: &Projecto) -> bool {
    const PALAVRAS: [&str; 12] = ["unha", "verniz", "gel", "cuticula", "manicure", "pedicure", "nail", "nailart", "polygel", "acrilico", "acrigel", "gelinho"];
    let conta = |t: &str| {
        super::ver::etiqueta(t).split(' ').filter(|w| PALAVRAS.contains(w) || w.strip_suffix('s').is_some_and(|w| PALAVRAS.contains(&w))).count()
    };
    let vistos: usize = p.ia.planos.iter().map(|x| conta(&x.descricao) + conta(&x.etiquetas.join(" "))).sum();
    let ditas: usize = p.corte.transcricoes.iter().flat_map(|t| &t.palavras).map(|w| conta(&w.texto)).sum();
    let ha_que_ver = p.ia.planos.iter().any(|x| !x.papel.is_empty()) || p.corte.transcricoes.iter().any(|t| !t.palavras.is_empty());
    conta(&p.peca.titulo) > 0 || vistos + ditas >= 2 || !ha_que_ver
}

/// As regras do corte para este vídeo. Por definir = as de sempre.
pub fn afinacao(p: &Projecto) -> Afinacao {
    let f = do_projecto(p);
    Afinacao { pausa_minima_ms: f.pausa_minima_ms, margem_ms: f.margem_ms, ..Default::default() }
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
            assert_eq!(FICHAS.iter().filter(|x| x.codigo == f.codigo).count(), 1);
        }
        assert_eq!((ficha("").codigo.as_str(), ficha("de-uma-versao-nova").codigo.as_str()), ("outro", "outro"));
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
    fn sabe_se_o_video_e_de_unhas() {
        let mut p = crate::projecto::novo("Aula de atendimento", None);
        p.objectivo.codigo = "aula".into();
        assert!(de_unhas(&p), "ainda não se sabe nada");
        let w = |t: &str| crate::projecto::Palavra { texto: t.into(), inicio_ms: 0, fim_ms: 1, confianca: None };
        p.corte.transcricoes = vec![crate::projecto::Transcricao { palavras: vec![w("Olá"), w("cliente"), w("verniz")], ..Default::default() }];
        assert!(!de_unhas(&p), "uma palavra solta não chega");
        p.corte.transcricoes[0].palavras.push(w("Unhas,"));
        assert!(de_unhas(&p));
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
