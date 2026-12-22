// Tema: claro por omissão, sem olhar para o Windows; o escuro é escolha da pessoa e fica guardada.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { aplicarTema, escolherTema, temaInicial } from "../src/tema/tokens.ts";

const guardado = new Map<string, string>();
const g = globalThis as any;
g.localStorage = { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => void guardado.set(k, v) };
g.document = { documentElement: { dataset: {} } };
g.window = { matchMedia: () => ({ matches: true }) }; // Windows em escuro
beforeEach(() => guardado.clear());

test("sem escolha é claro, mesmo com o Windows em escuro", () => {
  assert.equal(temaInicial(), "claro");
});

test("o que a versão anterior gravou sozinha não conta como escolha", () => {
  guardado.set("hn-estudio.tema", "escuro");
  assert.equal(temaInicial(), "claro");
});

test("arrancar não grava nada; escolher grava e mantém-se", () => {
  aplicarTema(temaInicial());
  assert.equal(guardado.size, 0);
  escolherTema("escuro");
  assert.equal(g.document.documentElement.dataset.tema, "escuro");
  assert.equal(temaInicial(), "escuro");
  escolherTema("claro");
  assert.equal(temaInicial(), "claro");
});
