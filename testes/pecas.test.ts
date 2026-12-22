// Imagem · Peças entre partes (node --test): npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { afirma, comDetalhe, comPecas, detalhesPara, nomeCurto, novaPeca, numeros, pecasNoVideo, proporPecas } from "../src/ecras/motion/pecas.ts";

type P = Parameters<typeof proporPecas>[0];
const clip = (id: string, e: number, s: number, posicao_ms: number) => ({ id, bruto_id: "b", entrada_ms: e, saida_ms: s, posicao_ms, velocidade: 1 });
const plano = (id: string, i: number, f: number, descricao: string, mais = {}) => ({ id, bruto_id: "b", inicio_ms: i, fim_ms: f, descricao, etiquetas: ["rosa"], desfocado: [], foco: [0.4, 0.3, 0.2, 0.2], marcas_de_outros: [], papel: "processo", assunto_desfocado: false, duvida: "", ...mais });
const parado = { ligado: false, inicio_ms: 0, duracao_ms: 2500 };
const projecto = (mais: object = {}) => ({
  brutos: [{ id: "b", media: { duracao_ms: 90_000 } }], objectivo: { codigo: "tecnica", texto: "", por: "" }, destino: { largura: 1080, altura: 1920, fps: 25 },
  linha_do_tempo: { editada_a_mao: false, faixas: [{ tipo: "video", mudo: false, clips: [clip("1", 0, 5000, 0), clip("2", 10_000, 15_000, 5000), clip("3", 20_000, 21_000, 10_000)] }] },
  ia: { planos: [plano("p1", 0, 6000, "Limar a unha, de lado e com a lima rosa."), plano("p2", 9000, 16_000, "Pintar a pétala"), plano("p3", 19_000, 22_000, "Secar")], decisoes: [], capitulos: [] },
  corte: { transcricoes: [], sugestoes: [] }, motion: { abertura: parado, nome: parado, fecho: parado }, imagem: { clips: [] }, legendas: { textos: [] }, ...mais,
}) as unknown as P;

test("num vídeo de técnica propõem-se os passos; com capítulos, são eles", () => {
  assert.deepEqual(proporPecas(projecto()).map((x) => [x.tipo, x.texto, x.no_bruto_ms]), [["passo", "Limar a unha", 0], ["passo", "Pintar a pétala", 10_000]], "o plano de 1 s não leva nome");
  assert.deepEqual(proporPecas(projecto({ objectivo: { codigo: "falar", texto: "", por: "" } })), []);
  const ia = { ...projecto().ia, capitulos: [{ bruto_id: "b", inicio_ms: 0, titulo: "Preparar" }, { bruto_id: "b", inicio_ms: 9_500, titulo: "Pintar" }] };
  assert.deepEqual(proporPecas(projecto({ ia })).map((x) => [x.tipo, x.texto]), [["capitulo", "Preparar"], ["capitulo", "Pintar"]]);
});

test("a peça espera pelo título de abertura, e o que já lá está não se propõe outra vez", () => {
  const p = projecto({ motion: { abertura: { ...parado, ligado: true }, nome: parado, fecho: parado } });
  const v = proporPecas(p);
  assert.equal(v[0].no_bruto_ms, 2500);
  const q = comPecas(p, v.map((s, i) => novaPeca(s, "ia", String(i))));
  assert.deepEqual([proporPecas(q), pecasNoVideo(q).map((x) => [x.inicio_ms, x.fim_ms]), [...numeros(q).values()]], [[], [[2500, 5000], [5000, 7600]], ["1", "2"]]);
  assert.equal(numeros(comPecas(p, [novaPeca(v[0], "ia", "x")])).size, 0, "uma sozinha não leva número");
});

test("o detalhe é um plano filmado que ficou de fora, sem fala, e do mesmo assunto", () => {
  const fora = [plano("bom", 30_000, 36_000, "A rosa de perto", { papel: "resultado" }), plano("outro", 40_000, 46_000, "A montra", { etiquetas: ["loja"] }),
    plano("fala", 50_000, 56_000, "A rosa", {}), plano("mau", 60_000, 66_000, "A rosa", { assunto_desfocado: true })];
  const p = projecto({ ia: { ...projecto().ia, planos: [...projecto().ia.planos, ...fora] }, corte: { sugestoes: [], transcricoes: [{ bruto_id: "b", palavras: [{ texto: "olá", inicio_ms: 52_800, fim_ms: 53_200 }] }] } });
  const c = p.linha_do_tempo.faixas[0].clips[1];
  const d = detalhesPara(p, c);
  assert.deepEqual(d.map((x) => [x.plano.id, x.inicio_ms, x.fim_ms]), [["bom", 32_100, 33_900]]);
  const q = comDetalhe(p, "2", d[0], "novo");
  assert.deepEqual(q.linha_do_tempo.faixas[0].clips.map((x) => [x.id, x.posicao_ms]), [["1", 0], ["2", 5000], ["novo", 10_000], ["3", 11_800]]);
  assert.deepEqual([q.imagem.clips[0].clip_id, q.imagem.clips[0].movimento?.tipo, q.imagem.clips[0].movimento?.foco], ["novo", "aproximar", [0.5, 0.4]]);
  assert.deepEqual(detalhesPara(q, c), [], "o que já entrou não se propõe outra vez");
});

test("um nome lê-se de relance", () => {
  assert.deepEqual([nomeCurto("Pintar a pétala."), nomeCurto("Limar a unha, de lado e com a lima rosa"), nomeCurto("Primeira pétala, de perto")], ["Pintar a pétala", "Limar a unha", "Primeira pétala, de perto"]);
});

test("um nome não afirma mais do que se vê: sem tempos, promessas nem produtos, a não ser que se ouçam", () => {
  for (const t of ["Secar 60 segundos na lâmpada", "Base que dura três semanas", "Verniz perfeito", "Aplicar o Rubro Vivo", "Secagem rápida", "Gel sem lascar"]) assert.ok(afirma(t), t);
  for (const t of ["Pintar a pétala vermelha", "Limar a unha", "Dar forma à rosa"]) assert.ok(!afirma(t), t);
  const planos = [plano("p1", 0, 6000, "Limar a unha"), plano("p2", 9000, 16_000, "Aplicar o Rubro Vivo"), plano("p3", 19_000, 22_000, "Pintar a folha")];
  const clips = [clip("1", 0, 5000, 0), clip("2", 10_000, 15_000, 5000), clip("3", 19_000, 22_000, 10_000)];
  const base = { ia: { ...projecto().ia, planos }, linha_do_tempo: { editada_a_mao: false, faixas: [{ tipo: "video", mudo: false, clips }] } };
  assert.deepEqual(proporPecas(projecto(base)).map((x) => [x.texto, x.de]), [["Limar a unha", "imagem"], ["Pintar a folha", "imagem"]]);
  const dito = "agora vamos aplicar o rubro vivo".split(" ").map((texto, i) => ({ texto, inicio_ms: 10_500 + i * 300, fim_ms: 10_700 + i * 300 }));
  const comFala = projecto({ ...base, corte: { sugestoes: [], transcricoes: [{ bruto_id: "b", palavras: dito }] } });
  assert.deepEqual(proporPecas(comFala).map((x) => x.de), ["imagem", "fala", "imagem"]);
});
