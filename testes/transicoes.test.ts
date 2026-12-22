// Imagem · As transições no projecto (node --test): npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { comPassagem, novaPassagem, passagemDe, PASSAGENS } from "../src/ecras/imagem/transicoes.ts";

type P = Parameters<typeof comPassagem>[0];
const clip = (id: string, posicao_ms: number) => ({ id, bruto_id: "b", entrada_ms: 1000, saida_ms: 3000, posicao_ms, velocidade: 1 });
const [a, c] = [clip("a", 0), clip("c", 2000)];
const p = {
  destino: { largura: 1080, altura: 1920 }, objectivo: { codigo: "", texto: "", por: "" }, brutos: [{ id: "b", media: { largura: 3840, altura: 2160 } }],
  ia: { planos: [{ bruto_id: "b", inicio_ms: 0, fim_ms: 4000, descricao: "", etiquetas: [], papel: "processo", foco: [0.5, 0.2, 0.1, 0.2] }], decisoes: [] },
  imagem: { clips: [] },
} as unknown as P;

test("cada plano tem no máximo uma passagem, e corte seco é não ter nenhuma", () => {
  let q = comPassagem(p, "c", novaPassagem(p, "foco", a, c));
  q = comPassagem(q, "c", novaPassagem(q, "luz", a, c));
  assert.deepEqual([q.imagem.transicoes.length, passagemDe(q, "c")?.codigo], [1, "luz"]);
  assert.equal(passagemDe(comPassagem(q, "c", null), "c"), null);
  assert.equal(passagemDe(p, "c"), null, "um projecto de antes não tem lista nenhuma");
});

test("a aproximação vai ao que a IA viu, e a direcção é a do movimento", () => {
  const t = novaPassagem(p, "aproximacao", a, c);
  // Bruto deitado num vídeo em pé: 0,55 do bruto fica mais à direita no quadro.
  assert.deepEqual(t.centro, [0.66, 0.3]);
  assert.deepEqual([novaPassagem(p, "movimento", a, c, 90).direcao, novaPassagem(p, "movimento", a, c).direcao], [90, 180]);
  assert.ok(PASSAGENS.every((x) => x.duracao_ms >= 240 && x.duracao_ms <= 1200));
});
