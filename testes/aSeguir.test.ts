// O passo seguinte no Montar: um de cada vez, pela ordem do trabalho.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aSeguir, cortesPorDecidir } from "../src/ecras/montar/aSeguir.ts";

const projecto = (brutos: string[], ouvidos: string[], estados: string[], perguntas: string[][] = []) =>
  ({
    ia: { planos: [], decisoes: perguntas.map((sugestao_ids) => ({ area: "corte", estado: "pergunta", sugestao_ids })) },
    linha_do_tempo: { editada_a_mao: false },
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

test("com os brutos vistos e a IA disponível, manda a IA montar; depois de montar, manda ver", () => {
  const visto = (estados: string[]) => {
    const p = projecto(["a"], ["a"], estados);
    (p.ia.planos as unknown[]).push({ id: "v", bruto_id: "a", papel: "processo", etiquetas: [] });
    return p;
  };
  const MONTAR = "Deixa a IA montar o vídeo";
  assert.equal(aSeguir(visto(["pendente"]), true).titulo, MONTAR);
  assert.equal(aSeguir(visto([]), true).titulo, MONTAR);
  // Sem a IA, sem brutos vistos ou com os cortes já todos decididos, fica o caminho de sempre.
  assert.equal(aSeguir(visto(["pendente"]), false).titulo, "Decide 1 corte");
  assert.equal(aSeguir(projecto(["a"], ["a"], ["pendente"]), true).titulo, "Decide 1 corte");
  assert.equal(aSeguir(visto(["aceite"]), true).passo, "ver");
  const mexido = visto(["pendente"]);
  mexido.linha_do_tempo.editada_a_mao = true;
  assert.equal(aSeguir(mexido, true).titulo, "Decide 1 corte");
  const montado = visto(["aceite"]);
  (montado.ia.decisoes as unknown[]).push({ area: "corte", estado: "feita", sugestao_ids: ["s0"] });
  assert.equal(aSeguir(montado, true).titulo, "Vê o que a IA montou");
  // As escolhas da IA só ficam no topo se ela montou: senão o botão delas competia com «Rever e entregar».
  assert.equal(aSeguir(montado, true).passo, "rever");
});

test("o passo diz o nome dos botões que estão no ecrã: enquanto houver vídeos por ver, é «Ver com a IA primeiro»", () => {
  const p = projecto(["a"], ["a"], ["pendente"]);
  assert.match(aSeguir(p, true).texto, /«Ver com a IA primeiro»/);
  assert.doesNotMatch(aSeguir(p, true).texto, /«Montar com a IA»/);
  (p.ia.planos as unknown[]).push({ id: "v", bruto_id: "a", papel: "processo", etiquetas: [] });
  assert.match(aSeguir(p, true).texto, /«Montar com a IA»/);
  assert.doesNotMatch(aSeguir(projecto(["a"], ["a"], ["pendente"]), false).texto, /IA/);
});

test("numa aula com várias câmaras, só a que dá o som é que se analisa", () => {
  const p = projecto(["cara", "maos"], ["cara"], ["aceite"]);
  assert.equal(aSeguir(p).passo, "analisar");
  const camara = (id: string) => ({ id, ficheiros: [{ bruto_id: id, inicio_ms: 0, relogio: 1, acerto: "som" }] });
  (p as unknown as { gravacoes: unknown[] }).gravacoes = [{ confirmada: true, som: "cara", camaras: [camara("cara"), camara("maos")] }];
  assert.equal(aSeguir(p).passo, "ver");
});
