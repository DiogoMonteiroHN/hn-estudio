//! Arrumar pelo nome do ficheiro, quando não há QR. Padrão da casa: `AAAAMMDD_rubrica_peça_take`,
//! ex. `20270105_NaMao_Preparacao_T2` (exemplo inventado). O nome dá a peça e o take; o plano escolhe-se à mão.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct NomeDoBruto {
    /// AAAA-MM-DD
    pub data: String,
    pub rubrica: String,
    /// A peça como vem no nome (sem acentos, sem espaços).
    pub peca: String,
    pub take: u32,
}

/// Lê o nome (sem pasta nem extensão). None se não seguir o padrão.
pub fn ler_nome(caminho: &str) -> Option<NomeDoBruto> {
    let ficheiro = caminho.rsplit(['/', '\\']).next()?;
    let base = ficheiro.rsplit_once('.').map(|(b, _)| b).unwrap_or(ficheiro);
    let partes: Vec<&str> = base.split('_').collect();
    if partes.len() < 4 {
        return None;
    }
    let data = partes[0];
    if data.len() != 8 || !data.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let (ano, mes, dia) = (&data[0..4], data[4..6].parse::<u32>().ok()?, data[6..8].parse::<u32>().ok()?);
    if !(1..=12).contains(&mes) || !(1..=31).contains(&dia) {
        return None;
    }
    let ultimo = partes[partes.len() - 1];
    let take = ultimo.strip_prefix(['T', 't'])?.parse::<u32>().ok().filter(|&t| t > 0)?;
    let rubrica = partes[1].trim();
    // A peça pode ter «_» no meio: é tudo o que está entre a rubrica e o take.
    let peca = partes[2..partes.len() - 1].join("_");
    if rubrica.is_empty() || peca.trim().is_empty() {
        return None;
    }
    Some(NomeDoBruto { data: format!("{ano}-{mes:02}-{dia:02}"), rubrica: rubrica.to_string(), peca, take })
}

/// Para comparar: minúsculas, sem acentos, só letras e algarismos.
pub fn normalizar(t: &str) -> String {
    t.chars()
        .flat_map(|c| c.to_lowercase())
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ã' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            'ñ' => 'n',
            c => c,
        })
        .filter(|c| c.is_ascii_alphanumeric())
        .collect()
}

/// A peça do nome corresponde a este título? (o título contém a peça, ignorando acentos, espaços e maiúsculas)
pub fn corresponde(peca_do_nome: &str, titulo: &str) -> bool {
    let p = normalizar(peca_do_nome);
    p.len() >= 3 && normalizar(titulo).contains(&p)
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn le_o_padrao() {
        let n = ler_nome("E:\\brutos\\20270105_NaMao_Preparacao_T2.MP4").unwrap();
        assert_eq!(n, NomeDoBruto { data: "2027-01-05".into(), rubrica: "NaMao".into(), peca: "Preparacao".into(), take: 2 });
        assert_eq!(ler_nome("/d/20270105_NaMao_Cor_Nova_t12.mov").unwrap().peca, "Cor_Nova");
        assert_eq!(ler_nome("/d/20270105_NaMao_Cor_Nova_t12.mov").unwrap().take, 12);
    }

    #[test]
    fn recusa_o_que_nao_segue() {
        for n in ["C0012.MP4", "20271305_A_B_T1.mp4", "2027010_A_B_T1.mp4", "20270105_A_B_2.mp4", "20270105_A_T1.mp4", "20270105_A_B_T0.mp4"] {
            assert_eq!(ler_nome(n), None, "{n}");
        }
    }

    #[test]
    fn compara_sem_acentos() {
        assert!(corresponde("Preparacao", "Reel · Preparação da unha"));
        assert!(corresponde("Cor_Nova", "Story · Cor nova"));
        assert!(!corresponde("Gel", "Story · Cor nova"));
        assert!(!corresponde("ab", "Abacate"), "curto demais para decidir");
    }
}
