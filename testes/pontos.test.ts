// As marcas do espectador crítico na linha do tempo.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ondeFicamOsPontos } from "../src/ecras/versoes/pontos.ts";
import type { Projecto } from "../src/ecras/corte/projecto.ts";

const p = (clips: [number, number][], pontos: object[]) => {
  let pos = 0;
  return {
    linha_do_tempo: { faixas: [{ tipo: "video", mudo: false, clips: clips.map(([e, s], i) => { const c = { id: `c${i}`, bruto_id: "b", entrada_ms: e, saida_ms: s, posicao_ms: pos, velocidade: 1 }; pos += s - e; return c; }) }] },
    ia: { critica: { pontos } },
  } as unknown as Projecto;
};

test("a marca anda com o plano e sai com ele; as antigas ficam no tempo que viram", () => {
  const novo = { id: "1", estado: "", aos_ms: 5000, bruto_id: "b", no_bruto_ms: 5000 };
  assert.deepEqual(ondeFicamOsPontos(p([[0, 9000]], [novo]), 9000).map((x) => x.agora_ms), [5000]);
  assert.deepEqual(ondeFicamOsPontos(p([[2000, 9000]], [novo]), 7000).map((x) => x.agora_ms), [3000]);
  assert.deepEqual(ondeFicamOsPontos(p([[0, 4000], [6000, 9000]], [novo]), 7000), []);
  assert.deepEqual(ondeFicamOsPontos(p([[2000, 9000]], [{ id: "2", estado: "", aos_ms: 5000 }]), 7000).map((x) => x.agora_ms), [5000]);
  assert.deepEqual(ondeFicamOsPontos(p([[0, 9000]], [{ ...novo, estado: "recusado" }]), 9000), []);
});
