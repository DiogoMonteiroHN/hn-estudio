//! Ritmo (frente «ritmo»): a música escolhe-se primeiro e o vídeo é cortado nas batidas dela.
//! Os dados vivem em `projecto::ritmo::Ritmo`; o ecrã em `src/ecras/ritmo/`.

use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::corte::ferramentas;
use crate::projecto::ritmo::{Compasso, Entrada, Remate};

pub mod batidas;
pub mod biblioteca;
pub mod desenho;
pub mod disco;
pub mod encaixe;
pub mod entrada;
pub mod momentos;
pub mod partes;
pub mod receitas;
pub mod sons;
pub mod traduzir;
pub mod objectivos;
pub mod versoes;
pub mod vigia;

/// As batidas de um ficheiro de música, em milissegundos do FICHEIRO. Sem batidas = não tem batida que se siga.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Contagem {
    pub ficheiro: String,
    pub bpm: Option<f64>,
    pub batidas_ms: Vec<i64>,
    /// A primeira batida de cada compasso; estão também em `batidas_ms`.
    pub fortes_ms: Vec<i64>,
    /// O volume de cada compasso, as pausas, as entradas e o final (`partes`).
    #[serde(default)]
    pub compassos: Vec<Compasso>,
    #[serde(default)]
    pub pausas_ms: Vec<[i64; 2]>,
    #[serde(default)]
    pub entradas: Vec<Entrada>,
    #[serde(default)]
    pub remate: Option<Remate>,
    /// Com que versão desta conta se fez: uma guardada por uma versão antiga volta a contar-se.
    #[serde(default)]
    pub versao: u32,
    /// O desenho do som, do princípio ao fim (0 a 1), para o ecrã.
    #[serde(default)]
    pub onda: Vec<f32>,
}

pub const VERSAO_DA_CONTAGEM: u32 = 2;
const TRACOS_DA_ONDA: usize = 110;

fn onda(x: &[f32]) -> Vec<f32> {
    let tam = x.len().div_ceil(TRACOS_DA_ONDA).max(1);
    let v: Vec<f32> = x.chunks(tam).map(|c| (c.iter().map(|a| a * a).sum::<f32>() / c.len() as f32).sqrt()).collect();
    let maximo = v.iter().copied().fold(0.0f32, f32::max);
    v.iter().map(|a| if maximo > 0.0 { (a / maximo * 100.0).round() / 100.0 } else { 0.0 }).collect()
}

/// O som de um ficheiro, em mono, à taxa da contagem. O tempo zero é o mesmo da exportação e do visor.
fn amostras(caminho: &Path) -> Result<Vec<f32>, String> {
    let caminho = &crate::corte::sitios::do_som(&caminho.to_string_lossy());
    if !caminho.is_file() {
        return Err("não encontro esse ficheiro de música".into());
    }
    let taxa = batidas::TAXA.to_string();
    let r = ferramentas::comando("ffmpeg")
        .args(["-v", "error", "-nostdin", "-i"])
        .arg(caminho)
        .args(["-map", "0:a:0", "-ac", "1", "-ar", &taxa, "-f", "f32le", "-"])
        .output()
        .map_err(|e| format!("não consegui correr o ffmpeg: {e}"))?;
    if !r.status.success() {
        return Err("não consegui ler o som desta música".into());
    }
    Ok(r.stdout.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect())
}

/// Conta as batidas de um ficheiro. Sem batida que se siga (ambiente, voz), a lista vem vazia: os cortes seguem a voz.
pub fn contar(caminho: &Path) -> Result<Contagem, String> {
    let ms = |s: f64| (s * 1000.0).round() as i64;
    let x = amostras(caminho)?;
    let b = batidas::contar(&x);
    let partes::Partes { compassos, pausas_ms, entradas, remate } = partes::medir(&x, batidas::TAXA, b.as_ref());
    let c = Contagem { ficheiro: caminho.to_string_lossy().into_owned(), onda: onda(&x), compassos, pausas_ms, entradas, remate, versao: VERSAO_DA_CONTAGEM, ..Default::default() };
    Ok(match b {
        Some(b) => Contagem {
            bpm: Some((b.bpm * 10.0).round() / 10.0),
            fortes_ms: b.fortes.iter().map(|i| ms(b.batidas[*i])).collect(),
            batidas_ms: b.batidas.iter().copied().map(ms).collect(),
            ..c
        },
        None => c,
    })
}

/// Para o ecrã: conta quando se escolhe a música (uns segundos numa música de 4 minutos). A que já se contou neste
/// computador vem logo.
#[tauri::command]
pub async fn ritmo_contar(app: tauri::AppHandle, caminho: String) -> Result<Contagem, String> {
    let lista = biblioteca::ficheiro(&app)?;
    tauri::async_runtime::spawn_blocking(move || biblioteca::contagem(&lista, Path::new(&caminho))).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod testes_do_ficheiro {
    use super::*;

    /// O mp3 e o m4a acrescentam uns milissegundos ao princípio: as batidas têm de sair no tempo que se ouve.
    #[test]
    fn conta_num_ficheiro_a_serio_sem_o_atraso_do_formato() {
        let pasta = std::env::temp_dir().join(format!("hn-ritmo-{}", crate::projecto::novo_id()));
        std::fs::create_dir_all(&pasta).unwrap();
        // 120 por minuto, primeira batida aos 250 ms: um toque grave, mais forte de 4 em 4.
        let som = "aevalsrc='(0.35+0.45*lt(mod(t-0.25,2),0.5))*gte(t,0.25)*sin(2*PI*70*mod(t-0.25,0.5))*exp(-12*mod(t-0.25,0.5))':s=44100:d=20";
        for (nome, codec) in [("m.wav", "pcm_s16le"), ("m.mp3", "libmp3lame"), ("m.m4a", "aac")] {
            let f = pasta.join(nome);
            let r = std::process::Command::new("ffmpeg").args(["-v", "error", "-y", "-f", "lavfi", "-i", som, "-c:a", codec]).arg(&f).output().unwrap();
            assert!(r.status.success(), "{}", String::from_utf8_lossy(&r.stderr));
            let c = contar(&f).unwrap();
            assert_eq!(c.bpm, Some(120.0), "{nome}");
            assert!((100..=TRACOS_DA_ONDA).contains(&c.onda.len()) && c.onda.iter().all(|a| (0.0..=1.0).contains(a)), "{:?}", c.onda);
            let pior = c.batidas_ms.iter().map(|b| ((b - 250).rem_euclid(500)).min((250 - b).rem_euclid(500))).max().unwrap();
            assert!(pior <= 10, "{nome}: erro de {pior} ms, {:?}", &c.batidas_ms[..4]);
            assert!(c.fortes_ms.iter().all(|b| ((b - 250 + 20).rem_euclid(2000)) <= 40), "{nome}: {:?}", c.fortes_ms);
            eprintln!("{nome}: pior erro {pior} ms");
        }
        assert!(contar(&pasta.join("nada.mp3")).is_err());
        std::fs::remove_dir_all(pasta).unwrap();
    }
}
