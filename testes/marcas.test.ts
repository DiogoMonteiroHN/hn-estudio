import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { abreNoNavegador, condiz, contagens, coresEmTexto, data, descarregaveis, filtrar, formatosDe, licenca, paraPintar, porConfirmar, SECCOES, SEM_FILTROS, tamanho, tamanhoDe, vistaDe, type Cor, type Ficha, type Ficheiro } from "../src/ecras/marcas/dados.ts";
import { PT, TEXTOS } from "../src/lingua/textos.ts";

const ler = (c: string) => readFileSync(new URL(c, import.meta.url), "utf8");
const f = (id: string, seccao: string, nome: string, formato: string, mais: Partial<Ficheiro> = {}): Ficheiro => ({
  id, seccao, nome, formato, uso: null, tamanho: 1000, no_drive: "https://drive.google.com/file/d/x/view", ligacao: null, licenca_url: null, licenca_valida_ate: null, licenca_nota: null, ...mais,
});
const cor = (mais: Partial<Cor>): Cor => ({ id: "1", nome: "Azul", grupo: "principal", hex: "#112233", rgb: null, cmyk: null, pantone: null, ...mais });
const ficha: Ficha = {
  codigo: "marca_um", nome: "Marca Um", sigla: null, cor_fundo: null, cor_letra: null,
  voz: [{ codigo: "como_fala", nome: "Como fala", texto: "Trata por tu." }],
  cores: [cor({}), cor({ id: "2", nome: "Verde-água", hex: "#22AA88", pantone: "3265 C" })],
  ficheiros: [f("a", "logotipos", "Principal", "PNG", { uso: "Fundo claro" }), f("b", "logotipos", "Símbolo", "SVG"), f("c", "fontes", "Letra Um", "TTF"), f("d", "secção nova", "Outro", "PNG"),
    f("e", "modelos", "Convite", "?", { no_drive: null, ligacao: "https://exemplo.pt/x", tamanho: null })],
};

test("a licença: passou, está a acabar, falta, ou não tem data; e só onde se aplica", () => {
  const hoje = new Date(2026, 11, 29, 23, 59);
  const de = (seccao: string, m: Partial<Ficheiro>) => licenca(f("x", seccao, "x", "WAV", m), hoje);
  assert.equal(de("musica", { licenca_valida_ate: "2026-12-28" }), "passou");
  assert.equal(de("musica", { licenca_valida_ate: "2026-12-29" }), "a_acabar"); // hoje ainda vale
  assert.equal(de("videos", { licenca_valida_ate: "2027-01-28" }), "a_acabar");
  assert.equal(de("videos", { licenca_valida_ate: "2027-01-29" }), "valida");
  assert.equal(de("fontes", { licenca_url: "https://exemplo.pt" }), "sem_data");
  assert.equal(de("fontes", { licenca_nota: "Comprada" }), "sem_data");
  assert.equal(de("fontes", { licenca_nota: " " }), "falta");
  assert.equal(de("logotipos", {}), null);
  assert.equal(de("logotipos", { licenca_valida_ate: "2020-01-01" }), "passou");
  assert.deepEqual(["2020-01-01", "2027-01-05", null].map((d) => porConfirmar(f("x", "musica", "x", "WAV", { licenca_valida_ate: d }), hoje)), [true, false, true]);
});

test("procurar não liga a acentos nem a maiúsculas, e pede as palavras todas", () => {
  assert.ok(condiz("simbolo", "Símbolo") && condiz("CLARO principal", "Principal", "Fundo claro") && condiz("  ", "x"));
  assert.ok(!condiz("principal escuro", "Principal", "Fundo claro"));
});

test("os filtros por secção, formato e procura", () => {
  const ids = (x: Partial<typeof SEM_FILTROS>) => { const r = filtrar(ficha, { ...SEM_FILTROS, ...x }); return [r.cores.length, r.voz.length, r.porSeccao.flatMap((s) => s.ficheiros.map((y) => y.id)).join("")]; };
  assert.deepEqual(ids({}), [2, 1, "abced"]); // uma secção que não se conhece fica no fim, não desaparece
  assert.deepEqual(ids({ formato: "PNG" }), [0, 0, "ad"]);
  assert.deepEqual(ids({ seccao: "logotipos", procura: "fundo" }), [0, 0, "a"]);
  assert.deepEqual(ids({ procura: "3265" }), [1, 0, ""]);
  assert.deepEqual(ids({ seccao: "voz", procura: "por tu" }), [0, 1, ""]);
  assert.deepEqual(formatosDe(ficha, "logotipos"), ["PNG", "SVG"]);
  assert.deepEqual(contagens(ficha), { cores: 2, voz: 1, logotipos: 2, fontes: 1, "secção nova": 1, modelos: 1 });
});

test("uma ligação não se descarrega nem se mostra, e um tamanho por saber diz-se", () => {
  assert.deepEqual(descarregaveis(ficha.ficheiros).map((x) => x.id), ["a", "b", "c", "d"]);
  assert.deepEqual(ficha.ficheiros.map(vistaDe), ["imagem", "imagem", "letra", "imagem", "nada"]);
  assert.equal(vistaDe(f("x", "musica", "x", "WAV")), "nada");
  assert.equal(tamanhoDe(ficha.ficheiros, "pt"), "4 KB+");
  assert.equal(tamanho(527_620_732, "pt"), "503,2 MB");
  assert.equal(tamanho(0, "pt"), "0 KB");
  assert.equal(data("2027-01-05", "pt"), "05/01/2027");
});

test("nas cores só entra o que o Hub tem", () => {
  assert.equal(coresEmTexto(ficha.cores), "Azul · HEX #112233\nVerde-água · HEX #22AA88 · Pantone 3265 C");
  assert.deepEqual(["#e60f7d", "E60F7D", "rosa", null, "#fff"].map(paraPintar), ["#e60f7d", "#E60F7D", null, null, null]);
});

test("só se abre no navegador o que as permissões da janela deixam", () => {
  const ambito = JSON.parse(ler("../src-tauri/capabilities/default.json")).permissions.find((p: { identifier?: string }) => p.identifier === "opener:allow-open-url").allow.map((a: { url: string }) => a.url);
  assert.deepEqual(ambito, ["https://drive.google.com/*", "https://hub.hnhitnails.com/*"]);
  assert.ok(abreNoNavegador("https://drive.google.com/file/d/x/view"));
  assert.ok(!abreNoNavegador("https://exemplo.pt/https://drive.google.com/") && !abreNoNavegador("https://drive.google.com.exemplo.pt/"));
});

test("cada erro da parte Rust e cada secção têm frase", () => {
  const rust = ler("../src-tauri/src/hub/marcas.rs") + ler("../src-tauri/src/hub/descargas.rs");
  const codigos = new Set([...rust.matchAll(/(?:erro|falhou)\((?:[^"()]*,\s*)?"([a-z_]+)"/g)].map((m) => m[1]).concat([...rust.matchAll(/^\s+"([a-z_]+)"$/gm)].map((m) => m[1])));
  assert.ok(codigos.size >= 14, [...codigos].join());
  for (const c of codigos) assert.ok(c === "sem_miniatura" || c === "so_ligacao" || `mc.e.${c}` in PT, c);
  for (const s of SECCOES) assert.ok(`mc.s.${s}` in PT, s);
  assert.ok("mc.sem_miniatura" in PT && "mc.so_ligacao" in PT);
  assert.equal(Object.keys(TEXTOS.it).filter((k) => k.startsWith("mc.")).length, Object.keys(PT).filter((k) => k.startsWith("mc.")).length);
});
