// Imagem · A luz que segue a unha: a proposta, quando vale, e o aviso do verniz (node --test): npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { comImagem, mudaAlgumaCoisa, vazia } from "../src/ecras/imagem/doClip.ts";
import { cobre, comLuz, luzDaUnha, proposta, seguirDe, temLuz } from "../src/ecras/imagem/valoresDaLuz.ts";
import { avisoDaCor, mudancaDeCor } from "../src/ecras/imagem/corDoAssunto.ts";

const clip = { id: "c", bruto_id: "b", entrada_ms: 1000, saida_ms: 5000, posicao_ms: 0, velocidade: 1 };
const p = { destino: { largura: 1080, altura: 1920 }, brutos: [{ id: "b", media: { largura: 2160, altura: 3840 } }], imagem: { clips: [] } } as unknown as Parameters<typeof proposta>[0];
const seguir = { pontos: [[1000, 0.5, 0.5], [5000, 0.5, 0.5]] as [number, number, number][], perdida_ms: [], sem_ver_ms: [], bruto_id: "b" };

test("a proposta fica do tamanho da unha que a IA viu e não tem cor", () => {
  const l = proposta(p, clip, [0.4, 0.4, 0.2, 0.15], false);
  assert.deepEqual([l.tamanho, l.forma, l.temperatura, l.tinta, l.ligada], [32, 133, 0, 0, true]);
  assert.ok(proposta(p, clip, null, true).forca < l.forca);
});

test("sem saber onde está a unha não há luz, e o caminho de outro bruto não vale", () => {
  const i = comLuz(proposta(p, clip, null, false))(vazia("c"));
  assert.equal(temLuz(i), false);
  assert.equal(mudaAlgumaCoisa(i), false);
  assert.equal(temLuz({ ...i, seguir }), true);
  assert.equal(temLuz({ ...i, seguir, luz: [{ ...i.luz[0], ligada: false }] }), false);
  assert.equal(seguirDe({ ...i, seguir }, { ...clip, bruto_id: "x" }), null);
  assert.ok(cobre(seguir, clip) && !cobre(seguir, { ...clip, saida_ms: 6000 }));
  // Apagada, guarda os valores do Davi; e uma zona de outra versão fica como estava.
  assert.equal(comImagem(p, "c", () => i).imagem.clips.length, 1);
  const fundo = { ...i.luz[0], zona: "fundo" };
  assert.deepEqual(comLuz({ ...i.luz[0], forca: 80 })({ ...i, luz: [fundo, ...i.luz] }).luz.map((l) => [l.zona, l.forca]), [["fundo", fundo.forca], ["unha", 80]]);
  assert.equal(luzDaUnha(null), null);
});

test("mais força não muda o tom do verniz; uma luz com cor muda e avisa", () => {
  const verniz = [200, 30, 90];
  const mais = verniz.map((v) => v * 1.2);
  const m = mudancaDeCor(verniz, mais);
  assert.ok(m.tom < 0.01 && m.claro > 5, JSON.stringify(m));
  assert.equal(avisoDaCor(mudancaDeCor(verniz, verniz), "verniz", true)?.mal, false);
  const quente = mudancaDeCor(verniz, [225, 30, 76]);
  assert.match(avisoDaCor(quente, "verniz", false)?.texto ?? "", /tom do verniz/);
  assert.match(avisoDaCor({ tom: 0, claro: 8 }, "verniz", true)?.texto ?? "", /mais claro.*verdadeira/);
  assert.equal(avisoDaCor({ tom: 0, claro: 8 }, "verniz", false)?.mal, false);
});

test("com caras guarda-se o tom da pele; num quadro não há cor a guardar", () => {
  const pele = [205, 160, 135];
  assert.match(avisoDaCor(mudancaDeCor(pele, [225, 158, 118]), "pele", false)?.texto ?? "", /tom da pele/);
  assert.match(avisoDaCor({ tom: 0, claro: 9 }, "pele", false)?.texto ?? "", /pele.*mais clara/);
  assert.match(avisoDaCor(mudancaDeCor(pele, pele.map((v) => v * 1.05)), "pele", false)?.texto ?? "", /natural/);
  assert.equal(avisoDaCor(mudancaDeCor(pele, verdes), "nenhuma", true), null);
});
const verdes = [60, 200, 90];
