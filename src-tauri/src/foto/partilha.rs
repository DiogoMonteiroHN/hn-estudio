//! A memória que o editor escreve e o ecrã lê, sem a imagem passar pela mensagem. Só o WebView2 (Windows) a dá; sem ela, ou se
//! ele a recusar, os píxeis vão na resposta, como sempre foram.
//! Há uma só, do tamanho do maior pedaço: o ecrã pede um pedaço de cada vez e copia-o antes de pedir o seguinte.

/// 1024 × 1024 píxeis de quatro bytes: o maior pedaço que o motor dá.
#[cfg(windows)]
const TAMANHO: usize = 1024 * 1024 * 4;

#[cfg(windows)]
static ONDE: std::sync::Mutex<usize> = std::sync::Mutex::new(0);

/// Cria-a e manda-a ao ecrã. Uma por página: a de uma página que se recarregou fica por libertar até o editor fechar.
#[cfg(windows)]
pub fn abrir(janela: &tauri::WebviewWindow) -> bool {
    use webview2_com::Microsoft::Web::WebView2::Win32::{COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY, ICoreWebView2_17, ICoreWebView2Environment12};
    use windows_core::{Interface, w};
    let (diz, ouve) = std::sync::mpsc::channel();
    let pedido = janela.with_webview(move |v| {
        // SAFETY: corre no fio da janela, como o WebView2 pede. A memória tem TAMANHO bytes e não se liberta (`forget`), por
        // isso o endereço vale até o editor fechar.
        let feito = unsafe {
            (|| -> windows_core::Result<usize> {
                let ambiente: ICoreWebView2Environment12 = v.environment().cast()?;
                let memoria = ambiente.CreateSharedBuffer(TAMANHO as u64)?;
                let mut p = std::ptr::null_mut();
                memoria.Buffer(&mut p)?;
                let ecra: ICoreWebView2_17 = v.controller().CoreWebView2()?.cast()?;
                ecra.PostSharedBufferToScript(&memoria, COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY, w!("{\"de\":\"foto\"}"))?;
                std::mem::forget(memoria);
                Ok(p as usize)
            })()
        };
        let _ = diz.send(feito.unwrap_or(0));
    });
    let p = pedido.ok().and_then(|()| ouve.recv_timeout(std::time::Duration::from_secs(5)).ok()).unwrap_or(0);
    *ONDE.lock().unwrap_or_else(|e| e.into_inner()) = p;
    p != 0
}

#[cfg(windows)]
pub fn escrever(dados: &[u8]) -> bool {
    let onde = ONDE.lock().unwrap_or_else(|e| e.into_inner());
    if *onde == 0 || dados.len() > TAMANHO {
        return false;
    }
    // SAFETY: `onde` é o começo de TAMANHO bytes que nunca se libertam, e só se escreve com a tranca na mão.
    unsafe { std::ptr::copy_nonoverlapping(dados.as_ptr(), *onde as *mut u8, dados.len()) };
    true
}

#[cfg(not(windows))]
pub fn abrir(_: &tauri::WebviewWindow) -> bool {
    false
}

#[cfg(not(windows))]
pub fn escrever(_: &[u8]) -> bool {
    false
}
