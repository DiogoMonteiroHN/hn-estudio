// A Foto, ferramenta a ferramenta, na app instalada em Windows: os casos de foto-ferramentas.mjs com o rato e o teclado do
// WebDriver. Escreve e2e/capturas/ferramentas.md (e .json) e uma captura por ferramenta. Sai com 1 se alguma falhar.
// HN_SO: só estas, separadas por vírgulas. HN_PARTE=2/4: a segunda de quatro partes iguais, para as correr em máquinas diferentes.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { remote } from "webdriverio";
import { CASOS as DAS_FERRAMENTAS, ensaiarFerramentas, gerarAmostra } from "./foto-ferramentas.mjs";
import { DOS_MENUS } from "./foto-menus.mjs";
import { DOS_PAINEIS } from "./foto-paineis.mjs";
import { DO_USO } from "./foto-uso.mjs";

const CASOS = { ...DAS_FERRAMENTAS, ...DOS_MENUS, ...DOS_PAINEIS, ...DO_USO };
const [parte, partes] = (process.env.HN_PARTE ?? "1/1").split("/").map(Number);
const previstas = process.env.HN_SO?.split(",") ?? Object.keys(CASOS).filter((_, i) => i % partes === parte - 1);

const aqui = path.dirname(fileURLToPath(import.meta.url));
const CAPTURAS = path.join(aqui, "capturas", "ferramentas");
const PORTA = 4446;
mkdirSync(CAPTURAS, { recursive: true });
process.env.HN_TESTE_FOTO = gerarAmostra(path.join(aqui, "ensaio.png"));

const TECLAS = { Control: "\uE009", Shift: "\uE008", Alt: "\uE00A", Enter: "\uE007", Tab: "\uE004", Escape: "\uE00C", Delete: "\uE017", Backspace: "\uE003", ArrowLeft: "\uE012", ArrowUp: "\uE013", ArrowRight: "\uE014", ArrowDown: "\uE015" };
const daTecla = (t) => { if (!TECLAS[t] && [...t].length !== 1) throw new Error(`falta a tecla «${t}» em TECLAS`); return TECLAS[t] ?? t; };
/** O rato e o teclado ficam como estão de um pedido para o outro: é o que deixa ver a imagem a meio de um gesto. */
function maoDoWebdriver(browser) {
  let onde = [0, 0];
  const rato = (actions) => browser.performActions([{ type: "pointer", id: "rato", parameters: { pointerType: "mouse" }, actions }]);
  const teclado = (actions) => browser.performActions([{ type: "key", id: "teclado", actions }]);
  return {
    js: (f, ...a) => browser.execute(f, ...a),
    ir: async (x, y, passos = 1) => {
      const [x0, y0] = onde;
      onde = [x, y];
      await rato(Array.from({ length: passos }, (_, i) => ({ type: "pointerMove", duration: passos > 1 ? 12 : 0, origin: "viewport", x: Math.round(x0 + ((x - x0) * (i + 1)) / passos), y: Math.round(y0 + ((y - y0) * (i + 1)) / passos) })));
    },
    baixar: () => rato([{ type: "pointerDown", button: 0 }]),
    largar: () => rato([{ type: "pointerUp", button: 0 }]),
    carregar: (t) => teclado([{ type: "keyDown", value: daTecla(t) }]),
    soltar: (t) => teclado([{ type: "keyUp", value: daTecla(t) }]),
    escrever: (t) => teclado([...t].flatMap((value) => [{ type: "keyDown", value }, { type: "keyUp", value }])),
    pausa: (ms) => browser.pause(ms),
    captura: (f) => browser.saveScreenshot(f),
  };
}
const esperarPorta = async (fim = Date.now() + 30_000) => {
  while (!(await new Promise((ok) => { const s = net.connect(PORTA, "127.0.0.1"); s.once("connect", () => (s.end(), ok(true))); s.once("error", () => ok(false)); }))) {
    if (Date.now() > fim) throw new Error("o tauri-driver não abriu a porta");
    await new Promise((r) => setTimeout(r, 250));
  }
};

const args = ["--port", String(PORTA), "--native-port", String(PORTA + 1)];
if (process.env.MSEDGEDRIVER) args.push("--native-driver", process.env.MSEDGEDRIVER);
const driver = spawn(process.env.TAURI_DRIVER ?? "tauri-driver", args, { stdio: ["ignore", "inherit", "inherit"] });
let browser;
let linhas = [];
let quebrou = null;
/** A cada ensaio: se o tempo acabar a meio, fica o que já se sabe. */
const guardar = () => writeFileSync(path.join(CAPTURAS, "..", "ferramentas.json"), JSON.stringify(linhas, null, 1));
try {
  await esperarPorta();
  browser = await remote({ hostname: "127.0.0.1", port: PORTA, logLevel: "warn", connectionRetryTimeout: 120_000, capabilities: { "wdio:enforceWebDriverClassic": true, "tauri:options": { application: process.env.HN_APP } } });
  await browser.setWindowSize(1440, 940).catch(() => undefined);
  await browser.waitUntil(() => browser.execute(() => Boolean(window.__hnTeste)), { timeout: 30_000, timeoutMsg: "a app não arrancou" });
  await browser.execute(() => (window.__hnErros ?? []).splice(0));
  await ensaiarFerramentas(maoDoWebdriver(browser), {
    casos: CASOS, capturas: CAPTURAS, so: previstas, erros: () => browser.execute(() => (window.__hnErros ?? []).splice(0)),
    dizer: (l) => { linhas.push(l); guardar(); console.log(`${l.falhas.length ? "✗" : "✓"} ${l.ferramenta} (${Math.round(l.ms / 100) / 10} s)${l.nota ? ` ${l.nota}` : ""}${l.falhas.map((x) => `\n    ${x}`).join("")}`); },
  });
} catch (e) {
  quebrou = e.message;
  console.error(e);
} finally {
  await browser?.deleteSession().catch(() => undefined);
  driver.kill();
}
const porCorrer = previstas.filter((f) => !linhas.some((l) => l.ferramenta === f));
const mal = linhas.filter((l) => l.falhas.length);
const texto = `# A Foto, ferramenta a ferramenta (Windows)\n\n${linhas.length - mal.length} passaram, ${mal.length} falharam, ${porCorrer.length} não corridas, em ${previstas.length}.${quebrou ? ` A sessão parou: ${quebrou}` : ""}\n\n| Ferramenta | Gesto | Opções e teclas | Desfazer e refazer | Gravar e reabrir | O que falhou |\n|---|---|---|---|---|---|\n${linhas.map((l) => `| ${l.ferramenta} | ${l.gesto} | ${l.opcoes} | ${l.desfazer} | ${l.gravar} | ${l.falhas.join("; ").replaceAll("|", "/")} |`).join("\n")}\n${porCorrer.map((f) => `| ${f} | não corrida | | | | |`).join("\n")}\n`;
writeFileSync(path.join(CAPTURAS, "..", "ferramentas.md"), texto);
guardar();
if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, texto, { flag: "a" });
process.exit(mal.length || porCorrer.length || quebrou ? 1 : 0);
