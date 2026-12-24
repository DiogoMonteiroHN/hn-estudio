// O passo seguinte no Montar: um de cada vez, pela ordem do trabalho.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aSeguir, cortesPorDecidir } from "../src/ecras/montar/aSeguir.ts";
import { minutosDeMontar, ritmoDe } from "../src/ecras/montar/tempoDeMontar.ts";

const projecto = (brutos: string[], ouvidos: string[], estados: string[], perguntas: string[][] = []) =>
  ({
    ia: { planos: [], decisoes: perguntas.map((sugestao_ids) => ({ area: "corte", estado: "pergunta", sugestao_ids })) },
    linha_do_tempo: { editada_a_mao: false },
    brutos: brutos.map((id) => ({ id })),
    corte: { transcricoes: ouvidos.map((bruto_id) => ({ bruto_id })), sugestoes: estados.map((estado, i) => ({ id: `s${i}`, estado })) },
  }) as unknown as Parameters<typeof aSeguir>[0];

/** O mesmo projecto com os cortes já mexidos à mão. */
const aMao = (p: ReturnType<typeof projecto>) => ({ ...p, linha_do_tempo: { ...p.linha_do_tempo, editada_a_mao: true } });

test("importar, montar, ver: até haver montagem o caminho é um só", () => {
  assert.equal(aSeguir(projecto([], [], [])).passo, "importar");
  assert.equal(aSeguir(projecto(["a"], [], [])).passo, "montar");
  assert.equal(aSeguir(projecto(["a"], ["a"], ["pendente", "aceite"])).passo, "montar");
  assert.equal(aSeguir(projecto(["a"], ["a"], ["aceite", "recusada"])).passo, "ver");
  assert.match(aSeguir(projecto(["a"], [], []), true).texto, /«Fazer o vídeo»/);
  assert.match(aSeguir(projecto(["a"], [], []), false).texto, /«Fazer o vídeo sem a IA»/);
});

test("um vídeo juntado depois de montar não passa à frente do que está por decidir", () => {
  assert.equal(aSeguir(aMao(projecto(["a"], ["a"], ["pendente", "aceite"]))).titulo, "Decide 1 corte");
  assert.equal(aSeguir(aMao(projecto(["a", "b"], ["a"], ["pendente"]))).passo, "decidir");
  assert.equal(aSeguir(aMao(projecto(["a", "b"], ["a"], ["aceite"]))).passo, "analisar");
});

test("uma pergunta da IA passa à frente, e o corte dela não se conta duas vezes", () => {
  const p = projecto(["a"], ["a"], ["pendente", "pendente"], [["s0"]]);
  assert.equal(aSeguir(p).titulo, "Responde a 1 pergunta da IA");
  assert.equal(aSeguir(p).texto, "Depois falta decidir 1 corte.");
  assert.deepEqual(cortesPorDecidir(p).map((s) => s.id), ["s1"]);
  // Só com a pergunta por responder ainda não é altura de entregar.
  assert.equal(aSeguir(projecto(["a"], ["a"], ["aceite"], [[]])).passo, "responder");
});

test("depois de a IA montar, manda ver; os cortes decididos à mão não pedem montagem", () => {
  assert.equal(aSeguir(projecto(["a"], ["a"], []), true).passo, "montar");
  assert.equal(aSeguir(projecto(["a"], ["a"], ["aceite"]), true).passo, "ver");
  const montado = projecto(["a"], ["a"], ["aceite"]);
  (montado.ia.decisoes as unknown[]).push({ area: "corte", estado: "feita", sugestao_ids: ["s0"] });
  assert.equal(aSeguir(montado, true).titulo, "Vê o que a IA montou");
  assert.equal(aSeguir(montado, true).passo, "rever");
});

test("o tempo de montar: um palpite da primeira vez, depois o que demorou neste computador", () => {
  assert.equal(minutosDeMontar(60_000, null), 2);
  assert.equal(minutosDeMontar(90 * 60_000, null), 47);
  assert.equal(minutosDeMontar(10 * 60_000, ritmoDe(3 * 60_000, 10 * 60_000)), 3);
  assert.equal(minutosDeMontar(60_000, null, true), 4, "a IA a ver o vídeo no fim também demora");
  assert.equal(minutosDeMontar(10 * 60_000, ritmoDe(5 * 60_000, 10 * 60_000, true)), 3, "e não conta para os que não o pedem");
});

test("numa aula com várias câmaras, só a que dá o som é que se analisa", () => {
  const p = aMao(projecto(["cara", "maos"], ["cara"], ["aceite"]));
  assert.equal(aSeguir(p).passo, "analisar");
  const camara = (id: string) => ({ id, ficheiros: [{ bruto_id: id, inicio_ms: 0, relogio: 1, acerto: "som" }] });
  (p as unknown as { gravacoes: unknown[] }).gravacoes = [{ confirmada: true, som: "cara", camaras: [camara("cara"), camara("maos")] }];
  assert.equal(aSeguir(p).passo, "ver");
});

test("antes de montar responde-se se são da mesma aula, para não a pagar duas vezes", () => {
  const p = { ...projecto(["a", "b"], [], []), gravacoes: [{ id: "g", confirmada: false, som: "1", camaras: [] }] } as unknown as Parameters<typeof aSeguir>[0];
  assert.equal(aSeguir(p, true).titulo, "Diz se são da mesma aula");
  p.gravacoes![0].recusada = true;
  assert.equal(aSeguir(p, true).passo, "montar");
});
