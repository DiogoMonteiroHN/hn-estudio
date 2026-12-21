//! Comandos do Tauri do primeiro corte (chamados pelo ecrã com `invoke`).

use serde::Serialize;

use super::{ferramentas, importar};

/// Importa os ficheiros escolhidos. Corre fora da linha do ecrã (o ffprobe pode demorar em discos lentos).
/// Também lê a claquete QR de cada bruto (F2) e escreve cena/plano/take em `bruto.claquete`.
#[tauri::command]
pub async fn brutos_importar(app: tauri::AppHandle, caminhos: Vec<String>) -> Result<Vec<importar::Importado>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut r = importar::importar(&caminhos);
        for i in r.iter_mut() {
            if let Some(b) = i.bruto.as_mut() {
                // Sem QR ou erro a ler: o bruto entra na mesma, sem claquete (arruma-se à mão no ecrã da F2).
                if let Ok(Some(q)) = crate::claquete::ler_e_arrumar(&app, std::path::Path::new(&i.caminho)) {
                    b.claquete = Some(crate::projecto::Claquete {
                        cena: Some(q.cena.to_string()),
                        take: Some(q.take),
                        plano: Some(q.plano.to_string()),
                    });
                }
            }
        }
        r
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

use super::{audio, exportar, modelos, sugerir, whisper};
use crate::projecto::{LinhaDoTempo, Projecto, Sugestao, Transcricao};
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
}

/// Transcreve (whisper.cpp local) e procura silêncios nos brutos ainda sem transcrição; depois sugere os cortes.
/// Devolve só `corte.transcricoes` e `corte.sugestoes`: o ecrã junta-os ao projecto (que pode ter mudado entretanto).
#[tauri::command]
pub async fn corte_analisar(app: tauri::AppHandle, projecto: Projecto, modelo: modelos::Modelo) -> Result<Analise, String> {
    let caminho_modelo = modelos::caminho(&app, modelo)?;
    if !modelos::presente(&caminho_modelo, modelo) {
        return Err("o modelo de transcrição ainda não foi descarregado".into());
    }
    let tmp = pasta_temporaria(&app, "analise")?;
    let app2 = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut p = projecto;
        let mut erros = Vec::new();
        let por_fazer: Vec<_> = p.brutos.iter().filter(|b| !p.corte.transcricoes.iter().any(|t| t.bruto_id == b.id)).cloned().collect();
        let n = por_fazer.len().max(1) as f64;
        let linhas = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).min(8);
        for (i, b) in por_fazer.iter().enumerate() {
            let base = i as f64 / n;
            avisar(&app2, "transcrever", format!("A ouvir {} ({} de {})", b.nome, i + 1, por_fazer.len()), Some(base));
            let wav = tmp.join(format!("{}.wav", b.id));
            let r = (|| -> Result<Transcricao, String> {
                let original = std::path::PathBuf::from(&b.original.caminho);
                let fonte = if original.is_file() {
                    original
                } else {
                    b.comprimido.as_ref().and_then(|c| c.caminho.clone()).map(Into::into).ok_or("o original não está acessível")?
                };
                audio::extrair_voz(&fonte, &wav)?;
                let silencios = audio::silencios(&wav, b.media.duracao_ms, sugerir::Afinacao::default().pausa_minima_ms)?;
                let (palavras, lingua) = whisper::transcrever(&caminho_modelo, &wav, linhas)?;
                Ok(Transcricao {
                    bruto_id: b.id.clone(),
                    motor: format!("whisper.cpp {}", modelo.ficheiro().trim_end_matches(".bin")),
                    lingua,
                    palavras,
                    silencios_ms: silencios.into_iter().map(|(a, b)| [a, b]).collect(),
                })
            })();
            let _ = std::fs::remove_file(&wav);
            match r {
                Ok(t) => p.corte.transcricoes.push(t),
                Err(e) => erros.push((b.nome.clone(), e)),
            }
        }
        let _ = std::fs::remove_dir_all(&tmp);
        avisar(&app2, "sugerir", "A procurar pausas e takes repetidos".into(), Some(1.0));
        let sugestoes = sugerir::sugerir(&p, &sugerir::Afinacao::default());
        Analise { transcricoes: p.corte.transcricoes, sugestoes, erros }
    })
    .await
    .map_err(|e| e.to_string())
}

/// Volta a sugerir (sem transcrever), mantendo o que o Davi já aceitou ou recusou.
#[tauri::command]
pub fn corte_sugerir(projecto: Projecto) -> Vec<Sugestao> {
    sugerir::sugerir(&projecto, &sugerir::Afinacao::default())
}

/// Linha do tempo com as sugestões aceites.
#[tauri::command]
pub fn corte_montar(projecto: Projecto) -> LinhaDoTempo {
    sugerir::montar_linha_do_tempo(&projecto)
}

/// Pasta com a letra das legendas (Montserrat): no instalador em `legendas`, em desenvolvimento em `recursos/legendas`.
fn pasta_fontes(app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    let instalada = app.path().resource_dir().ok().map(|r| r.join("legendas"));
    let desenvolvimento = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("recursos").join("legendas");
    [instalada, Some(desenvolvimento)].into_iter().flatten().find(|p| p.join("Montserrat_700Bold.ttf").is_file())
}

#[tauri::command]
pub async fn corte_exportar(app: tauri::AppHandle, projecto: Projecto, saida: String) -> Result<exportar::Relatorio, String> {
    let tmp = pasta_temporaria(&app, "exportar")?;
    let fontes = pasta_fontes(&app);
    let app2 = app.clone();
    let r = tauri::async_runtime::spawn_blocking(move || {
        avisar(&app2, "exportar", "A medir o volume".into(), None);
        let r = exportar::exportar(&projecto, std::path::Path::new(&saida), &tmp, fontes.as_deref(), &|f| {
            avisar(&app2, "exportar", "A exportar".into(), Some(f))
        });
        let _ = std::fs::remove_dir_all(&tmp);
        r
    })
    .await
    .map_err(|e| e.to_string())?;
    r
}

/// O que impede exportar, em frases (vazio = pode exportar). O ecrã mostra-o antes de pedir onde guardar.
#[tauri::command]
pub fn corte_verificar(projecto: Projecto) -> Vec<String> {
    exportar::verificar(&projecto)
}
