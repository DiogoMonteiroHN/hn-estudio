// A bancada da Foto: o ecrã verdadeiro, num Chromium, ligado ao motor verdadeiro, sem o Tauri. Serve para experimentar uma
// ferramenta com o rato em segundos, fora do Windows. Faz as vezes de `src-tauri/src/foto`; o resto do editor não existe aqui.
//
//   HN_FOTO="caminho do hn-foto" HN_PASTA="pasta de ensaio" node e2e/foto-bancada.mjs [--so nome] [--capturas pasta]
//
// `HN_FOTO` pode ser um comando com argumentos separados por espaços (para o correr dentro de uma caixa isolada).
// Precisa do Playwright instalado na máquina; não entra nas dependências do projecto.
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/** O motor: um pedido de cada vez, com o protocolo de `motor-foto/src/main.rs`. */
export class Motor {
  #filho = null; #resto = Buffer.alloc(0); #espera = []; #n = 0;
  constructor(comando, fontes) { this.comando = comando; this.fontes = fontes; }
  #lancar() {
    const [c, ...a] = this.comando;
    const f = spawn(c, [...a, ...(this.fontes ? ["--fontes", this.fontes] : [])], { stdio: ["pipe", "pipe", "inherit"], env: process.platform === "win32" ? { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, LOCALAPPDATA: process.env.LOCALAPPDATA } : { PATH: process.env.PATH, HOME: "/tmp" } });
    this.#resto = Buffer.alloc(0);
    f.stdout.on("data", (d) => { this.#resto = this.#resto.length ? Buffer.concat([this.#resto, d]) : d; this.#ler(); });
    f.on("exit", () => { if (this.#filho === f) this.#filho = null; for (const e of this.#espera.splice(0)) e.falha({ codigo: "motor_parou", detalhe: "" }); });
    this.#filho = f;
  }
  #ler() {
    while (this.#resto.length >= 8) {
      const [c, d] = [this.#resto.readUInt32LE(0), this.#resto.readUInt32LE(4)];
      if (this.#resto.length < 8 + c + d) return;
      const v = JSON.parse(this.#resto.toString("utf8", 8, 8 + c));
      const dados = Buffer.from(this.#resto.subarray(8 + c, 8 + c + d));
      this.#resto = this.#resto.subarray(8 + c + d);
      const e = this.#espera.shift();
      if (v.erro) e?.falha(v.erro);
      else e?.bem([v.ok, dados]);
    }
  }
  pedir(p) {
    if (!this.#filho) {
      if (!["novo", "abrir", "fontes", "fechar"].includes(p.pedido)) return Promise.reject({ codigo: "motor_parou", detalhe: "" });
      this.#lancar();
    }
    return new Promise((bem, falha) => { this.#espera.push({ bem, falha }); this.#filho.stdin.write(`${JSON.stringify({ ...p, n: ++this.#n })}\n`); });
  }
  parar() { this.#filho?.kill("SIGKILL"); }
}

/** Os comandos de `src-tauri/src/foto/mod.rs`, à mão. */
function ponte(motor, pasta) {
  const dadosDe = (c) => c.replace(/\.hnfoto$/, ".json");
  const escrever = (f, d) => { writeFileSync(f, d); chmodSync(f, 0o666); };
  const livre = (titulo, ext) => {
    const base = titulo.replace(/[\\/:*?"<>|]/g, " ").trim() || "Foto";
    for (let n = 1; ; n++) { const c = path.join(pasta, n > 1 ? `${base} (${n}).${ext}` : `${base}.${ext}`); if (!existsSync(c)) return c; }
  };
  const ler = (caminho) => ({ caminho, mexido_ms: statSync(caminho).mtimeMs, dados: existsSync(dadosDe(caminho)) ? JSON.parse(readFileSync(dadosDe(caminho), "utf8")) : null });
  const ganchos = { importar: null, exportar: pasta, musica: null, foto: null };
  return {
    ganchos,
    comandos: {
      foto_pedir: async ({ pedido }) => (await motor.pedir(pedido))[0],
      foto_pixeis: async ({ pedido }) => {
        const [v, d] = await motor.pedir(pedido);
        const c = Buffer.alloc(8);
        c.writeUInt32LE(v.largura, 0);
        c.writeUInt32LE(v.altura, 4);
        return Buffer.concat([c, d]);
      },
      foto_parar: () => motor.parar(),
      foto_trabalhos: () => readdirSync(pasta).filter((f) => f.endsWith(".hnfoto")).map((f) => ler(path.join(pasta, f))).sort((a, b) => b.mexido_ms - a.mexido_ms),
      foto_criar: async ({ titulo, dados }) => {
        const caminho = livre(titulo, "hnfoto");
        await motor.pedir({ pedido: "guardar", caminho });
        escrever(dadosDe(caminho), JSON.stringify(dados));
        return ler(caminho);
      },
      foto_guardar: async ({ caminho, dados }) => {
        const [v] = await motor.pedir({ pedido: "guardar", caminho });
        escrever(dadosDe(caminho), JSON.stringify(dados));
        return v;
      },
      foto_anotar: ({ caminho, dados }) => escrever(dadosDe(caminho), JSON.stringify(dados)),
      foto_colocar_bytes: async ({ extensao, bytes, pedido }) => {
        const f = path.join(pasta, `colada-${Date.now()}.${extensao}`);
        escrever(f, Buffer.from(bytes));
        try { return (await motor.pedir({ ...pedido, pedido: "colocar", caminho: f }))[0]; } finally { rmSync(f); }
      },
      foto_para_entregar: ({ titulo, extensao }) => livre(titulo, extensao),
      teste_ganchos: () => ganchos,
      hub_retomar_sessao: () => null,
    },
  };
}

export async function abrirBancada({ comando, pasta, largura = 1440, altura = 900 }) {
  const { chromium } = createRequire(import.meta.url)("playwright");
  const { createServer } = await import("vite");
  mkdirSync(pasta, { recursive: true });
  const fontes = [path.join(raiz, "src-tauri/recursos/legendas"), path.join(raiz, "src-tauri/legendas")].find(existsSync) ?? null;
  const motor = new Motor(comando, process.env.HN_FONTES ?? fontes);
  const { ganchos, comandos } = ponte(motor, pasta);
  const semResposta = new Set();
  const servidor = await createServer({
    root: raiz, logLevel: "error", server: { port: Number(process.env.HN_PORTO ?? 1431), strictPort: false },
    plugins: [{
      name: "motor-da-foto",
      configureServer(s) {
        s.middlewares.use("/__motor/", (req, res) => {
          const nome = req.url.slice(1);
          const partes = [];
          req.on("data", (d) => partes.push(d));
          req.on("end", async () => {
            const f = comandos[nome];
            const dizer = (estado, v) => { res.statusCode = estado; if (Buffer.isBuffer(v)) { res.setHeader("content-type", "application/octet-stream"); res.end(v); } else { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(v ?? null)); } };
            if (!f) { semResposta.add(nome); return dizer(501, "sem este comando na bancada"); }
            try { dizer(200, await f(JSON.parse(Buffer.concat(partes).toString() || "{}"))); }
            catch (e) { res.setHeader("x-recusado", "1"); dizer(200, e?.codigo ? e : { codigo: "outro", detalhe: String(e) }); }
          });
        });
      },
    }],
  });
  await servidor.listen();
  const endereco = servidor.resolvedUrls.local[0];
  const browser = await chromium.launch();
  const pagina = await browser.newPage({ viewport: { width: largura, height: altura + 1 } });
  await pagina.addInitScript(() => {
    let n = 0;
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
      transformCallback: () => ++n, unregisterCallback() {}, convertFileSrc: (x) => x,
      async invoke(comando, args) {
        if (comando.startsWith("plugin:")) return null;
        const r = await fetch(`/__motor/${comando}`, { method: "POST", body: JSON.stringify(args ?? {}) });
        if (r.headers.get("content-type")?.includes("octet-stream")) return r.arrayBuffer();
        const v = await r.json();
        if (!r.ok || r.headers.get("x-recusado")) throw v; // uma recusa do motor não é uma falha da rede
        return v;
      },
    };
  });
  await pagina.goto(endereco);
  await pagina.waitForFunction(() => window.__hnTeste);
  return {
    pagina, ganchos, motor, semResposta,
    fechar: async () => { await browser.close(); await servidor.close(); motor.parar(); },
    /** A mesma mão que `foto-windows.mjs` dá no Windows. */
    mao: {
      js: (f, ...a) => pagina.evaluate(({ f, a }) => (0, eval)(`(${f})`)(...a), { f: f.toString(), a }),
      ir: (x, y, passos = 1) => pagina.mouse.move(x, y, { steps: passos }),
      baixar: (botao = "left") => pagina.mouse.down({ button: botao }),
      largar: (botao = "left") => pagina.mouse.up({ button: botao }),
      carregar: (t) => pagina.keyboard.down(t),
      soltar: (t) => pagina.keyboard.up(t),
      escrever: (t) => pagina.keyboard.type(t),
      pausa: (ms) => pagina.waitForTimeout(ms),
      captura: (f) => pagina.screenshot({ path: f }),
    },
  };
}

// Pela linha de comandos: corre os casos de foto-ferramentas.mjs e escreve o que passou.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { CASOS, ensaiarFerramentas, gerarAmostra } = await import("./foto-ferramentas.mjs");
  const { DOS_MENUS } = await import("./foto-menus.mjs");
  const { DOS_PAINEIS } = await import("./foto-paineis.mjs");
  const { DO_USO } = await import("./foto-uso.mjs");
  const valor = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
  const pasta = process.env.HN_PASTA;
  const capturas = valor("--capturas") ?? pasta;
  mkdirSync(capturas, { recursive: true });
  const b = await abrirBancada({ comando: (process.env.HN_FOTO ?? "hn-foto").split(" "), pasta });
  b.ganchos.foto = gerarAmostra(path.join(pasta, "ensaio.png"));
  chmodSync(b.ganchos.foto, 0o666);
  const daConsola = [];
  b.pagina.on("console", (m) => m.type() === "error" && daConsola.push(m.text()));
  b.pagina.on("pageerror", (e) => daConsola.push(String(e.stack ?? e).split("\n").slice(0, 4).join(" ")));
  await b.pagina.waitForTimeout(500);
  const linhas = await ensaiarFerramentas(b.mao, {
    casos: { ...CASOS, ...DOS_MENUS, ...DOS_PAINEIS, ...DO_USO },
    capturas, so: valor("--so")?.split(",") ?? null, erros: async () => daConsola.splice(0),
    dizer: (l) => console.log(`${l.falhas.length ? "FALHOU" : "passou"} ${l.ferramenta} (${l.ms} ms)${l.nota ? ` ${l.nota}` : ""}${l.falhas.map((x) => `\n    ${x}`).join("")}`),
  });
  console.log(`${linhas.filter((l) => !l.falhas.length).length} de ${linhas.length} sem falhas`);
  if (b.semResposta.size) console.log(`sem resposta na bancada: ${[...b.semResposta].join(", ")}`);
  await b.fechar();
  process.exit(linhas.some((l) => l.falhas.length) ? 1 : 0);
}
