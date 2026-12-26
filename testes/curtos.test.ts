// Vídeos curtos tirados de uma gravação comprida: quando se propõem, o que se escolhe e quanto se diz que custa.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Curto, Projecto } from "../src/ecras/corte/projecto";
import { aos, cabemHoje, comCadenciaDaCamara, comCaminho, comCurtos, daParaCurtos, escolhidosDeOrigem, oQueSeDiz, porGastar, porOuvir, somar } from "../src/ecras/ia/curtos.ts";
import type { NaFila } from "../src/ecras/ia/lote";
import { correrFila } from "../src/ecras/ia/fila.ts";
import { pedacoDoTrecho } from "../src/ecras/corte/visorTempo.ts";

const MIN = 60_000;
const bruto = (id: string, minutos: number, audio: object | null = {}) => ({ id, media: { duracao_ms: minutos * MIN, audio, largura: 1920, video: { fps: 29.97 } } });
const projecto = (mais: object = {}) => ({
  destino: { codigo: "reels", fps: 25 }, cadencia_por: "auto", brutos: [bruto("a", 40)], corte: { transcricoes: [], sugestoes: [] }, ia: { planos: [], decisoes: [] }, ...mais,
}) as unknown as Projecto;
const curto = (id: string, mais: Partial<Curto> = {}): Curto => ({ id, bruto_id: "a", inicio_ms: 0, fim_ms: 30_000, titulo: id, objectivo: "falar", porque: "", contra: "", ...mais });
const camara = (id: string, bruto_id: string) => ({ id, ficheiros: [{ bruto_id, inicio_ms: 0, relogio: 1, acerto: "som" }] });

test("só se propõem numa gravação comprida de alguém a falar", () => {
  assert.equal(daParaCurtos(projecto()), true);
  assert.equal(daParaCurtos(projecto({ brutos: [bruto("a", 4)] })), false, "quatro minutos já é um vídeo curto");
  assert.equal(daParaCurtos(projecto({ brutos: Array.from({ length: 30 }, (_, i) => bruto(`${i}`, 0.5)) })), false, "trinta planos soltos não são uma gravação");
  assert.equal(daParaCurtos(projecto({ brutos: [bruto("a", 40, null)] })), false, "sem som não há o que ler");
  const gravador = { ...bruto("a", 40), media: { duracao_ms: 40 * MIN, audio: {}, largura: null, codec_video: null } };
  assert.equal(daParaCurtos(projecto({ brutos: [gravador] })), false, "só com som não há vídeo");
  const comCamara = { id: "g", som: "c1", confirmada: true, camaras: [camara("c1", "a"), camara("c2", "b")] };
  assert.equal(daParaCurtos(projecto({ brutos: [gravador, bruto("b", 40)], gravacoes: [comCamara] })), true, "o som é do gravador e a imagem da câmara");
  assert.equal(daParaCurtos(projecto({ origem: { caminho: "x" } })), false, "de um curto não se tiram outros");
});

test("com duas câmaras da mesma aula espera-se pela resposta, e só a do som conta", () => {
  const duas = (g: object) => projecto({ brutos: [bruto("a", 4), bruto("b", 4)], gravacoes: [{ id: "g", som: "c1", camaras: [camara("c1", "a"), camara("c2", "b")], ...g }] });
  assert.equal(daParaCurtos(duas({ confirmada: false })), false);
  assert.equal(daParaCurtos(duas({ confirmada: true })), false, "quatro minutos vistos de dois lados não são oito");
  const longa = projecto({ brutos: [bruto("a", 40), bruto("b", 40)], gravacoes: [{ id: "g", som: "c1", confirmada: true, camaras: [camara("c1", "a"), camara("c2", "b")] }] });
  assert.equal(daParaCurtos(longa), true);
  assert.equal(porOuvir(longa), 1, "a outra câmara não se ouve nem se paga");
});

test("procurar outra vez junta ao fim e não perde os que já têm vídeo", () => {
  const um = comCaminho(comCurtos(projecto(), [curto("1"), curto("2")], "só dois"), "2", "/x/2.json");
  assert.equal(um.ia.curtos_nota, "só dois");
  const dois = comCurtos(um, [curto("3"), curto("2")], "");
  assert.deepEqual(dois.ia.curtos!.map((x) => [x.id, x.caminho]), [["1", undefined], ["2", "/x/2.json"], ["3", undefined]]);
  assert.equal(dois.ia.curtos_nota, "", "a razão de serem poucos era da primeira procura");
});

test("vêm escolhidos os três mais fortes que ainda não estão feitos", () => {
  const v = ["1", "2", "3", "4", "5"].map((x) => curto(x));
  assert.deepEqual(escolhidosDeOrigem(v, {}), ["1", "2", "3"]);
  assert.deepEqual(escolhidosDeOrigem(v, { 1: "feito", 2: "por_fazer" }), ["2", "3", "4"]);
});

test("a conta soma os escolhidos, e o que já se cortou não ocupa outra vez", () => {
  const v = [curto("1"), curto("2", { caminho: "/x" }), curto("3")];
  const conta = [{ id: "1", dolares: 0.3, bytes: 100 }, { id: "2", dolares: 0.2, bytes: 100 }];
  assert.deepEqual(somar(conta, v, ["1", "2"]), { dolares: 0.5, bytes: 100 });
  assert.deepEqual(somar(conta, v, []), { dolares: 0, bytes: 0 });
});

test("diz-se quantos cabem no que resta do dia, com a folga que o Hub pede", () => {
  const custos = [0.3, 0.3, 0.3];
  assert.equal(cabemHoje(custos, null), 3, "sem limite fazem-se todos");
  assert.equal(cabemHoje(custos, 5), 3);
  assert.equal(cabemHoje(custos, 1.1), 2);
  assert.equal(cabemHoje(custos, 0.5), 0, "chegava para o custo, mas o Hub recusava o primeiro pedido");
  assert.equal(cabemHoje([], 0), 0);
});

test("o que está na fila já conta como gasto, menos o que já se pagou", () => {
  const linha = (estado: string, dito: number, custou = 0) => ({ estado, dito, custou }) as NaFila;
  assert.equal(porGastar([linha("feita", 1, 0.9), linha("falhou", 1), linha("a_montar", 0.5, 0.25), linha("a_espera", 0.5), linha("a_acabar", 0.25, 0.5)]), 0.75);
});

test("lê-se o que se diz no trecho, e só isso", () => {
  const palavras = ["antes", "olá", "a", "todas", "depois"].map((texto, i) => ({ texto, inicio_ms: i * 1000, fim_ms: i * 1000 + 900 }));
  const p = projecto({ corte: { transcricoes: [{ bruto_id: "a", palavras }], sugestoes: [] } });
  assert.equal(oQueSeDiz(p, curto("1", { inicio_ms: 1000, fim_ms: 3900 })), "olá a todas");
  assert.equal(porOuvir(p), 0);
});

test("sai com as imagens por segundo da câmara, a não ser que alguém escolha outras", () => {
  assert.equal(comCadenciaDaCamara(projecto()).destino.fps, 30);
  const escolhida = projecto({ cadencia_por: "davi" });
  assert.equal(comCadenciaDaCamara(escolhida), escolhida);
});

test("as horas lêem-se como num leitor de vídeo", () => {
  assert.deepEqual([0, 65_000, 760_999, 3_725_000].map(aos), ["0:00", "1:05", "12:40", "1:02:05"]);
});

test("«Ver» mostra só o trecho; numa sugestão mostra-se também o que está à volta", () => {
  const t = { bruto_id: "a", inicio_ms: 5000, fim_ms: 9000 };
  assert.deepEqual([pedacoDoTrecho({ ...t, excerto: true }, 20_000)].map((x) => [x.entrada_ms, x.saida_ms]), [[5000, 9000]]);
  assert.deepEqual([pedacoDoTrecho(t, 20_000)].map((x) => [x.entrada_ms, x.saida_ms]), [[4000, 10_000]]);
});

test("um vídeo que se junta à fila a meio também se faz", async () => {
  const fila = ["a"];
  const feitos: string[] = [];
  await correrFila(fila, async (x) => {
    feitos.push(x);
    if (x === "a") fila.push("b");
  }, () => false, () => undefined);
  assert.deepEqual(feitos, ["a", "b"]);
});
