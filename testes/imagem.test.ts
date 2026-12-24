// Imagem · Visuais, rodas e curvas do ecrã (node --test): npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { comVisual, daRoda, naRoda, valorDaCurva, VISUAIS, visualDe } from "../src/ecras/imagem/visuais.ts";
import { comACorDe, vazia as semNada, visualEmTodos } from "../src/ecras/imagem/doClip.ts";
import { doBrutoAoQuadro, doQuadroAoBruto, parteDe, sobraDe } from "../src/ecras/imagem/medidas.ts";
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
  const v = new Float32Array(18 + 3 * 4);
  v.set([2, 4]);
  assert.equal(lerTabelas(v.buffer).curva.length, 12);
  assert.throws(() => lerTabelas(v.slice(0, 20).buffer));
  v[0] = 1;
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

test("copiar a cor de um plano, ou repô-la, não lhe muda o enquadramento nem a câmara", () => {
  const dele = (clip_id: string, x: number, por: string) => ({
    ...semNada(clip_id), parada: true, produto: [0.2, 0.3, 0.4, 0.4], velocidade: { inicio_ms: 0, fim_ms: 500, quanto: 0.5, porque: "", por },
    recorte: { centro: [x, 0.5], bruto_id: "b", por }, estabilizar: { ligada: true, forca: 50, bruto_id: "b", pontos: [], tremor: 1, qualidade: "boa", por },
  }) as unknown as ReturnType<typeof semNada>;
  const uma_cor = { centro: 0, largura: 20, minimo: 0.2, tom: 5, forca: 0, luz: 0 };
  const cor = { ...comVisual(vazia, "cinema"), uma_cor, nitidez: 20 };
  const { rodas, curvas, nitidez, cantos, grao } = cor;
  const outro = dele("2", 0.8, "davi");
  const q = comACorDe(outro, { ...dele("1", 0.25, "ia"), rodas, curvas, uma_cor, nitidez, cantos, grao });
  assert.deepEqual(q, { ...outro, rodas, curvas, uma_cor, nitidez, cantos, grao });
  assert.deepEqual(comACorDe(q, semNada("2")), outro);
});

// Os mesmos casos e números estão em src-tauri/src/imagem/realizar.rs (`a_parte_do_bruto_que_se_ve`).
test("a parte do bruto que se vê no visor é a que sai no vídeo", () => {
  type Ponto = [number, number];
  const [deitado, aoAlto]: Ponto[] = [[3840, 2160], [1080, 1920]];
  const de = (bruto: Ponto, quadro: Ponto, centro: Ponto | null) => {
    const v = parteDe(bruto, quadro, centro);
    const canto = doQuadroAoBruto(v, [0, 0]);
    doBrutoAoQuadro(v, canto).forEach((x) => perto(x, 0, 1e-9));
    assert.ok(canto.every((x) => x >= -1e-9) && doQuadroAoBruto(v, [1, 1]).every((x) => x <= 1 + 1e-9), "saiu do bruto");
    return [v.parte, v.meio].map((x) => x.map((y) => Math.round(y * 1e4) / 1e4));
  };
  assert.deepEqual(de(deitado, aoAlto, null), [[0.3164, 1], [0.5, 0.5]]);
  assert.deepEqual(de(deitado, aoAlto, [0.25, 0.9]), [[0.3164, 1], [0.2502, 0.5]]);
  assert.deepEqual(de(deitado, aoAlto, [0.02, 0.5]), [[0.3164, 1], [0.1582, 0.5]]);
  assert.deepEqual(de(deitado, aoAlto, [0.97, 0.5]), [[0.3164, 1], [0.8414, 0.5]]);
  assert.deepEqual(de(aoAlto, [1920, 1080], [0.1, 0.7]), [[1, 0.3164], [0.5, 0.7002]]);
  assert.deepEqual(de(aoAlto, aoAlto, [0.1, 0.1]), [[1, 1], [0.5, 0.5]]);
  // Sem motor é o navegador que corta (`object-position`). À direita sobra o píxel que não chega para dois.
  assert.deepEqual([0, 0.25, 0.5, 1].map((x) => Math.round(sobraDe(parteDe(deitado, aoAlto, [x, 0.5]))[0] * 1e3) / 1e3), [0, 0.135, 0.5, 0.999]);
});
