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
    /// O roteiro do Hub de onde saíram as cenas (para refazer se mudar e ainda nada foi filmado).
    /// None = lista de exemplo ou feita à mão.
    #[serde(default)]
    pub roteiro_usado: Option<String>,
    /// Prazo da peça no Hub (AAAA-MM-DD), da fila da F3. None = sem prazo ou exemplo.
    #[serde(default)]
    pub prazo: Option<String>,
    /// A peça já não está na fila do Davi (entregue, aprovada…): a lista guarda-se mas não aparece.
    #[serde(default)]
    pub fora_da_fila: bool,
    /// Já se acrescentaram os planos de apoio (uma vez por peça; se o Davi os apagar, não voltam).
    #[serde(default)]
    pub apoio_acrescentado: bool,
}

/// Título da cena dos planos de apoio.
pub const TITULO_APOIO: &str = "Planos de apoio";

/// Os planos de apoio que cada peça leva por omissão (regra de gravação da casa): curtos, de 3 a 5 s.
const PLANOS_DE_APOIO: [&str; 5] = [
    "Produto fechado (3–5 s)",
    "Produto a abrir (3–5 s)",
    "Pincel a carregar (3–5 s)",
    "Mão a aplicar (3–5 s)",
    "Resultado à luz (3–5 s)",
];

fn cena_de_apoio(numero: u32) -> Cena {
    Cena {
        numero,
        titulo: TITULO_APOIO.to_string(),
        planos: PLANOS_DE_APOIO
            .iter()
            .enumerate()
            .map(|(i, d)| Plano { numero: i as u32 + 1, descricao: d.to_string(), takes: vec![] })
            .collect(),
    }
}

/// Cenas do roteiro (se houver) e, no fim, a cena dos planos de apoio.
fn cenas_novas(roteiro: Option<&str>) -> Vec<Cena> {
    let mut c = roteiro.map(cenas_do_roteiro).unwrap_or_default();
    c.push(cena_de_apoio(c.len() as u32 + 1));
    c
}

/// O que a fila do Hub (F3) dá de cada peça de vídeo.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PecaParaPlanos {
    pub id: String,
    pub titulo: String,
    pub roteiro: Option<String>,
    #[serde(default)]
    pub prazo: Option<String>,
}

/// Cenas a partir do roteiro do Hub, que é texto livre: **uma cena por parágrafo** (separados por
/// linha em branco), com um plano que leva o texto do parágrafo. Proposta provisória da F3/mãe
/// (21/12/2026) — o Hub não tem roteiro por cenas. Roteiro vazio = lista vazia (o Davi acrescenta à mão).
pub fn cenas_do_roteiro(roteiro: &str) -> Vec<Cena> {
    let texto = roteiro.replace("\r\n", "\n").replace('\r', "\n");
    let mut paragrafos: Vec<String> = Vec::new();
    let mut atual: Vec<&str> = Vec::new();
    for linha in texto.lines() {
        if linha.trim().is_empty() {
            if !atual.is_empty() {
                paragrafos.push(atual.join(" "));
                atual.clear();
            }
        } else {
            atual.push(linha.trim());
        }
    }
    if !atual.is_empty() {
        paragrafos.push(atual.join(" "));
    }
    paragrafos
        .iter()
        .enumerate()
        .map(|(i, p)| {
            let primeira = texto_curto(p.split(['.', '!', '?', ':']).next().unwrap_or(p), 48);
            Cena {
                numero: i as u32 + 1,
                titulo: primeira,
                planos: vec![Plano { numero: 1, descricao: texto_curto(p, 140), takes: vec![] }],
            }
        })
        .collect()
}

/// Corta numa palavra e acaba em «…» se passar do máximo de caracteres.
fn texto_curto(t: &str, max: usize) -> String {
    let t = t.split_whitespace().collect::<Vec<_>>().join(" ");
    if t.chars().count() <= max {
        return t;
    }
    let cortado: String = t.chars().take(max).collect();
    let ate = cortado.rfind(' ').filter(|&i| i > max / 2).unwrap_or(cortado.len());
    format!("{}…", cortado[..ate].trim_end_matches([',', ';', ' ']))
}

/// Um bruto importado em que não se encontrou QR: fica à espera de ser arrumado à mão.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct BrutoPorArrumar {
    pub caminho: String,
    pub motivo: String,
    /// O nome do ficheiro segue o padrão `AAAAMMDD_rubrica_peça_take` (None se não seguir).
    #[serde(default)]
    pub nome: Option<super::nome::NomeDoBruto>,
    /// Peça e take propostos pelo nome, quando a peça do nome corresponde a uma (e só uma) peça da fila.
    #[serde(default)]
    pub proposta: Option<Proposta>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Proposta {
    pub peca_id: String,
    pub peca_titulo: String,
    pub take: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct Dados {
    pub listas: Vec<ListaDePlanos>,
    #[serde(default)]
    pub por_arrumar: Vec<BrutoPorArrumar>,
    /// Brutos que começam com silêncio da sala: caminho → trecho (amostra de ruído para o áudio).
    #[serde(default)]
    pub amostras_de_ruido: std::collections::BTreeMap<String, super::ruido::Trecho>,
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
    /// Prazo da peça (AAAA-MM-DD) ou None.
    pub prazo: Option<String>,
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

impl ListaDePlanos {
    fn tem_takes(&self) -> bool {
        self.cenas.iter().any(|c| c.planos.iter().any(|p| !p.takes.is_empty()))
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum ErroEditar {
    NaoExiste,
    TemTakes,
    TextoVazio,
}

impl std::fmt::Display for ErroEditar {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            ErroEditar::NaoExiste => "essa cena ou plano já não existe",
            ErroEditar::TemTakes => "já tem takes gravados: não se apaga (o QR filmado aponta para ela)",
            ErroEditar::TextoVazio => "escreve o texto",
        })
    }
}

impl Dados {
    /// Junta as peças de vídeo da fila do Hub. Peça nova → lista a partir do roteiro.
    /// Peça que já existe: actualiza o título; refaz as cenas só se o roteiro mudou, a lista veio do
    /// roteiro e ainda não há nenhum take (nunca se perde o que o Davi filmou ou escreveu à mão).
    /// Os exemplos inventados saem quando chega a primeira peça verdadeira, se não tiverem takes.
    /// Devolve se mudou alguma coisa.
    pub fn juntar_pecas(&mut self, pecas: &[PecaParaPlanos]) -> bool {
        let antes = self.listas.clone();
        if !pecas.is_empty() {
            self.listas.retain(|l| !(l.peca_id.starts_with("exemplo-") && !l.tem_takes()));
        }
        for p in pecas {
            let roteiro = p.roteiro.clone().filter(|r| !r.trim().is_empty());
            match self.listas.iter_mut().find(|l| l.peca_id == p.id) {
                Some(l) => {
                    l.peca_titulo = p.titulo.clone();
                    l.prazo = p.prazo.clone();
                    l.fora_da_fila = false;
                    // Ainda não mexida à mão: veio do roteiro, ou só tem os planos de apoio por omissão.
                    let veio_do_roteiro =
                        l.roteiro_usado.is_some() || l.cenas.iter().all(|c| c.titulo == TITULO_APOIO);
                    if veio_do_roteiro && !l.tem_takes() && roteiro.is_some() && l.roteiro_usado != roteiro {
                        l.cenas = cenas_novas(roteiro.as_deref());
                        l.roteiro_usado = roteiro;
                        l.apoio_acrescentado = true;
                    }
                    // Listas de antes dos planos de apoio: acrescentam-se uma vez, no fim.
                    if !l.apoio_acrescentado {
                        let n = l.cenas.iter().map(|c| c.numero).max().unwrap_or(0) + 1;
                        l.cenas.push(cena_de_apoio(n));
                        l.apoio_acrescentado = true;
                    }
                }
                None => self.listas.push(ListaDePlanos {
                    peca_id: p.id.clone(),
                    peca_titulo: p.titulo.clone(),
                    cenas: cenas_novas(roteiro.as_deref()),
                    roteiro_usado: roteiro,
                    prazo: p.prazo.clone(),
                    fora_da_fila: false,
                    apoio_acrescentado: true,
                }),
            }
        }
        if !pecas.is_empty() {
            for l in self.listas.iter_mut() {
                if !l.peca_id.starts_with("exemplo-") && !pecas.iter().any(|p| p.id == l.peca_id) {
                    l.fora_da_fila = true;
                }
            }
            // A ordem da fila (por prazo); as que saíram da fila vão para o fim.
            let posicao = |id: &str| pecas.iter().position(|p| p.id == id).unwrap_or(usize::MAX);
            self.listas.sort_by_key(|l| posicao(&l.peca_id));
        }
        self.actualizar_propostas();
        self.listas != antes
    }

    fn lista_mut(&mut self, peca_id: &str) -> Result<&mut ListaDePlanos, ErroEditar> {
        self.listas.iter_mut().find(|l| l.peca_id == peca_id).ok_or(ErroEditar::NaoExiste)
    }

    /// Cena nova no fim, com um plano. Não se renumera nada: uma cena com takes nunca se apaga,
    /// por isso um QR já filmado aponta sempre para a mesma cena.
    pub fn adicionar_cena(&mut self, peca_id: &str, titulo: &str) -> Result<u32, ErroEditar> {
        let titulo = titulo.trim();
        if titulo.is_empty() {
            return Err(ErroEditar::TextoVazio);
        }
        let l = self.lista_mut(peca_id)?;
        let numero = l.cenas.iter().map(|c| c.numero).max().unwrap_or(0) + 1;
        l.cenas.push(Cena {
            numero,
            titulo: titulo.to_string(),
            planos: vec![Plano { numero: 1, descricao: "Plano geral".into(), takes: vec![] }],
        });
        l.roteiro_usado = None; // mexida à mão: o roteiro já não a refaz
        Ok(numero)
    }

    pub fn adicionar_plano(&mut self, peca_id: &str, cena: u32, descricao: &str) -> Result<u32, ErroEditar> {
        let descricao = descricao.trim();
        if descricao.is_empty() {
            return Err(ErroEditar::TextoVazio);
        }
        let l = self.lista_mut(peca_id)?;
        l.roteiro_usado = None;
        let c = l.cenas.iter_mut().find(|c| c.numero == cena).ok_or(ErroEditar::NaoExiste)?;
        let numero = c.planos.iter().map(|p| p.numero).max().unwrap_or(0) + 1;
        c.planos.push(Plano { numero, descricao: descricao.to_string(), takes: vec![] });
        Ok(numero)
    }

    /// Muda o título da cena (plano = None) ou a descrição de um plano.
    pub fn mudar_texto(&mut self, peca_id: &str, cena: u32, plano: Option<u32>, texto: &str) -> Result<(), ErroEditar> {
        let texto = texto.trim();
        if texto.is_empty() {
            return Err(ErroEditar::TextoVazio);
        }
        let l = self.lista_mut(peca_id)?;
        l.roteiro_usado = None;
        let c = l.cenas.iter_mut().find(|c| c.numero == cena).ok_or(ErroEditar::NaoExiste)?;
        match plano {
            None => c.titulo = texto.to_string(),
            Some(n) => c.planos.iter_mut().find(|p| p.numero == n).ok_or(ErroEditar::NaoExiste)?.descricao = texto.to_string(),
        }
        Ok(())
    }

    /// Apaga a cena (plano = None) ou um plano — só se não tiver nenhum take.
    pub fn remover(&mut self, peca_id: &str, cena: u32, plano: Option<u32>) -> Result<(), ErroEditar> {
        let l = self.lista_mut(peca_id)?;
        let ci = l.cenas.iter().position(|c| c.numero == cena).ok_or(ErroEditar::NaoExiste)?;
        match plano {
            None => {
                if l.cenas[ci].planos.iter().any(|p| !p.takes.is_empty()) {
                    return Err(ErroEditar::TemTakes);
                }
                l.cenas.remove(ci);
            }
            Some(n) => {
                let c = &mut l.cenas[ci];
                let pi = c.planos.iter().position(|p| p.numero == n).ok_or(ErroEditar::NaoExiste)?;
                if !c.planos[pi].takes.is_empty() {
                    return Err(ErroEditar::TemTakes);
                }
                c.planos.remove(pi);
            }
        }
        l.roteiro_usado = None;
        Ok(())
    }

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

    pub fn guardar_amostra(&mut self, caminho: &str, amostra: Option<super::ruido::Trecho>) {
        match amostra {
            Some(t) => {
                self.amostras_de_ruido.insert(caminho.to_string(), t);
            }
            None => {
                self.amostras_de_ruido.remove(caminho);
            }
        }
    }

    pub fn juntar_por_arrumar(&mut self, caminho: &str, motivo: &str) {
        if let Some(b) = self.por_arrumar.iter_mut().find(|b| b.caminho == caminho) {
            b.motivo = motivo.to_string();
        } else {
            self.por_arrumar.push(BrutoPorArrumar {
                caminho: caminho.to_string(),
                motivo: motivo.to_string(),
                nome: None,
                proposta: None,
            });
        }
        self.actualizar_propostas();
    }

    /// Lê o nome de cada bruto por arrumar e propõe peça e take (as peças da fila mudam, por isso refaz-se).
    pub fn actualizar_propostas(&mut self) {
        let listas = &self.listas;
        for b in self.por_arrumar.iter_mut() {
            b.nome = super::nome::ler_nome(&b.caminho);
            b.proposta = b.nome.as_ref().and_then(|n| {
                let mut iguais = listas.iter().filter(|l| !l.fora_da_fila && super::nome::corresponde(&n.peca, &l.peca_titulo));
                let l = iguais.next()?;
                if iguais.next().is_some() {
                    return None; // mais do que uma peça: não se adivinha
                }
                Some(Proposta { peca_id: l.peca_id.clone(), peca_titulo: l.peca_titulo.clone(), take: n.take })
            });
        }
    }

    /// Planos sem nenhum bruto, por peça e cena. É a lista «Falta filmar» da fila do editor.
    pub fn falta_filmar(&self) -> Vec<FaltaFilmar> {
        let mut v = Vec::new();
        for l in self.listas.iter().filter(|l| !l.fora_da_fila) {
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
                        prazo: l.prazo.clone(),
                    });
                }
            }
        }
        // Prazo mais próximo primeiro (AAAA-MM-DD ordena como texto); sem prazo no fim. A ordem dentro de
        // cada peça (cena, plano) mantém-se — a ordenação é estável.
        v.sort_by(|a, b| match (&a.prazo, &b.prazo) {
            (Some(x), Some(y)) => x.cmp(y),
            (Some(_), None) => std::cmp::Ordering::Less,
            (None, Some(_)) => std::cmp::Ordering::Greater,
            (None, None) => std::cmp::Ordering::Equal,
        });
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
                roteiro_usado: None,
                prazo: None,
                fora_da_fila: false,
                apoio_acrescentado: false,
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
                roteiro_usado: None,
                prazo: None,
                fora_da_fila: false,
                apoio_acrescentado: false,
            },
        ],
        por_arrumar: vec![],
        amostras_de_ruido: Default::default(),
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
    fn roteiro_uma_cena_por_paragrafo() {
        let r = "Gancho: mostra o erro mais comum.\nCom a mão em grande plano.\r\n\r\n  \nExplica porque acontece.\n\n\n";
        let c = cenas_do_roteiro(r);
        assert_eq!(c.len(), 2);
        assert_eq!(c[0].titulo, "Gancho");
        assert_eq!(c[0].planos[0].descricao, "Gancho: mostra o erro mais comum. Com a mão em grande plano.");
        assert_eq!(c[1].numero, 2);
        assert!(cenas_do_roteiro("  \n\n ").is_empty());
        let longo = "palavra ".repeat(60);
        let d = &cenas_do_roteiro(&longo)[0].planos[0].descricao;
        assert!(d.ends_with('…') && d.chars().count() <= 141);
    }

    #[test]
    fn juntar_pecas_nao_pisa_o_que_foi_filmado() {
        let mut d = dados_de_exemplo();
        let p = |r: Option<&str>| PecaParaPlanos { id: "hub-1".into(), titulo: "Reel".into(), roteiro: r.map(Into::into), prazo: None };
        assert!(d.juntar_pecas(&[p(None)]));
        assert!(d.listas.iter().all(|l| !l.peca_id.starts_with("exemplo-")), "exemplos saem");
        // sem roteiro: só os planos de apoio
        let l = d.lista("hub-1").unwrap();
        assert_eq!(l.cenas.len(), 1);
        assert_eq!(l.cenas[0].titulo, TITULO_APOIO);
        assert_eq!(l.cenas[0].planos.len(), 5);
        // o roteiro chega depois: refaz, com os planos de apoio no fim
        assert!(d.juntar_pecas(&[p(Some("A.\n\nB."))]));
        let l = d.lista("hub-1").unwrap();
        assert_eq!(l.cenas.len(), 3);
        assert_eq!((l.cenas[2].numero, l.cenas[2].titulo.as_str()), (3, TITULO_APOIO));
        assert!(!d.juntar_pecas(&[p(Some("A.\n\nB."))]), "igual: não muda");
        // filmou-se: o roteiro novo já não mexe
        let r = RefClaquete { peca_id: "hub-1".into(), cena: 1, plano: 1, take: 1 };
        d.marcar_gravado(&r, 1).unwrap();
        d.juntar_pecas(&[p(Some("Outro roteiro."))]);
        assert_eq!(d.lista("hub-1").unwrap().cenas.len(), 3);
        // apagados à mão, os planos de apoio não voltam
        d.remover("hub-1", 3, None).unwrap();
        d.juntar_pecas(&[p(Some("Outro roteiro."))]);
        assert!(d.lista("hub-1").unwrap().cenas.iter().all(|c| c.titulo != TITULO_APOIO));
    }

    #[test]
    fn falta_filmar_por_prazo_e_so_da_fila() {
        let mut d = Dados::default();
        let pc = |id: &str, prazo: Option<&str>| PecaParaPlanos {
            id: id.into(),
            titulo: id.into(),
            roteiro: Some("Um.\n\nDois.".into()),
            prazo: prazo.map(Into::into),
        };
        d.juntar_pecas(&[pc("tarde", Some("2026-12-30")), pc("sem", None), pc("cedo", Some("2026-12-22"))]);
        let f = d.falta_filmar();
        let ordem: Vec<(&str, u32)> = f.iter().filter(|x| x.cena < 3).map(|x| (x.peca_id.as_str(), x.cena)).collect();
        assert_eq!(ordem, vec![("cedo", 1), ("cedo", 2), ("tarde", 1), ("tarde", 2), ("sem", 1), ("sem", 2)]);
        assert_eq!(f.len(), 3 * (2 + 5), "cada peça: 2 cenas do roteiro + 5 planos de apoio");
        assert_eq!(f[0].prazo.as_deref(), Some("2026-12-22"));
        // «cedo» sai da fila (entregue): deixa de aparecer, mas a lista guarda-se
        d.juntar_pecas(&[pc("tarde", Some("2026-12-30")), pc("sem", None)]);
        assert!(d.falta_filmar().iter().all(|x| x.peca_id != "cedo"));
        assert!(d.lista("cedo").unwrap().fora_da_fila);
        // volta à fila (alterações pedidas): aparece outra vez
        d.juntar_pecas(&[pc("cedo", Some("2026-12-22"))]);
        assert!(!d.lista("cedo").unwrap().fora_da_fila);
    }

    #[test]
    fn listas_antigas_recebem_os_planos_de_apoio_uma_vez() {
        let mut d = Dados::default();
        let pc = PecaParaPlanos { id: "x".into(), titulo: "x".into(), roteiro: None, prazo: None };
        d.listas.push(ListaDePlanos {
            peca_id: "x".into(),
            peca_titulo: "x".into(),
            cenas: vec![Cena { numero: 4, titulo: "Feita à mão".into(), planos: vec![] }],
            roteiro_usado: None,
            prazo: None,
            fora_da_fila: false,
            apoio_acrescentado: false,
        });
        d.juntar_pecas(&[pc.clone()]);
        d.juntar_pecas(&[pc]);
        let l = d.lista("x").unwrap();
        assert_eq!(l.cenas.len(), 2);
        assert_eq!((l.cenas[1].numero, l.cenas[1].planos.len()), (5, 5));
    }

    #[test]
    fn propoe_peca_e_take_pelo_nome() {
        let mut d = dados_de_exemplo(); // «Story de exemplo · Cor nova», «Reel de exemplo · Unhas de gel»
        d.juntar_por_arrumar("E:\\b\\20270105_NaMao_CorNova_T3.MP4", "sem claquete");
        d.juntar_por_arrumar("E:\\b\\20270105_NaMao_Exemplo_T1.MP4", "sem claquete");
        d.juntar_por_arrumar("E:\\b\\C0042.MP4", "sem claquete");
        let p = &d.por_arrumar;
        assert_eq!(p[0].proposta, Some(Proposta { peca_id: "exemplo-2".into(), peca_titulo: "Story de exemplo · Cor nova".into(), take: 3 }));
        assert!(p[1].nome.is_some() && p[1].proposta.is_none(), "duas peças com «exemplo»: não adivinha");
        assert!(p[2].nome.is_none() && p[2].proposta.is_none());
    }

    #[test]
    fn editar_a_mao() {
        let mut d = dados_de_exemplo();
        let n = d.adicionar_cena("exemplo-1", "Extra").unwrap();
        assert_eq!(n, 5);
        assert_eq!(d.adicionar_plano("exemplo-1", n, "De lado").unwrap(), 2);
        assert_eq!(d.adicionar_cena("exemplo-1", "  "), Err(ErroEditar::TextoVazio));
        d.mudar_texto("exemplo-1", n, Some(2), "De lado, devagar").unwrap();
        d.marcar_gravado(&r(5, 2, 1), 1).unwrap();
        assert_eq!(d.remover("exemplo-1", 5, Some(2)), Err(ErroEditar::TemTakes));
        assert_eq!(d.remover("exemplo-1", 5, None), Err(ErroEditar::TemTakes));
        d.remover("exemplo-1", 5, Some(1)).unwrap();
        // números não se reaproveitam
        d.desmarcar(&r(5, 2, 1)).unwrap();
        d.remover("exemplo-1", 5, None).unwrap();
        assert_eq!(d.adicionar_cena("exemplo-1", "Outra").unwrap(), 5);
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
