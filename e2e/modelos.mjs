// O módulo Modelos no programa verdadeiro, com os motores verdadeiros: começar de um modelo, as quatro medidas, o texto que não
// cabe, trocar a imagem, exportar, guardar como modelo (Foto e Vetor), duplicar, mudar o nome e apagar. Sem sessão no Hub: aqui
// não se partilha nada. Confere os ficheiros no disco. À parte do testes.mjs, para uma falha de um não esconder o outro.
// Variáveis: as do testes.mjs.
//
//   node modelos.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { remote } from "webdriverio";
import { gerarFotografia } from "./foto.mjs";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const CAPTURAS = path.join(aqui, "capturas", "modelos");
const APP = process.env.HN_APP ?? path.join(aqui, "..", "src-tauri", "target", "release", "hn-estudio.exe");
const PORTA = 4448;
mkdirSync(CAPTURAS, { recursive: true });
const PASTA = mkdtempSync(path.join(tmpdir(), "hn-modelos-provas-"));
process.env.HN_TESTE_EXPORTAR = PASTA;
process.env.HN_TESTE_FOTO = gerarFotografia(path.join(PASTA, "fotografia.png"));

const args = ["--port", String(PORTA), "--native-port", String(PORTA + 1)];
if (process.env.MSEDGEDRIVER) args.push("--native-driver", process.env.MSEDGEDRIVER);
const driver = spawn(process.env.TAURI_DRIVER ?? "tauri-driver", args, { stdio: ["ignore", "inherit", "inherit"] });
async function esperarPorta(fim = Date.now() + 30_000) {
  while (!(await new Promise((ok) => { const s = net.connect(PORTA, "127.0.0.1"); s.once("connect", () => (s.end(), ok(true))); s.once("error", () => ok(false)); }))) {
    if (Date.now() > fim) throw new Error("o tauri-driver não abriu");
    await new Promise((ok) => setTimeout(ok, 250));
  }
}

let browser;
const feitos = [];
// O nome de cada corrida é só dela: os ficheiros do ensaio ficam na pasta de trabalhos desta máquina.
const N = Date.now().toString(36);
const js = async (f, ...a) => {
  const r = await browser.executeAsync(`const pronto = arguments[arguments.length - 1]; const a = arguments[0]; Promise.resolve().then(() => (${f})(...a)).then((v) => pronto({ v: v === undefined ? null : v }), (e) => pronto({ e: e && e.codigo ? e.codigo + ": " + e.detalhe : String(e) }));`, a);
  if (r.e !== undefined) throw new Error(r.e);
  return r.v;
};
const pedir = (comando, a) => js((c, x) => window.__TAURI_INTERNALS__.invoke(c, x), comando, a ?? {});
const esperar = (f, motivo, ...a) => browser.waitUntil(() => js(f, ...a), { timeout: 60_000, interval: 200, timeoutMsg: motivo });
const ha = (texto) => esperar((t) => document.body.innerText.includes(t), `não apareceu «${texto}»`, texto);
/** Carrega no botão com este nome, dentro da janela aberta se houver uma. `parte`: basta começar assim. */
async function carregar(nome, parte = false) {
  const achar = (n, p, clicar) => {
    const onde = [...document.querySelectorAll("dialog[open]")].pop() ?? document;
    const b = [...onde.querySelectorAll("button")].find((x) => { const d = (x.getAttribute("aria-label") ?? x.innerText).trim(); return !x.disabled && (p ? d.startsWith(n) || x.innerText.trim().startsWith(n) : d === n || x.innerText.trim() === n); });
    if (b && clicar) b.click();
    return Boolean(b);
  };
  await esperar(achar, `não há o botão «${nome}»`, nome, parte, false);
  await js(achar, nome, parte, true);
}
const cartao = async (nome) => {
  await esperar((n) => [...document.querySelectorAll(".modelos-cartao")].some((x) => x.innerText.includes(n)), `não há o cartão «${nome}»`, nome);
  await js((n) => [...document.querySelectorAll(".modelos-cartao")].find((x) => x.innerText.includes(n)).click(), nome);
};
/** Escreve num campo pelo nome dele, como quem escreve e sai do campo. */
const escrever = (nome, valor) => js((n, v) => {
  const onde = [...document.querySelectorAll("dialog[open]")].pop() ?? document;
  const c = [...onde.querySelectorAll("input, textarea, select")].find((x) => (x.getAttribute("aria-label") ?? x.labels?.[0]?.innerText ?? "").trim().startsWith(n));
  if (!c) throw new Error(`não há o campo «${n}»`);
  c.focus();
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(c), "value").set.call(c, v);
  c.dispatchEvent(new Event("input", { bubbles: true }));
  c.dispatchEvent(new Event("change", { bubbles: true }));
  c.blur();
}, nome, valor);
/** Uma de cada vez, como quem carrega: o ecrã volta a desenhar-se entre duas. */
const marcarTodas = async () => {
  for (;;) {
    if (!(await js(() => { const c = [...document.querySelectorAll("dialog[open] input[type=checkbox]")].find((x) => !x.checked && !x.disabled); c?.click(); return Boolean(c); }))) return;
    await browser.pause(60);
  }
};
const guardado = async () => { await browser.pause(150); await esperar(() => [...document.querySelectorAll("[role=status]")].some((x) => x.innerText.trim() === "Guardado"), "não acabou de gravar"); };
const folhas = (n) => esperar((q) => document.querySelectorAll(".modelos-folha img").length === q, `não apareceram as ${n} medidas`, n);
const exportarParado = () => js(() => [...document.querySelectorAll("button")].find((b) => b.innerText.trim() === "Exportar todas").disabled);
const irAosModelos = async () => { await js(() => window.__hnTeste.ir("modelos")); await esperar(() => document.querySelector("h1")?.innerText.trim() === "Modelos", "não abriu a lista de modelos"); };
const medidaDoPng = (c) => { const b = readFileSync(c); return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`; };
const medidaDoJpeg = (c) => { const b = readFileSync(c); for (let i = 2; i < b.length;) { if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xc2) return `${b.readUInt16BE(i + 7)}x${b.readUInt16BE(i + 5)}`; i += 2 + b.readUInt16BE(i + 2); } return "?"; };
const QUATRO = ["1080x1080", "1080x1350", "1080x1920", "1920x1080"];
const GRANDE = "Uma frase grande de mais para esta caixa, que antes perdia as últimas palavras sem ninguém dar por isso: dura três semanas";

async function passo(nome, f) {
  try {
    await f();
    const erros = await browser.execute(() => (window.__hnErros ?? []).splice(0));
    assert.deepEqual(erros, [], "erros na consola");
    feitos.push(true);
    console.log(`✓ ${nome}`);
  } catch (e) {
    feitos.push(false);
    console.log(`✗ ${nome} — ${e.message}`);
    await browser.execute(() => { (window.__hnErros ?? []).splice(0); }).catch(() => undefined);
    await browser.saveScreenshot(path.join(CAPTURAS, `falhou-${feitos.length}.png`)).catch(() => undefined);
    // Uma janela que ficou aberta tapava o passo seguinte.
    await js(() => { document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); }).catch(() => undefined);
  }
}

/** Os passos que a Foto e o Vetor têm em comum, a partir de uma peça aberta em quatro medidas. */
async function percorrer(ferramenta, imagem, ext, medida, titulo) {
  await passo(`${ferramenta}: um texto que não cabe avisa e não deixa exportar`, async () => {
    await escrever("Título", GRANDE);
    await ha("não cabe na caixa: faltam palavras na imagem");
    await guardado();
    assert.equal(await exportarParado(), true, "deixava exportar com palavras a menos");
    await browser.saveScreenshot(path.join(CAPTURAS, `${ferramenta}-nao-cabe.png`));
    // O mesmo dentro da Foto e do Vetor, na janela de exportar. Abre-se uma medida e volta-se.
    await carregar("Acertar só esta", true);
    await carregar("Exportar");
    await ha("Há um texto que não cabe na caixa");
    const seguir = () => js(() => !([...document.querySelectorAll("dialog[open] button")].find((b) => b.innerText.trim() === "Escolher onde gravar")?.disabled));
    assert.equal(await seguir(), false, "a janela de exportar deixava seguir com palavras a menos");
    await browser.saveScreenshot(path.join(CAPTURAS, `${ferramenta}-exportar-nao-cabe.png`));
    await js(() => document.querySelector("dialog[open] .texto-a-mais input").click());
    await browser.pause(150);
    assert.equal(await seguir(), true, "não deixa seguir depois de aceitar");
    await carregar("Fechar");
    await js(() => window.__hnTeste.ir("modelosMedidas"));
    await browser.pause(300);
    if (await js((n) => document.querySelector("h1")?.innerText.trim() !== n && Boolean([...document.querySelectorAll(".modelos-cartao")].find((x) => x.innerText.includes(n))), titulo)) await cartao(titulo);
    await folhas(4);
    await guardado();
    await escrever("Título", "Curso de Julho");
    await guardado();
    assert.equal(await exportarParado(), false, "continua sem deixar exportar depois de caber");
  });
  await passo(`${ferramenta}: depois de um minuto parado, a primeira mudança também entra`, async () => {
    await pedir("modelos_largar"); // o que o relógio faz
    await escrever("Título", "Curso de Agosto");
    await guardado();
    assert.equal(await js(() => /Não consegui|não se conseguiu|não abre/.test(document.body.innerText)), false, "a primeira mudança falhou");
  });
  await passo(`${ferramenta}: trocar a imagem em todas as medidas`, async () => {
    await carregar(`Trocar: ${imagem}`);
    await guardado();
    assert.equal(await js(() => /Não consegui|não se conseguiu/.test(document.body.innerText)), false, "uma medida falhou");
    await browser.saveScreenshot(path.join(CAPTURAS, `${ferramenta}-medidas.png`));
  });
  await passo(`${ferramenta}: exportar as quatro medidas`, async () => {
    const antes = new Set(readdirSync(PASTA));
    await carregar("Exportar todas");
    const novos = () => readdirSync(PASTA).filter((f) => !antes.has(f) && f.endsWith(`.${ext}`));
    await browser.waitUntil(() => novos().length === 4, { timeout: 120_000, timeoutMsg: `saíram ${novos().length} ficheiros de 4` });
    await browser.pause(500);
    assert.deepEqual(novos().map((f) => medida(path.join(PASTA, f))).sort(), QUATRO);
  });
}

try {
  await esperarPorta();
  browser = await remote({
    hostname: "127.0.0.1", port: PORTA, logLevel: "warn", connectionRetryTimeout: 120_000,
    capabilities: { "wdio:enforceWebDriverClassic": true, "tauri:options": { application: APP } },
  });
  await browser.setWindowSize(1440, 900).catch(() => undefined);
  await browser.waitUntil(() => browser.execute(() => Boolean(window.__hnTeste?.ir)), { timeout: 30_000, timeoutMsg: "a app não arrancou" });
  await browser.setTimeout({ script: 120_000 });
  await irAosModelos();

  await passo("a lista diz que sem sessão só há os deste computador, em claro e escuro", async () => {
    await ha("Sem sessão no Hub só se vêem os modelos deste computador e os do programa.");
    for (const tema of ["escuro", "claro"]) {
      await js((t) => window.__hnTeste.tema(t), tema);
      await browser.pause(200);
      await browser.saveScreenshot(path.join(CAPTURAS, `lista-${tema}.png`));
    }
  });
  await passo("Foto: começar de um modelo do programa, nas quatro medidas", async () => {
    await cartao("Título e fotografia");
    await carregar("Começar um trabalho");
    await escrever("Nome do trabalho", `Foto ${N}`);
    await marcarTodas();
    await carregar("Começar um trabalho");
    await folhas(4);
    await guardado();
    const meus = (await pedir("foto_trabalhos")).filter((t) => t.dados?.conjunto && t.caminho.includes(N));
    assert.equal(meus.length, 4);
    assert.ok(meus.every((t) => existsSync(t.caminho)), "faltam ficheiros no disco");
  });
  await percorrer("foto", "Fotografia", "jpg", medidaDoJpeg, `Foto ${N}`);

  const guardar = async (trabalho, nome) => {
    await irAosModelos();
    await carregar("Guardar um trabalho como modelo");
    await cartao(trabalho);
    await ha("O que se muda");
    await escrever("Nome", nome);
    await carregar("Guardar modelo");
    await cartao(nome);
    const m = (await pedir("modelos_lista")).filter((x) => x.dados?.nome === nome);
    assert.equal(m.length, 1);
    assert.ok(existsSync(m[0].caminho));
    return m[0].caminho;
  };
  await passo("Foto: guardar como modelo, duplicar, mudar o nome e apagar", async () => {
    const c = await guardar(`Foto ${N}`, `Modelo ${N}`);
    await carregar("Duplicar");
    await ha(`Duplicado: «Modelo ${N} (cópia)»`);
    await carregar("Mudar o nome");
    await escrever("Nome", `Outro ${N}`);
    await carregar("Guardar");
    await ha(`O modelo chama-se agora «Outro ${N}».`);
    await carregar("Apagar…");
    await carregar("Apagar o modelo");
    await ha(`Apagado: «Outro ${N}».`);
    const nomes = (await pedir("modelos_lista")).map((x) => x.dados?.nome).filter((x) => x?.includes(N));
    assert.deepEqual(nomes, [`Modelo ${N}`]);
    assert.ok(existsSync(c));
  });

  await passo("Vetor: guardar um desenho como modelo e começar dele, nas quatro medidas", async () => {
    const vetor = (pedido) => js(async (p) => {
      const b = await window.__TAURI_INTERNALS__.invoke("vetor_pedir", { pedido: p, partilhada: false });
      const v = new DataView(b);
      return JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, v.getUint32(0, true))));
    }, pedido);
    const fazer = async (id, p) => (await vetor({ pedido: "fazer", id, p })).resultado;
    const nome = async (id, name) => fazer("object.setProps", { ids: [id], name });
    await vetor({ pedido: "novo", largura: 1080, altura: 1350, vista: { x: 0, y: 0, zoom: 1, largura: 100, altura: 100, densidade: 1 } });
    const fundo = await fazer("shape.rectangle", { x: 0, y: 0, width: 1080, height: 1350 });
    await fazer("paint.setFill", { ids: [fundo.id], color: "#fbe3ec" });
    await nome(fundo.id, "Fundo");
    await fazer("select.none", {});
    await vetor({ pedido: "colocar", caminho: process.env.HN_TESTE_FOTO, params: { rect: [240, 420, 480, 600] } });
    await nome((await vetor({ pedido: "partes" })).partes[0].id, "Retrato");
    const t = await fazer("text.create", { x: 90, y: 200, text: "Curso de Verão", size: 90, area: { width: 900, height: 180 } });
    await nome(t.id, "Título");
    await pedir("vetor_criar", { titulo: `Vetor ${N}`, dados: { titulo: `Vetor ${N}`, largura: 1080, altura: 1350, miniatura: null, origem: null } });
    await guardar(`Vetor ${N}`, `Desenho ${N}`);
    await carregar("Começar um trabalho");
    await escrever("Nome do trabalho", `Conjunto ${N}`);
    await marcarTodas();
    await carregar("Começar um trabalho");
    await folhas(4);
    await guardado();
    assert.equal((await pedir("vetor_trabalhos")).filter((x) => x.dados?.conjunto && x.caminho.includes(N)).length, 4);
  });
  await percorrer("vetor", "Retrato", "png", medidaDoPng, `Conjunto ${N}`);
} catch (e) {
  feitos.push(false);
  console.error(`✗ ${e.message}`);
} finally {
  await browser?.deleteSession().catch(() => undefined);
  driver.kill();
}
console.log(`Modelos: ${feitos.filter(Boolean).length} de ${feitos.length} passaram`);
process.exit(feitos.length >= 10 && feitos.every(Boolean) ? 0 : 1);
