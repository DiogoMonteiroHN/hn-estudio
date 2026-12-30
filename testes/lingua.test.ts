import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const memoria = new Map<string, string>([["hn-estudio.lingua-da-conta", "fr"]]);
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => memoria.get(k) ?? null, setItem: (k: string, v: string) => void memoria.set(k, v), removeItem: (k: string) => void memoria.delete(k) },
});
const { escolherLingua, lerLingua, linguaAgora, LINGUAS, mudarLinguaDaConta, traduzir } = await import("../src/lingua/lingua.ts");
const { PT, TEXTOS } = await import("../src/lingua/textos.ts");
const { MODULOS, ONDE, BARRAS, porFazer } = await import("../src/ecras/base/modulos.ts");

test("as cinco línguas do Hub têm os textos todos, com os mesmos valores por preencher", () => {
  assert.deepEqual(LINGUAS.map((l) => l.id).sort(), ["en", "es", "fr", "it", "pt"]);
  const buracos = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const { id } of LINGUAS) {
    assert.deepEqual(Object.keys(TEXTOS[id]).sort(), Object.keys(PT).sort(), id);
    for (const [k, v] of Object.entries(PT)) {
      const dele = TEXTOS[id][k as keyof typeof PT];
      assert.ok(dele.trim(), `${id} · ${k} vazio`);
      assert.equal(buracos(dele), buracos(v), `${id} · ${k}`);
    }
  }
});

test("a escolha neste computador ganha à da conta, e sem nenhuma é português", () => {
  assert.equal(linguaAgora().lingua, "fr"); // a da conta, lembrada de antes
  escolherLingua("it");
  mudarLinguaDaConta("es");
  assert.deepEqual(linguaAgora(), { lingua: "it", escolhida: "it", daConta: "es" });
  escolherLingua(null);
  assert.equal(linguaAgora().lingua, "es");
  mudarLinguaDaConta(null); // saiu do Hub, ou nunca lá escolheu
  assert.equal(linguaAgora().lingua, "pt");
  assert.equal(memoria.size, 0);
  assert.equal(lerLingua("de"), null);
});

test("os valores entram na frase", () => {
  assert.equal(traduzir("pt", "inicio.por_fazer", { n: 3 }), "3 peças por fazer");
  assert.equal(traduzir("en", "modulo", { nome: "Video" }), "Video module");
});

test("cada módulo que abre leva a um ecrã com sítio na moldura; os outros não abrem nada", () => {
  for (const m of MODULOS) if (m.abre) assert.equal(ONDE[m.abre]?.modulo, m.id);
  assert.deepEqual(MODULOS.filter((m) => !m.abre).map((m) => m.id), ["modelos", "biblioteca"]);
  for (const [modulo, itens] of Object.entries(BARRAS)) for (const i of itens) assert.equal(ONDE[i.ecra]?.modulo, modulo);
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  for (const ecra of Object.keys(ONDE)) assert.match(app, new RegExp(`^  ${ecra}: \\w+,`, "m"), `${ecra} não está em App.tsx`);
  assert.ok(existsSync(new URL("../src-tauri/tauri.ensaio.conf.json", import.meta.url)));
});

test("os números do Início são só o que falta fazer", () => {
  const p = (estado: string, e_video = true, tipo_codigo = "reel") => ({ estado, e_video, tipo_codigo });
  assert.deepEqual(porFazer([p("por_fazer"), p("em_edicao", false), p("alteracoes_pedidas"), p("para_aprovar"), p("aprovado")]), { trabalho: 3, video: 2, foto: 1 });
  // Um story tanto se faz em vídeo como em imagem: conta nos dois.
  assert.deepEqual(porFazer([p("por_fazer", true, "stories")]), { trabalho: 1, video: 1, foto: 1 });
});

test("a folha de estilos da Página só mexe na Página", () => {
  const css = readFileSync(new URL("../src/ecras/pagina/pagina.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const seletores = [...css.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((x) => !x.startsWith("@")).flatMap((x) => x.split(/,(?![^()]*\))/)).map((x) => x.trim());
  assert.ok(seletores.length > 20);
  assert.deepEqual(seletores.filter((x) => !x.includes("pagina")), []);
});

test("a folha de estilos do Vetor não chega à Foto: depois de abertas, ficam as duas carregadas", () => {
  const css = readFileSync(new URL("../src/ecras/vetor/vetor.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const soltos = [...css.matchAll(/([^{}]+)\{/g)].flatMap((m) => m[1].split(",")).map((x) => x.trim()).filter((x) => x && !x.startsWith("@") && !x.startsWith("max-") && !x.includes("vetor"));
  assert.deepEqual(soltos.filter((x) => x !== ".com-reguas .vetor-tela"), []);
});
