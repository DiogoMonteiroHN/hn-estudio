//! Lista de planos de uma peça: cenas → planos → takes, e o bruto de cada take.
//!
//! Por agora vive num ficheiro próprio (`claquete.json`). Quando o formato do projecto
//! da F1 estiver no main, a lista passa para dentro do projecto da peça.

use serde::{Deserialize, Serialize};

use super::codigo_qr::RefClaquete;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Take {
    pub numero: u32,
    /// Segundos desde 1970 em que o Davi carregou «Gravei este take» (None se só se soube pelo bruto).
    pub gravado_em: Option<u64>,
    /// Caminho do bruto original (disco externo), quando já foi importado e arrumado.
    pub bruto: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Plano {
    pub numero: u32,
    pub descricao: String,
    #[serde(default)]
    pub takes: Vec<Take>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Cena {
    pub numero: u32,
    pub titulo: String,
    pub planos: Vec<Plano>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ListaDePlanos {
    pub peca_id: String,
    pub peca_titulo: String,
    pub cenas: Vec<Cena>,
}

/// Um bruto importado em que não se encontrou QR: fica à espera de ser arrumado à mão.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct BrutoPorArrumar {
    pub caminho: String,
    pub motivo: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct Dados {
    pub listas: Vec<ListaDePlanos>,
    #[serde(default)]
    pub por_arrumar: Vec<BrutoPorArrumar>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct FaltaFilmar {
    pub peca_id: String,
    pub peca_titulo: String,
    pub cena: u32,
    pub cena_titulo: String,
    pub plano: u32,
    pub descricao: String,
    /// «por filmar» (nenhum take) ou «gravado, bruto por importar».
    pub estado: String,
}

#[derive(Debug, Clone, PartialEq)]
pub enum ErroArrumar {
    PecaDesconhecida(String),
    PlanoDesconhecido { cena: u32, plano: u32 },
}

impl std::fmt::Display for ErroArrumar {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ErroArrumar::PecaDesconhecida(p) => write!(f, "o QR é de uma peça que não está no editor ({p})"),
            ErroArrumar::PlanoDesconhecido { cena, plano } => {
                write!(f, "a cena {cena}, plano {plano} não existe na lista de planos")
            }
        }
    }
}

impl Plano {
    /// Número do próximo take a mostrar na claquete (o telemóvel faz a mesma conta).
    #[allow(dead_code)]
    pub fn proximo_take(&self) -> u32 {
        self.takes.iter().map(|t| t.numero).max().unwrap_or(0) + 1
    }
    pub fn tem_bruto(&self) -> bool {
        self.takes.iter().any(|t| t.bruto.is_some())
    }
}

impl Dados {
    #[allow(dead_code)] // para a F1 ler a lista da peça aberta
    pub fn lista(&self, peca_id: &str) -> Option<&ListaDePlanos> {
        self.listas.iter().find(|l| l.peca_id == peca_id)
    }

    fn plano_mut(&mut self, peca_id: &str, cena: u32, plano: u32) -> Result<&mut Plano, ErroArrumar> {
        let lista = self
            .listas
            .iter_mut()
            .find(|l| l.peca_id == peca_id)
            .ok_or_else(|| ErroArrumar::PecaDesconhecida(peca_id.to_string()))?;
        lista
            .cenas
            .iter_mut()
            .find(|c| c.numero == cena)
            .and_then(|c| c.planos.iter_mut().find(|p| p.numero == plano))
            .ok_or(ErroArrumar::PlanoDesconhecido { cena, plano })
    }

    /// «Gravei este take» no telemóvel. Idempotente: o telemóvel manda o número do take que
    /// mostrou na claquete, e um segundo toque no mesmo take não cria outro.
    pub fn marcar_gravado(&mut self, r: &RefClaquete, agora: u64) -> Result<(), ErroArrumar> {
        let plano = self.plano_mut(&r.peca_id, r.cena, r.plano)?;
        match plano.takes.iter_mut().find(|t| t.numero == r.take) {
            Some(t) => {
                if t.gravado_em.is_none() {
                    t.gravado_em = Some(agora);
                }
            }
            None => {
                plano.takes.push(Take { numero: r.take, gravado_em: Some(agora), bruto: None });
                plano.takes.sort_by_key(|t| t.numero);
            }
        }
        Ok(())
    }

    /// Desfaz um «Gravei este take» tocado por engano (só se o take ainda não tem bruto).
    pub fn desmarcar(&mut self, r: &RefClaquete) -> Result<bool, ErroArrumar> {
        let plano = self.plano_mut(&r.peca_id, r.cena, r.plano)?;
        let antes = plano.takes.len();
        plano.takes.retain(|t| !(t.numero == r.take && t.bruto.is_none()));
        Ok(plano.takes.len() != antes)
    }

    /// Põe o bruto no take que o QR indica. Se o Davi não marcou o take no telemóvel,
    /// o take é criado na mesma: o QR filmado é a prova de que foi gravado.
    pub fn arrumar_bruto(&mut self, r: &RefClaquete, caminho: &str) -> Result<(), ErroArrumar> {
        let plano = self.plano_mut(&r.peca_id, r.cena, r.plano)?;
        // O mesmo ficheiro importado duas vezes não fica em dois takes.
        for t in plano.takes.iter_mut() {
            if t.bruto.as_deref() == Some(caminho) {
                t.bruto = None;
            }
        }
        match plano.takes.iter_mut().find(|t| t.numero == r.take) {
            Some(t) => t.bruto = Some(caminho.to_string()),
            None => {
                plano.takes.push(Take { numero: r.take, gravado_em: None, bruto: Some(caminho.to_string()) });
                plano.takes.sort_by_key(|t| t.numero);
            }
        }
        self.por_arrumar.retain(|b| b.caminho != caminho);
        Ok(())
    }

    pub fn juntar_por_arrumar(&mut self, caminho: &str, motivo: &str) {
        if let Some(b) = self.por_arrumar.iter_mut().find(|b| b.caminho == caminho) {
            b.motivo = motivo.to_string();
        } else {
            self.por_arrumar.push(BrutoPorArrumar { caminho: caminho.to_string(), motivo: motivo.to_string() });
        }
    }

    /// Planos sem nenhum bruto, por peça e cena. É a lista «Falta filmar» da fila do editor.
    pub fn falta_filmar(&self) -> Vec<FaltaFilmar> {
        let mut v = Vec::new();
        for l in &self.listas {
            for c in &l.cenas {
                for p in &c.planos {
                    if p.tem_bruto() {
                        continue;
                    }
                    let estado = if p.takes.iter().any(|t| t.gravado_em.is_some()) {
                        "gravado, bruto por importar"
                    } else {
                        "por filmar"
                    };
                    v.push(FaltaFilmar {
                        peca_id: l.peca_id.clone(),
                        peca_titulo: l.peca_titulo.clone(),
                        cena: c.numero,
                        cena_titulo: c.titulo.clone(),
                        plano: p.numero,
                        descricao: p.descricao.clone(),
                        estado: estado.to_string(),
                    });
                }
            }
        }
        v
    }
}

/// Dados de exemplo, inventados (o repositório é público: nada de peças reais).
/// A lista verdadeira vem do roteiro da peça no Hub, pela F3.
pub fn dados_de_exemplo() -> Dados {
    fn plano(numero: u32, descricao: &str) -> Plano {
        Plano { numero, descricao: descricao.to_string(), takes: vec![] }
    }
    Dados {
        listas: vec![
            ListaDePlanos {
                peca_id: "exemplo-1".into(),
                peca_titulo: "Reel de exemplo · Unhas de gel".into(),
                cenas: vec![
                    Cena {
                        numero: 1,
                        titulo: "Gancho com o erro".into(),
                        planos: vec![plano(1, "Cara, de frente"), plano(2, "Mão em grande plano")],
                    },
                    Cena { numero: 2, titulo: "Porque acontece".into(), planos: vec![plano(1, "Lima de perto")] },
                    Cena {
                        numero: 3,
                        titulo: "Como se faz bem".into(),
                        planos: vec![plano(1, "Mesa vista de cima"), plano(2, "Unha a 10 cm")],
                    },
                    Cena {
                        numero: 4,
                        titulo: "Chamada final".into(),
                        planos: vec![plano(1, "Fala para a câmara")],
                    },
                ],
            },
            ListaDePlanos {
                peca_id: "exemplo-2".into(),
                peca_titulo: "Story de exemplo · Cor nova".into(),
                cenas: vec![
                    Cena { numero: 1, titulo: "O frasco".into(), planos: vec![plano(1, "Grande plano do frasco")] },
                    Cena {
                        numero: 2,
                        titulo: "A cor na unha".into(),
                        planos: vec![plano(1, "Pincelada lenta"), plano(2, "Mão inteira à luz da janela")],
                    },
                ],
            },
        ],
        por_arrumar: vec![],
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    fn r(cena: u32, plano: u32, take: u32) -> RefClaquete {
        RefClaquete { peca_id: "exemplo-1".into(), cena, plano, take }
    }

    #[test]
    fn marcar_e_proximo_take() {
        let mut d = dados_de_exemplo();
        d.marcar_gravado(&r(1, 1, 1), 10).unwrap();
        d.marcar_gravado(&r(1, 1, 1), 20).unwrap(); // segundo toque no mesmo take
        let p = &d.lista("exemplo-1").unwrap().cenas[0].planos[0];
        assert_eq!(p.takes.len(), 1);
        assert_eq!(p.takes[0].gravado_em, Some(10));
        assert_eq!(p.proximo_take(), 2);
    }

    #[test]
    fn arrumar_cria_take_se_nao_foi_marcado() {
        let mut d = dados_de_exemplo();
        d.juntar_por_arrumar("/d/C0001.MP4", "sem QR");
        d.arrumar_bruto(&r(3, 2, 4), "/d/C0001.MP4").unwrap();
        let p = &d.lista("exemplo-1").unwrap().cenas[2].planos[1];
        assert_eq!(p.takes[0].numero, 4);
        assert_eq!(p.takes[0].bruto.as_deref(), Some("/d/C0001.MP4"));
        assert!(d.por_arrumar.is_empty());
        // reimportar o mesmo ficheiro com outro take muda-o de sítio, não o duplica
        d.arrumar_bruto(&r(3, 2, 5), "/d/C0001.MP4").unwrap();
        let p = &d.lista("exemplo-1").unwrap().cenas[2].planos[1];
        assert_eq!(p.takes.iter().filter(|t| t.bruto.is_some()).count(), 1);
    }

    #[test]
    fn erros_de_arrumar() {
        let mut d = dados_de_exemplo();
        let mut x = r(1, 1, 1);
        x.peca_id = "outra".into();
        assert_eq!(d.arrumar_bruto(&x, "a"), Err(ErroArrumar::PecaDesconhecida("outra".into())));
        assert_eq!(d.arrumar_bruto(&r(9, 1, 1), "a"), Err(ErroArrumar::PlanoDesconhecido { cena: 9, plano: 1 }));
    }

    #[test]
    fn falta_filmar_distingue_gravado_de_por_filmar() {
        let mut d = dados_de_exemplo();
        let total = d.falta_filmar().len();
        d.marcar_gravado(&r(1, 1, 1), 1).unwrap();
        d.arrumar_bruto(&r(1, 2, 1), "/d/b.mp4").unwrap();
        let f = d.falta_filmar();
        assert_eq!(f.len(), total - 1);
        let c11 = f.iter().find(|x| x.peca_id == "exemplo-1" && x.cena == 1 && x.plano == 1).unwrap();
        assert_eq!(c11.estado, "gravado, bruto por importar");
        assert!(d.desmarcar(&r(1, 1, 1)).unwrap());
        assert!(!d.desmarcar(&r(1, 2, 1)).unwrap()); // tem bruto: não se desmarca
    }
}
