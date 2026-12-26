//! Faixa «Música»: um ficheiro escolhido pelo Davi, com volume, entrada e saída suaves, que baixa debaixo da voz.
//!
//! Regra (docs/regras-de-edicao.md): **a voz fica sempre por cima**. Debaixo de cada frase a música desce `baixar_db`: já lá está
//! quando a palavra começa, e fica em baixo nas pausas curtas (`curva`); numa pausa a sério volta ao volume dela.
//! O volume final (−14 LUFS) aplica-se DEPOIS da mistura, por isso já conta com a música.
//! Quando ninguém fala durante uns segundos, a música sobe para junto da voz e volta a descer antes da palavra seguinte (`onde_sobe`).
//!
//! A voz crua da câmara pode vir muito baixa e a música vem quase sempre alta. Por isso mede-se cada uma e
//! põem-se as duas ao mesmo volume (`REFERENCIA_LUFS`) antes de misturar: `volume_db` é relativo à VOZ.
//!
//! A voz mede-se só onde há palavras: com pouca fala, o ruído das pausas baixava a medida e o ganho disparava.
//! Peça **sem fala** (só planos de apoio): a música é o som principal. O som da câmara nunca sobe, fica pelo menos
//! `volume_db` abaixo da música e não a faz baixar.
//!
//! O `exportar.rs` junta o resultado de `antes_do_volume` ao grafo dele, antes do `loudnorm` final.

use std::path::Path;

use super::ferramentas;
use crate::projecto::{Clip, Faixa, Musica, Palavra, Pista, Projecto, TipoFaixa};

pub const ID_DA_FAIXA: &str = "m1";

/// Volume a que se põem a voz e a música antes de misturar.
pub const REFERENCIA_LUFS: f64 = -14.0;
/// Limites que garantem a voz por cima, mesmo com um projecto mexido à mão: nunca acima da voz, e desce sempre.
const VOLUME_MAXIMO_DB: f64 = 0.0;
const BAIXAR_DB: (f64, f64) = (6.0, 20.0);
/// A música só sobe onde ninguém fala durante tanto tempo; numa pausa mais curta, subir e descer ouve-se como um erro.
const SOBE_DESDE_MS: i64 = 3000;
/// Quanto demora a subir, quanto demora a descer, e quanto antes da fala já está em baixo.
const SUBIR_MS: i64 = 600;
const DESCER_MS: i64 = 400;
const ANTES_DA_FALA_MS: i64 = 200;
/// Entre duas frases com menos do que isto pelo meio, a música fica em baixo: descer e voltar a subir a cada pausa ouve-se como a música a respirar.
const CALMA_MS: i64 = 2000;
/// O mesmo antes da primeira palavra e depois da última, onde só há uma mudança.
pub(crate) const CALMA_NAS_PONTAS_MS: i64 = 1200;
const SUBIR_DB: (f64, f64) = (0.0, 12.0);
/// Abaixo disto não é voz: a transcrição às vezes inventa palavras em ruído da sala.
const VOZ_MINIMA_LUFS: f64 = -48.0;

/// A música que toca neste projecto (faixa de áudio, sem estar em mudo).
pub fn musica_do_projecto(p: &Projecto) -> Option<&Musica> {
    p.linha_do_tempo.faixas.iter().filter(|f| f.tipo == TipoFaixa::Audio && !f.mudo).find_map(|f| f.musica.as_ref())
}

/// Quanto dura (ms) o som deste ficheiro.
pub(super) fn duracao(ficheiro: &Path) -> Result<i64, String> {
    if !ficheiro.is_file() {
        return Err("não encontro esse ficheiro de música".into());
    }
    let saida = ferramentas::comando("ffprobe")
        .args(["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_type:format=duration", "-of", "json"])
        .arg(ficheiro)
        .output()
        .map_err(|e| format!("não consegui correr o ffprobe: {e}"))?;
    let j: serde_json::Value =
        serde_json::from_slice(&saida.stdout).map_err(|_| "não consegui ler este ficheiro de música".to_string())?;
    if j["streams"].as_array().map(|s| s.is_empty()).unwrap_or(true) {
        return Err("este ficheiro não tem som".into());
    }
    let duracao = j["format"]["duration"].as_str().and_then(|d| d.parse::<f64>().ok()).filter(|d| *d > 0.0);
    Ok((duracao.ok_or("não consegui medir a duração da música")? * 1000.0).round() as i64)
}

/// Lê um ficheiro de música: confirma que tem som e mede a duração.
pub fn ler(caminho: &Path) -> Result<Musica, String> {
    let duracao_ms = duracao(&super::sitios::do_som(&caminho.to_string_lossy()))?;
    // Os valores por omissão (volume, entrada, saída, quanto baixa) vivem só no modelo.
    serde_json::from_value(serde_json::json!({
        "caminho": caminho.to_string_lossy(),
        "nome": caminho.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(),
        "duracao_ms": duracao_ms,
    }))
    .map_err(|e| e.to_string())
}

/// Põe (ou tira, com `None`) a música do projecto, na faixa `m1`.
pub fn definir(p: &mut Projecto, musica: Option<Musica>) {
    let faixas = &mut p.linha_do_tempo.faixas;
    match (faixas.iter_mut().find(|f| f.id == ID_DA_FAIXA), musica) {
        (Some(f), Some(m)) => f.musica = Some(m),
        (None, Some(m)) => faixas.push(Faixa {
            id: ID_DA_FAIXA.into(),
            tipo: TipoFaixa::Audio,
            nome: "Música".into(),
            clips: vec![],
            mudo: false,
            musica: Some(m),
        }),
        (_, None) => faixas.retain(|f| f.id != ID_DA_FAIXA),
    }
}

/// O que impede a exportação com esta música (mensagens para o ecrã).
pub fn problemas(m: &Musica) -> Vec<String> {
    let mut v = Vec::new();
    if !super::sitios::deste_som(&m.caminho, m.duracao_ms).is_file() {
        v.push(format!("Não encontro a música «{}» ({}): liga o disco ou escolhe outra.", m.nome, m.caminho));
    }
    if m.inicio_no_ficheiro_ms < 0 || m.inicio_no_ficheiro_ms >= m.duracao_ms {
        v.push(format!("A música «{}» começa depois do fim do ficheiro.", m.nome));
    }
    v
}

fn seg(ms: i64) -> String {
    format!("{:.3}", ms as f64 / 1000.0)
}

/// Ganho (dB) que leva um som medido em LUFS à referência. Sem medida (silêncio), não mexe.
fn ganho(lufs: Option<f64>) -> f64 {
    lufs.filter(|v| v.is_finite()).map(|v| (REFERENCIA_LUFS - v).clamp(-40.0, 40.0)).unwrap_or(0.0)
}

/// O trecho do ficheiro que toca: (início, duração), até ao fim da linha do tempo ou do ficheiro.
fn trecho(m: &Musica, duracao_ms: i64) -> (i64, i64) {
    let inicio = m.inicio_no_ficheiro_ms.max(0);
    (inicio, duracao_ms.min(m.duracao_ms - inicio).max(1))
}

/// Grafo que mede o volume do trecho da música (entrada 0), para o `loudnorm` escrever o JSON. `duracao_ms` = até onde ela toca.
pub fn grafo_da_medida(m: &Musica, duracao_ms: i64) -> String {
    let (inicio, toca) = trecho(m, duracao_ms);
    format!("[0:a]atrim=start={}:end={},loudnorm=print_format=json[aout]", seg(inicio), seg(inicio + toca))
}

/// Volumes medidos (LUFS); `None` se não se conseguiu medir (silêncio).
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum SomDaCamara {
    /// Há fala: volume da voz, medido só onde há palavras.
    Voz(f64),
    /// Não há fala: volume de todo o som da câmara.
    SemFala(Option<f64>),
}

#[derive(Debug, Clone, Copy)]
pub struct Medidas {
    pub camara: SomDaCamara,
    pub musica: Option<f64>,
}

/// O volume medido nos trechos com palavras é mesmo de uma voz?
pub fn e_voz(lufs: Option<f64>) -> Option<f64> {
    lufs.filter(|v| v.is_finite() && *v >= VOZ_MINIMA_LUFS)
}

/// Trechos com fala na linha do tempo (ms), com uma folga e juntos quando estão perto.
pub fn trechos_de_fala(palavras: &[Palavra], duracao_ms: i64) -> Vec<(i64, i64)> {
    const FOLGA_MS: i64 = 100;
    const JUNTAR_MS: i64 = 400;
    let mut v: Vec<(i64, i64)> = Vec::new();
    for w in palavras {
        let t = w.texto.trim();
        // Só pontuação não é fala. As etiquetas («[Música]») já saíram à entrada: `fala::sem_etiquetas`.
        if !t.chars().any(char::is_alphanumeric) {
            continue;
        }
        let (i, f) = ((w.inicio_ms - FOLGA_MS).max(0), (w.fim_ms + FOLGA_MS).min(duracao_ms));
        if f <= i {
            continue;
        }
        match v.last_mut() {
            Some(u) if i - u.1 <= JUNTAR_MS => u.1 = u.1.max(f),
            _ => v.push((i, f)),
        }
    }
    v
}

/// Filtro que deixa passar só a fala, para a medir. `None` se a peça não tem fala.
pub fn so_a_fala(palavras: &[Palavra], duracao_ms: i64) -> Option<String> {
    let t = trechos_de_fala(palavras, duracao_ms);
    if t.is_empty() {
        return None;
    }
    let onde: Vec<String> = t.iter().map(|(i, f)| format!("between(t,{},{})", seg(*i), seg(*f))).collect();
    Some(format!("aselect='{}',asetpts=N/SR/TB,", onde.join("+")))
}

/// Onde a música sobe, num vídeo em que alguém fala: `[de, até]`, com a subida e a descida lá dentro. No princípio e no fim do vídeo não há de onde
/// subir nem para onde descer, e as pontas ficam de fora. Numa aula não sobe nunca: há muitas pausas e a música é só fundo.
pub fn onde_sobe(p: &Projecto, fala: &[(i64, i64)], duracao_ms: i64) -> Vec<(i64, i64)> {
    if fala.is_empty() || crate::ia::objectivo::do_projecto(p).sem_limite {
        return Vec::new();
    }
    let de = std::iter::once(-SUBIR_MS).chain(fala.iter().map(|f| f.1));
    let ate = fala.iter().map(|f| f.0 - ANTES_DA_FALA_MS).chain(std::iter::once(duracao_ms + DESCER_MS));
    de.zip(ate).filter(|(de, ate)| (*ate).min(duracao_ms) - (*de).max(0) >= SOBE_DESDE_MS - ANTES_DA_FALA_MS).collect()
}

/// Como a música anda por baixo de quem fala: onde desce e onde sobe. A mesma no visor e na exportação.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Curva {
    /// Onde fica em baixo; a descida acaba `ANTES_DA_FALA_MS` antes e a subida começa no fim.
    pub fala: Vec<(i64, i64)>,
    pub sobe: Vec<(i64, i64)>,
}

/// Desce pelas palavras, que já se sabe onde estão, e não pelo barulho: um compressor ia atrás de cada sílaba e de cada pancada na mesa, e
/// começava a descer com a palavra já dita.
pub fn curva(p: &Projecto, duracao_ms: i64) -> Curva {
    let fala = trechos_de_fala(&super::legendas::palavras_na_linha_do_tempo(p), duracao_ms);
    Curva { sobe: onde_sobe(p, &fala, duracao_ms), fala: com_calma(&fala, duracao_ms) }
}

fn com_calma(fala: &[(i64, i64)], duracao_ms: i64) -> Vec<(i64, i64)> {
    let mut v: Vec<(i64, i64)> = Vec::new();
    for &(i, f) in fala {
        match v.last_mut() {
            Some(u) if i - u.1 < CALMA_MS => u.1 = f,
            _ => v.push((i, f)),
        }
    }
    if let Some(x) = v.first_mut().filter(|x| x.0 < CALMA_NAS_PONTAS_MS) {
        x.0 = -SUBIR_MS;
    }
    if let Some(x) = v.last_mut().filter(|x| duracao_ms - x.1 < CALMA_NAS_PONTAS_MS) {
        x.1 = duracao_ms + SUBIR_MS;
    }
    v
}

/// De 0 a 1 em cada trecho, com `entra` para lá chegar e `sai` para voltar. Os trechos não se tocam: a soma é o que se ouve naquele instante.
fn rampas(trechos: impl Iterator<Item = (i64, i64)>, entra: i64, sai: i64) -> String {
    let v: Vec<String> = trechos.map(|(i, f)| format!("clip(min((t-{})/{},({}-t)/{}),0,1)", seg(i), seg(entra), seg(f), seg(sai))).collect();
    if v.is_empty() { "0".into() } else { v.join("+") }
}

/// Quanto sobe, para nunca passar a voz.
fn quanto_sobe(m: &Musica, abaixo_db: f64) -> f64 {
    m.subir_db.clamp(SUBIR_DB.0, SUBIR_DB.1).min(-abaixo_db).max(0.0)
}

/// O volume da música em relação à voz, já com o volume que o Davi deu à voz (ecrã Áudio). Nunca acima da voz.
fn abaixo_da_voz(volume_db: f64, voz_db: f64) -> f64 {
    (volume_db - voz_db).min(VOLUME_MAXIMO_DB)
}

/// O volume da voz só conta quando há voz: sem fala, a música é o som principal e não há nada a levantar.
fn com_a_voz(m: &Musica, camara: SomDaCamara, voz_db: f64) -> Musica {
    let voz_db = if matches!(camara, SomDaCamara::Voz(_)) { voz_db } else { 0.0 };
    Musica { volume_db: abaixo_da_voz(m.volume_db, voz_db), ..m.clone() }
}

/// O volume (dB) a dar a uma música medida em `lufs` para ficar como fica no vídeo: o de `mistura`, para quem precisa dela à parte.
pub(crate) fn volume_na_peca(m: &Musica, lufs: Option<f64>, com_voz: bool, voz_db: f64) -> f64 {
    ganho(lufs) + if com_voz { abaixo_da_voz(m.volume_db, voz_db) } else { 0.0 }
}

/// O que vai entre o som dos clips e o volume final: `[ac]` + isto + `loudnorm…`. `k` = entrada da música no ffmpeg.
/// `acaba` = de quando a quando a música desce para acabar antes do fim do vídeo (`ritmo::momentos::acaba`), em vez da saída suave dela.
#[allow(clippy::too_many_arguments)]
pub fn antes_do_volume(m: &Musica, medidas: Medidas, voz_db: f64, k: usize, duracao_ms: i64, acaba: Option<(i64, i64)>, curva: &Curva) -> String {
    let m = &com_a_voz(m, medidas.camara, voz_db);
    format!("anull[voz];{};[com_musica]", mistura(m, medidas, k, duracao_ms, acaba, curva, "voz", "com_musica"))
}

/// Pedaço do grafo: junta a música (entrada `k` do ffmpeg) à voz `[voz]` e devolve `[saida]`, com a duração da voz.
/// `duracao_ms` = duração da linha do tempo. O `loudnorm` do volume final vem a seguir a `[saida]`.
#[allow(clippy::too_many_arguments)]
fn mistura(m: &Musica, medidas: Medidas, k: usize, duracao_ms: i64, acaba: Option<(i64, i64)>, curva: &Curva, voz: &str, saida: &str) -> String {
    let (inicio, toca) = trecho(m, acaba.map_or(duracao_ms, |a| a.1.min(duracao_ms)));
    let abaixo = m.volume_db.min(VOLUME_MAXIMO_DB);
    let (ganho_camara, ganho_musica) = match medidas.camara {
        SomDaCamara::Voz(v) => (ganho(Some(v)), ganho(medidas.musica) + abaixo),
        // A música é o som principal: a câmara só pode descer.
        SomDaCamara::SemFala(c) => ((ganho(c) + abaixo).min(0.0), ganho(medidas.musica)),
    };
    // Numa peça curta a entrada e a saída não se sobrepõem.
    let entrada = m.entrada_ms.clamp(0, toca / 2);
    let saida_suave = acaba.map_or(m.saida_ms, |a| toca - a.0).clamp(0, toca / 2);
    let mut f = format!(
        "[{k}:a]atrim=start={}:end={},asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo,volume={:.2}dB",
        seg(inicio),
        seg(inicio + toca),
        ganho_musica
    );
    if matches!(medidas.camara, SomDaCamara::Voz(_)) && !curva.fala.is_empty() {
        let desce = rampas(curva.fala.iter().map(|(i, f)| (i - ANTES_DA_FALA_MS - DESCER_MS, f + SUBIR_MS)), DESCER_MS, SUBIR_MS);
        let sobe = rampas(curva.sobe.iter().copied(), SUBIR_MS, DESCER_MS);
        let (baixar, subir) = (m.baixar_db.clamp(BAIXAR_DB.0, BAIXAR_DB.1), quanto_sobe(m, abaixo));
        // Aos bocadinhos, para o volume não andar aos degraus.
        f.push_str(&format!(",asetnsamples=n=512:p=0,volume='pow(10,({subir:.3}*({sobe})-{baixar:.3}*({desce}))/20)':eval=frame"));
    }
    if entrada > 0 {
        f.push_str(&format!(",afade=t=in:st=0:d={}", seg(entrada)));
    }
    if saida_suave > 0 {
        f.push_str(&format!(",afade=t=out:st={}:d={}", seg(toca - saida_suave), seg(saida_suave)));
    }
    // Silêncio até ao fim da linha do tempo, se o ficheiro acabar antes.
    f.push_str(&format!(",apad=whole_dur={}[mus]", seg(duracao_ms)));

    format!("{f};[{voz}]volume={ganho_camara:.2}dB[camara];[camara][mus]amix=inputs=2:duration=first:normalize=0[{saida}]")
}

/// Lê o ficheiro escolhido pelo Davi (duração e valores por omissão).
#[tauri::command]
pub async fn musica_ler(caminho: String) -> Result<Musica, String> {
    tauri::async_runtime::spawn_blocking(move || ler(Path::new(&caminho))).await.map_err(|e| e.to_string())?
}

// ───────────────────────── Visor ─────────────────────────

/// O que o visor precisa para tocar a música com a linha do tempo. Aproximado (o vídeo final mistura-se no exportar),
/// mas com as mesmas regras: volume relativo à voz, desce onde há palavras, música principal quando não há fala.
#[derive(Debug, Clone, serde::Serialize, PartialEq)]
pub struct MusicaNoVisor {
    /// Cópia leve na cache das cópias (o único sítio que o ecrã pode abrir).
    pub caminho: String,
    /// Ganho a dar à cópia para ficar certa ao lado do som da câmara, tratado ou não, que o visor toca sem lhe mexer no volume.
    pub ganho_db: f64,
    /// O que se junta a esse ganho em «Som antes», e enquanto o som se trata: a voz de origem pode estar mais alta ou mais baixa.
    pub antes_db: f64,
    /// Onde a música fica `baixar_db` mais baixa, como em `Curva::fala` (ms). Vazio = peça sem fala.
    pub fala: Vec<(i64, i64)>,
    pub baixar_db: f64,
    /// Onde sobe `subir_db`, com a subida e a descida lá dentro (`onde_sobe`).
    pub sobe: Vec<(i64, i64)>,
    pub subir_db: f64,
    /// De quando a quando desce para acabar no logótipo (ms). `None` = acaba com o vídeo, com a saída suave dela.
    pub acaba: Option<(i64, i64)>,
}

/// O ficheiro a tocar e a exportar: o do Davi ou, com o som profissional da música ligado, o tratado.
pub fn a_tocar(pasta: &Path, m: &Musica, pista: &Pista, cancelar: &std::sync::atomic::AtomicBool) -> Result<std::path::PathBuf, String> {
    Ok(super::som::musica_tratada(pasta, m, &chave(m)?, pista, cancelar)?.unwrap_or_else(|| super::sitios::deste_som(&m.caminho, m.duracao_ms)))
}

/// Que ficheiro é: caminho, tamanho e data.
fn chave(m: &Musica) -> Result<String, String> {
    let meta = std::fs::metadata(super::sitios::deste_som(&m.caminho, m.duracao_ms)).map_err(|_| format!("não encontro a música «{}»", m.nome))?;
    let modificado = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    Ok(super::copias::chave(&m.caminho, meta.len(), modificado, None, None))
}

/// Faz (ou reaproveita) a cópia da música em AAC estéreo, em `<cache>/copias/musica-<chave>.mp4`.
pub(crate) fn copia(pasta: &Path, m: &Musica, pista: &Pista) -> Result<std::path::PathBuf, String> {
    let original = &a_tocar(pasta, m, pista, &std::sync::atomic::AtomicBool::new(false))?;
    let nome = match *original == super::sitios::deste_som(&m.caminho, m.duracao_ms) {
        true => format!("musica-{}", chave(m)?),
        false => format!("visor-{}", super::receita::assinatura(original)),
    };
    let final_ = pasta.join(format!("{nome}.mp4"));
    // Uma de cada vez: dois pedidos seguidos do ecrã não escrevem o mesmo ficheiro parcial.
    static TRANCA: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guarda = TRANCA.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(f) = super::receita::ja_feito(&final_, |_| false) {
        return Ok(f);
    }
    std::fs::create_dir_all(pasta).map_err(|e| format!("não consegui criar a cache: {e}"))?;
    let parcial = pasta.join(format!("{nome}.parcial.mp4"));
    let r = ferramentas::comando("ffmpeg")
        .args(["-v", "error", "-nostdin", "-y", "-i"])
        .arg(original)
        .args(["-map", "0:a:0", "-c:a", "aac", "-b:a", "128k", "-ac", "2", "-ar", "48000", "-movflags", "+faststart"])
        .arg(&parcial)
        .output()
        .map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    if !r.status.success() {
        let _ = std::fs::remove_file(&parcial);
        return Err(format!("não consegui preparar a música «{}» para o visor", m.nome));
    }
    let queixa = super::receita::queixa(&super::som::sem_restos(&String::from_utf8_lossy(&r.stderr), || super::som::da_o_som_todo(&parcial, m.duracao_ms)));
    super::receita::acabar(&parcial, &final_, queixa).map_err(|e| format!("não consegui guardar a cópia da música: {e}"))
}

/// Volume (LUFS) de um ficheiro depois de um filtro. Fica em memória: pergunta-se a cada corte decidido.
pub(crate) fn medir(ficheiro: &Path, grafo: &str) -> Option<f64> {
    use std::collections::HashMap;
    static MEDIDAS: std::sync::Mutex<Option<HashMap<String, Option<f64>>>> = std::sync::Mutex::new(None);
    let feito = std::fs::metadata(ficheiro).ok().map(|m| (m.len(), m.modified().ok()));
    let chave = format!("{}|{feito:?}|{grafo}", ficheiro.display());
    let trancar = || MEDIDAS.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(v) = trancar().get_or_insert_with(HashMap::new).get(&chave) {
        return *v;
    }
    let mut c = ferramentas::comando("ffmpeg");
    c.args(["-hide_banner", "-nostats", "-nostdin", "-i"]).arg(ficheiro);
    // As pausas de uma aula de mais de uma hora não cabem na linha de comando do Windows (`exportar::com_filtro`).
    let num_ficheiro = (grafo.len() >= super::exportar::FILTRO_COMPRIDO).then(|| super::exportar::Parcial(std::env::temp_dir().join(format!("hn-medir-{}.txt", crate::projecto::novo_id()))));
    match &num_ficheiro {
        Some(f) => {
            std::fs::write(&f.0, grafo).ok()?;
            c.arg("-/filter_complex").arg(&f.0);
        }
        None => {
            c.args(["-filter_complex", grafo]);
        }
    }
    let r = c.args(["-map", "[aout]", "-f", "null", "-"]).output().ok()?;
    let t = String::from_utf8_lossy(&r.stderr);
    let v = t.rfind('{').zip(t.rfind('}')).and_then(|(i, f)| serde_json::from_str::<serde_json::Value>(t.get(i..=f)?).ok());
    let v = v.and_then(|j| j["input_i"].as_str()?.parse::<f64>().ok()).filter(|v| v.is_finite());
    if r.status.success() {
        trancar().get_or_insert_with(HashMap::new).insert(chave, v);
    }
    v
}

/// Volume da voz nas cópias dos brutos da linha do tempo, só onde há palavras (média pesada pela duração da fala). A conversa de quem filma não
/// conta, como na exportação.
pub(crate) fn voz_nas_copias(pasta: &Path, p: &Projecto) -> Result<Option<f64>, String> {
    voz(pasta, p, true)
}

/// Quanto a voz estava acima (ou abaixo) do que o tratamento do som a pôs. 0 = nada tratado, ou ninguém a falar.
pub(crate) fn antes_do_tratamento(pasta: &Path, p: &Projecto) -> Result<f64, String> {
    if !super::som::trata(&p.som) {
        return Ok(0.0);
    }
    Ok(e_voz(voz(pasta, p, false)?).zip(voz(pasta, p, true)?).map_or(0.0, |(era, fica)| era - fica))
}

fn voz(pasta: &Path, p: &Projecto, tratada: bool) -> Result<Option<f64>, String> {
    let usados = com_voz_no_video(p);
    let (mut potencia, mut tempo) = (0.0, 0.0);
    for b in p.brutos.iter().filter(|b| usados.contains(b.id.as_str()) && b.media.audio.is_some()) {
        let Some(t) = p.corte.transcricoes.iter().find(|t| t.bruto_id == b.id) else { continue };
        let Some(so_fala) = so_a_fala(&t.palavras, b.media.duracao_ms) else { continue };
        let c = super::copias::fazer(pasta, b, &|_| {})?;
        if let Some(v) = medir(Path::new(&c.caminho), &format!("[0:a]{so_fala}loudnorm=print_format=json[aout]")) {
            // Com o som tratado, o visor toca-a ao volume das outras.
            let v = if tratada { super::som::volume_da_voz(&p.som, b, super::som::voz_de(p, b), v) } else { v };
            let ms: i64 = trechos_de_fala(&t.palavras, b.media.duracao_ms).iter().map(|(i, f)| f - i).sum();
            potencia += 10f64.powf(v / 10.0) * ms as f64;
            tempo += ms as f64;
        }
    }
    Ok((tempo > 0.0).then(|| 10.0 * (potencia / tempo).log10()))
}

/// Os brutos de que se ouve a voz no vídeo.
fn com_voz_no_video(p: &Projecto) -> std::collections::BTreeSet<&str> {
    let faixa = p.linha_do_tempo.faixas.iter().find(|f| f.tipo == TipoFaixa::Video && !f.mudo);
    let dita = |c: &&Clip| p.corte.transcricoes.iter().filter(|t| t.bruto_id == c.bruto_id).flat_map(|t| &t.palavras).any(|w| (c.entrada_ms..c.saida_ms).contains(&((w.inicio_ms + w.fim_ms) / 2)));
    faixa.iter().flat_map(|f| &f.clips).filter(dita).filter(|c| !super::legendas::conversa_de_fundo(p, &c.bruto_id, c.entrada_ms, c.saida_ms)).map(|c| c.bruto_id.as_str()).collect()
}

/// O volume a que se ouve a peça no visor (LUFS), que não mexe no volume dos brutos: o da voz; sem fala, o da música
/// (que aí vai à referência) ou o do som da câmara.
pub fn volume_no_visor(pasta: &Path, p: &Projecto) -> Result<f64, String> {
    if let Some(v) = e_voz(voz_nas_copias(pasta, p)?) {
        return Ok(v);
    }
    if musica_do_projecto(p).is_some() {
        return Ok(REFERENCIA_LUFS);
    }
    let usados: std::collections::BTreeSet<String> = super::exportar::clips_de_video(p).into_iter().map(|c| c.bruto_id).collect();
    let mut mais_alto = f64::NEG_INFINITY;
    for b in p.brutos.iter().filter(|b| usados.contains(&b.id) && b.media.audio.is_some()) {
        let c = super::copias::fazer(pasta, b, &|_| {})?;
        mais_alto = mais_alto.max(medir(Path::new(&c.caminho), "[0:a]loudnorm=print_format=json[aout]").unwrap_or(f64::NEG_INFINITY));
    }
    Ok(if mais_alto.is_finite() { mais_alto.clamp(-50.0, -10.0) } else { REFERENCIA_LUFS })
}

/// `None` = nada a tocar: sem música, em mudo, ou ainda sem linha do tempo (antes da análise não se sabe onde há fala).
pub fn para_o_visor(pasta: &Path, p: &Projecto) -> Result<Option<MusicaNoVisor>, String> {
    let Some(m) = musica_do_projecto(p) else { return Ok(None) };
    let duracao_ms: i64 = p
        .linha_do_tempo
        .faixas
        .iter()
        .find(|f| f.tipo == TipoFaixa::Video && !f.mudo)
        .map(|f| f.clips.iter().map(|c| c.duracao_ms()).sum())
        .unwrap_or(0);
    if duracao_ms <= 0 {
        return Ok(None);
    }
    // A música toca até ao fim do cartão, como na exportação.
    let duracao_ms = duracao_ms + crate::motion::fecho_ms(p);
    let caminho = copia(pasta, m, &p.som.musica)?;
    let acaba = crate::ritmo::momentos::acaba(p);
    let volume = medir(&caminho, &grafo_da_medida(m, acaba.map_or(duracao_ms, |a| a.1))).unwrap_or(REFERENCIA_LUFS);
    let Curva { fala, sobe } = curva(p, duracao_ms);
    let voz = if fala.is_empty() { None } else { e_voz(voz_nas_copias(pasta, p)?) };
    Ok(Some(MusicaNoVisor {
        caminho: caminho.display().to_string(),
        antes_db: if voz.is_some() { antes_do_tratamento(pasta, p)? } else { 0.0 },
        // O visor não mexe no som da câmara: a música é que se ajusta à voz como ela lá está.
        ganho_db: match voz {
            Some(v) => v + abaixo_da_voz(m.volume_db, p.som.voz_db) - volume,
            None => REFERENCIA_LUFS - volume,
        },
        sobe: if voz.is_some() { sobe } else { vec![] },
        subir_db: quanto_sobe(m, abaixo_da_voz(m.volume_db, p.som.voz_db)),
        fala: if voz.is_some() { fala } else { vec![] },
        baixar_db: m.baixar_db.clamp(BAIXAR_DB.0, BAIXAR_DB.1),
        acaba,
    }))
}

/// A música para o visor tocar com a linha do tempo (o ecrã chama quando as cópias dos brutos estão prontas).
#[tauri::command]
pub async fn musica_no_visor(app: tauri::AppHandle, projecto: Projecto) -> Result<Option<MusicaNoVisor>, String> {
    let pasta = super::copias::pasta(&app)?;
    tauri::async_runtime::spawn_blocking(move || para_o_visor(&pasta, &projecto)).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod testes {
    use super::super::som::testes::{desvio, pcm};
    use super::*;
    use crate::projecto::{Limpeza, Som};
    use std::path::PathBuf;
    use std::process::Command;

    fn musica(caminho: &Path, duracao_ms: i64) -> Musica {
        Musica {
            caminho: caminho.to_string_lossy().to_string(),
            nome: "teste.wav".into(),
            duracao_ms,
            inicio_no_ficheiro_ms: 0,
            volume_db: -10.0,
            entrada_ms: 1000,
            saida_ms: 2000,
            baixar_db: 12.0,
            subir_db: 0.0,
        }
    }

    fn ffmpeg(args: &[&str]) -> String {
        let r = Command::new("ffmpeg").args(["-hide_banner", "-nostats", "-y"]).args(args).output().unwrap();
        let t = String::from_utf8_lossy(&r.stderr).to_string();
        assert!(r.status.success(), "{t}");
        t
    }

    #[test]
    fn a_mistura_nao_perde_o_fim_do_som() {
        let d = std::env::temp_dir().join(format!("hn-fim-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&d).unwrap();
        let (voz, mus, sai) = (d.join("voz.wav"), d.join("mus.wav"), d.join("sai.wav"));
        ffmpeg(&["-f", "lavfi", "-i", "sine=f=300:r=48000:d=10.65", "-ac", "2", voz.to_str().unwrap()]);
        for (duracao, camara) in [(30, SomDaCamara::Voz(-20.0)), (4, SomDaCamara::Voz(-20.0)), (30, SomDaCamara::SemFala(None))] {
            ffmpeg(&["-f", "lavfi", "-i", &format!("sine=f=5000:r=44100:d={duracao}"), mus.to_str().unwrap()]);
            let g = antes_do_volume(&musica(&mus, duracao * 1000), Medidas { camara, musica: Some(-20.0) }, 0.0, 1, 10_650, None, &Curva { fala: vec![(2000, 5000)], sobe: vec![] });
            let ambiente = crate::ritmo::desenho::juntar(0, "ambiente");
            let g = format!("[0:a]{ambiente}{g}volume=0dB,aresample=192000,alimiter=limit=0.8:level=false,aresample=48000[o]");
            ffmpeg(&["-i", voz.to_str().unwrap(), "-i", mus.to_str().unwrap(), "-filter_complex", &g, "-map", "[o]", "-c:a", "pcm_s16le", sai.to_str().unwrap()]);
            assert_eq!(pcm(&sai).len(), 511_200, "{duracao} s, {camara:?}");
        }
        std::fs::remove_dir_all(d).unwrap();
    }

    /// Volume médio (dB) de um trecho, só acima de 3 kHz (onde a «voz» de 300 Hz não tem nada: é só música).
    fn musica_em(f: &Path, de: f64, ate: f64) -> f64 {
        let filtro = format!("atrim={de}:{ate},highpass=f=3000:p=2,highpass=f=3000:p=2,volumedetect");
        let t = ffmpeg(&["-i", f.to_str().unwrap(), "-af", &filtro, "-f", "null", "-"]);
        t.split("mean_volume:").nth(1).unwrap().split_whitespace().next().unwrap().parse().unwrap()
    }

    fn lufs(f: &Path) -> f64 {
        let t = ffmpeg(&["-i", f.to_str().unwrap(), "-af", "ebur128", "-f", "null", "-"]);
        t.rsplit("I:").next().unwrap().split_whitespace().next().unwrap().parse().unwrap()
    }

    /// Só desce debaixo da «voz» de `sons`.
    fn aos_4() -> Curva {
        Curva { fala: vec![(4000, 8100)], sobe: vec![] }
    }

    fn medidas(voz: &Path, mus: &Path) -> Medidas {
        Medidas { camara: SomDaCamara::Voz(lufs(voz)), musica: Some(lufs(mus)) }
    }

    /// «Voz» = tom de 300 Hz aos 4–8 s de 12 s; «música» = ruído rosa.
    fn sons(nome: &str) -> (PathBuf, PathBuf, PathBuf) {
        let pasta = std::env::temp_dir().join(format!("hn-musica-{nome}-{}", std::process::id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let (voz, mus) = (pasta.join("voz.wav"), pasta.join("musica.wav"));
        ffmpeg(&["-f", "lavfi", "-i", "sine=f=300:d=12:r=48000,volume='if(between(t,4,8),1.13,0)':eval=frame", "-ac", "2", voz.to_str().unwrap()]);
        ffmpeg(&["-f", "lavfi", "-i", "anoisesrc=c=pink:a=0.5:d=20:r=48000:seed=7", "-ac", "2", mus.to_str().unwrap()]);
        (pasta, voz, mus)
    }

    #[test]
    fn baixa_debaixo_da_voz_e_entra_e_sai_suave() {
        let (pasta, voz, mus) = sons("baixar");
        let out = pasta.join("mistura.wav");
        let g = mistura(&musica(&mus, 20_000), medidas(&voz, &mus), 1, 12_000, None, &aos_4(), "0:a", "s");
        ffmpeg(&["-i", voz.to_str().unwrap(), "-i", mus.to_str().unwrap(), "-filter_complex", &g, "-map", "[s]", out.to_str().unwrap()]);
        let (sozinha, com_voz, depois) = (musica_em(&out, 2.0, 3.8), musica_em(&out, 5.0, 7.8), musica_em(&out, 9.2, 9.9));
        let desceu = sozinha - com_voz;
        assert!((8.0..=16.0).contains(&desceu), "desceu {desceu:.1} dB (sozinha {sozinha}, com voz {com_voz})");
        assert!((sozinha - depois).abs() < 2.0, "volta ao volume depois da voz: {sozinha} / {depois}");
        assert!(musica_em(&out, 0.0, 0.2) < sozinha - 8.0, "entrada suave");
        assert!(musica_em(&out, 11.8, 12.0) < sozinha - 8.0, "saída suave");
        let dur = ler(&out).unwrap().duracao_ms;
        assert!((dur - 12_000).abs() < 60, "duração {dur}");
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Os mesmos números do visor (`quantoSobe`, em testes/somProprio.test.ts).
    #[test]
    fn sobe_onde_ninguem_fala() {
        let mut p = crate::projecto::novo("x", None);
        let fala = [(4000, 8100)];
        assert_eq!(onde_sobe(&p, &fala, 12_000), [(-600, 3800), (8100, 12_400)]);
        assert_eq!(onde_sobe(&p, &[(500, 4000), (6900, 11_000)], 12_000), [], "pausas curtas não contam");
        assert_eq!(onde_sobe(&p, &[], 12_000), [], "sem fala a música já é o som principal");
        p.objectivo.codigo = "aula".into();
        assert_eq!(onde_sobe(&p, &fala, 12_000), [], "numa aula é só fundo");

        let (pasta, voz, mus) = sons("subir");
        let out = pasta.join("m.wav");
        let mede = |subir_db: f64, volume_db: f64| {
            let m = Musica { subir_db, volume_db, ..musica(&mus, 20_000) };
            let g = mistura(&m, medidas(&voz, &mus), 1, 12_000, None, &Curva { sobe: vec![(-600, 3800), (8100, 12_400)], ..aos_4() }, "0:a", "s");
            ffmpeg(&["-i", voz.to_str().unwrap(), "-i", mus.to_str().unwrap(), "-filter_complex", &g, "-map", "[s]", out.to_str().unwrap()]);
            [musica_em(&out, 2.0, 3.3), musica_em(&out, 5.0, 7.8), musica_em(&out, 9.2, 9.9)]
        };
        let (antes, com) = (mede(0.0, -10.0), mede(8.0, -10.0));
        assert!((com[0] - antes[0] - 8.0).abs() < 1.0 && (com[2] - antes[2] - 8.0).abs() < 1.0, "{antes:?} {com:?}");
        assert!((com[1] - antes[1]).abs() < 0.5, "debaixo da voz fica igual: {antes:?} {com:?}");
        assert!((mede(8.0, -3.0)[0] - mede(0.0, 0.0)[0]).abs() < 0.5, "nunca passa a voz");
        assert!((ler(&out).unwrap().duracao_ms - 12_000).abs() < 60);
        std::fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn a_musica_fica_calma_nas_pausas_curtas() {
        assert_eq!(com_calma(&[(3000, 5000), (6500, 8000), (10_000, 11_000)], 20_000), [(3000, 8000), (10_000, 11_000)], "1,5 s juntam-se, 2 s não");
        assert_eq!(com_calma(&[(900, 5000), (8000, 11_000)], 12_000), [(-600, 5000), (8000, 12_600)], "nas pontas não vale a pena mudar");
        assert_eq!(com_calma(&[], 12_000), []);
        // Duas frases com 1,2 s pelo meio, e uma pancada na mesa muito depois: só as frases a fazem descer.
        let (pasta, _, mus) = sons("calma");
        let (voz, out) = (pasta.join("frases.wav"), pasta.join("m.wav"));
        ffmpeg(&["-f", "lavfi", "-i", "sine=f=300:d=14:r=48000,volume='if(between(t,3,5)+between(t,6.2,8),0.5*gt(sin(2*PI*3*t),-0.3),if(between(t,12,12.4),2,0))':eval=frame", "-ac", "2", voz.to_str().unwrap()]);
        let curva = Curva { fala: com_calma(&[(2900, 5100), (6100, 8100)], 14_000), sobe: vec![] };
        let g = mistura(&musica(&mus, 20_000), medidas(&voz, &mus), 1, 14_000, None, &curva, "0:a", "s");
        ffmpeg(&["-i", voz.to_str().unwrap(), "-i", mus.to_str().unwrap(), "-filter_complex", &g, "-map", "[s]", out.to_str().unwrap()]);
        let livre = musica_em(&out, 1.2, 2.2);
        let em_baixo: Vec<f64> = [(2.75, 3.0), (3.2, 3.6), (4.0, 4.8), (5.2, 6.1), (6.5, 7.8)].iter().map(|(a, b)| livre - musica_em(&out, *a, *b)).collect();
        assert!(em_baixo.iter().all(|d| (d - 12.0).abs() < 1.5), "12 dB, já antes da palavra e também entre as frases: {em_baixo:?}");
        assert!((livre - musica_em(&out, 11.9, 12.5)).abs() < 1.5, "a pancada não a baixa");
        std::fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn volume_final_a_menos_14_com_a_musica() {
        let (pasta, voz, mus) = sons("lufs");
        let out = pasta.join("final.wav");
        let base = mistura(&musica(&mus, 20_000), medidas(&voz, &mus), 1, 12_000, None, &aos_4(), "0:a", "s");
        // As mesmas duas passagens do exportar.rs: medir e aplicar.
        let entradas = ["-i", voz.to_str().unwrap(), "-i", mus.to_str().unwrap(), "-filter_complex"];
        let g1 = format!("{base};[s]loudnorm=I=-14:TP=-1:LRA=11:print_format=json[o]");
        let t = ffmpeg(&[&entradas[..], &[&g1, "-map", "[o]", "-f", "null", "-"]].concat());
        let j: serde_json::Value = serde_json::from_str(&t[t.rfind('{').unwrap()..=t.rfind('}').unwrap()]).unwrap();
        let v = |c: &str| j[c].as_str().unwrap().to_string();
        let g2 = format!(
            "{base};[s]loudnorm=I=-14:TP=-1:LRA=11:measured_I={}:measured_TP={}:measured_LRA={}:measured_thresh={}:offset={}:linear=true,aresample=48000[o]",
            v("input_i"), v("input_tp"), v("input_lra"), v("input_thresh"), v("target_offset")
        );
        ffmpeg(&[&entradas[..], &[&g2, "-map", "[o]", out.to_str().unwrap()]].concat());
        let i = lufs(&out);
        assert!((i + 14.0).abs() < 1.0, "volume final {i} LUFS");
        std::fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn musica_mais_curta_do_que_o_video_nao_encurta_a_peca() {
        let (pasta, voz, mus) = sons("curta");
        let out = pasta.join("m.wav");
        let mut m = musica(&mus, 20_000);
        m.inicio_no_ficheiro_ms = 17_000; // só sobram 3 s de música para 12 s de vídeo
        let g = mistura(&m, medidas(&voz, &mus), 1, 12_000, None, &aos_4(), "0:a", "s");
        ffmpeg(&["-i", voz.to_str().unwrap(), "-i", mus.to_str().unwrap(), "-filter_complex", &g, "-map", "[s]", out.to_str().unwrap()]);
        assert!((ler(&out).unwrap().duracao_ms - 12_000).abs() < 60);
        assert!(musica_em(&out, 9.0, 11.0) < -70.0, "a música já acabou");
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Projecto de 10 s com o som da câmara dado, a música dada e «palavras» nos tempos dados.
    fn projecto(nome: &str, som: &str, musica: &str, fala: &[(i64, i64)]) -> (PathBuf, Projecto) {
        use crate::projecto::{AudioInfo, Bruto, Clip, Cor, Media, Original, Transcricao};
        let pasta = std::env::temp_dir().join(format!("hn-musica-exportar-{nome}-{}", std::process::id()));
        std::fs::create_dir_all(&pasta).unwrap();
        let (bruto, mus) = (pasta.join("C0001.MP4"), pasta.join("musica.wav"));
        ffmpeg(&["-f", "lavfi", "-i", "color=c=gray:s=320x180:r=25:d=10", "-f", "lavfi", "-i", som,
                 "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", "-f", "mov", bruto.to_str().unwrap()]);
        ffmpeg(&["-f", "lavfi", "-i", musica, "-ac", "2", mus.to_str().unwrap()]);
        let mut p = crate::projecto::novo("teste", None);
        p.destino.largura = 180;
        p.destino.altura = 320;
        p.brutos.push(Bruto {
            id: "b".into(),
            nome: "C0001.MP4".into(),
            original: Original { caminho: bruto.to_string_lossy().into(), disco: None, tamanho_bytes: 0, modificado_em: None, resumo: None },
            comprimido: None,
            media: Media {
                duracao_ms: 10_000,
                largura: Some(320),
                altura: Some(180),
                cor: Cor { curva: Some("rec709".into()), gamut: None, fonte: None },
                audio: Some(AudioInfo { canais: 1, taxa_hz: 48000, codec: None }),
                ..Default::default()
            },
            claquete: None,
            ruido_da_sala: None,
        });
        p.corte.transcricoes.push(Transcricao {
            bruto_id: "b".into(),
            motor: "t".into(), feita_em: String::new(),
            lingua: None,
            silencios_ms: vec![],
            claude: None,
            palavras: fala
                .iter()
                .map(|&(i, f)| Palavra { texto: "olá".into(), inicio_ms: i, fim_ms: f, confianca: None })
                .collect(),
        });
        p.linha_do_tempo.faixas[0].clips =
            vec![Clip { id: "c".into(), bruto_id: "b".into(), entrada_ms: 0, saida_ms: 10_000, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None }];
        definir(&mut p, Some(ler(&mus).unwrap()));
        (pasta, p)
    }

    fn exporta(pasta: &Path, p: &Projecto, nome: &str) -> PathBuf {
        let f = pasta.join(nome);
        let nao = std::sync::atomic::AtomicBool::new(false);
        super::super::exportar::exportar(p, &f, &pasta.join("tmp"), None, &nao, &|_| {}).unwrap();
        f
    }

    /// Volume médio (dB) de um trecho depois de um filtro.
    fn nivel(f: &Path, de: f64, ate: f64, filtro: &str) -> f64 {
        let t = ffmpeg(&["-i", f.to_str().unwrap(), "-af", &format!("atrim={de}:{ate},{filtro},volumedetect"), "-f", "null", "-"]);
        t.split("mean_volume:").nth(1).unwrap().split_whitespace().next().unwrap().parse().unwrap()
    }

    /// Só graves (o «ruído da sala» dos testes) e música só de agudos, para se medirem em separado.
    const GRAVES: &str = "highpass=f=200:p=2,lowpass=f=700:p=2,lowpass=f=700:p=2,lowpass=f=700:p=2";
    const MUSICA_AGUDA: &str = "anoisesrc=c=pink:a=1:d=15:r=48000:seed=7,highpass=f=3000:p=2,highpass=f=3000:p=2,highpass=f=3000:p=2,volume=4";

    /// Exportação verdadeira no pior caso: voz da câmara baixíssima e música a rebentar.
    #[test]
    fn exportar_com_voz_baixa_e_musica_alta_deixa_a_voz_por_cima() {
        let (pasta, mut p) = projecto(
            "voz-baixa",
            "sine=f=300:d=10:r=48000,volume='if(between(t,3,7),0.06,0)':eval=frame",
            "anoisesrc=c=pink:a=1:d=15:r=48000:seed=7",
            &[(3000, 5000), (5000, 7000)],
        );
        let com = exporta(&pasta, &p, "com.mp4");
        // Só a voz (300 Hz) contra tudo o resto (a música), enquanto se fala.
        let voz = nivel(&com, 4.0, 6.5, "bandpass=f=300:width_type=h:w=20");
        let resto = nivel(&com, 4.0, 6.5, "bandreject=f=300:width_type=h:w=60");
        assert!(voz - resto > 14.0, "voz {voz} dB, música {resto} dB");
        assert!(musica_em(&com, 1.5, 2.8) - musica_em(&com, 4.0, 6.5) > 8.0, "a música desce durante a fala");
        let i = lufs(&com);
        assert!((i + 14.0).abs() < 1.0, "volume final {i} LUFS");
        assert!((ler(&com).unwrap().duracao_ms - 10_000).abs() < 100);
        // Em mudo, a música não entra.
        p.linha_do_tempo.faixas.last_mut().unwrap().mudo = true;
        assert!(musica_em(&exporta(&pasta, &p, "mudo.mp4"), 1.5, 2.8) < -70.0);
        // Ficheiro em falta: não exporta calado sem música, explica.
        p.linha_do_tempo.faixas.last_mut().unwrap().mudo = false;
        std::fs::remove_file(pasta.join("musica.wav")).unwrap();
        let v = super::super::exportar::verificar(&p);
        assert!(v.iter().any(|x| x.contains("Não encontro a música")), "{v:?}");
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// A conversa de quem filma cala-se por baixo da música, no plano dela e só nele; num ffmpeg só e aos blocos.
    #[test]
    fn a_conversa_de_quem_filma_cala_se_na_exportacao() {
        let (pasta, mut p) = projecto("conversa", "sine=f=300:d=10:r=48000", MUSICA_AGUDA, &[(1000, 1400), (1400, 1900)]);
        p.objectivo.codigo = "evento".into();
        let como = crate::projecto::ia::ComoFoiFilmado { bruto_id: "b".into(), como: "ambiente".into(), na_mao: false };
        p.ia.percebido = Some(crate::projecto::ia::Percebido { brutos: vec![como], ..Default::default() });
        for planos in [2i64, 24] {
            let ms = 9600 / planos;
            let clip = |k: i64| crate::projecto::Clip { id: format!("c{k}"), bruto_id: "b".into(), entrada_ms: k * ms, saida_ms: (k + 1) * ms, posicao_ms: k * ms, velocidade: 1.0, cor: None, camara: None, por_cima: None };
            p.linha_do_tempo.faixas[0].clips = (0..planos).map(clip).collect();
            let f = exporta(&pasta, &p, &format!("{planos}.mp4"));
            let (dito, resto) = (nivel(&f, 1.3, 1.9, GRAVES), nivel(&f, 6.0, 9.0, GRAVES));
            assert!(resto - dito > 25.0, "{planos} planos: na conversa {dito} dB, no resto {resto} dB");
            assert!((ler(&f).unwrap().duracao_ms - 9600).abs() < 100);
        }
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Som profissional da música: o que o equalizador tira no visor falta também, na mesma medida, no vídeo exportado.
    #[test]
    fn a_musica_tratada_e_a_mesma_no_visor_e_na_exportacao() {
        let musica = "anoisesrc=c=pink:a=0.3:d=20:r=48000:seed=7";
        let (pasta, mut p) = projecto("pista", "sine=f=300:d=10:r=48000,volume='if(between(t,3,7),0.8,0)':eval=frame", musica, &[(3000, 5000), (5000, 7000)]);
        // Só onde a voz não está. A diferença entre bandas não depende do volume final.
        let graves = |f: &Path| nivel(f, 0.8, 2.6, "bandpass=f=60:t=q:w=2,bandpass=f=60:t=q:w=2") - nivel(f, 0.8, 2.6, "bandpass=f=1500:t=q:w=2,bandpass=f=1500:t=q:w=2");
        let cache = pasta.join("copias");
        let visor = |p: &Projecto| PathBuf::from(para_o_visor(&cache, p).unwrap().unwrap().caminho);
        let (v0, e0) = (graves(&visor(&p)), graves(&exporta(&pasta, &p, "antes.mp4")));
        p.som.musica.eq[0] = -12.0;
        p.som.musica.comp = 30.0;
        let (v1, e1) = (graves(&visor(&p)), graves(&exporta(&pasta, &p, "depois.mp4")));
        assert!(v0 - v1 > 8.0, "no visor os graves só desceram {:.1} dB", v0 - v1);
        assert!(((v0 - v1) - (e0 - e1)).abs() < 1.0, "visor −{:.1} dB, vídeo −{:.1} dB", v0 - v1, e0 - e1);
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Ecrã Áudio: com o som limpo e realçado e a voz mais alta, o vídeo continua certo em tempo e volume, a sala desce,
    /// e a música fica mais abaixo da voz.
    #[test]
    fn exportar_com_o_som_tratado() {
        let voz = "sine=f=300:d=10:r=48000,volume='if(between(t,3,7),0.8*gt(sin(2*PI*2*t),-0.3),0)':eval=frame[v];\
                   anoisesrc=c=pink:a=0.02:d=10:r=48000:seed=5[r];[v][r]amix=inputs=2:normalize=0";
        let (pasta, mut p) = projecto("tratado", voz, MUSICA_AGUDA, &[(3000, 5000), (5000, 7000)]);
        // Sem a música a subir nas pausas: com a voz 6 dB acima, ficava mesmo no limite do que os LUFS contam, e o total andava 1 dB conforme a medida.
        p.linha_do_tempo.faixas.last_mut().unwrap().musica.as_mut().unwrap().subir_db = 0.0;
        let musica = p.linha_do_tempo.faixas.pop();
        let so_voz = exporta(&pasta, &p, "so-voz.mp4");
        p.som = Som { limpar: Limpeza::Muito, realcar: true, voz_db: 0.0, ..Default::default() };
        let limpo = exporta(&pasta, &p, "limpo.mp4");
        let sala = |f: &Path| nivel(f, 0.5, 2.5, "anull");
        assert!(sala(&so_voz) - sala(&limpo) > 6.0, "a sala desceu de {} para {}", sala(&so_voz), sala(&limpo));
        let d = desvio(&pcm(&limpo), &pcm(&so_voz));
        assert!(d.abs() <= 96, "a voz desviou-se {d} amostras");
        for f in [&so_voz, &limpo] {
            assert!((lufs(f) + 14.0).abs() < 1.0, "volume final {}", lufs(f));
            assert!((ler(f).unwrap().duracao_ms - 10_000).abs() < 100);
        }
        // Com música, 6 dB a mais na voz são 6 dB a menos na música, no exportar e no visor.
        p.linha_do_tempo.faixas.extend(musica);
        let antes = exporta(&pasta, &p, "com-musica.mp4");
        let no_visor = |p: &Projecto| para_o_visor(&pasta.join("copias"), p).unwrap().unwrap().ganho_db;
        let ganho = no_visor(&p);
        p.som.voz_db = 6.0;
        // E um título do Motion por cima: a imagem dele entra no ffmpeg depois dos sons tratados e da música.
        let png = pasta.join("titulo.png");
        ffmpeg(&["-f", "lavfi", "-i", "color=c=0xE60F7D:s=180x320,format=rgba", "-frames:v", "1", png.to_str().unwrap()]);
        p.motion.abertura = serde_json::from_value(serde_json::json!({
            "ligado": true, "inicio_ms": 0, "duracao_ms": 3000, "imagem": png, "desenho": "t", "textos": []
        })).unwrap();
        let depois = exporta(&pasta, &p, "voz-alta.mp4");
        // A distância entre as duas, e não o nível: o ganho final muda quando as pausas deixam de contar para os LUFS.
        let distancia = |f: &Path| nivel(f, 4.0, 6.5, "bandpass=f=300:width_type=h:w=40") - musica_em(f, 4.0, 6.5);
        let mais = distancia(&depois) - distancia(&antes);
        assert!((5.0..=7.0).contains(&mais), "a música ficou {mais:.1} dB mais longe da voz");
        assert!((ganho - no_visor(&p) - 6.0).abs() < 0.01);
        assert!((lufs(&depois) + 14.0).abs() < 1.0, "volume final {}", lufs(&depois));
        let r = Command::new("ffmpeg").args(["-v", "error", "-ss", "1.5", "-i"]).arg(&depois)
            .args(["-frames:v", "1", "-vf", "scale=1:1", "-pix_fmt", "rgb24", "-f", "rawvideo", "-"]).output().unwrap().stdout;
        assert!(r[0] > 200 && r[1] < 60, "o título não está lá: {r:?}");
        std::fs::remove_dir_all(pasta).unwrap();
    }

    /// Só planos de apoio: ruído da sala (~−50 LUFS) e música. O ruído não sobe até à música nem a faz baixar.
    #[test]
    fn sem_fala_a_musica_e_o_som_principal() {
        let ruido = "anoisesrc=c=brown:a=0.02:d=10:r=48000:seed=3";
        // Sem palavras; e com uma palavra que a transcrição inventou no ruído.
        for (nome, fala) in [("sem-fala", &[][..]), ("inventada", &[(4000, 5000)][..])] {
            let (pasta, p) = projecto(nome, ruido, MUSICA_AGUDA, fala);
            let antes = lufs(&pasta.join("C0001.MP4"));
            assert!((-56.0..=-48.5).contains(&antes), "o ruído do teste devia andar pelos −50 LUFS: {antes}");
            let f = exporta(&pasta, &p, "f.mp4");
            let (musica, sala) = (musica_em(&f, 2.0, 7.5), nivel(&f, 2.0, 7.5, GRAVES));
            assert!(musica - sala > 25.0, "{nome}: música {musica} dB, ruído da sala {sala} dB");
            let i = lufs(&f);
            assert!((i + 14.0).abs() < 1.0, "{nome}: volume final {i} LUFS");
            std::fs::remove_dir_all(pasta).unwrap();
        }
    }

    /// Pouca fala (0,5 s em 10) sobre ruído da sala: o ruído das pausas não sobe demais nem segura a música em baixo.
    #[test]
    fn pouca_fala_nao_puxa_o_ruido_das_pausas() {
        let som = "sine=f=300:d=10:r=48000,volume='if(between(t,5,5.5),0.5,0)':eval=frame[v];\
                   anoisesrc=c=brown:a=0.02:d=10:r=48000:seed=3[r];[v][r]amix=inputs=2:normalize=0";
        let (pasta, p) = projecto("pouca-fala", som, MUSICA_AGUDA, &[(5000, 5500)]);
        let f = exporta(&pasta, &p, "f.mp4");
        let voz = nivel(&f, 5.1, 5.45, GRAVES);
        let pausa = nivel(&f, 1.5, 4.5, GRAVES);
        // (O loudnorm final pode levantar as pausas inteiras, música e sala juntas; por isso não se exige aqui a
        // distância voz/ruído do original.)
        assert!(voz - pausa > 14.0, "a sala fica bem abaixo da voz: {voz} / {pausa}");
        let (m_pausa, m_fala) = (musica_em(&f, 1.5, 4.5), musica_em(&f, 5.25, 5.45));
        assert!(m_pausa - m_fala > 8.0, "a música desce só na fala: {m_pausa} / {m_fala}");
        assert!(m_pausa - pausa > 7.0, "nas pausas ouve-se a música, não a sala: {m_pausa} / {pausa}");
        std::fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn visor_toca_uma_copia_na_cache_com_o_volume_relativo_a_voz() {
        let voz = "sine=f=300:d=10:r=48000,volume='if(between(t,3,7),0.3,0)':eval=frame";
        let (pasta, mut p) = projecto("visor", voz, MUSICA_AGUDA, &[(3000, 5000), (5000, 7000)]);
        let cache = pasta.join("copias");
        let v = para_o_visor(&cache, &p).unwrap().unwrap();
        assert!(Path::new(&v.caminho).starts_with(&cache) && Path::new(&v.caminho).is_file());
        assert_eq!(v.fala, vec![(2900, 7100)]);
        // Com o ganho, a música fica 10 dB abaixo da voz como foi gravada.
        let voz_gravada = lufs(&pasta.join("C0001.MP4"));
        let musica = lufs(Path::new(&v.caminho)) + v.ganho_db;
        assert!((voz_gravada - 10.0 - musica).abs() < 1.5, "voz {voz_gravada}, música {musica}");
        // Com o som por tratar, «antes» e «depois» são o mesmo. Tratado, a voz sobe ou desce, e a música vai com ela.
        assert_eq!(v.antes_db, 0.0);
        let mut q = p.clone();
        q.som.realcar = true;
        let t = para_o_visor(&cache, &q).unwrap().unwrap();
        assert!((t.ganho_db + t.antes_db - v.ganho_db).abs() < 0.01 && t.antes_db.abs() > 1.0, "{t:?}");
        // O cartão do fim conta: a música sobe por baixo dele, como na exportação.
        q.motion.fecho.ligado = true;
        q.motion.fecho.duracao_ms = 2000;
        q.linha_do_tempo.faixas[0].clips[0].saida_ms = 7200;
        let c = q.linha_do_tempo.faixas[0].clips.iter().map(|c| c.duracao_ms()).sum::<i64>();
        assert!(para_o_visor(&cache, &q).unwrap().unwrap().fala.iter().all(|f| f.1 <= c), "não fica presa em baixo");
        // Segunda vez: a mesma cópia e nada a sobrar a meio.
        assert_eq!(para_o_visor(&cache, &p).unwrap().unwrap(), v);
        assert!(std::fs::read_dir(&cache).unwrap().flatten().all(|e| !e.file_name().to_string_lossy().contains("parcial")));
        // Sem fala: música principal, sem descidas.
        p.corte.transcricoes[0].palavras.clear();
        let s = para_o_visor(&cache, &p).unwrap().unwrap();
        assert!(s.fala.is_empty() && s.ganho_db > v.ganho_db);
        // Em mudo ou sem linha do tempo, nada; ficheiro em falta, explica.
        p.linha_do_tempo.faixas.last_mut().unwrap().mudo = true;
        assert!(para_o_visor(&cache, &p).unwrap().is_none());
        p.linha_do_tempo.faixas.last_mut().unwrap().mudo = false;
        let clips = std::mem::take(&mut p.linha_do_tempo.faixas[0].clips);
        assert!(para_o_visor(&cache, &p).unwrap().is_none());
        p.linha_do_tempo.faixas[0].clips = clips;
        std::fs::remove_file(pasta.join("musica.wav")).unwrap();
        assert!(para_o_visor(&cache, &p).unwrap_err().contains("não encontro"));
        std::fs::remove_dir_all(pasta).unwrap();
    }

    #[test]
    fn trechos_de_fala_juntam_e_ignoram_o_que_nao_e_fala() {
        let w = |t: &str, i, f| Palavra { texto: t.into(), inicio_ms: i, fim_ms: f, confianca: None };
        let v = [w("olá", 1000, 1300), w("a", 1500, 1600), w("[Música]", 3000, 4000), w("…", 4500, 4600), w("(olá", 6000, 6300), w("fim", 9900, 10_050)];
        let v = super::super::fala::sem_etiquetas(v.to_vec());
        assert_eq!(trechos_de_fala(&v, 10_000), vec![(900, 1700), (5900, 6400), (9800, 10_000)]);
        assert!(so_a_fala(&[w("…", 4500, 4600)], 10_000).is_none());
    }

    #[test]
    fn por_e_tirar_a_faixa() {
        let mut p = crate::projecto::novo("Teste", None);
        assert!(musica_do_projecto(&p).is_none());
        definir(&mut p, Some(musica(Path::new("/m/a.mp3"), 1000)));
        definir(&mut p, Some(musica(Path::new("/m/b.mp3"), 1000)));
        assert_eq!(p.linha_do_tempo.faixas.iter().filter(|f| f.id == ID_DA_FAIXA).count(), 1);
        assert_eq!(musica_do_projecto(&p).unwrap().caminho, "/m/b.mp3");
        assert_eq!(problemas(musica_do_projecto(&p).unwrap()).len(), 1, "o ficheiro não existe");
        // grava e relê; um projecto antigo, sem o campo, continua a abrir
        let j = serde_json::to_value(&p).unwrap();
        assert_eq!(serde_json::from_value::<Projecto>(j).unwrap(), p);
        let antiga: Faixa = serde_json::from_str(r#"{"id":"a1","tipo":"audio","nome":"Voz"}"#).unwrap();
        assert!(antiga.musica.is_none());
        p.linha_do_tempo.faixas.iter_mut().find(|f| f.id == ID_DA_FAIXA).unwrap().mudo = true;
        assert!(musica_do_projecto(&p).is_none(), "em mudo não toca");
        definir(&mut p, None);
        assert_eq!(p.linha_do_tempo.faixas.len(), 2);
    }

    #[test]
    fn recusa_ficheiros_que_nao_servem() {
        assert!(ler(Path::new("/nao/existe.mp3")).is_err());
        let f = std::env::temp_dir().join(format!("hn-nao-e-musica-{}.mp3", std::process::id()));
        std::fs::write(&f, "isto não é música").unwrap();
        assert!(ler(&f).is_err());
        std::fs::remove_file(f).unwrap();
    }
}
