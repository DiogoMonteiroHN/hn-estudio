// Imagem · O movimento de câmara no projecto (node --test): npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { clipDaEscolha, comEnquadramento, comoEsta, porAcertar, trocarEnquadramento } from "../src/ecras/ia/passagens.ts";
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

test("o mesmo enquadramento nos vários planos: põe-se, desfaz-se de uma vez, e não passa por cima do Davi", () => {
  const acerto = (x: number) => ({ tipo: "fixar", inicio_ms: 0, fim_ms: 4000, quanto: 1.2, foco: [x, 0.5], alvo: [0.5, 0.5], curva: null, desfoque: false, porque: "", por: "ia" });
  const decisao = (id: string, ids: string[]) => ({ id, area: "enquadramento", estado: "feita", trancada: false, titulo: "", viu: "", fez: "", clip_ids: ids, sugestao_ids: [], enquadramentos: [{ clip_id: "a", movimento: acerto(0.4) }, { clip_id: "c", movimento: acerto(0.6) }] });
  type E = Parameters<typeof comEnquadramento>[1];
  const base = { ...projecto("processo", "tecnica"), linha_do_tempo: { faixas: [{ id: "v1", tipo: "video", nome: "", mudo: false, clips: [a, c] }], editada_a_mao: false } } as unknown as P;
  const tipos = (p: P) => ["a", "c"].map((id) => imagemDoClip(p, id)?.movimento?.tipo ?? null);
  const e = { tirar: [], decisao: decisao("1", ["a", "c"]) } as unknown as E;
  const p = comEnquadramento(base, e);
  const d = p.ia.decisoes[0];
  assert.deepEqual([tipos(p), comoEsta(p, d), clipDaEscolha(p, d)?.id], [["fixar", "fixar"], "feita", "a"]);

  const fora = trocarEnquadramento(p, "1");
  assert.deepEqual([tipos(fora), fora.ia.decisoes[0].estado], [[null, null], "desfeita"]);
  assert.deepEqual(tipos(trocarEnquadramento(fora, "1")), ["fixar", "fixar"]);
  assert.equal(comEnquadramento(fora, e), fora, "desfeito: não volta sozinho");

  // O Davi pôs outro movimento num plano: fica, e desfazer não lho tira.
  const dele = comImagem(p, "a", comMovimento(novoMovimento(p, a, "aproximar", livre)));
  const outra = comEnquadramento(dele, { tirar: ["a", "c"], decisao: decisao("2", ["a", "c"]) } as unknown as E);
  assert.deepEqual([tipos(outra), outra.ia.decisoes.length], [["aproximar", "fixar"], 1]);
  assert.deepEqual(tipos(trocarEnquadramento(outra, "2")), ["aproximar", null]);
  // Já não é uma técnica: sai o que lá estava.
  assert.deepEqual([tipos(comEnquadramento(p, { tirar: ["a", "c"], decisao: null })), comEnquadramento(p, { tirar: ["a", "c"], decisao: null }).ia.decisoes], [[null, null], []]);
  // Dividiu um plano: desfazer tira-o também à metade nova. Montou outra vez: a escolha continua à vista, e pede-se de novo.
  const dividido = comImagem({ ...p, linha_do_tempo: { ...p.linha_do_tempo, faixas: [{ ...p.linha_do_tempo.faixas[0], clips: [a, { ...a, id: "a2", posicao_ms: 90000 }, c] }] } } as P, "a2", (i) => ({ ...i, movimento: acerto(0.4) as never }));
  assert.equal(imagemDoClip(trocarEnquadramento(dividido, "1"), "a2")?.movimento ?? null, null);
  const novos = { ...fora, linha_do_tempo: { ...p.linha_do_tempo, faixas: [{ ...p.linha_do_tempo.faixas[0], clips: [{ ...a, id: "z" }] }] } } as P;
  assert.deepEqual([clipDaEscolha(novos, novos.ia.decisoes[0])?.id, porAcertar(novos), porAcertar(trocarEnquadramento(novos, "1")), porAcertar(p)], ["z", false, true, false]);
  // Um plano fixo não conta como movimento para o seguinte.
  assert.equal(proporMovimento(comImagem(base, "a", (i) => ({ ...i, movimento: acerto(0.4) as never })), c, a, livre).movimento?.tipo, "aproximar");
});
