// Aulas: secções, procurar no que se diz e cortar pelo texto.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cortarFala, ditas, eLongo, marcarCapitulo, procurar, seccaoEm, seccoes, tirarCapitulo } from "../src/ecras/aula/aula.ts";
import type { Clip, Projecto } from "../src/ecras/corte/projecto.ts";
import { clipsDeVideo } from "../src/ecras/corte/edicao.ts";

const clip = (id: string, entrada_ms: number, saida_ms: number, posicao_ms: number): Clip => ({ id, bruto_id: "b", entrada_ms, saida_ms, posicao_ms, velocidade: 1, cor: null });
const FALA = "agora passamos a camada fina de gel, sem tocar na cutícula.".split(" ");
const projecto = (clips: Clip[]) =>
  ({
    linha_do_tempo: { faixas: [{ id: "v1", tipo: "video", nome: "", mudo: false, clips }], editada_a_mao: false },
    corte: { sugestoes: [], transcricoes: [{ bruto_id: "b", palavras: Array.from({ length: 1800 }, (_, i) => ({ texto: FALA[i % 11], inicio_ms: i * 500, fim_ms: i * 500 + 400 })) }] },
    legendas: { textos: [{ bruto_id: "b", inicio_ms: 0, texto: "Agora" }] },
    ia: { planos: [], decisoes: [], capitulos: [] },
  }) as unknown as Projecto;
const inteiro = () => projecto([clip("c", 0, 900_000, 0)]);

test("só um vídeo longo tem navegação de aula", () => {
  assert.equal(eLongo(inteiro()), true);
  assert.equal(eLongo(projecto([clip("c", 0, 90_000, 0)])), false);
});

test("procura palavras seguidas, sem acentos nem pontuação, com a última a meio", () => {
  const v = ditas(inteiro());
  assert.equal(v[0].texto, "Agora"); // a correcção da legenda
  const r = procurar(v, "TOCAR na cuticu");
  assert.equal(r[0].aos_ms, 8 * 500);
  assert.equal(r[0].achado, "tocar na cutícula.");
  assert.equal(procurar(v, "a").length, 0);
  assert.equal(procurar(v, "tocar gel").length, 0);
});

test("o que saiu do vídeo não se procura, e o tempo é o do vídeo", () => {
  const v = ditas(projecto([clip("a", 0, 1000, 0), clip("b", 5500, 11_000, 1000)]));
  assert.deepEqual(v.slice(0, 4).map((w) => [w.texto, w.aos_ms]), [["Agora", 0], ["passamos", 500], ["agora", 1000], ["passamos", 1500]]);
});

test("sem capítulos há secções de 5 minutos; com eles, mandam os capítulos", () => {
  const p = inteiro();
  assert.deepEqual(seccoes(p).map((s) => s.fim_ms), [300_000, 600_000, 900_000]);
  const q = marcarCapitulo(marcarCapitulo(p, 400_000, "Gel"), 10_000, "Material");
  const s = seccoes(q);
  assert.deepEqual(s.map((x) => [x.titulo, x.inicio_ms, x.fim_ms]), [["Material", 0, 400_000], ["Gel", 400_000, 900_000]]);
  assert.equal(seccaoEm(s, 399_999), 0);
  assert.deepEqual(seccoes(tirarCapitulo(q, s[0].indice!)).map((x) => x.titulo), ["Gel"]);
});

test("cortar pelo texto tira só o que se escolheu, a meio dos silêncios", () => {
  const p = inteiro();
  const v = ditas(p);
  const q = cortarFala(p, v[2], v[4], () => "novo");
  assert.deepEqual(clipsDeVideo(q).map((c) => [c.id, c.entrada_ms, c.saida_ms, c.posicao_ms]), [["c", 0, 950, 0], ["novo", 2450, 900_000, 950]]);
  assert.deepEqual(ditas(q).slice(0, 4).map((w) => w.texto), ["Agora", "passamos", "de", "gel,"]);
  assert.equal(q.linha_do_tempo.editada_a_mao, true);
});

test("cortar por cima de vários pedaços tira os do meio inteiros", () => {
  const p = projecto([clip("a", 0, 2000, 0), clip("b", 3000, 5000, 2000), clip("c", 6000, 8000, 4000)]);
  const v = ditas(p);
  const q = cortarFala(p, v.find((w) => w.aos_ms === 1000)!, v.find((w) => w.aos_ms === 4500)!, () => "novo");
  assert.deepEqual(clipsDeVideo(q).map((c) => [c.id, c.entrada_ms, c.saida_ms]), [["a", 0, 950], ["c", 6950, 8000]]);
});

test("uma palavra que acaba debaixo de um plano por cima corta-se inteira", () => {
  const tapa = { bruto_id: "mesa", inicio_ms: 0, plano: "a" };
  const p = projecto([clip("a", 0, 1200, 0), { ...clip("x", 1200, 3000, 1200), por_cima: tapa }, clip("x-d", 3000, 900_000, 3000)]);
  const v = ditas(p);
  const q = cortarFala(p, v[2], v[2], () => "novo");
  assert.deepEqual(clipsDeVideo(q).map((c) => [c.id, c.entrada_ms, c.saida_ms]), [["a", 0, 950], ["x", 1450, 3000], ["x-d", 3000, 900_000]]);
  assert.deepEqual(ditas(q).slice(0, 3).map((w) => w.texto), ["Agora", "passamos", "camada"]);
});
