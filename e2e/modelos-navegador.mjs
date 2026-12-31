// O módulo Modelos num navegador, sem o Tauri e com os motores verdadeiros da Foto e do Vetor atrás: cada função usada com o
// rato ou o teclado, e o resultado conferido nos ficheiros. O Hub é inventado: aqui nunca se fala com o verdadeiro. A parte
// Rust tem os seus testes (src-tauri/src/modelos e src-tauri/src/hub/modelos/testes.rs).
//
//   npm run build && HN_FOTO=/caminho/hn-foto HN_VETOR=/caminho/hn-vetor node e2e/modelos-navegador.mjs [parte do nome de um ensaio]
//   (sem HN_VETOR saltam-se os do Vetor, e diz-se; HN_CAPTURAS: onde ficam as capturas; HN_AXE: caminho do axe.min.js, opcional)
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, crc32 } from "node:zlib";

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const CAPTURAS = process.env.HN_CAPTURAS ?? path.join(raiz, "e2e/capturas");
mkdirSync(CAPTURAS, { recursive: true });
const { chromium } = createRequire(import.meta.url)("playwright");

// As letras que vêm com o editor.
const LETRAS = path.join(raiz, "src-tauri/recursos/legendas");
/** O mesmo que src-tauri/src/motores/processo.rs: vai uma linha, vêm 8 bytes de medidas, o JSON e os dados. */
class Motor {
  constructor(programa) { this.programa = programa; this.filho = null; this.espera = []; this.resto = Buffer.alloc(0); this.n = 0; }
  lancar() {
    this.resto = Buffer.alloc(0);
    const f = (this.filho = spawn(this.programa, ["--fontes", LETRAS], { stdio: ["pipe", "pipe", "ignore"] }));
    f.stdout.on("data", (b) => { this.resto = Buffer.concat([this.resto, b]); this.ver(); });
    f.on("exit", () => { if (this.filho === f) { this.filho = null; for (const e of this.espera.splice(0)) e.nao({ codigo: "motor_parou", detalhe: "" }); } });
  }
  ver() {
    while (this.resto.length >= 8) {
      const [c, d] = [this.resto.readUInt32LE(0), this.resto.readUInt32LE(4)];
      if (this.resto.length < 8 + c + d) return;
      const v = JSON.parse(this.resto.subarray(8, 8 + c).toString());
      const dados = Buffer.from(this.resto.subarray(8 + c, 8 + c + d));
      this.resto = this.resto.subarray(8 + c + d);
      const e = this.espera.shift();
      if (v.erro) e.nao(v.erro); else e.sim({ v: v.ok, dados });
    }
  }
  pedir(pedido) {
    if (!this.filho) {
      if (!["novo", "abrir"].includes(pedido.pedido)) return Promise.reject({ codigo: "motor_parou", detalhe: "" });
      this.lancar();
    }
    return new Promise((sim, nao) => { this.espera.push({ sim, nao }); this.filho.stdin.write(`${JSON.stringify({ ...pedido, n: ++this.n })}\n`); });
  }
  parar() { this.filho?.kill(); this.filho = null; for (const e of this.espera.splice(0)) e.nao({ codigo: "motor_parou", detalhe: "" }); }
}

/** Um PNG de uma cor, para trocar por outro. */
/** `opaco(x)`: as colunas que se vêem; as outras são transparentes. */
function png(largura, altura, [r, g, b], opaco) {
  const linha = Buffer.concat([Buffer.from([0]), Buffer.concat(Array.from({ length: largura }, (_, x) => Buffer.from(opaco ? [r, g, b, opaco(x) ? 255 : 0] : [r, g, b])))]);
  const bloco = (nome, dados) => { const c = Buffer.concat([Buffer.from(nome), dados]); const t = Buffer.alloc(4), s = Buffer.alloc(4); t.writeUInt32BE(dados.length); s.writeUInt32BE(crc32(c) >>> 0); return Buffer.concat([t, c, s]); };
  const h = Buffer.alloc(13); h.writeUInt32BE(largura, 0); h.writeUInt32BE(altura, 4); h[8] = 8; h[9] = opaco ? 6 : 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloco("IHDR", h), bloco("IDAT", deflateSync(Buffer.concat(Array.from({ length: altura }, () => linha)))), bloco("IEND", Buffer.alloc(0))]);
}

/** Os pedidos que o programa deixa passar: os mesmos, para não passar aqui o que lá se recusa. */
const PEDIDOS = JSON.parse(readFileSync(new URL("../src-tauri/src/modelos/mod.rs", import.meta.url), "utf8").match(/const PEDIDOS: &\[&str\] = &(\[[^\]]+\])/)[1]);
const EXT = { foto: "hnfoto", vetor: "hnvetor" };
const doLado = (c) => c.replace(/\.[^.]+$/, ".json");
/** Um computador inteiro a fingir: pastas suas, motores seus e um Hub inventado. */
function computador() {
  const pasta = mkdtempSync(path.join(tmpdir(), "hn-modelos-"));
  for (const p of ["Foto", "Vetor", "Modelos/Equipa", "Modelos/Anteriores", "Saida"]) mkdirSync(path.join(pasta, p), { recursive: true });
  const motores = { foto: new Motor(process.env.HN_FOTO), vetor: new Motor(process.env.HN_VETOR), daFoto: new Motor(process.env.HN_FOTO), doVetor: new Motor(process.env.HN_VETOR) };
  const pastaDe = (f) => path.join(pasta, f === "foto" ? "Foto" : "Vetor");
  const ler = (c) => ({ caminho: c, mexido_ms: statSync(c).mtimeMs, dados: existsSync(doLado(c)) ? JSON.parse(readFileSync(doLado(c), "utf8")) : null });
  const escrever = (c, dados) => { writeFileSync(`${doLado(c)}~`, JSON.stringify(dados)); renameSync(`${doLado(c)}~`, doLado(c)); };
  const listar = (p, exts) => readdirSync(p).filter((f) => exts.some((e) => f.endsWith(`.${e}`))).map((f) => ler(path.join(p, f))).sort((a, b) => b.mexido_ms - a.mexido_ms);
  const livre = (p, nome, ext) => { for (let n = 1; ; n++) { const c = path.join(p, `${nome}${n > 1 ? ` (${n})` : ""}`); if (!["hnfoto", "hnvetor", "json"].some((e) => existsSync(`${c}.${e}`))) return `${c}.${ext}`; } };
  const copiar = (de, para, dados) => { copyFileSync(de, para); escrever(para, dados); return ler(para); };
  const comPixeis = async (m, pedido) => { const { v, dados } = await m.pedir(pedido); const h = Buffer.alloc(8); h.writeUInt32LE(v.largura, 0); h.writeUInt32LE(v.altura, 4); return Buffer.concat([h, dados]); };
  const junto = ({ v, dados }) => { const j = Buffer.from(JSON.stringify(v)); const n = Buffer.alloc(4); n.writeUInt32LE(j.length); return Buffer.concat([n, j, dados]); };
  const modelos = path.join(pasta, "Modelos");
  const quem = { utilizador_id: "1", email: "ensaio@exemplo.pt", nome: "Pessoa de Ensaio", idioma: null };
  const falso = { quem, equipa: [], pode: { partilhar: true, retirar: true }, erroDaEquipa: null, erroDaPartilha: null, partilhados: [], fila: [], foto: path.join(pasta, "nova.png"), exportar: path.join(pasta, "Saida"), pedidos: [] };
  writeFileSync(falso.foto, png(400, 300, [230, 15, 125]));
  const editor = (n, m, ferramenta) => ({
    [`${n}_trabalhos`]: () => listar(pastaDe(ferramenta), [EXT[ferramenta]]),
    [`${n}_criar`]: async ({ titulo, dados }) => { const c = livre(pastaDe(ferramenta), titulo, EXT[ferramenta]); await m.pedir({ pedido: "guardar", caminho: c }); escrever(c, dados); return ler(c); },
    [`${n}_guardar`]: async ({ caminho, dados }) => { const { v } = await m.pedir({ pedido: "guardar", caminho }); escrever(caminho, dados); return v; },
    [`${n}_anotar`]: ({ caminho, dados }) => escrever(caminho, dados),
    [`${n}_parar`]: () => m.parar(),
  });
  const COMANDOS = {
    ...editor("foto", motores.daFoto, "foto"), ...editor("vetor", motores.doVetor, "vetor"),
    foto_pedir: async ({ pedido }) => (await motores.daFoto.pedir(pedido)).v,
    foto_pixeis: ({ pedido }) => comPixeis(motores.daFoto, pedido),
    foto_partilhar: () => false,
    vetor_pedir: async ({ pedido }) => junto(await motores.doVetor.pedir(pedido)),
    modelos_pedir: async ({ ferramenta, pedido }) => { if (!PEDIDOS.includes(pedido.pedido)) throw { codigo: "pedido_invalido", detalhe: pedido.pedido }; falso.pedidos.push(pedido); return (await motores[ferramenta].pedir({ ...pedido, soLer: true })).v; },
    modelos_pixeis: ({ ferramenta, pedido }) => comPixeis(motores[ferramenta], pedido),
    modelos_ja_existem: ({ caminhos }) => caminhos.filter((c) => existsSync(c)),
    modelos_largar: () => { motores.foto.parar(); motores.vetor.parar(); },
    modelos_gravar: async ({ ferramenta, titulo, dados }) => { const c = livre(pastaDe(ferramenta), titulo, EXT[ferramenta]); await motores[ferramenta].pedir({ pedido: "guardar", caminho: c, soLer: true }); escrever(c, dados); return ler(c); },
    modelos_preparar: async ({ ferramenta, vez, caminho, dados }) => {
      const d = path.join(pastaDe(ferramenta), `.a-mudar-${vez}`), c = path.join(d, path.basename(caminho));
      mkdirSync(d, { recursive: true });
      await motores[ferramenta].pedir({ pedido: "guardar", caminho: c, soLer: true });
      escrever(c, dados);
    },
    modelos_trocar: ({ ferramenta, vez, trabalhos }) => {
      const d = path.join(pastaDe(ferramenta), `.a-mudar-${vez}`);
      if (trabalhos.some((t) => ler(t.caminho).mexido_ms !== t.mexido_ms || JSON.stringify(ler(t.caminho).dados) !== JSON.stringify(t.dados))) throw { codigo: "mudou_entretanto", detalhe: "" };
      for (const { caminho: c } of trabalhos) for (const x of [c, doLado(c)]) renameSync(path.join(d, path.basename(x)), x);
      rmSync(d, { recursive: true, force: true });
      return trabalhos.map((t) => ler(t.caminho));
    },
    modelos_lista: () => { if (falso.erroDosMeus) throw { codigo: "outro", detalhe: falso.erroDosMeus }; return listar(modelos, ["hnfoto", "hnvetor"]); },
    modelos_guardar: ({ ferramenta, trabalho, nome, dados }) => copiar(trabalho, livre(modelos, nome, EXT[ferramenta]), dados),
    modelos_nova_versao: ({ trabalho, modelo, dados }) => { const v = ler(modelo).dados; copiar(modelo, path.join(modelos, "Anteriores", `${path.parse(modelo).name} v${v.versao}${path.extname(modelo)}`), v); return copiar(trabalho, modelo, dados); },
    modelos_duplicar: ({ modelo, nome, dados }) => copiar(modelo, livre(modelos, nome, path.extname(modelo).slice(1)), dados),
    modelos_mudar_nome: ({ modelo, nome }) => { const para = livre(modelos, nome, path.extname(modelo).slice(1)); const d = { ...ler(modelo).dados, nome }; renameSync(modelo, para); unlinkSync(doLado(modelo)); escrever(para, d); return ler(para); },
    modelos_apagar: ({ modelo }) => { unlinkSync(modelo); unlinkSync(doLado(modelo)); },
    hub_retomar_sessao: () => falso.quem,
    hub_fila: () => falso.fila,
    hub_marcas: () => [{ codigo: "aurora", nome: "Aurora Inventada" }, { codigo: "bruma", nome: "Bruma Inventada" }],
    hub_marca: ({ codigo }) => ({ codigo, nome: codigo, sigla: null, cor_fundo: null, cor_letra: null, cores: [{ nome: "Azul", grupo: "principal", hex: "#1f55e0" }], logotipos: [] }),
    hub_modelos_pode: () => falso.pode,
    hub_modelos_guardados: () => (falso.ultima ?? []).filter((m) => m.modelo),
    hub_modelos_lista: () => { if (falso.erroDaEquipa) throw { codigo: falso.erroDaEquipa, detalhe: "" }; return falso.ultima = falso.equipa.map((m) => ({ ...m, modelo: existsSync(path.join(modelos, "Equipa", m.ficheiro)) ? ler(path.join(modelos, "Equipa", m.ficheiro)) : null })); },
    hub_modelos_partilhar: ({ modelo, uso }) => {
      if (falso.erroDaPartilha) throw { codigo: falso.erroDaPartilha, detalhe: "" };
      const m = ler(modelo);
      const ficheiro = `${path.parse(modelo).name}-${Date.now()}${path.extname(modelo)}`;
      falso.partilhados.push({ nome: m.dados.nome, uso });
      falso.partilhados.at(-1).novaDe = m.dados.equipa?.id ?? null;
      if (uso === null) uso = falso.equipa.find((x) => x.id === m.dados.equipa?.id)?.uso;
      if (m.dados.equipa) falso.equipa = falso.equipa.filter((x) => x.id !== m.dados.equipa.id);
      falso.equipa.push({ id: `h${falso.partilhados.length}`, marca: m.dados.marca, nome: m.dados.nome, uso: uso || null, ficheiro, criado_em: new Date().toISOString(), por: falso.quem.nome });
      const { equipa: _, ...dados } = m.dados;
      const r = copiar(modelo, path.join(modelos, "Equipa", ficheiro), dados);
      unlinkSync(modelo); unlinkSync(doLado(modelo));
      return r;
    },
    hub_modelos_mudar_nome: ({ id, nome }) => { falso.equipa = falso.equipa.map((m) => (m.id === id ? { ...m, nome } : m)); },
    hub_modelos_retirar: ({ id }) => { falso.equipa = falso.equipa.filter((m) => m.id !== id); },
    teste_ganchos: () => ({ importar: null, exportar: falso.exportar, musica: null, pasta: null, foto: falso.foto, vetor: null, vetor_colocar: null, envato: false }),
  };
  return { pasta, modelos, falso, COMANDOS, motores, ler, escrever, pastaDe, listar, fechar: () => { for (const m of Object.values(motores)) m.parar(); rmSync(pasta, { recursive: true, force: true }); } };
}

// ── O servidor: a página e, por trás de cada pedido, o computador de quem pede ──
const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png" };
const computadores = new Map();
const servidor = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname.startsWith("/ponte/")) {
    let corpo = "";
    for await (const b of req) corpo += b;
    const [, , qual, c] = u.pathname.split("/");
    try {
      const f = computadores.get(qual).COMANDOS[c];
      if (!f) throw `sem ${c} neste ensaio`;
      const r = await f(JSON.parse(corpo || "{}"));
      res.writeHead(200, { "content-type": Buffer.isBuffer(r) ? "application/octet-stream" : "application/json" }).end(Buffer.isBuffer(r) ? r : JSON.stringify(r ?? null));
    } catch (e) {
      res.writeHead(299, { "content-type": "application/json" }).end(JSON.stringify(e instanceof Error ? { codigo: "outro", detalhe: e.message } : e));
    }
    return;
  }
  const f = path.join(raiz, "dist", path.normalize(u.pathname === "/" ? "index.html" : u.pathname));
  if (!existsSync(f)) return void res.writeHead(404).end();
  res.writeHead(200, { "content-type": TIPOS[path.extname(f)] ?? "application/octet-stream" }).end(readFileSync(f));
});
await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));
const ENDERECO = `http://127.0.0.1:${servidor.address().port}/`;
function aFingir(qual) {
  let n = 0;
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => ++n,
    invoke: async (c, a) => {
      if (c.startsWith("plugin:")) return c === "plugin:event|listen" ? ++n : null;
      const r = await fetch(`/ponte/${qual}/${c}`, { method: "POST", body: JSON.stringify(a ?? {}) });
      if (r.status === 299) throw await r.json();
      return r.headers.get("content-type") === "application/octet-stream" ? r.arrayBuffer() : r.json();
    },
  };
}

const navegador = await chromium.launch();
const testes = [];
const resultados = [];
const funcao = (nome, fazer, opcoes = {}) => testes.push({ nome, fazer, opcoes });
async function correr({ nome, fazer, opcoes }, i) {
  if (opcoes.vetor && !process.env.HN_VETOR) return resultados.push({ nome, saltado: true });
  const pc = computador();
  computadores.set(String(i), pc);
  const contexto = await navegador.newContext({ viewport: opcoes.ecra ?? { width: 1440, height: 900 } });
  const p = await contexto.newPage();
  p.setDefaultTimeout(20_000);
  const consola = [];
  p.on("pageerror", (e) => consola.push(String(e)));
  p.on("console", (m) => m.type() === "error" && consola.push(m.text()));
  await p.addInitScript(aFingir, String(i));
  try {
    await opcoes.antes?.(pc);
    await p.goto(ENDERECO);
    await p.getByRole("button", { name: "Modelos" }).first().click();
    await fazer(p, pc);
    assert.deepEqual(consola, [], "erros na consola");
    resultados.push({ nome, ok: true });
  } catch (e) {
    resultados.push({ nome, ok: false, motivo: String(e?.message ?? JSON.stringify(e)).split("\n").slice(0, 14).join("\n") + (consola.length ? `\nconsola: ${consola.join("\n")}` : "") });
    await p.screenshot({ path: path.join(CAPTURAS, `modelos-falhou-${i}.png`) }).catch(() => undefined);
  }
  await contexto.close();
  pc.fechar();
}

const ha = (p, texto) => p.getByText(texto, { exact: false }).first().waitFor();
const cartao = (p, nome) => p.locator(".modelos-cartao").filter({ hasText: nome }).first();
const botao = (p, nome) => p.getByRole("button", { name: nome, exact: true });
const janela = (p) => p.getByRole("dialog");
const guardado = async (p) => { await p.waitForTimeout(60); await p.getByRole("status").filter({ hasText: /^Guardado$/ }).waitFor({ timeout: 60_000 }); };
const jpeg = (c) => { const b = readFileSync(c); for (let i = 2; i < b.length;) { const m = b[i + 1]; if (m >= 0xc0 && m <= 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; i += 2 + b.readUInt16BE(i + 2); } };
const pngDe = (c) => { const b = readFileSync(c); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
async function comecar(p, modelo, medidas, nome) {
  await cartao(p, modelo).click();
  await botao(p, "Começar um trabalho").click();
  if (nome) await janela(p).getByLabel("Nome do trabalho").fill(nome);
  for (const m of ["Story", "Post", "Quadrado", "Deitad"]) {
    const c = janela(p).getByRole("checkbox", { name: new RegExp(m, "i") });
    await c.setChecked(medidas.includes(m));
  }
  await janela(p).getByRole("button", { name: "Começar um trabalho" }).click();
}
const TODAS = ["Story", "Post", "Quadrado", "Deitad"];
/** As camadas de um trabalho, lidas por um motor à parte. */
async function camadas(c) {
  const m = new Motor(process.env.HN_FOTO);
  try { const { v } = await m.pedir({ pedido: "abrir", caminho: c, nomeDaCamada: "x" }); return v.estado; } finally { m.parar(); }
}
async function trabalhoDaFoto(pc, nome = "Cartaz") {
  const m = new Motor(process.env.HN_FOTO);
  const f = (...passos) => m.pedir({ pedido: "fazer", passos: passos.map(([id, params]) => ({ id, params })) });
  await m.pedir({ pedido: "novo", largura: 1080, altura: 1350, cor: "#fbe3ec", nome, nomeDoFundo: "Fundo" });
  writeFileSync(path.join(pc.pasta, "logo.png"), png(200, 100, [20, 20, 30]));
  writeFileSync(path.join(pc.pasta, "retrato.png"), png(600, 600, [60, 120, 200]));
  const { v } = await m.pedir({ pedido: "colocar", caminho: path.join(pc.pasta, "retrato.png"), nome: "Retrato" });
  const r = v.estado.camadas.find((c) => c.id === v.estado.activa);
  await f(["edit.transform", { layer: r.id, matrix: [1, 0, 0, 1, 240 - r.limites[0], 420 - r.limites[1]] }]);
  const l = (await m.pedir({ pedido: "colocar", caminho: path.join(pc.pasta, "logo.png"), nome: "Logótipo" })).v.estado;
  const g = l.camadas.find((c) => c.id === l.activa);
  await f(["edit.transform", { layer: g.id, matrix: [1, 0, 0, 1, 60 - g.limites[0], 60 - g.limites[1]] }]);
  await f(["type.create", { text: "Curso de Verão", box: [90, 200, 900, 180], size: 90, color: "#17171c", align: "center" }], ["layer.setProps", { name: "Título" }]);
  const c = path.join(pc.pasta, "Foto", `${nome}.hnfoto`);
  await m.pedir({ pedido: "guardar", caminho: c });
  m.parar();
  pc.escrever(c, { titulo: nome, largura: 1080, altura: 1350, miniatura: null, origem: null, peca: null });
  return c;
}
async function guardarModelo(p, trabalho, { nome, marca } = {}) {
  await botao(p, "Guardar um trabalho como modelo").click();
  await cartao(p, trabalho).click();
  await botao(p, "Guardar modelo").waitFor();
  if (nome) await p.getByLabel("Nome", { exact: true }).fill(nome);
  if (marca) await p.getByRole("combobox", { name: "Marca", exact: true }).selectOption({ label: marca });
}
const noConjunto = (pc, f = "foto") => pc.COMANDOS[`${f}_trabalhos`]().filter((t) => t.dados?.conjunto);

funcao("os modelos do programa: procurar, filtrar e limpar", async (p) => {
  await p.getByRole("heading", { level: 1, name: "Modelos" }).waitFor();
  assert.equal(await p.locator(".modelos-cartao").count(), 3);
  await p.getByLabel("Procurar pelo nome").fill("TITULO");
  assert.equal(await p.locator(".modelos-cartao").count(), 1);
  await p.getByLabel("Ferramenta").selectOption("vetor");
  await ha(p, "Nenhum modelo com estes filtros.");
  await botao(p, "Limpar os filtros").click();
  assert.equal(await p.locator(".modelos-cartao").count(), 3);
  await cartao(p, "Só texto").click();
  assert.equal(await p.getByRole("button", { name: "Apagar…" }).count(), 0, "um modelo do programa não se apaga");
});

for (const modelo of ["Título e fotografia", "Só texto", "Fotografia inteira com faixa"])
  funcao(`«${modelo}» nas quatro medidas, sem avisos de texto nem de sobreposição, e exportado`, async (p, pc) => {
    await comecar(p, modelo, TODAS, "Ensaio");
    await p.getByRole("heading", { level: 1, name: "Ensaio" }).waitFor();
    await guardado(p);
    await p.locator(".modelos-folha img").nth(3).waitFor();
    const avisos = await p.locator(".modelos-avisos li").allTextContents();
    assert.deepEqual(avisos.filter((a) => !/fica cortada/.test(a)), []);
    if (modelo === TODOS[2]) {
      for (const t of noConjunto(pc)) {
        const e = await camadas(t.caminho);
        const [f, l] = ["Faixa", "Título"].map((n) => e.camadas.find((c) => c.nome === n).limites);
        assert.ok(l[0] >= f[0] && l[1] >= f[1] && l[0] + l[2] <= f[0] + f[2] && l[1] + l[3] <= f[1] + f[3], `${t.dados.conjunto.medida}: o título saiu da faixa: ${l} em ${f}`);
      }
    } else assert.deepEqual(avisos, []);
    assert.equal(noConjunto(pc).length, 4);
    await p.screenshot({ path: path.join(CAPTURAS, `modelos-medidas-${TODOS.indexOf(modelo)}.png`), fullPage: true });
    await botao(p, "Exportar todas").click();
    await ha(p, "Saida");
    const saiu = readdirSync(pc.falso.exportar).sort();
    assert.deepEqual(saiu.map((f) => jpeg(path.join(pc.falso.exportar, f)).join("x")).sort(), ["1080x1080", "1080x1350", "1080x1920", "1920x1080"], saiu.join());
    // Outra vez para a mesma pasta, onde só ficou uma: pergunta antes de gravar a primeira, e não deixa umas novas e outras velhas.
    for (const f of saiu.filter((f) => !/quadrado/i.test(f))) rmSync(path.join(pc.falso.exportar, f));
    assert.equal(readdirSync(pc.falso.exportar).length, 1);
    await botao(p, "Exportar todas").click();
    await ha(p, "Já há ficheiros com estes nomes nessa pasta.");
    assert.equal(readdirSync(pc.falso.exportar).length, 1, "gravou umas antes de perguntar");
  });
const TODOS = ["Título e fotografia", "Só texto", "Fotografia inteira com faixa"];

funcao("o texto que não cabe avisa em cada medida e trava a exportação até se dizer que sim", async (p, pc) => {
  await comecar(p, "Título e fotografia", ["Story", "Post"], "Semanas");
  await guardado(p);
  await p.locator(".modelos-folha img").nth(1).waitFor();
  const titulo = p.getByRole("textbox", { name: "Título", exact: true });
  await titulo.fill("Uma frase grande de mais para esta caixa, que antes perdia as últimas palavras sem ninguém dar por isso: dura três semanas");
  await titulo.blur();
  await ha(p, "não cabe na caixa: faltam palavras na imagem");
  await guardado(p);
  assert.equal(await p.locator(".modelos-avisos li").filter({ hasText: "não cabe na caixa" }).count(), 2);
  assert.ok(await botao(p, "Exportar todas").isDisabled());
  assert.equal(readdirSync(pc.falso.exportar).length, 0);
  await p.getByLabel("Já vi, sai assim mesmo").check();
  assert.ok(await botao(p, "Exportar todas").isEnabled());
  // Mudou o texto: o sim já não vale.
  await titulo.fill("Outra frase também grande de mais para esta caixa, que antes perdia as últimas palavras sem ninguém dar por isso: dura duas semanas");
  await titulo.blur();
  await guardado(p);
  assert.ok(await botao(p, "Exportar todas").isDisabled());
  await titulo.fill("Curto");
  await titulo.blur();
  await guardado(p);
  assert.ok(await botao(p, "Exportar todas").isEnabled());
  for (const t of noConjunto(pc)) assert.equal((await camadas(t.caminho)).camadas.find((c) => c.nome === "Título").texto.texto, "Curto");
});

funcao("trocar a imagem e a cor em todas as medidas, sem esticar", async (p, pc) => {
  await comecar(p, "Título e fotografia", ["Story", "Deitad"], "Trocas");
  await guardado(p);
  await p.locator(".modelos-folha img").nth(1).waitFor();
  const antes = Object.fromEntries(await Promise.all(noConjunto(pc).map(async (t) => [t.caminho, (await camadas(t.caminho)).camadas.find((c) => c.nome === "Fotografia").limites])));
  await p.getByRole("button", { name: "Trocar: Fotografia" }).click();
  await guardado(p);
  // Uma segunda vez: a camada já é outra em cada medida.
  await p.getByRole("button", { name: "Trocar: Fotografia" }).click();
  await guardado(p);
  for (const t of noConjunto(pc)) {
    const e = await camadas(t.caminho);
    const fotos = e.camadas.filter((c) => c.nome === "Fotografia");
    assert.equal(fotos.length, 1);
    const [f] = fotos;
    assert.equal(f.tipo, "objecto");
    assert.ok(Math.abs(f.limites[2] / f.limites[3] - 4 / 3) < 0.02, `esticada: ${f.limites}`);
    f.visto.forEach((v, i) => assert.ok(Math.abs(v - antes[t.caminho][i]) <= 2, `${f.visto} em vez de ${antes[t.caminho]}`));
    assert.ok(t.dados.conjunto.partes.some((q) => q.id === f.id), "a ficha ficou com o número da camada que já não há");
  }
  assert.deepEqual(await p.locator(".modelos-avisos li").allTextContents(), []);
});

funcao("guardar um trabalho como modelo, começar dele, e o modelo não muda", async (p, pc) => {
  await guardarModelo(p, "Cartaz", { nome: "Curso de ensaio", marca: "Aurora Inventada" });
  const linhas = await p.locator(".modelos-forma .modelos-partes li").allTextContents();
  assert.equal(linhas.length, 4, linhas.join());
  const valor = (n) => p.locator(".modelos-forma .modelos-partes").getByLabel(n, { exact: true }).inputValue();
  assert.deepEqual([await valor("Logótipo"), await valor("Título"), await valor("Retrato")], ["preso", "muda", "muda"]);
  await p.getByRole("checkbox", { name: /Story/ }).check();
  await p.screenshot({ path: path.join(CAPTURAS, "modelos-guardar.png") });
  await botao(p, "Guardar modelo").click();
  await cartao(p, "Curso de ensaio").waitFor();
  const [m] = pc.COMANDOS.modelos_lista();
  assert.deepEqual([m.dados.nome, m.dados.marca, m.dados.versao, m.dados.medidas.length], ["Curso de ensaio", "aurora", 1, 2]);
  assert.equal(pc.falso.partilhados.length, 0, "guardar não partilha");
  const original = readFileSync(m.caminho);
  await comecar(p, "Curso de ensaio", TODAS, "Curso de Julho");
  await guardado(p);
  await p.locator(".modelos-folha img").nth(3).waitFor();
  await p.getByRole("textbox", { name: "Título", exact: true }).fill("Curso de Julho");
  await p.getByRole("textbox", { name: "Título", exact: true }).blur();
  await guardado(p);
  assert.equal(await p.getByRole("button", { name: "Trocar: Logótipo" }).count(), 0, "o que está preso não se oferece para mudar");
  for (const t of noConjunto(pc)) {
    const e = await camadas(t.caminho);
    const l = e.camadas.find((c) => c.nome === "Logótipo");
    assert.ok(Math.abs(l.limites[2] / l.limites[3] - 2) < 0.02, `logótipo esticado: ${l.limites}`);
    assert.ok(l.trancas.posicao, "o logótipo devia estar preso");
    assert.ok(Math.abs(l.limites[0] - 60) <= 1 && Math.abs(l.limites[1] - 60) <= 1, `fora do canto: ${l.limites}`);
  }
  assert.ok(original.equals(readFileSync(m.caminho)), "o modelo mudou");
}, { antes: trabalhoDaFoto });

funcao("versão nova, duplicar, mudar o nome e apagar com confirmação", async (p, pc) => {
  await guardarModelo(p, "Cartaz", { nome: "Base", marca: "Aurora Inventada" });
  await botao(p, "Guardar modelo").click();
  await cartao(p, "Base").waitFor();
  await botao(p, "Guardar um trabalho como modelo").click();
  await cartao(p, "Cartaz").click();
  await p.getByRole("combobox", { name: "Guardar como" }).selectOption({ label: "Versão 2 de «Base»" });
  await botao(p, "Guardar modelo").click();
  await ha(p, "Versão 2");
  assert.equal(pc.COMANDOS.modelos_lista().length, 1);
  assert.equal(readdirSync(path.join(pc.modelos, "Anteriores")).filter((f) => f.endsWith(".hnfoto")).length, 1);
  await cartao(p, "Base").click();
  await botao(p, "Duplicar").click();
  await ha(p, "Duplicado: «Base (cópia)»");
  await botao(p, "Mudar o nome").click();
  await janela(p).getByLabel("Nome", { exact: true }).fill("Base de Outono");
  await p.keyboard.press("Enter");
  await ha(p, "O modelo chama-se agora «Base de Outono».");
  await botao(p, "Apagar…").click();
  await janela(p).getByRole("button", { name: "Cancelar" }).click();
  assert.equal(pc.COMANDOS.modelos_lista().length, 2);
  await botao(p, "Apagar…").click();
  await janela(p).getByRole("button", { name: "Apagar o modelo" }).click();
  await ha(p, "Apagado: «Base de Outono».");
  assert.deepEqual(pc.COMANDOS.modelos_lista().map((m) => m.dados.nome), ["Base"]);
}, { antes: trabalhoDaFoto });

funcao("partilhar diz primeiro que o link abre o ficheiro; depois começa-se do da equipa e retira-se", async (p, pc) => {
  await guardarModelo(p, "Cartaz", { nome: "Da equipa", marca: "Aurora Inventada" });
  await botao(p, "Guardar modelo").click();
  await cartao(p, "Da equipa").click();
  await botao(p, "Partilhar com a equipa…").click();
  await janela(p).getByText("Quem tiver o link abre o ficheiro").waitFor();
  const sim = janela(p).getByRole("button", { name: "Partilhar com a equipa", exact: true });
  assert.ok(await sim.isDisabled(), "partilhava sem se confirmar o aviso");
  await p.screenshot({ path: path.join(CAPTURAS, "modelos-partilhar.png") });
  await janela(p).getByLabel("Este modelo pode ser visto por quem tiver o link").check();
  pc.falso.erroDaPartilha = "sem_permissao_no_hub";
  await sim.click();
  await janela(p).getByText("A tua conta não pode fazer isto no Hub.").waitFor();
  pc.falso.erroDaPartilha = null;
  await sim.click();
  await ha(p, "Partilhado com a equipa: «Da equipa».");
  assert.equal(pc.falso.partilhados.length, 1);
  await cartao(p, "Da equipa").click();
  await botao(p, "Retirar…").waitFor();
  await comecar(p, "Da equipa", ["Post", "Story"], "Do modelo da equipa");
  await guardado(p);
  assert.equal(noConjunto(pc).length, 2);
  assert.equal(noConjunto(pc)[0].dados.conjunto.modelo.equipa.id, "h1");
  await botao(p, "Outras peças").click();
  await botao(p, "Começar de um modelo").click();
  await cartao(p, "Da equipa").click();
  await botao(p, "Retirar…").click();
  await janela(p).getByRole("button", { name: "Retirar o modelo" }).click();
  await ha(p, "Retirado da equipa: «Da equipa».");
  assert.equal(await cartao(p, "Da equipa").count(), 0);
}, { antes: trabalhoDaFoto });

funcao("sem internet, o modelo que se partilhou continua à vista e serve para começar", async (p, pc) => {
  await guardarModelo(p, "Cartaz", { nome: "Campanha", marca: "Aurora Inventada" });
  await botao(p, "Guardar modelo").click();
  await cartao(p, "Campanha").click();
  await botao(p, "Partilhar com a equipa…").click();
  await janela(p).getByLabel("Este modelo pode ser visto por quem tiver o link").check();
  await janela(p).getByRole("button", { name: "Partilhar com a equipa", exact: true }).click();
  await ha(p, "Partilhado com a equipa: «Campanha».");
  await cartao(p, "Campanha").waitFor();
  pc.falso.erroDaEquipa = "sem_rede";
  await p.getByRole("button", { name: "Voltar ao Estúdio" }).click();
  await p.getByRole("button", { name: /^Modelos/ }).first().click();
  await ha(p, "Não consegui ler os modelos da equipa.");
  await ha(p, "podem não ser os mais recentes");
  await comecar(p, "Campanha", ["Post", "Story"], "Sem rede");
  await guardado(p);
  assert.equal(noConjunto(pc).length, 2);
}, { antes: trabalhoDaFoto });

funcao("sem licença para partilhar não há botões de partilhar nem de retirar", async (p) => {
  await guardarModelo(p, "Cartaz", { nome: "Meu", marca: "Aurora Inventada" });
  await botao(p, "Guardar modelo").click();
  await cartao(p, "Meu").click();
  await botao(p, "Duplicar").waitFor();
  assert.equal(await botao(p, "Partilhar com a equipa…").count(), 0);
}, { antes: async (pc) => { pc.falso.pode = { partilhar: false, retirar: false }; await trabalhoDaFoto(pc); } });

funcao("o que não se consegue ler nunca aparece como «não há»", async (p, pc) => {
  await ha(p, "Não consegui ler os modelos da equipa.");
  await ha(p, "Não consegui ler os modelos deste computador.");
  pc.falso.erroDaEquipa = null;
  pc.falso.erroDosMeus = null;
  await botao(p, "Tentar outra vez").first().click();
  await p.getByText("Não consegui ler os modelos da equipa.").waitFor({ state: "detached" });
}, { antes: (pc) => { pc.falso.erroDaEquipa = "sem_rede"; pc.falso.erroDosMeus = "disco"; } });

/** Grupo com logótipo trancado, retrato recortado num círculo, máscara solta, faixa de cor com máscara, camada escondida e duas ligadas. */
async function trabalhoDificil(pc) {
  const m = new Motor(process.env.HN_FOTO);
  const f = async (...passos) => (await m.pedir({ pedido: "fazer", passos: passos.map(([id, params]) => ({ id, params })) })).v.estado;
  const por = async (ficheiro, nome, [x, y, l]) => {
    const e = (await m.pedir({ pedido: "colocar", caminho: path.join(pc.pasta, ficheiro), nome })).v.estado;
    const c = e.camadas.flatMap((q) => [q, ...(q.filhas ?? [])]).find((q) => q.id === e.activa);
    const s = l / c.limites[2];
    await f(["edit.transform", { layers: [c.id], matrix: [s, 0, 0, s, x - c.limites[0] * s, y - c.limites[1] * s] }]);
    return c.id;
  };
  writeFileSync(path.join(pc.pasta, "logo.png"), png(200, 100, [20, 20, 30]));
  writeFileSync(path.join(pc.pasta, "retrato.png"), png(600, 600, [60, 120, 200]));
  await m.pedir({ pedido: "novo", largura: 1080, altura: 1920, cor: "#fbe3ec", nome: "D", nomeDoFundo: "Fundo" });
  await f(["select.rect", { x: 0, y: 1500, width: 1080, height: 300 }], ["layer.newFillLayer.solidColor", {}], ["layer.setProps", { name: "Faixa" }]);
  const circulo = (await f(["shape.create", { kind: "ellipse", rect: [240, 600, 600, 600], fill: "#ffffff" }], ["layer.setProps", { name: "Círculo" }])).activa;
  const retrato = await por("retrato.png", "Retrato", [240, 600, 600]);
  await f(["layer.createClippingMask", { layer: retrato }], ["layer.setProps", { layer: retrato, opacity: 0.8 }], ["layer.layerStyle.dropShadow", { layer: retrato }]);
  const solta = await por("retrato.png", "Solta", [700, 1000, 300]);
  await f(["select.rect", { x: 750, y: 1050, width: 200, height: 200, ellipse: true }], ["layer.layerMask.revealSelection", { layer: solta }], ["layer.layerMask.linked", { layer: solta, linked: false }]);
  const aberta = await por("retrato.png", "Aberta", [60, 1200, 200]);
  await f(["layer.layerMask.revealAll", { layer: aberta }]);
  // Meia transparência e margem esbatida; e uma tapada de todo.
  const suave = await por("retrato.png", "Suave", [300, 1200, 200]);
  await f(["layer.layerMask.revealAll", { layer: suave }], ["layer.layerMask.edit", { layer: suave, density: 50, feather: 4 }]);
  const vazia = await por("retrato.png", "Vazia", [300, 960, 200]);
  await f(["layer.layerMask.revealAll", { layer: vazia }]);
  const fora = await por("retrato.png", "De fora", [-100, 1000, 200]);
  await f(["layer.layerMask.revealAll", { layer: fora }]);
  const tapada = await por("retrato.png", "Tapada", [540, 1200, 100]);
  await f(["select.rect", { x: 500, y: 1160, width: 200, height: 200 }], ["layer.layerMask.revealAll", { layer: tapada }], ["layer.select", { layer: tapada }], ["channel.target", { channel: "mask" }], ["edit.fill", { contents: "color", color: "#000000" }], ["channel.target", { channel: "composite" }], ["select.deselect", {}]);
  const logo = await por("logo.png", "Logótipo", [60, 60, 200]);
  const cartao = await por("retrato.png", "No grupo", [60, 200, 100]);
  await f(["layer.vectorMask.revealAll", { layer: cartao }], ["layer.vectorMask.linked", { layer: cartao, linked: false }]);
  await f(["layer.select", { layer: logo }], ["layer.select", { layer: cartao, mode: "add" }], ["layer.groupLayers", {}], ["layer.setProps", { name: "Cartão" }]);
  await f(["layer.setProps", { layer: logo, locks: { transparency: false, pixels: false, position: true, all: false } }]);
  const escondida = await por("retrato.png", "Escondida", [60, 1700, 100]);
  await f(["layer.setProps", { layer: escondida, visible: false }]);
  const t = (await f(["type.create", { text: "Curso", box: [90, 1540, 900, 200], size: 90, color: "#17171c", align: "center" }], ["layer.setProps", { name: "Título" }])).activa;
  await f(["layer.setProps", { layer: t, locks: { transparency: false, pixels: false, position: false, all: true } }]);
  await f(["layer.select", { layer: t }], ["layer.select", { layer: circulo, mode: "add" }], ["layer.linkLayers", {}]);
  const c = path.join(pc.pasta, "Foto", "Difícil.hnfoto");
  await m.pedir({ pedido: "guardar", caminho: c });
  m.parar();
  pc.escrever(c, { titulo: "Difícil", largura: 1080, altura: 1920, miniatura: null, origem: null, peca: null });
}
funcao("um trabalho com grupos, recortes, máscaras, trancas e camadas ligadas passa inteiro e deixa-se mudar", async (p, pc) => {
  await guardarModelo(p, "Difícil", { nome: "Difícil" });
  await p.locator(".modelos-forma .modelos-partes").getByLabel("Título", { exact: true }).selectOption("muda");
  await botao(p, "Guardar modelo").click();
  await cartao(p, "Difícil").waitFor();
  const antes = await camadas(pc.COMANDOS.modelos_lista()[0].caminho);
  await comecar(p, "Difícil", TODAS, "Difícil em quatro");
  await guardado(p);
  await p.locator(".modelos-folha img").nth(3).waitFor();
  const todas = (v) => v.flatMap((c) => [c, ...todas(c.filhas ?? [])]);
  const de = (e, n) => { const c = todas(e.camadas).filter((x) => x.nome === n); assert.equal(c.length, 1, `${n}: ${c.length}`); return c[0]; };
  const ver = async () => {
    for (const t of noConjunto(pc)) {
      const e = await camadas(t.caminho);
      const onde = t.dados.conjunto.medida;
      const [c, r, s, f, titulo] = ["Círculo", "Retrato", "Solta", "Faixa", "Título"].map((n) => de(e, n));
      assert.ok(Math.abs(c.limites[2] / c.limites[3] - 1) < 0.01 && Math.abs(c.limites[2] - 600) <= 2, `${onde}: o círculo ficou ${c.limites}`);
      assert.ok(r.recortada && Math.abs(r.opacidade - 0.8) < 0.01 && r.efeitos.lista.length === 1, `${onde}: o retrato perdeu o recorte, a opacidade ou a sombra`);
      assert.ok(r.limites[0] <= c.limites[0] + 1 && r.limites[1] <= c.limites[1] + 1 && r.limites[0] + r.limites[2] >= c.limites[0] + c.limites[2] - 1 && r.limites[1] + r.limites[3] >= c.limites[1] + c.limites[3] - 1, `${onde}: o retrato ${r.limites} não enche o círculo ${c.limites}`);
      const esperado = (200 / 300) * (de(antes, "Solta").limites[2] * Math.min(e.largura / 1080, e.altura / 1920));
      assert.ok(Math.abs(s.visto[2] - esperado) <= 2 && Math.abs(s.visto[3] - esperado) <= 2, `${onde}: a máscara solta ficou ${s.visto}, e não ${esperado}`);
      assert.equal(s.mascaraPresa, false);
      assert.ok(titulo.limites[1] >= f.visto[1] - 1 && titulo.limites[1] + titulo.limites[3] <= f.visto[1] + f.visto[3] + 1, `${onde}: o título ${titulo.limites} saiu da faixa ${f.visto}`);
      assert.ok(de(e, "No grupo").mascaraVectorial, `${onde}: perdeu-se a máscara vectorial`);
      assert.equal(de(e, "No grupo").mascaraVectorial.presa, false);
      const l = de(e, "Logótipo");
      assert.ok(l.trancas.posicao && Math.abs(l.limites[0] - 60) <= 1 && Math.abs(l.limites[1] - 60) <= 1 && Math.abs(l.limites[2] - 200) <= 1, `${onde}: o logótipo ficou ${l.limites}`);
      const x = de(e, "Escondida");
      assert.ok(!x.visivel && x.limites[1] + x.limites[3] <= e.altura, `${onde}: a camada escondida ficou para trás: ${x.limites}`);
    }
  };
  await ver();
  await p.screenshot({ path: path.join(CAPTURAS, "modelos-dificil.png"), fullPage: true });
  const eram = new Map(await Promise.all(noConjunto(pc).map(async (t) => { const e = await camadas(t.caminho); return [t.caminho, ["Aberta", "Suave", "Tapada", "Vazia", "De fora"].map((n) => de(e, n).limites)]; })));
  // Duas vezes a mesma: a moldura não cresce de uma para a outra.
  for (const n of ["Retrato", "No grupo", "Solta", "Aberta", "Aberta", "Suave", "Tapada", "De fora", "De fora"]) { await p.getByRole("button", { name: `Trocar: ${n}` }).click(); await guardado(p); assert.deepEqual(await p.getByRole("alert").allTextContents(), [], `trocar ${n}`); }
  // Um PNG de que só se vê uma tira dentro da moldura, e outro de que não se vê nada: a moldura fica a mesma para a troca seguinte.
  // O ecrã só pergunta uma vez que ficheiro é: muda-se o que está dentro dele.
  const inteira = readFileSync(pc.falso.foto);
  const pontas = (x) => x < 20 || x >= 380;
  for (const [nome, opaco] of [["tira", (x) => pontas(x) || (x >= 190 && x < 210)], ["vazio", pontas]]) {
    writeFileSync(pc.falso.foto, png(400, 100, [230, 15, 125], opaco));
    await p.getByRole("button", { name: `Trocar: ${nome === "tira" ? "Aberta" : "Vazia"}` }).click();
    await guardado(p);
    assert.deepEqual(await p.getByRole("alert").allTextContents(), [], nome);
  }
  writeFileSync(pc.falso.foto, inteira);
  await p.getByRole("button", { name: "Trocar: Aberta" }).click();
  await guardado(p);
  await p.getByRole("textbox", { name: "Título", exact: true }).fill("Julho");
  // Sai-se logo a seguir a escrever: tem de ficar em todas.
  await botao(p, "Outras peças").click();
  await cartao(p, "Difícil em quatro").waitFor();
  await ver();
  for (const t of noConjunto(pc)) {
    const agora = await camadas(t.caminho);
    // A nova é de 400 × 300: cabe na moldura, ao meio e sem esticar, por mais voltas que se tenham dado.
    ["Aberta", "Suave", "Tapada", "Vazia", "De fora"].forEach((n, q) => {
      const { limites } = de(agora, n);
      const [x, y, l, a] = eram.get(t.caminho)[q];
      const [fl, fa] = n === "Vazia" ? [l, l / 4] : [l, l * 0.75];
      const era = [x, y + (a - fa) / 2, fl, fa];
      assert.ok(era.every((v, i) => Math.abs(v - limites[i]) <= 2), `${t.dados.conjunto.medida}, ${n}: a imagem saiu da moldura: ${limites}, e era ${era}`);
    });
    const s = de(agora, "Suave");
    assert.equal(s.tipo, "objecto", "a imagem ficou cortada de vez");
    for (const n of ["Aberta", "Tapada", "Vazia"]) assert.equal(de(agora, n).mascara, true, `${n}: perdeu-se a máscara`);
    assert.ok(Math.abs(s.mascaraDensidade - 0.5) < 0.01 && s.mascaraEsbater === 4, `perderam-se os acertos da máscara: ${s.mascaraDensidade}, ${s.mascaraEsbater}`);
  }
  for (const t of noConjunto(pc)) assert.equal(de(await camadas(t.caminho), "Título").texto.texto, "Julho", t.dados.conjunto.medida);
}, { antes: trabalhoDificil });

/** Um rodapé num grupo, ao fundo de uma folha transparente. */
async function umRodape(pc) {
  const m = new Motor(process.env.HN_FOTO);
  const f = async (...passos) => (await m.pedir({ pedido: "fazer", passos: passos.map(([id, params]) => ({ id, params })) })).v.estado;
  await m.pedir({ pedido: "novo", largura: 1080, altura: 1920, cor: "#ffffff", nome: "R", nomeDoFundo: "Folha" });
  const folha = (await m.pedir({ pedido: "estado" })).v.estado?.camadas[0].id;
  const faixa = (await f(["shape.create", { kind: "rect", rect: [100, 1700, 400, 100], fill: "#1f55e0" }], ["layer.setProps", { name: "Faixa" }])).activa;
  const linha = (await f(["type.create", { text: "Rodapé", box: [110, 1710, 380, 80], size: 40, color: "#ffffff" }], ["layer.setProps", { name: "Linha" }])).activa;
  await f(["layer.select", { layer: faixa }], ["layer.select", { layer: linha, mode: "add" }], ["layer.groupLayers", {}], ["layer.setProps", { name: "Rodapé" }]);
  if (folha) await f(["layer.delete", { layer: folha }]);
  const c = path.join(pc.pasta, "Foto", "Agrupado.hnfoto");
  await m.pedir({ pedido: "guardar", caminho: c });
  m.parar();
  pc.escrever(c, { titulo: "Agrupado", largura: 1080, altura: 1920, miniatura: null, origem: null, peca: null });
}
funcao("um grupo anda com a medida, o transparente não sai preto, e o que se marcou fica marcado", async (p, pc) => {
  await guardarModelo(p, "Agrupado", { nome: "Agrupado" });
  const parte = (n) => p.locator(".modelos-forma .modelos-partes").getByLabel(n, { exact: true });
  assert.equal(await parte("Faixa").inputValue(), "preso");
  await parte("Faixa").selectOption("muda");
  await botao(p, "Guardar modelo").click();
  await comecar(p, "Agrupado", TODAS, "Rodapés");
  await guardado(p);
  await p.locator(".modelos-folha img").nth(3).waitFor();
  for (const t of noConjunto(pc)) {
    const e = await camadas(t.caminho);
    const [x, y, l, a] = e.camadas.find((c) => c.nome === "Rodapé").filhas.find((c) => c.nome === "Faixa").limites;
    assert.ok(y + a <= e.altura && y > e.altura / 2 && x + l <= e.largura, `${t.dados.conjunto.medida}: o rodapé ficou em ${[x, y, l, a]}, numa folha de ${e.largura} × ${e.altura}`);
    assert.ok(Math.abs(l / a - 4) < 0.1, `${t.dados.conjunto.medida}: esticou`);
  }
  const canto = await p.locator(".modelos-folha img").first().evaluate((i) => { const c = document.createElement("canvas"); c.width = c.height = 4; const x = c.getContext("2d"); x.drawImage(i, 0, 0, 4, 4, 0, 0, 4, 4); return [...x.getImageData(0, 0, 1, 1).data]; });
  assert.ok(canto.slice(0, 3).every((v) => v > 240), `o transparente saiu ${canto}`);
  await botao(p, "Outras peças").click();
  await botao(p, "Começar de um modelo").click();
  await guardarModelo(p, "Rodapés");
  assert.equal(await parte("Faixa").inputValue(), "muda", "o que se marcou voltou atrás");
}, { antes: umRodape });

/** Como um PSD: a fotografia é a camada Fundo, com outra por cima. */
async function comFundoDePsd(pc) {
  const m = new Motor(process.env.HN_FOTO);
  const foto = path.join(pc.pasta, "alta.png");
  writeFileSync(foto, png(1080, 1920, [60, 120, 200]));
  await m.pedir({ pedido: "abrir", caminho: foto });
  const e = (await m.pedir({ pedido: "fazer", passos: [{ id: "type.create", params: { text: "Curso", box: [90, 300, 900, 200], size: 90, color: "#17171c" } }, { id: "layer.setProps", params: { name: "Título" } }] })).v.estado;
  assert.equal(e.camadas.at(-1).fundo, true, "o ensaio não tem a camada Fundo que se quer provar");
  const c = path.join(pc.pasta, "Foto", "Do PSD.hnfoto");
  await m.pedir({ pedido: "guardar", caminho: c });
  m.parar();
  pc.escrever(c, { titulo: "Do PSD", largura: 1080, altura: 1920, miniatura: null, origem: null, peca: null });
}
funcao("a fotografia que é o Fundo de um PSD enche todas as medidas", async (p, pc) => {
  await guardarModelo(p, "Do PSD", { nome: "Do PSD" });
  await botao(p, "Guardar modelo").click();
  await comecar(p, "Do PSD", TODAS, "Fundos");
  await guardado(p);
  await p.locator(".modelos-folha img").nth(3).waitFor();
  for (const t of noConjunto(pc)) {
    const e = await camadas(t.caminho);
    const [x, y, l, a] = e.camadas.at(-1).limites;
    assert.ok(x <= 0 && y <= 0 && x + l >= e.largura && y + a >= e.altura, `${t.dados.conjunto.medida}: o fundo ficou ${[x, y, l, a]} numa folha de ${e.largura} × ${e.altura}`);
  }
}, { antes: comFundoDePsd });

funcao("guardar como modelo um trabalho com a fotografia por preencher: continua a ser o lugar de uma fotografia", async (p) => {
  await comecar(p, "Título e fotografia", ["Story", "Post"], "Por preencher");
  await guardado(p);
  await botao(p, "Outras peças").click();
  await botao(p, "Começar de um modelo").click();
  await guardarModelo(p, "Por preencher", { nome: "Da casa" });
  await botao(p, "Guardar modelo").click();
  await comecar(p, "Da casa", ["Story", "Post"], "Da casa em dois");
  await guardado(p);
  await p.getByRole("button", { name: "Trocar: Fotografia" }).click();
  await guardado(p);
  assert.deepEqual(await p.getByRole("alert").allTextContents(), []);
});

/** Uma fotografia de fundo e uma pequena, com máscaras que não escondem nada; e outra toda fora da folha, sem máscara. */
async function trabalhoDeMolduras(pc) {
  const m = new Motor(process.env.HN_FOTO);
  const f = async (...passos) => (await m.pedir({ pedido: "fazer", passos: passos.map(([id, params]) => ({ id, params })) })).v.estado;
  await m.pedir({ pedido: "novo", largura: 1080, altura: 1920, cor: "#fbe3ec", nome: "M", nomeDoFundo: "Fundo" });
  for (const [nome, [l, a], [x, y], mascara] of [["Paisagem", [1080, 1920], [0, 0], true], ["Pequena", [200, 200], [400, 800], true], ["Ao lado", [100, 100], [-110, 300], false]]) {
    const ficheiro = path.join(pc.pasta, `${nome}.png`);
    writeFileSync(ficheiro, png(l, a, [60, 120, 200]));
    const e = (await m.pedir({ pedido: "colocar", caminho: ficheiro, nome })).v.estado;
    const c = e.camadas.find((q) => q.id === e.activa);
    await f(["edit.transform", { layers: [c.id], matrix: [1, 0, 0, 1, x - c.limites[0], y - c.limites[1]] }], ...(mascara ? [["layer.layerMask.revealAll", { layer: c.id }]] : []));
  }
  const c = path.join(pc.pasta, "Foto", "Molduras.hnfoto");
  await m.pedir({ pedido: "guardar", caminho: c });
  m.parar();
  pc.escrever(c, { titulo: "Molduras", largura: 1080, altura: 1920, miniatura: null, origem: null, peca: null });
}
funcao("a moldura de uma imagem trocada segue para a medida que se junta e para o modelo que se guarda", async (p, pc) => {
  const por = async (n, l, a) => {
    writeFileSync(pc.falso.foto, png(l, a, [230, 15, 125]));
    await p.getByRole("button", { name: `Trocar: ${n}` }).click();
    await guardado(p);
    assert.deepEqual(await p.getByRole("alert").allTextContents(), [], n);
  };
  const pequena = async (medida, titulo) => (await camadas(noConjunto(pc).find((t) => t.dados.conjunto.medida === medida && t.dados.conjunto.titulo === titulo).caminho)).camadas.find((c) => c.nome === "Pequena").limites;
  /** A tira enche a largura da moldura, que é quadrada: uma imagem quadrada tem de ficar com esse lado. */
  const quadradaNoLugarDaTira = async (medidas, titulo) => {
    const tiras = await Promise.all(medidas.map((m) => pequena(m, titulo)));
    await por("Pequena", 300, 300);
    for (const [i, m] of medidas.entries()) {
      const agora = await pequena(m, titulo);
      assert.ok(Math.abs(tiras[i][2] / 4 - tiras[i][3]) <= 2, `${m}, ${titulo}: a tira esticou: ${tiras[i]}`);
      assert.ok(Math.abs(agora[2] - tiras[i][2]) <= 2 && Math.abs(agora[3] - tiras[i][2]) <= 2, `${m}, ${titulo}: a moldura encolheu: ${agora}, e a tira era ${tiras[i]}`);
    }
  };
  await guardarModelo(p, "Molduras", { nome: "Molduras" });
  await botao(p, "Guardar modelo").click();
  await comecar(p, "Molduras", ["Story", "Quadrado"], "Segunda");
  await guardado(p);
  await por("Paisagem", 400, 300);
  await por("Ao lado", 400, 100);
  const s = await camadas(noConjunto(pc).find((t) => t.dados.conjunto.titulo === "Segunda" && t.dados.conjunto.medida === "story").caminho);
  const [fundo, lado] = ["Paisagem", "Ao lado"].map((n) => s.camadas.find((c) => c.nome === n).limites);
  assert.ok(fundo[0] <= 0 && fundo[1] <= 0 && fundo[0] + fundo[2] >= 1080 && fundo[1] + fundo[3] >= 1920, `o fundo deixou de encher a folha: ${fundo}`);
  assert.ok(lado[0] + lado[2] <= 0, `a que estava fora da folha entrou nela: ${lado}`);
  await por("Pequena", 400, 100);
  await p.getByRole("button", { name: "Post", exact: true }).click();
  await p.locator(".modelos-folha img").nth(2).waitFor();
  await guardado(p);
  await quadradaNoLugarDaTira(["story", "post", "quadrado"], "Segunda");
  await por("Paisagem", 400, 300);
  for (const t of noConjunto(pc).filter((t) => t.dados.conjunto.titulo === "Segunda")) {
    const e = await camadas(t.caminho);
    const [x, y, l, a] = e.camadas.find((c) => c.nome === "Paisagem").limites;
    assert.ok(x <= 0 && y <= 0 && x + l >= e.largura && y + a >= e.altura, `${t.dados.conjunto.medida}: o fundo não enche a folha: ${[x, y, l, a]}`);
  }
  // Guardado como modelo com a tira lá dentro: a peça que se começa dele tem a moldura inteira.
  await por("Pequena", 400, 100);
  const segunda = noConjunto(pc).filter((t) => t.dados.conjunto.titulo === "Segunda");
  assert.equal(segunda.length, 3);
  await botao(p, "Outras peças").click();
  await botao(p, "Começar de um modelo").click();
  await guardarModelo(p, "Segunda", { nome: "Com a tira" });
  await botao(p, "Guardar modelo").click();
  await comecar(p, "Com a tira", ["Story", "Post"], "Terceira");
  await guardado(p);
  await quadradaNoLugarDaTira(["story", "post"], "Terceira");
}, { antes: trabalhoDeMolduras });

funcao("a cor escolhida mesmo antes de sair fica em todas as medidas", async (p, pc) => {
  await comecar(p, "Só texto", TODAS, "Cores");
  await guardado(p);
  await p.locator(".modelos-campos input:not([type=color]):not([type=checkbox])").first().fill("#1f55e0");
  await botao(p, "Outras peças").click();
  await cartao(p, "Cores").waitFor();
  for (const t of noConjunto(pc)) assert.equal((await camadas(t.caminho)).camadas.find((c) => c.nome === "Fundo" && c.tipo === "forma").cor.toLowerCase(), "#1f55e0", t.dados.conjunto.medida);
});

funcao("se uma medida falha ao começar, as outras ficam e a que falta junta-se depois", async (p, pc) => {
  const gravar = pc.COMANDOS.modelos_gravar;
  let falhou = false;
  pc.COMANDOS.modelos_gravar = (a) => { if (!falhou && a.dados.conjunto.medida === "story") { falhou = true; throw { codigo: "outro", detalhe: "disco cheio" }; } return gravar(a); };
  await comecar(p, "Só texto", ["Story", "Post"], "Meia");
  await ha(p, "Não consegui: disco cheio");
  assert.deepEqual(noConjunto(pc).map((t) => t.dados.conjunto.medida), ["post"]);
  await p.getByRole("button", { name: "Story", exact: true }).click();
  await p.locator(".modelos-folha img").nth(1).waitFor();
  await guardado(p);
  assert.deepEqual(noConjunto(pc).map((t) => t.dados.conjunto.medida).sort(), ["post", "story"]);
});

funcao("a janela aberta trata do modelo em que se carregou, mesmo que a lista mude por trás", async (p, pc) => {
  await botao(p, "Começar um trabalho").click();
  await janela(p).getByText("A partir de «Título e fotografia»").waitFor();
  pc.soltar();
  await cartao(p, "Chegou agora").waitFor();
  await janela(p).getByText("A partir de «Título e fotografia»").waitFor();
}, { antes: (pc) => {
  const espera = new Promise((ok) => { pc.soltar = ok; });
  pc.COMANDOS.hub_modelos_lista = async () => { await espera; return [{ id: "h9", marca: "aurora", nome: "Chegou agora", uso: "Aula", ficheiro: "z.hnfoto", criado_em: null, por: null, modelo: { caminho: "z.hnfoto", mexido_ms: 1, dados: { nome: "Chegou agora", ferramenta: "foto", marca: "aurora", medidas: ["story"], partes: [], versao: 1, guardado_em: "", miniatura: null, largura: 1080, altura: 1920 } } }]; };
} });

funcao("partilhar uma versão nova mostra a frase que a equipa já tinha", async (p, pc) => {
  await guardarModelo(p, "Cartaz", { nome: "Com frase", marca: "Aurora Inventada" });
  await botao(p, "Guardar modelo").click();
  const partilhar = async (frase) => {
    await botao(p, "Partilhar com a equipa…").click();
    if (frase) await janela(p).getByLabel("Para que serve (opcional)").fill(frase);
    const valor = await janela(p).getByLabel("Para que serve (opcional)").inputValue();
    await janela(p).getByLabel("Este modelo pode ser visto por quem tiver o link").check();
    await janela(p).getByRole("button", { name: "Partilhar com a equipa", exact: true }).click();
    await ha(p, "Partilhado com a equipa: «Com frase».");
    return valor;
  };
  await cartao(p, "Com frase").click();
  await partilhar("Anúncio de curso");
  await botao(p, "Guardar um trabalho como modelo").click();
  await cartao(p, "Cartaz").click();
  await p.getByRole("combobox", { name: "Guardar como" }).selectOption({ label: "Versão 2 de «Com frase»" });
  let soltar;
  const espera = new Promise((ok) => { soltar = ok; });
  const lista = pc.COMANDOS.hub_modelos_lista;
  pc.COMANDOS.hub_modelos_lista = async (a) => { await espera; return lista(a); };
  await botao(p, "Guardar modelo").click();
  // A lista da equipa só chega com a janela já aberta.
  await p.locator(".modelos-cartao").filter({ hasText: "Só neste computador" }).click();
  await botao(p, "Partilhar com a equipa…").click();
  const campo = janela(p).getByLabel("Para que serve (opcional)");
  assert.equal(await campo.inputValue(), "");
  soltar();
  await p.waitForFunction(() => [...document.querySelectorAll("dialog input")].some((x) => x.value === "Anúncio de curso"));
  await janela(p).getByLabel("Este modelo pode ser visto por quem tiver o link").check();
  await janela(p).getByRole("button", { name: "Partilhar com a equipa", exact: true }).click();
  await ha(p, "Partilhado com a equipa: «Com frase».");
  assert.equal(pc.falso.equipa.find((x) => x.nome === "Com frase").uso, "Anúncio de curso", "a frase da equipa perdeu-se");
  assert.deepEqual(pc.falso.partilhados, [{ nome: "Com frase", uso: "Anúncio de curso", novaDe: null }, { nome: "Com frase", uso: null, novaDe: "h1" }]);
}, { antes: trabalhoDaFoto });

funcao("fechar o programa a meio de começar não estraga o modelo", async (p, pc) => {
  await guardarModelo(p, "Cartaz", { nome: "Intacto" });
  await botao(p, "Guardar modelo").click();
  await cartao(p, "Intacto").waitFor();
  const c = pc.COMANDOS.modelos_lista()[0].caminho;
  const antes = readFileSync(c);
  pc.COMANDOS.modelos_gravar = () => { throw { codigo: "outro", detalhe: "disco cheio" }; };
  await comecar(p, "Intacto", ["Deitad"], "Não chega a haver");
  await ha(p, "Não consegui: disco cheio");
  // Larga-se o motor como quando o programa fecha: o que ele tem aberto já está noutra medida.
  const { filho } = pc.motores.foto;
  const saiu = new Promise((r) => filho.once("exit", r));
  filho.stdin.end();
  await saiu;
  assert.ok(readFileSync(c).equals(antes), "o modelo mudou");
}, { antes: trabalhoDaFoto });

funcao("mudar a cor e exportar, juntar medida ou começar outra peça logo a seguir: nada sai com o antigo", async (p, pc) => {
  const cor = async (v) => { for (const t of v) t.cor = (await camadas(t.caminho)).camadas.find((c) => c.nome === "Fundo" && c.tipo === "forma").cor.toLowerCase(); return v.map((t) => t.cor); };
  const campo = () => p.locator(".modelos-campos input:not([type=color]):not([type=checkbox])").first();
  await comecar(p, "Só texto", ["Story", "Post"], "Primeira");
  await guardado(p);
  await p.locator(".modelos-folha img").nth(1).waitFor();
  await campo().fill("#1f55e0");
  await botao(p, "Quadrado").click();
  await p.locator(".modelos-folha img").nth(2).waitFor();
  await guardado(p);
  assert.deepEqual(await cor(noConjunto(pc)), ["#1f55e0", "#1f55e0", "#1f55e0"]);
  // A gravação falha: não se exporta, e à segunda vai a cor nova.
  const gravar = pc.COMANDOS.modelos_preparar;
  pc.COMANDOS.modelos_preparar = () => { throw { codigo: "outro", detalhe: "disco cheio" }; };
  await campo().fill("#0a7a3c");
  await botao(p, "Exportar todas").click();
  await ha(p, "Não consegui: disco cheio");
  await p.waitForTimeout(400);
  assert.deepEqual(existsSync(pc.falso.exportar) ? readdirSync(pc.falso.exportar) : [], []);
  assert.equal(await p.getByText("Exportado").count(), 0);
  await ha(p, "Por gravar");
  pc.COMANDOS.modelos_preparar = gravar;
  await botao(p, "Exportar todas").click();
  await ha(p, "Saida");
  await guardado(p);
  assert.deepEqual(await cor(noConjunto(pc)), ["#0a7a3c", "#0a7a3c", "#0a7a3c"]);
  // Começa-se outra a meio de gravar esta.
  pc.COMANDOS.modelos_preparar = async (a) => { await new Promise((r) => setTimeout(r, 400)); return gravar(a); };
  await campo().fill("#222222");
  await botao(p, "Modelos").click();
  await comecar(p, "Só texto", ["Story", "Post"], "Segunda");
  await p.getByRole("heading", { level: 1, name: "Segunda" }).waitFor();
  await p.locator(".modelos-folha img").nth(1).waitFor({ timeout: 60_000 });
  await guardado(p);
  assert.deepEqual(await cor(noConjunto(pc).filter((t) => t.dados.titulo === "Primeira")), ["#222222", "#222222", "#222222"]);
});

funcao("o que se escreve enquanto se exporta ou se sai não se perde nem se mistura", async (p, pc) => {
  const estado = () => p.locator(".modelos [role=status]").first().textContent();
  await comecar(p, "Só texto", ["Story", "Post"], "Peça");
  await guardado(p);
  await p.locator(".modelos-folha img").nth(1).waitFor();
  const [pedir, trocar, preparar] = ["modelos_pedir", "modelos_trocar", "modelos_preparar"].map((c) => pc.COMANDOS[c]);
  const ordem = [];
  pc.COMANDOS.modelos_pedir = async (a) => { if (a.pedido.pedido !== "exportar") return pedir(a); await new Promise((r) => setTimeout(r, 900)); const r = await pedir(a); ordem.push("exportou"); return r; };
  pc.COMANDOS.modelos_trocar = (a) => { ordem.push("mudou"); return trocar(a); };
  await botao(p, "Exportar todas").click();
  await p.waitForTimeout(300);
  await p.getByLabel("Título").fill("Escrito a meio");
  await p.getByLabel("Título").blur();
  await ha(p, "Saida");
  await guardado(p);
  assert.deepEqual(ordem, ["exportou", "exportou", "mudou"]);
  // Acabado de escrever ainda não está guardado, e não se diz que está.
  await p.getByLabel("Título").fill("Acabado de escrever");
  assert.equal(await estado(), "Por gravar");
  await guardado(p);
  // Escreve-se noutro campo com «Outras peças» já à espera.
  pc.COMANDOS.modelos_preparar = async (a) => { await new Promise((r) => setTimeout(r, 500)); return preparar(a); };
  await p.getByLabel("Título").fill("Ao sair");
  await botao(p, "Outras peças").click();
  await p.waitForTimeout(700);
  await p.locator(".modelos-campos").getByRole("button", { name: "#17171C" }).first().click();
  await cartao(p, "Peça").waitFor();
  for (const t of noConjunto(pc)) {
    const c = (await camadas(t.caminho)).camadas;
    assert.ok(JSON.stringify(c).includes("Ao sair"), t.dados.conjunto.medida);
    assert.equal(c.find((x) => x.nome === "Fundo" && x.tipo === "forma").cor.toLowerCase(), "#17171c", t.dados.conjunto.medida);
  }
});

funcao("o que a Foto escreveu na ficha fica lá, e quando não há maneira de gravar há saída", async (p, pc) => {
  await comecar(p, "Só texto", ["Story", "Post"], "Peça");
  await guardado(p);
  await p.locator(".modelos-folha img").nth(1).waitFor();
  // Entregou-se na Foto: só a ficha muda, a imagem é a mesma.
  const [t] = noConjunto(pc).filter((x) => x.dados.conjunto.medida === "story");
  pc.escrever(t.caminho, { ...t.dados, entrega: { quando: "2026-01-05T10:00:00Z" } });
  await p.getByLabel("Título").fill("Depois de entregar");
  await p.getByLabel("Título").blur();
  await guardado(p);
  const depois = pc.ler(t.caminho).dados;
  assert.equal(depois.entrega?.quando, "2026-01-05T10:00:00Z", "perdeu-se a nota da entrega");
  // Falta um ficheiro: diz-se, em vez de se dar por gravado.
  const desvio = `${t.caminho}.fora`;
  renameSync(t.caminho, desvio);
  await p.getByLabel("Título").fill("Sem ficheiro");
  await p.locator(".aviso-erro").first().waitFor();
  await ha(p, "Por gravar");
  renameSync(desvio, t.caminho);
  await botao(p, "Largar a mudança").click();
  await guardado(p);
  // Uma estragada: diz qual é, e nenhuma muda.
  const bom = readFileSync(t.caminho);
  writeFileSync(t.caminho, "estragado");
  await p.getByLabel("Título").fill("Com uma estragada");
  await ha(p, "A medida 1080 × 1920 não abre");
  writeFileSync(t.caminho, bom);
  await botao(p, "Largar a mudança").click();
  await guardado(p);
  // Só uma medida falha: a outra volta ao que era, e não ficam diferentes.
  const gravar = pc.COMANDOS.modelos_preparar;
  const titulos = async () => { const v = []; for (const x of noConjunto(pc)) v.push(JSON.stringify((await camadas(x.caminho)).camadas).includes("Depois de entregar")); return v; };
  let gravadas = 0;
  const bytes = () => noConjunto(pc).map((x) => `${path.basename(x.caminho)} ${crc32(readFileSync(x.caminho))} ${crc32(JSON.stringify(x.dados))}`).sort();
  const eram = bytes();
  pc.COMANDOS.modelos_preparar = (a) => { if (a.dados.conjunto.medida === "post") throw { codigo: "outro", detalhe: "ficheiro preso" }; gravadas++; return gravar(a); };
  await p.getByLabel("Título").fill("Só numa");
  await ha(p, "Não consegui: ficheiro preso");
  await p.waitForTimeout(300);
  await botao(p, "Outras peças").click(); // tenta outra vez e volta a falhar
  await p.waitForTimeout(1500);
  assert.ok(gravadas >= 1, "o story chegou a gravar-se");
  assert.deepEqual(bytes(), eram, "os ficheiros não voltaram ao que eram");
  assert.ok(!readdirSync(pc.pastaDe("foto")).some((x) => x.startsWith(".a-mudar")), "ficaram cópias para trás");
  assert.deepEqual(await titulos(), [true, true]);
  await botao(p, "Largar a mudança").click();
  await guardado(p);
  pc.COMANDOS.modelos_preparar = () => { throw { codigo: "outro", detalhe: "disco cheio" }; };
  // Sem sair do campo: grava-se sozinho, falha, e o primeiro carregar no botão chega.
  await p.getByLabel("Título").fill("Não se grava");
  await ha(p, "Não consegui: disco cheio");
  await botao(p, "Fechar").click();
  await ha(p, "Por gravar");
  await p.getByLabel("Título").focus();
  await botao(p, "Largar a mudança").click();
  await p.waitForFunction(() => document.querySelector(".modelos-campos textarea")?.value === "Depois de entregar");
  await botao(p, "Outras peças").click();
  await p.locator(".modelos-campos").waitFor({ state: "detached" });
});

funcao("um modelo da equipa com uma medida desconhecida não deixa a lista por abrir", async (p) => {
  await cartao(p, "Do futuro").waitFor();
  await p.getByLabel("Destino").selectOption({ label: "Story" });
  await cartao(p, "Do futuro").waitFor();
  await cartao(p, "Do futuro").click();
  await p.locator(".modelos-detalhe").getByText("Versão 2").waitFor();
  assert.ok(!(await p.locator(".modelos-detalhe").innerText()).includes("Pessoa Um"), "diz que a versão 2 é de quem partilhou a primeira");
}, { antes: (pc) => {
  pc.COMANDOS.hub_modelos_lista = () => [{ id: "h9", marca: "aurora", nome: "Do futuro", uso: null, ficheiro: "z.hnfoto", criado_em: "2026-01-03T10:00:00Z", por: "Pessoa Um", modelo: { caminho: "z.hnfoto", mexido_ms: 1, dados: { nome: "Do futuro", ferramenta: "foto", marca: "aurora", medidas: ["pinterest", "story"], partes: [], versao: 2, guardado_em: "2026-02-20T10:00:00Z", miniatura: null, largura: 1080, altura: 1920 } } }];
} });

funcao("começar com uma peça do meu trabalho: já na medida do destino, e só esse trabalho a leva", async (p, pc) => {
  await cartao(p, "Só texto").click();
  await botao(p, "Começar com uma peça do meu trabalho").click();
  await janela(p).getByRole("button", { name: /Peça inventada/ }).click();
  assert.equal(await janela(p).getByLabel("Nome do trabalho").inputValue(), "Peça inventada");
  await janela(p).getByText("É nesse trabalho que se entrega.").waitFor();
  const story = janela(p).getByRole("checkbox", { name: /Story/ });
  assert.ok((await story.isChecked()) && (await story.isDisabled()));
  await janela(p).getByRole("checkbox", { name: /Post/ }).check();
  await janela(p).getByRole("button", { name: "Começar um trabalho" }).click();
  await guardado(p);
  const v = noConjunto(pc);
  assert.deepEqual(v.map((t) => [t.dados.conjunto.medida, t.dados.peca?.id ?? null]).sort(), [["post", null], ["story", "p1"]]);
  await p.getByRole("button", { name: /Acertar e entregar esta|Acertar só esta: Story/ }).first().waitFor();
}, { antes: (pc) => { pc.falso.fila = [{ id: "p1", titulo: "Peça inventada", tipo: "Stories", tipo_codigo: "stories", e_video: false, estado: "por_fazer", prazo: "2027-01-15", destinos: ["instagram_stories"], marca: "aurora", notas: [], resumo: "" }]; } });

funcao("acertar uma medida na Foto, voltar, e juntar outra medida", async (p, pc) => {
  await comecar(p, "Só texto", ["Story", "Post"], "Vai e vem");
  await guardado(p);
  await p.locator(".modelos-folha img").nth(1).waitFor();
  await p.getByRole("button", { name: /^Acertar só esta: Story/ }).click();
  await p.locator(".foto-editor, .foto").first().waitFor();
  await p.getByRole("button", { name: "Voltar ao Estúdio" }).click();
  await p.getByRole("button", { name: "Modelos" }).first().click();
  await botao(p, "Várias medidas").click();
  await p.getByRole("heading", { level: 1, name: "Vai e vem" }).or(cartao(p, "Vai e vem")).first().waitFor();
  if (await cartao(p, "Vai e vem").count()) await cartao(p, "Vai e vem").click();
  await guardado(p);
  await p.locator(".modelos-folha img").nth(1).waitFor();
  await p.getByRole("button", { name: "Quadrado", exact: true }).click();
  await p.locator(".modelos-folha img").nth(2).waitFor();
  await guardado(p);
  assert.deepEqual(noConjunto(pc).map((t) => t.dados.conjunto.medida).sort(), ["post", "quadrado", "story"]);
});

funcao("com a medida aberta na Foto por gravar, a peça abre na mesma e volta-se a ela", async (p, pc) => {
  await comecar(p, "Só texto", ["Story", "Post"], "Disco cheio");
  await guardado(p);
  await p.getByRole("button", { name: /^Acertar só esta: Story/ }).click();
  await p.locator(".foto-editor, .foto").first().waitFor();
  const guardar = pc.COMANDOS.foto_guardar;
  let falhou = 0;
  pc.COMANDOS.foto_guardar = () => { falhou++; throw { codigo: "outro", detalhe: "disco cheio" }; };
  await p.locator("button.foto-mais").click();
  await p.getByRole("menuitem", { name: "Camada vazia" }).click();
  await p.waitForTimeout(1500);
  await p.getByRole("button", { name: "Voltar ao Estúdio" }).click();
  if (await p.getByRole("button", { name: "Modelos" }).count() === 0) await p.getByRole("button", { name: /Sair|mesmo assim/i }).first().click();
  await p.getByRole("button", { name: "Modelos" }).first().click();
  await botao(p, "Várias medidas").click();
  await p.getByRole("heading", { level: 1, name: "Disco cheio" }).or(cartao(p, "Disco cheio")).first().waitFor();
  if (await cartao(p, "Disco cheio").count()) await cartao(p, "Disco cheio").click();
  await p.locator(".modelos-folha img").nth(1).waitFor();
  assert.ok(falhou > 0, "a gravação não chegou a falhar");
  // Ao voltar lê-se outra vez, e o aviso só se diz depois de se tentar gravar: espera-se por ele, e tem de ficar.
  await p.getByRole("alert").first().waitFor();
  await p.waitForTimeout(1500);
  assert.ok((await p.getByRole("alert").allTextContents()).some((x) => x.includes("não se conseguiu guardar")), `não se disse que ficou por gravar: ${await p.getByRole("alert").allTextContents()}`);
  pc.COMANDOS.foto_guardar = guardar;
  await p.getByRole("button", { name: /^Acertar só esta: Story/ }).click();
  await p.locator(".foto-editor, .foto").first().waitFor();
});

funcao("abrir uma medida na Foto com a gravação de todas a correr não traz de volta o texto antigo", async (p, pc) => {
  await comecar(p, "Só texto", ["Story", "Post"], "Cruzados");
  await guardado(p);
  const preparar = pc.COMANDOS.modelos_preparar;
  let soltar, chegou;
  const espera = new Promise((ok) => { soltar = ok; });
  const aMeio = new Promise((ok) => { chegou = ok; });
  pc.COMANDOS.modelos_preparar = async (a) => { chegou(); await espera; return preparar(a); };
  await p.getByRole("textbox", { name: "Título", exact: true }).fill("Agosto");
  await p.getByRole("textbox", { name: "Título", exact: true }).blur();
  await aMeio;
  await p.getByRole("button", { name: "Voltar ao Estúdio" }).click();
  await p.getByRole("button", { name: "Foto", exact: true }).or(p.getByRole("button", { name: /^Foto/ })).first().click();
  await p.getByRole("button", { name: /Cruzados/ }).first().click();
  await p.locator(".foto-editor, .foto").first().waitFor();
  await p.getByText("Camadas", { exact: true }).first().waitFor();
  soltar();
  await p.waitForTimeout(4000);
  for (const t of noConjunto(pc)) assert.equal((await camadas(t.caminho)).camadas.find((c) => c.nome === "Título").texto.texto, "Agosto", t.dados.conjunto.medida);
  // O que ficou aberto era o de antes: larga-se, para a Foto não o gravar por cima.
  assert.equal(await p.getByText("Camadas", { exact: true }).count(), 0, "a Foto continua com a versão antiga aberta");
});

funcao("na Foto, um texto que não cabe avisa antes de exportar e antes de entregar", async (p, pc) => {
  await cartao(p, "Só texto").click();
  await botao(p, "Começar com uma peça do meu trabalho").click();
  await janela(p).getByRole("button", { name: /Peça inventada/ }).click();
  await janela(p).getByRole("checkbox", { name: /Post/ }).check();
  await janela(p).getByRole("button", { name: "Começar um trabalho" }).click();
  await guardado(p);
  await p.getByRole("textbox", { name: "Título", exact: true }).fill("Uma frase grande de mais para esta caixa que antes perdia as últimas palavras sem ninguém dar por isso e que dura três semanas inteiras ".repeat(4));
  await p.getByRole("textbox", { name: "Título", exact: true }).blur();
  await guardado(p);
  await p.getByRole("button", { name: /Acertar e entregar esta|Acertar só esta: Story/ }).first().click();
  for (const [abrir, seguir] of [["Exportar", "Escolher onde gravar"], ["Entregar para aprovação", "Entregar para aprovação"]]) {
    await botao(p, abrir).click();
    await janela(p).getByText("Há um texto que não cabe na caixa").waitFor();
    assert.ok(await janela(p).getByRole("button", { name: seguir, exact: true }).isDisabled(), `${abrir}: deixava seguir sem se dizer que sim`);
    await p.screenshot({ path: path.join(CAPTURAS, `modelos-foto-aviso-${abrir.split(" ")[0]}.png`) });
    await janela(p).getByLabel("Já vi, sai assim mesmo").check();
    assert.ok(await janela(p).getByRole("button", { name: seguir, exact: true }).isEnabled(), `${abrir}: não deixa seguir depois de aceitar`);
    await p.keyboard.press("Escape");
    await janela(p).waitFor({ state: "detached" });
  }
  assert.deepEqual(existsSync(pc.falso.exportar) ? readdirSync(pc.falso.exportar) : [], []);
}, { antes: (pc) => { pc.falso.fila = [{ id: "p1", titulo: "Peça inventada", tipo: "Stories", tipo_codigo: "stories", e_video: false, estado: "por_fazer", prazo: "2027-01-15", destinos: ["instagram_stories"], marca: "aurora", notas: [], resumo: "" }]; } });

funcao("tudo com o teclado: escolher, começar e fechar com Esc", async (p) => {
  await cartao(p, "Só texto").focus();
  await p.keyboard.press("Enter");
  await botao(p, "Começar um trabalho").focus();
  await p.keyboard.press("Enter");
  await janela(p).waitFor();
  await p.keyboard.press("Escape");
  await janela(p).waitFor({ state: "detached" });
});

for (const [codigo, tema] of [["pt", "claro"], ["en", "escuro"], ["fr", "claro"], ["it", "escuro"], ["es", "claro"]])
  funcao(`os três ecrãs em ${codigo}, tema ${tema}`, async (p) => {
    await p.locator(".topo-lingua").selectOption(codigo);
    if ((await p.evaluate(() => document.documentElement.dataset.tema)) !== tema) await p.locator(".topo-tema").click();
    const ver = async (nome) => {
      const mau = await p.evaluate(() => {
        const sobra = [...document.querySelectorAll(".modelos *")].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX === "visible" && e.clientWidth > 0 && e.children.length === 0).map((e) => e.textContent.slice(0, 60));
        return { chaves: document.body.innerText.match(/\b(md|tam|f|vt|m)\.[a-z_]+[a-z_.]*/g), larga: document.documentElement.scrollWidth > document.documentElement.clientWidth, sobra };
      });
      assert.deepEqual(mau, { chaves: null, larga: false, sobra: [] }, nome);
      if (process.env.HN_AXE) {
        await p.addScriptTag({ path: process.env.HN_AXE });
        const v = await p.evaluate(async () => (await window.axe.run(document.querySelector(".modelos"), { runOnly: ["wcag2a", "wcag2aa"] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 3).map((n) => n.target).join(" | ")}`));
        assert.deepEqual(v, [], `axe, ${nome}`);
      }
      await p.screenshot({ path: path.join(CAPTURAS, `modelos-${nome}-${codigo}.png`) });
    };
    await p.locator(".modelos-cartao").first().waitFor();
    await ver("lista");
    await p.locator(".modelos-detalhe .botao-principal").click();
    await janela(p).locator("input[type=checkbox]:not(:checked)").first().check();
    await ver("comecar");
    await janela(p).locator(".botao-principal").click();
    await p.locator(".modelos-folha img").nth(1).waitFor();
    await ver("medidas");
  });

funcao("num ecrã pequeno (1024 × 700) nada sai fora", async (p) => {
  await p.locator(".modelos-cartao").first().waitFor();
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  await p.screenshot({ path: path.join(CAPTURAS, "modelos-pequeno.png") });
}, { ecra: { width: 1024, height: 700 } });

// ── O Vetor ──
/** Abre um trabalho num motor à parte, muda-o e grava-o: é o que se faria na Foto ou no Vetor. */
async function mexer(c, ferramenta, passos) {
  const m = new Motor(ferramenta === "foto" ? process.env.HN_FOTO : process.env.HN_VETOR);
  try {
    await m.pedir({ pedido: "abrir", caminho: c, nomeDaCamada: "x", vista: { x: 0, y: 0, zoom: 1, largura: 100, altura: 100 } });
    await passos(ferramenta === "foto" ? async (id, params) => (await m.pedir({ pedido: "fazer", passos: [{ id, params }] })).v.estado : async (id, p) => (await m.pedir({ pedido: "fazer", id, p })).v.resultado, m);
    await m.pedir({ pedido: "guardar", caminho: c });
  } finally { m.parar(); }
}
const daMedida = (pc, medida, f = "foto") => noConjunto(pc, f).find((t) => t.dados.conjunto.medida === medida).caminho;

funcao("uma selecção esquecida não parte as camadas, e o que está escondido numa medida também muda", async (p, pc) => {
  await guardarModelo(p, "Cartaz", { nome: "Com selecção" });
  await botao(p, "Guardar modelo").click();
  await comecar(p, "Com selecção", ["Story", "Quadrado"], "Escondidos");
  await guardado(p);
  for (const m of ["story", "quadrado"]) {
    const e = await camadas(daMedida(pc, m));
    assert.equal(e.seleccao, null, `${m}: ficou uma selecção`);
    const r = e.camadas.find((c) => c.nome === "Retrato").limites;
    assert.ok(Math.abs(r[2] - r[3]) <= 2, `${m}: o retrato partiu-se: ${r}`);
  }
  await mexer(daMedida(pc, "quadrado"), "foto", async (f) => {
    const { camadas: v } = await f("select.rect", { x: 0, y: 0, width: 50, height: 50 });
    for (const n of ["Título", "Retrato"]) await f("layer.setProps", { layer: v.find((c) => c.nome === n).id, visible: false });
  });
  const titulo = p.getByRole("textbox", { name: "Título", exact: true });
  await titulo.fill("Curso de Julho");
  await titulo.blur();
  await guardado(p);
  await p.getByRole("button", { name: "Trocar: Retrato" }).click();
  await guardado(p);
  for (const m of ["story", "quadrado"]) {
    const e = await camadas(daMedida(pc, m));
    const [t, r] = ["Título", "Retrato"].map((n) => e.camadas.find((c) => c.nome === n));
    assert.equal(t.texto.texto ?? t.texto, "Curso de Julho", m);
    assert.equal(r.id, conjuntoNoDisco(pc, m).partes.find((x) => x.nome === "Retrato").id, `${m}: a fotografia não foi trocada`);
    assert.deepEqual([t.visivel, r.visivel], m === "story" ? [true, true] : [false, false], `${m}: deixou de estar como estava`);
    assert.equal(e.seleccao, null, m);
  }
}, { antes: async (pc) => {
  const c = await trabalhoDaFoto(pc);
  // Só numa camada de píxeis é que a selecção manda no que se mexe.
  await mexer(c, "foto", async (f) => f("layer.rasterize.layer", { layer: (await f("select.all", {})).camadas.find((x) => x.nome === "Retrato").id }));
  await mexer(c, "foto", (f) => f("select.rect", { x: 300, y: 500, width: 200, height: 200 }));
  assert.ok((await camadas(c)).seleccao, "o ensaio precisa de uma selecção gravada");
} });
const conjuntoNoDisco = (pc, medida, f = "foto") => noConjunto(pc, f).find((t) => t.dados.conjunto.medida === medida).dados.conjunto;

funcao("a medida que se junta depois fica como se tivesse nascido com as outras, e avisa do mesmo", async (p, pc) => {
  const TODAS_AS_MEDIDAS = { Story: "story", Post: "post", Quadrado: "quadrado", Deitad: "deitada" };
  const como = async (titulo) => {
    const v = {};
    for (const [n, m] of Object.entries(TODAS_AS_MEDIDAS)) {
      const t = noConjunto(pc).find((x) => x.dados.conjunto.titulo === titulo && x.dados.conjunto.medida === m);
      v[n] = (await camadas(t.caminho)).camadas.map((c) => [c.nome, c.limites]);
    }
    return v;
  };
  const avisos = () => p.locator(".modelos-lado > li").evaluateAll((v) => v.map((l) => [...l.querySelectorAll(".modelos-avisos li, .chip")].map((x) => x.textContent)));
  await comecar(p, "Cartaz", TODAS, "Juntas");
  await guardado(p);
  await p.locator(".modelos-folha img").nth(3).waitFor();
  const eram = await avisos();
  await botao(p, "Outras peças").click();
  await botao(p, "Começar de um modelo").click();
  await comecar(p, "Cartaz", ["Deitad", "Quadrado"], "Aos poucos");
  await guardado(p);
  for (const [i, n] of ["Post", "Story"].entries()) { await p.getByRole("button", { name: n, exact: true }).click(); await p.locator(".modelos-folha img").nth(2 + i).waitFor(); await guardado(p); }
  assert.deepEqual(await avisos(), eram);
  const [a, b] = [await como("Juntas"), await como("Aos poucos")];
  for (const n of Object.keys(a)) for (const [i, [nome, l]] of a[n].entries()) {
    if (nome !== "Retrato") continue;
    const m = b[n][i][1];
    assert.ok(Math.abs(l[2] - m[2]) <= 3 && Math.abs(l[3] - m[3]) <= 3, `${n}: ${nome} ficou ${m} em vez de ${l}`);
  }
}, { antes: async (pc) => {
  const c = await trabalhoDaFoto(pc);
  const e = await camadas(c);
  const para = path.join(pc.pasta, "Modelos", "Cartaz.hnfoto");
  copyFileSync(c, para);
  const partes = e.camadas.map((x) => ({ id: x.id, nome: x.nome, tipo: x.nome === "Título" ? "texto" : "imagem", papel: { Título: "texto", Fundo: "fundo", Retrato: "imagem", Logótipo: "preso" }[x.nome], muda: x.nome !== "Logótipo" }));
  pc.escrever(para, { nome: "Cartaz", ferramenta: "foto", marca: null, medidas: ["story", "post", "quadrado", "deitada"], largura: 1080, altura: 1350, partes, versao: 1, guardado_em: "2026-01-05T10:00:00Z", miniatura: null });
} });

funcao("uma fotografia toda escondida pela máscara troca-se com o tamanho que tinha", async (p, pc) => {
  await guardarModelo(p, "Cartaz", { nome: "Escondida" });
  await botao(p, "Guardar modelo").click();
  await comecar(p, "Escondida", ["Post", "Quadrado"], "Máscaras");
  await guardado(p);
  const retrato = async () => (await camadas(daMedida(pc, "quadrado"))).camadas.find((c) => c.nome === "Retrato");
  const era = (await retrato()).limites;
  await mexer(daMedida(pc, "quadrado"), "foto", async (f) => f("layer.layerMask.hideAll", { layer: (await f("select.all", {})).camadas.find((c) => c.nome === "Retrato").id }));
  await p.getByRole("button", { name: "Trocar: Retrato" }).click();
  await guardado(p);
  assert.deepEqual(await p.getByRole("alert").allTextContents(), []);
  const l = (await retrato()).limites;
  assert.ok(Math.abs(l[3] - era[3]) <= 3 && l[2] >= era[2] - 3, `ficou ${l}, e a moldura era ${era}`);
}, { antes: trabalhoDaFoto });

funcao("mudar de ideias em «Guardar como» não deixa nada do modelo anterior", async (p) => {
  await guardarModelo(p, "Cartaz", { nome: "Campanha", marca: "Aurora Inventada" });
  const parte = (n) => p.locator(".modelos-forma .modelos-partes").getByLabel(n, { exact: true });
  await parte("Título").selectOption("preso");
  await janelaDeMedidas(p, "Story").setChecked(true);
  await botao(p, "Guardar modelo").click();
  await cartao(p, "Campanha").waitFor();
  await guardarModelo(p, "Cartaz");
  const estado = async () => [await p.getByLabel("Nome", { exact: true }).inputValue(), await p.getByRole("combobox", { name: "Marca", exact: true }).inputValue(), await parte("Título").inputValue(), await janelaDeMedidas(p, "Story").isChecked()];
  const era = await estado();
  const como = p.getByRole("combobox", { name: /Guardar como/ });
  await como.selectOption({ index: 1 });
  const outro = await estado();
  assert.deepEqual([outro[0], outro[2], outro[3]], ["Campanha", "preso", true]);
  await como.selectOption({ index: 0 });
  assert.deepEqual(await estado(), era);
}, { antes: trabalhoDaFoto });
const janelaDeMedidas = (p, n) => p.locator(".modelos-medidas").getByRole("checkbox", { name: new RegExp(n, "i") });

funcao("trocar a imagem, sair e falhar: ao voltar diz-se", async (p, pc) => {
  await comecar(p, "Título e fotografia", ["Story", "Post"], "Sair já");
  await guardado(p);
  let deixa;
  pc.COMANDOS.modelos_preparar = () => new Promise((_, nao) => { deixa = () => nao({ codigo: "outro", detalhe: "disco cheio" }); });
  await p.getByRole("button", { name: "Trocar: Fotografia" }).click();
  while (!deixa) await p.waitForTimeout(50);
  await p.getByRole("button", { name: "Modelos" }).first().click();
  await p.locator(".modelos-campos").waitFor({ state: "detached" });
  deixa();
  await p.waitForTimeout(500);
  await botao(p, "Várias medidas").click();
  await ha(p, "Não consegui: disco cheio");
});

funcao("a gravação que falha já com outra peça aberta diz-se ao voltar à primeira", async (p, pc) => {
  await comecar(p, "Só texto", ["Story", "Post"], "Primeira");
  await guardado(p);
  const preparar = pc.COMANDOS.modelos_preparar;
  let deixa;
  pc.COMANDOS.modelos_preparar = () => new Promise((_, nao) => { deixa = () => { pc.COMANDOS.modelos_preparar = preparar; nao({ codigo: "outro", detalhe: "disco cheio" }); }; });
  const titulo = p.getByRole("textbox", { name: "Título", exact: true });
  await titulo.fill("19,90 €");
  await titulo.blur();
  while (!deixa) await p.waitForTimeout(50);
  await p.getByRole("button", { name: "Modelos" }).first().click();
  await cartao(p, "Só texto").waitFor();
  // A segunda peça começa com a primeira ainda por gravar.
  await comecar(p, "Só texto", ["Story", "Post"], "Segunda");
  await p.waitForTimeout(1500);
  deixa();
  await guardado(p);
  assert.deepEqual(await p.getByRole("alert").allTextContents(), [], "a falha é da outra peça");
  await botao(p, "Outras peças").click();
  await cartao(p, "Primeira").click();
  await ha(p, "Não consegui: disco cheio");
});

funcao("escrever e carregar logo em «Exportar todas» exporta com o texto novo", async (p, pc) => {
  await comecar(p, "Só texto", ["Story", "Post"], "Depressa");
  await guardado(p);
  await p.getByRole("textbox", { name: "Título", exact: true }).fill("Agosto");
  const b = await botao(p, "Exportar todas").boundingBox();
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await p.mouse.down();
  await p.waitForTimeout(150);
  await p.mouse.up();
  await ha(p, "Saida");
  assert.equal(readdirSync(pc.falso.exportar).length, 2);
  for (const t of noConjunto(pc)) assert.equal((await camadas(t.caminho)).camadas.find((c) => c.nome === "Título").texto.texto, "Agosto");
});

funcao("abrir na Foto a partir de uma lista de antes da troca não traz de volta a ficha antiga", async (p, pc) => {
  await comecar(p, "Título e fotografia", ["Story", "Post"], "Lista velha");
  await guardado(p);
  const trocar = pc.COMANDOS.modelos_trocar;
  let soltar, chegou;
  const espera = new Promise((ok) => { soltar = ok; });
  const aMeio = new Promise((ok) => { chegou = ok; });
  pc.COMANDOS.modelos_trocar = async (a) => { chegou(); await espera; return trocar(a); };
  await p.getByRole("button", { name: "Trocar: Fotografia" }).click();
  await aMeio;
  await p.getByRole("button", { name: "Voltar ao Estúdio" }).click();
  await p.getByRole("button", { name: "Foto", exact: true }).or(p.getByRole("button", { name: /^Foto/ })).first().click();
  await p.getByRole("button", { name: /Lista velha/ }).first().waitFor();
  soltar();
  await p.waitForTimeout(3000);
  await p.getByRole("button", { name: /Lista velha/ }).first().click();
  await p.getByText("Camadas", { exact: true }).first().waitFor();
  await p.getByRole("button", { name: /^Esconder/ }).first().click();
  await p.waitForTimeout(4000);
  for (const t of noConjunto(pc)) {
    const id = t.dados.conjunto.partes.find((x) => x.nome === "Fotografia").id;
    assert.ok((await camadas(t.caminho)).camadas.some((c) => c.id === id), `${t.dados.conjunto.medida}: a ficha aponta para uma camada que já não existe`);
  }
});

funcao("a fotografia trocada guarda os filtros; inclinada, não se troca em nenhuma medida e diz-se", async (p, pc) => {
  await guardarModelo(p, "Cartaz", { nome: "Com filtro" });
  await botao(p, "Guardar modelo").click();
  await comecar(p, "Com filtro", ["Post", "Quadrado"], "Filtros");
  await guardado(p);
  const retrato = async (m) => (await camadas(daMedida(pc, m))).camadas.find((c) => c.nome === "Retrato");
  const trocar = p.getByRole("button", { name: "Trocar: Retrato" });
  const presa = { transparency: false, pixels: false, position: true, all: false };
  await mexer(daMedida(pc, "post"), "foto", async (f) => f("layer.setProps", { layer: (await f("select.all", {})).camadas.find((c) => c.nome === "Retrato").id, locks: presa }));
  await trocar.click();
  await guardado(p);
  assert.deepEqual([(await retrato("post")).trancas.posicao, (await retrato("quadrado")).trancas.posicao], [true, false]);
  for (const m of ["post", "quadrado"]) assert.deepEqual((await retrato(m)).filtros.map((f) => [f.command, f.params.radius]), [["filter.blur.gaussianBlur", 6]], m);
  await mexer(daMedida(pc, "quadrado"), "foto", async (f) => f("edit.transform", { layer: (await f("select.all", {})).camadas.find((c) => c.nome === "Retrato").id, rotate: 15 }));
  const eram = noConjunto(pc).map((t) => readFileSync(t.caminho));
  await trocar.click();
  await ha(p, "está inclinada ou deformada");
  assert.ok(noConjunto(pc).every((t, i) => readFileSync(t.caminho).equals(eram[i])), "mudou uma medida");
}, { antes: async (pc) => mexer(await trabalhoDaFoto(pc), "foto", async (f) => {
  await f("layer.select", { layer: (await f("select.all", {})).camadas.find((c) => c.nome === "Retrato").id });
  await f("filter.blur.gaussianBlur", { radius: 6 });
}) });

funcao("abrir no editor a meio de trocar os ficheiros espera, e abre já o novo", async (p, pc) => {
  await comecar(p, "Só texto", ["Story", "Post"], "Preço novo");
  await guardado(p);
  const trocar = pc.COMANDOS.modelos_trocar;
  let soltar, chegou;
  const espera = new Promise((ok) => { soltar = ok; });
  const aMeio = new Promise((ok) => { chegou = ok; });
  pc.COMANDOS.modelos_trocar = async (a) => { chegou(); await espera; return trocar(a); };
  const titulo = p.getByRole("textbox", { name: "Título", exact: true });
  await titulo.fill("19,90 €");
  await titulo.blur();
  await aMeio;
  await p.getByRole("button", { name: "Voltar ao Estúdio" }).click();
  await p.getByRole("button", { name: "Foto", exact: true }).or(p.getByRole("button", { name: /^Foto/ })).first().click();
  await p.getByRole("button", { name: /Preço novo/ }).first().click();
  await p.waitForTimeout(1500);
  assert.equal(await p.getByText("Camadas", { exact: true }).count(), 0, "abriu com os ficheiros a meio de trocar");
  soltar();
  await p.getByText("Camadas", { exact: true }).first().waitFor();
  await p.getByRole("button", { name: /^Esconder/ }).first().click();
  await p.waitForTimeout(4000);
  for (const t of noConjunto(pc)) assert.equal((await camadas(t.caminho)).camadas.find((c) => c.nome === "Título").texto.texto, "19,90 €", t.dados.conjunto.medida);
});

// Uma fotografia escondida já no modelo cabe na folha deitada, como caberia à vista.
for (const [ferramenta, original] of [["foto", "Cartaz"], ["vetor", "Desenho"]]) funcao(`${ferramenta === "foto" ? "Foto" : "Vetor"}: uma fotografia escondida encolhe como se estivesse à vista`, async (p, pc) => {
  const ler = async (c) => ferramenta === "foto" ? (await camadas(c)).camadas.find((x) => x.nome === "Retrato").limites : (await partesDoVetor(c)).escondidos.find((x) => x.nome === "Retrato").limites;
  const era = await ler(pc.COMANDOS[`${ferramenta}_trabalhos`]()[0].caminho);
  await guardarModelo(p, original, { nome: "Tapada" });
  await botao(p, "Guardar modelo").click();
  await comecar(p, "Tapada", ["Story", "Deitad"], "Tapadas");
  await guardado(p);
  const [story, deitada] = [await ler(daMedida(pc, "story", ferramenta)), await ler(daMedida(pc, "deitada", ferramenta))];
  const folha = ferramenta === "foto" ? await camadas(pc.COMANDOS.modelos_lista()[0].caminho) : await partesDoVetor(pc.COMANDOS.modelos_lista()[0].caminho);
  const escala = Math.min(1920 / folha.largura, 1080 / folha.altura);
  assert.ok(Math.abs(deitada[3] - era[3] * escala) < 3, `ficou ${deitada}, era ${era} numa folha de ${folha.largura} × ${folha.altura}; no story ${story}`);
  assert.ok(deitada[1] >= -1 && deitada[1] + deitada[3] <= 1081, `sai da folha: ${deitada}`);
}, { antes: async (pc) => {
  await (ferramenta === "foto" ? trabalhoDaFoto(pc) : trabalhoDoVetor(pc));
  await mexer(pc.COMANDOS[`${ferramenta}_trabalhos`]()[0].caminho, ferramenta, async (f, m) => ferramenta === "foto"
    ? f("layer.setProps", { layer: (await f("select.all", {})).camadas.find((c) => c.nome === "Retrato").id, visible: false })
    : f("object.setProps", { ids: [(await m.pedir({ pedido: "partes" })).v.partes.find((x) => x.nome === "Retrato").id], visible: false }));
}, vetor: ferramenta === "vetor" });

/** Um post com uma fotografia deitada de fundo, que passa dos dois lados da folha. */
const comFundoDeitado = (ferramenta) => async (pc) => {
  if (ferramenta === "foto") return mexer(await trabalhoDaFoto(pc), "foto", async (f) => {
    const id = (await f("select.all", {})).camadas.find((c) => c.nome === "Retrato").id;
    const l = (await f("edit.transform", { layer: id, scaleX: 400, scaleY: 400 })).camadas.find((c) => c.id === id).limites;
    await f("edit.transform", { layers: [id], matrix: [1, 0, 0, 1, 540 - l[0] - l[2] / 2, 675 - l[1] - l[3] / 2] });
  });
  await trabalhoDoVetor(pc);
  await mexer(path.join(pc.pasta, "Vetor", "Desenho.hnvetor"), "vetor", async (f, m) => f("object.transform", { ids: [(await m.pedir({ pedido: "partes" })).v.partes.find((x) => x.nome === "Retrato").id], matrix: [4, 0, 0, 4, 540 - 4 * 540, 675 - 4 * 720] }));
};
for (const [ferramenta, original] of [["foto", "Cartaz"], ["vetor", "Desenho"]]) funcao(`${ferramenta === "foto" ? "Foto" : "Vetor"}: um fundo trocado enche a folha, e não o que o antigo tinha para fora dela`, async (p, pc) => {
  await guardarModelo(p, original, { nome: "De fundo" });
  await botao(p, "Guardar modelo").click();
  await comecar(p, "De fundo", ["Post", "Quadrado"], "Fundos");
  await guardado(p);
  for (let i = 0; i < 2; i++) { await p.getByRole("button", { name: "Trocar: Retrato" }).click(); await guardado(p); }
  assert.deepEqual(await p.getByRole("alert").allTextContents(), []);
  for (const [m, l, a] of [["post", 1080, 1350], ["quadrado", 1080, 1080]]) {
    const c = daMedida(pc, m, ferramenta);
    const v = ferramenta === "foto" ? (await camadas(c)).camadas.find((x) => x.nome === "Retrato").limites : (await partesDoVetor(c)).partes.find((x) => x.nome === "Retrato").limites;
    assert.ok(Math.abs(v[2] - Math.max(l, a * 4 / 3)) < 3 && Math.abs(v[3] - Math.max(a, l * 3 / 4)) < 3, `${m}: ${v}`);
  }
}, { antes: comFundoDeitado(ferramenta) });

funcao("Vetor: uma fotografia inclinada não se troca, e diz-se", async (p, pc) => {
  await guardarModelo(p, "Desenho", { nome: "Inclinada" });
  await botao(p, "Guardar modelo").click();
  await comecar(p, "Inclinada", ["Post", "Quadrado"], "De lado");
  await guardado(p);
  const eram = noConjunto(pc, "vetor").map((t) => readFileSync(t.caminho));
  assert.equal(eram.length, 2);
  await p.getByRole("button", { name: "Trocar: Retrato" }).click();
  await ha(p, "está inclinada ou deformada");
  assert.ok(noConjunto(pc, "vetor").every((t, i) => readFileSync(t.caminho).equals(eram[i])), "mudou uma medida");
}, { antes: async (pc) => {
  await trabalhoDoVetor(pc);
  await mexer(path.join(pc.pasta, "Vetor", "Desenho.hnvetor"), "vetor", async (f, m) => f("object.rotate", { ids: [(await m.pedir({ pedido: "partes" })).v.partes.find((x) => x.nome === "Retrato").id], angle: 15 }));
} });

async function trabalhoDoVetor(pc, pranchetas = 1) {
  const m = new Motor(process.env.HN_VETOR);
  const f = async (id, p) => (await m.pedir({ pedido: "fazer", id, p })).v.resultado;
  writeFileSync(path.join(pc.pasta, "retrato.png"), png(600, 600, [60, 120, 200]));
  await m.pedir({ pedido: "novo", largura: 1080, altura: 1350, vista: { x: 0, y: 0, zoom: 1, largura: 100, altura: 100 } });
  const fundo = await f("shape.rectangle", { x: 0, y: 0, width: 1080, height: 1350 });
  await f("paint.setFill", { ids: [fundo.id], color: "#fbe3ec" });
  await f("object.setProps", { ids: [fundo.id], name: "Fundo" });
  await f("select.none");
  await m.pedir({ pedido: "colocar", caminho: path.join(pc.pasta, "retrato.png"), params: { rect: [240, 420, 600, 600] } });
  let v = (await m.pedir({ pedido: "partes" })).v;
  await f("object.setProps", { ids: [v.partes[0].id], name: "Retrato" });
  const logo = await f("shape.rectangle", { x: 60, y: 60, width: 200, height: 100 });
  await f("object.setProps", { ids: [logo.id], name: "Logótipo" });
  const t = await f("text.create", { x: 90, y: 200, text: "Curso de Verão", size: 90, area: { width: 900, height: 180 } });
  await f("object.setProps", { ids: [t.id], name: "Título" });
  if (pranchetas > 1) await f("artboard.new", { x: 1200, y: 0, width: 300, height: 300 });
  const c = path.join(pc.pasta, "Vetor", "Desenho.hnvetor");
  await m.pedir({ pedido: "guardar", caminho: c });
  m.parar();
  pc.escrever(c, { titulo: "Desenho", largura: 1080, altura: 1350, miniatura: null, origem: null });
}
async function partesDoVetor(c) {
  const m = new Motor(process.env.HN_VETOR);
  try { await m.pedir({ pedido: "abrir", caminho: c, vista: { x: 0, y: 0, zoom: 1, largura: 100, altura: 100 } }); return (await m.pedir({ pedido: "partes" })).v; } finally { m.parar(); }
}
const parte = (v, nome) => v.partes.find((q) => q.nome === nome);

funcao("Vetor: guardar como modelo, quatro medidas, texto, cor e imagem, e exportar", async (p, pc) => {
  await guardarModelo(p, "Desenho", { nome: "Modelo do Vetor", marca: "Aurora Inventada" });
  await botao(p, "Guardar modelo").click();
  await cartao(p, "Modelo do Vetor").waitFor();
  const [m] = pc.COMANDOS.modelos_lista();
  const original = readFileSync(m.caminho);
  await comecar(p, "Modelo do Vetor", TODAS, "Vetorial");
  await guardado(p);
  await p.locator(".modelos-folha img").nth(3).waitFor();
  const cabem = await p.locator(".modelos-avisos li").allTextContents();
  assert.deepEqual(cabem.filter((a) => /não cabe|esticad/.test(a)), []);
  for (const t of noConjunto(pc, "vetor")) {
    const v = await partesDoVetor(t.caminho);
    const l = parte(v, "Logótipo");
    assert.ok(Math.abs(l.limites[2] / l.limites[3] - 2) < 0.02, `logótipo esticado: ${l.limites}`);
    assert.ok(Math.abs(l.limites[0] - 60) < 1.5 && Math.abs(l.limites[1] - 60) < 1.5, `${t.dados.conjunto.medida}: fora do canto: ${l.limites}`);
    assert.ok(l.trancado, "o logótipo devia estar preso");
    const f = parte(v, "Fundo").limites;
    assert.ok(f[0] <= 1 && f[1] <= 1 && f[0] + f[2] >= v.largura - 1 && f[1] + f[3] >= v.altura - 1, `o fundo não enche: ${f}`);
  }
  await p.screenshot({ path: path.join(CAPTURAS, "modelos-vetor.png"), fullPage: true });
  const antes = Object.fromEntries(await Promise.all(noConjunto(pc, "vetor").map(async (t) => [t.caminho, parte(await partesDoVetor(t.caminho), "Retrato")])));
  for (let i = 0; i < 2; i++) { await p.getByRole("button", { name: "Trocar: Retrato" }).click(); await guardado(p); }
  for (const t of noConjunto(pc, "vetor")) {
    const r = parte(await partesDoVetor(t.caminho), "Retrato");
    assert.ok(Math.abs(r.limitesDaImagem[2] / r.limitesDaImagem[3] - 4 / 3) < 0.02, `esticada: ${r.limitesDaImagem}`);
    r.limites.forEach((x, i) => assert.ok(Math.abs(x - antes[t.caminho].limites[i]) < 2, `moldura ${r.limites} em vez de ${antes[t.caminho].limites}`));
    assert.equal(r.indice, antes[t.caminho].indice, "mudou de lugar na pilha");
  }
  const titulo = p.getByRole("textbox", { name: "Título", exact: true });
  await titulo.fill("Uma frase grande de mais para esta caixa, que antes perdia as últimas palavras sem ninguém dar por isso: dura três semanas");
  await titulo.blur();
  await ha(p, "não cabe na caixa: faltam palavras na imagem");
  await guardado(p);
  assert.ok(await botao(p, "Exportar todas").isDisabled());
  await titulo.fill("Curso de Julho");
  await titulo.blur();
  await guardado(p);
  await botao(p, "Exportar todas").click();
  await ha(p, "Saida");
  assert.deepEqual(readdirSync(pc.falso.exportar).map((f) => pngDe(path.join(pc.falso.exportar, f)).join("x")).sort(), ["1080x1080", "1080x1350", "1080x1920", "1920x1080"]);
  for (const f of readdirSync(pc.falso.exportar)) copyFileSync(path.join(pc.falso.exportar, f), path.join(CAPTURAS, `vetor-${f}`));
  await p.getByText("Exportado", { exact: true }).waitFor();
  await titulo.fill("Curso de Agosto");
  await titulo.blur();
  await guardado(p);
  assert.equal(await p.getByText("Exportado", { exact: true }).count(), 0, "o que está na pasta ainda diz Julho");
  assert.ok(original.equals(readFileSync(m.caminho)), "o modelo mudou");
}, { antes: (pc) => trabalhoDoVetor(pc), vetor: true });
funcao("Vetor: em milímetros sai com os píxeis que o ecrã diz, e um grupo trancado deixa-se mudar", async (p, pc) => {
  await guardarModelo(p, "Pequeno", { nome: "Pequeno" });
  // Trancados, propõem-se como presos.
  for (const n of ["Título", "Retrato"]) await p.locator(".modelos-forma .modelos-partes").getByLabel(n, { exact: true }).selectOption("muda");
  await botao(p, "Guardar modelo").click();
  await comecar(p, "Pequeno", ["Quadrado", "Post"], "Pequenos");
  await guardado(p);
  await p.locator(".modelos-folha img").nth(1).waitFor();
  await p.getByRole("button", { name: "Trocar: Retrato" }).click();
  await guardado(p);
  await p.getByRole("textbox", { name: "Título", exact: true }).fill("Novo");
  await p.getByRole("textbox", { name: "Título", exact: true }).blur();
  await guardado(p);
  assert.equal(await p.getByRole("alert").count(), 0);
  for (const t of noConjunto(pc, "vetor")) { const v = await partesDoVetor(t.caminho); assert.equal(parte(v, "Título").texto, "Novo"); const [selo] = v.escondidos; assert.ok(selo.trancado && Math.abs(selo.limites[2] / v.largura - 30 / ((100 / 25.4) * 72)) < 0.01 && selo.limites[1] + selo.limites[3] <= v.altura, `o escondido ficou em ${selo.limites}`); assert.ok(parte(v, "Cartão").trancado && parte(v, "Retrato").dentroDe === parte(v, "Cartão").id); }
  await botao(p, "Exportar todas").click();
  await ha(p, "Saida");
  assert.deepEqual(readdirSync(pc.falso.exportar).map((f) => pngDe(path.join(pc.falso.exportar, f)).join("x")).sort(), ["1080x1080", "1080x1350"]);
}, { vetor: true, antes: async (pc) => {
  const m = new Motor(process.env.HN_VETOR);
  const f = async (id, p) => (await m.pedir({ pedido: "fazer", id, p })).v.resultado;
  writeFileSync(path.join(pc.pasta, "retrato.png"), png(600, 600, [60, 120, 200]));
  const lado = (100 / 25.4) * 72;
  await m.pedir({ pedido: "novo", largura: lado, altura: lado, vista: { x: 0, y: 0, zoom: 1, largura: 100, altura: 100 } });
  await m.pedir({ pedido: "colocar", caminho: path.join(pc.pasta, "retrato.png"), params: { rect: [60, 100, 120, 120] } });
  const r = (await m.pedir({ pedido: "partes" })).v.partes[0].id;
  await f("object.setProps", { ids: [r], name: "Retrato" });
  const t = await f("text.create", { x: 20, y: 20, text: "Olá", size: 24, area: { width: 200, height: 50 } });
  await f("object.setProps", { ids: [t.id], name: "Título" });
  await f("select.set", { ids: [r, t.id] });
  const g = await f("object.group");
  await f("object.setProps", { ids: [g.id], name: "Cartão" });
  await f("object.setProps", { ids: [t.id, g.id], locked: true });
  const selo = await f("shape.rectangle", { x: 240, y: 240, width: 30, height: 30 });
  await f("object.setProps", { ids: [selo.id], name: "Selo", visible: false, locked: true });
  const c = path.join(pc.pasta, "Vetor", "Pequeno.hnvetor");
  await m.pedir({ pedido: "guardar", caminho: c });
  m.parar();
  pc.escrever(c, { titulo: "Pequeno", largura: lado, altura: lado, miniatura: null, origem: null });
} });
funcao("Vetor: o texto guarda as cores, a imagem trocada guarda os efeitos, o escondido muda e a letra que falta avisa", async (p, pc) => {
  await guardarModelo(p, "Desenho", { nome: "Rico" });
  await botao(p, "Guardar modelo").click();
  await comecar(p, "Rico", ["Post", "Quadrado"], "Ricos");
  await guardado(p);
  await ha(p, "A letra «Letra Inventada» não está neste computador");
  await mexer(daMedida(pc, "quadrado", "vetor"), "vetor", async (f, m) => {
    const v = (await m.pedir({ pedido: "partes" })).v;
    await f("object.setProps", { ids: ["Título", "Retrato"].map((n) => parte(v, n).id), visible: false });
    await f("object.setProps", { ids: [parte(v, "Retrato").id], locked: true });
  });
  const titulo = p.getByRole("textbox", { name: "Título", exact: true });
  await titulo.fill("Curso de Julho já");
  await titulo.blur();
  await guardado(p);
  for (let i = 0; i < 2; i++) { await p.getByRole("button", { name: "Trocar: Retrato" }).click(); await guardado(p); }
  assert.deepEqual(await p.getByRole("alert").allTextContents(), []);
  for (const m of ["post", "quadrado"]) await mexer(daMedida(pc, m, "vetor"), "vetor", async (f, motor) => {
    const { porMostrar } = (await motor.pedir({ pedido: "partes" })).v;
    const ids = Object.fromEntries(conjuntoNoDisco(pc, m, "vetor").partes.map((x) => [x.nome, x.id]));
    assert.deepEqual(["Título", "Retrato"].map((n) => porMostrar.some((x) => x.id === ids[n])), m === "post" ? [false, false] : [true, true], `${m}: deixou de estar como estava`);
    await f("object.setProps", { ids: [ids["Título"], ids.Retrato], visible: true });
    const v = (await motor.pedir({ pedido: "partes" })).v;
    assert.equal(parte(v, "Retrato").trancado, m === "quadrado", `${m}: a tranca não ficou como estava`);
    assert.equal(parte(v, "Título").texto, "Curso de Julho já", m);
    const t = (await f("document.node", { id: ids["Título"] }));
    const cores = JSON.stringify(t);
    assert.ok(/e60f7d/i.test(cores) || /0\.90/.test(cores), `${m}: perdeu a cor de uma palavra: ${cores.slice(0, 1500)}`);
    const r = await f("document.node", { id: parte(v, "Retrato").imagem });
    const j = JSON.stringify(r);
    assert.ok(/Multiply/i.test(j) && /0?\.5\b|\b50\b/.test(j), `${m}: perdeu a opacidade ou a mistura: ${j.slice(0, 1500)}`);
    assert.ok(/mask/i.test(j), `${m}: perdeu a máscara de opacidade: ${j.slice(0, 1500)}`);
    assert.ok(/drop.?shadow/i.test(j), `${m}: perdeu a sombra: ${j.slice(0, 1500)}`);
  });
}, { vetor: true, antes: async (pc) => {
  await trabalhoDoVetor(pc);
  await mexer(path.join(pc.pasta, "Vetor", "Desenho.hnvetor"), "vetor", async (f, m) => {
    const v = (await m.pedir({ pedido: "partes" })).v;
    const [t, r] = [parte(v, "Título").id, parte(v, "Retrato").id];
    await f("text.setRangeStyle", { id: t, start: 6, end: 8, fill: "#e60f7d" });
    await f("object.setProps", { ids: [r], opacity: 50, blend: "Multiply" });
    const tapa = await f("shape.ellipse", { x: 240, y: 420, width: 600, height: 600 });
    await f("paint.setFill", { ids: [tapa.id], color: "#ffffff" });
    await f("transparency.makeOpacityMask", { ids: [r, tapa.id] });
    await f("appearance.addEffect", { ids: [r], effect: "stylize.dropShadow" });
    const falta = await f("text.create", { x: 90, y: 1200, text: "Rodapé", size: 30, font: "Letra Inventada" });
    await f("object.setProps", { ids: [falta.id], name: "Rodapé" });
  });
} });
funcao("Vetor: se a leitura dos textos falhar uma vez, ainda se pode exportar", async (p, pc) => {
  await p.getByRole("button", { name: "Voltar ao Estúdio" }).click();
  await p.getByRole("button", { name: "Vetor", exact: true }).or(p.getByRole("button", { name: /^Vetor/ })).first().click();
  await p.getByRole("button", { name: /Desenho \d/ }).first().click();
  const exportar = p.getByRole("button", { name: "Exportar", exact: true }).first();
  await exportar.waitFor();
  const pedir = pc.COMANDOS.vetor_pedir;
  pc.COMANDOS.vetor_pedir = async (a) => { if (a.pedido.pedido === "partes") throw { codigo: "outro", detalhe: "passageiro" }; return pedir(a); };
  await exportar.click();
  await janela(p).getByRole("alert").waitFor();
  assert.ok(await janela(p).getByRole("button", { name: "Escolher onde gravar" }).isEnabled());
  pc.COMANDOS.vetor_pedir = pedir;
}, { antes: (pc) => trabalhoDoVetor(pc), vetor: true });

funcao("Vetor: sem fundo, o que sai é branco como no ecrã; e uma medida que não abre deixa-se corrigir", async (p, pc) => {
  await guardarModelo(p, "Desenho", { nome: "Sem fundo" });
  await botao(p, "Guardar modelo").click();
  await comecar(p, "Sem fundo", ["Story", "Quadrado"], "Folha branca");
  await guardado(p);
  await botao(p, "Exportar todas").click();
  await ha(p, "Saida");
  for (const f of readdirSync(pc.falso.exportar)) {
    const canto = await p.evaluate(async (b) => {
      const i = await createImageBitmap(await (await fetch(`data:image/png;base64,${b}`)).blob());
      const c = new OffscreenCanvas(i.width, i.height).getContext("2d");
      c.drawImage(i, 0, 0);
      return [...c.getImageData(3, 3, 1, 1).data];
    }, readFileSync(path.join(pc.falso.exportar, f)).toString("base64"));
    assert.deepEqual(canto, [255, 255, 255, 255], f);
  }
  await mexer(daMedida(pc, "story", "vetor"), "vetor", async (f) => f("artboard.new", { x: 1200, y: 0, width: 300, height: 300 }));
  await botao(p, "Ver as outras peças").or(p.getByRole("button", { name: /outras/i })).first().click();
  await p.getByRole("button", { name: /Folha branca/ }).click();
  await ha(p, "Este desenho tem 2 pranchetas.");
  await p.getByRole("button", { name: /Acertar.*: Story/ }).click();
  await p.getByRole("button", { name: "Exportar", exact: true }).first().waitFor();
}, { antes: async (pc) => {
  await trabalhoDoVetor(pc);
  await mexer(path.join(pc.pasta, "Vetor", "Desenho.hnvetor"), "vetor", async (f, m) => f("object.setProps", { ids: [(await m.pedir({ pedido: "partes" })).v.partes.find((x) => x.nome === "Fundo").id], visible: false }));
}, vetor: true });

funcao("Foto: uma fotografia cortada por um contorno conta pelo que se vê, e não enche a folha", async (p, pc) => {
  await guardarModelo(p, "Cartaz", { nome: "Contorno" });
  await botao(p, "Guardar modelo").click();
  await comecar(p, "Contorno", ["Post", "Deitad"], "Contornos");
  await guardado(p);
  const ver = async (m) => (await camadas(daMedida(pc, m))).camadas.find((c) => c.nome === "Retrato").visto;
  const [post, deitada] = [await ver("post"), await ver("deitada")];
  assert.ok(Math.abs(post[2] - 400) <= 2, `${post}`);
  assert.ok(Math.abs(deitada[2] - 400 * 0.8) <= 3 && deitada[1] >= 0 && deitada[1] + deitada[3] <= 1080, `na deitada ficou ${deitada}`);
}, { antes: async (pc) => mexer(await trabalhoDaFoto(pc), "foto", async (f) => {
  const id = (await f("select.all", {})).camadas.find((c) => c.nome === "Retrato").id;
  await f("select.deselect", {});
  const l = (await f("edit.transform", { layer: id, scaleX: 300, scaleY: 300 })).camadas.find((c) => c.id === id).limites;
  await f("edit.transform", { layers: [id], matrix: [1, 0, 0, 1, 540 - l[0] - l[2] / 2, 675 - l[1] - l[3] / 2] });
  await f("path.set", { path: { subpaths: [{ knots: [[340, 500], [740, 500], [740, 900], [340, 900]] }] } });
  await f("layer.vectorMask.currentPath", { layer: id });
}) });

funcao("Vetor: um desenho com duas pranchetas diz porque não serve", async (p) => {
  await botao(p, "Guardar um trabalho como modelo").click();
  await cartao(p, "Desenho").click();
  await ha(p, "Este desenho tem 2 pranchetas.");
}, { antes: (pc) => trabalhoDoVetor(pc, 2), vetor: true });

const so = process.argv[2];
const fila = testes.map((t, i) => [t, i]).filter(([t]) => !so || t.nome.includes(so));
await Promise.all(Array.from({ length: 2 }, async () => { for (let x; (x = fila.shift());) await correr(...x); }));
await navegador.close();
servidor.close();
for (const r of resultados) console.log(r.saltado ? `– ${r.nome} (saltado: falta HN_VETOR)` : `${r.ok ? "✓" : "✗"} ${r.nome}${r.ok ? "" : `\n    ${r.motivo.replaceAll("\n", "\n    ")}`}`);
const maus = resultados.filter((r) => r.ok === false).length;
console.log(`\n${resultados.filter((r) => r.ok).length} certos, ${maus} errados, ${resultados.filter((r) => r.saltado).length} saltados`);
process.exit(maus ? 1 : 0);
