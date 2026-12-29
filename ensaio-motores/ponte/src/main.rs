//! Ensaio: quanto custa passar uma imagem do motor (Rust) para o ecrã (React/WebView) dentro do Tauri.
//! O motor é a fingir: três imagens já feitas. Assim mede-se só o caminho.
//! Quatro vias: pixéis por pedido, meia resolução, JPEG e (só Windows) memória partilhada do WebView2.
use tauri::http::Response;

static PARTILHA: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
const MAIOR: usize = 2880 * 1800 * 4;

/// Cria a memória que o Rust escreve e o ecrã lê sem cópias pelo meio.
#[cfg(windows)]
fn partilhar(app: &tauri::AppHandle) {
    use tauri::Manager;
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use windows_core::{w, Interface};
    let janela = app.get_webview_window("main").unwrap();
    janela
        .with_webview(|v| unsafe {
            let feito = || -> windows_core::Result<()> {
                let amb: ICoreWebView2Environment12 = v.environment().cast()?;
                let b = amb.CreateSharedBuffer(MAIOR as u64)?;
                let mut p = std::ptr::null_mut();
                b.Buffer(&mut p)?;
                PARTILHA.store(p as usize, std::sync::atomic::Ordering::SeqCst);
                let w17: ICoreWebView2_17 = v.controller().CoreWebView2()?.cast()?;
                w17.PostSharedBufferToScript(&b, COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY, w!("{}"))?;
                std::mem::forget(b); // vive até o programa fechar
                Ok(())
            };
            if let Err(e) = feito() {
                println!("PARTILHA falhou: {e}");
            }
        })
        .unwrap();
}
#[cfg(not(windows))]
fn partilhar(_: &tauri::AppHandle) {}

/// Imagem com textura (não é uma cor lisa, que o JPEG despachava depressa demais) e uma risca que anda.
fn desenhar(v: &mut [u8], l: usize, a: usize, i: usize) {
    use std::sync::Mutex;
    static FUNDO: Mutex<Vec<(usize, Vec<u8>)>> = Mutex::new(Vec::new());
    let mut f = FUNDO.lock().unwrap();
    if !f.iter().any(|(x, _)| *x == l) {
        let mut n = 1u32;
        let b = (0..l * a)
            .flat_map(|k| {
                n = n.wrapping_mul(1664525).wrapping_add(1013904223);
                let (x, y, r) = (k % l, k / l, (n >> 28) as usize);
                [(x * 200 / l + r) as u8, (y * 200 / a + r) as u8, ((x + y) % 230 + r) as u8, 255]
            })
            .collect();
        f.push((l, b));
    }
    v.copy_from_slice(&f.iter().find(|(x, _)| *x == l).unwrap().1);
    let x = (i * 9) % (l - 20);
    for y in 0..a {
        v[(y * l + x) * 4..(y * l + x + 20) * 4].fill(90);
    }
}

/// Desfaz o %XX do endereço.
fn legivel(q: &str) -> String {
    let b = q.as_bytes();
    let (mut v, mut i) = (Vec::new(), 0);
    while i < b.len() {
        match (b[i], q.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok())) {
            (b'%', Some(c)) => { v.push(c); i += 3 }
            (c, _) => { v.push(c); i += 1 }
        }
    }
    String::from_utf8_lossy(&v).into_owned()
}

fn main() {
    tauri::Builder::default()
        .register_uri_scheme_protocol("tela", |ctx, pedido| {
            let u = pedido.uri();
            let q = u.query().unwrap_or("");
            let resposta = Response::builder().header("Access-Control-Allow-Origin", "*").header("Cache-Control", "no-store");
            if u.path() == "/fim" {
                println!("PONTE {}", legivel(q));
                std::process::exit(0);
            }
            let n = |c: &str, d: usize| q.split('&').find_map(|p| p.strip_prefix(c)?.strip_prefix('=')?.parse().ok()).unwrap_or(d);
            let (l, a, i) = (n("l", 1600), n("a", 900), n("i", 0));
            if u.path() == "/partilhar" {
                partilhar(ctx.app_handle());
                return resposta.body(vec![]).unwrap();
            }
            if u.path() == "/p" {
                let p = PARTILHA.load(std::sync::atomic::Ordering::SeqCst);
                assert!(p != 0 && l * a * 4 <= MAIOR);
                desenhar(unsafe { std::slice::from_raw_parts_mut(p as *mut u8, l * a * 4) }, l, a, i);
                return resposta.body(vec![]).unwrap();
            }
            let mut v = vec![0u8; l * a * 4];
            desenhar(&mut v, l, a, i);
            if u.path() == "/j" {
                let mut j = Vec::new();
                jpeg_encoder::Encoder::new(&mut j, 85).encode(&v, l as u16, a as u16, jpeg_encoder::ColorType::Rgba).unwrap();
                return resposta.header("Content-Type", "image/jpeg").body(j).unwrap();
            }
            resposta.header("Content-Type", "application/octet-stream").body(v).unwrap()
        })
        .run(tauri::generate_context!())
        .expect("a janela não abriu");
}
