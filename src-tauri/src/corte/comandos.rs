//! Comandos do Tauri do primeiro corte (chamados pelo ecrã com `invoke`).

use serde::Serialize;

use super::{ferramentas, importar};

/// Um bruto importado, com o aviso da claquete (F2) quando o QR é de outra peça.
#[derive(Serialize)]
pub struct ImportadoComAviso {
    #[serde(flatten)]
    pub importado: importar::Importado,
    pub aviso: Option<String>,
}

/// Importa os ficheiros escolhidos. Corre fora da linha do ecrã (o ffprobe pode demorar em discos lentos).
/// Também lê a claquete QR de cada bruto (F2) e escreve cena/plano/take em `bruto.claquete` — só se o QR for da
/// peça deste projecto (`peca_id_hub`); se for de outra, não se usa e volta um `aviso` para o ecrã.
#[tauri::command]
pub async fn brutos_importar(
    app: tauri::AppHandle,
    caminhos: Vec<String>,
    peca_id_hub: Option<String>,
) -> Result<Vec<ImportadoComAviso>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let r = importar::importar(&caminhos);
        let mut v = Vec::with_capacity(r.len());
        for mut i in r {
            let mut aviso = None;
            if let Some(b) = i.bruto.as_mut() {
                // Sem QR ou erro a ler: o bruto entra na mesma, sem claquete (arruma-se à mão no ecrã da F2).
                if let Ok(Some(q)) = crate::claquete::ler_e_arrumar(&app, std::path::Path::new(&i.caminho)) {
                    let outra = crate::claquete::titulo_da_peca(&app, &q.peca_id);
                    match crate::claquete::claquete_para_o_projecto(&q, peca_id_hub.as_deref(), outra) {
                        Ok(c) => b.claquete = Some(c),
                        Err(a) => aviso = Some(a),
                    }
                }
                // Silêncio da sala no início do bruto (F2): amostra de ruído para limpar o som mais tarde.
                if let Some(r) = crate::claquete::amostra_de_ruido_guardada(&app, std::path::Path::new(&i.caminho)) {
                    b.ruido_da_sala = Some(crate::projecto::Trecho { inicio_ms: r.inicio_ms, fim_ms: r.fim_ms });
                }
            }
            v.push(ImportadoComAviso { importado: i, aviso });
        }
        v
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
#[tauri::command]
pub fn ficheiros_existem(caminhos: Vec<String>) -> Vec<bool> {
    caminhos.iter().map(|c| std::path::Path::new(c).is_file()).collect()
}

// ───────────────────────── Análise, montagem e exportação ─────────────────────────

use super::{audio, chaves, claude, exportar, modelos, scribe, sugerir, whisper};
use crate::projecto::{AnaliseClaude, LinhaDoTempo, Projecto, Sugestao, Transcricao, TrechoProposto};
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
    /// Só o Claude, sobre as transcrições que ele ainda não leu. Não repete o Scribe (que custa).
    Claude,
    /// Todos os brutos outra vez; se um falhar, fica a transcrição que já tinha.
    DeNovo,
}

/// Um bruto sem faixa de som não se transcreve: entra na linha do tempo inteiro, com a transcrição vazia.
fn transcricao_sem_som(b: &crate::projecto::Bruto) -> Option<Transcricao> {
    b.media.audio.is_none().then(|| Transcricao {
        bruto_id: b.id.clone(),
        motor: "sem som".into(),
        lingua: None,
        palavras: vec![],
        silencios_ms: vec![],
        claude: None,
    })
}

/// O Claude lê a transcrição e deixa nela os takes, as correcções e os inícios de legenda.
async fn pedir_ao_claude(chave: &str, nome: &str, t: &mut Transcricao) -> Result<(), String> {
    let resp = claude::analisar(chave, nome, &t.palavras).await?;
    let ap = claude::aplicar(&t.bruto_id, &t.palavras, &resp, sugerir::Afinacao::default().margem_ms);
    t.palavras = ap.palavras_corrigidas;
    t.claude = Some(AnaliseClaude {
        modelo: claude::MODELO.into(),
        takes: ap.sugestoes.iter().map(|s| TrechoProposto { inicio_ms: s.inicio_ms, fim_ms: s.fim_ms, motivo: s.motivo.clone() }).collect(),
        inicios_legenda_ms: ap.inicios_de_legenda_ms,
        correccoes: ap.correccoes,
        alteracoes: ap.alteracoes,
    });
    Ok(())
}

/// Transcreve os brutos (Scribe ou whisper), encontra os silêncios e, se houver chave da Anthropic, pede ao Claude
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
    let chave_claude = chaves::ler(chaves::Servico::Anthropic);
    let mut p = projecto;
    let mut erros: Vec<(String, String)> = Vec::new();
    let mut avisos: Vec<String> = Vec::new();

    if modo == Modo::Claude {
        let chave = chave_claude.ok_or("Falta a chave da Anthropic: guarda-a nas definições da transcrição.")?;
        let nomes: std::collections::HashMap<String, String> = p.brutos.iter().map(|b| (b.id.clone(), b.nome.clone())).collect();
        let por_ler: Vec<usize> = (0..p.corte.transcricoes.len())
            .filter(|&i| p.corte.transcricoes[i].claude.is_none() && !p.corte.transcricoes[i].palavras.is_empty())
            .collect();
        for (feitos, &i) in por_ler.iter().enumerate() {
            let t = &mut p.corte.transcricoes[i];
            let nome = nomes.get(&t.bruto_id).cloned().unwrap_or_default();
            avisar(&app, "claude", format!("O Claude a ler o texto de {nome}"), Some(feitos as f64 / por_ler.len() as f64));
            if let Err(e) = pedir_ao_claude(&chave, &nome, t).await {
                erros.push((nome, e));
            }
        }
        let sugestoes = sugerir::sugerir(&p, &sugerir::Afinacao::default());
        return Ok(Analise { transcricoes: p.corte.transcricoes, sugestoes, erros, avisos });
    }

    let chave_scribe = match motor {
        Motor::Scribe => Some(chaves::ler(chaves::Servico::Elevenlabs).ok_or(
            "Falta a chave do ElevenLabs: guarda-a nas definições do Corte, ou escolhe o whisper local (sem rede).",
        )?),
        Motor::Whisper => None,
    };
    let caminho_modelo = modelos::caminho(&app, modelo)?;
    if motor == Motor::Whisper && !modelos::presente(&caminho_modelo, modelo) {
        return Err("o modelo do whisper ainda não foi descarregado".into());
    }
    let tmp = pasta_temporaria(&app, "analise")?;
    if chave_claude.is_none() {
        avisos.push("Sem chave da Anthropic: os takes repetidos vêm das regras automáticas e não há correcção de ortografia.".into());
    }
    let ja_tem = |p: &Projecto, id: &str| p.corte.transcricoes.iter().any(|t| t.bruto_id == id);
    let por_fazer: Vec<_> = p.brutos.iter().filter(|b| modo == Modo::DeNovo || !ja_tem(&p, &b.id)).cloned().collect();
    let n = por_fazer.len().max(1) as f64;
    let linhas = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).min(8);
    for (i, b) in por_fazer.iter().enumerate() {
        let base = i as f64 / n;
        avisar(&app, "transcrever", format!("A ouvir {} ({} de {})", b.nome, i + 1, por_fazer.len()), Some(base));
        let audio_path = tmp.join(format!("{}.{}", b.id, if motor == Motor::Scribe { "flac" } else { "wav" }));
        let r: Result<Transcricao, String> = async {
            if let Some(t) = transcricao_sem_som(b) {
                return Ok(t);
            }
            let original = std::path::PathBuf::from(&b.original.caminho);
            let fonte = if original.is_file() {
                original
            } else {
                b.comprimido.as_ref().and_then(|c| c.caminho.clone()).map(Into::into).ok_or("o original não está acessível")?
            };
            let (a2, dur) = (audio_path.clone(), b.media.duracao_ms);
            let silencios = tauri::async_runtime::spawn_blocking(move || {
                audio::extrair_voz(&fonte, &a2)?;
                audio::silencios(&a2, dur, sugerir::Afinacao::default().pausa_minima_ms)
            })
            .await
            .map_err(|e| e.to_string())??;
            let (palavras, lingua, nome_motor) = match &chave_scribe {
                Some(chave) => {
                    let (p, l) = scribe::transcrever(chave, &audio_path).await?;
                    (p, l, "ElevenLabs Scribe v1".to_string())
                }
                None => {
                    let (m, a2) = (caminho_modelo.clone(), audio_path.clone());
                    let (p, l) = tauri::async_runtime::spawn_blocking(move || whisper::transcrever(&m, &a2, linhas))
                        .await
                        .map_err(|e| e.to_string())??;
                    (p, l, format!("whisper.cpp {}", modelo.ficheiro().trim_end_matches(".bin")))
                }
            };
            let mut t = Transcricao {
                bruto_id: b.id.clone(),
                motor: nome_motor,
                lingua,
                palavras,
                silencios_ms: silencios.into_iter().map(|(a, b)| [a, b]).collect(),
                claude: None,
            };
            if let Some(chave) = chave_claude.as_ref().filter(|_| !t.palavras.is_empty()) {
                avisar(&app, "claude", format!("O Claude a ler o texto de {}", b.nome), Some(base + 0.5 / n));
                if let Err(e) = pedir_ao_claude(chave, &b.nome, &mut t).await {
                    avisos.push(format!("{}: {e}", b.nome));
                }
            }
            Ok(t)
        }
        .await;
        let _ = std::fs::remove_file(&audio_path);
        match r {
            Ok(t) => match p.corte.transcricoes.iter_mut().find(|x| x.bruto_id == b.id) {
                Some(antiga) => *antiga = t,
                None => p.corte.transcricoes.push(t),
            },
            Err(e) if ja_tem(&p, &b.id) => erros.push((b.nome.clone(), format!("{e} — ficou a análise anterior"))),
            Err(e) => erros.push((b.nome.clone(), e)),
        }
    }
    let _ = std::fs::remove_dir_all(&tmp);
    avisar(&app, "sugerir", "A procurar pausas e takes repetidos".into(), Some(1.0));
    let sugestoes = sugerir::sugerir(&p, &sugerir::Afinacao::default());
    Ok(Analise { transcricoes: p.corte.transcricoes, sugestoes, erros, avisos })
}

#[derive(Serialize)]
pub struct EstadoChaves {
    pub elevenlabs: bool,
    pub anthropic: bool,
}

/// Que chaves estão guardadas (nunca o valor).
#[tauri::command]
pub fn chaves_estado() -> EstadoChaves {
    EstadoChaves { elevenlabs: chaves::existe(chaves::Servico::Elevenlabs), anthropic: chaves::existe(chaves::Servico::Anthropic) }
}

#[tauri::command]
pub fn chave_guardar(servico: chaves::Servico, valor: String) -> Result<(), String> {
    chaves::guardar(servico, &valor)
}

#[tauri::command]
pub fn chave_apagar(servico: chaves::Servico) -> Result<(), String> {
    chaves::apagar(servico)
}

/// Volta a sugerir (sem transcrever), mantendo o que o Davi já aceitou ou recusou.
#[tauri::command]
pub fn corte_sugerir(projecto: Projecto) -> Vec<Sugestao> {
    sugerir::sugerir(&projecto, &sugerir::Afinacao::default())
}

/// Linha do tempo com as sugestões aceites.
#[tauri::command]
pub fn corte_montar(projecto: Projecto) -> LinhaDoTempo {
    sugerir::montar_linha_do_tempo(&projecto, &sugerir::Afinacao::default())
}

/// Pasta com a letra das legendas (Montserrat): no instalador em `legendas`, em desenvolvimento em `recursos/legendas`.
fn pasta_fontes(app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    let instalada = app.path().resource_dir().ok().map(|r| r.join("legendas"));
    let desenvolvimento = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("recursos").join("legendas");
    [instalada, Some(desenvolvimento)].into_iter().flatten().find(|p| p.join("Montserrat_700Bold.ttf").is_file())
}

/// A exportação a correr (só uma de cada vez) e o sinal para a cancelar.
static EXPORTACAO: std::sync::Mutex<Option<std::sync::Arc<std::sync::atomic::AtomicBool>>> = std::sync::Mutex::new(None);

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
    let fontes = pasta_fontes(&app);
    tauri::async_runtime::spawn_blocking(move || {
        avisar(&app, "exportar", "A medir o volume".into(), None);
        let r = exportar::exportar(&projecto, std::path::Path::new(&saida), &tmp, fontes.as_deref(), &cancelar, &|f| {
            avisar(&app, "exportar", "A exportar".into(), Some(f))
        });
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
#[tauri::command]
pub fn corte_verificar(projecto: Projecto) -> Vec<String> {
    exportar::verificar(&projecto)
}

#[derive(Serialize)]
pub struct GanchosDeTeste {
    /// `HN_TESTE_IMPORTAR`: ficheiro a importar sem abrir a janela de escolher.
    pub importar: Option<String>,
    /// `HN_TESTE_EXPORTAR`: pasta para onde exportar sem a janela de gravar.
    pub exportar: Option<String>,
    /// `HN_TESTE_MUSICA`: ficheiro de música a escolher sem abrir a janela (F2).
    pub musica: Option<String>,
}

/// Ganchos só para os testes automáticos (F4, tauri-driver no Windows do GitHub). Só existem se a variável estiver
/// definida no arranque; no uso normal ficam `null` e o ecrã abre as janelas do Windows como sempre.
#[tauri::command]
pub fn teste_ganchos() -> GanchosDeTeste {
    let ler = |n: &str| std::env::var(n).ok().filter(|v| !v.trim().is_empty());
    GanchosDeTeste { importar: ler("HN_TESTE_IMPORTAR"), exportar: ler("HN_TESTE_EXPORTAR"), musica: ler("HN_TESTE_MUSICA") }
}

#[derive(Serialize)]
pub struct VerificacaoLegendas {
    /// Legendas que vão sair (feitas do corte actual — refazem-se sempre que o corte muda).
    pub blocos: Vec<crate::projecto::BlocoLegenda>,
    /// Diferenças entre as legendas e o que é dito (vazio = tudo dito está legendado e nada foi acrescentado).
    pub diferencas: Vec<String>,
    /// Correcções do Claude ao que o Scribe ouviu, para o Davi ver: (bruto, alteração).
    pub alteracoes: Vec<(String, crate::projecto::Alteracao)>,
}

/// Legendas tal como sairão na exportação, verificadas palavra a palavra contra a transcrição.
#[tauri::command]
pub fn corte_legendas_verificar(projecto: Projecto) -> VerificacaoLegendas {
    let p = &projecto;
    let palavras = super::legendas::palavras_na_linha_do_tempo(p);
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
    VerificacaoLegendas { blocos, diferencas, alteracoes }
}

#[cfg(test)]
mod testes {
    use super::*;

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
}
