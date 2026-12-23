//! O que este computador está a fazer: uma fila para o trabalho pesado, e o que se mostra dela.
//!
//! Duas tarefas pesadas ao mesmo tempo não acabam mais cedo e deixam o visor aos soluços (o Diogo, 22/12/2026: «o cpu estava a
//! 100%»). Uma de cada vez: cópia leve, procura de planos, transcrição neste computador, seguir, exportar. A exportação passa à
//! frente das que esperam. As cópias para o Drive podem levar horas: só começam quando não há mais nada, e as outras não
//! esperam por elas. Todos os ffmpeg correm abaixo da prioridade normal (`ferramentas::comando`).
//!
//! 🔴 Quem precisar de outra tranca pede primeiro a vez e só depois a tranca: ao contrário, duas tarefas ficavam à espera uma da
//! outra.

use std::cell::Cell;
use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Condvar, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Peso {
    Normal,
    /// Pedido por quem está à espera do resultado: passa à frente.
    Urgente,
    /// Horas, em fundo.
    Longo,
}

struct Trabalho {
    id: u64,
    tipo: &'static str,
    de: String,
    /// `None` = à espera da IA: não ocupa o computador.
    peso: Option<Peso>,
    a_correr: bool,
    desde: Instant,
    fraccao: Option<f64>,
    nota: String,
}

/// Um trabalho acabado. `de` pode ter o nome de um ficheiro: não vai no «Copiar resultado».
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Feito {
    pub tipo: &'static str,
    pub de: String,
    pub segundos: f64,
    pub espera_da_ia: bool,
    pub nota: String,
}

#[derive(Default)]
struct Fila {
    seguinte: u64,
    trabalhos: Vec<Trabalho>,
    feitos: VecDeque<Feito>,
}
static FILA: Mutex<Fila> = Mutex::new(Fila { seguinte: 0, trabalhos: Vec::new(), feitos: VecDeque::new() });
static MUDOU: Condvar = Condvar::new();
const GUARDAR_FEITOS: usize = 30;

thread_local! {
    /// Este fio já tem a vez: uma tarefa dentro de outra não espera por si própria.
    static DENTRO: Cell<bool> = const { Cell::new(false) };
}

fn fila() -> std::sync::MutexGuard<'static, Fila> {
    FILA.lock().unwrap_or_else(|e| e.into_inner())
}

impl Fila {
    fn pode(&self, id: u64) -> bool {
        let pesados = || self.trabalhos.iter().filter(|t| t.peso.is_some());
        let eu = pesados().find(|t| t.id == id);
        let Some(peso) = eu.and_then(|t| t.peso) else { return true };
        if peso == Peso::Longo {
            // O primeiro dos longos, e só sem mais nada a correr nem à espera.
            return pesados().all(|t| t.id == id || (t.peso == Some(Peso::Longo) && !t.a_correr && t.id > id));
        }
        let a_frente = |t: &&Trabalho| !t.a_correr && if peso == Peso::Urgente { t.peso == Some(Peso::Urgente) && t.id < id } else { t.peso == Some(Peso::Urgente) || t.id < id };
        !pesados().filter(|t| t.id != id && t.peso != Some(Peso::Longo)).any(|t| t.a_correr || a_frente(&t))
    }
    fn entrar(&mut self, tipo: &'static str, de: &str, peso: Option<Peso>) -> u64 {
        self.seguinte += 1;
        self.trabalhos.push(Trabalho { id: self.seguinte, tipo, de: de.into(), peso, a_correr: peso.is_none(), desde: Instant::now(), fraccao: None, nota: String::new() });
        self.seguinte
    }
    fn sair(&mut self, id: u64) {
        let Some(i) = self.trabalhos.iter().position(|t| t.id == id) else { return };
        let t = self.trabalhos.remove(i);
        if t.a_correr {
            self.feitos.push_front(Feito { tipo: t.tipo, de: t.de, segundos: t.desde.elapsed().as_secs_f64(), espera_da_ia: t.peso.is_none(), nota: t.nota });
            self.feitos.truncate(GUARDAR_FEITOS);
        }
    }
}

/// A vez de trabalhar. Larga-se ao sair de cena.
#[derive(Debug)]
pub struct Vez(Option<u64>);
impl Vez {
    fn em(&self, f: impl FnOnce(&mut Trabalho)) {
        let mut fila = fila();
        if let Some(t) = fila.trabalhos.iter_mut().find(|t| Some(t.id) == self.0) {
            f(t);
        }
    }
    pub fn andar(&self, fraccao: f64) {
        self.em(|t| t.fraccao = Some(fraccao.clamp(0.0, 1.0)));
    }
    /// Uma linha sobre como correu (ex.: «lido pela placa…»). Sem nomes de ficheiros.
    pub fn nota(&self, nota: &str) {
        self.em(|t| t.nota = nota.into());
    }
}
impl Drop for Vez {
    fn drop(&mut self) {
        if let Some(id) = self.0 {
            DENTRO.with(|d| d.set(false));
            fila().sair(id);
            MUDOU.notify_all();
        }
    }
}

/// Espera pela vez e fica com ela. `None` só se `cancelar` passar a verdadeiro enquanto espera. Usar num fio à parte.
pub fn vez(tipo: &'static str, de: &str, peso: Peso, cancelar: Option<&AtomicBool>) -> Option<Vez> {
    if DENTRO.with(Cell::get) {
        return Some(Vez(None));
    }
    let mut f = fila();
    let id = f.entrar(tipo, de, Some(peso));
    loop {
        if cancelar.is_some_and(|c| c.load(Ordering::Relaxed)) {
            f.sair(id);
            drop(f);
            MUDOU.notify_all();
            return None;
        }
        if f.pode(id) {
            break;
        }
        f = MUDOU.wait_timeout(f, Duration::from_millis(300)).unwrap_or_else(|e| e.into_inner()).0;
    }
    if let Some(t) = f.trabalhos.iter_mut().find(|t| t.id == id) {
        (t.a_correr, t.desde) = (true, Instant::now());
    }
    DENTRO.with(|d| d.set(true));
    Some(Vez(Some(id)))
}

/// À espera de uma resposta da IA: mostra-se, mas não ocupa a vez.
pub struct Espera(u64);
impl Drop for Espera {
    fn drop(&mut self) {
        fila().sair(self.0);
    }
}
pub fn espera(tipo: &'static str) -> Espera {
    Espera(fila().entrar(tipo, "", None))
}

#[derive(Debug, Serialize)]
pub struct NoEcra {
    tipo: &'static str,
    de: String,
    a_correr: bool,
    espera_da_ia: bool,
    fraccao: Option<f64>,
    segundos_restantes: Option<u64>,
    nota: String,
}

/// O que está a correr e à espera, pela ordem em que se vê.
#[tauri::command]
pub fn computador_a_fazer() -> Vec<NoEcra> {
    let f = fila();
    let mut v: Vec<&Trabalho> = f.trabalhos.iter().collect();
    v.sort_by_key(|t| (!t.a_correr, t.peso.is_none(), t.id));
    v.into_iter()
        .map(|t| NoEcra {
            tipo: t.tipo,
            de: t.de.clone(),
            a_correr: t.a_correr,
            espera_da_ia: t.peso.is_none(),
            fraccao: t.fraccao,
            nota: t.nota.clone(),
            // Nos primeiros instantes a conta salta muito.
            segundos_restantes: t.fraccao.filter(|x| *x > 0.03 && *x < 1.0 && t.desde.elapsed().as_secs() >= 3).map(|x| (t.desde.elapsed().as_secs_f64() * (1.0 - x) / x) as u64),
        })
        .collect()
}

/// Os últimos trabalhos, do mais novo para o mais antigo.
pub fn feitos() -> Vec<Feito> {
    fila().feitos.iter().cloned().collect()
}

#[cfg(test)]
mod testes {
    use super::*;

    fn com(v: &[(Peso, bool)]) -> Fila {
        let mut f = Fila::default();
        for (p, a) in v {
            let id = f.entrar("x", "", Some(*p));
            f.trabalhos.iter_mut().find(|t| t.id == id).unwrap().a_correr = *a;
        }
        f
    }

    #[test]
    fn uma_de_cada_vez_e_a_urgente_primeiro() {
        use Peso::*;
        let f = com(&[(Normal, true), (Normal, false), (Urgente, false)]);
        assert!(!f.pode(2) && !f.pode(3));
        let f = com(&[(Normal, false), (Normal, false), (Urgente, false)]);
        assert_eq!([1, 2, 3].map(|i| f.pode(i)), [false, false, true]);
        // As longas esperam por todas; ninguém espera por elas.
        let f = com(&[(Longo, true), (Normal, false), (Longo, false)]);
        assert_eq!([2, 3].map(|i| f.pode(i)), [true, false]);
        let f = com(&[(Longo, false), (Normal, false)]);
        assert_eq!([1, 2].map(|i| f.pode(i)), [false, true]);
        let mut f = com(&[(Longo, false), (Longo, false)]);
        assert_eq!([1, 2].map(|i| f.pode(i)), [true, false]);
        // Esperar pela IA não ocupa ninguém.
        let ia = f.entrar("ia", "", None);
        assert!(f.pode(1) && f.pode(ia));
    }

    #[test]
    fn nunca_duas_juntas_nem_a_espera_de_si_propria() {
        use std::sync::atomic::AtomicUsize;
        static JUNTAS: AtomicUsize = AtomicUsize::new(0);
        let fios: Vec<_> = (0..4)
            .map(|_| {
                std::thread::spawn(|| {
                    let v = vez("Teste", "a", Peso::Normal, None).unwrap();
                    assert_eq!(JUNTAS.fetch_add(1, Ordering::SeqCst), 0);
                    let dentro = vez("Teste de dentro", "", Peso::Normal, None).unwrap();
                    drop(dentro);
                    std::thread::sleep(Duration::from_millis(15));
                    v.nota("lido no processador");
                    JUNTAS.fetch_sub(1, Ordering::SeqCst);
                })
            })
            .collect();
        for f in fios {
            f.join().unwrap();
        }
        let feitos = feitos();
        assert!(feitos.iter().filter(|f| f.tipo == "Teste" && f.nota == "lido no processador").count() >= 4);
        assert!(feitos.iter().all(|f| f.tipo != "Teste de dentro"));
    }

    #[test]
    fn cancelar_enquanto_espera() {
        let a_frente = vez("A frente", "", Peso::Normal, None).unwrap();
        static C: AtomicBool = AtomicBool::new(false);
        let t = std::thread::spawn(|| vez("Cancelado", "", Peso::Urgente, Some(&C)).is_none());
        std::thread::sleep(Duration::from_millis(30));
        C.store(true, Ordering::Relaxed);
        assert!(t.join().unwrap());
        drop(a_frente);
        assert!(feitos().iter().all(|f| f.tipo != "Cancelado"));
    }
}
