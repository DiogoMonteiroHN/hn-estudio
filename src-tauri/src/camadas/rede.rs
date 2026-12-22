//! Correr um modelo com o ONNX Runtime. Só se usa no processo à parte (`analisar::processo`): um controlador de placa gráfica
//! que rebente leva esse processo e não o editor.

use std::path::{Path, PathBuf};

use std::sync::OnceLock;

use ort::ep::directml::PerformancePreference;
use ort::ep::{DirectML, ExecutionProvider};
use ort::session::{builder::GraphOptimizationLevel, Session};
use ort::value::Tensor;

/// O `onnxruntime.dll` da instalação (pasta `camadas\`), ou o que `HN_ONNXRUNTIME` disser.
pub fn biblioteca() -> Option<PathBuf> {
    if let Some(v) = std::env::var_os("HN_ONNXRUNTIME").filter(|v| !v.is_empty()) {
        return Some(v.into()).filter(|p: &PathBuf| p.is_file());
    }
    let nome = if cfg!(windows) { "onnxruntime.dll" } else { "libonnxruntime.so" };
    let pasta = std::env::current_exe().ok()?.parent()?.join("camadas");
    Some(pasta.join(nome)).filter(|p| p.is_file())
}

pub fn ligar() -> Result<(), String> {
    let b = biblioteca().ok_or("falta o ficheiro que corre os modelos (onnxruntime); reinstala o editor")?;
    let a = ort::init_from(b).map_err(|e| format!("não consegui abrir o onnxruntime: {e}"))?.with_telemetry(false).build();
    let _ = AMBIENTE.set(a.map_err(|e| format!("não consegui arrancar o onnxruntime: {e}"))?);
    Ok(())
}
static AMBIENTE: OnceLock<ort::environment::Environment> = OnceLock::new();

/// A placa mais forte: num portátil, a primeira costuma ser a do processador.
fn directml() -> DirectML {
    DirectML::default().with_performance_preference(PerformancePreference::HighPerformance)
}

pub fn ha_directml() -> bool {
    cfg!(windows) && <DirectML as ExecutionProvider>::is_available().unwrap_or(false)
}

pub struct Rede {
    s: Session,
    entrada: String,
}

impl Rede {
    /// `medidas`: as dimensões livres do modelo, pelo nome; fixas, corre mais depressa e a placa gráfica precisa delas.
    pub fn nova(modelo: &Path, na_placa: bool, medidas: &[(&str, usize)]) -> Result<Self, String> {
        let e = |e: &dyn std::fmt::Display| format!("não consegui abrir um modelo: {e}");
        let fios = std::thread::available_parallelism().map_or(4, |n| n.get()).clamp(1, 16);
        let ambiente = AMBIENTE.get().ok_or("o onnxruntime não está aberto")?;
        let mut b = Session::builder(ambiente).map_err(|x| e(&x))?;
        b = b.with_optimization_level(GraphOptimizationLevel::Level3).map_err(|x| e(&x))?;
        b = b.with_intra_threads(fios).map_err(|x| e(&x))?;
        for (nome, n) in medidas {
            b = b.with_dimension_override(nome, *n as i64).map_err(|x| e(&x))?;
        }
        if na_placa {
            // Exigido pelo DirectML; se a placa não puder, é erro e fica o processador.
            b = b.with_memory_pattern(false).map_err(|x| e(&x))?;
            b = b.with_execution_providers([directml().build().error_on_failure()]).map_err(|x| e(&x))?;
        }
        let s = b.commit_from_file(modelo).map_err(|x| e(&x))?;
        let entrada = s.inputs()[0].name().to_string();
        Ok(Rede { s, entrada })
    }

    /// Uma entrada e uma saída, em `f32`. Devolve as medidas da saída e os números.
    pub fn correr(&mut self, medidas: Vec<usize>, dados: Vec<f32>) -> Result<(Vec<usize>, Vec<f32>), String> {
        let e = |e: &dyn std::fmt::Display| format!("um modelo falhou: {e}");
        let t = Tensor::from_array((medidas, dados)).map_err(|x| e(&x))?;
        let s = self.s.run(ort::inputs![self.entrada.as_str() => t]).map_err(|x| e(&x))?;
        let (m, v) = s[0].try_extract_tensor::<f32>().map_err(|x| e(&x))?;
        Ok((m.iter().map(|x| *x as usize).collect(), v.to_vec()))
    }
}
