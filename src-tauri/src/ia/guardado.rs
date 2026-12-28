//! O que se viu de cada bruto, guardado no computador logo que chega. Ver um bruto paga-se: o mesmo ficheiro noutra peça,
//! ou depois de o editor fechar a meio, não volta a pagar o que já está visto.
//!
//! Um ficheiro por bruto, na pasta de dados do editor (`vistos/<chave>.json`). A chave sai do conteúdo do ficheiro: mudar
//! o nome, a pasta ou o disco não a muda.

use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::custo::Gasto;
use super::objectivo::Ficha;
use crate::corte::arquivo::{self, Fonte};
use crate::projecto::ia::PlanoVisto;
use crate::projecto::{Bruto, Media, Original};

/// Muda quando a divisão em planos, a escolha dos fotogramas ou o que se pede à IA passa a ser outro. O que já se pagou continua a
/// servir. 2 (23/12/2026): a preparação da filmagem marca-se à parte. 3 (no mesmo dia): cada imagem leva uma nota.
/// ⚠️ Subi-la faz ver (e pagar) outra vez TODOS os brutos curtos de TODOS os objectivos, sem se perguntar. O que muda só para um
/// objectivo marca-se na ficha dele (`regras_de_ver`): oferece-se ver outra vez, com o custo à vista, e nunca se faz sozinho.
const RECEITA: u32 = 3;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Guardado {
    pub receita: u32,
    pub chave: String,
    /// Para o voltar a encontrar na procura, mesmo sem a peça de onde veio.
    pub nome: String,
    pub original: Original,
    pub media: Media,
    pub visto_em: String,
    pub planos: Vec<Plano>,
    #[serde(default)]
    pub gasto: Gasto,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Plano {
    #[serde(flatten)]
    pub plano: PlanoVisto,
    /// Os momentos a mostrar à IA.
    pub fotogramas_ms: Vec<i64>,
    /// Com que objectivo a IA o viu; vazio = antes de haver objectivos (via-se como técnica de unhas).
    #[serde(default)]
    pub visto_para: String,
    /// As regras da ficha desse objectivo (`regras_de_ver`) quando a IA o viu; 0 = antes de as haver.
    #[serde(default)]
    pub regras: u32,
    /// Num bruto comprido: o plano (id) em que se vê o mesmo. Não se mostra à IA: fica com a descrição desse.
    #[serde(default)]
    pub igual_a: String,
}

impl Plano {
    /// Já visto, mas com outro objectivo ou com as regras antigas deste: a descrição serve, só pode não falar do que agora interessa.
    pub fn visto_para_outro(&self, f: &Ficha) -> bool {
        let foi = if self.visto_para.is_empty() { "tecnica" } else { &self.visto_para };
        self.visto() && self.igual_a.is_empty() && !self.fotogramas_ms.is_empty() && (foi != f.codigo || self.regras < f.regras_de_ver)
    }
    /// A IA ainda não o viu (os pretos não precisam de ser vistos).
    pub fn por_ver(&self) -> bool {
        self.plano.papel.is_empty() && self.igual_a.is_empty()
    }
    pub fn visto(&self) -> bool {
        !self.plano.papel.is_empty()
    }
}

impl Guardado {
    pub fn novo(chave: String, b: &Bruto, planos: Vec<Plano>) -> Self {
        Guardado {
            receita: RECEITA,
            chave,
            nome: b.nome.clone(),
            original: b.original.clone(),
            media: b.media.clone(),
            visto_em: crate::projecto::agora(),
            planos,
            gasto: Gasto::default(),
        }
    }

    /// Os planos em que se vê o mesmo que neste ficam com o que a IA disse dele.
    pub fn repetir(&mut self, id: &str) {
        let Some(de) = self.planos.iter().find(|x| x.plano.id == id).cloned() else { return };
        for x in self.planos.iter_mut().filter(|x| x.igual_a == id) {
            let (id, i, f, desfocado) = (x.plano.id.clone(), x.plano.inicio_ms, x.plano.fim_ms, std::mem::take(&mut x.plano.desfocado));
            // Os trechos que a IA marcou são do outro plano: os tempos não servem aqui.
            x.plano = PlanoVisto { id, inicio_ms: i, fim_ms: f, desfocado, preparacao: vec![], fraco: vec![], melhor_ms: vec![], ..de.plano.clone() };
            (x.visto_para, x.regras) = (de.visto_para.clone(), de.regras);
        }
    }

    pub fn por_ver(&self) -> usize {
        self.planos.iter().filter(|p| p.por_ver()).count()
    }

    /// Já visto e pago, mas antes da receita de agora: serve, só não sabe tudo o que hoje se procura.
    pub fn antigo(&self) -> bool {
        self.receita != RECEITA && !self.velho()
    }

    /// Ainda não se pagou nada e a divisão é de uma receita antiga: vale a pena dividir outra vez.
    fn velho(&self) -> bool {
        self.receita != RECEITA && self.gasto == Gasto::default()
    }
}

/// Chave do conteúdo: o tamanho e quatro bocados do ficheiro (o princípio, dois do meio e o fim). Ler tudo levava minutos.
pub fn chave(ficheiro: &Path) -> Result<String, String> {
    const BOCADO: u64 = 256 * 1024;
    let erro = |e: std::io::Error| format!("não consegui ler o bruto: {e}");
    let mut f = std::fs::File::open(ficheiro).map_err(erro)?;
    let tamanho = f.metadata().map_err(erro)?.len();
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    let mut juntar = |bytes: &[u8]| {
        for b in bytes {
            h ^= u64::from(*b);
            h = h.wrapping_mul(0x0100_0000_01b3);
        }
    };
    juntar(&tamanho.to_le_bytes());
    let ultimo = tamanho.saturating_sub(BOCADO);
    for onde in [0, ultimo / 3, ultimo / 3 * 2, ultimo] {
        f.seek(SeekFrom::Start(onde)).map_err(erro)?;
        let mut v = Vec::new();
        (&mut f).take(BOCADO).read_to_end(&mut v).map_err(erro)?;
        juntar(&v);
    }
    Ok(format!("{h:016x}"))
}

fn caminho(pasta: &Path, chave: &str) -> Option<PathBuf> {
    (chave.len() == 16 && chave.chars().all(|c| c.is_ascii_hexdigit())).then(|| pasta.join(format!("{chave}.json")))
}

fn ler_ficheiro(f: &Path) -> Option<Guardado> {
    serde_json::from_str(&std::fs::read_to_string(f).ok()?).ok()
}

pub fn ler(pasta: &Path, chave: &str) -> Option<Guardado> {
    ler_ficheiro(&caminho(pasta, chave)?).filter(|g| g.chave == chave && !g.velho())
}

/// Primeiro num ficheiro ao lado: fechar a meio não estraga o que já lá estava.
pub(crate) fn escrever(f: &Path, x: &impl Serialize) -> std::io::Result<()> {
    use std::io::Write;
    if let Some(pasta) = f.parent() {
        std::fs::create_dir_all(pasta)?;
    }
    let ao_lado = f.with_extension("parte");
    {
        let mut a = std::fs::File::create(&ao_lado)?;
        a.write_all(&serde_json::to_vec(x)?)?;
        a.sync_all()?;
    }
    std::fs::rename(&ao_lado, f)
}

pub fn guardar(pasta: &Path, g: &Guardado) -> Result<(), String> {
    let f = caminho(pasta, &g.chave).ok_or("chave estranha")?;
    escrever(&f, g).map_err(|e| format!("não consegui guardar o que a IA viu: {e}"))
}

/// Todos os brutos já vistos neste computador. Um ficheiro ilegível salta-se.
pub fn todos(pasta: &Path) -> Vec<Guardado> {
    let Ok(lista) = std::fs::read_dir(pasta) else { return vec![] };
    lista.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "json")).filter_map(|p| ler_ficheiro(&p)).collect()
}

/// De onde se lê este bruto agora, e a chave do conteúdo. Lê um megabyte do ficheiro: quem precisar dela duas vezes guarda-a.
pub fn conteudo(b: &Bruto) -> Result<(Fonte, String), String> {
    let fonte = arquivo::fonte(b)?;
    let k = match (&fonte, &b.original.resumo) {
        // Sem o original à mão, vale a que se tirou dele ao importar.
        (Fonte::Copia(_), Some(r)) => r.clone(),
        (Fonte::Original(f) | Fonte::Copia(f), _) => chave(f)?,
    };
    Ok((fonte, k))
}

/// O guardado deste bruto: pelo conteúdo ou, sem o original à mão, por ser o mesmo ficheiro (nome, tamanho e duração).
pub fn do_bruto(pasta: &Path, b: &Bruto) -> Option<Guardado> {
    com_conteudo(pasta, b, conteudo(b).ok().as_ref())
}

/// O mesmo, para quem já sabe o `conteudo`.
pub fn com_conteudo(pasta: &Path, b: &Bruto, c: Option<&(Fonte, String)>) -> Option<Guardado> {
    if let Some((Fonte::Original(_), k)) = c {
        let mut g = ler(pasta, k)?;
        // Mudou de pasta ou de disco: fica o sítio novo, para a procura o achar.
        if g.original.caminho != b.original.caminho && !Path::new(&g.original.caminho).is_file() {
            g.original = b.original.clone();
            let _ = guardar(pasta, &g);
        }
        return Some(g);
    }
    todos(pasta)
        .into_iter()
        .find(|g| !g.velho() && g.nome == b.nome && g.original.tamanho_bytes == b.original.tamanho_bytes && g.media.duracao_ms == b.media.duracao_ms)
}

#[cfg(test)]
mod testes {
    use super::*;

    fn pasta_nova() -> PathBuf {
        let p = std::env::temp_dir().join(format!("hn-vistos-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    fn bruto(f: &Path) -> Bruto {
        Bruto {
            id: "b".into(),
            nome: f.file_name().unwrap().to_string_lossy().into(),
            original: Original { caminho: f.display().to_string(), disco: None, tamanho_bytes: std::fs::metadata(f).unwrap().len(), modificado_em: None, resumo: None },
            comprimido: None,
            media: Media { duracao_ms: 9000, ..Default::default() },
            claquete: None,
            ruido_da_sala: None,
        }
    }

    #[test]
    fn o_mesmo_ficheiro_com_outro_nome_ja_esta_visto() {
        let pasta = pasta_nova();
        let (a, b, c) = (pasta.join("C0001.MP4"), pasta.join("petala.mp4"), pasta.join("outro.mp4"));
        let mut bytes: Vec<u8> = (0..2_000_000u32).map(|i| (i % 251) as u8).collect();
        std::fs::write(&a, &bytes).unwrap();
        std::fs::copy(&a, &b).unwrap();
        *bytes.last_mut().unwrap() ^= 1; // mesmo tamanho, outro vídeo
        std::fs::write(&c, &bytes).unwrap();

        let vistos = pasta.join("vistos");
        let visto = PlanoVisto { papel: "processo".into(), descricao: "Pétala".into(), ..Default::default() };
        let por_ver = Plano { plano: PlanoVisto::default(), fotogramas_ms: vec![500], visto_para: String::new(), regras: 0, igual_a: String::new() };
        let mut g = Guardado::novo(chave(&a).unwrap(), &bruto(&a), vec![Plano { plano: visto, fotogramas_ms: vec![1], visto_para: String::new(), regras: 0, igual_a: String::new() }, por_ver]);
        g.gasto.dolares = 0.1;
        guardar(&vistos, &g).unwrap();

        let r = do_bruto(&vistos, &bruto(&b)).expect("mudou só o nome");
        assert_eq!((r.planos.len(), r.por_ver(), r.gasto.dolares), (2, 1, 0.1));
        assert!(do_bruto(&vistos, &bruto(&c)).is_none());

        // Com o disco desligado, vale o que o projecto sabe do ficheiro.
        let desligado = bruto(&a);
        std::fs::remove_file(&a).unwrap();
        assert!(do_bruto(&vistos, &desligado).is_some());
        assert!(ler(&vistos, "../../segredo").is_none());
        std::fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn os_planos_iguais_ficam_com_a_descricao_do_que_se_mostrou() {
        let p = |id: &str, i: i64, igual: &str| Plano {
            plano: PlanoVisto { id: id.into(), inicio_ms: i, fim_ms: i + 10, ..Default::default() },
            fotogramas_ms: if igual.is_empty() { vec![i] } else { vec![] },
            visto_para: String::new(),
            regras: 0,
            igual_a: igual.into(),
        };
        let f = std::env::temp_dir();
        let b = Bruto { nome: "x".into(), ..bruto(&f) };
        let mut g = Guardado::novo("k".into(), &b, vec![p("a", 0, ""), p("b", 10, ""), p("c", 20, "a")]);
        assert_eq!(g.por_ver(), 2, "o repetido não se paga");
        g.planos[0].plano = PlanoVisto { papel: "quadro".into(), descricao: "Quadro com a lista".into(), ..g.planos[0].plano.clone() };
        g.planos[0].visto_para = "aula".into();
        g.repetir("a");
        let c = &g.planos[2];
        assert_eq!((c.plano.id.as_str(), c.plano.inicio_ms, c.plano.descricao.as_str(), c.visto()), ("c", 20, "Quadro com a lista", true));
        assert_eq!(g.por_ver(), 1);
        let humor = super::super::objectivo::ficha("humor");
        assert!(!c.visto_para_outro(humor) && g.planos[0].visto_para_outro(humor), "ao rever também só se paga um");
    }

    /// Um bruto visto para produto antes das regras de agora: oferece-se vê-lo outra vez, mas não conta como antigo (não se paga sozinho).
    #[test]
    fn as_regras_novas_de_um_objectivo_oferecem_se_e_nao_se_pagam_sozinhas() {
        let produto = super::super::objectivo::ficha("produto");
        assert!(produto.regras_de_ver > 0);
        // Um ficheiro guardado antes de haver o campo.
        let velho: Plano = serde_json::from_value(serde_json::json!({
            "id": "a", "bruto_id": "b", "inicio_ms": 0, "fim_ms": 4000, "papel": "produto", "descricao": "Frasco", "fotogramas_ms": [500], "visto_para": "produto"
        })).unwrap();
        assert!(velho.regras == 0 && velho.visto_para_outro(produto));
        let g = Guardado::novo("k".into(), &Bruto { nome: "x".into(), ..bruto(&std::env::temp_dir()) }, vec![velho.clone()]);
        assert!(!g.antigo() && g.por_ver() == 0);
        assert!(!Plano { regras: produto.regras_de_ver, ..velho.clone() }.visto_para_outro(produto));
        // Nos objectivos sem regras novas, fica tudo como estava.
        assert!(!Plano { visto_para: "tecnica".into(), ..velho }.visto_para_outro(super::super::objectivo::ficha("tecnica")));
    }
}
