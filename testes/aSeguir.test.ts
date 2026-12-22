// O passo seguinte no Montar: um de cada vez, pela ordem do trabalho.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aSeguir } from "../src/ecras/montar/aSeguir.ts";

const projecto = (brutos: string[], ouvidos: string[], estados: string[]) =>
  ({
    brutos: brutos.map((id) => ({ id })),
    corte: { transcricoes: ouvidos.map((bruto_id) => ({ bruto_id })), sugestoes: estados.map((estado) => ({ estado })) },
  }) as unknown as Parameters<typeof aSeguir>[0];

test("importar, analisar, decidir, ver", () => {
  assert.equal(aSeguir(projecto([], [], [])).passo, "importar");
  assert.equal(aSeguir(projecto(["a"], [], [])).passo, "analisar");
  assert.equal(aSeguir(projecto(["a"], ["a"], ["pendente", "aceite"])).titulo, "Decide 1 corte");
  assert.equal(aSeguir(projecto(["a"], ["a"], ["aceite", "recusada"])).passo, "ver");
});

test("um vídeo juntado a meio não passa à frente do que está por decidir", () => {
  assert.equal(aSeguir(projecto(["a", "b"], ["a"], ["pendente"])).passo, "decidir");
  assert.equal(aSeguir(projecto(["a", "b"], ["a"], ["aceite"])).passo, "analisar");
});
