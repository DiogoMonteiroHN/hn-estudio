# Testes ponta a ponta (F4)

Abrem o `hn-estudio.exe` compilado, percorrem os ecrãs em tema claro e escuro, confirmam o título de cada um e
que não há erros na consola, e guardam uma captura PNG por ecrã em `e2e/capturas/` (com `resumo.md`).
Sem conta do Hub: «O meu trabalho» tem de mostrar «Entrar com a conta do Hub». Nenhuma credencial entra aqui.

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
| `HN_IDENTIFICADOR` | identificador da app, se for a de ensaio (`com.hnhitnails.estudio.ensaio`) |
| `MSEDGEDRIVER` | `msedgedriver.exe` (só Windows) |
| `TAURI_DRIVER` | `tauri-driver` se não estiver no PATH |
| `FFMPEG` | ffmpeg para gerar os vídeos de teste (nada da empresa); sem ele, os testes da Capa e do Corte são saltados |

## Ganchos na app (`src/ecras/base/teste.ts`)
- `window.__hnErros` — erros de JavaScript e `console.error` desde o arranque (o WebView2 não dá a consola ao
  WebDriver).
- `window.__hnTeste.ir(ecra)` / `.tema("claro"|"escuro")` — ir directo a um ecrã; um separador do Montar é `montar/cor`.

## Acrescentar um ecrã
Uma linha em `ECRAS` no `testes.mjs`: `id`, `cliques` (os botões da moldura até lá, se os tiver), `titulo` (o h1)
e, se quiser, `tambem` (outro texto que tem de aparecer). Um separador do Montar é uma linha em `SEPARADORES`: percorre-se
com um projecto já analisado, em Simples e Profissional, nos dois temas, e falha se algo sair do ecrã para o lado.

## O que se conta
A lista de testes lê-se do próprio código (`passo("…"` e `const nome = "…"`). O que não chega a correr aparece com «–», conta para o total e
põe a corrida a vermelho. Um nome feito por contas não entra sozinho na lista: junta-o em `previstos()`.

O vídeo de teste tem 6 s e a máquina do GitHub pode ser lenta: o que se vê com ele a tocar observa-se dentro da página, a cada imagem, e não
com perguntas seguidas do teste.

## Por fazer
- (feito) Importar → primeiro corte (whisper, sem chaves) → exportar, com os ganchos da F1

## Brutos do teste do Corte
Gerados em cada corrida e fora do git: `bruto-fala.webm` (três frases ditas por uma voz do Windows, com pausas) e
`bruto-tom.webm` (só um tom: tem de dar zero sugestões e zero legendas). Se o Windows não tiver nenhuma voz instalada, a
corrida falha e diz porquê. `HN_TESTE_IMPORTAR` aponta sempre para `bruto-teste.webm`: antes de importar, copia-se para lá
o bruto que se quer.

## A Foto, ferramenta a ferramenta

`foto-ferramentas.mjs` tem um caso por ferramenta: abre uma imagem desenhada ali, faz o gesto com o rato, confere os píxeis no
ecrã, desfaz e refaz, muda opções e teclas, deixa guardar sozinho, abre outra vez e compara. Os casos correm em dois sítios:

- **Windows:** `foto-windows.mjs`, com a app compilada. Escreve `capturas/ferramentas.md` e uma captura por ferramenta. `HN_SO=pincel,texto` corre só essas.
- **Bancada:** `foto-bancada.mjs`, com o ecrã num Chromium e o motor verdadeiro, sem Tauri. Serve para afinar em segundos; não prova o Windows.

`foto-opcoes.mjs` pede ao motor todos os valores de todas as opções, para apanhar a opção que o ecrã mostra e o motor recusa.
