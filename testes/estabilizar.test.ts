// Imagem · Estabilizar no projecto e a tocar no visor (node --test): npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Clip, Estabilizacao, Projecto } from "../src/ecras/corte/projecto.ts";
import { comImagem, estaFirme, imagemDoClip } from "../src/ecras/imagem/doClip.ts";
import { acertarAoVisto, cobreOPlano, comMedidos, comNivel, medidaDe, nivelDe, nivelPara, porMedir, tremeSemRemedio, type Correccao } from "../src/ecras/imagem/firme.ts";
import type { Quadro } from "../src/ecras/imagem/motor.ts";

const clip = (id: string, dura = 2000) => ({ id, bruto_id: "b", entrada_ms: 1000, saida_ms: 1000 + dura, posicao_ms: 0, velocidade: 1 }) as Clip;
const e = (tremor: number, mais: Partial<Estabilizacao> = {}): Estabilizacao => ({
  ligada: false, forca: 0, bruto_id: "b", pontos: Array.from({ length: 61 }, (_, i) => [1000 + i * 33.33, 0, 0, 0]), tremor, qualidade: "boa", por: "", ...mais,
});
const vazio = { imagem: { clips: [] }, linha_do_tempo: { faixas: [] } } as unknown as Projecto;

test("só se liga sozinho no que treme, e o que o Davi escolheu fica", () => {
  const existe = (id: string) => id !== "saiu";
  const p = comMedidos(vazio, [{ clip_id: "treme", e: e(0.6) }, { clip_id: "quieto", e: e(0.02) }, { clip_id: "liso", e: e(0.6, { qualidade: "fraca" }) }, { clip_id: "saiu", e: e(1) }], existe, "ia");
  const de = (id: string) => imagemDoClip(p, id);
  assert.deepEqual(["treme", "quieto", "liso", "saiu"].map((id) => estaFirme(de(id))), [true, false, false, false]);
  // Muito tremor pede o «forte»; pouco, o «suave».
  assert.equal(nivelDe(de("treme")!.estabilizar!), "forte");
  assert.deepEqual([nivelPara(e(0.2)), nivelPara(e(0.05)), nivelPara(e(0.6, { qualidade: "fraca" }))], ["suave", null, null]);
  assert.deepEqual([tremeSemRemedio(e(0.6, { qualidade: "fraca" })), tremeSemRemedio(e(0.6))], [true, false]);
  // O caminho medido guarda-se mesmo desligado: escolher depois é na hora.
  assert.ok(medidaDe(de("quieto"), clip("quieto")));
  const q = comImagem(p, "treme", comNivel(e(0.6), null, "davi"));
  const faltam = (x: Projecto, ...c: Clip[]) => porMedir(x, c.map((k) => ({ clips: [k], visto: k }))).map((k) => k.clips[0].id);
  assert.deepEqual(faltam(q, clip("treme", 9000), clip("quieto"), clip("novo"), clip("aula", 120_000)), ["novo"]);
  assert.deepEqual(faltam(q, clip("liso")), ["liso"], "o que não se percebeu mede-se outra vez");
  assert.equal(estaFirme(imagemDoClip(q, "treme")), false);
});

test("noutro bruto não vale, e um plano que cresceu mede-se outra vez", () => {
  const i = imagemDoClip(comImagem(vazio, "a", comNivel(e(1), "forte", "davi")), "a");
  assert.equal(nivelDe(medidaDe(i, clip("a"))), "forte");
  assert.equal(medidaDe(i, { ...clip("a"), bruto_id: "outro" }), null);
  assert.deepEqual([cobreOPlano(e(1), clip("a")), cobreOPlano(e(1), clip("a", 5000))], [true, false]);
});

test("a tocar, cada fotograma leva a correcção dele", () => {
  // Três fotogramas com correcções diferentes, e por cima uma câmara 1,2 vezes mais perto.
  const c: Correccao[] = [[0, 1, 0, 5, 0, 1, 0], [40, 0.9, 0.1, -3, -0.1, 0.9, 7], [80, 1, 0, 9, 0, 1, -4]];
  const com = (k: number) => { const [, a, b, x, d, f, y] = c[k]; const z = 1 / 1.2; return [a * z, b * z, a * 20 + b * 30 + x, d * z, f * z, d * 20 + f * 30 + y]; };
  const q = { base: com(1), rasto: null, luz: null, desenhos: [], separacao: { m: com(1).map((v) => v * 2) } } as unknown as Quadro;
  const perto = (a: number[], b: number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${a} ${b}`));
  for (const [ms, k] of [[10, 0], [39.6, 1], [79.6, 2], [120, 2]]) perto(acertarAoVisto(q, c, 1, ms).base!, com(k));
  perto(acertarAoVisto(q, c, 1, 85).separacao!.m, com(2).map((v) => v * 2));
  assert.equal(acertarAoVisto(q, c, 1, 45), q);
  assert.equal(acertarAoVisto(q, c, 1, 900), q, "longe demais: o vídeo ainda está a chegar");
});
