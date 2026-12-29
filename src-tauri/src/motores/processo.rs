//! O processo do motor: um de cada vez, um pedido de cada vez.
//!
//! Protocolo em `motor-comum/protocolo.rs`: vai uma linha de JSON, vem um cabeçalho de 8 bytes, um JSON e os dados.

use std::io::{BufReader, Read, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use serde_json::{json, Value};
use tauri::Manager;

use super::{Erro, Resultado};

/// Uma resposta maior do que isto não é dos nossos motores: a maior tela é a do Vetor, um ecrã de 8192×8192.
const RESPOSTA_MAX: usize = (8192 * 8192 * 4) + (16 << 20);

struct Ligado {
    entrada: ChildStdin,
    saida: BufReader<ChildStdout>,
    filho: Arc<Mutex<Child>>,
}

pub struct Motor {
    /// `hn-foto` ou `hn-vetor`.
    programa: &'static str,
    ligado: Mutex<Option<Ligado>>,
    /// Fora do cadeado de cima, para se poder parar o motor enquanto ele trabalha.
    filho: Mutex<Option<Arc<Mutex<Child>>>>,
    numero: AtomicU64,
}

/// Um cadeado que ficou envenenado por um pânico continua a servir: o que ele guarda é um processo, não uma conta a meio.
fn abrir<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Do ambiente do editor só passa o que o sistema precisa: o motor é código de terceiros e abre ficheiros de fora.
const AMBIENTE: &[&str] = &["SYSTEMROOT", "WINDIR", "SYSTEMDRIVE", "TEMP", "TMP", "TMPDIR", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "HOME", "LANG"];

fn lancar(programa: &str, fontes: Option<PathBuf>) -> Resultado<Ligado> {
    let mut c = Command::new(crate::corte::ferramentas::caminho(programa));
    c.env_clear().envs(AMBIENTE.iter().filter_map(|n| std::env::var_os(n).map(|v| (n, v))));
    if let Some(f) = fontes {
        c.arg("--fontes").arg(f);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // sem janela de consola; à prioridade normal, porque alguém está à espera
    }
    c.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    let mut filho = c.spawn().map_err(|e| Erro::novo("motor_nao_abre", e))?;
    let (Some(entrada), Some(saida)) = (filho.stdin.take(), filho.stdout.take()) else {
        return Err(Erro::novo("motor_nao_abre", "sem ligação"));
    };
    Ok(Ligado { entrada, saida: BufReader::with_capacity(1 << 20, saida), filho: Arc::new(Mutex::new(filho)) })
}

fn trocar(l: &mut Ligado, linha: &str) -> std::io::Result<(Value, Vec<u8>)> {
    l.entrada.write_all(linha.as_bytes())?;
    l.entrada.write_all(b"\n")?;
    l.entrada.flush()?;
    let mut medidas = [0u8; 8];
    l.saida.read_exact(&mut medidas)?;
    let medida = |i: usize| u32::from_le_bytes([medidas[i], medidas[i + 1], medidas[i + 2], medidas[i + 3]]) as usize;
    let (cabeca, dados) = (medida(0), medida(4));
    if cabeca > RESPOSTA_MAX || dados > RESPOSTA_MAX {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "resposta grande de mais"));
    }
    let mut c = vec![0u8; cabeca];
    l.saida.read_exact(&mut c)?;
    let mut d = vec![0u8; dados];
    l.saida.read_exact(&mut d)?;
    Ok((serde_json::from_slice(&c)?, d))
}

impl Motor {
    pub fn novo(programa: &'static str) -> Self {
        Self { programa, ligado: Mutex::default(), filho: Mutex::default(), numero: AtomicU64::default() }
    }

    /// Faz um pedido e espera pela resposta. Se o motor cair, diz `motor_parou`: o próximo pedido lança outro.
    pub fn pedir(&self, app: &tauri::AppHandle, pedido: Value) -> Resultado<(Value, Vec<u8>)> {
        let fontes = app.path().resource_dir().ok().map(|p| p.join("legendas")).filter(|p| p.is_dir());
        self.pedir_com(fontes, pedido)
    }

    fn pedir_com(&self, fontes: Option<PathBuf>, mut pedido: Value) -> Resultado<(Value, Vec<u8>)> {
        let mut ligado = abrir(&self.ligado);
        if ligado.is_none() {
            // Só estes começam um documento; os outros precisam do que estava aberto no motor que caiu.
            if !matches!(pedido["pedido"].as_str(), Some("novo" | "abrir" | "fontes" | "fechar")) {
                return Err(Erro::novo("motor_parou", ""));
            }
            let l = lancar(self.programa, fontes)?;
            *abrir(&self.filho) = Some(l.filho.clone());
            *ligado = Some(l);
        }
        let Some(l) = ligado.as_mut() else { return Err(Erro::novo("motor_parou", "")) };
        let n = self.numero.fetch_add(1, Ordering::Relaxed);
        pedido["n"] = json!(n);
        let resposta = trocar(l, &pedido.to_string());
        let (v, dados) = match resposta {
            Ok((v, d)) if v["n"] == json!(n) && v["erro"]["codigo"] != "motor_parou" => (v, d),
            outra => {
                let detalhe = match outra {
                    Err(e) => e.to_string(),
                    Ok(_) => String::new(),
                };
                if let Some(l) = ligado.take() {
                    acabar(&l.filho);
                }
                *abrir(&self.filho) = None;
                return Err(Erro::novo("motor_parou", detalhe));
            }
        };
        if let Some(e) = v.get("erro") {
            let t = |k: &str| e[k].as_str().unwrap_or_default().to_owned();
            return Err(Erro { codigo: t("codigo"), detalhe: t("detalhe") });
        }
        Ok((v["ok"].clone(), dados))
    }

    pub fn parar(&self) {
        // Só o processo: quem estava à espera da resposta dá pela falta dele e arruma o resto.
        if let Some(f) = abrir(&self.filho).clone() {
            acabar(&f);
        }
    }
}

fn acabar(filho: &Mutex<Child>) {
    let mut f = abrir(filho);
    let _ = f.kill();
    let _ = f.wait();
}

#[cfg(test)]
mod testes {
    use super::*;

    /// Com o motor compilado (`HN_HN_FOTO`, posto pelo windows.yml): lança, desenha, cai e volta.
    #[test]
    fn o_motor_responde_cai_e_volta() {
        if std::env::var_os("HN_HN_FOTO").is_none() {
            eprintln!("sem HN_HN_FOTO: o motor de verdade não foi experimentado");
            return;
        }
        let m = Motor::novo("hn-foto");
        let pedir = |p: Value| m.pedir_com(None, p);
        assert_eq!(pedir(json!({"pedido": "estado"})).unwrap_err().codigo, "motor_parou"); // ainda nenhum
        let (v, _) = pedir(json!({"pedido": "novo", "largura": 64, "altura": 32, "cor": "#ff0000"})).unwrap();
        assert_eq!((v["estado"]["largura"].as_u64(), v["estado"]["altura"].as_u64()), (Some(64), Some(32)));
        let (_, d) = pedir(json!({"pedido": "tela", "x": 0, "y": 0, "l": 64, "a": 32, "f": 1})).unwrap();
        assert_eq!((d.len(), &d[..4]), (64 * 32 * 4, &[255, 0, 0, 255][..]));
        assert_eq!(pedir(json!({"pedido": "abrir", "caminho": "/nao/ha.psd"})).unwrap_err().codigo, "ficheiro_nao_encontrado");
        m.parar();
        assert_eq!(pedir(json!({"pedido": "estado"})).unwrap_err().codigo, "motor_parou");
        assert!(pedir(json!({"pedido": "novo", "largura": 8, "altura": 8})).is_ok());
    }
}
