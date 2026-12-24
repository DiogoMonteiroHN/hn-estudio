// A cor de um bruto sem etiqueta, pelos outros da peça (node --test): npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Projecto } from "../src/ecras/corte/projecto";
import { comCorDosVizinhos } from "../src/ecras/corte/corDosVizinhos.ts";

const bruto = (nome: string, curva: string | null, fonte: string | null, largura: number | null = 1920) => ({ id: nome, nome, media: { largura, cor: { curva, gamut: curva, fonte } } });
const com = (...brutos: ReturnType<typeof bruto>[]) => comCorDosVizinhos({ brutos } as unknown as Projecto);
const [a, b, duvida] = [bruto("a", "rec709", "imagem"), bruto("b", "rec709", "imagem"), bruto("x", null, null)];

test("um bruto sem etiqueta fica com a cor dos outros, se vieram do mesmo sítio", () => {
  const r = com(a, b, duvida, bruto("som", null, null, null));
  assert.deepEqual([r.quais, r.projecto.brutos.map((x) => x.media.cor.curva)], [["x"], ["rec709", "rec709", "rec709", null]]);
  assert.equal(r.projecto.brutos[2].media.cor.fonte, "vizinhos");
});

test("sem outros que cheguem, ou com log na peça, continua por saber", () => {
  assert.deepEqual(com(a, duvida).quais, []);
  assert.deepEqual(com(a, b, duvida, bruto("sony", "s-log3", "xml-sony")).quais, []);
  assert.deepEqual(com(bruto("a", "rec709", "ffprobe"), bruto("b", "rec709", "ffprobe"), duvida).quais, [], "os outros traziam etiqueta: este não é como eles");
  const p = { brutos: [a, b] } as unknown as Projecto;
  assert.equal(comCorDosVizinhos(p).projecto, p);
});
