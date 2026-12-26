// «Fazer o vídeo»: o que se acrescenta à montagem sem ninguém carregar, e o que a vista simples diz do vídeo.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { estaPronto, oQueLeva, tamanho } from "../src/ecras/montar/pronto.ts";
import { fechoPorTocar, serveNoCartao } from "../src/ecras/motion/fecho.ts";
import { comFrasesDaIa } from "../src/ecras/motion/pecas.ts";
import { partirTitulo } from "../src/ecras/capa/titulo.ts";
import { ACABAMENTOS, comAcertosNosLivres } from "../src/ecras/imagem/acabamento.ts";

type P = Parameters<typeof oQueLeva>[0];
const parado = { ligado: false, texto: "", texto_2: "", inicio_ms: 0, duracao_ms: 2500, cor: null, logo_id: null, imagem: null, desenho: null };
const clip = (id: string, e: number, s: number, posicao_ms: number, mais = {}) => ({ id, bruto_id: "b", entrada_ms: e, saida_ms: s, posicao_ms, velocidade: 1, ...mais });
const cor = { exposicao: 0.3, contraste: 1, temperatura: 0, tinta: 0, saturacao: 1 };
const projecto = (mais: object = {}) => ({
  brutos: [{ id: "b", media: { duracao_ms: 90_000 } }], objectivo: { codigo: "produto", texto: "", por: "" }, destino: { largura: 1080, altura: 1920, fps: 25 },
  linha_do_tempo: { editada_a_mao: false, faixas: [{ tipo: "video", mudo: false, clips: [clip("1", 0, 4000, 0), clip("2", 10_000, 14_000, 4000, { cor }), clip("3", 20_000, 24_000, 8000)] }] },
  ia: { planos: [], decisoes: [], frases: [{ bruto_id: "b", inicio_ms: 500, titulo: "Rosa que se vê" }, { bruto_id: "b", inicio_ms: 20_500, titulo: "Uma só camada" }] },
  corte: { transcricoes: [], sugestoes: [] }, motion: { abertura: parado, nome: parado, fecho: parado }, imagem: { clips: [], transicoes: [] }, legendas: { blocos: [], textos: [], estilo: {} }, som: { limpar: "nao", realcar: false }, ...mais,
}) as unknown as P;

test("as frases da IA entram sozinhas; as do Davi ficam, e montar outra vez não as repete", () => {
  let n = 0;
  const id = () => `f${n++}`;
  const p = comFrasesDaIa(projecto(), id);
  const textos = (q: P) => (q.motion.pecas ?? []).map((x) => [x.texto, x.por]);
  assert.ok(textos(p).length > 0, "sem frases este teste não prova nada");
  assert.deepEqual(textos(comFrasesDaIa(p, id)), textos(p), "outra vez: as mesmas, e não a dobrar");
  const dele = { ...p, motion: { ...p.motion, pecas: p.motion.pecas!.map((x, i) => (i === 0 ? { ...x, texto: "Escrita pelo Davi", por: "davi" } : x)) } };
  const q = comFrasesDaIa(dele, id);
  assert.ok(textos(q).some(([t, por]) => t === "Escrita pelo Davi" && por === "davi"));
  assert.equal(q.motion.pecas!.length, p.motion.pecas!.length, "não se põe outra por cima da dele");
});

test("o cartão do fim só se põe se ninguém lhe tocou", () => {
  assert.ok(fechoPorTocar(projecto()));
  for (const x of [{ ligado: true }, { desenho: "k" }, { texto: "Adeus" }, { logo_id: "l" }]) assert.ok(!fechoPorTocar(projecto({ motion: { abertura: parado, nome: parado, fecho: { ...parado, ...x } } })));
});

test("no cartão branco não entra um logótipo branco nem um com quadrado de outra cor", () => {
  const imagem = (f: (x: number, y: number) => [number, number, number, number]) => Uint8ClampedArray.from(Array.from({ length: 400 }, (_, i) => f(i % 20, Math.floor(i / 20))).flat());
  const dentro = (x: number, y: number) => x > 5 && x < 14 && y > 5 && y < 14;
  assert.ok(serveNoCartao(imagem((x, y) => (dentro(x, y) ? [230, 0, 126, 255] : [0, 0, 0, 0])), 20, 20), "rosa, sem fundo");
  assert.ok(serveNoCartao(imagem((x, y) => (dentro(x, y) ? [230, 0, 126, 255] : [255, 255, 255, 255])), 20, 20), "rosa em fundo branco");
  assert.ok(!serveNoCartao(imagem((x, y) => (dentro(x, y) ? [255, 255, 255, 255] : [0, 0, 0, 0])), 20, 20), "branco, sem fundo");
  assert.ok(!serveNoCartao(imagem((x, y) => (dentro(x, y) ? [255, 255, 255, 255] : [240, 170, 200, 255])), 20, 20), "com fundo cor-de-rosa");
});

test("a cor acertada sozinha não mexe na que o Davi escolheu", () => {
  const nova = { ...cor, exposicao: -0.2 };
  const q = comAcertosNosLivres(projecto(), ["1", "2"].map((clip_id) => ({ clip_id, estado: "acertar", cor: nova })) as unknown as Parameters<typeof comAcertosNosLivres>[1]);
  assert.deepEqual(q.linha_do_tempo.faixas[0].clips.map((c) => c.cor?.exposicao ?? null), [-0.2, 0.3, null]);
});

test("o acabamento de cada ficha existe", () => {
  const fichas: { codigo: string; acabamento?: string }[] = JSON.parse(readFileSync(new URL("../src-tauri/src/ia/objectivos.json", import.meta.url), "utf8"));
  for (const f of fichas) if (f.acabamento) assert.ok(ACABAMENTOS.some((a) => a.id === f.acabamento), f.codigo);
});

test("numa promoção em que alguém fala, só se escreve onde essa pessoa está calada", () => {
  const palavras = "aprendes gel de raiz comigo".split(" ").map((texto, i) => ({ texto, inicio_ms: 500 + i * 400, fim_ms: 800 + i * 400 }));
  const ia = { planos: [], decisoes: [], percebido: { publicacao: "Curso de Gel de Raiz", brutos: [], pessoas: [], titulo: "" }, frases: [500, 10_500].map((inicio_ms) => ({ bruto_id: "b", inicio_ms, titulo: "Curso de gel de raiz" })) };
  const p = projecto({ ia, objectivo: { codigo: "promocao", texto: "", por: "" }, corte: { sugestoes: [], transcricoes: [{ bruto_id: "b", palavras }] } });
  assert.deepEqual((comFrasesDaIa(p, () => "f").motion.pecas ?? []).map((x) => x.no_bruto_ms), [10_500]);
});

test("numa promoção em que ninguém fala, escreve-se o que está no texto a publicar, tal como lá está", () => {
  const publicacao = "Curso de Gel de Raiz. Dia 12 de Janeiro, no Porto. Em Lisboa, dia 20. Inscreve-te no link da bio.";
  const frases = (...titulos: string[]) => {
    const ia = { planos: [], decisoes: [], percebido: { publicacao, brutos: [], pessoas: [], titulo: "" }, frases: titulos.map((titulo, k) => ({ bruto_id: "b", inicio_ms: [500, 10_500, 20_500][k], titulo })) };
    let n = 0;
    return (comFrasesDaIa(projecto({ ia, objectivo: { codigo: "promocao", texto: "", por: "" } }), () => `f${n++}`).motion.pecas ?? []).map((x) => x.texto);
  };
  assert.deepEqual(frases("Curso de gel de raiz", "12 de janeiro · Porto", "Inscreve-te no link"), ["Curso de gel de raiz", "12 de janeiro · Porto", "Inscreve-te no link"]);
  assert.deepEqual(frases("20 de janeiro", "Mãos a pintar", "Vagas limitadas a 8"), [], "a data de um com o mês do outro, o que só se vê, e o que ninguém escreveu");
});

test("a vista simples diz o que o vídeo leva, contado do projecto", () => {
  assert.deepEqual(oQueLeva(projecto()), ["1 plano com a cor acertada"]);
  const p = projecto({ motion: { abertura: parado, nome: parado, fecho: { ...parado, ligado: true } }, imagem: { clips: [], transicoes: [{ clip_id: "2" }, { clip_id: "3" }, { clip_id: "já saiu" }] } });
  assert.deepEqual(oQueLeva(p), ["1 plano com a cor acertada", "2 transições", "Cartão da marca no fim"]);
  assert.equal(tamanho(p), "3 planos, 15 segundos", "conta o cartão do fim");
  const nomes = [{ tipo: "nome" }, { tipo: "capitulo" }];
  const f = projecto({ som: { limpar: "pouco", realcar: true }, motion: { abertura: { ...parado, ligado: true }, nome: parado, fecho: parado, pecas: nomes } });
  assert.deepEqual(oQueLeva(f), ["Voz limpa e realçada", "1 plano com a cor acertada", "Título de abertura", "1 nome de quem fala", "1 capítulo"]);
});

test("só está pronto com montagem e sem nada por decidir", () => {
  const cortado = projecto({ corte: { transcricoes: [], sugestoes: [{ id: "s", estado: "aceite" }] } });
  assert.deepEqual([estaPronto(projecto(), "ver"), estaPronto(cortado, "ver"), estaPronto(cortado, "decidir"), estaPronto(projecto(), "rever")], [false, true, false, true]);
});

test("o que o título já diz não se escreve outra vez a meio, e a mesma frase só entra uma vez", () => {
  const abertura = { ...parado, ligado: true, texto: "Uma tarde inteira *juntos*, na praia", duracao_ms: 2600 };
  const publicacao = "Uma tarde inteira juntos, na praia. Obrigada a todos.";
  const ia = { planos: [], decisoes: [], percebido: { publicacao, brutos: [], pessoas: [], titulo: "" }, frases: [["Obrigada a todos", 500], ["Uma tarde inteira juntos na praia", 10_500], ["Obrigada a todos", 20_500]].map(([titulo, inicio_ms]) => ({ bruto_id: "b", inicio_ms, titulo })) };
  const p = projecto({ ia, objectivo: { codigo: "evento", texto: "", por: "" }, motion: { abertura, nome: parado, fecho: parado } });
  assert.deepEqual((comFrasesDaIa(p, () => "f").motion.pecas ?? []).map((x) => x.texto), ["Obrigada a todos"]);
});

test("a vírgula a seguir à palavra em destaque fica com ela, e não a abrir a linha seguinte", () => {
  assert.deepEqual(partirTitulo("Uma tarde *juntos*, na praia").map((x) => [x.texto, x.destaque]), [["UMA", false], ["TARDE", false], ["JUNTOS,", true], ["NA", false], ["PRAIA", false]]);
  assert.deepEqual(partirTitulo("O erro que *estraga* a unha").filter((x) => x.destaque).map((x) => x.texto), ["ESTRAGA"]);
  assert.deepEqual(partirTitulo("*Curso novo* em Janeiro").map((x) => x.texto), ["CURSO", "NOVO", "EM", "JANEIRO"]);
});
