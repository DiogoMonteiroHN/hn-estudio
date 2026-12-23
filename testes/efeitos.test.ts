// Imagem · Camadas e keyframes dos efeitos (node --test): npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { proporAssunto } from "../src/ecras/imagem/assunto.ts";
import * as c from "../src/ecras/imagem/camadas.ts";

const clip = { id: "c", bruto_id: "b", entrada_ms: 1000, saida_ms: 5000, posicao_ms: 0, velocidade: 1 };
const op = { id: "k", segue: true, batidas: true, cor: "#E60F7D" };

test("cada efeito nasce com o movimento dele, e cabe num plano curto", () => {
  const b = c.nova("brilho", clip, op);
  assert.equal(b.segue, true);
  assert.deepEqual([c.valorEm(b, "opacidade", 0), c.valorEm(b, "opacidade", 850), c.valorEm(b, "opacidade", 1500)], [0, 100, 0]);
  assert.equal(c.chavesDe(b, "rotacao").length, 0, "um reflexo não roda");
  const no = c.nova("brilho", clip, { ...op, desvio: [12, -4] });
  assert.deepEqual([c.valorEm(no, "x", 2000), c.valorEm(no, "y", 2000)], [12, -4]);
  const curto = c.nova("brilho", { ...clip, saida_ms: 2000 }, op);
  assert.ok(Math.max(...curto.chaves.map((k) => k.tempo_ms)) < 1000);
  assert.equal(c.nova("zoom", clip, op).pulsar, 3);
  assert.equal(c.valorEm(c.nova("zoom", clip, { ...op, batidas: false }), "escala", 4000), 106);
  assert.equal(c.nova("titulo", clip, op).segue, false);
});

test("um valor fixo muda no plano todo; com duas chaves muda só ali", () => {
  let k = c.nova("titulo", clip, op);
  k = c.comValor(k, "escala", 1500, 140);
  assert.deepEqual([c.anima(k, "escala"), c.valorEm(k, "escala", 0), c.valorEm(k, "escala", 3000)], [false, 140, 140]);
  // O losango noutro instante faz a segunda chave: a partir daí anima-se.
  k = c.trocarChave(k, "escala", 2000);
  k = c.comValor(k, "escala", 2000, 200);
  assert.deepEqual([c.anima(k, "escala"), c.valorEm(k, "escala", 0), c.valorEm(k, "escala", 2000)], [true, 140, 200]);
  k = c.comValor(k, "escala", 1000, 50);
  assert.equal(c.chavesDe(k, "escala").length, 3);
  assert.ok(c.chaveEm(k, "escala", 1010) && !c.chaveEm(k, "escala", 1040));
  k = c.trocarChave(k, "escala", 1000);
  assert.equal(c.chavesDe(k, "escala").length, 2);
});

test("o reflexo procura-se no que se vê, e o brilho fica em cima dele", () => {
  const p = { destino: { largura: 1080, altura: 1920 }, brutos: [{ id: "b", media: { largura: 3840, altura: 2160 } }] } as unknown as Parameters<typeof c.noBruto>[0];
  // Um vídeo em pé mostra só o meio do bruto deitado.
  const [x, y, l, a] = c.zonaDoReflexo(p, clip, null);
  assert.ok(Math.abs(x + l / 2 - 0.5) < 1e-9 && l < 0.3 && Math.abs(y - 0.06) < 1e-9 && Math.abs(a - 0.88) < 1e-9);
  assert.deepEqual(c.zonaDoReflexo(p, clip, [0.45, 0.4, 0.1, 0.2]).map((v) => Math.round(v * 100) / 100), [0.45, 0.4, 0.1, 0.2]);
  assert.equal(c.zonaDoReflexo(p, clip, [0, 0, 0.1, 1])[2], 0, "o que se segue está fora do quadro");
  const [aqui, ali] = [c.noBruto(p, clip, 0.5, 0.5), c.noBruto(p, clip, 0.7, 0.4)];
  assert.deepEqual(c.desvioNoVideo(p, clip, aqui, ali), [20, -10]);
});

test("arrastar um losango não passa pelos vizinhos nem sai do plano", () => {
  const b = c.nova("brilho", clip, op);
  assert.equal(c.chavesDe(c.moverChave(b, "escala", 1, 9000, 4000), "escala")[1].tempo_ms, 1500 - 34);
  assert.equal(c.chavesDe(c.moverChave(b, "escala", 2, 9000, 4000), "escala")[2].tempo_ms, 4000);
  assert.equal(c.chavesDe(c.moverChave(b, "escala", 0, -50, 4000), "escala")[0].tempo_ms, 0);
});

test("do vídeo em pé para o bruto deitado, e o foco da IA que calha neste plano", () => {
  const p = {
    destino: { largura: 1080, altura: 1920 },
    brutos: [{ id: "b", media: { largura: 3840, altura: 2160 } }],
    ia: { planos: [{ bruto_id: "x", inicio_ms: 0, fim_ms: 9000, foco: [0, 0, 1, 1] }, { bruto_id: "b", inicio_ms: 3000, fim_ms: 9000, foco: [0.4, 0.3, 0.1, 0.2] }], decisoes: [] },
  } as unknown as Parameters<typeof c.noBruto>[0];
  assert.deepEqual(c.noBruto(p, clip, 0.5, 0.5), [0.5, 0.5]);
  const [x, y] = c.noBruto(p, clip, 1, 0);
  assert.ok(Math.abs(x - (0.5 + 0.5 * (1080 / 3413.33))) < 1e-4 && Math.abs(y) < 1e-9);
  const [, , l, a] = c.caixaNoBruto(p, clip, 0.5, 0.5);
  assert.ok(Math.abs(l * 3840 - a * 2160) < 1e-6, "a caixa é quadrada em píxeis");
  assert.deepEqual(proporAssunto(p, clip).onde, { caixa: [0.4, 0.3, 0.1, 0.2], ms: 6000 }, "o meio do plano que a IA viu, mesmo fora do clip");
  assert.equal(proporAssunto(p, { ...clip, saida_ms: 2500 }).onde, null);
  p.ia.planos[1].papel = "fala";
  assert.equal(proporAssunto(p, clip).assunto, "cara", "uma cara não é uma unha");
});
