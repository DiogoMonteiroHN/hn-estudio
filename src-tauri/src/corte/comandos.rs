//! Comandos do Tauri do primeiro corte (chamados pelo ecrã com `invoke`).

use std::cell::Cell;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

use serde::Serialize;

use super::{ferramentas, importar};

/// Um bruto importado, com o aviso da claquete (F2) quando o QR é de outra peça.
#[derive(Serialize)]
pub struct ImportadoComAviso {
    #[serde(flatten)]
    pub importado: importar::Importado,
    pub aviso: Option<String>,
    pub na_rede: bool,
}

/// Quantos brutos se lêem ao mesmo tempo. Cada um passa a maior parte do tempo à espera do disco ou da rede.
const AO_MESMO_TEMPO: usize = 3;
/// Dados do vídeo, silêncio da sala, claquete.
const PASSOS: usize = 3;

/// Evento `importar-progresso`: `prontos` de `total`, e `fraccao` do trabalho todo.
#[derive(Clone, Serialize)]
struct ProgressoDaImportacao {
    pedido: String,
    prontos: usize,
    total: usize,
    fraccao: f64,
    nome: String,
    segundos_restantes: Option<u64>,
}

/// Faz `trabalho` a cada item, `ao_mesmo_tempo` de cada vez, e devolve os resultados pela ordem dos itens.
fn varios<T: Sync, R: Send>(itens: &[T], ao_mesmo_tempo: usize, trabalho: impl Fn(&T) -> R + Sync) -> Vec<R> {
    let seguinte = AtomicUsize::new(0);
    let feitos: Vec<Mutex<Option<R>>> = itens.iter().map(|_| Mutex::new(None)).collect();
    std::thread::scope(|s| {
        for _ in 0..ao_mesmo_tempo.min(itens.len()) {
            s.spawn(|| loop {
                let i = seguinte.fetch_add(1, Ordering::Relaxed);
                let Some(x) = itens.get(i) else { break };
                let r = trabalho(x);
                *feitos[i].lock().unwrap() = Some(r);
            });
        }
    });
    feitos.into_iter().filter_map(|m| m.into_inner().unwrap()).collect()
}

/// Importa os ficheiros escolhidos. Corre fora da linha do ecrã (o ffprobe pode demorar em discos lentos).
/// Também lê a claquete QR de cada bruto (F2) e escreve cena/plano/take em `bruto.claquete` — só se o QR for da
/// peça deste projecto (`peca_id_hub`); se for de outra, não se usa e volta um `aviso` para o ecrã.
/// Com `pedido`, vai dizendo como corre (`importar-progresso`).
#[tauri::command]
pub async fn brutos_importar(
    app: tauri::AppHandle,
    caminhos: Vec<String>,
    peca_id_hub: Option<String>,
    pedido: Option<String>,
) -> Result<Vec<ImportadoComAviso>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let inicio = std::time::Instant::now();
        let (passos, prontos) = (AtomicUsize::new(0), AtomicUsize::new(0));
        let total = caminhos.len();
        let avisar = |caminho: &str| {
            let Some(pedido) = &pedido else { return };
            let fraccao = passos.load(Ordering::Relaxed) as f64 / (total * PASSOS).max(1) as f64;
            let _ = app.emit("importar-progresso", ProgressoDaImportacao {
                pedido: pedido.clone(),
                prontos: prontos.load(Ordering::Relaxed),
                total,
                fraccao,
                nome: std::path::Path::new(caminho).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
                // Com menos do que isto feito, a conta salta muito.
                segundos_restantes: (fraccao > 0.15).then(|| (inicio.elapsed().as_secs_f64() * (1.0 - fraccao) / fraccao) as u64),
            });
        };
        varios(&caminhos, AO_MESMO_TEMPO, |c| {
            let caminho = std::path::Path::new(c);
            let dados = Cell::new(0);
            let passo = || {
                dados.set(dados.get() + 1);
                passos.fetch_add(1, Ordering::Relaxed);
                avisar(c);
            };
            avisar(c);
            let mut i = importar::importar(std::slice::from_ref(c)).remove(0);
            passo();
            let mut aviso = None;
            if let Some(b) = i.bruto.as_mut() {
                // Sem QR ou erro a ler: o bruto entra na mesma, sem claquete (arruma-se à mão no ecrã da F2).
                if let Ok(Some(q)) = crate::claquete::ler_e_arrumar(&app, caminho, b.media.duracao_ms, &passo) {
                    let outra = crate::claquete::titulo_da_peca(&app, &q.peca_id);
                    match crate::claquete::claquete_para_o_projecto(&q, peca_id_hub.as_deref(), outra) {
                        Ok(c) => b.claquete = Some(c),
                        Err(a) => aviso = Some(a),
                    }
                }
                // Silêncio da sala no início do bruto (F2): amostra de ruído para limpar o som mais tarde.
                if let Some(r) = crate::claquete::amostra_de_ruido_guardada(&app, caminho) {
                    b.ruido_da_sala = Some(crate::projecto::Trecho { inicio_ms: r.inicio_ms, fim_ms: r.fim_ms });
                }
            }
            passos.fetch_add(PASSOS - dados.get(), Ordering::Relaxed);
            prontos.fetch_add(1, Ordering::Relaxed);
            avisar(c);
            let na_rede = importar::na_rede(caminho);
            ImportadoComAviso { importado: i, aviso, na_rede }
        })
    })
    .await
    .map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct EstadoFerramentas {
    pub ffmpeg: Result<String, String>,
    pub ffprobe: Result<String, String>,
}

/// Confirma que o ffmpeg e o ffprobe estão instalados com o editor (diagnóstico no ecrã).
#[tauri::command]
pub async fn ferramentas_estado() -> EstadoFerramentas {
    tauri::async_runtime::spawn_blocking(|| EstadoFerramentas {
        ffmpeg: ferramentas::versao("ffmpeg"),
        ffprobe: ferramentas::versao("ffprobe"),
    })
    .await
    .unwrap_or_else(|e| EstadoFerramentas { ffmpeg: Err(e.to_string()), ffprobe: Err(e.to_string()) })
}

/// Para cada caminho, se o ficheiro existe agora (ex.: avisar que o disco externo não está ligado).
#[tauri::command(async)]
pub fn ficheiros_existem(caminhos: Vec<String>) -> Vec<bool> {
    caminhos.iter().map(|c| std::path::Path::new(c).is_file()).collect()
}

// ───────────────────────── Análise, montagem e exportação ─────────────────────────

use super::{audio, bocados, chaves, claude, exportar, guardadas, modelos, pesado, scribe, sugerir, whisper};
use std::future::Future;

use futures_util::stream::{self, StreamExt};

use crate::hub::ia::Operacao;
use crate::ia::{ligacao, objectivo};

use crate::projecto::{AnaliseClaude, Bruto, LinhaDoTempo, Objectivo, Palavra, Projecto, Sugestao, Transcricao, TrechoProposto};
use tauri::{Emitter, Manager};

#[derive(Serialize, Clone)]
pub struct Progresso {
    /// `transcrever`, `silencios`, `exportar`…
    pub etapa: String,
    pub texto: String,
    /// 0–1, ou `null` se não se souber.
    pub fraccao: Option<f64>,
}

fn avisar(app: &tauri::AppHandle, etapa: &str, texto: String, fraccao: Option<f64>) {
    let _ = app.emit("corte-progresso", Progresso { etapa: etapa.into(), texto, fraccao });
}

fn pasta_temporaria(app: &tauri::AppHandle, nome: &str) -> Result<std::path::PathBuf, String> {
    let p = app.path().app_cache_dir().map_err(|e| e.to_string())?.join(nome).join(crate::projecto::novo_id());
    std::fs::create_dir_all(&p).map_err(|e| e.to_string())?;
    Ok(p)
}

#[derive(Serialize)]
pub struct EstadoModelo {
    pub modelo: modelos::Modelo,
    pub presente: bool,
    pub tamanho: u64,
}

#[tauri::command]
pub fn modelos_estado(app: tauri::AppHandle) -> Result<Vec<EstadoModelo>, String> {
    [modelos::Modelo::Small, modelos::Modelo::Medium]
        .into_iter()
        .map(|m| Ok(EstadoModelo { modelo: m, presente: modelos::presente(&modelos::caminho(&app, m)?, m), tamanho: m.tamanho() }))
        .collect()
}

#[tauri::command]
pub async fn modelo_descarregar(app: tauri::AppHandle, modelo: modelos::Modelo) -> Result<(), String> {
    modelos::descarregar(&app, modelo).await.map(|_| ())
}

#[derive(Serialize)]
pub struct Analise {
    pub transcricoes: Vec<Transcricao>,
    pub sugestoes: Vec<Sugestao>,
    /// Brutos que não se conseguiram analisar, com o motivo.
    pub erros: Vec<(String, String)>,
    /// Coisas que correram pior do que o previsto mas não pararam a análise (ex.: o Claude recusou).
    pub avisos: Vec<String>,
}

#[derive(Debug, Clone, Copy, Serialize, serde::Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Motor {
    /// ElevenLabs Scribe (padrão, decisão do Diogo a 21/12/2026). O áudio sai para o ElevenLabs.
    Scribe,
    /// whisper.cpp local, sem rede.
    Whisper,
}

/// O que analisar.
#[derive(Debug, Clone, Copy, Default, serde::Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Modo {
    /// Só os brutos ainda sem transcrição.
    #[default]
    Novos,
    /// Só ouvir o que falta: o Claude lê depois (`Claude`), quando já se sabe para que é o vídeo.
    Ouvir,
    /// Só o Claude, sobre as transcrições que ele ainda não leu. Não repete o Scribe (que custa).
    Claude,
    /// O Claude outra vez, nas transcrições que leu para outro objectivo.
    Reler,
    /// Todos os brutos outra vez; se um falhar, fica a transcrição que já tinha.
    DeNovo,
}

/// Um bruto sem faixa de som não se transcreve: entra na linha do tempo inteiro, com a transcrição vazia.
fn transcricao_sem_som(b: &crate::projecto::Bruto) -> Option<Transcricao> {
    b.media.audio.is_none().then(|| Transcricao {
        bruto_id: b.id.clone(),
        motor: "sem som".into(),
        feita_em: crate::projecto::agora(),
        lingua: None,
        palavras: vec![],
        silencios_ms: vec![],
        claude: None,
    })
}

/// O Claude lê a transcrição e deixa nela os takes, as correcções e os inícios de legenda. `de_novo`: mesmo que já a tenha lido noutra peça.
async fn pedir_ao_claude(app: &tauri::AppHandle, nome: &str, t: &mut Transcricao, o: &Objectivo, de_novo: bool, andar: impl Fn(usize, usize)) -> Result<(), String> {
    let cliente = ligacao::cliente(app, Operacao::Texto).await?;
    let resp = claude::analisar_tudo(&cliente, nome, &t.palavras, o, &pasta_guardadas(app)?, de_novo, andar).await?;
    let ap = claude::aplicar(&t.bruto_id, &t.palavras, &resp, sugerir::Afinacao::default().margem_ms);
    t.palavras = ap.palavras_corrigidas;
    // Ao ler outra vez, o que já se tinha corrigido continua a poder ver-se.
    let mut alteracoes = t.claude.take().map(|c| c.alteracoes).unwrap_or_default();
    alteracoes.extend(ap.alteracoes);
    t.claude = Some(AnaliseClaude {
        modelo: claude::MODELO.into(),
        objectivo: objectivo::ficha(&o.codigo).codigo.clone(),
        takes: ap.sugestoes.iter().map(|s| TrechoProposto { inicio_ms: s.inicio_ms, fim_ms: s.fim_ms, motivo: s.motivo.clone() }).collect(),
        inicios_legenda_ms: ap.inicios_de_legenda_ms,
        correccoes: alteracoes.len(),
        alteracoes,
    });
    Ok(())
}

/// Pasta das transcrições guardadas (ver `guardadas`).
pub(crate) fn pasta_guardadas(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("transcricoes"))
}

/// Guarda já no disco; se não conseguir, a análise continua com um aviso.
fn guardar_ou_avisar(pasta: &std::path::Path, projecto_id: &str, nome: &str, t: &Transcricao, avisos: &mut Vec<String>) {
    if let Err(e) = guardadas::guardar(pasta, projecto_id, t) {
        avisos.push(format!("{nome}: não consegui guardar já a transcrição ({e}). Não feches o editor antes de a análise acabar."));
    }
}

/// Quem ouve os brutos e quem lê o texto (nos testes, um a fingir). `i` de `n` é para o progresso.
trait Motores {
    fn ouvir(&self, b: &Bruto, i: usize, n: usize) -> impl Future<Output = Result<Transcricao, String>> + Send;
    fn ler(&self, nome: &str, t: &mut Transcricao, i: usize, n: usize) -> impl Future<Output = Result<(), String>> + Send;
    fn ao_mesmo_tempo(&self) -> usize {
        1
    }
}

const SCRIBE: &str = "ElevenLabs Scribe v2";

/// Quase todo o tempo é à espera da resposta: três brutos de cada vez demoram pouco mais do que um.
const PEDIDOS_AO_MESMO_TEMPO: usize = 3;

/// Transcreve o que falta com `ouvir` e passa cada texto por `ler` (o Claude), guardando cada passo no disco logo que
/// chega. O que já estava guardado de uma análise interrompida não volta ao motor (a não ser em «Analisar de novo»).
async fn transcrever_os_que_faltam(
    p: &mut Projecto,
    modo: Modo,
    pasta: &std::path::Path,
    motores: &impl Motores,
) -> (Vec<(String, String)>, Vec<String>) {
    let (mut erros, mut avisos) = (Vec::new(), Vec::new());
    if modo != Modo::DeNovo {
        guardadas::recuperar(pasta, p);
    }
    let ja_tem = |p: &Projecto, id: &str| p.corte.transcricoes.iter().any(|t| t.bruto_id == id);
    // De várias câmaras da mesma aula só se ouve uma: as outras dizem o mesmo e pagavam-se outra vez.
    let calados = crate::camaras::calados(p);
    let por_fazer: Vec<_> = p.brutos.iter().filter(|b| !calados.contains(&b.id) && (modo == Modo::DeNovo || !ja_tem(p, &b.id))).cloned().collect();
    let (id, n) = (p.id.clone(), por_fazer.len());
    let mut feitos = stream::iter(por_fazer.into_iter().enumerate())
        .map(|(i, b)| {
            let id = &id;
            async move {
                let mut avisos = Vec::new();
                let r = match motores.ouvir(&b, i, n).await {
                    Ok(mut t) => {
                        if !t.palavras.is_empty() {
                            guardar_ou_avisar(pasta, id, &b.nome, &t, &mut avisos);
                            if let Err(e) = motores.ler(&b.nome, &mut t, i, n).await {
                                avisos.push(format!("{}: {e}", b.nome));
                            }
                            if t.claude.is_some() {
                                guardar_ou_avisar(pasta, id, &b.nome, &t, &mut avisos);
                            }
                        }
                        Ok(t)
                    }
                    Err(e) => Err(e),
                };
                (b, r, avisos)
            }
        })
        .buffered(motores.ao_mesmo_tempo());
    while let Some((b, r, mais)) = feitos.next().await {
        avisos.extend(mais);
        match r {
            Ok(t) => guardadas::por(p, t),
            Err(e) if ja_tem(p, &b.id) => erros.push((b.nome.clone(), format!("{e} — ficou a análise anterior"))),
            Err(e) => erros.push((b.nome.clone(), e)),
        }
    }
    drop(feitos);
    (erros, avisos)
}

struct MotoresDoEditor {
    /// «Analisar de novo»: o que se ouviu e leu noutra peça não serve.
    de_novo: bool,
    objectivo: Objectivo,
    app: tauri::AppHandle,
    tmp: std::path::PathBuf,
    motor: Motor,
    /// O Claude pode ler o texto (há IA no Hub).
    com_claude: bool,
    modelo: modelos::Modelo,
    caminho_modelo: std::path::PathBuf,
}

impl Motores for MotoresDoEditor {
    async fn ouvir(&self, b: &Bruto, i: usize, n: usize) -> Result<Transcricao, String> {
        avisar(&self.app, "transcrever", format!("A ouvir {} ({} de {n})", b.nome, i + 1), Some(i as f64 / n as f64));
        let hub = self.app.state::<crate::hub::ClienteDoHub>();
        let scribe = (self.motor == Motor::Scribe).then_some(&*hub);
        ouvir_bruto(b, &self.tmp, &super::copias::pasta(&self.app)?, &pasta_guardadas(&self.app)?, scribe, self.de_novo, self.modelo, &self.caminho_modelo, |k, de| {
            avisar(&self.app, "transcrever", format!("A ouvir {} (parte {} de {de})", b.nome, k + 1), Some((i as f64 + 0.5 * k as f64 / de as f64) / n as f64));
        })
        .await
    }
    async fn ler(&self, nome: &str, t: &mut Transcricao, i: usize, n: usize) -> Result<(), String> {
        if !self.com_claude {
            return Ok(());
        }
        avisar(&self.app, "claude", format!("O Claude a ler o texto de {nome}"), Some((i as f64 + 0.5) / n as f64));
        pedir_ao_claude(&self.app, nome, t, &self.objectivo, self.de_novo, |k, de| {
            avisar(&self.app, "claude", format!("O Claude a ler o texto de {nome} (parte {} de {de})", k + 1), Some((i as f64 + 0.5 + 0.5 * k as f64 / de as f64) / n as f64));
        }).await
    }
    /// Neste computador, um de cada vez já ocupa o processador todo.
    fn ao_mesmo_tempo(&self) -> usize {
        if self.motor == Motor::Scribe { PEDIDOS_AO_MESMO_TEMPO } else { 1 }
    }
}

/// O som para transcrever: da cópia leve, se já estiver feita (está neste computador e é pequena; o original pode ter gigabytes e
/// estar num disco de rede). Sem ela, ou se não servir, do original. Os tempos são os mesmos.
fn tirar_a_voz(cache: &std::path::Path, b: &Bruto, original: &std::path::Path, saida: &std::path::Path) -> Result<(), String> {
    if let Some(c) = super::copias::ja_feita(cache, b) {
        if audio::extrair_voz(&c, saida).is_ok() {
            return Ok(());
        }
    }
    audio::extrair_voz(original, saida)
}

/// As palavras tal como vieram do Scribe, a língua, e onde há silêncio.
pub(crate) type Ouvido = (Vec<Palavra>, Option<String>, Vec<(i64, i64)>);

/// Onde fica o que se ouviu de um ficheiro (um `Ouvido`), para outra peça não o pagar outra vez. `conteudo`: a chave dele (`guardado::conteudo`).
pub(crate) fn ouvido(raiz: &std::path::Path, conteudo: &str) -> bocados::Pago {
    bocados::Pago::novo(raiz, &format!("scribe_v2 {conteudo} {}", sugerir::Afinacao::default().pausa_minima_ms))
}

/// O som de um bruto passa a texto (Scribe, se `scribe` trouxer o Hub, ou whisper) e mede-se onde há silêncio. O que o Scribe já ouviu
/// noutra peça não se paga outra vez, a não ser com `de_novo`.
async fn ouvir_bruto(
    b: &Bruto,
    tmp: &std::path::Path,
    cache: &std::path::Path,
    raiz: &std::path::Path,
    scribe: Option<&crate::hub::ClienteDoHub>,
    de_novo: bool,
    modelo: modelos::Modelo,
    caminho_modelo: &std::path::Path,
    andar: impl Fn(usize, usize),
) -> Result<Transcricao, String> {
    if let Some(t) = transcricao_sem_som(b) {
        return Ok(t);
    }
    let transcricao = |motor: String, (palavras, lingua, silencios): Ouvido| Transcricao {
        bruto_id: b.id.clone(),
        motor,
        feita_em: crate::projecto::agora(),
        lingua,
        palavras,
        silencios_ms: silencios.into_iter().map(|(a, b)| [a, b]).collect(),
        claude: None,
    };
    let (fonte, conteudo) = crate::ia::guardado::conteudo(b)?;
    let (fonte, pago) = (fonte.caminho(), ouvido(raiz, &conteudo));
    if let Some(x) = pago.ler().filter(|_| scribe.is_some() && !de_novo) {
        return Ok(transcricao(SCRIBE.into(), x));
    }
    let audio_path = tmp.join(format!("{}.{}", crate::projecto::novo_id(), if scribe.is_some() { "flac" } else { "wav" }));
    let r = async {
        let (a2, b2, c2) = (audio_path.clone(), b.clone(), cache.to_path_buf());
        tauri::async_runtime::spawn_blocking(move || tirar_a_voz(&c2, &b2, &fonte, &a2)).await.map_err(|e| e.to_string())??;
        // Ficam guardados até acabar: ao retomar, o som pode vir da cópia em vez do original, e uns milissegundos de diferença
        // faziam pagar outra vez as partes já ouvidas.
        let (a2, dur, minima) = (audio_path.clone(), b.media.duracao_ms, sugerir::Afinacao::default().pausa_minima_ms);
        let guarda_silencios = bocados::Guarda::nova(raiz, &format!("silencios {conteudo} {minima}"));
        let silencios: Vec<(i64, i64)> = guarda_silencios
            .parte(0, || async move { tauri::async_runtime::spawn_blocking(move || audio::silencios(&a2, dur, minima)).await.map_err(|e| e.to_string())? })
            .await?;
        let t = match scribe {
            Some(hub) => {
                let guarda = bocados::Guarda::nova(raiz, &format!("scribe_v2 {conteudo} {silencios:?}"));
                let (p, l) = bocados::ouvir(&audio_path, b.media.duracao_ms, &silencios, &guarda, andar, |som| async move {
                    scribe::interpretar(&ligacao::com_segunda_vez(|| crate::hub::ia::transcrever(hub, &som)).await?)
                })
                .await?;
                let x = (p, l, silencios);
                pago.guardar(&x);
                guarda.acabou();
                transcricao(SCRIBE.into(), x)
            }
            None => {
                let linhas = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).min(8);
                let (m, a2) = (caminho_modelo.to_path_buf(), audio_path.clone());
                let (p, l) = tauri::async_runtime::spawn_blocking(move || {
                    let _vez = pesado::vez("Transcrição neste computador", "", pesado::Peso::Normal, None);
                    whisper::transcrever(&m, &a2, linhas)
                })
                    .await
                    .map_err(|e| e.to_string())??;
                transcricao(format!("whisper.cpp {}", modelo.ficheiro().trim_end_matches(".bin")), (p, l, silencios))
            }
        };
        guarda_silencios.acabou();
        Ok(t)
    }
    .await;
    let _ = std::fs::remove_file(&audio_path);
    r
}

/// Transcreve os brutos (Scribe ou whisper), encontra os silêncios e, se houver IA no Hub, pede ao Claude
/// takes, correcções e legendas sobre o texto. Depois sugere os cortes. `modo` diz que brutos (ver `Modo`).
/// Devolve só `corte.transcricoes` e `corte.sugestoes` (o ecrã junta-os ao projecto) e os avisos.
#[tauri::command]
pub async fn corte_analisar(
    app: tauri::AppHandle,
    projecto: Projecto,
    motor: Motor,
    modelo: modelos::Modelo,
    modo: Option<Modo>,
) -> Result<Analise, String> {
    let modo = modo.unwrap_or_default();
    let hub = app.state::<crate::hub::ClienteDoHub>();
    let sem_claude = crate::hub::ia::disponivel(&hub, chaves::Servico::Anthropic).await.err();
    let pasta = pasta_guardadas(&app)?;
    let mut p = projecto;
    let mut avisos: Vec<String> = Vec::new();

    if modo == Modo::Claude || modo == Modo::Reler {
        if let Some(porque) = sem_claude {
            return Err(porque);
        }
        let mut erros: Vec<(String, String)> = Vec::new();
        guardadas::recuperar(&pasta, &mut p);
        let nomes: std::collections::HashMap<String, String> = p.brutos.iter().map(|b| (b.id.clone(), b.nome.clone())).collect();
        let calados = crate::camaras::calados(&p);
        let por_ler: Vec<usize> = (0..p.corte.transcricoes.len())
            .filter(|&i| !calados.contains(&p.corte.transcricoes[i].bruto_id))
            .filter(|&i| {
                let t = &p.corte.transcricoes[i];
                (t.claude.is_none() && !t.palavras.is_empty()) || (modo == Modo::Reler && objectivo::lido_para_outro(&p, t))
            })
            .collect();
        let (o, n) = (&p.objectivo, por_ler.len());
        let lidos: Vec<_> = stream::iter(por_ler.into_iter().enumerate())
            .map(|(k, i)| {
                let (mut t, app, pasta, id) = (p.corte.transcricoes[i].clone(), &app, &pasta, &p.id);
                let nome = nomes.get(&t.bruto_id).cloned().unwrap_or_default();
                // Um texto já lido só chega aqui por se ter pedido para o ler outra vez.
                let de_novo = t.claude.is_some();
                async move {
                    avisar(app, "claude", format!("O Claude a ler o texto de {nome}"), Some(k as f64 / n as f64));
                    let r = pedir_ao_claude(app, &nome, &mut t, o, de_novo, |x, de| {
                        avisar(app, "claude", format!("O Claude a ler o texto de {nome} (parte {} de {de})", x + 1), Some((k as f64 + x as f64 / de as f64) / n as f64))
                    })
                    .await;
                    // Guarda-se logo: se o editor se fechar a meio, o que já se pagou não se perde.
                    let mut avisos = Vec::new();
                    if r.is_ok() {
                        guardar_ou_avisar(pasta, id, &nome, &t, &mut avisos);
                    }
                    (i, nome, r.map(|()| t), avisos)
                }
            })
            .buffered(PEDIDOS_AO_MESMO_TEMPO)
            .collect()
            .await;
        for (i, nome, r, mais) in lidos {
            avisos.extend(mais);
            match r {
                Ok(t) => p.corte.transcricoes[i] = t,
                Err(e) => erros.push((nome, e)),
            }
        }
        let sugestoes = sugerir::por_decidir(&p, &objectivo::afinacao(&p));
        return Ok(Analise { transcricoes: p.corte.transcricoes, sugestoes, erros, avisos });
    }

    if motor == Motor::Scribe {
        crate::hub::ia::disponivel(&hub, chaves::Servico::Elevenlabs).await.map_err(|e| format!("{e} Ou escolhe «Neste computador» nas definições da transcrição."))?;
    }
    let caminho_modelo = modelos::caminho(&app, modelo)?;
    if motor == Motor::Whisper && !modelos::presente(&caminho_modelo, modelo) {
        return Err("o modelo do whisper ainda não foi descarregado".into());
    }
    let tmp = pasta_temporaria(&app, "analise")?;
    if let Some(porque) = &sem_claude {
        avisos.push(format!("{porque} Sem a IA, as frases repetidas vêm das regras automáticas e não há correcção de ortografia."));
    }
    let motores = MotoresDoEditor { de_novo: modo == Modo::DeNovo, objectivo: p.objectivo.clone(), app: app.clone(), tmp: tmp.clone(), motor, com_claude: sem_claude.is_none() && modo != Modo::Ouvir, modelo, caminho_modelo };
    let (erros, mais) = transcrever_os_que_faltam(&mut p, modo, &pasta, &motores).await;
    avisos.extend(mais);
    let _ = std::fs::remove_dir_all(&tmp);
    avisar(&app, "sugerir", "A procurar pausas e takes repetidos".into(), Some(1.0));
    let sugestoes = sugerir::por_decidir(&p, &objectivo::afinacao(&p));
    Ok(Analise { transcricoes: p.corte.transcricoes, sugestoes, erros, avisos })
}

/// Ao abrir um projecto: o que uma análise interrompida já tinha ouvido e não chegou ao ficheiro. `null` se não há nada.
/// As que o ficheiro no disco já tem apagam-se da pasta das guardadas.
#[tauri::command]
pub fn corte_recuperar(app: tauri::AppHandle, caminho: String, projecto: Projecto) -> Result<Option<Analise>, String> {
    let pasta = pasta_guardadas(&app)?;
    if let Ok(no_disco) = crate::projecto::abrir(std::path::Path::new(&caminho)) {
        guardadas::limpar(&pasta, &no_disco);
    }
    Ok(recuperar_de(&pasta, projecto))
}

fn recuperar_de(pasta: &std::path::Path, mut p: Projecto) -> Option<Analise> {
    let voltam = guardadas::recuperar(pasta, &mut p);
    if voltam.is_empty() {
        return None;
    }
    let nomes: Vec<&str> = p.brutos.iter().filter(|b| voltam.contains(&b.id)).map(|b| b.nome.as_str()).collect();
    let aviso = format!("A última análise ficou a meio. O que já estava transcrito voltou, sem se pagar outra vez: {}.", nomes.join(", "));
    let sugestoes = sugerir::por_decidir(&p, &objectivo::afinacao(&p));
    Some(Analise { transcricoes: p.corte.transcricoes, sugestoes, erros: vec![], avisos: vec![aviso] })
}

/// Volta a sugerir (sem transcrever), mantendo o que o Davi já aceitou ou recusou.
#[tauri::command]
pub fn corte_sugerir(projecto: Projecto) -> Vec<Sugestao> {
    sugerir::por_decidir(&projecto, &objectivo::afinacao(&projecto))
}

/// Linha do tempo com as sugestões aceites.
#[tauri::command]
pub fn corte_montar(projecto: Projecto) -> LinhaDoTempo {
    crate::ia::por_cima::montada(&projecto, &objectivo::afinacao(&projecto))
}

#[derive(Serialize)]
pub struct ClipsAcertados {
    pub clips: Vec<crate::projecto::Clip>,
    pub avisos: Vec<String>,
}

/// Os clips de «Vídeo 1» depois de uma decisão ou de uma análise, sem deitar fora o que se editou à mão (ver `edicao`).
#[tauri::command]
pub fn corte_acertar(projecto: Projecto, mudadas: Vec<String>, novos: Vec<String>) -> ClipsAcertados {
    let (clips, avisos) = super::edicao::acertar(&projecto, &mudadas, &novos, &objectivo::afinacao(&projecto));
    ClipsAcertados { clips, avisos }
}

/// Pasta com a letra das legendas (Montserrat): no instalador em `legendas`, em desenvolvimento em `recursos/legendas`.
fn pasta_fontes(app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    let instalada = app.path().resource_dir().ok().map(|r| r.join("legendas"));
    let desenvolvimento = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("recursos").join("legendas");
    [instalada, Some(desenvolvimento)].into_iter().flatten().find(|p| p.join("Montserrat_700Bold.ttf").is_file())
}

/// A exportação a correr (só uma de cada vez) e o sinal para a cancelar.
static EXPORTACAO: std::sync::Mutex<Option<std::sync::Arc<std::sync::atomic::AtomicBool>>> = std::sync::Mutex::new(None);

/// Corre `f` se não houver nenhuma exportação, e não deixa começar nenhuma enquanto isso. `None` = há uma, e não correu.
pub(super) fn sem_exportar<T>(f: impl FnOnce() -> T) -> Option<T> {
    let e = EXPORTACAO.lock().unwrap();
    e.is_none().then(f)
}

#[tauri::command]
pub async fn corte_exportar(app: tauri::AppHandle, projecto: Projecto, saida: String) -> Result<exportar::Relatorio, String> {
    let cancelar = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    {
        let mut e = EXPORTACAO.lock().unwrap();
        if e.is_some() {
            return Err("já há uma exportação a correr: espera que acabe ou cancela-a".into());
        }
        *e = Some(cancelar.clone());
    }
    let r = exportar_agora(app, projecto, saida, cancelar).await;
    *EXPORTACAO.lock().unwrap() = None;
    r
}

async fn exportar_agora(
    app: tauri::AppHandle,
    projecto: Projecto,
    saida: String,
    cancelar: std::sync::Arc<std::sync::atomic::AtomicBool>,
) -> Result<exportar::Relatorio, String> {
    let tmp = pasta_temporaria(&app, "exportar")?;
    let sons = super::copias::pasta(&app)?;
    let fontes = pasta_fontes(&app);
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(f) = super::espaco::falta(&projecto, std::path::Path::new(&saida).parent().unwrap_or(&tmp), &sons) {
            let _ = std::fs::remove_dir_all(&tmp);
            return Err(f);
        }
        avisar(&app, "exportar", "A acabar o que estava a fazer antes de exportar".into(), None);
        let Some(vez) = pesado::vez("Exportação", "", pesado::Peso::Urgente, Some(&cancelar)) else {
            let _ = std::fs::remove_dir_all(&tmp);
            return Err(exportar::CANCELADA.into());
        };
        avisar(&app, "exportar", "A preparar".into(), None);
        let r = exportar::exportar_com(&projecto, std::path::Path::new(&saida), &tmp, &sons, fontes.as_deref(), &cancelar, &|f| {
            vez.andar(f);
            avisar(&app, "exportar", "A exportar".into(), Some(f))
        });
        if let Ok(r) = &r {
            vez.nota(&r.feito_por);
        }
        let _ = std::fs::remove_dir_all(&tmp);
        r
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Pára a exportação a correr: mata o ffmpeg e apaga o ficheiro parcial. Sem exportação, não faz nada.
#[tauri::command]
pub fn corte_exportar_cancelar() {
    if let Some(c) = EXPORTACAO.lock().unwrap().as_ref() {
        c.store(true, std::sync::atomic::Ordering::Relaxed);
    }
}

/// O que impede exportar, em frases (vazio = pode exportar). O ecrã mostra-o antes de pedir onde guardar.
#[tauri::command(async)]
pub fn corte_verificar(projecto: Projecto) -> Vec<String> {
    exportar::verificar(&projecto)
}

/// Quanto disco vai ocupar a exportação e quanto há, para o ecrã o dizer antes de começar.
#[tauri::command(async)]
pub fn corte_exportar_espaco(app: tauri::AppHandle, projecto: Projecto) -> Result<super::espaco::Espaco, String> {
    let pasta = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    Ok(super::espaco::a_dizer(&projecto, &pasta))
}

#[derive(Serialize)]
pub struct GanchosDeTeste {
    /// `HN_TESTE_IMPORTAR`: ficheiro a importar sem abrir a janela de escolher.
    pub importar: Option<String>,
    /// `HN_TESTE_EXPORTAR`: pasta para onde exportar sem a janela de gravar.
    pub exportar: Option<String>,
    /// `HN_TESTE_MUSICA`: ficheiro de música a escolher sem abrir a janela (F2).
    pub musica: Option<String>,
    /// `HN_TESTE_PASTA`: pasta onde procurar os vídeos em falta, sem abrir a janela.
    pub pasta: Option<String>,
    /// `HN_TESTE_FOTO`: imagem a abrir na Foto sem abrir a janela.
    pub foto: Option<String>,
    /// `HN_TESTE_VETOR` e `HN_TESTE_VETOR_COLOCAR`: desenho a abrir, e a pôr dentro de outro, sem abrir a janela.
    pub vetor: Option<String>,
    pub vetor_colocar: Option<String>,
    /// `HN_TESTE_PAGINA` e `HN_TESTE_PAGINA_COLOCAR`: o mesmo, no módulo Página.
    pub pagina: Option<String>,
    pub pagina_colocar: Option<String>,
    /// `HN_TESTE_ENVATO`: há uma Envato a fingir neste computador, e o cartão dela aparece (`hub::envato`).
    pub envato: bool,
}

/// Ganchos só para os testes automáticos (F4, tauri-driver no Windows do GitHub). Só existem se a variável estiver
/// definida no arranque; no uso normal ficam `null` e o ecrã abre as janelas do Windows como sempre.
#[tauri::command]
pub fn teste_ganchos() -> GanchosDeTeste {
    let ler = |n: &str| std::env::var(n).ok().filter(|v| !v.trim().is_empty());
    GanchosDeTeste { importar: ler("HN_TESTE_IMPORTAR"), exportar: ler("HN_TESTE_EXPORTAR"), musica: ler("HN_TESTE_MUSICA"), pasta: ler("HN_TESTE_PASTA"), foto: ler("HN_TESTE_FOTO"), vetor: ler("HN_TESTE_VETOR"), vetor_colocar: ler("HN_TESTE_VETOR_COLOCAR"), pagina: ler("HN_TESTE_PAGINA"), pagina_colocar: ler("HN_TESTE_PAGINA_COLOCAR"), envato: crate::hub::envato::em_teste() }
}

#[derive(Serialize)]
pub struct VerificacaoLegendas {
    /// Legendas que vão sair (feitas do corte actual — refazem-se sempre que o corte muda).
    pub blocos: Vec<crate::projecto::BlocoLegenda>,
    /// De onde vem cada palavra dos blocos, pela mesma ordem (para corrigir o texto à mão).
    pub origens: Vec<super::legendas::Origem>,
    /// Diferenças entre as legendas e o que é dito (vazio = tudo dito está legendado e nada foi acrescentado).
    pub diferencas: Vec<String>,
    /// Correcções do Claude ao que o Scribe ouviu, para o Davi ver: (bruto, alteração).
    pub alteracoes: Vec<(String, crate::projecto::Alteracao)>,
}

/// Legendas tal como sairão na exportação, verificadas palavra a palavra contra a transcrição.
#[tauri::command]
pub fn corte_legendas_verificar(projecto: Projecto) -> VerificacaoLegendas {
    let p = &projecto;
    let (palavras, origens) = super::legendas::palavras_das_legendas(p);
    let blocos = super::legendas::blocos(&palavras, &p.legendas.estilo, &super::legendas::quebras_na_linha_do_tempo(p));
    let diferencas = super::legendas::verificar(&palavras, &blocos);
    let alteracoes = p
        .corte
        .transcricoes
        .iter()
        .filter_map(|t| {
            let nome = p.brutos.iter().find(|b| b.id == t.bruto_id)?.nome.clone();
            Some(t.claude.as_ref()?.alteracoes.iter().map(move |a| (nome.clone(), a.clone())))
        })
        .flatten()
        .collect();
    VerificacaoLegendas { blocos, origens, diferencas, alteracoes }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn varios_ao_mesmo_tempo_saem_pela_ordem() {
        let agora = AtomicUsize::new(0);
        let maximo = AtomicUsize::new(0);
        let r = varios(&[30u64, 1, 20, 1, 1, 10], 3, |ms| {
            maximo.fetch_max(agora.fetch_add(1, Ordering::SeqCst) + 1, Ordering::SeqCst);
            std::thread::sleep(std::time::Duration::from_millis(*ms));
            agora.fetch_sub(1, Ordering::SeqCst);
            ms * 2
        });
        assert_eq!(r, [60, 2, 40, 2, 2, 20]);
        assert!((2..=3).contains(&maximo.load(Ordering::SeqCst)));
        assert!(varios(&[] as &[u8], 3, |x| *x).is_empty());
    }

    /// Defeito 6: um vídeo sem faixa de som fazia falhar a extracção da voz e nunca entrava na linha do tempo.
    #[test]
    fn bruto_sem_som_entra_inteiro_na_linha_do_tempo() {
        let pasta = std::env::temp_dir().join(format!("hn-semsom-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let video = pasta.join("mudo.mp4");
        let ok = std::process::Command::new("ffmpeg")
            .args(["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=25", "-t", "2", "-pix_fmt", "yuv420p"])
            .arg(&video)
            .status();
        if !matches!(ok, Ok(s) if s.success()) {
            eprintln!("ffmpeg indisponível: teste ignorado");
            return;
        }
        // A causa: não há som para extrair.
        assert!(audio::extrair_voz(&video, &pasta.join("v.wav")).is_err());
        let b = importar::importar_um(&video).unwrap();
        let t = transcricao_sem_som(&b).expect("sem som");
        assert_eq!(t.motor, "sem som");
        let mut p = crate::projecto::novo("x", None);
        p.brutos.push(b);
        p.corte.transcricoes.push(t);
        assert!(corte_sugerir(p.clone()).is_empty());
        assert_eq!(corte_montar(p).faixas[0].clips.len(), 1);
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Os brutos do Diogo estão numa NAS: com a cópia leve feita, o original já não se lê para ouvir (23/12/2026).
    #[test]
    fn a_voz_sai_da_copia_leve_com_os_mesmos_tempos() {
        let pasta = pasta_nova("voz-copia");
        std::fs::create_dir_all(&pasta).unwrap();
        let video = pasta.join("C0001.mov");
        // Duas faixas, como nas câmaras: vale a primeira, que é a do visor e a da exportação. E o som começa depois da imagem.
        let r = std::process::Command::new("ffmpeg")
            .args(["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=25:d=8", "-itsoffset", "0.2", "-f", "lavfi", "-i"])
            .arg("aevalsrc='0.4*sin(2*PI*440*t)*(lt(t,2)+between(t,3.5,5)+gt(t,6.2))':s=48000:d=7.5")
            .args(["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo:d=7.5", "-map", "0:v", "-map", "1:a", "-map", "2:a", "-c:v", "mpeg4", "-c:a", "pcm_s16le"])
            .arg(&video)
            .status()
            .unwrap();
        assert!(r.success());
        let b = importar::importar_um(&video).unwrap();
        let cache = pasta.join("cache");
        let ouvir = |nome: &str| {
            let f = pasta.join(nome);
            tirar_a_voz(&cache, &b, &video, &f).map(|_| audio::silencios(&f, b.media.duracao_ms, 350).unwrap())
        };
        let do_original = ouvir("a.flac").unwrap();
        assert_eq!(do_original.len(), 2, "{do_original:?}");
        assert!((do_original[0].0 - 2200).abs() <= 5, "o som começa 0,2 s depois da imagem: {do_original:?}");
        crate::corte::copias::fazer(&cache, &b, &|_| {}).unwrap();
        // O original fica ilegível, com o mesmo tamanho e a mesma data: só a cópia pode dar o som.
        let m = std::fs::metadata(&video).unwrap();
        std::fs::write(&video, vec![0u8; m.len() as usize]).unwrap();
        std::fs::File::options().append(true).open(&video).unwrap().set_modified(m.modified().unwrap()).unwrap();
        let da_copia = ouvir("b.flac").unwrap();
        println!("original {do_original:?}, cópia {da_copia:?}");
        assert_eq!(da_copia.len(), 2);
        for (x, y) in do_original.iter().zip(&da_copia) {
            assert!((x.0 - y.0).abs() <= 5 && (x.1 - y.1).abs() <= 5, "{do_original:?} {da_copia:?}");
        }
        // Uma cópia estragada não impede de ouvir: tenta-se o original (que aqui já não se lê).
        std::fs::write(crate::corte::copias::ja_feita(&cache, &b).unwrap(), b"x").unwrap();
        assert!(ouvir("c.flac").is_err());
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// A segunda peça com os mesmos vídeos pagava outra vez o Scribe (28/12/2026). O Hub é de mentira e numera as respostas.
    #[tokio::test(flavor = "multi_thread")]
    async fn o_mesmo_ficheiro_noutra_peca_nao_se_ouve_outra_vez() {
        use axum::{routing::post, Json, Router};
        let pedidos = std::sync::Arc::new(AtomicUsize::new(0));
        let n = pedidos.clone();
        let app = Router::new()
            .route("/rest/v1/rpc/editor_ia_estado", post(|| async { Json(serde_json::json!({"pode": true, "ligada": true, "transcrever": true})) }))
            .route("/functions/v1/editor-ia/transcrever", post(move || async move {
                let texto = format!("ouvido{}", n.fetch_add(1, Ordering::SeqCst));
                Json(serde_json::json!({"language_code": "por", "words": [{"text": texto, "start": 0.2, "end": 0.6}]}))
            }));
        let porta = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let hub = crate::hub::ClienteDoHub::de_teste(&format!("http://{}", porta.local_addr().unwrap()));
        tokio::spawn(async move { axum::serve(porta, app).await.unwrap() });

        let pasta = pasta_nova("ouvido");
        std::fs::create_dir_all(&pasta).unwrap();
        let (a, noutra, mudado) = (pasta.join("C0001.MP4"), pasta.join("outro nome.mp4"), pasta.join("C0002.MP4"));
        let r = std::process::Command::new("ffmpeg")
            .args(["-v", "error", "-f", "lavfi", "-i", "aevalsrc='0.4*sin(2*PI*440*t)*(lt(t,1)+gt(t,2))':s=48000:d=3", "-c:a", "aac"])
            .arg(&a)
            .status();
        if !matches!(r, Ok(s) if s.success()) {
            eprintln!("ffmpeg indisponível: teste ignorado");
            return;
        }
        std::fs::copy(&a, &noutra).unwrap();
        // O mesmo tamanho e outro conteúdo.
        let mut bytes = std::fs::read(&a).unwrap();
        *bytes.last_mut().unwrap() ^= 1;
        std::fs::write(&mudado, bytes).unwrap();

        let ouvir = async |b: Bruto, de_novo: bool| {
            let t = ouvir_bruto(&b, &pasta, &pasta.join("copias"), &pasta.join("transcricoes"), Some(&hub), de_novo, modelos::Modelo::Small, std::path::Path::new(""), |_, _| {}).await.unwrap();
            assert_eq!((t.bruto_id.as_str(), t.motor.as_str(), t.lingua.as_deref(), t.silencios_ms.len(), t.claude.is_none()), (b.id.as_str(), SCRIBE, Some("por"), 1, true));
            t.palavras[0].texto.clone()
        };
        let bruto = |f: &std::path::Path| importar::importar_um(f).unwrap();
        assert_eq!(ouvir(bruto(&a), false).await, "ouvido0");
        assert_eq!(ouvir(bruto(&noutra), false).await, "ouvido0");
        assert_eq!(ouvir(bruto(&mudado), false).await, "ouvido1", "outro conteúdo não apanha o texto deste");
        // «Analisar de novo» vai mesmo ao Scribe, e fica o que ele disse agora.
        assert_eq!(ouvir(bruto(&a), true).await, "ouvido2");
        assert_eq!(ouvir(bruto(&noutra), false).await, "ouvido2");
        // Com o disco desligado, a cópia leve é do mesmo vídeo.
        let mut desligado = bruto(&noutra);
        std::fs::remove_file(&noutra).unwrap();
        desligado.comprimido = Some(crate::projecto::Comprimido { caminho: Some(mudado.display().to_string()), ..Default::default() });
        assert_eq!(ouvir(desligado, false).await, "ouvido2");
        assert_eq!(pedidos.load(Ordering::SeqCst), 3);
        std::fs::remove_dir_all(pasta).unwrap();
    }

    fn pasta_nova(nome: &str) -> std::path::PathBuf {
        std::env::temp_dir().join(format!("hn-{nome}-{}", crate::projecto::novo_id()))
    }

    fn projecto_com_brutos(n: usize) -> Projecto {
        let mut p = crate::projecto::novo("x", None);
        for i in 0..n {
            p.brutos.push(Bruto {
                id: format!("b{i}"),
                nome: format!("C000{i}.MP4"),
                original: crate::projecto::Original { caminho: "x".into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
                comprimido: None,
                media: crate::projecto::Media { duracao_ms: 5000, ..Default::default() },
                claquete: None,
                ruido_da_sala: None,
            });
        }
        p
    }

    fn ouvida(id: &str, texto: &str) -> Transcricao {
        let palavras = vec![crate::projecto::Palavra { texto: texto.into(), inicio_ms: 100, fim_ms: 400, confianca: None }];
        Transcricao { bruto_id: id.into(), motor: "ElevenLabs Scribe v1".into(), feita_em: crate::projecto::agora(), palavras, ..Default::default() }
    }

    fn com_claude(t: &mut Transcricao) {
        t.claude = Some(AnaliseClaude { modelo: "m".into(), ..Default::default() });
    }

    /// Motor a fingir, que pára para sempre no bruto `parar_em` (a aplicação fechou-se aí).
    struct AFingir {
        parar_em: Option<&'static str>,
        ouvidos: std::sync::Mutex<Vec<String>>,
        lidos: std::sync::Mutex<Vec<String>>,
    }
    impl Motores for AFingir {
        async fn ouvir(&self, b: &Bruto, _: usize, _: usize) -> Result<Transcricao, String> {
            if self.parar_em == Some(b.id.as_str()) {
                std::future::pending::<()>().await;
            }
            self.ouvidos.lock().unwrap().push(b.id.clone());
            Ok(ouvida(&b.id, "olá"))
        }
        async fn ler(&self, _: &str, t: &mut Transcricao, _: usize, _: usize) -> Result<(), String> {
            self.lidos.lock().unwrap().push(t.bruto_id.clone());
            com_claude(t);
            Ok(())
        }
    }

    /// Devolve os brutos que o motor ouviu e os que o Claude leu.
    fn analisar(p: &mut Projecto, modo: Modo, pasta: &std::path::Path, parar_em: Option<&'static str>) -> (Vec<String>, Vec<String>) {
        let m = AFingir { parar_em, ouvidos: Default::default(), lidos: Default::default() };
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        let _ = rt.block_on(async {
            tokio::time::timeout(std::time::Duration::from_millis(200), transcrever_os_que_faltam(p, modo, pasta, &m)).await
        });
        (m.ouvidos.into_inner().unwrap(), m.lidos.into_inner().unwrap())
    }

    #[test]
    fn fechar_a_meio_nao_obriga_a_pagar_outra_vez() {
        let pasta = pasta_nova("guardadas");
        let no_disco = projecto_com_brutos(3);
        // Fechou-se no 3.º: o ficheiro do projecto não chegou a saber de nada.
        assert_eq!(analisar(&mut no_disco.clone(), Modo::Novos, &pasta, Some("b2")).0, ["b0", "b1"]);

        // Ao abrir, os dois já ouvidos voltam, com o que o Claude leu.
        let r = recuperar_de(&pasta, no_disco.clone()).expect("há o que recuperar");
        assert_eq!(r.transcricoes.len(), 2);
        assert!(r.transcricoes.iter().all(|t| t.claude.is_some()));
        assert!(r.avisos[0].contains("C0000.MP4, C0001.MP4"), "{}", r.avisos[0]);

        // E mesmo que o ecrã não os tivesse posto no projecto, analisar só chama o motor para o que falta.
        let mut p = no_disco;
        assert_eq!(analisar(&mut p, Modo::Novos, &pasta, None), (vec!["b2".to_string()], vec!["b2".to_string()]));
        assert_eq!(p.corte.transcricoes.len(), 3);
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Espera, como quem espera pela rede: o primeiro bruto é o que demora mais, e o segundo falha.
    struct DevagarAosTres(AtomicUsize, AtomicUsize);
    impl Motores for DevagarAosTres {
        async fn ouvir(&self, b: &Bruto, i: usize, _: usize) -> Result<Transcricao, String> {
            self.1.fetch_max(self.0.fetch_add(1, Ordering::SeqCst) + 1, Ordering::SeqCst);
            tokio::time::sleep(std::time::Duration::from_millis(if i == 0 { 60 } else { 5 })).await;
            self.0.fetch_sub(1, Ordering::SeqCst);
            if i == 1 { Err("sem rede".into()) } else { Ok(ouvida(&b.id, "olá")) }
        }
        async fn ler(&self, _: &str, t: &mut Transcricao, _: usize, _: usize) -> Result<(), String> {
            com_claude(t);
            Ok(())
        }
        fn ao_mesmo_tempo(&self) -> usize {
            3
        }
    }

    #[test]
    fn ouvem_se_tres_ao_mesmo_tempo_e_o_que_falha_nao_leva_os_outros() {
        let pasta = pasta_nova("tres");
        let mut p = projecto_com_brutos(6);
        let m = DevagarAosTres(AtomicUsize::new(0), AtomicUsize::new(0));
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        let (erros, avisos) = rt.block_on(transcrever_os_que_faltam(&mut p, Modo::Novos, &pasta, &m));
        assert_eq!(m.1.load(Ordering::SeqCst), 3);
        assert_eq!((erros, avisos), (vec![("C0001.MP4".to_string(), "sem rede".to_string())], vec![]));
        assert_eq!(p.corte.transcricoes.iter().map(|t| (t.bruto_id.as_str(), t.claude.is_some())).collect::<Vec<_>>(), ["b0", "b2", "b3", "b4", "b5"].map(|x| (x, true)));
        std::fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn analisar_de_novo_interrompido_tambem_se_recupera() {
        let pasta = pasta_nova("denovo");
        let mut p = projecto_com_brutos(2);
        for id in ["b0", "b1"] {
            guardadas::por(&mut p, Transcricao { feita_em: "2026-01-01T00:00:00.000Z".into(), ..ouvida(id, "antiga") });
        }
        assert_eq!(analisar(&mut p.clone(), Modo::DeNovo, &pasta, Some("b1")).0, ["b0"], "de novo é mesmo de novo");
        let r = recuperar_de(&pasta, p).unwrap();
        assert_eq!(r.transcricoes.iter().map(|t| t.palavras[0].texto.as_str()).collect::<Vec<_>>(), ["olá", "antiga"]);
        std::fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn guardada_nunca_passa_por_cima_do_que_o_projecto_ja_tem() {
        let pasta = pasta_nova("mais-nova");
        let mut p = projecto_com_brutos(1);
        let mut t = ouvida("b0", "olá");
        guardadas::guardar(&pasta, &p.id, &t).unwrap();
        // O Davi corrigiu o texto à mão: a guardada é a mesma análise e não volta.
        t.palavras[0].texto = "Olá,".into();
        guardadas::por(&mut p, t.clone());
        assert!(recuperar_de(&pasta, p.clone()).is_none());
        // A mesma análise, mas já lida (e paga) pelo Claude: volta.
        com_claude(&mut t);
        guardadas::guardar(&pasta, &p.id, &t).unwrap();
        assert!(recuperar_de(&pasta, p.clone()).is_some());
        // Outro computador fez uma mais nova: a guardada aqui fica para trás.
        p.corte.transcricoes[0].feita_em = "2099-01-01T00:00:00.000Z".into();
        assert!(recuperar_de(&pasta, p.clone()).is_none());
        // Já está no disco: apaga-se. Uma que falta fica.
        guardadas::limpar(&pasta, &projecto_com_brutos(1));
        assert!(pasta.join(&p.id).join("b0.json").is_file());
        guardadas::limpar(&pasta, &p);
        assert!(!pasta.join(&p.id).join("b0.json").exists());
        // Um id que saia da pasta não se usa.
        p.id = "../fora".into();
        assert!(guardadas::guardar(&pasta, &p.id, &t).is_err());
        std::fs::remove_dir_all(pasta).unwrap();
    }
}
