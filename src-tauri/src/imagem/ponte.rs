//! ffmpeg que lê → `motor` → ffmpeg que grava. Os fotogramas passam em `gbrp`; vários tratam-se ao mesmo tempo e
//! escrevem-se por ordem. Há um número fixo de fotogramas em memória: quem lê espera por quem grava.

use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, RecvTimeoutError};
use std::sync::Mutex;
use std::time::Duration;

use super::motor::{Motor, Rascunho};
use crate::corte::exportar::CANCELADA;

fn arrancar(c: &mut Command) -> Result<Child, String> {
    c.stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| format!("não consegui correr o ffmpeg: {e}"))
}

fn ler_tudo(mut r: impl Read) -> String {
    let mut b = Vec::new();
    let _ = r.read_to_end(&mut b);
    String::from_utf8_lossy(&b).into_owned()
}

/// Mata todos se se sair a meio. O terceiro lê os fotogramas a mais das passagens.
struct Par(Child, Child, Option<Child>);
impl Drop for Par {
    fn drop(&mut self) {
        for f in [&mut self.0, &mut self.1].into_iter().chain(self.2.as_mut()) {
            let _ = f.kill();
            let _ = f.wait();
        }
    }
}

/// `sobras` escreve, pela mesma ordem, um fotograma por cada um que esteja numa passagem (o do outro plano).
/// `ler` escreve fotogramas crus no stdout; `gravar` lê-os do stdin e escreve o progresso no stdout (`linha`).
/// Devolve o que os dois disseram no stderr se algum falhar.
pub fn correr(mut ler: Command, sobras: Option<Command>, mut gravar: Command, motor: &Motor, cancelar: &AtomicBool, linha: &dyn Fn(&str)) -> Result<(), String> {
    let mut a = arrancar(ler.stdin(Stdio::null()))?;
    let b = arrancar(gravar.stdin(Stdio::piped())).inspect_err(|_| {
        let _ = a.kill();
        let _ = a.wait();
    })?;
    let mut par = Par(a, b, None);
    let mut a_mais = None;
    if let Some(mut c) = sobras {
        let mut f = arrancar(c.stdin(Stdio::null()))?;
        a_mais = Some((f.stdout.take().unwrap(), f.stderr.take().unwrap()));
        par.2 = Some(f);
    }
    let (mut fonte, erros_a) = (par.0.stdout.take().unwrap(), par.0.stderr.take().unwrap());
    let (mut destino, saida, erros_b) = (par.1.stdin.take().unwrap(), par.1.stdout.take().unwrap(), par.1.stderr.take().unwrap());
    let tamanho = motor.bytes_por_imagem();
    let fios = std::thread::available_parallelism().map_or(2, |n| n.get()).clamp(1, 12);

    std::thread::scope(|s| {
        let (mut fonte_a_mais, erros_c) = a_mais.unzip();
        let erros_c = erros_c.map(|e| s.spawn(move || ler_tudo(e)));
        let (erros_a, erros_b) = (s.spawn(move || ler_tudo(erros_a)), s.spawn(move || ler_tudo(erros_b)));
        let (dar_livre, livres) = channel::<Vec<u8>>();
        for _ in 0..fios + 4 {
            let _ = dar_livre.send(vec![0; tamanho]);
        }
        let (dar, por_tratar) = channel::<(usize, Vec<u8>, Option<Vec<u8>>)>();
        let (dar_pronto, prontos) = channel::<(usize, Vec<u8>)>();
        s.spawn(move || {
            // Acaba no fim do vídeo, ou quando quem grava desistiu (já ninguém devolve fotogramas).
            for (n, mut f) in livres.iter().enumerate() {
                if fonte.read_exact(&mut f).is_err() {
                    break;
                }
                // Poucos e só nas passagens: não vale a pena guardar memória para eles.
                let outro = fonte_a_mais.as_mut().filter(|_| motor.passagem(n).is_some()).and_then(|c| {
                    let mut o = vec![0; tamanho];
                    c.read_exact(&mut o).ok().map(|()| o)
                });
                if dar.send((n, f, outro)).is_err() {
                    break;
                }
            }
        });
        let por_tratar = std::sync::Arc::new(Mutex::new(por_tratar));
        for _ in 0..fios {
            let (por_tratar, dar_pronto) = (por_tratar.clone(), dar_pronto.clone());
            s.spawn(move || {
                let mut r = Rascunho::default();
                loop {
                    let proximo = por_tratar.lock().unwrap().recv();
                    let Ok((n, mut f, mut outro)) = proximo else { break };
                    motor.tratar_e_juntar(n, &mut f, outro.as_mut(), &mut r);
                    if dar_pronto.send((n, f)).is_err() {
                        break;
                    }
                }
            });
        }
        drop((dar_pronto, por_tratar));
        s.spawn(move || {
            let mut a_espera = BTreeMap::new();
            let mut n = 0;
            for (k, f) in prontos {
                a_espera.insert(k, f);
                while let Some(f) = a_espera.remove(&n) {
                    if destino.write_all(&f).is_err() {
                        return;
                    }
                    n += 1;
                    let _ = dar_livre.send(f);
                }
            }
        });
        let (enviar, receber) = channel::<String>();
        s.spawn(move || {
            for l in BufReader::new(saida).lines().map_while(Result::ok) {
                if enviar.send(l).is_err() {
                    break;
                }
            }
        });
        loop {
            if cancelar.load(Ordering::Relaxed) {
                // Mortos os dois, todos os canos fecham e os fios acabam sozinhos.
                let _ = par.0.kill();
                let _ = par.1.kill();
                if let Some(c) = &mut par.2 {
                    let _ = c.kill();
                }
                return Err(CANCELADA.to_string());
            }
            match receber.recv_timeout(Duration::from_millis(100)) {
                Ok(l) => linha(&l),
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => break,
            }
        }
        // Quem grava acabou. Se falhou, quem lê ainda pode estar à espera de escrever.
        let gravou = par.1.wait().map_err(|e| e.to_string())?.success();
        if !gravou {
            let _ = par.0.kill();
            if let Some(c) = &mut par.2 {
                let _ = c.kill();
            }
        }
        // As passagens também têm de se ter lido até ao fim: senão saía um corte seco sem ninguém dizer.
        let leu_a_mais = par.2.as_mut().map(|c| c.wait().is_ok_and(|e| e.success())).unwrap_or(true);
        let leu = par.0.wait().map_err(|e| e.to_string())?.success();
        if gravou && leu && leu_a_mais {
            return Ok(());
        }
        if gravou && leu {
            return Err(erros_c.and_then(|e| e.join().ok()).unwrap_or_default());
        }
        // Morto por nós não diz nada de útil: vale o erro de quem falhou.
        Err(if gravou { erros_a } else { erros_b }.join().unwrap_or_default())
    })
}
