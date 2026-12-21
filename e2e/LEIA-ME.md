# Testes ponta a ponta (F4)

Abrem o `hn-estudio.exe` compilado, percorrem os ecrãs em tema claro e escuro, confirmam o título de cada um e
que não há erros na consola, e guardam uma captura PNG por ecrã em `e2e/capturas/` (com `resumo.md`).
Sem conta do Hub: o Início tem de mostrar «Entrar com a conta do Hub». Nenhuma credencial entra aqui.

## Como corre
- **Windows (GitHub Actions):** `tauri-driver` + `msedgedriver` da versão do WebView2 da máquina
  (`msedgedriver-tool`) + WebdriverIO (`testes.mjs`). As capturas sobem como artefacto `capturas-ecras`.
- **À mão, no Windows:** compilar (`npx tauri build`), ter `tauri-driver` e `msedgedriver.exe`, e
  `cd e2e && npm ci && set MSEDGEDRIVER=C:\…\msedgedriver.exe && node testes.mjs`.
- **Linux (para afinar o script):** `tauri-driver` usa o `WebKitWebDriver` (`apt install webkit2gtk-driver`);
  `HN_APP=../src-tauri/target/debug/hn-estudio xvfb-run node testes.mjs`.

## Variáveis
| Variável | O que é |
|---|---|
| `HN_APP` | caminho do executável (por omissão `src-tauri/target/release/hn-estudio.exe`) |
| `MSEDGEDRIVER` | `msedgedriver.exe` (só Windows) |
| `TAURI_DRIVER` | `tauri-driver` se não estiver no PATH |
| `FFMPEG` | ffmpeg para gerar o vídeo de teste da Capa (testsrc + sine, nada da empresa); sem ele, esse teste é saltado |

## Ganchos na app (`src/ecras/base/teste.ts`)
- `window.__hnErros` — erros de JavaScript e `console.error` desde o arranque (o WebView2 não dá a consola ao
  WebDriver).
- `window.__hnTeste.ir(ecra)` / `.tema("claro"|"escuro")` — ecrãs fora da barra lateral (Capa, Destino).

## Acrescentar um ecrã
Uma linha em `ECRAS` no `testes.mjs`: `id`, `barra` (texto do botão na barra lateral, se tiver), `titulo` (o h1)
e, se quiser, `tambem` (outro texto que tem de aparecer).

## Por fazer
- Importar → primeiro corte → exportar (verificar que o MP4 sai 1080×1920): precisa de um gancho da F1 que importe
  um ficheiro sem a janela nativa (ex.: `HN_TESTE_IMPORTAR=<caminho>`).
