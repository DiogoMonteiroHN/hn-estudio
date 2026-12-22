// Imagem · O movimento de câmara no projecto (node --test): npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { comImagem, imagemDoClip, visualEmTodos } from "../src/ecras/imagem/doClip.ts";
import { comMovimento, daParaMexer, fraseDoLimite, naPalavra, novoMovimento, proporMovimento, type Limite } from "../src/ecras/imagem/movimento.ts";

type P = Parameters<typeof novoMovimento>[0];
const clip = (id: string, posicao_ms: number, velocidade = 1) => ({ id, bruto_id: "b", entrada_ms: 1000, saida_ms: 5000, posicao_ms, velocidade });
const [a, c] = [clip("a", 0), clip("c", 4000)];
const projecto = (papel: string, objectivo = "") => ({
  destino: { largura: 1080, altura: 1920 }, objectivo: { codigo: objectivo, texto: "", por: "" }, brutos: [{ id: "b", media: { largura: 2160, altura: 3840 } }],
  corte: { transcricoes: [{ bruto_id: "b", palavras: [{ texto: "olha", inicio_ms: 2300, fim_ms: 2600 }, { texto: "isto", inicio_ms: 5200, fim_ms: 5400 }] }], sugestoes: [] },
  ia: { planos: [{ bruto_id: "b", inicio_ms: 0, fim_ms: 6000, descricao: "", etiquetas: [], papel, foco: [0.5, 0.2, 0.1, 0.2] }], decisoes: [] },
  imagem: { clips: [] },
}) as unknown as P;
const livre: Limite = { maximo: 1.6, porque: "gosto", folga: 2 };

test("propõe-se pouco movimento, sempre com a razão", () => {
  const de = (papel: string, objectivo = "", l = livre) => proporMovimento(projecto(papel, objectivo), c, a, l);
  assert.deepEqual([de("processo"), de("resultado"), de("produto")].map((x) => x.movimento?.tipo), ["aproximar", "recuar", "aproximar"]);
  assert.equal(de("processo").movimento?.por, "ia");
  for (const papel of ["fala", "ambiente", "", "publico"]) assert.equal(de(papel).movimento, null, papel);
  assert.deepEqual([de("quadro", "aula").movimento?.tipo, de("processo", "aula").movimento], ["aproximar", null], "numa aula, só para o que se explica");
  assert.equal(de("processo", "", { maximo: 1, porque: "bruto", folga: 0.7 }).movimento, null);
  assert.ok(["processo", "fala", ""].every((x) => de(x).porque.endsWith(".")));
});

test("dois planos seguidos não se mexem, nem um plano curto", () => {
  const p = projecto("processo");
  const mexe = comImagem(p, "a", comMovimento(novoMovimento(p, a, "aproximar", livre)));
  assert.equal(proporMovimento(mexe, c, a, livre).movimento, null);
  assert.equal(proporMovimento(p, { ...c, saida_ms: 2200 }, a, livre).movimento, null);
});

test("o golpe cai no início da palavra, e o tamanho nunca passa do limite do bruto", () => {
  const p = projecto("fala");
  assert.deepEqual([naPalavra(p, c, 1500), naPalavra(p, c, 3000), naPalavra(p, clip("r", 0, 2), 700)], [1300, 3000, 650]);
  const g = novoMovimento(p, c, "golpe", { maximo: 1.09, porque: "bruto", folga: 0.95 }, naPalavra(p, c, 1500));
  assert.deepEqual([g.inicio_ms, g.fim_ms, g.quanto, g.foco.map((v) => Math.round(v * 100))], [1300, 1650, 1.09, [55, 30]]);
  assert.equal(novoMovimento(p, c, "golpe", livre, 4000).fim_ms, 3950, "acaba sempre dentro do plano");
});

test("diz até onde vai e porquê; o visual copiado para todos não leva o movimento", () => {
  assert.match(fraseDoLimite({ maximo: 1.15, porque: "bruto", folga: 1 }), /1,15×.*mole/);
  assert.match(fraseDoLimite({ maximo: 1, porque: "assunto", folga: 2 }), /parada/);
  assert.equal(daParaMexer({ maximo: 1, porque: "bruto", folga: 1 }), false);
  let p = projecto("processo");
  p = comImagem(p, "a", (i) => ({ ...comMovimento(novoMovimento(p, a, "recuar", livre))(i), grao: 20 }));
  p = visualEmTodos(p, "a", ["a", "c"]);
  assert.deepEqual([imagemDoClip(p, "a")?.movimento?.tipo, imagemDoClip(p, "c")?.movimento, imagemDoClip(p, "c")?.grao], ["recuar", null, 20]);
  assert.equal(imagemDoClip(comImagem(comImagem(p, "a", comMovimento(null)), "a", (i) => ({ ...i, grao: 0 })), "a"), null, "parado e sem mais nada, sai do projecto");
});
