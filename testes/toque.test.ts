// Várias câmaras: o que muda com um toque, parado e a tocar.
import assert from "node:assert/strict";
import { test } from "node:test";
import { temCamaras, trocasDoToque } from "../src/ecras/camaras/toque.ts";
import type { Projecto } from "../src/ecras/corte/projecto.ts";

const bruto = (id: string, duracao_ms = 60_000) => ({ id, media: { duracao_ms, largura: 1920, codec_video: "h264", audio: {} } });
const camara = (id: string, inicio_ms = 0) => ({ id, nome: id, cor: null, ficheiros: [{ bruto_id: id, inicio_ms, relogio: 1, acerto: "som", aviso: null }] });
/** Cinco planos de 4 s do som, com 1 s tirado entre eles; o último é de outro vídeo. */
const aula = (camaras: (string | undefined)[], confirmada = true) =>
  ({
    brutos: [bruto("cara"), bruto("maos"), bruto("outro")],
    gravacoes: [{ id: "a", confirmada, som: "cara", camaras: [camara("cara"), camara("maos")] }],
    linha_do_tempo: {
      faixas: [{ id: "v1", tipo: "video", mudo: false, clips: [
        ...camaras.map((c, i) => ({ id: `c${i}`, bruto_id: "cara", entrada_ms: i * 5000, saida_ms: i * 5000 + 4000, posicao_ms: i * 4000, velocidade: 1, camara: c })),
        { id: "z", bruto_id: "outro", entrada_ms: 0, saida_ms: 4000, posicao_ms: camaras.length * 4000, velocidade: 1 },
      ] }],
    },
  }) as unknown as Projecto;
const trechos = (p: Projecto, t: number, aTocar: boolean, c: string) => trocasDoToque(p, t, aTocar, c).map((x) => [x.inicio_ms, x.fim_ms]);

test("parado muda o plano todo, e só esse", () => {
  assert.deepEqual(trechos(aula([undefined, undefined, undefined]), 5000, false, "maos"), [[5000, 9000]]);
});

test("a tocar muda do cursor para a frente, até onde já se via outra câmara", () => {
  assert.deepEqual(trechos(aula([undefined, undefined, undefined, "maos", undefined]), 5000, true, "maos"), [[6000, 9000], [10_000, 14_000]]);
  // Para no vídeo que não é desta gravação.
  assert.deepEqual(trechos(aula([undefined, undefined]), 1000, true, "maos"), [[1000, 4000], [5000, 9000]]);
});

test("a câmara que já se vê, ou um plano sem câmaras, não muda nada", () => {
  assert.deepEqual(trechos(aula([undefined]), 1000, true, "cara"), []);
  assert.deepEqual(trechos(aula([undefined]), 5000, true, "maos"), []);
});

test("sem mais do que uma câmara confirmada, nada aparece", () => {
  assert.equal(temCamaras(aula([undefined])), true);
  assert.equal(temCamaras(aula([undefined], false)), false);
  assert.equal(temCamaras({ brutos: [bruto("cara")] } as unknown as Projecto), false);
});
