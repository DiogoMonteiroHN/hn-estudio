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

/// Um plano com a câmara a mexer lê-se num sítio do bruto que não tem imagens.
pub const FALTAM_IMAGENS: &str = "faltam imagens num plano com a câmara a mexer";

fn arrancar(c: &mut Command) -> Result<Child, String> {
    c.stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| format!("não consegui correr o ffmpeg: {e}"))
}

fn ler_tudo(mut r: impl Read) -> String {
    let mut b = Vec::new();
    let _ = r.read_to_end(&mut b);
    String::from_utf8_lossy(&b).into_owned()
}

/// Mata todos se se sair a meio. Os outros lêem os fotogramas a mais: das passagens e dos movimentos de câmara.
struct Par(Child, Child, Vec<Child>);
impl Drop for Par {
    fn drop(&mut self) {
        for f in [&mut self.0, &mut self.1].into_iter().chain(&mut self.2) {
            let _ = f.kill();
            let _ = f.wait();
        }
    }
}

/// `sobras` escreve, pela mesma ordem, um fotograma por cada um que esteja numa passagem (o do outro plano); `grandes`, um
/// por cada um que `Motor::grande` peça.
/// `ler` escreve fotogramas crus no stdout; `gravar` lê-os do stdin e escreve o progresso no stdout (`linha`).
/// Devolve o que os que lêem disseram no stderr: mesmo acabando bem, podem ter lido mal. Se algum falhar, o erro dele.
pub fn correr(mut ler: Command, sobras: Option<Command>, grandes: Option<Command>, mut gravar: Command, motor: &Motor, cancelar: &AtomicBool, linha: &dyn Fn(&str)) -> Result<String, String> {
    let onde = gravar.get_current_dir().unwrap().to_path_buf();
    let nota = onde.parent().unwrap().join(format!("nota-{}.txt", onde.file_name().unwrap().to_string_lossy()));
    let nota = std::sync::Arc::new(Mutex::new(std::fs::File::options().create(true).append(true).open(nota).unwrap()));
    let bloco = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
    let nota_b = nota.clone();
    let mut a = arrancar(ler.stdin(Stdio::null()))?;
    let b = arrancar(gravar.stdin(Stdio::piped())).inspect_err(|_| {
        let _ = a.kill();
        let _ = a.wait();
    })?;
    let mut par = Par(a, b, vec![]);
    let mut a_mais = Vec::new();
    for c in [sobras, grandes] {
        a_mais.push(match c {
            Some(mut c) => {
                let mut f = arrancar(c.stdin(Stdio::null()))?;
                let canos = (f.stdout.take().unwrap(), f.stderr.take().unwrap());
                par.2.push(f);
                Some(canos)
            }
            None => None,
        });
    }
    let (das_grandes, das_sobras) = (a_mais.pop().flatten(), a_mais.pop().flatten());
    let (mut fonte, erros_a) = (par.0.stdout.take().unwrap(), par.0.stderr.take().unwrap());
    let (mut destino, saida, erros_b) = (par.1.stdin.take().unwrap(), par.1.stdout.take().unwrap(), par.1.stderr.take().unwrap());
    let tamanho = motor.bytes_por_imagem();
    let fios = std::thread::available_parallelism().map_or(2, |n| n.get()).clamp(1, 12);

    std::thread::scope(|s| {
        let ((mut sobras, e1), (mut grandes, e2)) = (das_sobras.unzip(), das_grandes.unzip());
        let erros_c: Vec<_> = e1.into_iter().chain(e2).map(|e| s.spawn(move || ler_tudo(e))).collect();
        let (erros_a, erros_b) = (s.spawn(move || ler_tudo(erros_a)), s.spawn(move || ler_tudo(erros_b)));
        let (dar_livre, livres) = channel::<Vec<u8>>();
        for _ in 0..fios + 4 {
            let _ = dar_livre.send(vec![0; tamanho]);
        }
        let (dar, por_tratar) = channel::<(usize, Vec<u8>, [Option<Vec<u8>>; 2])>();
        let (dar_pronto, prontos) = channel::<(usize, Vec<u8>)>();
        // [das passagens, das imagens grandes]: pediu-se uma imagem e o ficheiro não a tinha.
        let faltou = [const { AtomicBool::new(false) }; 2];
        let faltou = std::sync::Arc::new(faltou);
        let falta = faltou.clone();
        s.spawn(move || {
            // Acaba no fim do vídeo, ou quando quem grava desistiu (já ninguém devolve fotogramas).
            for (n, mut f) in livres.iter().enumerate() {
                if fonte.read_exact(&mut f).is_err() {
                    break;
                }
                // Poucos e só nas passagens: não vale a pena guardar memória para eles.
                let ler = |c: Option<&mut std::process::ChildStdout>, bytes: Option<usize>, falta: &AtomicBool| {
                    let mut o = vec![0; bytes?];
                    let lida = c.is_some_and(|c| c.read_exact(&mut o).is_ok());
                    falta.fetch_or(!lida, Ordering::Relaxed);
                    lida.then_some(o)
                };
                let outro = ler(sobras.as_mut(), motor.passagem(n).map(|_| tamanho), &falta[0]);
                let grande = ler(grandes.as_mut(), motor.grande(n), &falta[1]);
                let h = crate::corte::copias::fnv1a_bytes;
                let _ = std::io::Write::write_all(&mut *nota.lock().unwrap(), format!("{bloco} {n} entra {:x} outro {:x} grande {:x}\n", h(&f), outro.as_deref().map_or(0, h), grande.as_deref().map_or(0, h)).as_bytes());
                if dar.send((n, f, [outro, grande])).is_err() {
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
                    let Ok((n, mut f, [mut outro, grande])) = proximo else { break };
                    motor.tratar_e_juntar(n, &mut f, outro.as_mut(), grande.as_deref(), &mut r);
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
                    let _ = std::io::Write::write_all(&mut *nota_b.lock().unwrap(), format!("{bloco} {n} sai {:x}\n", crate::corte::copias::fnv1a_bytes(&f)).as_bytes());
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
                par.2.iter_mut().for_each(|c| {
                    let _ = c.kill();
                });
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
            par.2.iter_mut().for_each(|c| {
                let _ = c.kill();
            });
        }
        // Também estes têm de se ter lido até ao fim: senão saía um corte seco, ou uma imagem mole, sem ninguém dizer.
        let leu_a_mais = par.2.iter_mut().map(|c| c.wait().is_ok_and(|e| e.success())).fold(true, |a, b| a && b);
        let leu = par.0.wait().map_err(|e| e.to_string())?.success();
        if gravou && leu {
            let dos_outros = erros_c.into_iter().filter_map(|e| e.join().ok());
            if !leu_a_mais {
                return Err(dos_outros.collect::<Vec<_>>().join("\n"));
            }
            // Sem a imagem grande não há outra: o plano ficava preto.
            if faltou[1].load(Ordering::Relaxed) {
                return Err(FALTAM_IMAGENS.into());
            }
            let sem = |x: bool, que: &str| x.then(|| que.to_string());
            let camadas = sem(motor.ficou_sem_camadas(), "as camadas de um plano não se leram");
            let passagem = sem(faltou[0].load(Ordering::Relaxed), "uma transição ficou sem imagens");
            return Ok(erros_a.join().into_iter().chain(dos_outros).chain(camadas).chain(passagem).collect::<Vec<_>>().join("\n"));
        }
        // Morto por nós não diz nada de útil: vale o erro de quem falhou.
        Err(if gravou { erros_a } else { erros_b }.join().unwrap_or_default())
    })
}
