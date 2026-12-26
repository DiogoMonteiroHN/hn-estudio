//! Procurar nos brutos já vistos, de qualquer peça: «frasco», «pétala de perto». Só no que está guardado neste
//! computador; não chama a IA e não custa nada.


use serde::Serialize;

use super::guardado::{self, Guardado};
use crate::corte::sugerir::normalizar;
use crate::projecto::ia::PlanoVisto;
use crate::projecto::Bruto;

const NO_MAXIMO: usize = 30;
const SEM_PESO: [&str; 24] =
    ["a", "o", "as", "os", "um", "uma", "de", "da", "do", "das", "dos", "e", "em", "na", "no", "nas", "nos", "com", "por", "para", "que", "se", "ao", "plano"];

#[derive(Debug, Serialize)]
pub struct Achado {
    pub plano: PlanoVisto,
    /// O bruto de onde vem, com o id do guardado (não o de um projecto).
    pub bruto: Bruto,
    /// O ficheiro está ao alcance agora (disco ligado).
    pub existe: bool,
}

#[derive(Debug, Serialize)]
pub struct Procura {
    /// Quantos brutos já foram vistos neste computador.
    pub brutos: usize,
    pub achados: Vec<Achado>,
    /// Há mais do que os que se mostram.
    pub mais: usize,
}

/// A palavra sem acentos nem plural: «Flores» e «flor» são a mesma.
fn raiz(p: &str) -> String {
    let p = normalizar(p);
    let com = |fim: &str, novo: &str| p.strip_suffix(fim).filter(|r| r.len() >= 2).map(|r| format!("{r}{novo}"));
    com("oes", "ao").or_else(|| com("aes", "ao")).or_else(|| com("res", "r")).or_else(|| com("zes", "z")).or_else(|| com("s", "")).unwrap_or(p)
}

fn palavras(t: &str) -> Vec<String> {
    t.split(|c: char| !c.is_alphanumeric()).filter(|p| !p.is_empty()).map(raiz).filter(|p| !p.is_empty()).collect()
}

/// Quanto um plano responde ao que se procura; `None` se lhe falta alguma palavra.
fn pontos(quer: &[String], x: &PlanoVisto, nome: &str) -> Option<u32> {
    let sitios = [(6, palavras(&x.etiquetas.join(" "))), (5, palavras(&x.descricao)), (4, palavras(&x.papel)), (4, palavras(&x.marcas_de_outros.join(" "))), (2, palavras(nome))];
    let mut total = 0;
    for q in quer {
        total += sitios
            .iter()
            .flat_map(|(peso, v)| v.iter().map(move |p| (*peso, p)))
            .filter_map(|(peso, p)| if p == q { Some(peso * 2) } else { (q.len() >= 3 && p.starts_with(q.as_str())).then_some(peso) })
            .max()?;
    }
    Some(total)
}

fn estragado(x: &PlanoVisto) -> bool {
    let mau: i64 = x.a_evitar().iter().map(|(i, f)| f - i).sum();
    x.assunto_desfocado || mau * 2 >= x.fim_ms - x.inicio_ms
}

fn bruto(g: &Guardado) -> Bruto {
    Bruto { id: g.chave.clone(), nome: g.nome.clone(), original: g.original.clone(), comprimido: None, media: g.media.clone(), claquete: None, ruido_da_sala: None }
}

pub fn procurar(vistos: &[Guardado], texto: &str) -> Procura {
    let mut quer: Vec<String> = palavras(texto).into_iter().filter(|p| !SEM_PESO.contains(&p.as_str())).collect();
    quer.dedup();
    let brutos = vistos.iter().filter(|g| g.planos.iter().any(|p| p.visto())).count();
    if quer.is_empty() {
        return Procura { brutos, achados: vec![], mais: 0 };
    }
    let mut v: Vec<(bool, u32, &Guardado, &PlanoVisto)> = vistos
        .iter()
        .flat_map(|g| g.planos.iter().filter(|p| p.visto() && p.plano.papel != "descartar").map(move |p| (g, &p.plano)))
        .filter_map(|(g, x)| pontos(&quer, x, &g.nome).map(|n| (estragado(x), n, g, x)))
        .collect();
    // Primeiro os que se aproveitam, depois os que respondem melhor, depois os mais recentes.
    v.sort_by(|a, b| a.0.cmp(&b.0).then(b.1.cmp(&a.1)).then_with(|| b.2.visto_em.cmp(&a.2.visto_em)).then(a.3.inicio_ms.cmp(&b.3.inicio_ms)));
    let mais = v.len().saturating_sub(NO_MAXIMO);
    let achados = v
        .into_iter()
        .take(NO_MAXIMO)
        .map(|(_, _, g, x)| {
            // Mudou de disco: junta-se à peça a partir do sítio onde está agora.
            let mut b = bruto(g);
            let onde = crate::corte::arquivo::original(&b);
            b.original.caminho = onde.to_string_lossy().into_owned();
            Achado { plano: PlanoVisto { bruto_id: g.chave.clone(), ..x.clone() }, bruto: b, existe: onde.is_file() }
        })
        .collect();
    Procura { brutos, achados, mais }
}

#[tauri::command]
pub async fn ia_procurar(app: tauri::AppHandle, texto: String) -> Result<Procura, String> {
    let pasta = super::comandos::pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || procurar(&guardado::todos(&pasta), &texto)).await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod testes {
    use super::super::guardado::Plano;
    use super::*;
    use crate::projecto::{Media, Original, Trecho};

    fn visto(nome: &str, em: &str, planos: Vec<PlanoVisto>) -> Guardado {
        let b = Bruto {
            id: "b".into(),
            nome: nome.into(),
            original: Original { caminho: format!("/nao-ha/{nome}"), disco: Some("DAVI".into()), tamanho_bytes: 1, modificado_em: None, resumo: None },
            comprimido: None,
            media: Media::default(),
            claquete: None,
            ruido_da_sala: None,
        };
        let planos = planos.into_iter().map(|plano| Plano { plano, fotogramas_ms: vec![], visto_para: String::new(), regras: 0, igual_a: String::new() }).collect();
        Guardado { visto_em: em.into(), ..Guardado::novo(nome.into(), &b, planos) }
    }
    fn plano(id: &str, descricao: &str, etiquetas: &[&str]) -> PlanoVisto {
        PlanoVisto { id: id.into(), papel: "processo".into(), descricao: descricao.into(), etiquetas: etiquetas.iter().map(|e| e.to_string()).collect(), fim_ms: 4000, ..Default::default() }
    }
    fn ids(v: &[Guardado], t: &str) -> Vec<String> {
        procurar(v, t).achados.into_iter().map(|a| a.plano.id).collect()
    }

    #[test]
    fn acha_por_palavras_com_acentos_plurais_e_principios() {
        let v = [
            visto("a.mp4", "2026-01-01", vec![plano("petala", "Primeira pétala, de perto", &["petala", "flor", "pincel"]), plano("frasco", "Frasco na mesa", &["frasco", "produto"])]),
            visto("b.mp4", "2026-02-01", vec![plano("flores", "Flores secas ao lado da mão", &["flores", "mao"])]),
        ];
        assert_eq!(ids(&v, "Pétalas"), ["petala"]);
        assert_eq!(ids(&v, "a flor"), ["flores", "petala"], "o mais recente primeiro, em pé de igualdade");
        assert_eq!(ids(&v, "frasco da mesa"), ["frasco"]);
        assert_eq!(ids(&v, "pinc"), ["petala"]);
        assert!(ids(&v, "flor frasco").is_empty(), "têm de lá estar todas as palavras");
        assert!(ids(&v, "de a").is_empty() && ids(&v, "").is_empty());
        assert_eq!(procurar(&v, "").brutos, 2);
        assert!(!procurar(&v, "frasco").achados[0].existe);
    }

    #[test]
    fn os_desfocados_vao_para_o_fim_e_o_que_nao_presta_ou_nao_se_viu_nao_aparece() {
        let mau = PlanoVisto { desfocado: vec![Trecho { inicio_ms: 0, fim_ms: 3000 }], ..plano("mau", "Frasco", &["frasco"]) };
        let fora = PlanoVisto { papel: "descartar".into(), ..plano("fora", "Frasco", &["frasco"]) };
        let por_ver = PlanoVisto { papel: String::new(), ..plano("por_ver", "Frasco", &["frasco"]) };
        let v = [visto("a.mp4", "2026-01-01", vec![mau, fora, por_ver, plano("bom", "Um frasco", &[])])];
        assert_eq!(ids(&v, "frasco"), ["bom", "mau"]);
    }
}
