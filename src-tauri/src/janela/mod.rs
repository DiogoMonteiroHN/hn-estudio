//! Janela principal (F4 · base do ecrã).
//!
//! A janela é criada aqui, a partir da configuração (`tauri.conf.json`, label `main`, `create: false`),
//! por uma razão só: no Windows o wry passa SEMPRE argumentos próprios ao WebView2
//! (`--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection`), e com isso o WebView2 ignora a
//! variável `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`. É por essa variável que o `msedgedriver` pede a
//! porta de depuração nos testes ponta a ponta (e2e/) — sem ela, a sessão não abre
//! («DevToolsActivePort file doesn't exist»). Aqui junta-se a variável aos argumentos do wry.
//! Sem a variável definida, a janela fica exactamente como antes.

use tauri::{App, WebviewWindowBuilder};

/// Os mesmos argumentos que o wry põe por omissão (wry `webview2/mod.rs`).
pub const ARGUMENTOS_DO_WRY: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";

/// Argumentos finais: os do wry e, se houver, os da variável de ambiente.
pub fn argumentos(da_variavel: Option<&str>) -> Option<String> {
    match da_variavel.map(str::trim) {
        Some(extra) if !extra.is_empty() => Some(format!("{ARGUMENTOS_DO_WRY} {extra}")),
        _ => None,
    }
}

pub fn criar_janela_principal(app: &App) -> tauri::Result<()> {
    let Some(config) = app.config().app.windows.iter().find(|w| w.label == "main").cloned() else {
        return Ok(()); // sem janela «main» na configuração: nada a fazer
    };
    #[allow(unused_mut)]
    let mut construtor = WebviewWindowBuilder::from_config(app.handle(), &config)?;
    if crate::ensaio::ligado() {
        construtor = construtor.initialization_script("window.__hnEnsaio = true;"); // src/ecras/base/ensaio.ts
    }
    #[cfg(windows)]
    if let Some(args) = argumentos(std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").ok().as_deref()) {
        construtor = construtor.additional_browser_args(&args);
    }
    construtor.build()?;
    Ok(())
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn sem_variavel_fica_como_o_wry() {
        assert_eq!(argumentos(None), None);
        assert_eq!(argumentos(Some("  ")), None);
    }

    #[test]
    fn com_variavel_junta_aos_do_wry() {
        assert_eq!(
            argumentos(Some("--remote-debugging-port=0")).unwrap(),
            "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port=0"
        );
    }
}
