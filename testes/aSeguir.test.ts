// O passo seguinte no Montar: um de cada vez, pela ordem do trabalho.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aSeguir, cortesPorDecidir } from "../src/ecras/montar/aSeguir.ts";

const projecto = (brutos: string[], ouvidos: string[], estados: string[], perguntas: string[][] = []) =>
  ({
    ia: { planos: [], decisoes: perguntas.map((sugestao_ids) => ({ estado: "pergunta", sugestao_ids })) },
    brutos: brutos.map((id) => ({ id })),
    corte: { transcricoes: ouvidos.map((bruto_id) => ({ bruto_id })), sugestoes: estados.map((estado, i) => ({ id: `s${i}`, estado })) },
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

test("uma pergunta da IA passa à frente, e o corte dela não se conta duas vezes", () => {
  const p = projecto(["a"], ["a"], ["pendente", "pendente"], [["s0"]]);
  assert.equal(aSeguir(p).titulo, "Responde a 1 pergunta da IA");
  assert.equal(aSeguir(p).texto, "Depois falta decidir 1 corte.");
  assert.deepEqual(cortesPorDecidir(p).map((s) => s.id), ["s1"]);
  // Só com a pergunta por responder ainda não é altura de entregar.
  assert.equal(aSeguir(projecto(["a"], ["a"], ["aceite"], [[]])).passo, "decidir");
});
