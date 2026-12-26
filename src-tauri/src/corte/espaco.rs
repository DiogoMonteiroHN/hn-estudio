//! Espaço em disco para exportar: diz-se antes, e não se começa uma exportação que não cabe.

use std::path::Path;

use serde::Serialize;

use super::{blocos, exportar};
use crate::motion;
use crate::projecto::Projecto;

/// Bytes por segundo do vídeo final: 16 Mbit/s é o máximo que se pede ao codificador, mais o som.
const VIDEO_POR_SEGUNDO: u64 = 16_200_000 / 8;
/// O som por comprimir enquanto se exporta: 48 kHz, 2 canais, 24 bits.
const SOM_POR_SEGUNDO: u64 = 48_000 * 2 * 3;
/// Sobra sempre alguma coisa para o Windows.
pub(super) const FOLGA: u64 = 1_000_000_000;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Espaco {
    /// O vídeo final, no máximo.
    pub video: u64,
    /// O que se usa a mais enquanto se exporta (0 num vídeo curto).
    pub temporario: u64,
    /// Livre no disco do temporário; `null` se não se conseguiu saber.
    pub livre: Option<u64>,
}

/// Quanto ocupa. Um vídeo que não vai em blocos não guarda nada a mais.
pub fn preciso(p: &Projecto) -> (u64, u64) {
    let clips = exportar::clips_de_video(p);
    let s = ((clips.iter().map(|c| c.duracao_ms()).sum::<i64>() + motion::fecho_ms(p)).max(0) as u64).div_ceil(1000);
    let video = s * VIDEO_POR_SEGUNDO;
    let em_blocos = blocos::dividir(&clips, p.destino.fps.max(1.0)).is_some();
    (video, if em_blocos { video + s * SOM_POR_SEGUNDO } else { 0 })
}

/// Livre no disco onde está esta pasta.
#[cfg(windows)]
pub fn livre(pasta: &Path) -> Option<u64> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let largo: Vec<u16> = pasta.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let mut livre = 0u64;
    // SAFETY: cadeia terminada em zero e um sítio válido para o resultado; os outros dois podem ser nulos.
    let ok = unsafe { GetDiskFreeSpaceExW(largo.as_ptr(), &mut livre, std::ptr::null_mut(), std::ptr::null_mut()) };
    (ok != 0).then_some(livre)
}

#[cfg(not(windows))]
pub fn livre(pasta: &Path) -> Option<u64> {
    let o = std::process::Command::new("df").args(["-Pk"]).arg(pasta).output().ok()?;
    let t = String::from_utf8_lossy(&o.stdout).into_owned();
    t.lines().nth(1)?.split_whitespace().nth(3)?.parse::<u64>().ok().map(|k| k * 1024)
}

pub(super) fn gb(b: u64) -> String {
    format!("{:.1} GB", b as f64 / 1e9).replace('.', ",")
}

/// Não cabe? A frase para o Davi. `saida` é a pasta escolhida, `temporaria` a do editor; podem estar no mesmo disco.
pub fn falta(p: &Projecto, saida: &Path, temporaria: &Path) -> Option<String> {
    let (video, temporario) = preciso(p);
    let (na_saida, no_editor) = (livre(saida), livre(temporaria));
    // Livres iguais ao byte: é o mesmo disco.
    let junto = na_saida == no_editor;
    let falta = |livre: Option<u64>, quanto: u64| livre.filter(|l| *l < quanto + FOLGA).map(|l| (quanto + FOLGA - l, l));
    if let Some((f, l)) = falta(na_saida, video + if junto { temporario } else { 0 }) {
        return Some(format!("Não há espaço para este vídeo: liberta {} no disco onde o vais guardar (tem {} livres).", gb(f), gb(l)));
    }
    if temporario > 0 && !junto {
        if let Some((f, l)) = falta(no_editor, temporario) {
            return Some(format!("Não há espaço para exportar: liberta {} no disco do computador (tem {} livres). Depois de exportar volta a ficar livre.", gb(f), gb(l)));
        }
    }
    None
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::projecto::{novo, Clip};

    #[test]
    fn um_video_curto_nao_guarda_nada_a_mais_e_uma_aula_sim() {
        let mut p = novo("x", None);
        let clip = |i: i64, dura: i64| Clip { id: format!("{i}"), bruto_id: "b".into(), entrada_ms: 0, saida_ms: dura, posicao_ms: 0, velocidade: 1.0, cor: None, camara: None, por_cima: None };
        p.linha_do_tempo.faixas[0].clips = vec![clip(0, 30_000)];
        assert_eq!(preciso(&p), (30 * VIDEO_POR_SEGUNDO, 0));
        p.linha_do_tempo.faixas[0].clips = vec![clip(0, 90 * 60_000)];
        let (video, temporario) = preciso(&p);
        assert!((10_000_000_000..12_000_000_000).contains(&video) && temporario > video);
        assert!(livre(&std::env::temp_dir()).unwrap() > 0);
    }
}
