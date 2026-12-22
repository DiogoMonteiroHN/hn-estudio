// Imagem · Visuais, rodas e curvas do ecrã (node --test): npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { comVisual, daRoda, naRoda, valorDaCurva, VISUAIS, visualDe } from "../src/ecras/imagem/visuais.ts";
import { visualEmTodos } from "../src/ecras/imagem/doClip.ts";
import { lerTabelas } from "../src/ecras/imagem/motor.ts";

const vazia = { clip_id: "c", rodas: null, curvas: [[], [], [], []], uma_cor: null, nitidez: 0, cantos: 0, grao: 0, camadas: [], seguir: null, luz: [] } as Parameters<typeof comVisual>[0];
const perto = (a: number, b: number, t = 1e-3) => assert.ok(Math.abs(a - b) <= t, `${a} em vez de ${b}`);

test("um ponto na roda volta ao mesmo sítio, e a cor não mexe no brilho", () => {
  for (const [x, y] of [[0, 0], [0.5, 0], [-0.3, 0.6], [0.1, -0.9]]) {
    const z = daRoda(x, y, 0.2);
    perto(z[0] + z[1] + z[2], 0, 2e-3);
    assert.equal(z[3], 0.2);
    const [a, b] = naRoda(z);
    perto(a, x);
    perto(b, y);
  }
  assert.ok(daRoda(1, 0, 0)[0] === 1 && daRoda(1, 0, 0)[1] === -0.5);
});

test("cada visual reconhece-se, deixa a cor escolhida e os efeitos, e mexer desfá-lo", () => {
  assert.equal(visualDe(null), "natural");
  const uma_cor = { centro: 0, largura: 20, minimo: 0.2, tom: 5, forca: 0, luz: 0 };
  for (const v of VISUAIS) {
    const i = comVisual({ ...vazia, uma_cor }, v.id);
    assert.equal(visualDe(i), v.id);
    assert.deepEqual(i.uma_cor, uma_cor);
  }
  assert.equal(visualDe({ ...comVisual(vazia, "cinema"), cantos: 23 }), null);
  // Uma roda ou uma curva reposta à mão, tudo a zero, é o mesmo que nada.
  assert.equal(visualDe({ ...vazia, rodas: { sombras: [0, 0, 0, 0], meios: [0, 0, 0, 0], luzes: [0, 0, 0, 0] }, curvas: [[[0, 0], [1, 1]], [], [], []] }), "natural");
});

// Os mesmos valores estão em src-tauri/src/imagem/tabelas.rs (`curva_igual_a_que_o_ecra_desenha`).
test("a curva desenhada é a que se aplica", () => {
  const p: [number, number][] = [[0, 0.03], [0.25, 0.2], [0.5, 0.55], [0.75, 0.84], [1, 0.97]];
  for (const [x, y] of [[0, 0.03], [0.1, 0.09235], [0.33, 0.29636], [0.6, 0.68052], [0.9, 0.92275], [1, 0.97]]) perto(valorDaCurva(p, x), y, 2e-5);
  assert.equal(valorDaCurva([], 0.4), 0.4);
});

test("tabelas cortadas a meio ou de outra versão não se usam", () => {
  const v = new Float32Array(16 + 3 * 4);
  v.set([1, 4]);
  assert.equal(lerTabelas(v.buffer).curva.length, 12);
  assert.throws(() => lerTabelas(v.slice(0, 20).buffer));
  v[0] = 2;
  assert.throws(() => lerTabelas(v.buffer));
});

test("o visual em todos os planos leva só o visual: a cor escolhida de cada um fica", () => {
  const uma_cor = { centro: 0, largura: 20, minimo: 0.2, tom: 5, forca: 0, luz: 0 };
  const p = { imagem: { clips: [comVisual({ ...vazia, clip_id: "a" }, "cinema"), { ...vazia, clip_id: "b", uma_cor }] } } as unknown as Parameters<typeof visualEmTodos>[0];
  const q = visualEmTodos(p, "a", ["a", "b", "c"]);
  const de = (id: string) => q.imagem.clips.find((x) => x.clip_id === id) ?? null;
  for (const id of ["a", "b", "c"]) assert.equal(visualDe(de(id)), "cinema");
  assert.deepEqual(de("b")?.uma_cor, uma_cor);
  assert.equal(de("a")?.uma_cor, null);
  // De um plano natural: tira o visual aos outros, sem lhes tirar a cor escolhida.
  const r = visualEmTodos(q, "sem-nada", ["a", "b", "c"]);
  assert.deepEqual(r.imagem.clips.map((x) => x.clip_id), ["b"]);
  assert.deepEqual(r.imagem.clips[0].uma_cor, uma_cor);
});
