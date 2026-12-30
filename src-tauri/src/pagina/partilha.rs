//! A tela da Página sem viagens: no Windows, o WebView2 empresta memória que o Rust escreve e o ecrã lê. Medido no ensaio dos
//! motores: 1,8 ms contra 33 ms por imagem de 1600 × 900, e a arrastar há uma imagem por movimento. Onde não houver (outro
//! sistema, um WebView2 antigo, uma tela maior do que o combinado), a tela vai na resposta, como sempre foi.

/// Uma tela de 3840 × 2160. São duas: enquanto o ecrã pinta uma, o motor escreve na outra.
#[cfg(windows)]
const LUGAR: usize = 3840 * 2160 * 4;

#[cfg(windows)]
mod sistema {
    use std::cell::RefCell;
    use std::sync::atomic::{AtomicUsize, Ordering};

    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Environment12, ICoreWebView2SharedBuffer, ICoreWebView2_17, COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY,
    };
    use windows_core::{w, Interface};

    use super::LUGAR;

    /// Onde começa a memória; 0 enquanto não houver.
    static INICIO: AtomicUsize = AtomicUsize::new(0);
    static VEZ: AtomicUsize = AtomicUsize::new(0);
    thread_local! {
        /// Vive no fio da janela até o programa fechar: é de lá que se fala com o WebView2.
        static MEMORIA: RefCell<Option<ICoreWebView2SharedBuffer>> = const { RefCell::new(None) };
    }

    /// Entrega a memória à página. Uma página recarregada pede-a outra vez e recebe a mesma.
    pub fn ligar(janela: &tauri::WebviewWindow) -> Result<(), String> {
        let (diz, ouve) = std::sync::mpsc::channel();
        janela.with_webview(move |v| {
            let feito = || -> windows_core::Result<()> {
                // SAFETY: chamadas COM no fio da janela, com objectos que o próprio WebView2 deu e que vivem durante a chamada.
                unsafe {
                    let pagina: ICoreWebView2_17 = v.controller().CoreWebView2()?.cast()?;
                    MEMORIA.with_borrow_mut(|m| {
                        if m.is_none() {
                            let ambiente: ICoreWebView2Environment12 = v.environment().cast()?;
                            let nova = ambiente.CreateSharedBuffer((LUGAR * 2) as u64)?;
                            let mut p = std::ptr::null_mut();
                            nova.Buffer(&mut p)?;
                            INICIO.store(p as usize, Ordering::Release);
                            *m = Some(nova);
                        }
                        match m.as_ref() {
                            Some(b) => pagina.PostSharedBufferToScript(b, COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY, w!("{\"de\":\"pagina\"}")),
                            None => Ok(()),
                        }
                    })
                }
            };
            let _ = diz.send(feito().map_err(|e| e.to_string()));
        })
        .map_err(|e| e.to_string())?;
        ouve.recv_timeout(std::time::Duration::from_secs(5)).map_err(|e| e.to_string())?
    }

    /// Escreve a tela num dos dois lugares e diz onde começa; `None` se não couber ou não houver memória.
    pub fn escrever(tela: &[u8]) -> Option<usize> {
        let inicio = INICIO.load(Ordering::Acquire);
        if inicio == 0 || tela.is_empty() || tela.len() > LUGAR {
            return None;
        }
        let onde = (VEZ.fetch_add(1, Ordering::Relaxed) % 2) * LUGAR;
        // SAFETY: `inicio` aponta para LUGAR × 2 bytes que vivem até o programa fechar, e `onde + tela.len()` cabe neles. O motor
        // atende um pedido de cada vez, por isso só há uma escrita; o ecrã só lê o lugar da última resposta.
        unsafe { std::ptr::copy_nonoverlapping(tela.as_ptr(), (inicio as *mut u8).add(onde), tela.len()) };
        Some(onde)
    }
}

#[cfg(not(windows))]
mod sistema {
    pub fn ligar(_: &tauri::WebviewWindow) -> Result<(), String> {
        Err("só há no Windows".into())
    }
    pub fn escrever(_: &[u8]) -> Option<usize> {
        None
    }
}

pub use sistema::{escrever, ligar};
