// A cor no visor tem de ser a da exportação: os mesmos valores estão em src-tauri/src/corte/cor.rs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CONTROLOS, COR_NEUTRA, curva, eNeutra, matriz, valoresDoFiltro } from "../src/ecras/corte/corDoClip.ts";

type Ajuste = typeof COR_NEUTRA;
const aplicar = (a: Ajuste, rgb: number[]) => {
  const c = rgb.map((v, i) => curva(a, v)[i]);
  return matriz(a).map((l) => Math.min(1, Math.max(0, l.reduce((s, x, j) => s + x * c[j], 0))));
};
const perto = (a: number[], b: number[], t: number) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < t, `${a} em vez de ${b}`));

test("os mesmos valores que o Rust", () => {
  const a = { exposicao: 0.7, contraste: 1.2, temperatura: 40, tinta: -30, saturacao: 1.3 };
  const b = { exposicao: -1, contraste: 0.8, temperatura: -60, tinta: 20, saturacao: 0.6 };
  perto(aplicar(a, [0.8, 0.35, 0.5]), [1, 0.43454, 0.64059], 2e-5);
  perto(aplicar(b, [0.8, 0.35, 0.5]), [0.43276, 0.28362, 0.35884], 2e-5);
  perto(aplicar(a, [0.02, 0.5, 0.98]), [0, 0.71598, 1], 2e-5);
});

test("neutro não muda nada", () => {
  assert.ok(eNeutra(null) && eNeutra(COR_NEUTRA) && !eNeutra({ ...COR_NEUTRA, tinta: 1 }));
  for (let i = 0; i <= 20; i++) perto(aplicar(COR_NEUTRA, [i / 20, i / 20, i / 20]), [i / 20, i / 20, i / 20], 1e-4);
  assert.ok(CONTROLOS.every((c) => c.min < COR_NEUTRA[c.chave] && COR_NEUTRA[c.chave] < c.max));
  const f = valoresDoFiltro(COR_NEUTRA);
  assert.equal(f.tabelas[0].split(" ").length, 256);
  assert.equal(f.matriz.split(" ").length, 20);
});
