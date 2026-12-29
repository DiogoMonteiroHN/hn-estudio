//! Ensaio: quanto custa passar uma imagem do motor (Rust) para o ecrã (React/WebView) dentro do Tauri.
//! O motor é a fingir: três imagens já feitas. Assim mede-se só o caminho.
use tauri::http::Response;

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
        .register_uri_scheme_protocol("tela", |_ctx, pedido| {
            let u = pedido.uri();
            let q = u.query().unwrap_or("");
            let resposta = Response::builder().header("Access-Control-Allow-Origin", "*").header("Cache-Control", "no-store");
            if u.path() == "/fim" {
                println!("PONTE {}", legivel(q));
                std::process::exit(0);
            }
            let n = |c: &str, d: usize| q.split('&').find_map(|p| p.strip_prefix(c)?.strip_prefix('=')?.parse().ok()).unwrap_or(d);
            let (l, a, i) = (n("l", 1600), n("a", 900), n("i", 0));
            let mut v = vec![255u8; l * a * 4];
            // Risca que anda, para a imagem mudar mesmo.
            for y in 0..a {
                let x = (i * 9) % (l - 20);
                v[(y * l + x) * 4..(y * l + x + 20) * 4].fill(90);
            }
            resposta.header("Content-Type", "application/octet-stream").body(v).unwrap()
        })
        .run(tauri::generate_context!())
        .expect("a janela não abriu");
}
