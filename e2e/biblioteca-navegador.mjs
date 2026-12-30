// O módulo Biblioteca num navegador, sem o Tauri: cada função do ecrã usada com o rato ou o teclado, e o resultado conferido.
// O Hub, o Drive, as pastas e os ficheiros são inventados: aqui nunca se fala com os verdadeiros. A parte Rust tem os seus testes
// (src-tauri/src/hub/biblioteca/testes.rs), que incluem o que se troca com este ecrã.
//
//   npm run build && node e2e/biblioteca-navegador.mjs [parte do nome de um teste…]
//   HN_CAPTURAS: onde ficam as capturas. HN_AXE: caminho do axe.min.js. HN_FOTO e HN_VETOR: os motores verdadeiros, para provar que a
//   cópia abre mesmo nos módulos. Os três são opcionais, e o que ficar por provar sem eles diz-se no fim.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const CAPTURAS = process.env.HN_CAPTURAS ?? path.join(raiz, "e2e/capturas");
mkdirSync(CAPTURAS, { recursive: true });
const { chromium } = createRequire(import.meta.url)("playwright");

/** O mesmo que src-tauri/src/motores/processo.rs: vai uma linha, vêm 8 bytes de medidas, o JSON e os dados. */
class Motor {
  n = 0; resto = Buffer.alloc(0); espera = [];
  constructor(comando) {
    this.filho = spawn(comando, [], { stdio: ["pipe", "pipe", "ignore"] });
    this.filho.stdout.on("data", (b) => {
      this.resto = Buffer.concat([this.resto, b]);
      while (this.resto.length >= 8) {
        const [c, d] = [this.resto.readUInt32LE(0), this.resto.readUInt32LE(4)];
        if (this.resto.length < 8 + c + d) return;
        const v = JSON.parse(this.resto.subarray(8, 8 + c).toString());
        const dados = this.resto.subarray(8 + c, 8 + c + d);
        this.resto = this.resto.subarray(8 + c + d);
        const e = this.espera.shift();
        if (v.erro) e.nao(v.erro); else e.sim({ v: v.ok, dados });
      }
    });
  }
  pedir(pedido) { return new Promise((sim, nao) => { this.espera.push({ sim, nao }); this.filho.stdin.write(JSON.stringify({ ...pedido, n: this.n++ }) + "\n"); }); }
}
const MOTORES = { foto: process.env.HN_FOTO && new Motor(process.env.HN_FOTO), vetor: process.env.HN_VETOR && new Motor(process.env.HN_VETOR) };
const PASTA = mkdtempSync(path.join(tmpdir(), "hn-biblioteca-"));
writeFileSync(path.join(PASTA, "Desenho.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60" viewBox="0 0 120 60"><circle cx="30" cy="30" r="24" fill="#1f55e0"/><path d="M66 10h44v40H66z" fill="#2e9e5b"/></svg>');
writeFileSync(path.join(PASTA, "Foto 2.png"), readFileSync(path.join(raiz, "src-tauri/icons/32x32.png")));
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n ?? 0); return b; };
/** Os comandos dos motores, com o motor verdadeiro atrás. */
async function ponte(comando, a) {
  const [qual, fazer] = comando.split("_");
  const m = MOTORES[qual];
  if (fazer === "criar") {
    const caminho = path.join(PASTA, `${a.titulo} ${Date.now()}.hn${qual}`);
    await m.pedir({ pedido: "guardar", caminho });
    return { caminho, mexido_ms: Date.now(), dados: a.dados };
  }
  if (fazer === "guardar") return (await m.pedir({ pedido: "guardar", caminho: a.caminho })).v;
  if (fazer === "anotar") return null;
  const { v, dados } = await m.pedir(a.pedido);
  if (qual === "vetor") { const j = Buffer.from(JSON.stringify(v)); return Buffer.concat([u32(j.length), j, dados]); }
  return fazer === "pixeis" ? Buffer.concat([u32(v.largura), u32(v.altura), dados]) : v;
}

const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png" };
const servidor = http.createServer(async (req, res) => {
  const c = new URL(req.url, "http://x").pathname;
  if (c.startsWith("/ponte/")) {
    let corpo = "";
    for await (const b of req) corpo += b;
    try {
      const r = await ponte(c.slice(7), JSON.parse(corpo));
      const cru = Buffer.isBuffer(r);
      res.writeHead(200, { "content-type": cru ? "application/octet-stream" : "application/json" }).end(cru ? r : JSON.stringify(r ?? null));
    } catch (e) {
      res.writeHead(202, { "content-type": "application/json" }).end(JSON.stringify(e instanceof Error ? { codigo: "outro", detalhe: e.message } : e));
    }
    return;
  }
  const f = path.join(raiz, "dist", path.normalize(c === "/" ? "index.html" : c));
  if (!existsSync(f)) return void res.writeHead(404).end();
  res.writeHead(200, { "content-type": TIPOS[path.extname(f)] ?? "application/octet-stream" }).end(readFileSync(f));
});
await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));
const ENDERECO = `http://127.0.0.1:${servidor.address().port}/`;

/** Corre na página: um Tauri e um Hub a fingir. `window.falso` muda o que eles respondem e guarda o que se lhes pediu. */
function aFingir(opcoes) {
  const item = (id, nome, formato, mais = {}) => ({ id, nome, formato, especie: "ficheiro", mime: "", tamanho: 250_000, criado: "2026-01-05T09:30:00Z", modificado: "2026-02-05T09:30:00Z", no_drive: `https://drive.google.com/file/d/${id}/view`, caminho: [], pai: "raiz", ...mais });
  const pasta = (id, nome, pai = "raiz") => item(id, nome, "?", { especie: "pasta", tamanho: null, pai, no_drive: `https://drive.google.com/drive/folders/${id}` });
  const quem = { utilizador_id: "1", email: "ensaio@exemplo.pt", nome: "Ensaio", idioma: null };
  const muitos = Array.from({ length: 300 }, (_, i) => item(`m${i}`, `Imagem ${i + 1}.png`, "PNG", { pai: "cheia" }));
  const drive = {
    raiz: [pasta("camp", "Campanha Inventada"), pasta("cheia", "Muitas imagens"), pasta("vazia", "Por usar"),
      item("f10", "Foto 10.png", "PNG", { tamanho: 9_000_000 }), item("f2", "Foto 2.png", "PNG", { modificado: "2026-06-01T10:00:00Z" }), item("svg", "Desenho.svg", "SVG"), item("video", "Filme.mp4", "MP4", { tamanho: 80_000_000 }),
      item("som", "Locução.wav", "WAV"), item("folha", "Contas.xlsx", "XLSX"), item("zip", "Letras.zip", "ZIP"), item("doc", "Guião", "?", { especie: "do_google", tamanho: null }), item("privado", "Privada.jpg", "JPG"), item("solucos", "Soluços.jpg", "JPG")],
    camp: [pasta("fundo", "Fotografias", "camp"), item("cartaz", "Cartaz de verão.psd", "PSD", { pai: "camp" })],
    fundo: [item("praia", "Praia.jpg", "JPG", { pai: "fundo" })],
    cheia: muitos, vazia: [],
  };
  const F = (window.falso = {
    drive, quem: opcoes.semConta ? null : quem, erro: opcoes.erro ?? null, erroEm: {}, cortada: [], pasta: "C:\\Ensaio\\Biblioteca", existem: null, erroDaDescarga: null, resultado: null, porVer: [], demora: 30, demoraDoPercurso: 20, porVerDoPercurso: [],
    pedidos: [], copias: [], abertas: [], janelas: [], percursos: 0, parados: [], pedidas: [], aoMesmoTempo: 0, maximo: 0, solucos: 1, erroDaCopia: null, motores: [], importados: [], gravados: {}, seguirMotor: opcoes.motores, projectos: { "C:\\ultimo.hnproj": { ...opcoes.vazio, id: "p1", revisao: 3 } },
  });
  if (opcoes.ultimo) localStorage.setItem("hn-estudio.corte.ultimo-projecto", "C:\\ultimo.hnproj");
  const chamadas = {}, ouvintes = {}, paradas = new Set();
  let n = 0;
  const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const erro = (codigo, detalhe = "") => { throw { codigo, detalhe }; };
  const dizer = (evento, payload) => (ouvintes[evento] ?? []).forEach((h) => chamadas[h]?.({ event: evento, id: 0, payload }));
  const png = async (cor) => { const c = new OffscreenCanvas(160, 100); const x = c.getContext("2d"); x.fillStyle = cor; x.fillRect(20, 20, 120, 60); return (await c.convertToBlob()).arrayBuffer(); };
  const ver = (id) => ({ pastas: F.drive[id].filter((i) => i.especie === "pasta"), ficheiros: F.drive[id].filter((i) => i.especie !== "pasta") });
  const COMANDOS = {
    hub_retomar_sessao: () => F.quem,
    hub_entrar: () => (F.quem = quem),
    hub_fila: () => [{ id: "00000000-0000-4000-8000-000000000001", tipo: "Vídeo", titulo: "Peça inventada", estado: "por_fazer", prazo: "2026-12-31", resumo: "", destinos: [], redes: [], notas: [], faltaFilmar: [], e_video: true, marca: null, nota: null }],
    teste_ganchos: () => null,
    hub_biblioteca_pasta: async ({ id }) => {
      await espera(F.demoraDaPasta ?? 20);
      if (F.erro) erro(F.erro, F.erro === "hub" ? "Erro inventado 500" : "");
      const qual = id ?? "raiz";
      if (!F.drive[qual]) erro("nao_existe");
      return { id: qual, no_drive: `https://drive.google.com/drive/folders/${qual}`, ...ver(qual), pastas_cortadas: false, ficheiros_cortados: F.cortada.includes(qual) };
    },
    hub_biblioteca_percorrer: async ({ procuraId, id }) => {
      F.percursos++;
      if (F.erroDoPercurso) erro(F.erroDoPercurso);
      const r = { pastas: [], ficheiros: [], por_ver: F.porVerDoPercurso, parado: false };
      const fila = [[id ?? "raiz", []]];
      while (fila.length) {
        const [p, caminho] = fila.shift();
        await espera(F.demoraDoPercurso);
        if (paradas.has(procuraId)) return { ...r, parado: true };
        const v = ver(p);
        r.pastas.push(...v.pastas.map((i) => ({ ...i, caminho })));
        r.ficheiros.push(...v.ficheiros.map((i) => ({ ...i, caminho })));
        for (const x of v.pastas) fila.push([x.id, [...caminho, x.nome]]);
        dizer("hub://biblioteca-procura", { procura_id: procuraId, pastas: r.pastas.length, ficheiros: r.ficheiros.length });
      }
      return r;
    },
    hub_biblioteca_amostra: async ({ id, grande }) => {
      F.pedidas.push(id + (grande ? " grande" : ""));
      F.maximo = Math.max(F.maximo, ++F.aoMesmoTempo);
      await espera(30);
      F.aoMesmoTempo--;
      if (id === "privado") erro("nao_partilhado");
      if (id === "solucos" && F.solucos-- > 0) erro("sem_rede");
      if (id === "folha") erro("sem_miniatura");
      return png(grande ? "#2e9e5b" : "#1f55e0");
    },
    hub_biblioteca_descarregar: async ({ pedido: p }) => {
      F.pedidos.push(p);
      if (F.erroDaDescarga) { const e = F.erroDaDescarga; F.erroDaDescarga = null; erro(e, "2 MB > 1 MB"); }
      if (F.existem && !p.se_existir) return { tipo: "ja_existem", nomes: F.existem, por_ver: [] };
      const ids = p.itens.flatMap((i) => (F.drive[i.id] ? F.drive[i.id].filter((x) => x.especie === "ficheiro").map((x) => x.id) : [i.id]));
      const ficheiros = [];
      const avisa = () => dizer("hub://biblioteca-descarga", { descarga_id: p.descarga_id, feitos: ficheiros.length, total: ids.length, bytes: ficheiros.length * 250_000, bytes_total: ids.length * 250_000 });
      avisa();
      for (const id of ids) {
        if (!paradas.has(p.descarga_id)) await espera(F.demora);
        const parou = paradas.has(p.descarga_id);
        ficheiros.push({ id, nome: `Pasta\\${id}.png`, ...(parou ? { como: "parado", erro: null } : F.resultado?.[id] ?? { como: "descarregado", erro: null }) });
        if (!parou) avisa();
      }
      return { tipo: "acabou", pasta: p.pasta, ficheiros, por_ver: F.porVer };
    },
    hub_biblioteca_copiar: async ({ descargaId, id }) => {
      F.copias.push(id);
      for (let i = 1; i <= 5; i++) {
        await espera(F.demora);
        if (paradas.has(descargaId)) return { caminho: null };
        dizer("hub://biblioteca-descarga", { descarga_id: descargaId, feitos: 0, total: 1, bytes: i * 50_000, bytes_total: 250_000 });
      }
      if (F.erroDaCopia) erro(F.erroDaCopia);
      const i = Object.values(F.drive).flat().find((x) => x.id === id);
      return { caminho: `${opcoes.pasta}/${i.nome}` };
    },
    hub_biblioteca_parar: ({ id }) => { F.parados.push(id); paradas.add(id); },
    capa_abrir_pasta: ({ pasta }) => void F.abertas.push(pasta),
    projecto_novo: ({ titulo }) => ({ ...opcoes.vazio, id: "novo", peca: { ...opcoes.vazio.peca, titulo } }),
    projecto_caminho_por_omissao: ({ id }) => `C:\\${id}.hnproj`,
    projecto_gravar: ({ caminho, projecto }) => (F.gravados[caminho] = F.projectos[caminho] = { ...projecto, revisao: projecto.revisao + 1 }),
    projecto_abrir: async ({ caminho }) => (await espera(F.demoraDoProjecto ?? 0), F.projectos[caminho] ?? (() => { throw "Não encontro o projecto."; })()),
    brutos_importar: ({ caminhos }) => { F.importados.push(caminhos);
      const media = (c) => ({
        duracao_ms: 9000, bits: 8, rotacao: 0, cor: { curva: "rec709", gamut: "rec709", fonte: "manual" }, audio: { canais: 2, taxa_hz: 48000, codec: "aac" },
        ...(c.endsWith(".wav") ? { largura: null, altura: null, fps_num: null, fps_den: null, codec_video: null } : { largura: 1920, altura: 1080, fps_num: 25, fps_den: 1, codec_video: "h264" }),
      });
      return caminhos.map((c) => ({ caminho: c, na_rede: false, erro: null, aviso: null, bruto: { id: "b1", nome: c.split("/").pop(), original: { caminho: c, disco: null, tamanho_bytes: 1, modificado_em: null, resumo: "r1" }, comprimido: null, media: media(c), claquete: null, ruido_da_sala: null } }));
    },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: (f) => { chamadas[++n] = f; return n; },
    invoke: async (c, a) => {
      if (c === "plugin:dialog|open") { F.janelas.push(a.options); return F.pasta; }
      if (c === "plugin:event|listen") { (ouvintes[a.event] ??= []).push(a.handler); return a.handler; }
      if (c.startsWith("plugin:")) return null;
      if (/^(foto|vetor)_/.test(c)) {
        if (c.endsWith("_partilhar")) return false;
        if (c.endsWith("_trabalhos")) return [];
        F.motores.push([c, a?.pedido?.pedido, a?.pedido?.caminho]);
        if (!opcoes.motores) erro("ficheiro_estragado", "inventado");
        const r = await fetch(`/ponte/${c}`, { method: "POST", body: JSON.stringify(a ?? {}) });
        if (r.status === 202) throw await r.json();
        return r.headers.get("content-type") === "application/octet-stream" ? r.arrayBuffer() : r.json();
      }
      if (!COMANDOS[c]) throw `sem ${c} neste ensaio`;
      return COMANDOS[c](a ?? {});
    },
  };
}

// Um projecto acabado de criar, como o programa o grava (projecto::novo).
const VAZIO = JSON.parse(readFileSync(new URL("../testes/dados/projecto-vazio.json", import.meta.url), "utf8"));
const navegadores = await Promise.all(Array.from({ length: 4 }, () => chromium.launch()));
const resultados = [];
const testes = [];
const funcao = (nome, fazer, opcoes = {}) => testes.push({ nome, fazer, opcoes });
async function correr(navegador, { nome, fazer, opcoes }) {
  const contexto = await navegador.newContext({ viewport: opcoes.ecra ?? { width: 1440, height: 900 }, deviceScaleFactor: opcoes.capturas ? 2 : 1 });
  const p = await contexto.newPage();
  p.setDefaultTimeout(8000);
  const consola = [];
  p.on("pageerror", (e) => consola.push(String(e)));
  p.on("console", (m) => m.type() === "error" && consola.push(m.text()));
  await p.addInitScript(aFingir, { ...opcoes, pasta: PASTA, vazio: VAZIO });
  try {
    await p.goto(ENDERECO);
    if (!opcoes.noInicio) await p.getByRole("button", { name: "Biblioteca", exact: true }).click();
    await fazer(p);
    if (!opcoes.outroModulo) assert.deepEqual(consola, [], "erros na consola");
    resultados.push({ nome, ok: true });
  } catch (e) {
    resultados.push({ nome, ok: false, motivo: String(e?.message ?? e).split("\n").slice(0, 12).join("\n") });
    await p.screenshot({ path: path.join(CAPTURAS, `biblioteca-falhou-${testes.findIndex((t) => t.nome === nome)}.png`) }).catch(() => undefined);
  }
  await contexto.close();
}
const ha = (p, texto) => p.getByText(texto, { exact: false }).first().waitFor();
const falso = (p, f, ...a) => p.evaluate(`(${f})(window.falso, ...${JSON.stringify(a)})`);
const cartoes = (p) => p.locator(".mc-ficheiro");
const cartao = (p, nome) => cartoes(p).filter({ hasText: nome }).first();
// Pelo texto, e não pelo que está pintado: um cartão acabado de entrar ainda não se desenhou (content-visibility).
const nomes = (p) => p.locator(".bl-nome").allTextContents();
const pasta = (p, nome) => p.locator(".bl-pastas button").filter({ hasText: nome }).first();
const entrar = async (p, nome) => { await pasta(p, nome).click(); await p.getByRole("heading", { level: 1, name: nome }).waitFor(); };
const embaixo = (p) => p.getByRole("region", { name: "Descarga" });
const ficha = async (p, nome) => { await p.getByRole("button", { name: nome, exact: true }).click(); const d = p.getByRole("dialog", { name: nome }); await d.waitFor(); return d; };
const noMontar = async (p, nome) => { await ha(p, "1 vídeo importado, 0:09"); await p.locator("summary").filter({ hasText: "importado" }).click(); await ha(p, nome); assert.equal(await p.getByText("Esta parte falhou").count(), 0); };
const tipos = (p) => p.getByRole("group", { name: "Tipo de ficheiro" });

funcao("abrir a Biblioteca a partir do Início", async (p) => {
  await p.getByRole("button", { name: "Biblioteca", exact: true }).click();
  await p.getByRole("heading", { level: 1, name: "Biblioteca" }).waitFor();
  await ha(p, "Campanha Inventada");
}, { noInicio: true });
funcao("sem conta, pede para entrar", async (p) => {
  await ha(p, "Entrar com a conta do Hub");
  await p.getByLabel("E-mail").fill("ensaio@exemplo.pt");
  await p.getByLabel("Palavra-passe").fill("certa");
  await p.getByRole("button", { name: "Entrar" }).click();
  await ha(p, "Campanha Inventada");
}, { semConta: true });
for (const [codigo, frase] of [["sem_permissao", "não tem acesso ao Drive do Marketing"], ["drive_desligado", "não está ligado no Hub, ou a ligação caducou"], ["sem_raiz", "O Hub não diz qual é a pasta"], ["sem_rede", "Sem ligação."], ["hub", "Erro inventado 500"]]) {
  funcao(`não se consegue ler: ${codigo}`, async (p) => {
    await ha(p, "Não consegui ler do Hub.");
    await ha(p, frase);
    assert.equal(await p.getByText("não vê aqui nenhum ficheiro").count(), 0, "uma falha não é «não há»");
    await falso(p, "(F) => { F.erro = null; }");
    await p.getByRole("button", { name: "Tentar outra vez" }).click();
    await ha(p, "Campanha Inventada");
  }, { erro: codigo });
}
funcao("a sessão acabou: entra-se outra vez ali mesmo", async (p) => {
  await ha(p, "A sessão do Hub acabou.");
  await falso(p, "(F) => { F.erro = null; }");
  await p.getByLabel("E-mail").fill("ensaio@exemplo.pt");
  await p.getByLabel("Palavra-passe").fill("certa");
  await p.getByRole("button", { name: "Entrar" }).click();
  await ha(p, "Campanha Inventada");
}, { erro: "sem_sessao" });
funcao("entrar nas pastas e voltar pelo caminho", async (p) => {
  await entrar(p, "Campanha Inventada");
  await entrar(p, "Fotografias");
  assert.deepEqual(await nomes(p), ["Praia.jpg"]);
  const caminho = p.getByRole("navigation", { name: "Caminho" });
  assert.equal((await caminho.innerText()).replace(/\s+/g, " "), "Marketing Campanha Inventada Fotografias");
  await caminho.getByRole("button", { name: "Marketing" }).click();
  await p.getByRole("heading", { level: 1, name: "Biblioteca" }).waitFor();
  assert.equal(await p.getByRole("link", { name: "Abrir no Hub" }).getAttribute("href"), "https://hub.hnhitnails.com/marketing/library");
  assert.equal(await p.getByRole("link", { name: "Ver no Drive" }).getAttribute("href"), "https://drive.google.com/drive/folders/raiz");
});
funcao("pasta vazia: diz o que o Hub não vê; pasta que saiu: diz que saiu", async (p) => {
  await entrar(p, "Por usar");
  await ha(p, "O Hub não vê aqui nenhum ficheiro.");
  await p.getByRole("button", { name: "Marketing" }).click();
  await ha(p, "Campanha Inventada");
  await falso(p, "(F) => { delete F.drive.vazia; }");
  await entrar(p, "Por usar");
  await ha(p, "Já não está nesta pasta do Drive");
  assert.equal(await p.getByRole("button", { name: "Tentar outra vez" }).count(), 0);
});
funcao("lista cheia: diz que pode haver mais", async (p) => {
  await ha(p, "Campanha Inventada");
  await falso(p, "(F) => { F.cortada = ['camp']; }");
  await entrar(p, "Campanha Inventada");
  await ha(p, "O Hub só dá 100 ficheiros por pasta");
});
funcao("ler outra vez: uma falha não apaga o que se via", async (p) => {
  await ha(p, "Campanha Inventada");
  await falso(p, "(F) => { F.erro = 'sem_rede'; }");
  await p.getByRole("button", { name: "Ler outra vez do Hub" }).click();
  await ha(p, "O que se vê é o que se leu antes.");
  assert.ok(await cartao(p, "Foto 2.png").isVisible());
});
funcao("procurar, filtrar por tipo e ordenar", async (p) => {
  await ha(p, "Foto 2.png");
  assert.deepEqual((await nomes(p)).slice(0, 4), ["Contas.xlsx", "Desenho.svg", "Filme.mp4", "Foto 2.png"]);
  await p.getByLabel("Ordenar por").selectOption("maiores");
  assert.equal((await nomes(p))[0], "Filme.mp4");
  await p.getByLabel("Ordenar por").selectOption("recentes");
  assert.equal((await nomes(p))[0], "Foto 2.png");
  await tipos(p).getByRole("button", { name: /^Imagens/ }).click();
  assert.equal(await cartoes(p).count(), 4);
  assert.equal(await p.locator(".bl-pastas").count(), 0);
  await p.getByLabel("Procurar pelo nome").fill("LOCUCAO");
  await ha(p, "Nada com estes filtros.");
  await tipos(p).getByRole("button", { name: "Tudo" }).click();
  assert.deepEqual(await nomes(p), ["Locução.wav"]);
  await p.getByLabel("Procurar pelo nome").fill("zzz");
  await p.getByRole("button", { name: "Limpar os filtros" }).click();
  assert.equal(await cartoes(p).count(), 10);
});
funcao("procurar nas subpastas, com o caminho de cada um, e ir a uma pasta de lá", async (p) => {
  await p.getByLabel("Procurar pelo nome").fill("praia");
  await p.getByRole("button", { name: "Procurar também nas subpastas" }).click();
  await cartao(p, "Praia.jpg").getByText("Campanha Inventada › Fotografias").waitFor();
  await p.getByLabel("Procurar pelo nome").fill("fotografias");
  await entrar(p, "Fotografias");
  assert.equal((await p.getByRole("navigation", { name: "Caminho" }).innerText()).replace(/\s+/g, " "), "Marketing Campanha Inventada Fotografias");
  assert.equal(await falso(p, "(F) => F.percursos"), 1, "escrever na procura não percorre outra vez");
});
funcao("parar a leitura das subpastas, e as que falharam ditas uma a uma", async (p) => {
  await ha(p, "Campanha Inventada");
  await falso(p, "(F) => { F.demoraDoPercurso = 250; }");
  await p.getByLabel("Incluir as subpastas").check();
  await ha(p, "A ler as subpastas…");
  await p.getByText(/Pastas: 3/).waitFor();
  await p.getByRole("button", { name: "Parar" }).click();
  await ha(p, "Paraste a meio");
  assert.ok(await cartao(p, "Foto 2.png").isVisible());
  await falso(p, "(F) => { F.demoraDoPercurso = 1; F.porVerDoPercurso = [{ id: 'x', caminho: ['Pasta Um', 'Dois'], codigo: 'hub' }, { id: 'y', caminho: ['Três'], codigo: 'cortada' }, { id: 'z', caminho: ['Quatro'], codigo: 'limite' }]; }");
  await p.getByRole("button", { name: "Tentar outra vez" }).click();
  await ha(p, "3 pastas podem ter mais do que se leu:");
  const texto = await p.locator(".bl-por-ler").innerText();
  for (const x of ["Pasta Um › Dois O Hub respondeu com um erro", "Três O Hub só dá 100", "Quatro Ficou por ler"]) assert.ok(texto.includes(x), x);
  await p.getByLabel("Incluir as subpastas").uncheck();
  await p.waitForFunction(() => document.querySelectorAll(".mc-ficheiro").length === 10);
});
funcao("parar as subpastas antes da primeira resposta não esvazia o ecrã nem larga a selecção", async (p) => {
  await p.getByLabel("Seleccionar Foto 2.png").check();
  await falso(p, "(F) => { F.demoraDoPercurso = 500; }");
  await p.getByLabel("Incluir as subpastas").check();
  await p.getByRole("button", { name: "Parar" }).click();
  await ha(p, "Paraste a meio");
  assert.equal(await cartoes(p).count(), 10);
  await ha(p, "Seleccionados: 1");
});
funcao("as subpastas que não se lêem não tapam a pasta", async (p) => {
  await ha(p, "Campanha Inventada");
  await falso(p, "(F) => { F.erroDoPercurso = 'sem_rede'; }");
  await p.getByLabel("Incluir as subpastas").check();
  await ha(p, "As subpastas ficaram por ler");
  assert.equal(await cartoes(p).count(), 10);
});
funcao("pasta grande: mostra por partes, sem pedir as imagens todas", async (p) => {
  await entrar(p, "Muitas imagens");
  await ha(p, "300 ficheiros");
  assert.equal(await cartoes(p).count(), 120);
  await cartoes(p).first().locator("img").waitFor();
  await p.waitForTimeout(400);
  const antes = await falso(p, "(F) => F.pedidas.length");
  assert.ok(antes < 60, `pediu ${antes} imagens sem se ter descido`);
  const area = p.locator(".area");
  for (let i = 0; i < 40 && (await cartoes(p).count()) < 300; i++) { await area.evaluate((a) => a.scrollTo(0, a.scrollHeight)); await p.waitForTimeout(40); }
  assert.equal(await cartoes(p).count(), 300);
  assert.equal(await p.getByRole("button", { name: /Mostrar mais/ }).count(), 0);
  assert.ok((await falso(p, "(F) => F.maximo")) <= 4);
  const ms = await p.evaluate(async () => {
    const campo = document.querySelector(".mc-campo");
    const t = performance.now();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(campo, "imagem 29");
    campo.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    return performance.now() - t;
  });
  assert.equal(await cartoes(p).count(), 13); // as duas palavras, em qualquer sítio do nome: 29, 129, 229 e 290 a 299
  assert.ok(ms < 500, `procurar levou ${Math.round(ms)} ms`);
});
funcao("miniaturas: a que falha diz porquê e deixa tentar; de um som não se pede", async (p) => {
  await cartao(p, "Privada.jpg").getByText("não está partilhado por ligação").waitFor();
  await cartao(p, "Soluços.jpg").getByRole("button", { name: "Tentar outra vez" }).click();
  await cartao(p, "Soluços.jpg").locator("img").waitFor();
  assert.equal(await p.getByRole("dialog").count(), 0, "tentar outra vez não abre a ficha");
  await cartao(p, "Contas.xlsx").getByText("Sem miniatura").waitFor();
  const pedidas = await falso(p, "(F) => F.pedidas");
  assert.ok(!pedidas.includes("som") && !pedidas.includes("zip"));
});
funcao("a ficha: imagem em grande, dados e o que se pode fazer", async (p) => {
  const d = await ficha(p, "Foto 2.png");
  await d.locator("img").waitFor();
  assert.ok((await falso(p, "(F) => F.pedidas")).includes("f2 grande"));
  const texto = await d.innerText();
  for (const x of ["Imagens · PNG", "244 KB", "01/06/2026", "05/01/2026", "Marketing", "O original no Drive não muda"]) assert.ok(texto.includes(x), x);
  await d.getByRole("button", { name: "Abrir na Foto" }).waitFor();
  assert.equal(await d.getByRole("button", { name: /^Pôr em/ }).count(), 0, "sem trabalho aberto não se oferece");
  assert.equal(await d.getByRole("link", { name: "Ver no Drive" }).getAttribute("href"), "https://drive.google.com/file/d/f2/view");
  await d.getByRole("button", { name: "Fechar" }).click();
  for (const [nome, botao] of [["Desenho.svg", "Abrir no Vetor"], ["Filme.mp4", "Usar no Vídeo"], ["Locução.wav", "Usar no Vídeo"]]) {
    const x = await ficha(p, nome);
    await x.getByRole("button", { name: botao }).waitFor();
    await p.keyboard.press("Escape");
  }
  const zip = await ficha(p, "Letras.zip");
  await zip.getByText("O Estúdio não abre este formato.").waitFor();
  assert.equal(await zip.getByRole("button", { name: /^(Abrir|Usar)/ }).count(), 0);
  await p.keyboard.press("Escape");
  const doc = await ficha(p, "Guião");
  await doc.getByText("só se abre no Drive").waitFor();
  assert.equal(await doc.getByRole("button", { name: "Descarregar" }).count(), 0);
});
funcao("descarregar um ficheiro e abrir a pasta", async (p) => {
  await (await ficha(p, "Foto 2.png")).getByRole("button", { name: "Descarregar" }).click();
  await embaixo(p).getByText("1 ficheiro descarregado").waitFor();
  const { pedidos, janelas } = await falso(p, "(F) => F");
  assert.deepEqual([pedidos[0].itens, pedidos[0].pasta, pedidos[0].se_existir, pedidos[0].ocupados], [[{ id: "f2", dentro: "" }], "C:\\Ensaio\\Biblioteca", null, []]);
  assert.equal(janelas[0].directory, true);
  await p.getByRole("button", { name: "Abrir a pasta" }).click();
  assert.deepEqual(await falso(p, "(F) => F.abertas"), ["C:\\Ensaio\\Biblioteca"]);
  await p.getByRole("button", { name: "Fechar" }).click();
  assert.equal(await embaixo(p).count(), 0);
});
funcao("não escolher a pasta não descarrega nada", async (p) => {
  await entrar(p, "Campanha Inventada");
  await falso(p, "(F) => { F.pasta = null; }");
  await p.getByRole("button", { name: "Descarregar esta pasta" }).click();
  await p.waitForFunction(() => window.falso.janelas.length === 1);
  await p.waitForTimeout(100);
  assert.equal(await falso(p, "(F) => F.pedidos.length"), 0);
});
funcao("seleccionar ficheiros e pastas, e descarregar os dois juntos", async (p) => {
  await p.getByLabel("Seleccionar Foto 2.png").check();
  await ha(p, "Seleccionados: 1 · 244 KB");
  await p.getByLabel("Seleccionar a pasta Campanha Inventada").check();
  await ha(p, "Seleccionados: 2 · 244 KB+");
  assert.equal(await p.getByLabel("Seleccionar Guião").count(), 0, "um documento do Google não se descarrega");
  await p.getByRole("button", { name: "Descarregar os seleccionados" }).click();
  await embaixo(p).getByText("2 ficheiros descarregados").waitFor();
  assert.deepEqual(await falso(p, "(F) => F.pedidos[0].itens.map((i) => i.id)"), ["f2", "camp"]);
  await p.getByRole("button", { name: "Largar a selecção" }).click();
  await p.getByLabel("Seleccionar tudo").check();
  await ha(p, "Seleccionados: 12");
});
funcao("ler outra vez não larga o que se escolheu nas subpastas", async (p) => {
  await p.getByLabel("Incluir as subpastas").check();
  await p.getByLabel("Procurar pelo nome").fill("praia");
  await p.getByLabel("Seleccionar Praia.jpg").check();
  await p.getByRole("button", { name: "Ler outra vez do Hub" }).click();
  await p.waitForFunction(() => window.falso.percursos === 2);
  await cartao(p, "Praia.jpg").waitFor();
  await ha(p, "Seleccionados: 1");
});
funcao("a selecção pede-se toda: quem tira os repetidos é a parte que descarrega, com a lista acabada de ler", async (p) => {
  await p.getByLabel("Incluir as subpastas").check();
  await p.getByLabel("Procurar pelo nome").fill("praia");
  await p.getByLabel("Seleccionar Praia.jpg").check();
  await p.getByLabel("Procurar pelo nome").fill("");
  await p.getByLabel("Seleccionar a pasta Campanha Inventada").check();
  await p.getByRole("button", { name: "Descarregar os seleccionados" }).click();
  await p.waitForFunction(() => window.falso.pedidos.length === 1);
  assert.deepEqual(await falso(p, "(F) => F.pedidos[0].itens.map((i) => i.id)"), ["praia", "camp"]);
});
for (const [botao, valor] of [["Guardar com outro nome", "outro_nome"], ["Deixar os que lá estão", "saltar"], ["Substituir", "substituir"], ["Cancelar", null]]) {
  funcao(`ficheiros que já existem: ${botao}`, async (p) => {
    await ha(p, "Campanha Inventada");
    await falso(p, "(F) => { F.existem = ['um.png', 'dois.png']; }");
    await entrar(p, "Campanha Inventada");
    await p.getByRole("button", { name: "Descarregar esta pasta" }).click();
    const d = p.getByRole("dialog", { name: "Já existem na pasta" });
    await d.getByText("2 ficheiros com o mesmo nome.").waitFor();
    await d.getByRole("button", { name: botao }).click();
    if (valor) await embaixo(p).getByText("1 ficheiro descarregado").waitFor();
    assert.deepEqual(await falso(p, "(F) => F.pedidos.map((x) => x.se_existir)"), valor ? [null, valor] : [null]);
    if (!valor) assert.equal(await embaixo(p).count(), 0);
  });
}
funcao("andamento, parar, e descarregar os que faltam nos mesmos sítios", async (p) => {
  await entrar(p, "Muitas imagens");
  await p.getByRole("button", { name: "Descarregar esta pasta" }).click();
  await embaixo(p).getByText(/A descarregar: [2-9] de 300/).waitFor();
  assert.ok(await p.getByRole("button", { name: "Descarregar esta pasta" }).isDisabled(), "uma de cada vez");
  await p.getByRole("button", { name: "Parar" }).click();
  await embaixo(p).getByText("Por descarregar, porque paraste:").waitFor();
  const parados = Number((await embaixo(p).innerText()).match(/porque paraste: (\d+)/)[1]);
  await falso(p, "(F) => { F.demora = 0; }");
  await p.getByRole("button", { name: "Descarregar os que faltam" }).click();
  await p.waitForFunction(() => window.falso.pedidos.length === 2);
  const b = await falso(p, "(F) => F.pedidos[1]");
  assert.ok(parados > 0 && parados < 300);
  assert.deepEqual([b.itens.length, b.itens[0].dentro, b.ocupados.length, b.pasta], [parados, "Pasta", 300 - parados, "C:\\Ensaio\\Biblioteca"]);
});
funcao("o que falhou e as pastas por ler dizem-se, e repetem-se", async (p) => {
  await ha(p, "Campanha Inventada");
  await falso(p, "(F) => { F.resultado = { f2: { como: 'falhou', erro: { codigo: 'nao_partilhado', detalhe: '' } } }; F.porVer = [{ id: 'fundo', caminho: ['Campanha Inventada', 'Fotografias'], codigo: 'hub' }]; }");
  await p.getByLabel("Seleccionar Foto 2.png").check();
  await p.getByLabel("Seleccionar a pasta Campanha Inventada").check();
  await p.getByRole("button", { name: "Descarregar os seleccionados" }).click();
  await embaixo(p).getByText("Falharam: 1").waitFor();
  await embaixo(p).getByText("não está partilhado por ligação").waitFor();
  await embaixo(p).getByText("1 pasta pode ter mais do que se leu:").waitFor();
  await p.getByRole("button", { name: "Descarregar os que faltam" }).click();
  await p.waitForFunction(() => window.falso.pedidos.length === 2);
  assert.deepEqual(await falso(p, "(F) => F.pedidos[1].itens"), [{ id: "f2", dentro: "Pasta" }, { id: "fundo", dentro: "Campanha Inventada" }]);
});
funcao("sem espaço no disco: diz, e deixa escolher outra pasta", async (p) => {
  await entrar(p, "Campanha Inventada");
  await falso(p, "(F) => { F.erroDaDescarga = 'sem_espaco'; }");
  await p.getByRole("button", { name: "Descarregar esta pasta" }).click();
  await embaixo(p).getByText("Não há espaço no disco").waitFor();
  await embaixo(p).getByRole("button", { name: "Tentar outra vez" }).click();
  await embaixo(p).getByText("1 ficheiro descarregado").waitFor();
  assert.equal(await falso(p, "(F) => F.janelas.length"), 2);
});
funcao("sair e voltar: a descarga continua, e está-se na mesma pasta", async (p) => {
  await entrar(p, "Muitas imagens");
  await falso(p, "(F) => { F.demora = 4; }");
  await p.getByRole("button", { name: "Descarregar esta pasta" }).click();
  await embaixo(p).getByText("de 300").waitFor();
  await p.getByRole("button", { name: "Voltar ao Estúdio" }).click();
  await p.waitForTimeout(300);
  await p.getByRole("button", { name: "Biblioteca", exact: true }).click();
  await p.getByRole("heading", { level: 1, name: "Muitas imagens" }).waitFor();
  await embaixo(p).getByText("300 ficheiros descarregados").waitFor();
});
funcao("abrir: o motor recebe a cópia, e o que ele recusa diz-se ali", async (p) => {
  for (const [nome, botao, motor] of [["Foto 2.png", "Abrir na Foto", "foto_pedir"], ["Desenho.svg", "Abrir no Vetor", "vetor_pedir"]]) {
    await (await ficha(p, nome)).getByRole("button", { name: botao }).click();
    await embaixo(p).getByText(`Não abri «${nome}».`).waitFor();
    const m = await falso(p, "(F) => F.motores");
    assert.ok(m.some(([c, pedido, caminho]) => c === motor && pedido === "abrir" && caminho.endsWith(`/${nome}`)), JSON.stringify(m));
    await p.getByRole("heading", { level: 1, name: "Biblioteca" }).waitFor();
  }
});
funcao("a cópia que falha diz porquê; parar não deixa nada", async (p) => {
  await ha(p, "Campanha Inventada");
  await falso(p, "(F) => { F.erroDaCopia = 'nao_partilhado'; }");
  await (await ficha(p, "Foto 2.png")).getByRole("button", { name: "Abrir na Foto" }).click();
  await embaixo(p).getByText("não está partilhado por ligação").waitFor();
  await falso(p, "(F) => { F.demora = 200; }");
  await embaixo(p).getByRole("button", { name: "Tentar outra vez" }).click();
  await embaixo(p).getByText("A trazer uma cópia de «Foto 2.png»").waitFor();
  await embaixo(p).getByRole("button", { name: "Parar" }).click();
  await embaixo(p).waitFor({ state: "detached" });
  assert.equal(await falso(p, "(F) => F.motores.length"), 0);
});
funcao("quem saiu enquanto a cópia vinha não é levado: encontra o botão ao voltar", async (p) => {
  await ha(p, "Campanha Inventada");
  await falso(p, "(F) => { F.demora = 60; }");
  await (await ficha(p, "Foto 2.png")).getByRole("button", { name: "Abrir na Foto" }).click();
  await embaixo(p).getByText("A trazer uma cópia").waitFor();
  await p.getByRole("button", { name: "Voltar ao Estúdio" }).click();
  await p.waitForTimeout(600);
  await p.getByRole("heading", { level: 1, name: "HN Estúdio" }).waitFor();
  assert.equal(await falso(p, "(F) => F.motores.length"), 0);
  await p.getByRole("button", { name: "Biblioteca", exact: true }).click();
  await embaixo(p).getByText("A cópia de «Foto 2.png» está pronta.").waitFor();
  await embaixo(p).getByRole("button", { name: "Abrir", exact: true }).click();
  await p.waitForFunction(() => window.falso.motores.length > 0);
});
funcao("vídeo: começar um projecto novo com ele", async (p) => {
  await (await ficha(p, "Filme.mp4")).getByRole("button", { name: "Usar no Vídeo" }).click();
  const d = p.getByRole("dialog", { name: "Usar no Vídeo" });
  assert.equal(await d.getByRole("button", { name: /^Juntar/ }).count(), 0, "sem projecto aberto não se oferece");
  await d.getByRole("button", { name: "Começar um projecto novo" }).click();
  await p.waitForFunction(() => window.falso.importados.length === 1);
  const { importados, gravados } = await falso(p, "(F) => F");
  assert.deepEqual(importados, [[`${PASTA}/Filme.mp4`]]);
  assert.equal(gravados["C:\\novo.hnproj"].peca.titulo, "Filme");
  await p.waitForFunction(() => window.falso.gravados["C:\\novo.hnproj"].brutos.length === 1);
  assert.equal(await falso(p, "(F) => F.gravados['C:\\\\novo.hnproj'].brutos[0].original.caminho"), `${PASTA}/Filme.mp4`);
  await noMontar(p, "Filme.mp4");
}, { outroModulo: true });
funcao("vídeo: quem sai enquanto o projecto abre não é puxado para o Vídeo", async (p) => {
  const d = await ficha(p, "Filme.mp4");
  await d.getByRole("button", { name: "Usar no Vídeo" }).click();
  await p.getByRole("button", { name: "Juntar a «Vídeo aberto»" }).waitFor();
  await falso(p, "(F) => { F.demoraDoProjecto = 700; }");
  await p.getByRole("button", { name: "Juntar a «Vídeo aberto»" }).click();
  await embaixo(p).getByText("A abrir «Filme.mp4»…").waitFor();
  await p.getByRole("button", { name: "Voltar ao Estúdio" }).click();
  await p.waitForTimeout(1000);
  await p.getByRole("button", { name: "Biblioteca", exact: true }).click();
  await embaixo(p).getByText("A cópia de «Filme.mp4» está pronta.").waitFor();
  assert.equal(await falso(p, "(F) => F.importados.length"), 0);
}, { ultimo: true });
funcao("vídeo: com uma peça escolhida e sem projecto, diz que o novo fica à parte", async (p) => {
  await p.getByRole("button", { name: "Voltar ao Estúdio" }).click();
  await p.getByRole("button", { name: "O meu trabalho" }).first().click();
  await p.getByRole("button", { name: "Filmar Peça inventada" }).click();
  await p.getByRole("button", { name: "Voltar ao Estúdio" }).click();
  await p.getByRole("button", { name: "Biblioteca", exact: true }).click();
  await (await ficha(p, "Filme.mp4")).getByRole("button", { name: "Usar no Vídeo" }).click();
  await p.getByText("A peça «Peça inventada» ainda não tem projecto neste computador.").waitFor();
  await p.getByRole("button", { name: "Abrir a peça no Vídeo" }).waitFor();
}, { outroModulo: true });
funcao("som: juntar ao projecto aberto", async (p) => {
  await (await ficha(p, "Locução.wav")).getByRole("button", { name: "Usar no Vídeo" }).click();
  await p.getByRole("dialog").getByRole("button", { name: "Juntar a «Vídeo aberto»" }).click();
  await p.waitForFunction(() => window.falso.importados.length === 1);
  assert.deepEqual(await falso(p, "(F) => [F.importados, 'C:\\\\novo.hnproj' in F.gravados]"), [[[`${PASTA}/Locução.wav`]], false]);
  await p.waitForFunction(() => window.falso.gravados["C:\\ultimo.hnproj"]?.brutos.length === 1);
  assert.equal(await falso(p, "(F) => F.gravados['C:\\\\ultimo.hnproj'].brutos[0].original.caminho"), `${PASTA}/Locução.wav`);
  await noMontar(p, "Locução.wav");
}, { outroModulo: true, ultimo: true });
if (MOTORES.foto && MOTORES.vetor) {
  // Um motor só tem um documento de cada vez: vai tudo num teste.
  funcao("com os motores verdadeiros: abrir na Foto e no Vetor, e pôr nos trabalhos abertos", async (p) => {
    const voltar = async () => { await p.getByRole("button", { name: "Voltar ao Estúdio" }).click(); await p.getByRole("button", { name: "Biblioteca", exact: true }).click(); await ha(p, "Foto 2.png"); };
    await (await ficha(p, "Foto 2.png")).getByRole("button", { name: "Abrir na Foto" }).click();
    await p.locator(".foto-camadas, [class*=camadas]").first().waitFor();
    await p.screenshot({ path: path.join(CAPTURAS, "biblioteca-na-foto.png") });
    await voltar();
    await (await ficha(p, "Foto 2.png")).getByRole("button", { name: "Pôr em «Foto 2», na Foto" }).click();
    await p.waitForFunction(() => window.falso.motores.some(([c, x]) => c === "foto_pedir" && x === "colocar"));
    await p.getByRole("heading", { level: 1, name: "Biblioteca" }).waitFor({ state: "detached" });
    await p.waitForTimeout(500);
    await p.screenshot({ path: path.join(CAPTURAS, "biblioteca-posta-na-foto.png") });
    await voltar();
    await (await ficha(p, "Desenho.svg")).getByRole("button", { name: "Abrir no Vetor" }).click();
    await p.getByRole("heading", { level: 1, name: "Biblioteca" }).waitFor({ state: "detached" });
    await p.waitForTimeout(500);
    await p.screenshot({ path: path.join(CAPTURAS, "biblioteca-no-vetor.png") });
    await voltar();
    await (await ficha(p, "Foto 2.png")).getByRole("button", { name: "Pôr em «Desenho», no Vetor" }).click();
    await p.waitForFunction(() => window.falso.motores.some(([c, x]) => c === "vetor_pedir" && x === "colocar"));
    await p.getByRole("heading", { level: 1, name: "Biblioteca" }).waitFor({ state: "detached" });
    await p.waitForTimeout(500);
    await p.screenshot({ path: path.join(CAPTURAS, "biblioteca-posta-no-vetor.png") });
    // Troca-se de trabalho enquanto a cópia vem: no outro não se põe nada.
    await voltar();
    const antes = await falso(p, "(F) => F.motores.filter(([, x]) => x === 'colocar').length");
    await falso(p, "(F) => { F.demora = 300; }");
    await (await ficha(p, "Foto 2.png")).getByRole("button", { name: "Pôr em «Desenho», no Vetor" }).click();
    await p.evaluate(() => window.__hnTeste.ir("vetor"));
    await p.getByRole("button", { name: "Criar", exact: true }).click();
    await p.waitForFunction(() => window.__hnTeste.ecra().startsWith("vetorEditar"));
    await p.waitForTimeout(1600);
    await p.evaluate(() => window.__hnTeste.ir("biblioteca"));
    await embaixo(p).getByRole("button", { name: "Abrir", exact: true }).click();
    await embaixo(p).getByText("O trabalho que estava aberto já se fechou.").waitFor();
    assert.equal(await falso(p, "(F) => F.motores.filter(([, x]) => x === 'colocar').length"), antes);
  }, { motores: true, outroModulo: true });
}
funcao("só com o teclado: o foco vai com as pastas, e a ficha devolve-o", async (p) => {
  await ha(p, "Campanha Inventada");
  await pasta(p, "Campanha Inventada").focus();
  await p.keyboard.press("Enter");
  const foco = () => p.evaluate(() => document.activeElement?.textContent ?? "");
  await p.getByRole("heading", { level: 1, name: "Campanha Inventada" }).waitFor();
  assert.equal(await foco(), "Campanha Inventada");
  await p.getByRole("navigation", { name: "Caminho" }).getByRole("button", { name: "Marketing" }).focus();
  await p.keyboard.press("Enter");
  await p.waitForFunction(() => document.activeElement?.getAttribute("data-pasta") === "camp");
  await p.getByRole("button", { name: "Foto 2.png", exact: true }).focus();
  await p.keyboard.press("Enter");
  const d = p.getByRole("dialog");
  await d.waitFor();
  for (let i = 0; i < 8; i++) {
    await p.keyboard.press("Tab");
    assert.ok(await p.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest("dialog")), "o foco saiu da ficha");
  }
  await p.keyboard.press("Escape");
  assert.equal(await d.count(), 0);
  assert.equal(await foco(), "Foto 2.png", "o foco volta ao ficheiro");
});
funcao("as cinco línguas, sem nada a sair do ecrã", async (p) => {
  const medir = () => p.evaluate(() => ({ cru: document.body.innerText.match(/\b(bl|mc)\.[a-z_.]+|\{\w+\}/g), largo: [...document.querySelectorAll(".area, .mc-ficheiro, .mc-filtros, .bl-pastas li, .bl-ficha")].filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.className) }));
  for (const [id, subpastas, foto] of [["en", "Include subfolders", "Open in Photo"], ["fr", "Inclure les sous-dossiers", "Ouvrir dans Photo"], ["it", "Includi le sottocartelle", "Apri in Foto"], ["es", "Incluir las subcarpetas", "Abrir en Foto"], ["pt", "Incluir as subpastas", "Abrir na Foto"]]) {
    await p.locator(".topo-lingua").selectOption(id);
    await p.getByText(subpastas).waitFor();
    assert.deepEqual([id, await medir()], [id, { cru: null, largo: [] }]);
    const d = await ficha(p, "Foto 2.png");
    await d.getByRole("button", { name: foto }).waitFor();
    assert.deepEqual([id, await medir()], [id, { cru: null, largo: [] }]);
    await p.keyboard.press("Escape");
  }
}, { ecra: { width: 1100, height: 700 } });
for (const tema of ["claro", "escuro"]) {
  funcao(`capturas e acessibilidade, tema ${tema}`, async (p) => {
    if (tema === "escuro") await p.getByRole("button", { name: "Tema escuro" }).click();
    const problemas = [];
    const tirar = async (nome) => {
      await p.waitForTimeout(250);
      await p.screenshot({ path: path.join(CAPTURAS, `biblioteca-${nome}-${tema}.png`) });
      if (!process.env.HN_AXE) return;
      if (!(await p.evaluate(() => "axe" in window))) await p.addScriptTag({ path: process.env.HN_AXE });
      const r = await p.evaluate(() => window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }));
      // O botão cor-de-rosa da marca, comum a todos os módulos, tem 4,44 de contraste em vez de 4,5: está em docs/funcoes.md.
      for (const v of r.violations) if (v.id === "color-contrast") v.nodes = v.nodes.filter((n) => !String(n.target).includes("botao-principal"));
      problemas.push(...r.violations.filter((v) => v.nodes.length).map((v) => `${nome}: ${v.id} ${v.nodes.slice(0, 3).map((n) => `${n.target} ${n.any[0]?.message ?? ""}`).join(" | ")}`));
    };
    await cartao(p, "Foto 2.png").locator("img").waitFor();
    await p.getByLabel("Seleccionar Foto 2.png").check();
    await tirar("raiz");
    await p.getByRole("button", { name: "Largar a selecção" }).click();
    const d = await ficha(p, "Foto 2.png");
    await d.locator("img").waitFor();
    await tirar("ficha");
    await p.keyboard.press("Escape");
    await falso(p, "(F) => { F.porVerDoPercurso = [{ id: 'x', caminho: ['Pasta Um', 'Dois'], codigo: 'hub' }]; F.cortada = ['camp']; F.porVer = F.porVerDoPercurso; F.resultado = { cartaz: { como: 'falhou', erro: { codigo: 'nao_partilhado', detalhe: '' } } }; }");
    await p.getByLabel("Incluir as subpastas").check();
    await ha(p, "1 pasta pode ter mais");
    await tirar("subpastas");
    await entrar(p, "Campanha Inventada");
    await p.getByRole("button", { name: "Descarregar esta pasta" }).click();
    await embaixo(p).getByText("Falharam: 1").waitFor();
    await tirar("descarregado");
    await p.getByRole("button", { name: "Marketing" }).click();
    await (await ficha(p, "Filme.mp4")).getByRole("button", { name: "Usar no Vídeo" }).click();
    await tirar("video");
    await p.keyboard.press("Escape");
    await falso(p, "(F) => { F.erro = 'sem_permissao'; }");
    await p.getByRole("button", { name: "Ler outra vez do Hub" }).click();
    await ha(p, "não tem acesso ao Drive do Marketing");
    await tirar("sem-acesso");
    assert.deepEqual(problemas, []);
  }, { capturas: true });
}

const so = process.argv.slice(2);
const fila = testes.filter((t) => !so.length || so.some((x) => t.nome.includes(x)));
await Promise.all(navegadores.map(async (n) => { for (let t; (t = fila.shift()); ) await correr(n, t); await n.close(); }));
for (const t of testes) { const r = resultados.find((x) => x.nome === t.nome); if (r) console.log(`${r.ok ? "passou" : "FALHOU"}  ${r.nome}${r.motivo ? `\n        ${r.motivo.replaceAll("\n", "\n        ")}` : ""}`); }
console.log(`${resultados.filter((r) => r.ok).length} passaram, ${resultados.filter((r) => !r.ok).length} falharam`);
if (!process.env.HN_AXE) console.log("Sem o axe: a acessibilidade não se mediu.");
if (!MOTORES.foto || !MOTORES.vetor) console.log("Sem os motores: que a cópia abre mesmo na Foto e no Vetor não se provou.");
writeFileSync(path.join(CAPTURAS, "biblioteca.json"), JSON.stringify(resultados, null, 1));
for (const m of Object.values(MOTORES)) m?.filho.kill();
servidor.close();
process.exitCode = resultados.every((r) => r.ok) ? 0 : 1;
