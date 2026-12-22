//! Motor da imagem profissional (frente «imagem»): cor avançada, acabamento e efeitos. A decisão está em
//! `docs/motor-da-imagem.md`. A regra é uma: **todas as contas fazem-se aqui**, uma vez; o visor (WebGL) e a exportação
//! (ffmpeg e `motor.rs`) só aplicam o que daqui sai.
//!
//! - `tabelas.rs`: a cor de um clip em tabelas. O ffmpeg lê-as em `.cube`, o visor recebe os mesmos números.
//! - `motor.rs`: o que uma tabela não faz (nitidez, cantos, grão), fotograma a fotograma, na exportação.
//! - `ponte.rs`: ffmpeg que lê → motor → ffmpeg que grava.

pub mod motor;
pub mod ponte;
pub mod tabelas;

use crate::projecto::{AjusteDeCor, Clip, ImagemDoClip, Projecto};

/// A imagem profissional de um clip, dentro dos limites. `None` se não mudar nada.
pub fn do_clip(p: &Projecto, clip: &Clip) -> Option<ImagemDoClip> {
    p.imagem.clips.iter().find(|i| i.clip_id == clip.id).cloned().map(ImagemDoClip::limitada).filter(|i| i.muda_alguma_coisa())
}

/// O que o visor precisa para um clip: as tabelas da cor e os números do acabamento. `isolar` mostra só o que «mudar só
/// uma cor» apanha (nunca vai para o vídeo). Formato em `tabelas::para_o_visor`.
#[tauri::command]
pub fn imagem_tabelas(cor: Option<AjusteDeCor>, imagem: Option<ImagemDoClip>, isolar: bool) -> tauri::ipc::Response {
    tauri::ipc::Response::new(tabelas::para_o_visor(cor, imagem, isolar))
}
