//! Onde estão agora, neste computador, os ficheiros a que o projecto chama por outro caminho: o disco mudou de letra, a pasta mudou de sítio, ou
//! a peça abriu-se noutro computador. O projecto não muda: `D:\aula\C0001.MP4` continua a chamar-se assim nele, e as cópias já feitas, a licença
//! da música e o Hub não dão por nada. Quem abre um ficheiro pergunta aqui, por `arquivo::fonte` (os brutos) ou `do_som` (a música e os sons).

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{mpsc, Mutex, OnceLock, RwLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::Manager;

use super::arquivo::{self, EstadoDaFonte};
use super::sondar;
use crate::ia::guardado;
use crate::projecto::{Bruto, Projecto};
use crate::ritmo::disco;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Sitio {
    /// Como o projecto lhe chama.
    pub de: String,
    pub para: String,
    pub tamanho: u64,
    /// Data do que se achou (s): com o disco desligado, é por ela que as cópias feitas dele continuam a servir.
    pub modificado_s: u64,
}

static LIVRO: RwLock<Vec<Sitio>> = RwLock::new(Vec::new());
static FICHEIRO: OnceLock<PathBuf> = OnceLock::new();

/// Lê o que já se achou neste computador. Uma vez, no arranque.
pub fn arrancar(app: &tauri::AppHandle) {
    discos::sem_perguntas_do_windows();
    let Ok(pasta) = app.path().app_local_data_dir() else { return };
    let f = FICHEIRO.get_or_init(|| pasta.join("sitios.json"));
    let _t = disco::trancar();
    match disco::ler(f) {
        Ok(v) => *LIVRO.write().unwrap_or_else(|e| e.into_inner()) = v,
        Err(e) => eprintln!("sítios dos ficheiros: {e}"),
    }
}

fn livro() -> std::sync::RwLockReadGuard<'static, Vec<Sitio>> {
    LIVRO.read().unwrap_or_else(|e| e.into_inner())
}
/// O tamanho conta: dois cartões podem ter os dois um `E:\C0001.MP4`.
fn guardado_de(caminho: &str, tamanho: u64) -> Option<Sitio> {
    (tamanho > 0).then(|| livro().iter().rev().find(|x| x.de == caminho && x.tamanho == tamanho).cloned())?
}
fn ainda_la_esta(x: &Sitio) -> bool {
    std::fs::metadata(&x.para).is_ok_and(|m| m.is_file() && m.len() == x.tamanho)
}

/// O sítio novo de um bruto, se o ficheiro lá está.
pub fn de(caminho: &str, tamanho: u64) -> Option<PathBuf> {
    guardado_de(caminho, tamanho).filter(ainda_la_esta).map(|x| x.para.into())
}
/// A data do que se achou, mesmo com o disco dele desligado.
pub fn data_de(caminho: &str, tamanho: u64) -> Option<u64> {
    guardado_de(caminho, tamanho).map(|x| x.modificado_s)
}
/// Onde se abre uma música ou um som: o sítio novo, se há, ou o que o projecto diz.
pub fn do_som(caminho: &str) -> PathBuf {
    let x = livro().iter().rev().find(|x| x.de == caminho).cloned();
    x.filter(ainda_la_esta).map_or_else(|| caminho.into(), |x| x.para.into())
}

fn segundos(m: &std::fs::Metadata) -> u64 {
    m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs())
}

/// Aponta os sítios novos. Relê o livro antes: pode haver outro editor aberto.
pub fn ligar(novos: &[(String, PathBuf)]) -> Result<usize, String> {
    let novos: Vec<Sitio> = novos
        .iter()
        .filter_map(|(de, para)| {
            let m = std::fs::metadata(para).ok()?;
            Some(Sitio { de: de.clone(), para: para.to_string_lossy().into_owned(), tamanho: m.len(), modificado_s: segundos(&m) })
        })
        .collect();
    let _t = disco::trancar();
    let mut v: Vec<Sitio> = match FICHEIRO.get() {
        Some(f) => disco::ler(f)?,
        None => livro().clone(), // nos testes não há ficheiro
    };
    v.retain(|x| !novos.iter().any(|n| n.de == x.de && n.tamanho == x.tamanho));
    let quantos = novos.len();
    v.extend(novos);
    if let Some(f) = FICHEIRO.get() {
        disco::gravar(f, &v)?;
    }
    *LIVRO.write().unwrap_or_else(|e| e.into_inner()) = v;
    Ok(quantos)
}

// ── É o mesmo ficheiro? ──

/// O que falta, e como se sabe que é ele.
#[derive(Debug, Clone)]
enum Falta {
    Bruto(Box<Bruto>),
    /// De uma música não se guarda o tamanho: conhece-se pelo nome e por quanto dura.
    Som { caminho: String, nome: String, duracao_ms: i64 },
}

/// A mesma data, ou uma hora certa de diferença: num disco exFAT, a mudança da hora mexe nela.
fn mesma_data(b: &Bruto, m: &std::fs::Metadata) -> bool {
    let Some(era) = b.original.modificado_em.as_deref().and_then(|d| chrono::DateTime::parse_from_rfc3339(d).ok()) else { return false };
    let passou = (segundos(m) as i64 - era.timestamp()).abs();
    passou <= 2 || (3598..=3602).contains(&passou)
}

fn nome_de(caminho: &str) -> &str {
    caminho.rsplit(['\\', '/']).next().unwrap_or(caminho)
}
fn mesmo_nome(a: &str, b: &str) -> bool {
    a.to_lowercase() == b.to_lowercase()
}

impl Falta {
    fn caminho(&self) -> &str {
        match self {
            Falta::Bruto(b) => &b.original.caminho,
            Falta::Som { caminho, .. } => caminho,
        }
    }
    fn nome(&self) -> &str {
        match self {
            Falta::Bruto(b) => &b.nome,
            Falta::Som { nome, .. } => nome,
        }
    }
    /// Sabe-se pelo conteúdo: o primeiro que servir é ele.
    fn certo(&self) -> bool {
        matches!(self, Falta::Bruto(b) if b.original.resumo.is_some())
    }
    /// `a_mao`: foi quem edita que disse em que pasta está. Aí aceita-se um vídeo com outra data, se tudo o resto for igual; um ficheiro só com som, não:
    /// o gravador volta a ZOOM0001.WAV em cada cartão, e dois com a mesma duração têm o mesmo tamanho.
    fn e_este(&self, f: &Path, m: &std::fs::Metadata, a_mao: bool) -> bool {
        let mesmo = |caminho: &str| mesmo_nome(nome_de(caminho), &f.file_name().unwrap_or_default().to_string_lossy());
        match self {
            Falta::Bruto(b) => {
                if b.original.tamanho_bytes == 0 || m.len() != b.original.tamanho_bytes {
                    return false;
                }
                if let Some(r) = &b.original.resumo {
                    return guardado::chave(f).is_ok_and(|c| c == *r);
                }
                let (nome, data) = (mesmo(&b.original.caminho), mesma_data(b, m));
                (nome && data)
                    || (a_mao && (nome || data) && crate::camaras::tem_imagem(b) && sondar::sondar(f).is_ok_and(|x| x.medidas() == b.media.medidas() && (x.duracao_ms - b.media.duracao_ms).abs() <= 50))
            }
            Falta::Som { caminho, duracao_ms, .. } => mesmo(caminho) && super::musica::ler(f).is_ok_and(|x| (x.duracao_ms - duracao_ms).abs() <= 50),
        }
    }
}

// ── Onde procurar ──

fn partes(c: &str) -> Vec<&str> {
    c.split(['\\', '/']).collect()
}
/// O princípio que mudou entre dois caminhos que acabam igual: de `D:\aula\C1` para `E:\aula\C1`, `D:` passou a `E:`.
fn mudanca(de: &str, para: &str) -> Option<(String, String)> {
    let (a, b) = (partes(de), partes(para));
    let iguais = a.iter().rev().zip(b.iter().rev()).take_while(|(x, y)| mesmo_nome(x, y)).count().min(a.len() - 1).min(b.len() - 1);
    let resto = |v: &[&str]| v[v.len() - iguais..].iter().map(|x| x.len() + 1).sum::<usize>();
    (iguais > 0).then(|| (de[..de.len() - resto(&a)].to_string(), para[..para.len() - resto(&b)].to_string()))
}
/// O caminho com essa mudança, se começa por essas pastas inteiras (`D:\aula` não é `D:\aulas`).
fn mudado(caminho: &str, (de, para): &(String, String)) -> Option<String> {
    let (c, d) = (partes(caminho), partes(de));
    (c.len() > d.len() && c.iter().zip(&d).all(|(x, y)| mesmo_nome(x, y))).then(|| {
        let principio = c[..d.len()].iter().map(|x| x.len() + 1).sum::<usize>() - 1;
        format!("{para}{}", &caminho[principio..])
    })
}

/// Os sítios óbvios, por ordem: onde estavam os outros que mudaram, a mesma pasta noutro disco, e ao pé do projecto. Só texto: não se vai ver nenhum.
fn candidatos(caminho: &str, letras: &[String], mudancas: &[(String, String)], ao_pe: &Path) -> Vec<String> {
    let noutra_letra = caminho.get(1..3).filter(|x| matches!(*x, ":\\" | ":/")).map(|_| &caminho[2..]);
    let mut v: Vec<String> = mudancas.iter().filter_map(|m| mudado(caminho, m)).collect();
    v.extend(letras.iter().filter_map(|l| Some(format!("{l}{}", noutra_letra?))));
    v.push(ao_pe.join(nome_de(caminho)).to_string_lossy().into_owned());
    let mut ja = HashSet::from([caminho.to_lowercase()]);
    v.retain(|c| ja.insert(c.to_lowercase()));
    v
}

/// Os ficheiros de uma pasta e das de dentro, os de fora primeiro. Atalhos não se seguem: podiam sair da pasta ou andar em círculo. `ver` devolve
/// `false` para parar.
pub(crate) fn percorrer(pasta: &Path, fundo: usize, ver: &mut dyn FnMut(&std::fs::DirEntry) -> bool) {
    let mut por_ver = std::collections::VecDeque::from([(pasta.to_path_buf(), 1)]);
    while let Some((p, nivel)) = por_ver.pop_front() {
        for e in std::fs::read_dir(&p).into_iter().flatten().flatten() {
            let nome = e.file_name();
            let nome = nome.to_string_lossy();
            let Ok(tipo) = e.file_type() else { continue };
            if nome.starts_with('.') || (tipo.is_dir() && (nome.starts_with('$') || nome == "System Volume Information")) {
                continue;
            }
            if tipo.is_dir() && nivel < fundo {
                por_ver.push_back((e.path(), nivel + 1));
            } else if tipo.is_file() && !ver(&e) {
                return;
            }
        }
    }
}

/// Um cartão da Sony tem os vídeos em `PRIVATE\M4ROOT\CLIP`, e a pasta que se escolhe pode ser a de cima.
const FUNDO: usize = 8;
const FICHEIROS: usize = 50_000;

/// O que cada procura vai dizendo: o número do que falta e onde está; `None` = não se viu tudo.
type Achado = Option<(usize, PathBuf)>;

/// `letras`: os discos deste computador e, só depois de os ver para todos, os de rede. Um que não responda prende a procura nesse ponto.
fn nos_sitios_obvios(faltas: &[Falta], letras: &[Vec<String>; 2], mut mudancas: Vec<(String, String)>, ao_pe: &Path, dizer: &mpsc::Sender<Achado>) {
    let mut por_achar: Vec<usize> = (0..faltas.len()).collect();
    for letras in letras {
        for i in std::mem::take(&mut por_achar) {
            let f = &faltas[i];
            let serve = |c: &String| std::fs::metadata(c).is_ok_and(|m| m.is_file() && f.e_este(Path::new(c), &m, false));
            let Some(c) = candidatos(f.caminho(), letras, &mudancas, ao_pe).into_iter().find(serve) else {
                por_achar.push(i);
                continue;
            };
            // Os outros devem ter mudado da mesma maneira: é por aí que se começa.
            mudancas.splice(0..0, mudanca(f.caminho(), &c));
            if dizer.send(Some((i, c.into()))).is_err() {
                return;
            }
        }
    }
}

fn numa_pasta(faltas: &[Falta], pasta: &Path, dizer: &mpsc::Sender<Achado>) {
    let (mut vistos, mut certos) = (0, HashSet::new());
    percorrer(pasta, FUNDO, &mut |e| {
        vistos += 1;
        if vistos > FICHEIROS {
            let _ = dizer.send(None);
            return false;
        }
        let Ok(m) = e.metadata() else { return true };
        for (i, f) in faltas.iter().enumerate() {
            if !certos.contains(&i) && f.e_este(&e.path(), &m, true) {
                if f.certo() {
                    certos.insert(i);
                }
                if dizer.send(Some((i, e.path()))).is_err() {
                    return false; // passou o tempo: já ninguém está à espera
                }
            }
        }
        certos.len() < faltas.len()
    });
}

/// Entre os que servem: o único, ou o primeiro de vários iguais. Com dois diferentes não se escolhe (`Err`).
fn qual(v: &[PathBuf]) -> Result<&PathBuf, ()> {
    let primeiro = v.first().ok_or(())?;
    let conteudo = |f: &PathBuf| guardado::chave(f).ok();
    (v.len() == 1 || v[1..].iter().all(|f| conteudo(f).is_some() && conteudo(f) == conteudo(primeiro))).then_some(primeiro).ok_or(())
}

// ── A procura ──

#[derive(Debug, Clone, Default, Serialize)]
pub struct Procura {
    pub fontes: Vec<EstadoDaFonte>,
    /// Dos brutos sem fonte nenhuma, os que nem a cópia de ver têm: com ela, o que já se ouviu ainda se monta.
    pub sem_nada: Vec<String>,
    /// Os caminhos da música e dos sons que não se encontram.
    pub sons_em_falta: Vec<String>,
    pub ligados: usize,
    /// Nomes: há dois que servem e são diferentes.
    pub em_duvida: Vec<String>,
    /// Não se chegou a ver tudo.
    pub parou: bool,
}

/// Um disco de rede desligado leva muitos segundos a dizer que não: pergunta-se a cada disco à parte, e quem não responder a tempo conta como em falta.
const PARA_RESPONDER: Duration = Duration::from_secs(3);
const SOZINHA: Duration = Duration::from_secs(3);
const NUMA_PASTA: Duration = Duration::from_secs(60);

fn disco_de(caminho: &str) -> String {
    let p = partes(caminho);
    // `\\nas\pasta\…`: as duas primeiras partes são vazias.
    let quantas = if p.len() > 4 && p[0].is_empty() && p[1].is_empty() { 4 } else { 1 };
    p[..quantas].join("\\").to_lowercase()
}

/// `f` em cada um, com um fio por disco; `None` = não respondeu a tempo.
fn a_cada_disco<T: Send + 'static, R: Send + 'static>(v: Vec<(String, T)>, prazo: Duration, f: impl Fn(T) -> R + Clone + Send + 'static) -> Vec<Option<R>> {
    let mut r: Vec<Option<R>> = v.iter().map(|_| None).collect();
    let mut discos: std::collections::HashMap<String, Vec<(usize, T)>> = Default::default();
    for (i, (caminho, x)) in v.into_iter().enumerate() {
        discos.entry(disco_de(&caminho)).or_default().push((i, x));
    }
    let (dizer, ouvir) = mpsc::channel();
    for os_dele in discos.into_values() {
        let (dizer, f) = (dizer.clone(), f.clone());
        std::thread::spawn(move || os_dele.into_iter().all(|(i, x)| dizer.send((i, f(x))).is_ok()));
    }
    drop(dizer);
    let ate = Instant::now() + prazo;
    while let Ok((i, x)) = ouvir.recv_timeout(ate.saturating_duration_since(Instant::now())) {
        r[i] = Some(x);
    }
    r
}

/// De onde se lê cada bruto, sem ficar à espera de um disco que não responde.
fn fontes(p: &Projecto, quais: Vec<Bruto>) -> Vec<EstadoDaFonte> {
    let ha_copia = |b: &Bruto| b.comprimido.as_ref().and_then(|c| c.caminho.as_ref()).is_some_and(|c| Path::new(c).is_file());
    let calados: Vec<EstadoDaFonte> = quais.iter().map(|b| EstadoDaFonte { bruto_id: b.id.clone(), de: if ha_copia(b) { "copia" } else { "nenhuma" }, trocado: false, curta: false }).collect();
    let destino = p.destino.clone();
    let v = a_cada_disco(quais.into_iter().map(|b| (b.original.caminho.clone(), b)).collect(), PARA_RESPONDER, move |b| arquivo::estado_da_fonte(&b, &destino));
    v.into_iter().zip(calados).map(|(x, calado)| x.unwrap_or(calado)).collect()
}

fn sons(p: &Projecto) -> Vec<Falta> {
    let musicas = p.linha_do_tempo.faixas.iter().filter_map(|f| f.musica.as_ref()).map(|m| (&m.caminho, &m.nome, m.duracao_ms));
    let soltos = p.sons.iter().map(|s| (&s.caminho, &s.nome, s.duracao_ms));
    let mut ja = HashSet::new();
    musicas.chain(soltos).filter(|x| ja.insert(x.0)).map(|(c, n, duracao_ms)| Falta::Som { caminho: c.clone(), nome: n.clone(), duracao_ms }).collect()
}
fn sons_em_falta(p: &Projecto) -> Vec<Falta> {
    let v = sons(p);
    let ha = a_cada_disco(v.iter().map(|x| (x.caminho().to_string(), x.caminho().to_string())).collect(), PARA_RESPONDER, |c: String| do_som(&c).is_file());
    v.into_iter().zip(ha).filter(|(_, ha)| *ha != Some(true)).map(|x| x.0).collect()
}

/// Peças em que ainda há uma procura sozinha presa num disco que não responde: não se lança outra por cima.
static PRESAS: Mutex<Option<HashSet<String>>> = Mutex::new(None);
fn presas<R>(f: impl FnOnce(&mut HashSet<String>) -> R) -> R {
    f(PRESAS.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashSet::new))
}

/// Vê o que falta e procura-o: sozinha, nos sítios óbvios; com `pasta`, nela e nas de dentro.
pub fn procurar(p: &Projecto, projecto_em: &Path, pasta: Option<&Path>) -> Result<Procura, String> {
    let mut r = Procura { fontes: fontes(p, p.brutos.clone()), ..Default::default() };
    let em_falta = |r: &Procura| -> HashSet<String> { r.fontes.iter().filter(|x| x.de != "original").map(|x| x.bruto_id.clone()).collect() };
    let brutos = em_falta(&r);
    let mut faltas: Vec<Falta> = p.brutos.iter().filter(|b| brutos.contains(&b.id) && b.original.tamanho_bytes > 0).map(|b| Falta::Bruto(Box::new(b.clone()))).collect();
    let sons = sons_em_falta(p);
    r.sons_em_falta = sons.iter().map(|x| x.caminho().to_string()).collect();
    faltas.extend(sons);
    if faltas.is_empty() || (pasta.is_none() && !presas(|v| v.insert(p.id.clone()))) {
        return Ok(r);
    }

    let (dizer, ouvir) = mpsc::channel();
    let (quais, id) = (faltas.clone(), p.id.clone());
    let ao_pe = projecto_em.parent().unwrap_or(Path::new("")).to_path_buf();
    let mudancas = livro().iter().rev().filter_map(|x| mudanca(&x.de, &x.para)).collect::<Vec<_>>();
    let em = pasta.map(Path::to_path_buf);
    std::thread::spawn(move || match em {
        Some(pasta) => numa_pasta(&quais, &pasta, &dizer),
        None => {
            nos_sitios_obvios(&quais, &discos::letras(), mudancas, &ao_pe, &dizer);
            presas(|v| v.remove(&id));
        }
    });
    let ate = Instant::now() + if pasta.is_some() { NUMA_PASTA } else { SOZINHA };
    let mut achados: Vec<Vec<PathBuf>> = vec![vec![]; faltas.len()];
    loop {
        match ouvir.recv_timeout(ate.saturating_duration_since(Instant::now())) {
            Ok(Some((i, c))) => achados[i].push(c),
            Ok(None) | Err(mpsc::RecvTimeoutError::Timeout) => {
                r.parou = true;
                break;
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }

    let mut novos = Vec::new();
    for (f, v) in faltas.iter().zip(&achados).filter(|x| !x.1.is_empty()) {
        match qual(v) {
            Ok(c) => novos.push((f.caminho().to_string(), c.clone())),
            Err(()) => r.em_duvida.push(f.nome().to_string()),
        }
    }
    if novos.is_empty() {
        return Ok(r);
    }
    r.ligados = ligar(&novos)?;
    // Só se pergunta outra vez pelos que mudaram: os outros podem estar num disco que não responde.
    let mudou = |c: &str| novos.iter().any(|n| n.0 == c);
    let agora = fontes(p, p.brutos.iter().filter(|b| mudou(&b.original.caminho)).cloned().collect());
    for x in &mut r.fontes {
        if let Some(y) = agora.iter().find(|y| y.bruto_id == x.bruto_id) {
            *x = y.clone();
        }
    }
    r.sons_em_falta.retain(|c| !mudou(c));
    Ok(r)
}

/// `caminho`: o ficheiro do projecto. Sem `pasta`, é a procura que se faz sozinha ao abrir a peça e ao voltar à janela.
#[tauri::command]
pub async fn brutos_procurar(app: tauri::AppHandle, projecto: Projecto, caminho: String, pasta: Option<String>) -> Result<Procura, String> {
    let copias = super::copias::pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut r = procurar(&projecto, Path::new(&caminho), pasta.as_deref().map(Path::new))?;
        let em_falta = |b: &&Bruto| r.fontes.iter().any(|f| f.bruto_id == b.id && f.de == "nenhuma");
        r.sem_nada = projecto.brutos.iter().filter(em_falta).filter(|b| super::copias::ja_feita(&copias, b).is_none()).map(|b| b.id.clone()).collect();
        Ok(r)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(windows)]
mod discos {
    use windows_sys::Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives};
    #[link(name = "kernel32")]
    extern "system" {
        fn SetErrorMode(modo: u32) -> u32;
    }
    /// Um leitor de cartões vazio não pode abrir uma janela do Windows por cima do editor («não há disco na unidade F:»).
    pub fn sem_perguntas_do_windows() {
        const SEM_FAILCRITICALERRORS: u32 = 1;
        // SAFETY: só muda o que o Windows faz com um disco que falha, neste programa.
        unsafe { SetErrorMode(SEM_FAILCRITICALERRORS) };
    }
    /// Os discos de agora (`E:`): os deste computador e os que se ligam a ele, e os de rede.
    pub fn letras() -> [Vec<String>; 2] {
        const AMOVIVEL: u32 = 2;
        const FIXO: u32 = 3;
        const DE_REDE: u32 = 4;
        // SAFETY: não recebe nada.
        let ha = unsafe { GetLogicalDrives() };
        let mut v = [vec![], vec![]];
        for i in (0..26u8).filter(|i| ha & (1 << i) != 0) {
            let l = char::from(b'A' + i);
            let raiz: Vec<u16> = format!("{l}:\\").encode_utf16().chain(std::iter::once(0)).collect();
            // SAFETY: cadeia válida, terminada em zero.
            match unsafe { GetDriveTypeW(raiz.as_ptr()) } {
                AMOVIVEL | FIXO => v[0].push(format!("{l}:")),
                DE_REDE => v[1].push(format!("{l}:")),
                _ => {}
            }
        }
        v
    }
}
#[cfg(not(windows))]
mod discos {
    pub fn sem_perguntas_do_windows() {}
    pub fn letras() -> [Vec<String>; 2] {
        Default::default()
    }
}

#[cfg(test)]
#[path = "sitios_testes.rs"]
mod testes;
