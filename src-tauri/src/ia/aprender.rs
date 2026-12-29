//! Aprender com o que o Davi muda: a mesma mudança às escolhas da IA em três vídeos dá uma pergunta, e só com um «sim»
//! passa a ser regra. Fica neste computador (`aprendido.json`), nunca vai para o Hub nem para a IA.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::Manager;

use super::montar::{self, Montado, Montagem, Pedaco};
use super::objectivo;
use crate::corte::sugerir::Afinacao;
use crate::projecto::ia::Decisao;
use crate::projecto::{EstadoSugestao, Projecto};

/// Em quantos vídeos a mesma mudança tem de aparecer para se perguntar.
const VEZES: usize = 3;

pub const ORDEM: &str = "ordem";
pub const APARAR: &str = "aparar";
pub const SILENCIO: &str = "silencio";
pub const PAUSAS: &str = "pausas";
/// Seguida do nome da marca, no `habito` da escolha; nas regras, `marca:tirar:x` ou `marca:ficar:x`.
pub const MARCA: &str = "marca:";
const MARCA_TIRAR: &str = "marca:tirar:";
const MARCA_FICAR: &str = "marca:ficar:";

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Caderno {
    /// O que o Davi mudou em cada projecto.
    vistos: BTreeMap<String, BTreeSet<String>>,
    /// As regras a que disse que sim.
    regras: BTreeSet<String>,
    /// Projectos que já não contam para uma mudança: disse que não, ou mandou esquecer.
    gastos: BTreeMap<String, BTreeSet<String>>,
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Linha {
    pub chave: String,
    pub frase: String,
}

/// Para o ecrã: o que falta perguntar e o que já se aprendeu.
#[derive(Debug, Serialize)]
pub struct Aprendido {
    pub perguntas: Vec<Linha>,
    pub regras: Vec<Linha>,
}

/// O que o Davi mudou às escolhas da IA neste projecto, com o objectivo à frente (`humor/pausas`): o que ele quer numa piada
/// não vale para uma aula.
fn mudou(p: &Projecto) -> BTreeSet<String> {
    let codigo = &objectivo::do_projecto(p).codigo;
    let estados = |d: &Decisao| -> Vec<EstadoSugestao> { p.corte.sugestoes.iter().filter(|s| d.sugestao_ids.contains(&s.id)).map(|s| s.estado).collect() };
    p.ia.decisoes
        .iter()
        .filter(|d| !d.habito.is_empty() && d.estado != "pergunta")
        .filter_map(|d| match d.habito.strip_prefix(MARCA) {
            Some(marca) => {
                let (marca, e) = (super::ver::etiqueta(marca), estados(d));
                if e.is_empty() || marca.is_empty() {
                    None
                } else if e.iter().all(|x| *x == EstadoSugestao::Aceite) {
                    Some(format!("{MARCA_TIRAR}{marca}"))
                } else if e.iter().all(|x| *x == EstadoSugestao::Recusada) {
                    Some(format!("{MARCA_FICAR}{marca}"))
                } else {
                    None
                }
            }
            None => (d.estado == "desfeita").then(|| d.habito.clone()),
        })
        .map(|h| format!("{codigo}/{h}"))
        .collect()
}

fn contraria(chave: &str) -> Option<String> {
    let (o, h) = partir(chave);
    let outra = h.strip_prefix(MARCA_TIRAR).map(|m| format!("{MARCA_FICAR}{m}")).or_else(|| h.strip_prefix(MARCA_FICAR).map(|m| format!("{MARCA_TIRAR}{m}")))?;
    Some(format!("{o}/{outra}"))
}

/// `humor/pausas` → (`humor`, `pausas`). Sem objectivo, é de antes de os haver: eram vídeos de técnica.
fn partir(chave: &str) -> (&str, &str) {
    chave.split_once('/').unwrap_or(("tecnica", chave))
}

fn de_que(objectivo: &str) -> String {
    match objectivo {
        "outro" => "sem objectivo definido".into(),
        o => format!("de «{}»", objectivo::ficha(o).nome),
    }
}

fn regra(chave: &str) -> Option<String> {
    let (o, chave) = partir(chave);
    let frase = Some(match chave {
        ORDEM => "Deixar os planos pela ordem em que foram filmados.".into(),
        APARAR => "Não encurtar os planos sem fala.".into(),
        SILENCIO => "Tirar os momentos em silêncio, mesmo com trabalho à vista.".into(),
        PAUSAS => "Deixar as pausas entre as frases.".into(),
        _ => match (chave.strip_prefix(MARCA_TIRAR), chave.strip_prefix(MARCA_FICAR)) {
            (Some(m), _) => format!("Tirar os planos onde se lê «{m}»."),
            (_, Some(m)) => format!("Deixar os planos onde se lê «{m}», sem perguntar."),
            _ => return None,
        },
    });
    frase.map(|f: String| format!("Nos vídeos {}: {}", de_que(o), minuscula(&f)))
}

fn minuscula(t: &str) -> String {
    let mut c = t.chars();
    c.next().map(|p| p.to_lowercase().collect::<String>() + c.as_str()).unwrap_or_default()
}

fn pergunta(chave: &str, n: usize) -> Option<String> {
    let (o, chave) = partir(chave);
    let n = format!("{n} vídeos {}", de_que(o));
    Some(match chave {
        ORDEM => format!("Em {n} desfizeste a ordem que a IA escolheu. Passo a deixar os planos pela ordem em que foram filmados?"),
        APARAR => format!("Em {n} voltaste a pôr inteiros os planos sem fala. Passo a não os encurtar?"),
        SILENCIO => format!("Em {n} tiraste os momentos em silêncio que a IA guardou. Passo a tirá-los sempre?"),
        PAUSAS => format!("Em {n} voltaste a pôr as pausas. Passo a deixá-las?"),
        _ => match (chave.strip_prefix(MARCA_TIRAR), chave.strip_prefix(MARCA_FICAR)) {
            (Some(m), _) => format!("Em {n} tiraste os planos onde se lê «{m}». Passo a tirá-los sempre?"),
            (_, Some(m)) => format!("Em {n} deixaste os planos onde se lê «{m}». Passo a deixá-los sem perguntar?"),
            _ => return None,
        },
    })
}

impl Caderno {
    fn regras_de(&self, codigo: &str) -> BTreeSet<String> {
        self.regras.iter().map(|r| partir(r)).filter(|(o, _)| *o == codigo).map(|(_, h)| h.to_string()).collect()
    }

    /// As chaves de antes de haver objectivos passam a dizê-lo.
    fn acertar(&mut self) {
        let nova = |c: String| { let (o, h) = partir(&c); format!("{o}/{h}") };
        self.regras = std::mem::take(&mut self.regras).into_iter().map(nova).collect();
        self.gastos = std::mem::take(&mut self.gastos).into_iter().map(|(c, p)| (nova(c), p)).collect();
        for m in self.vistos.values_mut() {
            *m = std::mem::take(m).into_iter().map(nova).collect();
        }
    }

    /// Quantos projectos contam para esta mudança.
    fn vezes(&self, chave: &str) -> usize {
        let gastos = self.gastos.get(chave);
        self.vistos.iter().filter(|(p, m)| m.contains(chave) && !gastos.is_some_and(|g| g.contains(*p))).count()
    }

    /// Devolve `true` se há alguma coisa a guardar.
    fn ver(&mut self, p: &Projecto) -> bool {
        let m = mudou(p);
        if self.vistos.get(&p.id).cloned().unwrap_or_default() == m {
            return false;
        }
        if m.is_empty() { self.vistos.remove(&p.id) } else { self.vistos.insert(p.id.clone(), m) };
        true
    }

    fn responder(&mut self, chave: &str, sim: bool) {
        if sim && regra(chave).is_some() {
            self.regras.insert(chave.into());
            if let Some(c) = contraria(chave) {
                self.regras.remove(&c);
            }
        } else {
            self.esquecer(chave);
        }
    }

    /// A regra deixa de valer, e só volta a ser pergunta com três vídeos novos.
    fn esquecer(&mut self, chave: &str) {
        self.regras.remove(chave);
        let com: Vec<String> = self.vistos.iter().filter(|(_, m)| m.contains(chave)).map(|(p, _)| p.clone()).collect();
        self.gastos.entry(chave.into()).or_default().extend(com);
    }

    fn para_o_ecra(&self) -> Aprendido {
        let chaves: BTreeSet<&String> = self.vistos.values().flatten().collect();
        let perguntas = chaves
            .into_iter()
            .filter(|c| !self.regras.contains(*c))
            // Quem ora tira ora deixa a mesma marca não tem um hábito.
            .filter(|c| contraria(c).is_none_or(|o| self.vezes(&o) == 0 && !self.regras.contains(&o)))
            .filter_map(|c| {
                let n = self.vezes(c);
                (n >= VEZES).then(|| pergunta(c, n)).flatten().map(|frase| Linha { chave: c.clone(), frase })
            })
            .collect();
        Aprendido { perguntas, regras: self.regras.iter().filter_map(|c| regra(c).map(|frase| Linha { chave: c.clone(), frase })).collect() }
    }
}

// ───────────────────────── Aplicar na montagem ─────────────────────────

/// Acerta a resposta da IA ao que o Davi costuma querer, antes de se escreverem as escolhas.
pub fn antes(m: &mut Montagem, v: &[Pedaco], regras: &BTreeSet<String>) {
    if regras.contains(SILENCIO) {
        let sem: Vec<u32> = m.ordem.iter().copied().filter(|&i| (i as usize).checked_sub(1).and_then(|i| v.get(i)).is_some_and(|x| x.pausa.is_none())).collect();
        if !sem.is_empty() {
            m.ordem = sem;
        }
    }
    if regras.contains(ORDEM) {
        m.ordem.sort_unstable();
    }
    if regras.contains(APARAR) {
        m.aparar.clear();
    }
}

/// O que só se acerta depois de as escolhas estarem escritas: as pausas e as perguntas sobre marcas. Cada uma fica como uma
/// escolha feita, que se desfaz como as outras.
pub fn depois(p: &Projecto, montado: &mut Montado, regras: &BTreeSet<String>, a: &Afinacao) {
    for i in 0..montado.decisoes.len() {
        let d = &montado.decisoes[i];
        let (titulo, fez, estado) = if d.habito == PAUSAS && d.estado == "feita" && regras.contains(PAUSAS) {
            ("Deixei as pausas".to_string(), "Costumas deixá-las.", EstadoSugestao::Recusada)
        } else if let Some(marca) = d.habito.strip_prefix(MARCA).filter(|_| d.estado == "pergunta") {
            let m = super::ver::etiqueta(marca);
            if regras.contains(&format!("{MARCA_TIRAR}{m}")) {
                (format!("Tirei onde se lê «{marca}»"), "Costumas tirar estes planos.", EstadoSugestao::Aceite)
            } else if regras.contains(&format!("{MARCA_FICAR}{m}")) {
                (format!("Deixei onde se lê «{marca}»"), "Costumas deixar estes planos.", EstadoSugestao::Recusada)
            } else {
                continue;
            }
        } else {
            continue;
        };
        let ids = d.sugestao_ids.clone();
        let mut sugestoes = montado.sugestoes.clone();
        for s in sugestoes.iter_mut().filter(|s| ids.contains(&s.id)) {
            s.estado = estado;
        }
        if estado == EstadoSugestao::Aceite {
            let mut q = p.clone();
            q.corte.sugestoes = sugestoes.clone();
            if montar::duracao_ms(&q, a) == 0 {
                continue; // tirava tudo: fica a pergunta
            }
        }
        montado.sugestoes = sugestoes;
        let d = &mut montado.decisoes[i];
        // Sem `habito`: o que o editor fez por regra não conta como mais uma vez.
        (d.titulo, d.fez, d.estado, d.habito) = (titulo, format!("{fez} Podes mandar esquecer isto em «O meu trabalho»."), "feita".into(), String::new());
    }
}

// ───────────────────────── Guardar ─────────────────────────

static UM_DE_CADA_VEZ: Mutex<()> = Mutex::new(());

fn ficheiro(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("aprendido.json"))
}

fn ler(f: &Path) -> Result<Caderno, String> {
    match std::fs::read_to_string(f) {
        // Um ficheiro estragado não se escreve por cima sem se dizer.
        Ok(t) => serde_json::from_str(&t).map_err(|e| format!("o que a IA aprendeu não se consegue ler ({e})")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Caderno::default()),
        Err(e) => Err(format!("não consegui ler o que a IA aprendeu: {e}")),
    }
}

fn com<T>(f: &Path, mudar: impl FnOnce(&mut Caderno) -> (bool, T)) -> Result<(Aprendido, T), String> {
    let _eu = UM_DE_CADA_VEZ.lock().unwrap_or_else(|e| e.into_inner());
    let mut c = ler(f)?;
    c.acertar();
    let (guardar, r) = mudar(&mut c);
    if guardar {
        super::guardado::escrever(f, &c).map_err(|e| format!("não consegui guardar o que a IA aprendeu: {e}"))?;
    }
    Ok((c.para_o_ecra(), r))
}

/// As regras em vigor para este objectivo, já sem ele à frente. Sem as conseguir ler, monta-se sem elas.
pub fn regras(app: &tauri::AppHandle, codigo: &str) -> BTreeSet<String> {
    ficheiro(app).and_then(|f| com(&f, |c| (false, c.regras_de(codigo)))).map(|x| x.1).unwrap_or_default()
}

/// O que já se aprendeu; com um projecto, repara antes no que o Davi lá mudou.
#[tauri::command]
pub fn ia_aprendido(app: tauri::AppHandle, projecto: Option<Projecto>) -> Result<Aprendido, String> {
    com(&ficheiro(&app)?, |c| (projecto.is_some_and(|p| c.ver(&p)), ())).map(|x| x.0)
}

#[tauri::command]
pub fn ia_aprender(app: tauri::AppHandle, chave: String, sim: bool) -> Result<Aprendido, String> {
    com(&ficheiro(&app)?, |c| (true, c.responder(&chave, sim))).map(|x| x.0)
}

#[tauri::command]
pub fn ia_esquecer(app: tauri::AppHandle, chave: String) -> Result<Aprendido, String> {
    com(&ficheiro(&app)?, |c| (true, c.esquecer(&chave))).map(|x| x.0)
}

#[cfg(test)]
mod testes {
    use super::super::montar::testes::{com, exemplo, montado, resposta};
    use super::*;
    use crate::projecto::{Sugestao, TipoSugestao};

    fn a() -> Afinacao {
        Afinacao::default()
    }
    /// Um vídeo em que o Davi mudou estas escolhas; numa marca, `true` = tirou.
    fn video(id: &str, desfez: &[&str], marca: Option<(&str, bool)>) -> Projecto {
        let mut p = crate::projecto::novo("x", None);
        p.id = id.into();
        p.objectivo.codigo = "tecnica".into();
        p.ia.decisoes = desfez.iter().map(|h| Decisao { habito: h.to_string(), estado: "desfeita".into(), ..Default::default() }).collect();
        if let Some((m, tirou)) = marca {
            let estado = if tirou { EstadoSugestao::Aceite } else { EstadoSugestao::Recusada };
            p.corte.sugestoes.push(Sugestao { id: "s".into(), tipo: TipoSugestao::Plano, bruto_id: "b".into(), inicio_ms: 0, fim_ms: 1, motivo: String::new(), estado });
            p.ia.decisoes.push(Decisao { habito: format!("{MARCA}{m}"), estado: "feita".into(), sugestao_ids: vec!["s".into()], ..Default::default() });
        }
        p
    }
    fn perguntas(c: &Caderno) -> Vec<String> {
        c.para_o_ecra().perguntas.into_iter().map(|l| l.chave).collect()
    }

    #[test]
    fn pergunta_a_terceira_e_so_uma_vez_por_video() {
        let mut c = Caderno::default();
        for id in ["1", "2", "2", "2"] {
            c.ver(&video(id, &[ORDEM], None));
        }
        assert!(perguntas(&c).is_empty(), "são só dois vídeos");
        assert!(c.ver(&video("3", &[ORDEM, APARAR], None)));
        assert!(!c.ver(&video("3", &[ORDEM, APARAR], None)), "nada mudou, não se grava");
        assert_eq!(perguntas(&c), ["tecnica/ordem"]);
        // Voltou a pôr a ordem da IA num deles: já não são três.
        c.ver(&video("2", &[], None));
        assert!(perguntas(&c).is_empty());
    }

    #[test]
    fn o_nao_e_o_esquecer_so_voltam_com_tres_videos_novos() {
        let mut c = Caderno::default();
        for id in ["1", "2", "3"] {
            c.ver(&video(id, &[PAUSAS], None));
        }
        c.responder("tecnica/pausas", false);
        c.ver(&video("4", &[PAUSAS], None));
        assert!(perguntas(&c).is_empty() && c.regras.is_empty());
        for id in ["5", "6"] {
            c.ver(&video(id, &[PAUSAS], None));
        }
        assert_eq!(perguntas(&c), ["tecnica/pausas"]);
        c.responder("tecnica/pausas", true);
        assert!(perguntas(&c).is_empty());
        assert_eq!(c.para_o_ecra().regras[0].frase, "Nos vídeos de «Técnica passo a passo»: deixar as pausas entre as frases.");
        c.esquecer("tecnica/pausas");
        assert!(c.para_o_ecra().regras.is_empty() && perguntas(&c).is_empty());
        c.responder("inventada", true);
        assert!(c.regras.is_empty());
    }

    #[test]
    fn o_que_se_aprende_no_humor_nao_vale_para_as_aulas() {
        let mut c = Caderno::default();
        for (id, o) in [("1", "humor"), ("2", "humor"), ("3", "aula")] {
            let mut p = video(id, &[PAUSAS], None);
            p.objectivo.codigo = o.into();
            c.ver(&p);
        }
        assert!(perguntas(&c).is_empty(), "são três vídeos, mas só dois de humor");
        let mut p = video("4", &[PAUSAS], None);
        p.objectivo.codigo = "humor".into();
        c.ver(&p);
        assert_eq!(perguntas(&c), ["humor/pausas"]);
        assert!(c.para_o_ecra().perguntas[0].frase.starts_with("Em 3 vídeos de «Humor e tendência» voltaste"));
        c.responder("humor/pausas", true);
        assert_eq!((c.regras_de("humor").len(), c.regras_de("aula").len()), (1, 0));
        assert!(c.regras_de("humor").contains(PAUSAS));
        // Um caderno de antes de haver objectivos: era tudo técnica.
        let mut velho = Caderno { regras: [ORDEM.to_string()].into(), ..Default::default() };
        velho.acertar();
        assert!(velho.regras_de("tecnica").contains(ORDEM) && velho.regras_de("outro").is_empty());
    }

    #[test]
    fn numa_marca_conta_o_que_se_respondeu_e_quem_muda_de_ideias_nao_tem_habito() {
        let mut c = Caderno::default();
        for (id, m) in [("1", "Gelish"), ("2", "GELISH"), ("3", "gelish")] {
            c.ver(&video(id, &[], Some((m, true))));
        }
        assert_eq!(perguntas(&c), ["tecnica/marca:tirar:gelish"]);
        c.ver(&video("4", &[], Some(("Gelish", false))));
        assert!(perguntas(&c).is_empty());
    }

    #[test]
    fn as_regras_valem_na_montagem_e_desfazem_se() {
        let p = montar::sem_o_que_a_ia_pode_refazer(&exemplo(), &a());
        let v = montar::pedacos(&p, &a());
        let monta = |regras: &[&str]| {
            let r: BTreeSet<String> = regras.iter().map(|x| x.to_string()).collect();
            let mut m = resposta(&v);
            antes(&mut m, &v, &r);
            let mut feito = montar::aplicar(&p, &v, &m, true).unwrap();
            depois(&p, &mut feito, &r, &a());
            let q = com(&p, feito);
            crate::projecto::validar(&q).unwrap();
            q
        };
        let habitos = |q: &Projecto| q.ia.decisoes.iter().map(|d| d.habito.clone()).filter(|h| !h.is_empty()).collect::<Vec<_>>();
        assert_eq!(habitos(&monta(&[])), ["marca:Gelish", ORDEM, APARAR, SILENCIO, PAUSAS]);
        assert_eq!(habitos(&monta(&[ORDEM, APARAR, SILENCIO])), ["marca:Gelish", PAUSAS]);
        assert_eq!(montado(&monta(&[ORDEM]))[0].0, "a");
        // As pausas ficam, e a escolha diz-se e desfaz-se como as outras.
        let q = monta(&[PAUSAS]);
        assert!(montar::duracao_ms(&q, &a()) > montar::duracao_ms(&monta(&[]), &a()));
        assert!(q.ia.decisoes.iter().any(|d| d.titulo == "Deixei as pausas" && d.estado == "feita"));
        // A marca já não se pergunta.
        let q = monta(&["marca:tirar:gelish"]);
        assert!(q.ia.decisoes.iter().all(|d| d.estado != "pergunta") && montado(&q).iter().all(|c| c.0 != "b"), "{:?}", montado(&q));
        let q = monta(&["marca:ficar:gelish"]);
        assert!(q.ia.decisoes.iter().all(|d| d.estado != "pergunta") && montado(&q)[0].0 == "b");
    }

    #[test]
    fn guarda_se_e_um_ficheiro_estragado_nao_se_perde() {
        let f = std::env::temp_dir().join(format!("hn-aprendido-{}/aprendido.json", crate::projecto::novo_id()));
        com_ficheiro(&f);
        std::fs::write(&f, "{estragado").unwrap();
        assert!(super::com(&f, |c| (true, c.esquecer(ORDEM))).is_err());
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "{estragado");
        std::fs::remove_dir_all(f.parent().unwrap()).unwrap();
    }
    fn com_ficheiro(f: &Path) {
        super::com(f, |c| (true, c.responder(ORDEM, true))).unwrap();
        assert_eq!(super::com(f, |_| (false, ())).unwrap().0.regras.len(), 1);
    }
}
