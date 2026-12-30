// A Página em Windows, no editor instalado: as mesmas provas do pagina-navegador.mjs, com o rato e o teclado
// do WebDriver. À parte do testes.mjs, para uma falha de um não esconder o outro. Variáveis: as do testes.mjs.
//
//   node pagina.mjs [grupo…]   (os grupos estão no pagina-guiao.mjs; sem nada, tudo)
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { remote } from "webdriverio";
import { GRUPOS, png, testar } from "./pagina-guiao.mjs";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const CAPTURAS = path.join(aqui, "capturas", "pagina");
const APP = process.env.HN_APP ?? path.join(aqui, "..", "src-tauri", "target", "release", "hn-estudio.exe");
const PORTA = 4448;
mkdirSync(CAPTURAS, { recursive: true });

const pedidos = process.argv.slice(2);
const estranho = pedidos.find((x) => !GRUPOS.includes(x));
if (estranho) throw new Error(`não há o grupo «${estranho}»: ${GRUPOS.join(", ")}`);

// O que se exporta nas provas vai para aqui, sem abrir a janela do Windows. A app herda-o do tauri-driver.
const PASTA = mkdtempSync(path.join(tmpdir(), "hn-pagina-provas-"));
process.env.HN_TESTE_EXPORTAR = PASTA;
process.env.HN_TESTE_PAGINA_COLOCAR = path.join(mkdtempSync(path.join(tmpdir(), "hn-pagina-imagem-")), "do-disco.png");
writeFileSync(process.env.HN_TESTE_PAGINA_COLOCAR, png(50, 50));

const args = ["--port", String(PORTA), "--native-port", String(PORTA + 1)];
if (process.env.MSEDGEDRIVER) args.push("--native-driver", process.env.MSEDGEDRIVER);
const driver = spawn(process.env.TAURI_DRIVER ?? "tauri-driver", args, { stdio: ["ignore", "inherit", "inherit"] });
const esperarPorta = async (fim = Date.now() + 30_000) => {
  for (;;) {
    if (await new Promise((ok) => { const s = net.connect(PORTA, "127.0.0.1"); s.once("connect", () => (s.end(), ok(true))); s.once("error", () => ok(false)); })) return;
    if (Date.now() > fim) throw new Error("o tauri-driver não abriu");
    await new Promise((ok) => setTimeout(ok, 250));
  }
};

// Os nomes das teclas do WebDriver.
const TECLAS = { Shift: "\uE008", Control: "\uE009", Alt: "\uE00A", Enter: "\uE007", Escape: "\uE00C", Delete: "\uE017", Backspace: "\uE003", ArrowLeft: "\uE012", ArrowUp: "\uE013", ArrowRight: "\uE014", ArrowDown: "\uE015", Tab: "\uE004", Home: "\uE011", End: "\uE010", " ": " " };
const tecla = (k) => TECLAS[k] ?? k;
const area = (s, env = {}) => execFileSync("powershell", ["-NoProfile", "-Command", `[Console]::OutputEncoding = [Text.Encoding]::UTF8; ${s}`], { encoding: "utf8", env: { ...process.env, ...env } });
let browser;
const feitas = {};
try {
  await esperarPorta();
  browser = await remote({
    hostname: "127.0.0.1", port: PORTA, logLevel: "warn", connectionRetryTimeout: 120_000,
    capabilities: { "wdio:enforceWebDriverClassic": true, "tauri:options": { application: APP } },
  });
  await browser.setWindowSize(1440, 900).catch(() => undefined);
  await browser.waitUntil(() => browser.execute(() => Boolean(window.__hnTeste)), { timeout: 30_000, timeoutMsg: "a app não arrancou" });
  const naApp = () => browser.waitUntil(() => browser.execute(() => Boolean(window.__hnTeste?.ir)), { timeout: 30_000, timeoutMsg: "a app não arrancou" });
  // Colar pelo menu lê a área de transferência, e o Windows perguntava se deixa.
  await browser.setPermissions({ name: "clipboard-read" }, "granted").catch((e) => console.warn(`permissão para colar: ${e.message}`));
  // Cada chamada é uma acção do WebDriver, sem largar o que está carregado (o rato e as teclas ficam como estavam).
  const actuar = (tipo, acoes, extra = {}) => browser.performActions([{ type: tipo, id: tipo === "pointer" ? "rato" : "teclado", ...extra, actions: acoes }]);
  const rato = (...a) => actuar("pointer", a, { parameters: { pointerType: "mouse" } });
  const teclado = (...a) => actuar("key", a);
  const condutor = {
    js: async (f, ...a) => {
      // O WebDriver clássico só espera por promessas no execute assíncrono, e um erro lá dentro perdia-se.
      const r = await browser.executeAsync(`const pronto = arguments[arguments.length - 1]; const a = arguments[0]; Promise.resolve().then(() => (${f})(...a)).then((v) => pronto({ v: v === undefined ? null : v }), (e) => pronto({ e: e && e.codigo ? e.codigo + ": " + e.detalhe : String(e) }));`, a);
      if (r.e !== undefined) throw new Error(r.e);
      return r.v;
    },
    mover: (x, y) => rato({ type: "pointerMove", duration: 0, origin: "viewport", x: Math.round(x), y: Math.round(y) }),
    baixo: () => rato({ type: "pointerDown", button: 0 }),
    cima: () => rato({ type: "pointerUp", button: 0 }),
    segurar: (k) => teclado({ type: "keyDown", value: tecla(k) }),
    largar: (k) => teclado({ type: "keyUp", value: tecla(k) }),
    tecla: (k) => {
      // Uma maiúscula, para o WebDriver, é a letra com o Shift: «Control+A» saía Ctrl+Shift+A, que é outro atalho.
      const v = k.split("+").filter(Boolean).map((x) => tecla(x.length === 1 ? x.toLowerCase() : x));
      return teclado(...v.map((value) => ({ type: "keyDown", value })), ...v.reverse().map((value) => ({ type: "keyUp", value })));
    },
    escrever: (t) => teclado(...[...t].flatMap((value) => [{ type: "keyDown", value }, { type: "keyUp", value }])),
    tirar: (n) => browser.saveScreenshot(path.join(CAPTURAS, n)),
    recarregar: async () => { await browser.refresh(); await naApp(); },
    pasta: PASTA.replaceAll("\\", "/"),
    hub: false,
    // Outro programa, a sério: o PowerShell põe na área de transferência do Windows e lê de lá.
    porNaArea: (t) => void area("Set-Clipboard -Value $env:HN_TEXTO", { HN_TEXTO: t }),
    lerDaArea: () => area("Get-Clipboard -Raw"),
    ler: (x) => readFileSync(x),
    escreverFicheiro: (x, y) => writeFileSync(x, y),
    erros: () => browser.execute(() => (window.__hnErros ?? []).splice(0)),
  };
  const aoAcabar = (x) => console.log(`${x.ok ? "✓" : "✗"} ${x.id}${x.motivo ? ` — ${x.motivo}` : ""}`);
  for (const g of GRUPOS.filter((x) => !pedidos.length || pedidos.includes(x))) {
    console.log(`── ${g}`);
    // Um grupo que rebente não leva os seguintes, mas conta como falhado.
    feitas[g] = await testar(condutor, { so: [g], aoAcabar }).catch((e) => [{ id: g, ok: false, motivo: e.message }]);
    writeFileSync(path.join(CAPTURAS, `pagina-${g}.json`), JSON.stringify(feitas[g], null, 1));
  }
  for (const [g, v] of Object.entries(feitas)) console.log(`Página, ${g}: ${v.filter((x) => x.ok).length} de ${v.length} passaram`);
} catch (e) {
  console.error(`✗ ${e.message}`);
} finally {
  await browser?.deleteSession().catch(() => undefined);
  driver.kill();
}
const todos = Object.values(feitas);
process.exit(todos.length === GRUPOS.filter((x) => !pedidos.length || pedidos.includes(x)).length && todos.every((v) => v.length && v.every((x) => x.ok)) ? 0 : 1);
