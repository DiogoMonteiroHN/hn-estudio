import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aindaEscolhidos, colocaSe, comAPasta, dataEHora, filtrar, moduloDe, ordenar, osQueFaltam, semRepetidos, temImagem, tipoDe, trilhoAte, TIPOS, type Item } from "../src/ecras/biblioteca/dados.ts";
import { PT, TEXTOS } from "../src/lingua/textos.ts";

const ler = (c: string) => readFileSync(new URL(c, import.meta.url), "utf8");
const f = (id: string, nome: string, formato: string, mais: Partial<Item> = {}): Item => ({ id, nome, formato, especie: "ficheiro", mime: "", tamanho: 1000, criado: null, modificado: null, no_drive: "", caminho: [], pai: "raiz", ...mais });
const d = (id: string, nome: string, pai = "raiz"): Item => f(id, nome, "?", { especie: "pasta", pai, tamanho: null });
const nomes = (v: Item[]) => v.map((i) => i.nome);

test("cada formato vai ao módulo que o abre, e as listas são as dos módulos", () => {
  const de = (formato: string) => moduloDe(f("x", "x", formato));
  assert.deepEqual(["PNG", "PSD", "SVG", "AI", "EPS", "PDF", "MP4", "WAV", "DOCX", "ZIP", "?"].map(de), ["foto", "foto", "vetor", "vetor", "vetor", "vetor", "video", "video", null, null, null]);
  assert.equal(moduloDe(f("x", "x", "PNG", { especie: "atalho" })), null);
  // Se um módulo passar a abrir mais (ou menos), a Biblioteca tem de acompanhar.
  const lista = (ficheiro: string, nome: string) => [...new Set([...ler(ficheiro).match(new RegExp(`${nome} = \\[([^\\]]+)\\]`))![1].matchAll(/"(\w+)"/g)].map((m) => m[1].toUpperCase()))];
  for (const x of lista("../src/ecras/foto/Editor.tsx", "IMAGENS")) assert.ok(de(x) === "foto" && colocaSe(f("x", "x", x), "foto"), x);
  for (const x of lista("../src/ecras/vetor/Marca.tsx", "ABRE")) assert.ok(colocaSe(f("x", "x", x), "vetor"), x);
  for (const x of [...lista("../src/ecras/corte/api.ts", "EXTENSOES_VIDEO"), ...lista("../src/ecras/corte/api.ts", "EXTENSOES_GRAVADOR")]) assert.equal(de(x), "video", x);
  const minhas = (n: string) => [...ler("../src/ecras/biblioteca/dados.ts").match(new RegExp(`const ${n} = \\[([^\\]]+)\\]`))![1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(minhas("NA_FOTO").sort(), lista("../src/ecras/foto/Editor.tsx", "IMAGENS").sort());
  assert.deepEqual([...minhas("NO_VETOR"), ...minhas("NO_VETOR_COLOCAR")].sort(), lista("../src/ecras/vetor/Marca.tsx", "ABRE").sort());
  assert.deepEqual(minhas("NO_VIDEO").sort(), lista("../src/ecras/corte/api.ts", "EXTENSOES_VIDEO").sort());
  assert.deepEqual(minhas("SOM_NO_VIDEO").sort(), lista("../src/ecras/corte/api.ts", "EXTENSOES_GRAVADOR").sort());
});

test("o tipo sai do formato e, sem ele, do que o Drive diz", () => {
  assert.deepEqual([f("1", "a", "HEIC"), f("1", "a", "PDF"), f("1", "a", "MKV"), f("1", "a", "OGG"), f("1", "a", "XLSX"), f("1", "a", "ZIP"), f("1", "a", "?", { mime: "video/x-novo" }), f("1", "a", "?", { especie: "do_google" })].map(tipoDe),
    ["imagem", "vetor", "video", "som", "documento", "outro", "video", "documento"]);
  assert.deepEqual([f("1", "a", "PNG"), f("1", "a", "WAV"), f("1", "a", "ZIP"), d("p", "P")].map(temImagem), [true, false, false, false]);
});

test("ordenar: números como números, e o que não se sabe fica no fim", () => {
  const v = [f("1", "Foto 10", "PNG", { modificado: "2026-03-01T00:00:00Z", tamanho: 5 }), f("2", "foto 2", "MP4", { modificado: "2026-05-01T00:00:00Z", tamanho: null }), f("3", "Árvore", "PNG", { tamanho: 9 })];
  assert.deepEqual(nomes(ordenar(v, "nome", "pt")), ["Árvore", "foto 2", "Foto 10"]);
  assert.deepEqual(nomes(ordenar(v, "recentes", "pt")), ["foto 2", "Foto 10", "Árvore"]);
  assert.deepEqual(nomes(ordenar(v, "antigos", "pt")), ["Foto 10", "foto 2", "Árvore"]);
  assert.deepEqual(nomes(ordenar(v, "maiores", "pt")), ["Árvore", "Foto 10", "foto 2"]);
  assert.deepEqual(nomes(ordenar(v, "tipo", "pt")), ["Árvore", "Foto 10", "foto 2"]);
  assert.equal(v[0].nome, "Foto 10", "a lista de quem chama não se mexe");
});

test("procurar e filtrar: as contas são do que se procurou, e um tipo é só de ficheiros", () => {
  const r = filtrar([d("p", "Verão")], [f("1", "verao.png", "PNG"), f("2", "Verão.mp4", "MP4"), f("3", "outro.png", "PNG")], { procura: "VERAO", tipo: null });
  assert.deepEqual([nomes(r.pastas), nomes(r.ficheiros), r.conta.imagem, r.conta.video, r.total], [["Verão"], ["verao.png", "Verão.mp4"], 1, 1, 2]);
  const so = filtrar([d("p", "Verão")], [f("1", "verao.png", "PNG"), f("2", "Verão.mp4", "MP4")], { procura: "", tipo: "video" });
  assert.deepEqual([so.pastas.length, nomes(so.ficheiros), so.conta.imagem], [0, ["Verão.mp4"], 1]);
});

test("o que já vai dentro de uma pasta escolhida não se pede duas vezes", () => {
  const [a, b] = [d("a", "A"), d("b", "B", "a")];
  const [dentro, fora] = [f("1", "1.png", "PNG", { pai: "b" }), f("2", "2.png", "PNG")];
  assert.deepEqual(semRepetidos([a, dentro, fora], [a, b]).map((i) => i.id), ["a", "2"]);
  assert.deepEqual(semRepetidos([b, dentro], [a, b]).map((i) => i.id), ["b"]);
  assert.deepEqual(semRepetidos([dentro, fora], [a, b]).map((i) => i.id), ["1", "2"]);
  assert.deepEqual(trilhoAte(b, [a, b], [{ id: null, nome: "" }]).map((p) => p.id), [null, "a", "b"]);
});

test("parar a meio não tira o que já se via, e uma lista incompleta não larga o que se escolheu", () => {
  const [a, b] = [f("1", "a.png", "PNG"), f("2", "b.png", "PNG")];
  const r = comAPasta({ pastas: [], ficheiros: [a], parado: true }, { pastas: [d("p", "P")], ficheiros: [a, b] });
  assert.deepEqual([nomes(r.pastas), nomes(r.ficheiros), r.parado], [["P"], ["a.png", "b.png"], true]);
  const novo = f("1", "a novo.png", "PNG");
  const m = new Map([["1", a], ["2", b]]);
  assert.deepEqual(nomes([...aindaEscolhidos(m, [novo], false).values()]), ["a novo.png", "b.png"]);
  assert.deepEqual(nomes([...aindaEscolhidos(m, [novo], true).values()]), ["a novo.png"]);
});

test("a parte Rust reconhece as extensões todas que o ecrã separa por tipos", () => {
  const rust = new Set([...ler("../src-tauri/src/hub/biblioteca.rs").match(/CONHECIDAS[^=]+= \[([^\]]+)\]/)![1].matchAll(/"(\w+)"/g)].map((m) => m[1].toUpperCase()));
  for (const [, l] of ler("../src/ecras/biblioteca/dados.ts").matchAll(/^const [A-Z_]+ = \[([^\]]+)\]/gm)) for (const [, x] of l.matchAll(/"([A-Z0-9]+)"/g)) assert.ok(rust.has(x), x);
});

test("repetem-se os que faltam, cada um na pasta onde ia ficar", () => {
  const r = (id: string, nome: string, como: string, codigo?: string) => ({ id, nome, como, erro: codigo ? { codigo } : null });
  assert.deepEqual(osQueFaltam([r("1", "A\\B\\x.png", "parado"), r("2", "y.png", "falhou", "drive"), r("3", "z", "falhou", "nao_existe"), r("4", "w", "falhou", "so_no_drive"), r("5", "k.png", "descarregado")],
    [{ id: "p", caminho: ["A", "C"], codigo: "hub" }, { id: "q", caminho: ["A"], codigo: "cortada" }, { id: "l", caminho: ["L"], codigo: "limite" }]),
  [{ id: "1", dentro: "A/B" }, { id: "2", dentro: "" }, { id: "p", dentro: "A" }, { id: "l", dentro: "" }]);
});

test("cada erro da parte Rust, cada tipo e cada ordem têm frase, nas cinco línguas", () => {
  const rust = ler("../src-tauri/src/hub/biblioteca.rs").split("// ── Comandos")[0];
  const codigos = new Set([...rust.matchAll(/erro\("([a-z_]+)"/g)].map((m) => m[1]));
  assert.ok(codigos.size >= 8, [...codigos].join());
  for (const c of codigos) assert.ok(c === "sem_miniatura" || `bl.e.${c}` in PT || `mc.e.${c}` in PT, c);
  for (const t of TIPOS) assert.ok(`bl.tipo.${t}` in PT, t);
  const minhas = (l: object) => Object.keys(l).filter((k) => k.startsWith("bl.")).length;
  for (const l of Object.values(TEXTOS)) assert.equal(minhas(l), minhas(PT));
  assert.equal(dataEHora(null, "pt"), null);
  assert.equal(dataEHora("isto não é uma data", "pt"), null);
});
