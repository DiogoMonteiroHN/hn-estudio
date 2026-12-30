// O Vetor: a conversa com o motor. O motor verdadeiro tem os testes dele em motor-vetor/src/testes.rs.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { modeloDaPlaca } from "../src/ecras/vetor/placa.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { TEXTOS, type Chave } from "../src/lingua/textos.ts";
import { dentroDosLimites } from "../src/ecras/vetor/escolhas.ts";
import { fraseDaGuia, passoVisivel } from "../src/ecras/vetor/nomes.ts";
import { criarPonteiro, juntar } from "../src/ecras/vetor/ponteiro.ts";

const e = (t: string, x: number) => ({ t, x, y: 0, m: "" }) as Parameters<typeof juntar>[1];

test("ao passar só fica o último; a arrastar ficam todos", () => {
  assert.deepEqual([e("passa", 1), e("passa", 2), e("baixo", 3), e("arrasta", 4), e("arrasta", 5), e("cima", 6)].reduce(juntar, []).map((x) => x.x), [2, 3, 4, 5, 6]);
});

test("um pedido de cada vez, pela ordem, sem perder nenhum ponto", async () => {
  const idas: number[][] = [];
  let aoMesmoTempo = 0;
  const p = criarPonteiro(async (ev) => {
    assert.equal(++aoMesmoTempo, 1);
    idas.push(ev.map((x) => x.x));
    await new Promise((f) => setTimeout(f, 5));
    aoMesmoTempo--;
  });
  void p.por(e("baixo", 0), 1);
  for (let i = 1; i < 50; i++) void p.por(e("arrasta", i), 1);
  await p.emDia();
  await p.por(e("cima", 50), 1);
  assert.deepEqual(idas.flat(), Array.from({ length: 51 }, (_, i) => i));
  assert.equal(idas.length, 3);
});

test("um comando vai na sua vez, e cada clique com a vista em que se deu", async () => {
  const idas: string[] = [];
  const p = criarPonteiro(async (ev, vista: string) => { idas.push(`${vista}:${ev.map((x) => x.x)}`); await new Promise((f) => setTimeout(f, 2)); });
  const comando = (n: string) => p.depois(async () => void idas.push(n));
  void comando("campo"); // sem nada à frente vai logo, antes do clique que o tirou do campo
  void p.por(e("baixo", 1), "perto");
  void p.por(e("cima", 2), "perto");
  const feito = comando("depois");
  void p.por(e("baixo", 3), "perto");
  void p.por(e("cima", 4), "longe");
  await feito;
  await p.emDia();
  assert.deepEqual(idas, ["campo", "perto:1", "perto:2", "depois", "perto:3", "longe:4"]);
});

test("um pedido falhado não prende os seguintes", async () => {
  let falha = true;
  const p = criarPonteiro(async () => { if (falha) throw new Error("caiu"); });
  await assert.rejects(p.por(e("baixo", 0), 1));
  falha = false;
  await p.por(e("baixo", 1), 1);
});

test("a placa de exemplo diz que é exemplo, e um nome com sinais não a parte", () => {
  const frases = { parceiro: "P", escalao: "E", ano: "A", aviso: "EXEMPLO" };
  const s = modeloDaPlaca({ parceiro: `A & B <"x">`, escalao: "Ouro", ano: 2026 }, frases);
  assert.match(s, /EXEMPLO/);
  assert.match(s, /A &#38; B &#60;&#34;x&#34;&#62;/);
  assert.match(s, />2026</);
  assert.match(modeloDaPlaca({ parceiro: null, escalao: null, ano: null }, frases), />P</);
});

test("a lista das licenças é a das dependências de agora, e o nome de quem fez o motor não aparece", () => {
  const ler = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\r\n?/g, "\n");
  const lock = createHash("sha256").update(ler("motor-vetor/Cargo.lock")).digest("hex");
  assert.ok(ler("motor-vetor/LICENCAS.txt").includes(lock), "o Cargo.lock mudou: correr scripts/licencas-motor.mjs vetor");
  assert.doesNotMatch(ler("src/lingua/vetor.gerado.ts"), /artcraft|vectorcraft/i);
});

test("vetor: os passos do histórico dizem-se na língua de quem trabalha", () => {
  const t = (l: keyof typeof TEXTOS) => (k: Chave) => TEXTOS[l][k];
  assert.equal(passoVisivel(t("pt"), "pt", "Fill Color"), "Cor do preenchimento");
  assert.equal(passoVisivel(t("pt"), "pt", "Rectangle"), "Rectângulo");
  assert.equal(passoVisivel(t("es"), "es", "Set Bounds"), TEXTOS.es["vt.h.set_bounds"]);
  assert.equal(passoVisivel(t("pt"), "pt", "Coisa que não conhecemos"), "Coisa que não conhecemos");
});

test("vetor: o que o motor escreve ao pé do rato vem em milímetros, com vírgula e na nossa língua", () => {
  const t = (k: Chave) => TEXTOS.pt[k];
  assert.equal(fraseDaGuia(t, "+5.00 pt"), "+1,76 mm");
  assert.equal(fraseDaGuia(t, "midpoint"), TEXTOS.pt["vt.l.midpoint"]);
  assert.match(fraseDaGuia(t, "W: 12.50 mm"), /: 12,50 mm$/);
});

test("vetor: um número fora dos limites fica o mais perto que o motor aceita", () => {
  assert.deepEqual(dentroDosLimites("tool `star`: `starRatio` must be a number from 0.01 to 1", { starRatio: 1.5 }), { starRatio: 1 });
  assert.deepEqual(dentroDosLimites("tool `parallelOffset`: `count` must be a whole number from 1 to 100", { count: 1.5 }), { count: 2 });
  assert.equal(dentroDosLimites("outra coisa", { count: 1.5 }), null);
});
