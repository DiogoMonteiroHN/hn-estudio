// O módulo Marcas num navegador, sem o Tauri: cada função do ecrã usada com o rato ou o teclado, e o resultado conferido.
// O Hub, o Drive e as marcas são inventados: aqui nunca se fala com os verdadeiros. A parte Rust tem os seus testes
// (src-tauri/src/hub/marcas/testes.rs), que incluem o que se troca com este ecrã.
//
//   npm run build && node e2e/marcas-navegador.mjs        (HN_CAPTURAS: onde ficam as capturas; HN_AXE: caminho do axe.min.js, opcional)
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const CAPTURAS = process.env.HN_CAPTURAS ?? path.join(raiz, "e2e/capturas");
mkdirSync(CAPTURAS, { recursive: true });
const { chromium } = createRequire(import.meta.url)("playwright");

const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png" };
const servidor = http.createServer((req, res) => {
  const c = new URL(req.url, "http://x").pathname;
  const f = c === "/letra.ttf" ? path.join(raiz, "src-tauri/recursos/legendas/Montserrat_700Bold.ttf") : path.join(raiz, "dist", path.normalize(c === "/" ? "index.html" : c));
  if (!existsSync(f)) return void res.writeHead(404).end();
  res.writeHead(200, { "content-type": TIPOS[path.extname(f)] ?? "application/octet-stream" }).end(readFileSync(f));
});
await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));
const ENDERECO = `http://127.0.0.1:${servidor.address().port}/`;

/** Corre na página: um Tauri e um Hub a fingir. `window.falso` muda o que eles respondem e guarda o que se lhes pediu. */
function aFingir(opcoes) {
  const dia = (n) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const f = (id, seccao, nome, formato, mais = {}) => ({ id, seccao, nome, formato, uso: null, tamanho: 250_000, no_drive: `https://drive.google.com/file/d/${id}/view`, ligacao: null, licenca_url: null, licenca_valida_ate: null, licenca_nota: null, ...mais });
  const cor = (id, nome, grupo, hex, mais = {}) => ({ id, nome, grupo, hex, rgb: null, cmyk: null, pantone: null, ...mais });
  const quem = { utilizador_id: "1", email: "ensaio@exemplo.pt", nome: "Ensaio", idioma: null };
  const marca = (codigo, nome, sigla, fundo, letra, mais = {}) => ({ codigo, nome, sigla, cor_fundo: fundo, cor_letra: letra, contas: null, cores: [], seccoes_com_ficheiros: [], licencas_a_caducar: 0, licencas_caducadas: 0, ...mais });
  const muitos = Array.from({ length: 14 }, (_, i) => f(`l${i + 5}`, "logotipos", `Versão ${i + 1}`, i % 2 ? "PNG" : "SVG"));
  const fichas = {
    aurora: {
      codigo: "aurora", nome: "Aurora Inventada", sigla: "AI", cor_fundo: "#1f55e0", cor_letra: "#ffffff",
      voz: [{ codigo: "como_fala", nome: "Como fala", texto: "Trata por tu.\nFrases curtas." }, { codigo: "campo_novo", nome: "Campo novo", texto: "Um texto que o Estúdio não conhece." }],
      cores: [cor("c1", "Azul Aurora", "principal", "#1F55E0", { rgb: "31 85 224", cmyk: "86 62 0 12", pantone: "2728 C" }), cor("c2", "Verde", "secundaria", "#2E9E5B", { rgb: "46 158 91" }), cor("c3", null, "secundaria", null)],
      ficheiros: [
        f("svggrande", "logotipos", "Enorme", "SVG", { tamanho: 12_000_000 }), f("branco", "logotipos", "Negativo", "SVG", { uso: "Sobre fundos escuros" }), f("preto", "logotipos", "Principal", "SVG", { uso: "Fundo claro" }), f("png", "logotipos", "Principal", "PNG"),
        f("privado", "logotipos", "Por partilhar", "PDF"), f("solucos", "logotipos", "Que falha à primeira", "PNG"), ...muitos,
        f("letra", "fontes", "Letra Aurora", "TTF", { licenca_url: "https://licenca.exemplo/ofl", licenca_nota: "Uso livre" }), f("estragada", "fontes", "Letra estragada", "OTF"),
        f("icone", "icones", "Estrela", "SVG"), f("padrao", "padroes", "Ondas", "AI"), f("manual", "manual", "Manual da marca", "PDF", { tamanho: 3_000_000 }),
        f("video", "videos", "Intro", "MP4", { tamanho: 527_000_000, licenca_url: "https://drive.google.com/licenca", licenca_valida_ate: dia(200) }),
        f("musica", "musica", "Tema", "WAV", { tamanho: 42_000_000, licenca_url: "https://licenca.exemplo/m", licenca_valida_ate: dia(-3) }), f("musica2", "musica", "Tema curto", "MP3", { licenca_url: "https://licenca.exemplo/m2", licenca_valida_ate: dia(10) }),
        f("ligacao", "modelos", "Modelo na rede", "?", { no_drive: null, tamanho: null, ligacao: "https://modelos.exemplo/1" }),
      ],
    },
    bruma: { codigo: "bruma", nome: "Bruma Inventada", sigla: null, cor_fundo: null, cor_letra: null, voz: [], cores: [], ficheiros: [] },
  };
  const desenho = (cor) => new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 60"><circle cx="30" cy="30" r="24" fill="${cor}"/><path d="M66 12h84v10H66zM66 30h60v10H66z" fill="${cor}"/></svg>`).buffer;
  const png = async () => { const c = new OffscreenCanvas(160, 60); const x = c.getContext("2d"); x.fillStyle = "#1f55e0"; x.fillRect(10, 10, 140, 40); return (await c.convertToBlob()).arrayBuffer(); };
  const F = (window.falso = {
    fichas, quem: opcoes.semConta ? null : quem, lista: [marca("aurora", "Aurora Inventada", "AI", "#1f55e0", "#ffffff", { contas: "Aurora PT · Aurora ES", cores: ["#1F55E0", "#2E9E5B", null], seccoes_com_ficheiros: ["cores", "logotipos", "fontes", "musica"], licencas_a_caducar: 1, licencas_caducadas: 2 }), marca("bruma", "Bruma Inventada", null, null, null)],
    erroDaLista: opcoes.erroDaLista ?? null, erroDaFicha: null, pasta: "C:\\Ensaio\\Marcas", existem: null, erroDaDescarga: null, resultado: null, demora: 40, pedidos: [], abertas: [], janelas: [], aoMesmoTempo: 0, maximo: 0, pedidas: [], solucos: 1, parou: false,
  });
  const chamadas = {};
  const ouvintes = {};
  let n = 0;
  const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const erro = (codigo, detalhe = "") => { throw { codigo, detalhe }; };
  const COMANDOS = {
    hub_retomar_sessao: () => F.quem,
    hub_entrar: ({ palavraPasse }) => { if (palavraPasse !== "certa") throw "E-mail ou palavra-passe errados."; return (F.quem = quem); },
    hub_fila: () => [],
    teste_ganchos: () => null,
    hub_marcas_lista: async () => { await espera(30); if (F.erroDaLista) erro(F.erroDaLista, F.erroDaLista === "hub" ? "Erro inventado 500" : ""); return F.lista; },
    hub_marcas_ficha: async ({ codigo }) => { await espera(30); if (F.erroDaFicha) erro(F.erroDaFicha); return F.fichas[codigo] ?? erro("nao_existe"); },
    hub_marcas_amostra: async ({ id }) => {
      F.pedidas.push(id);
      F.maximo = Math.max(F.maximo, ++F.aoMesmoTempo);
      await espera(40);
      F.aoMesmoTempo--;
      if (id === "privado" && !F.partilhado) erro("nao_partilhado");
      if (id === "solucos" && F.solucos-- > 0) erro("sem_rede");
      if (id === "padrao") erro("sem_miniatura");
      if (id === "letra") return (await fetch("/letra.ttf")).arrayBuffer();
      if (id === "estragada") return new ArrayBuffer(64);
      return id === "branco" ? desenho("#ffffff") : ["png", "solucos", "manual", "video", "privado", "svggrande"].includes(id) || (/^l\d/.test(id) && id.slice(1) % 2 === 0) ? png() : desenho("#17171c");
    },
    hub_marcas_descarregar: async ({ pedido: p }) => {
      F.pedidos.push(p);
      F.parou = false;
      if (F.erroDaDescarga) { const e = F.erroDaDescarga; F.erroDaDescarga = null; erro(e, "2 MB > 1 MB"); }
      if (F.existem && !p.se_existir) return { tipo: "ja_existem", nomes: F.existem };
      const ficheiros = [];
      const dizer = () => (ouvintes["hub://marcas-descarga"] ?? []).forEach((h) => chamadas[h]?.({ event: "", id: 0, payload: { descarga_id: p.descarga_id, feitos: ficheiros.length, total: p.ids.length, bytes: ficheiros.length * 250_000, bytes_total: p.ids.length * 250_000 } }));
      dizer();
      for (const id of p.ids) {
        if (!F.parou) await espera(F.demora);
        const r = F.parou ? { como: "parado", erro: null } : F.resultado?.[id] ?? { como: "descarregado", erro: null };
        ficheiros.push({ id, nome: `${id}.png`, ...r });
        if (!F.parou) dizer();
      }
      return { tipo: "acabou", pasta: p.pasta, ficheiros };
    },
    hub_marcas_parar: () => void (F.parou = true),
    capa_abrir_pasta: ({ pasta }) => { F.abertas.push(pasta); if (F.naoAbre) throw "não abriu"; },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: (f) => { chamadas[++n] = f; return n; },
    invoke: async (c, a) => {
      if (c === "plugin:dialog|open") { F.janelas.push(a.options); return F.pasta; }
      if (c === "plugin:event|listen") { (ouvintes[a.event] ??= []).push(a.handler); return a.handler; }
      if (c.startsWith("plugin:")) return null;
      if (!COMANDOS[c]) throw `sem ${c} neste ensaio`;
      return COMANDOS[c](a ?? {});
    },
  };
}

// Um navegador por cada fila: a área de transferência é uma só em cada navegador.
const navegadores = await Promise.all(Array.from({ length: 4 }, () => chromium.launch()));
const resultados = [];
/** Cada função numa página limpa; várias ao mesmo tempo. */
const testes = [];
const funcao = (nome, fazer, opcoes = {}) => testes.push({ nome, fazer, opcoes });
async function correr(navegador, { nome, fazer, opcoes }) {
  const contexto = await navegador.newContext({ viewport: opcoes.ecra ?? { width: 1440, height: 900 }, deviceScaleFactor: opcoes.capturas ? 2 : 1, permissions: ["clipboard-read", "clipboard-write"] });
  const p = await contexto.newPage();
  p.setDefaultTimeout(8000);
  const consola = [];
  p.on("pageerror", (e) => consola.push(String(e)));
  p.on("console", (m) => m.type() === "error" && consola.push(m.text()));
  await p.addInitScript(aFingir, opcoes);
  try {
    await p.goto(ENDERECO);
    if (!opcoes.noInicio) await p.getByRole("button", { name: "Marcas" }).click();
    if (opcoes.marca) await abrir(p, opcoes.marca);
    await fazer(p);
    assert.deepEqual(consola, [], "erros na consola");
    resultados.push({ nome, ok: true });
  } catch (e) {
    resultados.push({ nome, ok: false, motivo: String(e?.message ?? e).split("\n").slice(0, 12).join("\n") });
    await p.screenshot({ path: path.join(CAPTURAS, `marcas-falhou-${testes.findIndex((t) => t.nome === nome)}.png`) }).catch(() => undefined);
  }
  await contexto.close();
}
const abrir = async (p, nome) => { await p.getByRole("button", { name: nome }).click(); await p.getByRole("heading", { level: 1, name: nome }).waitFor(); };
const ha = (p, texto) => p.getByText(texto, { exact: false }).first().waitFor();
const area = (p) => p.evaluate(() => navigator.clipboard.readText());
const falso = (p, f, ...a) => p.evaluate(`(${f})(window.falso, ...${JSON.stringify(a)})`);
const seccoes = (p) => p.getByRole("group", { name: "Secções" });
const cartoes = (p) => p.locator(".mc-ficheiro");
const cartao = (p, nome, formato = "") => cartoes(p).filter({ hasText: nome }).filter({ hasText: formato }).first();
const naDescarga = (p) => p.getByRole("region", { name: "Descarga" });

funcao("abrir as Marcas a partir do Início", async (p) => {
  const b = p.getByRole("button", { name: "Marcas" });
  assert.equal(await b.count(), 1);
  await b.click();
  await p.getByRole("heading", { level: 1, name: "Marcas" }).waitFor();
  await p.getByRole("button", { name: "Voltar ao Estúdio" }).click();
  await p.getByRole("heading", { level: 1, name: "HN Estúdio" }).waitFor();
}, { noInicio: true });
funcao("sem conta, pede para entrar, e depois mostra as marcas", async (p) => {
  await ha(p, "Entrar com a conta do Hub");
  assert.ok(await p.locator(".area").evaluate((a) => a.scrollHeight <= a.clientHeight), "há barra de deslocamento num ecrã que cabe todo");
  await p.getByLabel("E-mail").fill("ensaio@exemplo.pt");
  await p.getByLabel("Palavra-passe").fill("errada");
  await p.getByRole("button", { name: "Entrar" }).click();
  await ha(p, "E-mail ou palavra-passe errados.");
  await p.getByLabel("Palavra-passe").fill("certa");
  await p.getByRole("button", { name: "Entrar" }).click();
  await ha(p, "Aurora Inventada");
}, { semConta: true });
funcao("lista das marcas, com contas, secções e licenças", async (p) => {
  const c = p.getByRole("button", { name: "Aurora Inventada" });
  const texto = await c.innerText();
  for (const x of ["Aurora PT · Aurora ES", "Logótipos · Cores · Fontes · Música", "2 licenças passaram do prazo", "1 licença acaba em 30 dias ou menos"]) assert.ok(texto.includes(x), x);
  assert.equal(await c.locator(".mc-faixa span").count(), 2, "uma cor sem HEX não se pinta");
  assert.ok((await p.getByRole("button", { name: "Bruma Inventada" }).innerText()).includes("Ainda sem nada no Hub"));
});
funcao("procurar uma marca", async (p) => {
  await p.getByLabel("Procurar uma marca").fill("BRÚMA");
  assert.equal(await p.locator(".mc-marca").count(), 1);
  await p.getByLabel("Procurar uma marca").fill("zzz");
  await ha(p, "Nenhuma marca com «zzz».");
});
for (const [codigo, frase] of [["sem_permissao", "não tem acesso ao Marketing"], ["sem_rede", "Sem ligação. Verifica a internet"], ["hub", "Erro inventado 500"]]) {
  funcao(`lista que não se consegue ler: ${codigo}`, async (p) => {
    await ha(p, "Não consegui ler do Hub.");
    await ha(p, frase);
    assert.equal(await p.getByText("Não há marcas").count(), 0, "uma falha não é «não há»");
    await falso(p, "(F) => { F.erroDaLista = null; }");
    await p.getByRole("button", { name: "Tentar outra vez" }).click();
    await ha(p, "Aurora Inventada");
    assert.equal(await p.getByText("Não consegui ler do Hub.").count(), 0);
  }, { erroDaLista: codigo });
}
funcao("a sessão acabou: entra-se outra vez ali mesmo", async (p) => {
  await ha(p, "A sessão do Hub acabou.");
  await falso(p, "(F) => { F.erroDaLista = null; }");
  await p.getByLabel("E-mail").fill("ensaio@exemplo.pt");
  await p.getByLabel("Palavra-passe").fill("certa");
  await p.getByRole("button", { name: "Entrar" }).click();
  await ha(p, "Aurora Inventada");
}, { erroDaLista: "sem_sessao" });
funcao("não há marcas, com acesso", async (p) => {
  await ha(p, "Aurora Inventada");
  await falso(p, "(F) => { F.lista = []; }");
  await p.getByRole("button", { name: "Ler outra vez do Hub" }).click();
  await ha(p, "Não há marcas activas no Hub.");
});
funcao("ler outra vez: uma falha não apaga o que se via", async (p) => {
  await falso(p, "(F) => { F.erroDaFicha = 'sem_rede'; }");
  await p.getByRole("button", { name: "Ler outra vez do Hub" }).click();
  await ha(p, "O que se vê é o que se leu antes.");
  assert.ok(await cartao(p, "Negativo").isVisible());
  await falso(p, "(F) => { F.erroDaFicha = null; F.fichas.aurora.cores[1].nome = 'Verde novo'; }");
  await p.getByRole("button", { name: "Tentar outra vez" }).first().click();
  await ha(p, "Verde novo");
  await ha(p, "Lido do Hub às");
}, { marca: "Aurora Inventada" });
funcao("uma marca que saiu do Hub", async (p) => {
  await falso(p, "(F) => { F.erroDaFicha = 'nao_existe'; }");
  await p.getByRole("button", { name: "Bruma Inventada" }).click();
  await ha(p, "Já não está no Hub");
  assert.equal(await p.getByRole("button", { name: "Tentar outra vez" }).count(), 0);
});
funcao("marca sem ficheiros nem cores", async (p) => {
  await ha(p, "Esta marca ainda não tem ficheiros no Hub.");
  await ha(p, "Sem nada no Hub em: Logótipos, Cores, Fontes");
  assert.equal(await p.getByRole("button", { name: "Descarregar a marca toda" }).count(), 0);
}, { marca: "Bruma Inventada" });
funcao("copiar HEX, RGB, CMYK e Pantone; o que falta diz-se", async (p) => {
  for (const [tipo, v] of [["HEX", "#1F55E0"], ["RGB", "31 85 224"], ["CMYK", "86 62 0 12"], ["Pantone", "2728 C"]]) {
    await p.getByRole("button", { name: `Copiar ${tipo} ${v}` }).click();
    await ha(p, `Copiado: ${v}`);
    assert.equal(await area(p), v);
  }
  const verde = p.locator(".mc-cor").filter({ hasText: "Verde" });
  assert.equal(await verde.getByText("Por preencher no Hub").count(), 2);
  assert.equal(await verde.getByRole("button").count(), 2, "o que falta não é um botão");
  assert.equal(await p.locator(".mc-cor").filter({ hasText: "Cor sem nome" }).getByText("Por preencher no Hub").count(), 4);
}, { marca: "Aurora Inventada" });
funcao("copiar as cores todas", async (p) => {
  await p.getByRole("button", { name: "Copiar as cores todas" }).click();
  await ha(p, "Copiado: as cores todas");
  assert.equal((await area(p)).split("\n")[0], "Azul Aurora · HEX #1F55E0 · RGB 31 85 224 · CMYK 86 62 0 12 · Pantone 2728 C");
}, { marca: "Aurora Inventada" });
funcao("não conseguir copiar diz-se", async (p) => {
  await p.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("não")); });
  await p.getByRole("button", { name: "Copiar HEX #1F55E0" }).click();
  await ha(p, "Não consegui copiar.");
}, { marca: "Aurora Inventada" });
funcao("miniaturas: imagem a sério, fundo por baixo e no máximo quatro pedidos de cada vez", async (p) => {
  const img = cartao(p, "Negativo").locator("img");
  await img.waitFor();
  assert.ok(await img.evaluate((i) => i.naturalWidth > 0));
  const antes = await falso(p, "(F) => F.pedidas.length");
  assert.ok(antes < 26, `pediu ${antes} sem se ter descido`);
  const fundo = () => cartao(p, "Negativo").locator(".mc-vista").evaluate((x) => { const s = getComputedStyle(x); return s.backgroundImage !== "none" ? "xadrez" : s.backgroundColor; });
  assert.equal(await fundo(), "xadrez");
  await p.getByRole("button", { name: "Escuro", exact: true }).click();
  assert.equal(await fundo(), "rgb(23, 23, 28)");
  await p.getByRole("button", { name: "Claro", exact: true }).click();
  assert.equal(await fundo(), "rgb(255, 255, 255)");
  await cartao(p, "Intro").scrollIntoViewIfNeeded();
  await cartao(p, "Intro").locator("img").waitFor();
  const { maximo, pedidas } = await falso(p, "(F) => ({ maximo: F.maximo, pedidas: F.pedidas })");
  assert.ok(maximo <= 4, `${maximo} ao mesmo tempo`);
  assert.equal(new Set(pedidas).size, pedidas.length, "pediu o mesmo duas vezes");
  assert.ok(!pedidas.includes("musica") && !pedidas.includes("ligacao"));
}, { marca: "Aurora Inventada" });
funcao("de um SVG muito grande vê-se a miniatura", (p) => cartao(p, "Enorme").locator("img").waitFor(), { marca: "Aurora Inventada" });
funcao("miniatura que falha diz porquê e deixa tentar", async (p) => {
  await cartao(p, "Por partilhar").getByText("não está partilhado por ligação").waitFor();
  assert.equal(await cartao(p, "Por partilhar").getByRole("button", { name: "Tentar outra vez" }).count(), 0);
  await cartao(p, "Que falha à primeira").getByRole("button", { name: "Tentar outra vez" }).click();
  await cartao(p, "Que falha à primeira").locator("img").waitFor();
  await cartao(p, "Ondas").scrollIntoViewIfNeeded();
  await cartao(p, "Ondas").getByText("Sem miniatura").waitFor();
}, { marca: "Aurora Inventada" });
funcao("amostra das letras com o texto que se escrever", async (p) => {
  await seccoes(p).getByRole("button", { name: /^Fontes/ }).click();
  const a = cartao(p, "Letra Aurora").locator(".mc-amostra");
  await a.waitFor();
  assert.ok(await a.evaluate((x) => { const n = getComputedStyle(x).fontFamily.replaceAll('"', ""); return [...document.fonts].some((l) => l.family.replaceAll('"', "") === n && l.status === "loaded"); }), "a amostra não usa a letra descarregada");
  await p.getByLabel("Texto da amostra").fill("Olá, ação");
  assert.ok((await a.innerText()).startsWith("Olá, ação"));
  await cartao(p, "Letra estragada").getByText("não abre como letra").waitFor();
}, { marca: "Aurora Inventada" });
funcao("filtrar por secção e formato, procurar e limpar", async (p) => {
  await seccoes(p).getByRole("button", { name: /^Logótipos/ }).click();
  assert.equal(await cartoes(p).count(), 20);
  assert.equal(await p.locator(".mc-cor").count(), 0);
  await p.getByLabel("Formato").selectOption("PNG");
  assert.equal(await cartoes(p).count(), 9);
  await ha(p, "9 resultados");
  await p.getByLabel("Procurar pelo nome ou pelo uso").fill("versao 14");
  assert.equal(await cartoes(p).count(), 1);
  await ha(p, "1 resultado");
  await p.getByLabel("Procurar pelo nome ou pelo uso").fill("nada disto");
  await ha(p, "Nada com estes filtros.");
  await p.getByRole("button", { name: "Limpar os filtros" }).click();
  assert.equal(await p.locator(".mc-cor").count(), 3);
  await p.getByLabel("Procurar pelo nome ou pelo uso").fill("escuros"); // pelo uso
  assert.equal(await cartoes(p).count(), 1);
}, { marca: "Aurora Inventada" });
funcao("um formato que não há na secção nova larga-se", async (p) => {
  await p.getByLabel("Formato").selectOption("SVG");
  await seccoes(p).getByRole("button", { name: /^Manual/ }).click();
  assert.equal(await cartoes(p).count(), 1);
}, { marca: "Aurora Inventada" });
funcao("ler outra vez do Hub também repete as miniaturas", async (p) => {
  await cartao(p, "Por partilhar").getByText("não está partilhado por ligação").waitFor();
  await falso(p, "(F) => { F.partilhado = true; }");
  await p.getByRole("button", { name: "Ler outra vez do Hub" }).click();
  await cartao(p, "Por partilhar").locator("img").waitFor();
}, { marca: "Aurora Inventada" });
funcao("procurar depois de voltar de uma ficha não perde o foco", async (p) => {
  await p.getByRole("button", { name: "Todas as marcas" }).click();
  const campo = p.getByLabel("Procurar uma marca");
  await campo.click();
  await p.keyboard.type("bruma");
  assert.equal(await p.locator(".mc-marca").count(), 1);
  for (let i = 0; i < 5; i++) await p.keyboard.press("Backspace");
  assert.equal(await p.locator(".mc-marca").count(), 2);
  await p.keyboard.type("au");
  assert.equal(await campo.inputValue(), "au");
}, { marca: "Aurora Inventada" });
funcao("com o resumo de uma descarga à vista, a selecção fica por cima e clica-se", async (p) => {
  await p.getByRole("button", { name: "Descarregar Negativo SVG" }).click();
  await naDescarga(p).getByText("1 ficheiro descarregado").waitFor();
  await p.getByLabel("Seleccionar Principal SVG").check();
  const [a, b] = [await p.locator(".mc-seleccao").boundingBox(), await naDescarga(p).boundingBox()];
  assert.ok(a.y + a.height <= b.y, "tapam-se");
  await p.getByRole("button", { name: "Descarregar os seleccionados" }).click();
  await p.waitForFunction(() => window.falso.pedidos.length === 2);
}, { marca: "Aurora Inventada" });
funcao("tom de voz: ler e copiar", async (p) => {
  await seccoes(p).getByRole("button", { name: /^Tom de voz/ }).click();
  await ha(p, "Campo novo"); // um campo que o Estúdio não conhece mostra-se com o nome do Hub
  await p.getByRole("button", { name: "Copiar: Como fala" }).click();
  assert.equal(await area(p), "Trata por tu.\nFrases curtas.");
}, { marca: "Aurora Inventada" });
funcao("licenças: os cinco estados e as ligações", async (p) => {
  for (const [nome, frase] of [["Letra Aurora", "Licença sem data de validade no Hub"], ["Letra estragada", "Sem licença no Hub"], ["Intro", "Licença válida até"], ["Tema", "Licença passou do prazo a"], ["Tema curto", "Licença acaba a"]]) {
    assert.ok((await cartao(p, nome).innerText()).includes(frase), nome);
  }
  assert.equal(await cartao(p, "Negativo").locator(".mc-licenca").count(), 0);
  await cartao(p, "Letra Aurora").getByRole("button", { name: /Copiar a ligação da licença/ }).click();
  await ha(p, "Copiado: a ligação");
  assert.equal(await area(p), "https://licenca.exemplo/ofl");
  assert.equal(await cartao(p, "Intro").getByRole("link", { name: "Ver a licença" }).getAttribute("href"), "https://drive.google.com/licenca");
}, { marca: "Aurora Inventada" });
funcao("um registo que é só ligação", async (p) => {
  const c = cartao(p, "Modelo na rede");
  await c.getByText("Só uma ligação").waitFor();
  assert.equal(await c.getByRole("checkbox").count() + await c.getByRole("button", { name: /^Descarregar/ }).count(), 0);
  await c.getByRole("button", { name: /Copiar a ligação/ }).click();
  await ha(p, "Copiado: a ligação");
  assert.equal(await area(p), "https://modelos.exemplo/1");
}, { marca: "Aurora Inventada" });
funcao("ligações para o Hub e para o Drive", async (p) => {
  assert.equal(await p.getByRole("link", { name: "Abrir no Hub" }).getAttribute("href"), "https://hub.hnhitnails.com/marketing/marcas/aurora");
  assert.equal(await p.getByRole("link", { name: "Ver no Drive: Negativo SVG" }).getAttribute("href"), "https://drive.google.com/file/d/branco/view");
}, { marca: "Aurora Inventada" });
funcao("descarregar um ficheiro e abrir a pasta", async (p) => {
  await p.getByRole("button", { name: "Descarregar Negativo SVG" }).click();
  await naDescarga(p).getByText("1 ficheiro descarregado").waitFor();
  await naDescarga(p).getByText("Em C:\\Ensaio\\Marcas").waitFor();
  const { pedidos, janelas } = await falso(p, "(F) => F");
  assert.deepEqual([pedidos.length, pedidos[0].ids, pedidos[0].subpasta, pedidos[0].se_existir, pedidos[0].pasta], [1, ["branco"], null, null, "C:\\Ensaio\\Marcas"]);
  assert.equal(janelas[0].directory, true);
  await p.getByRole("button", { name: "Abrir a pasta" }).click();
  assert.deepEqual(await falso(p, "(F) => F.abertas"), ["C:\\Ensaio\\Marcas"]);
  await falso(p, "(F) => { F.naoAbre = true; }");
  await p.getByRole("button", { name: "Abrir a pasta" }).click();
  await ha(p, "Não consegui abrir a pasta.");
  await p.getByRole("button", { name: "Fechar" }).click();
  assert.equal(await naDescarga(p).count(), 0);
}, { marca: "Aurora Inventada" });
funcao("não escolher a pasta não descarrega nada", async (p) => {
  await falso(p, "(F) => { F.pasta = null; }");
  await p.getByRole("button", { name: "Descarregar Negativo SVG" }).click();
  await p.waitForFunction(() => window.falso.janelas.length === 1);
  await p.waitForTimeout(100);
  assert.equal(await falso(p, "(F) => F.pedidos.length"), 0);
  assert.equal(await naDescarga(p).count(), 0);
}, { marca: "Aurora Inventada" });
funcao("seleccionar vários, uma secção inteira e largar", async (p) => {
  await p.getByLabel("Seleccionar Negativo SVG").check();
  await ha(p, "1 ficheiro seleccionado · 244 KB");
  await p.getByLabel("Seleccionar tudo em Logótipos").check();
  await ha(p, "20 ficheiros seleccionados · 16 MB");
  await p.getByRole("button", { name: "Largar a selecção" }).click();
  assert.equal(await p.locator(".mc-ficheiro.marcado").count(), 0);
  await p.getByLabel("Seleccionar Negativo SVG").check();
  await p.getByLabel("Seleccionar Estrela SVG").check();
  await p.getByRole("button", { name: "Descarregar os seleccionados" }).click();
  await naDescarga(p).getByText("2 ficheiros descarregados").waitFor();
  const [x] = await falso(p, "(F) => F.pedidos");
  assert.deepEqual([x.ids, x.subpasta, x.seccoes], [["branco", "icone"], "Aurora Inventada", { logotipos: "Logótipos", icones: "Ícones e elementos" }]);
}, { marca: "Aurora Inventada" });
funcao("a marca toda, com as licenças por confirmar ditas antes", async (p) => {
  await p.getByRole("button", { name: "Descarregar a marca toda" }).click();
  const d = p.getByRole("dialog", { name: "Licenças por confirmar" });
  const texto = await d.innerText();
  assert.ok(texto.includes("Letra estragada (OTF): Sem licença no Hub") && texto.includes("Tema (WAV): Licença passou do prazo") && !texto.includes("Intro"), texto);
  await d.getByRole("button", { name: "Cancelar" }).click();
  assert.deepEqual(await falso(p, "(F) => [F.janelas.length, F.pedidos.length]"), [0, 0]);
  await p.getByRole("button", { name: "Descarregar a marca toda" }).click();
  await p.keyboard.press("Escape");
  assert.equal(await d.count(), 0);
  await p.getByRole("button", { name: "Descarregar a marca toda" }).click();
  await d.getByRole("button", { name: "Continuar" }).click();
  await naDescarga(p).getByText("28 ficheiros descarregados").waitFor();
  assert.equal(await falso(p, "(F) => F.pedidos[0].ids.includes('ligacao')"), false);
}, { marca: "Aurora Inventada" });
for (const [botao, valor] of [["Guardar com outro nome", "outro_nome"], ["Deixar os que lá estão", "saltar"], ["Substituir", "substituir"], ["Cancelar", null]]) {
  funcao(`ficheiros que já existem: ${botao}`, async (p) => {
    await falso(p, "(F) => { F.existem = Array.from({ length: 8 }, (_, i) => `ficheiro ${i}.png`); F.resultado = { branco: { como: 'saltado', erro: null } }; }");
    await p.getByRole("button", { name: "Descarregar Negativo SVG" }).click();
    const d = p.getByRole("dialog", { name: "Já existem na pasta" });
    await d.getByText("8 ficheiros com o mesmo nome.").waitFor();
    await d.getByText("e mais 2").waitFor();
    await d.getByRole("button", { name: botao }).click();
    if (valor) await naDescarga(p).getByText("Já lá estavam e não se mexeu: 1").waitFor();
    assert.deepEqual(await falso(p, "(F) => F.pedidos.map((x) => x.se_existir)"), valor ? [null, valor] : [null]);
    if (!valor) assert.equal(await naDescarga(p).count(), 0);
  }, { marca: "Aurora Inventada" });
}
funcao("andamento, parar, e descarregar os que faltam", async (p) => {
  await falso(p, "(F) => { F.demora = 150; }");
  await p.getByLabel("Seleccionar tudo em Logótipos").check();
  await p.getByRole("button", { name: "Descarregar os seleccionados" }).click();
  await naDescarga(p).getByText(/A descarregar Aurora Inventada: [2-9] de 20 ficheiros/).waitFor();
  assert.ok(Number(await p.getByRole("progressbar").getAttribute("aria-valuenow")) >= 10);
  assert.ok(await p.getByRole("button", { name: "Descarregar a marca toda" }).isDisabled(), "uma descarga de cada vez");
  await p.getByRole("button", { name: "Parar" }).click();
  await naDescarga(p).getByText("Por descarregar, porque paraste:").waitFor();
  const parados = Number((await naDescarga(p).innerText()).match(/porque paraste: (\d+)/)[1]);
  await falso(p, "(F) => { F.demora = 5; }");
  await p.getByRole("button", { name: "Descarregar os que faltam" }).click();
  await naDescarga(p).getByText("ficheiros descarregados").waitFor();
  const [a, b] = await falso(p, "(F) => F.pedidos");
  assert.ok(parados > 0 && parados < 20);
  assert.equal(b.ids.length, parados);
  assert.deepEqual([b.subpasta, b.pasta], [a.subpasta, a.pasta]);
}, { marca: "Aurora Inventada" });
funcao("um ficheiro que falha diz porquê, e repete-se só esse", async (p) => {
  await falso(p, "(F) => { F.resultado = { branco: { como: 'falhou', erro: { codigo: 'limite_do_drive', detalhe: '' } }, icone: { como: 'falhou', erro: { codigo: 'nao_existe', detalhe: '' } } }; }");
  for (const x of ["Negativo SVG", "Estrela SVG", "Principal PNG"]) await p.getByLabel(`Seleccionar ${x}`).check();
  await p.getByRole("button", { name: "Descarregar os seleccionados" }).click();
  await naDescarga(p).getByText("Falharam: 2").waitFor();
  await naDescarga(p).getByText("limite de descargas deste ficheiro").waitFor();
  await falso(p, "(F) => { F.resultado = null; }");
  await p.getByRole("button", { name: "Descarregar os que faltam" }).click();
  await naDescarga(p).getByText("1 ficheiro descarregado").waitFor();
  const x = await falso(p, "(F) => F.pedidos[1]");
  assert.deepEqual([x.ids, x.subpasta, x.ocupados], [["branco"], "Aurora Inventada", ["png.png"]], "o que já não existe não se repete, e a pasta é a mesma");
}, { marca: "Aurora Inventada" });
funcao("sem espaço no disco: diz, e deixa escolher outra pasta", async (p) => {
  await falso(p, "(F) => { F.erroDaDescarga = 'sem_espaco'; }");
  await p.getByRole("button", { name: "Descarregar Negativo SVG" }).click();
  await naDescarga(p).getByText("Não há espaço no disco para estes ficheiros.").waitFor();
  await naDescarga(p).getByRole("button", { name: "Tentar outra vez" }).click();
  await naDescarga(p).getByText("1 ficheiro descarregado").waitFor();
  assert.equal(await falso(p, "(F) => F.janelas.length"), 2);
}, { marca: "Aurora Inventada" });
funcao("sair do módulo não pára a descarga", async (p) => {
  await falso(p, "(F) => { F.demora = 120; }");
  await p.getByLabel("Seleccionar tudo em Logótipos").check();
  await p.getByRole("button", { name: "Descarregar os seleccionados" }).click();
  await naDescarga(p).getByText("de 20 ficheiros").waitFor();
  await p.getByRole("button", { name: "Voltar ao Estúdio" }).click();
  await p.waitForTimeout(400);
  await p.getByRole("button", { name: "Marcas" }).click();
  await naDescarga(p).getByText("20 ficheiros descarregados").waitFor();
}, { marca: "Aurora Inventada" });
funcao("só com o teclado: abrir, voltar ao mesmo sítio e responder", async (p) => {
  await ha(p, "Aurora Inventada");
  await p.getByLabel("Procurar uma marca").focus();
  await p.keyboard.press("Tab");
  await p.keyboard.press("Tab");
  await p.keyboard.press("Enter");
  const foco = () => p.evaluate(() => document.activeElement?.textContent ?? "");
  await p.getByRole("heading", { level: 1, name: "Bruma Inventada" }).waitFor();
  assert.equal(await foco(), "Bruma Inventada");
  await p.getByRole("button", { name: "Todas as marcas" }).focus();
  await p.keyboard.press("Enter");
  await p.locator(".mc-marca").first().waitFor();
  assert.ok((await foco()).includes("Bruma Inventada"), "o foco volta à marca de onde se veio");
  await p.keyboard.press("Shift+Tab");
  await p.keyboard.press("Enter");
  await p.getByRole("heading", { level: 1, name: "Aurora Inventada" }).waitFor();
  await p.getByRole("button", { name: "Descarregar Tema WAV" }).focus();
  await p.keyboard.press("Enter");
  const d = p.getByRole("dialog");
  await d.waitFor();
  for (let i = 0; i < 6; i++) {
    await p.keyboard.press("Tab");
    assert.ok(await p.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest("dialog")), "o foco saiu da pergunta");
  }
  await p.keyboard.press("Escape");
  assert.equal(await d.count(), 0);
  assert.equal(await p.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Descarregar Tema WAV", "o foco volta ao botão");
});
funcao("as cinco línguas, sem nada a sair do ecrã", async (p) => {
  for (const [id, botao] of [["en", "Download the whole brand"], ["fr", "Télécharger toute la marque"], ["it", "Scarica tutto il marchio"], ["es", "Descargar toda la marca"], ["pt", "Descarregar a marca toda"]]) {
    await p.locator(".topo-lingua").selectOption(id);
    await p.getByRole("button", { name: botao }).waitFor();
    const { cru, largo } = await p.evaluate(() => ({ cru: document.body.innerText.match(/\bmc\.[a-z_.]+|\{\w+\}/g), largo: [...document.querySelectorAll(".area, .mc-ficheiro, .mc-cor, .mc-filtros")].filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => `${x.className}: ${[...x.querySelectorAll("*")].filter((y) => y.getBoundingClientRect().right > x.getBoundingClientRect().right).map((y) => y.className + y.textContent.slice(0, 40)).slice(0, 3)}`) }));
    assert.deepEqual([id, cru, largo], [id, null, []]);
  }
}, { marca: "Aurora Inventada", ecra: { width: 1100, height: 700 } });
for (const tema of ["claro", "escuro"]) {
  funcao(`capturas e acessibilidade, tema ${tema}`, async (p) => {
    if (tema === "escuro") await p.getByRole("button", { name: "Tema escuro" }).click();
    const problemas = [];
    const tirar = async (nome) => {
      await p.waitForTimeout(250);
      await p.screenshot({ path: path.join(CAPTURAS, `marcas-${nome}-${tema}.png`) });
      if (!process.env.HN_AXE) return;
      if (!(await p.evaluate(() => "axe" in window))) await p.addScriptTag({ path: process.env.HN_AXE });
      const r = await p.evaluate(() => window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }));
      // O botão cor-de-rosa da marca, comum a todos os módulos, tem 4,44 de contraste em vez de 4,5: está em docs/funcoes.md.
      for (const v of r.violations) if (v.id === "color-contrast") v.nodes = v.nodes.filter((n) => !String(n.target).includes("botao-principal"));
      problemas.push(...r.violations.filter((v) => v.nodes.length).map((v) => `${nome}: ${v.id} ${v.nodes.slice(0, 3).map((n) => `${n.target} ${n.any[0]?.message ?? ""}`).join(" | ")}`));
    };
    await ha(p, "Aurora Inventada");
    await tirar("lista");
    await abrir(p, "Aurora Inventada");
    await cartao(p, "Negativo").locator("img").waitFor();
    await tirar("ficha");
    await seccoes(p).getByRole("button", { name: /^Logótipos/ }).click();
    await p.getByLabel("Seleccionar Negativo SVG").check();
    await tirar("logotipos");
    await seccoes(p).getByRole("button", { name: /^Fontes/ }).click();
    await cartao(p, "Letra Aurora").locator(".mc-amostra").waitFor();
    await tirar("fontes");
    await seccoes(p).getByRole("button", { name: /^Música/ }).click();
    await tirar("musica");
    await seccoes(p).getByRole("button", { name: /^Tom de voz/ }).click();
    await tirar("voz");
    await p.getByRole("button", { name: "Descarregar a marca toda" }).click();
    await tirar("pergunta");
    await falso(p, "(F) => { F.demora = 100; F.resultado = { privado: { como: 'falhou', erro: { codigo: 'nao_partilhado', detalhe: '' } } }; }");
    await p.getByRole("button", { name: "Continuar" }).click();
    await naDescarga(p).getByText("de 28 ficheiros").waitFor();
    await tirar("a-descarregar");
    await naDescarga(p).getByText("27 ficheiros descarregados").waitFor();
    await tirar("descarregado");
    assert.deepEqual(problemas, []);
  }, { capturas: true });
}

const so = process.argv.slice(2);
const fila = testes.filter((t) => !so.length || so.some((x) => t.nome.includes(x)));
await Promise.all(navegadores.map(async (n) => { for (let t; (t = fila.shift()); ) await correr(n, t); await n.close(); }));
for (const t of testes) { const r = resultados.find((x) => x.nome === t.nome); if (r) console.log(`${r.ok ? "passou" : "FALHOU"}  ${r.nome}${r.motivo ? `\n        ${r.motivo.replaceAll("\n", "\n        ")}` : ""}`); }
console.log(`${resultados.filter((r) => r.ok).length} passaram, ${resultados.filter((r) => !r.ok).length} falharam${process.env.HN_AXE ? "" : " (sem o axe: a acessibilidade não se mediu)"}`);
writeFileSync(path.join(CAPTURAS, "marcas.json"), JSON.stringify(resultados, null, 1));
servidor.close();
process.exitCode = resultados.every((r) => r.ok) ? 0 : 1;
