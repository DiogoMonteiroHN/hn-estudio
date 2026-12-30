// As teclas em teclados diferentes, e as opções das ferramentas: nenhuma fica sem nome nem sem os valores que o motor aceita.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { deAtalho, leiturasDe } from "../src/ecras/vetor/atalhos.ts";
import { INTERRUPTORES, TODAS, teclasDe } from "../src/ecras/vetor/comandos.ts";
import { ESCOLHAS, mostrar, SO, valoresDe } from "../src/ecras/vetor/escolhas.ts";
import { GRUPOS } from "../src/ecras/vetor/ferramentas.gerado.ts";
import { aoDocumento, rodada, VISTA } from "../src/ecras/vetor/vista.ts";
import { VETOR } from "../src/lingua/vetor.gerado.ts";

const tecla = (key: string, code: string, m = "") => ({ key, code, ctrlKey: m.includes("c"), metaKey: false, altKey: m.includes("a"), shiftKey: m.includes("s") });
/** O que um teclado português escreve sem Shift, nas teclas dos sinais. */
const PT = new Map([["Minus", "'"], ["Equal", "«"], ["BracketLeft", "+"], ["BracketRight", "´"], ["Semicolon", "ç"], ["Quote", "º"], ["Backquote", "\\"], ["Comma", ","], ["Period", "."], ["Slash", "-"]]);
const comando = (l: string[]) => deAtalho(l, TODAS, teclasDe)?.id;
const interruptor = (l: string[]) => deAtalho(l, INTERRUPTORES, (x) => x.tecla)?.id;
const ferramenta = (l: string[]) => deAtalho(l, GRUPOS.flat(), (f) => f.atalho)?.id;

test("num teclado português", () => {
  assert.equal(interruptor(leiturasDe(tecla(";", "Comma", "cs"), PT)), "guias");
  assert.equal(interruptor(leiturasDe(tecla("'", "Minus", "c"), PT)), "grelha");
  assert.equal(interruptor(leiturasDe(tecla("?", "Minus", "cs"), PT)), "encaixarNaGrelha");
  assert.equal(ferramenta(leiturasDe(tecla("+", "BracketLeft"), PT)), "addAnchor");
  assert.equal(ferramenta(leiturasDe(tecla("-", "Slash"), PT)), "deleteAnchor");
  assert.equal(ferramenta(leiturasDe(tecla("\\", "Backquote"), PT)), "lineSegment");
  assert.equal(ferramenta(leiturasDe(tecla("|", "Backquote", "s"), PT)), "curvature");
  assert.equal(comando(leiturasDe(tecla("PageUp", "PageUp", "c"), PT)), "object.arrange.bringForward");
  assert.ok(leiturasDe(tecla("/", "Digit7", "s"), PT).includes("/"));
});
test("num teclado francês e num americano", () => {
  assert.equal(comando(leiturasDe(tecla("a", "KeyQ", "c"))), "select.all");
  assert.equal(ferramenta(leiturasDe(tecla("m", "Semicolon"))), "rectangle");
  assert.equal(comando(leiturasDe(tecla("é", "Digit2", "c"))), "object.lock");
  assert.equal(comando(leiturasDe(tecla("]", "BracketRight", "c"))), "object.arrange.bringForward");
  assert.equal(comando(leiturasDe(tecla("}", "BracketRight", "cs"), new Map([["BracketRight", "]"]]))), "object.arrange.bringToFront");
  assert.equal(ferramenta(leiturasDe(tecla("~", "Backquote", "s"))), "curvature");
  assert.equal(ferramenta(leiturasDe(tecla("π", "KeyP", "a"))), "quickPen");
});
test("não há dois comandos na mesma tecla", () => {
  const v = [...TODAS.flatMap(teclasDe), ...INTERRUPTORES.flatMap((i) => i.tecla ?? [])];
  assert.deepEqual(v.filter((x, i) => v.indexOf(x) !== i), []);
});

const doMotor = JSON.parse(readFileSync(new URL("./dados/vetor-opcoes.json", import.meta.url), "utf8")) as Record<string, Record<string, unknown>>;
test("todas as opções que se mostram têm nome, e as de texto têm os valores com nome", () => {
  const faltas: string[] = [];
  for (const [f, op] of Object.entries(doMotor)) {
    for (const [k, v] of Object.entries(op)) {
      if (!mostrar(f, k) || !["boolean", "number", "string"].includes(typeof v)) continue;
      if (!(`vt.o.${k}` in VETOR)) faltas.push(`${f}.${k}: sem nome`);
      if (typeof v !== "string" || v.startsWith("#")) continue;
      const de = valoresDe(f, k);
      if (!de?.includes(v)) faltas.push(`${f}.${k}: sem lista, ou sem «${v}»`);
      for (const x of de ?? []) if (!(`vt.v.${x}` in VETOR)) faltas.push(`${f}.${k}: «${x}» sem nome`);
    }
  }
  assert.deepEqual(faltas, []);
});
test("não se esconde nem se escolhe uma opção que o motor não tem", () => {
  for (const [f, ks] of Object.entries(SO)) for (const k of ks) assert.ok(k in doMotor[f], `${f}.${k}`);
  for (const k of Object.keys(ESCOLHAS)) {
    const [a, b] = k.split(".");
    assert.ok(b ? b in doMotor[a] : Object.values(doMotor).some((o) => a in o), k);
  }
});
test("rodar a vista deixa o centro no mesmo sítio", () => {
  const v = { ...VISTA, x: 30, y: -12, zoom: 1.7 };
  const r = rodada(rodada(v, 200), 35);
  assert.equal(r.rotacao, 35);
  const [a, b] = [aoDocumento(v, 400, 300), aoDocumento(r, 400, 300)];
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9);
});
