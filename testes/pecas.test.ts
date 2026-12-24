// Imagem · Peças entre partes (node --test): npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { afirma, comDetalhe, comPecas, detalhesPara, gestoVisto, nomeCurto, novaPeca, numeros, pecasNoVideo, proporPecas } from "../src/ecras/motion/pecas.ts";
import { arrumarFrase, lugarDaFrase, ondeEstaOProduto, sitioLivre } from "../src/ecras/motion/sitio.ts";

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

test("o nome de um passo sai com o plano dele, e não fica por cima do gesto seguinte", () => {
  const p = projecto();
  const [limar] = proporPecas(p);
  const q = comPecas(p, [novaPeca(limar, "ia", "1")]);
  assert.deepEqual(pecasNoVideo(q).map((x) => [x.inicio_ms, x.fim_ms]), [[0, 4000]]);
  const video = (clips: unknown[]) => ({ ...q, linha_do_tempo: { editada_a_mao: false, faixas: [{ tipo: "video", mudo: false, clips }] } }) as unknown as P;
  // O plano seguinte é de outro ficheiro; o do mesmo ainda é o mesmo gesto.
  assert.deepEqual(pecasNoVideo(video([clip("1", 0, 2500, 0), { ...clip("2", 0, 5000, 2500), bruto_id: "c" }])).map((x) => x.fim_ms), [2500]);
  assert.deepEqual(pecasNoVideo(video([clip("1", 0, 1500, 0), clip("2", 3000, 4500, 1500), { ...clip("3", 0, 5000, 3000), bruto_id: "c" }])).map((x) => x.fim_ms), [3000]);
});

test("a peça espera pelo título de abertura, e o que já lá está não se propõe outra vez", () => {
  const p = projecto({ motion: { abertura: { ...parado, ligado: true }, nome: parado, fecho: parado } });
  const v = proporPecas(p);
  assert.equal(v[0].no_bruto_ms, 2500);
  const q = comPecas(p, v.map((s, i) => novaPeca(s, "ia", String(i))));
  assert.deepEqual([proporPecas(q), pecasNoVideo(q).map((x) => [x.inicio_ms, x.fim_ms]), [...numeros(q).values()]], [[], [[2500, 5000], [5000, 9000]], ["1", "2"]]);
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
  assert.deepEqual(proporPecas(projecto(base)).map((x) => [x.texto, x.de]), [["Limar a unha", "gesto"], ["Pintar a folha", "gesto"]]);
  const dito = "agora vamos aplicar o rubro vivo".split(" ").map((texto, i) => ({ texto, inicio_ms: 10_500 + i * 300, fim_ms: 10_700 + i * 300 }));
  const comFala = projecto({ ...base, corte: { sugestoes: [], transcricoes: [{ bruto_id: "b", palavras: dito }] } });
  assert.deepEqual(proporPecas(comFala).map((x) => x.de), ["gesto", "fala", "gesto"]);
});

test("um gesto reconhece-se de o ver; o produto que se aplica, não", () => {
  const visto: [string, string | null][] = [
    ["Pinta a primeira pétala vermelha no polegar, de perto", "Pintar a pétala"], ["Empurra as cutículas com o pau de laranjeira", "Empurrar as cutículas"], ["Limar a unha, de lado", "Limar a unha"],
    ["Põe a mão na lâmpada", "Secar na lâmpada"], ["Mão na lâmpada, de perto", "Secar na lâmpada"],
    ["Aplica gel de construção na unha", null], ["Pinta com verniz preto na unha", "Pintar a unha"], ["Aplica verniz rosa-velho no lado da unha do polegar", "Pintar a unha"], ["Aplica verniz transparente na unha", null], ["Continua a limar a ponta do polegar, com a lima verde", "Limar a ponta"], ["Pinta a cor nova na unha", null], ["Mostra as unhas prontas", null], ["Lima rosa em cima da mesa", null], ["", null],
  ];
  for (const [descricao, nome] of visto) assert.equal(gestoVisto(descricao), nome, descricao);
});

const estilo = { margem_fundo_pct: 22, tamanho_px: 60 };
const deProduto = (frases: [number, string][], mais: object = {}) =>
  projecto({
    objectivo: { codigo: "produto", texto: "", por: "" }, legendas: { textos: [], estilo }, peca: { titulo: "Base nova, agora em 30 g" },
    ia: { ...projecto().ia, frases: frases.map(([inicio_ms, titulo]) => ({ bruto_id: "b", inicio_ms, titulo })) }, ...mais,
  });

test("num vídeo de produto propõem-se as frases da IA, cada uma no seu plano e sem inventar nada", () => {
  const p = deProduto([[0, "O mesmo produto."], [2500, "Um novo tamanho"], [10_000, "30g"], [12_500, "Dura 30 semanas"], [20_000, "Curta demais"]]);
  assert.deepEqual(proporPecas(p).map((x) => [x.tipo, x.texto, x.no_bruto_ms, x.de]), [["frase", "O mesmo produto", 0, "imagem"], ["frase", "Um novo tamanho", 2500, "imagem"], ["frase", "30g", 10_000, "titulo"]]);
  // Por baixo do título de abertura espera que ele saia; a que já lá está não se propõe outra vez.
  const q = deProduto([[0, "O mesmo produto"]], { motion: { abertura: { ...parado, ligado: true }, nome: parado, fecho: parado } });
  assert.equal(proporPecas(q)[0].no_bruto_ms, 2500);
  const posta = comPecas(q, [novaPeca(proporPecas(q)[0], "ia", "x")]);
  assert.deepEqual([proporPecas(posta), numeros(posta).size], [[], 0]);
  // Sai com o plano dela.
  const fim = comPecas(p, [novaPeca({ tipo: "frase", bruto_id: "b", no_bruto_ms: 3500, texto: "O mesmo" }, "davi", "y")]);
  assert.deepEqual(pecasNoVideo(fim).map((x) => [x.inicio_ms, x.fim_ms]), [[3500, 5000]]);
});

test("a frase fica onde o produto não está", () => {
  const q = { l: 1080, a: 1920 };
  const tapa = (s: { x: number; y: number }, b: { l: number; a: number }, [e, t, d, f]: number[]) => s.x < d * q.l && s.x + b.l > e * q.l && s.y < f * q.a && s.y + b.a > t * q.a;
  const bloco = { l: 400, a: 160 };
  // Ao centro, por cima dele; à esquerda até ao topo, passa para a direita; em cima, desce.
  for (const [produto, direita] of [[[0.3, 0.35, 0.7, 0.75], false], [[0, 0.05, 0.45, 0.8], true], [[0.55, 0.05, 1, 0.8], false], [[0, 0, 1, 0.4], null]] as const) {
    const s = sitioLivre(q, bloco, [...produto] as [number, number, number, number]);
    assert.ok(s.livre && !tapa(s, bloco, [...produto]), JSON.stringify([produto, s]));
    assert.ok(s.x >= 0 && s.x + bloco.l <= q.l && s.y >= 300 && s.y + bloco.a <= q.a * 0.8, "dentro da zona segura");
    if (direita !== null) assert.equal(s.direita, direita);
  }
  assert.equal(sitioLivre(q, bloco, [0.02, 0.02, 0.98, 0.98]).livre, false);
  // Num vídeo deitado com o produto ao meio, estreita-se para caber ao lado.
  const ao_lado = arrumarFrase("O mesmo produto, agora maior", { l: 1920, a: 1080 }, (s, t) => s.length * t * 0.62, [0.35, 0.1, 0.72, 0.95], 280);
  assert.ok(ao_lado.sitio.livre && ao_lado.linhas.length <= 3);
  assert.equal(arrumarFrase("Uma frase comprida demais para se ler de relance no vídeo", q, (s, t) => s.length * t * 0.62, null, 0).linhas.length, 3);
  // Um plano em que o produto enche o quadro não leva frase.
  const cheio = (foco: number[] | null) => deProduto([[0, "O mesmo produto"]], { ia: { planos: [plano("p1", 0, 6000, "x", { foco })], decisoes: [], capitulos: [], frases: [{ bruto_id: "b", inicio_ms: 0, titulo: "O mesmo produto" }] } });
  assert.deepEqual([proporPecas(cheio([0.02, 0.02, 0.96, 0.96])).length, proporPecas(cheio([0.3, 0.4, 0.4, 0.3])).length], [0, 1]);
  const x = { bruto_id: "b", no_bruto_ms: 0, duracao_ms: 3000, texto: "O mesmo produto" };
  assert.deepEqual([[0.02, 0.02, 0.96, 0.96], [0.3, 0.4, 0.4, 0.3], null].map((f) => lugarDaFrase(cheio(f), x)), ["tapa", "livre", "por_ver"]);
});

test("onde está o produto conta com o corte ao centro e com a câmara", () => {
  const x = { bruto_id: "b", no_bruto_ms: 0, duracao_ms: 3000 };
  const com = (movimento: object | null, media: object = {}) => ondeEstaOProduto(deProduto([], {
    brutos: [{ id: "b", media: { duracao_ms: 90_000, ...media } }], ia: { planos: [plano("p1", 0, 6000, "x", { foco: [0.4, 0.4, 0.2, 0.2] })], decisoes: [], capitulos: [] },
    imagem: { clips: movimento ? [{ clip_id: "1", movimento, camadas: [], luz: [] }] : [] },
  }), x);
  assert.deepEqual(com(null), [0.4, 0.4, 0.6, 0.6]);
  assert.deepEqual(com(null, { largura: 3840, altura: 2160 }), [0.18, 0.4, 0.82, 0.6], "um bruto deitado num vídeo ao alto");
  assert.deepEqual(com({ tipo: "aproximar", quanto: 1.5, foco: [0.5, 0.5] }), [0.35, 0.35, 0.65, 0.65]);
  assert.deepEqual(com({ tipo: "fixar", quanto: 1.5, foco: [0.5, 0.5], alvo: [0.6, 0.9] }), [0.45, 0.6, 0.75, 0.9], "vai até onde houver imagem");
});
