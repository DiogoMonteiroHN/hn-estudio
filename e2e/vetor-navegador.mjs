// O Vetor num navegador, com o motor verdadeiro atrás e sem o Tauri: para provar as ferramentas com o rato sem esperar por um
// instalador. O que conta é a prova em Windows (vetor.mjs), com o mesmo guião (vetor-ferramentas.mjs).
//
//   HN_MOTOR="/caminho/hn-vetor" HN_PASTA=/pasta/dos/trabalhos node e2e/vetor-navegador.mjs [ferramenta… | comandos | efeitos | opcoes | paineis | ficheiros | mao [0/4]]
//
// HN_MOTOR pode ser um comando com argumentos (uma caixa isolada): o motor é código de terceiros.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { testarComandos } from "./vetor-comandos.mjs";
import { testarFerramentas } from "./vetor-ferramentas.mjs";

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PASTA = process.env.HN_PASTA;
const CAPTURAS = process.env.HN_CAPTURAS ?? path.join(raiz, "e2e/capturas");
mkdirSync(PASTA, { recursive: true });
mkdirSync(CAPTURAS, { recursive: true });

/** O mesmo que src-tauri/src/motores/processo.rs: vai uma linha, vêm 8 bytes de medidas, o JSON e os dados. */
class Motor {
  n = 0;
  filho = null;
  resto = Buffer.alloc(0);
  espera = [];
  lancar() {
    const [prog, ...args] = process.env.HN_MOTOR.split(" ");
    this.resto = Buffer.alloc(0);
    const f = (this.filho = spawn(prog, args, { stdio: ["pipe", "pipe", "inherit"] }));
    f.stdout.on("data", (b) => { this.resto = Buffer.concat([this.resto, b]); this.ver(); });
    f.on("exit", () => { if (this.filho === f) this.filho = null; for (const e of this.espera.splice(0)) e.nao({ codigo: "motor_parou", detalhe: "" }); });
  }
  ver() {
    while (this.resto.length >= 8) {
      const [c, d] = [this.resto.readUInt32LE(0), this.resto.readUInt32LE(4)];
      if (this.resto.length < 8 + c + d) return;
      const v = JSON.parse(this.resto.subarray(8, 8 + c).toString());
      const dados = this.resto.subarray(8 + c, 8 + c + d);
      this.resto = this.resto.subarray(8 + c + d);
      const e = this.espera.shift();
      if (v.erro) e.nao(v.erro);
      else { this.ver_nomes(v.ok); e.sim({ v: v.ok, dados }); }
    }
  }
  /** Os nomes dos passos, como o motor os diz: para ver quais ainda chegam ao ecrã em inglês. */
  passos = new Set();
  ver_nomes(v) {
    for (const x of [v, v?.estado, v?.resultado]) for (const h of x?.documento?.history ?? []) this.passos.add(h);
  }
  pedir(pedido) {
    if (!this.filho) {
      if (!["novo", "abrir"].includes(pedido.pedido)) return Promise.reject({ codigo: "motor_parou", detalhe: "" });
      this.lancar();
    }
    return new Promise((sim, nao) => { this.espera.push({ sim, nao }); this.filho.stdin.write(JSON.stringify({ ...pedido, n: this.n++ }) + "\n"); });
  }
}
const motor = new Motor();
const junto = ({ v, dados }) => { const j = Buffer.from(JSON.stringify(v)); const n = Buffer.alloc(4); n.writeUInt32LE(j.length); return Buffer.concat([n, j, dados]); };
const doLado = (c) => c.replace(/\.hnvetor$/, ".json");
const gravar = (c, dados) => { writeFileSync(doLado(c) + "~", JSON.stringify(dados)); renameSync(doLado(c) + "~", doLado(c)); };
const trabalho = (c) => ({ caminho: c, mexido_ms: statSync(c).mtimeMs, dados: existsSync(doLado(c)) ? JSON.parse(readFileSync(doLado(c), "utf8")) : null });
let aSeguir = null;
const COMANDOS = {
  janela_de_abrir: () => aSeguir,
  vetor_pedir: async ({ pedido }) => junto(await motor.pedir(pedido)),
  vetor_parar: () => void motor.filho?.kill(),
  vetor_trabalhos: () => readdirSync(PASTA).filter((f) => f.endsWith(".hnvetor")).map((f) => trabalho(path.join(PASTA, f))).sort((a, b) => b.mexido_ms - a.mexido_ms),
  vetor_criar: async ({ titulo, dados }) => {
    let c, i = 1;
    do c = path.join(PASTA, `${titulo.replace(/[^\p{L}\p{N} -]/gu, "")}${i > 1 ? ` ${i}` : ""}.hnvetor`); while (existsSync(c) && ++i);
    await motor.pedir({ pedido: "guardar", caminho: c });
    gravar(c, dados);
    return trabalho(c);
  },
  vetor_guardar: async ({ caminho, dados }) => { const { v } = await motor.pedir({ pedido: "guardar", caminho }); gravar(caminho, dados); return v; },
  vetor_anotar: ({ caminho, dados }) => gravar(caminho, dados),
  vetor_bytes: async ({ extensao, bytes, pedido }) => {
    const c = path.join(PASTA, `.colado.${extensao}`);
    writeFileSync(c, Buffer.from(bytes));
    try { return junto(await motor.pedir({ ...pedido, caminho: c })); } finally { unlinkSync(c); }
  },
  // Um Hub de faz-de-conta, com nomes inventados: aqui nunca se fala com o verdadeiro.
  hub_retomar_sessao: () => ({ utilizador_id: "1", email: "ensaio@exemplo.pt", nome: "Ensaio", idioma: null }),
  hub_fila: () => [],
  hub_marcas: () => [{ codigo: "um", nome: "Marca Um" }, { codigo: "dois", nome: "Marca Dois" }],
  hub_marca: ({ codigo }) => ({ codigo, nome: codigo === "um" ? "Marca Um" : "Marca Dois", sigla: null, cor_fundo: null, cor_letra: null, cores: [{ nome: "Azul", grupo: "principal", hex: "#1f55e0" }, { nome: "Verde", grupo: "secundaria", hex: "#2e9e5b" }], logotipos: [{ id: "l1", nome: "Logótipo de ensaio", uso: null, formato: "SVG" }] }),
  hub_marca_ficheiro: () => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60"><circle cx="30" cy="30" r="24" fill="#1f55e0"/><path d="M66 10h44v40H66z" fill="#2e9e5b"/></svg>'),
  hub_placas: () => [{ id: "p1", titulo: "Placa Ouro — Loja Exemplo", parceiro: "Loja Exemplo & Filhos", escalao: "Ouro 50K", ano: 2026, prazo: "2026-12-30", feito: false }],
  teste_ganchos: () => ({ importar: null, exportar: PASTA, musica: null, pasta: null, foto: null, vetor: null, vetor_colocar: process.env.HN_COLOCAR ?? null, envato: false }),
};
const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png" };
const servidor = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname.startsWith("/ponte/")) {
    let corpo = "";
    for await (const b of req) corpo += b;
    const f = COMANDOS[u.pathname.slice(7)];
    try {
      if (!f) throw `sem ${u.pathname.slice(7)} neste ensaio`;
      const r = await f(JSON.parse(corpo || "{}"));
      const cru = Buffer.isBuffer(r);
      res.writeHead(200, { "content-type": cru ? "application/octet-stream" : "application/json" }).end(cru ? r : JSON.stringify(r ?? null));
    } catch (e) {
      res.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify(e instanceof Error ? e.message : e));
    }
    return;
  }
  const f = path.join(raiz, "dist", path.normalize(u.pathname === "/" ? "index.html" : u.pathname));
  if (!existsSync(f)) return void res.writeHead(404).end();
  res.writeHead(200, { "content-type": TIPOS[path.extname(f)] ?? "application/octet-stream" }).end(readFileSync(f));
});
await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));

const { chromium } = (await import("node:module")).createRequire(import.meta.url)("playwright");
const navegador = await chromium.launch();
const pagina = await navegador.newPage({ viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
const consola = [];
pagina.on("pageerror", (e) => consola.push(String(e)));
await pagina.addInitScript(() => {
  let n = 0;
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => ++n,
    invoke: async (c, a) => {
      if (c === "plugin:dialog|open") c = "janela_de_abrir";
      if (c.startsWith("plugin:")) return c === "plugin:event|listen" ? ++n : null;
      const r = await fetch(`/ponte/${c}`, { method: "POST", body: JSON.stringify(a ?? {}) });
      if (!r.ok) throw await r.json();
      return r.headers.get("content-type") === "application/octet-stream" ? r.arrayBuffer() : r.json();
    },
  };
});
await pagina.goto(`http://127.0.0.1:${servidor.address().port}/`);
const m = pagina.mouse;
const condutor = {
  js: (f, ...a) => pagina.evaluate(`(${f})(...${JSON.stringify(a)})`),
  mover: (x, y) => m.move(x, y),
  baixo: () => m.down(),
  cima: () => m.up(),
  segurar: (k) => pagina.keyboard.down(k),
  largar: (k) => pagina.keyboard.up(k),
  tecla: (k) => pagina.keyboard.press(k),
  escrever: (t) => pagina.keyboard.type(t),
  tirar: (n) => pagina.screenshot({ path: path.join(CAPTURAS, n) }),
  recarregar: async () => { await pagina.reload(); await pagina.waitForFunction(() => Boolean(window.__hnTeste?.ir)); },
  /** O ficheiro que «Trazer um ficheiro» abre a seguir, em vez da janela do sistema. */
  aSeguir: (c) => { aSeguir = c; },
  pasta: PASTA,
  letraDoEnsaio: process.platform === "win32" ? null : "Liberation Sans",
  ler: (c) => readFileSync(c),
  escreverFicheiro: (c, x) => writeFileSync(c, x),
  erros: () => consola.splice(0),
};
const so = process.argv.slice(2);
const aoAcabar = (x) => console.log(`${x.ok ? "passou" : "FALHOU"}  ${x.id}${x.motivo ? `  ${x.motivo}` : ""}`);
// «comandos 0/4»: a primeira de quatro partes, para correr as quatro ao mesmo tempo.
const parte = (so[1]?.includes("/") ? so[1] : "0/1").split("/").map(Number);
const OUTRAS = ["comandos", "efeitos", "opcoes", "paineis", "ficheiros", "mao"];
const nomes = so.slice(1).filter((x) => !x.includes("/"));
const r = OUTRAS.includes(so[0]) ? await testarComandos(condutor, { so: so[0], parte, nomes, aoAcabar }) : await testarFerramentas(condutor, { so, aoAcabar });
console.log(`${r.filter((x) => x.ok).length} passaram, ${r.filter((x) => !x.ok).length} falharam`);
writeFileSync(path.join(CAPTURAS, `vetor-${OUTRAS.includes(so[0]) ? so[0] : "ferramentas"}.json`), JSON.stringify(r, null, 1));
writeFileSync(path.join(CAPTURAS, "passos.txt"), [...motor.passos].sort().join("\n"));
await navegador.close();
servidor.close();
motor.filho?.stdin.end();
process.exitCode = r.every((x) => x.ok) ? 0 : 1;
