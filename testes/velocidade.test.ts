// Imagem · A velocidade dentro de um plano (node --test): npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { andamento, andamentoAoTocar, fimNoBruto, imagemEm, noBrutoEm, noPedacoEm, ondeEsta, type Tempo } from "../src/ecras/corte/visorTempo.ts";
import { fraseDoTempo, novaVelocidade } from "../src/ecras/imagem/velocidade.ts";

// Um segundo normal, um a meia velocidade, um normal.
const tempo: Tempo = [[0, 0], [1000, 1000], [2000, 1500], [3000, 2500]];
const p = { bruto_id: "b", entrada_ms: 4000, saida_ms: 7000, velocidade: 1, tempo };
const clip = { id: "c", bruto_id: "b", entrada_ms: 4000, saida_ms: 7000, posicao_ms: 0, velocidade: 1 } as Parameters<typeof novaVelocidade>[0];

test("o visor anda pelo caminho que vem do Rust, e o plano dura o mesmo", () => {
  assert.deepEqual([0, 1500, 2500, 3000].map((t) => noBrutoEm(p, t)), [4000, 5250, 6000, 6500]);
  assert.deepEqual([4000, 5250, 6000].map((x) => noPedacoEm(p, x)), [0, 1500, 2500]);
  assert.deepEqual([fimNoBruto(p), andamento(p, 500), andamento(p, 1500), andamento(p, 2500)], [6500, 1, 0.5, 1]);
  assert.deepEqual([500, 1500, 2500].map((t) => andamentoAoTocar(p, t)), [1, 0.5, 1]);
  const ps = [p, { bruto_id: "b", entrada_ms: 0, saida_ms: 1000, velocidade: 1 }];
  assert.deepEqual([ondeEsta(ps, 1500), ondeEsta(ps, 3000)], [{ indice: 0, no_bruto_ms: 5250 }, { indice: 1, no_bruto_ms: 0 }]);
  assert.equal(imagemEm(ps, 1500, 25)!.no_bruto_ms, noBrutoEm(p, 1480) + 0.5);
});

test("o trecho nasce à volta do cursor, dentro do plano, e até onde o bruto dá", () => {
  const l = { minimo: 0.6, maximo: 3, porque: "" as const, imagens: 50 };
  assert.deepEqual((({ inicio_ms, fim_ms, quanto }) => [inicio_ms, fim_ms, quanto])(novaVelocidade(clip, "abrandar", l, 1500)), [900, 2100, 0.6]);
  assert.deepEqual((({ inicio_ms, fim_ms, quanto }) => [inicio_ms, fim_ms, quanto])(novaVelocidade(clip, "acelerar", l, 2900)), [1000, 3000, 2]);
  assert.match(fraseDoTempo(l, 25), /50 imagens por segundo e o vídeo sai a 25: abranda até 0,6×/);
  assert.match(fraseDoTempo({ minimo: 1, maximo: 3, porque: "imagens", imagens: 25 }, 25), /filma a 50 ou mais/);
  assert.match(fraseDoTempo({ minimo: 1, maximo: 1, porque: "fala", imagens: 50 }, 25), /há fala/);
});
