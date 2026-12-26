// O último passo do clique: a IA vê o vídeo acabado, corrige-se e só depois se diz «pronto». As respostas dela são inventadas.
import test from "node:test";
import assert from "node:assert/strict";
import type { Clip, Defeito, Projecto as P } from "../src/ecras/corte/projecto.ts";
import type { VistoNoFim } from "../src/ecras/ia/api.ts";
import { avisosDoTremor, verificacaoFinal } from "../src/ecras/ia/conferirPlanos.ts";
import { comCorreccoes, comMontagem } from "../src/ecras/ia/decisoes.ts";
import { soVer, verECorrigir, type Maos } from "../src/ecras/ia/verECorrigir.ts";
import { aceitar, corrigidos, edicaoDoVideo, juizo, mudados, porDecidir } from "../src/ecras/ia/visto.ts";
import { vazia } from "../src/ecras/imagem/doClip.ts";
import { oQueDiz } from "../src/ecras/montar/pronto.ts";

const DE_PRODUTO = { ver_no_fim: true, conferir: [], precisa: [] };
/** Cada bruto é um plano de 2 s; os que tremem ou não se mediram dizem-se por fora. */
const clip = (b: string, i: number) => ({ id: `c-${b}`, bruto_id: b, entrada_ms: 1000, saida_ms: 3000, posicao_ms: i * 2000, velocidade: 1, cor: null }) as unknown as Clip;
const firme = (bruto_id: string) => ({
  clip_id: `c-${bruto_id}`, curvas: [[], [], [], []], camadas: [], luz: [],
  estabilizar: { ligada: false, forca: 50, bruto_id, tremor: 0.05, pontos: [0, 2, 4, 6, 10].map((s) => [s * 1000, 0, 0, 0]), qualidade: "boa", por: "ia" },
});
const parado = { ligado: false, texto: "", texto_2: "", desenho: "", inicio_ms: 0, duracao_ms: 3000 };
const montado = (quais: string[], mais: object = {}) => ({
  destino: { largura: 1080, altura: 1920, fps: 25 }, brutos: ["b0", "b1", "b2", "b3", "r"].map((id) => ({ id, media: { duracao_ms: 10_000 } })),
  objectivo: { codigo: "produto", texto: "", por: "davi" },
  linha_do_tempo: { editada_a_mao: false, faixas: [{ tipo: "video", mudo: false, clips: quais.map(clip) }] },
  corte: { transcricoes: [], sugestoes: quais.map((id) => ({ id })) }, ia: { planos: [], decisoes: [] },
  motion: { abertura: parado, nome: parado, fecho: parado, pecas: [] }, legendas: { estilo: {}, blocos: [] },
  imagem: { clips: ["b0", "b1", "b2", "b3", "r"].map(firme), transicoes: [] }, ...mais,
}) as unknown as P;
let ids = 0;
const defeito = (b: string, tipo = "maos", mais: Partial<Defeito> = {}): Defeito =>
  ({ id: `d${ids++}`, tipo, aos_ms: 0, clip_id: `c-${b}`, trecho: { bruto_id: b, inicio_ms: 1000, fim_ms: 3000 }, o_que: "Mãos a segurar o frasco", estado: "", ...mais });
const resposta = (...defeitos: Defeito[]): VistoNoFim => ({ defeitos, por_ver: [], porque: null, custou: 0.05 });

/** Um editor de mentira: guarda o projecto, responde pela ordem dada e lembra-se do que se lhe pediu. */
function editor(p: P, respostas: (VistoNoFim | string)[], corrigir: Maos["corrigir"] = async (_, defeitos) => ({ projecto: null, defeitos, feito: [] })) {
  const e = { p, pedidos: [] as string[][], corrigiu: [] as Defeito[][], acabou: 0 };
  const maos: Maos = {
    ler: async () => e.p,
    gravar: async (f) => (e.p = f(e.p)),
    mudarCorte: async (_, f) => ((e.p = f(e.p)), []),
    ver: async (_, so) => {
      e.pedidos.push(so);
      const r = respostas[e.pedidos.length - 1];
      if (r === undefined) throw new Error("pediu-se à IA mais vezes do que se devia");
      if (typeof r === "string") throw new Error(r);
      return r;
    },
    corrigir: async (q, d) => (e.corrigiu.push(d), corrigir(q, d)),
    acabarOutraVez: async () => ((e.acabou += 1), { avisos: [] }),
    parou: () => false,
    dizer: () => undefined,
  };
  const juizoDe = () => juizo(e.p, DE_PRODUTO)!;
  return Object.assign(e, { maos, juizo: juizoDe, titulo: () => oQueDiz(e.p, juizoDe()).titulo });
}
/** Troca o plano deste bruto pela reserva `r`, como `corrigir` em `acabado.rs`. */
const trocar: Maos["corrigir"] = async (p, defeitos) => {
  const quais = p.linha_do_tempo.faixas[0].clips.map((c) => (defeitos.some((d) => d.clip_id === c.id) ? "r" : c.bruto_id));
  return { projecto: { ...montado(quais), ia: p.ia }, defeitos: defeitos.map((d) => ({ ...d, estado: "corrigido" })), feito: ["Troquei 1 plano"] };
};
/** O corte refaz-se das sugestões, como em `mudarCorte`. */
const comCorte = (e: ReturnType<typeof editor>) => {
  e.maos.mudarCorte = async (_, f) => {
    const q = f(e.p);
    e.p = { ...q, linha_do_tempo: montado(q.corte.sugestoes.map((s) => s.id)).linha_do_tempo };
    return [];
  };
  return e;
};

test("visto e limpo: só então se diz que está pronto, e viu-se uma vez", async () => {
  const e = editor(montado(["b0", "b1"]), [resposta()]);
  assert.equal(oQueDiz(e.p, juizo(e.p, DE_PRODUTO)).titulo, "Ninguém viu o vídeo acabado", "antes de ela ver");
  const r = await verECorrigir(true, e.maos);
  assert.deepEqual([e.titulo(), e.juizo().estado, e.pedidos, r.custou, e.acabou], ["O vídeo está pronto", "bom", [[]], 0.05, 0]);
});

test("uma mão: troca-se o plano, acaba-se outra vez, e confirma-se só esse", async () => {
  const e = comCorte(editor(montado(["b0", "b1", "b2"]), [resposta(defeito("b1")), resposta()], trocar));
  const r = await verECorrigir(true, e.maos);
  assert.deepEqual([e.titulo(), e.pedidos, e.acabou, r.feito, r.custou], ["O vídeo está pronto", [[], ["c-r"]], 1, ["Troquei 1 plano"], 0.1]);
  assert.deepEqual(corrigidos(e.p).map((d) => d.o_que), ["Mãos a segurar o frasco"], "e diz-se o que se corrigiu");
  // «Desfazer»: o plano volta, e o defeito com ele.
  const voltou = { ...e.p, linha_do_tempo: montado(["b0", "b1", "b2"]).linha_do_tempo };
  assert.equal(juizo(voltou, DE_PRODUTO)!.titulo, "Falta decidir 1 plano");
  // Desfazer é escolher aquele plano: na vez seguinte só se diz.
  const outra = editor(voltou, [resposta(defeito("b1"))], trocar);
  await verECorrigir(true, outra.maos);
  assert.deepEqual([outra.corrigiu, outra.titulo()], [[], "Falta decidir 1 plano"]);
});

test("a reserva também não presta: fica dito, e não se tenta uma terceira vez", async () => {
  const e = comCorte(editor(montado(["b0", "b1"]), [resposta(defeito("b1")), resposta(defeito("r", "desfocado", { o_que: "Desfocado" }))], trocar));
  await verECorrigir(true, e.maos);
  assert.deepEqual([e.pedidos.length, e.corrigiu.length, e.titulo()], [2, 1, "Falta decidir 1 plano"]);
  assert.deepEqual(porDecidir(e.p).map((x) => [x.d.o_que, x.aos_ms]), [["Desfocado", 2000]]);
});

test("tudo mau e nada por onde trocar: visto e mau, com cada momento", async () => {
  const e = editor(montado(["b0", "b1", "b2"]), [resposta(defeito("b0"), defeito("b1", "desfocado"), defeito("b2"), defeito("b2", "cortado"))]);
  await verECorrigir(true, e.maos);
  assert.deepEqual([e.titulo(), e.p.ia.visto?.estado, e.pedidos.length, porDecidir(e.p).map((x) => x.aos_ms)], ["Falta decidir 3 planos", "mau", 1, [0, 2000, 4000, 4000]]);
  // «Está bom assim» é do Davi: aceites todos, está pronto.
  const aceite = aceitar(e.p, porDecidir(e.p).map((x) => x.d.id));
  assert.equal(juizo(aceite, DE_PRODUTO)!.estado, "bom");
  // E da vez seguinte o que ele aceitou nem se corrige nem se volta a perguntar.
  const outra = editor(aceite, [resposta(defeito("b0"), defeito("b1", "desfocado"))], trocar);
  await verECorrigir(true, outra.maos);
  assert.deepEqual([outra.corrigiu, outra.titulo()], [[], "O vídeo está pronto"]);
});

test("um plano trancado não se troca: diz-se", async () => {
  // Quem sabe que está trancado é `corrigir_plano` (acabado.rs), que o devolve por decidir.
  const e = editor(montado(["b0", "b1"]), [resposta(defeito("b1"))]);
  const antes = e.p.linha_do_tempo;
  await verECorrigir(true, e.maos);
  assert.deepEqual([e.p.linha_do_tempo, e.titulo(), e.acabou, e.pedidos.length], [antes, "Falta decidir 1 plano", 0, 1]);
});

test("sem IA, com o limite do dia gasto ou com a resposta estragada, ninguém o viu", async () => {
  const sem = editor(montado(["b0"]), []);
  assert.equal((await verECorrigir(false, sem.maos)).custou, 0);
  assert.deepEqual([sem.titulo(), sem.juizo().porque], ["Ninguém viu o vídeo acabado", "Fez-se sem a IA"]);

  const limite = editor(montado(["b0"]), ["hoje já se gastou o limite da IA. Volta a haver amanhã."]);
  await verECorrigir(true, limite.maos);
  assert.deepEqual([limite.titulo(), limite.juizo().porque], ["Ninguém viu o vídeo acabado", "Hoje já se gastou o limite da IA. Volta a haver amanhã"]);
  assert.equal(juizo(limite.p, DE_PRODUTO, new Date(Date.now() + 2 * 86_400_000))!.porque, "Da última vez a IA não o conseguiu ver", "no dia seguinte já não é verdade");

  const estragada = editor(montado(["b0"]), [{ defeitos: [], por_ver: [], porque: "A IA respondeu a meio", custou: 0.04 }]);
  assert.equal((await verECorrigir(true, estragada.maos)).custou, 0.04, "pagou-se na mesma");
  assert.deepEqual([estragada.titulo(), estragada.pedidos.length], ["Ninguém viu o vídeo acabado", 1]);
});

test("um plano sem resposta pergunta-se uma vez mais; se a confirmação falha, não se diz pronto", async () => {
  const a_meio = { ...resposta(), por_ver: ["c-b1"], porque: "A IA não respondeu por 1 plano" };
  const boa = editor(montado(["b0", "b1"]), [a_meio, resposta()]);
  await verECorrigir(true, boa.maos);
  assert.deepEqual([boa.titulo(), boa.pedidos], ["O vídeo está pronto", [[], ["c-b1"]]]);
  const ma = editor(montado(["b0", "b1"]), [a_meio, "sem ligação"]);
  await verECorrigir(true, ma.maos);
  assert.deepEqual([ma.titulo(), ma.juizo().porque], ["Ninguém viu o vídeo acabado", "A IA não chegou a ver 1 plano. Sem ligação"]);
});

test("se o Davi mexe enquanto a IA vê, fica o que ele fez, e não se diz pronto", async () => {
  const e = editor(montado(["b0", "b1"]), [resposta(defeito("b1"))], async (p, d) => {
    e.p = { ...montado(["b1", "b0"]), ia: e.p.ia };
    return trocar(p, d);
  });
  const r = await verECorrigir(true, e.maos);
  assert.deepEqual([e.p.linha_do_tempo.faixas[0].clips.map((c) => c.bruto_id), e.acabou, r.avisos.length], [["b1", "b0"], 0, 1]);
  assert.notEqual(e.juizo().estado, "bom");
});

test("«A IA vê agora» só vê e diz: nunca muda o vídeo", async () => {
  const e = editor(montado(["b0", "b1"]), [resposta(defeito("b1"))], trocar);
  const antes = { ...e.p, ia: null };
  assert.deepEqual(await soVer(e.maos), { custou: 0.05, falhou: "" });
  assert.deepEqual([{ ...e.p, ia: null }, e.corrigiu, e.titulo()], [antes, [], "Falta decidir 1 plano"]);
});

test("o que se viu caduca quando a imagem muda, e só então", async () => {
  const e = editor(montado(["b0", "b1"]), [resposta()]);
  await verECorrigir(true, e.maos);
  const p = e.p;
  const comClip = (x: object) => ({ ...p, linha_do_tempo: { ...p.linha_do_tempo, faixas: [{ ...p.linha_do_tempo.faixas[0], clips: p.linha_do_tempo.faixas[0].clips.map((c, i) => (i === 0 ? { ...c, ...x } : c)) }] } }) as P;
  const estado = (q: P) => juizo(q, DE_PRODUTO)!.estado;
  assert.equal(estado(comClip({ saida_ms: 2800 })), "nao_visto");
  assert.equal(estado(comClip({ cor: { exposicao: 0.4 } })), "nao_visto");
  const frase = { id: "f", tipo: "frase", ligado: true, bruto_id: "b0", no_bruto_ms: 1200, texto: "Gel Cristal", por: "davi", duracao_ms: 1500 };
  const escrita = { ...p, motion: { ...p.motion, pecas: [frase] } } as unknown as P;
  assert.equal(estado(escrita), "nao_visto");
  assert.deepEqual([juizo(escrita, DE_PRODUTO)!.titulo, juizo(escrita, DE_PRODUTO)!.so], ["Falta a IA ver 1 plano que mudou", ["c-b0"]]);
  // O que é do vídeo todo, ou um projecto de antes de se guardar plano a plano: vê-se tudo.
  const semPlanos = { ...escrita, ia: { ...escrita.ia, visto: { ...escrita.ia.visto!, planos: undefined } } } as P;
  for (const q of [{ ...p, destino: { ...p.destino, altura: 1080 } } as P, semPlanos])
    assert.deepEqual([juizo(q, DE_PRODUTO)!.titulo, juizo(q, DE_PRODUTO)!.porque], ["Ninguém viu o vídeo acabado", "O vídeo mudou depois de a IA o ver"]);
  // Tirar um plano, ou trocar a ordem: a IA já viu tudo o que lá está.
  const [a, b] = p.linha_do_tempo.faixas[0].clips;
  const comClips = (clips: Clip[]) => ({ ...p, linha_do_tempo: { ...p.linha_do_tempo, faixas: [{ ...p.linha_do_tempo.faixas[0], clips }] } }) as P;
  assert.deepEqual([estado(comClips([a])), estado(comClips([{ ...b, posicao_ms: 0 }, { ...a, posicao_ms: 2000 }]))], ["bom", "bom"]);
  // Os clips refazem-se com outros números, o texto volta a desenhar-se, a música troca-se: a imagem é a mesma.
  assert.equal(estado({ ...comClip({ id: "outro" }), imagem: { ...p.imagem, clips: p.imagem.clips.map((x) => (x.clip_id === "c-b0" ? { ...x, clip_id: "outro" } : x)) } }), "bom");
  assert.equal(estado({ ...p, som: { x: 1 }, linha_do_tempo: { ...p.linha_do_tempo, faixas: [...p.linha_do_tempo.faixas, { tipo: "audio", clips: [], musica: { nome: "outra" } }] } } as unknown as P), "bom");
  assert.equal(edicaoDoVideo({ ...escrita, motion: { ...escrita.motion, pecas: [{ ...frase, imagem: "a.png", desenho: "k" }] } } as unknown as P), edicaoDoVideo(escrita));
  // Ao gravar e abrir, o que está por preencher vem escrito de outra maneira.
  assert.equal(edicaoDoVideo(comClip({ cor: undefined, camara: null, fantasma: [] })), edicaoDoVideo(p));
});

test("trocado um plano, a IA só vê esse, e não se esquece do que tinha apontado nos outros", async () => {
  const e = editor(montado(["b0", "b1", "b2"]), [resposta(defeito("b0"), defeito("b1", "desfocado")), resposta(), "Hoje já se gastou o limite"]);
  await soVer(e.maos);
  assert.equal(e.titulo(), "Falta decidir 2 planos");
  const troca = (de: string, para: string) => (e.p = { ...e.p, linha_do_tempo: { ...e.p.linha_do_tempo, faixas: [{ ...e.p.linha_do_tempo.faixas[0], clips: e.p.linha_do_tempo.faixas[0].clips.map((c) => (c.id === de ? { ...c, id: `c-${para}`, bruto_id: para } : c)) }] } });
  troca("c-b1", "r");
  assert.deepEqual([e.titulo(), porDecidir(e.p).map((x) => x.clip_id)], ["Falta decidir 1 plano", ["c-b0"]]);
  await soVer(e.maos);
  assert.deepEqual([e.pedidos[1], porDecidir(e.p).map((x) => [x.clip_id, x.d.tipo])], [["c-r"], [["c-b0", "maos"]]]);
  e.p = aceitar(e.p, porDecidir(e.p).map((x) => x.d.id));
  assert.equal(e.titulo(), "O vídeo está pronto");
  // Se falhar, o que ela já viu continua visto: volta a faltar só este.
  troca("c-b2", "b3");
  assert.deepEqual(await soVer(e.maos), { custou: null, falhou: "Hoje já se gastou o limite" });
  assert.deepEqual([e.titulo(), e.juizo().so], ["Falta a IA ver 1 plano que mudou", ["c-b3"]]);
});

test("um defeito da imagem sai quando se tapa ou se troca o que se vê, e volta se isso se desfizer", () => {
  const d = (imagem: Defeito["imagem"], tipo = "maos") => defeito("b0", tipo, { imagem });
  const com = (por_cima: object | null, x: Defeito): P => {
    const p = montado(["b0", "b1"], { ia: { planos: [], decisoes: [], visto: { estado: "mau", visto_em: "", porque: "", edicao: "", defeitos: [x] } } });
    const [a, b] = p.linha_do_tempo.faixas[0].clips;
    return { ...p, linha_do_tempo: { ...p.linha_do_tempo, faixas: [{ ...p.linha_do_tempo.faixas[0], clips: [{ ...a, por_cima } as Clip, b] }] } };
  };
  const quantos = (p: P) => porDecidir(p).length;
  const cara = d({ bruto_id: "b0", inicio_ms: 1000, fim_ms: 3000 });
  const cima = { bruto_id: "b2", inicio_ms: 4000 };
  assert.deepEqual([quantos(com(null, cara)), quantos(com(cima, cara))], [1, 0], "quem fala, tapado");
  const deCima = d({ bruto_id: "b2", inicio_ms: 4500, fim_ms: 6000 });
  assert.deepEqual([porDecidir(com(cima, deCima)).map((x) => x.aos_ms), quantos(com({ bruto_id: "b3", inicio_ms: 0 }, deCima)), quantos(com({ ...cima, inicio_ms: 9000 }, deCima)), quantos(com(null, deCima))], [[500], 0, 0, 0], "o que está por cima");
  // Sem se saber que imagem era (projectos de antes), e nas frases, vale o plano.
  assert.deepEqual([quantos(com(cima, d(undefined))), quantos(com(cima, d(undefined, "cortado")))], [1, 1]);
});

test("confirma-se só o que tem imagens novas ou outra coisa escrita", () => {
  const p = montado(["b0", "b1", "b2"]);
  const com = (f: (c: Clip, i: number) => Clip, pecas: object[] = []) => ({ ...p, motion: { ...p.motion, pecas }, linha_do_tempo: { ...p.linha_do_tempo, faixas: [{ ...p.linha_do_tempo.faixas[0], clips: p.linha_do_tempo.faixas[0].clips.map(f) }] } }) as unknown as P;
  assert.deepEqual(mudados(p, com((c, i) => (i === 0 ? { ...c, id: "n", saida_ms: 2200 } : i === 1 ? { ...c, saida_ms: 3100 } : c))), [], "encurtar, ou a música a acertar o corte");
  assert.deepEqual(mudados(p, com((c, i) => (i === 2 ? { ...c, entrada_ms: 4000, saida_ms: 6000 } : c))), ["c-b2"]);
  const frase = { id: "f", tipo: "frase", ligado: true, bruto_id: "b1", no_bruto_ms: 1200, texto: "Gel Cristal", por: "ia", duracao_ms: 1500 };
  const escrita = com((c) => c, [frase]);
  assert.deepEqual([mudados(p, escrita), mudados(escrita, p)], [["c-b1"], []], "pôr obriga a ver, tirar não");
});

test("uma frase tapada: tirada, está resolvido; voltou, volta a perguntar-se", async () => {
  const frase = { id: "f", tipo: "frase", ligado: true, bruto_id: "b0", no_bruto_ms: 1200, texto: "Gel Cristal", por: "ia", duracao_ms: 1500 };
  const com = montado(["b0"], { motion: { ...montado([]).motion, pecas: [frase] } });
  const d = defeito("b0", "frase", { o_que: "A frase tapa o produto" });
  const e = editor(com, [resposta(d)], async (p, v) => ({ projecto: { ...p, motion: { ...p.motion, pecas: [] } }, defeitos: v.map((x) => ({ ...x, estado: "corrigido" })), feito: ["Tirei 1 frase"] }));
  await verECorrigir(true, e.maos);
  assert.deepEqual([e.p.motion.pecas, e.titulo(), e.pedidos.length], [[], "O vídeo está pronto", 1]);
  assert.equal(juizo({ ...e.p, motion: com.motion }, DE_PRODUTO)!.titulo, "Falta decidir 1 plano");
});

test("um plano que não se mediu, ou que treme, não passa por firme", async () => {
  const semMedir = montado(["b0", "b1"], { imagem: { clips: [firme("b0")], transicoes: [] } });
  const e = editor(semMedir, [resposta()], trocar);
  await verECorrigir(true, e.maos);
  assert.deepEqual([porDecidir(e.p).map((x) => [x.d.tipo, x.aos_ms]), e.titulo(), e.corrigiu], [[["por_medir", 2000]], "Falta decidir 1 plano", []], "diz-se, mas não chega para trocar o plano");
  assert.deepEqual(avisosDoTremor({ aTremer: 0, porMedir: 0 }), []);
  assert.deepEqual(avisosDoTremor({ aTremer: 0, porMedir: 2 }), ["Não consegui medir se 2 planos tremem: vê-os tu"]);
  assert.deepEqual(avisosDoTremor({ aTremer: 0, porMedir: 0, erro: "o disco não responde." }), ["Não consegui medir se os planos tremem: vê-os tu. o disco não responde"]);
});

test("chumbados todos, entra o menos mau e não se diz pronto", async () => {
  const p = montado(["b0"]);
  const q = comMontagem(p, p, { sugestoes: p.corte.sugestoes, decisoes: [], menos_mau: { trecho: { bruto_id: "b0", inicio_ms: 1000, fim_ms: 3000 }, o_que: "Mãos a tirar a tampa" } })!;
  assert.deepEqual(porDecidir(q).map((x) => x.d.o_que), ["Mãos a tirar a tampa"]);
  // Mesmo que no fim ela não repare em nada, fica por decidir.
  const e = editor(q, [resposta()]);
  await verECorrigir(true, e.maos);
  assert.deepEqual([e.titulo(), e.p.ia.visto?.estado], ["Falta decidir 1 plano", "mau"]);
  // Outra montagem com planos bons: já lá não está, e volta a faltar quem o veja.
  assert.equal(juizo({ ...e.p, linha_do_tempo: montado(["b1"]).linha_do_tempo }, DE_PRODUTO)!.estado, "nao_visto");
});

test("nos vídeos que não são de produto fica tudo como estava", () => {
  const p = montado(["b0"]);
  assert.equal(juizo(p, {}), null);
  assert.equal(oQueDiz(p, null).titulo, "O vídeo está pronto");
  assert.ok(!verificacaoFinal(p, { conferir: [], precisa: [] }).some((x) => x.texto.includes("vídeo acabado")));
});

test("a verificação final lê o que a IA chumbou e se alguém viu o vídeo", async () => {
  const visto = { id: "p", bruto_id: "b0", inicio_ms: 0, fim_ms: 5000, descricao: "Frasco rosa", etiquetas: [], desfocado: [], fraco: [{ inicio_ms: 0, fim_ms: 5000 }], marcas_de_outros: [], papel: "produto", foco: null, assunto_desfocado: false, duvida: "" };
  const p = montado(["b0"], { ia: { planos: [visto], decisoes: [] } });
  const textos = (q: P) => verificacaoFinal(q, DE_PRODUTO).filter((x) => !x.ok).map((x) => x.texto);
  assert.deepEqual(textos(p), ["Ninguém viu o vídeo acabado", "«Frasco rosa»: a IA não o achou bem filmado"]);
  const e = editor(p, [resposta(defeito("b0"))]);
  await verECorrigir(true, e.maos);
  assert.deepEqual(textos(e.p), ["Falta decidir: Mãos a segurar o frasco"], "não se diz duas vezes do mesmo plano");
  const nadaMau = (q: P) => verificacaoFinal(q, DE_PRODUTO).some((x) => x.ok && x.texto.startsWith("Nada desfocado"));
  assert.ok(!nadaMau(e.p), "nem se diz por baixo que está tudo bem");
  const aceite = aceitar(e.p, e.p.ia.visto!.defeitos.map((d) => d.id));
  assert.deepEqual(textos(aceite), [], "e aceite, está respondido");
  assert.ok(!nadaMau(aceite));
});

test("as correcções só entram no vídeo que a IA viu", () => {
  const p = montado(["b0", "b1"]);
  const novo = { ...montado(["b0", "r"]), ia: p.ia };
  assert.deepEqual(comCorreccoes(p, p, novo, ["c-b1"])?.corte.sugestoes.map((s) => s.id), ["b0", "r"]);
  assert.equal(comCorreccoes(montado(["b1", "b0"]), p, novo, ["c-b1"]), null);
  assert.ok(comCorreccoes({ ...p, som: { x: 1 } } as unknown as P, p, novo, ["c-b1"]), "a música pode ter mudado");
  // Pôs a câmara parada num plano enquanto a IA via o vídeo: esse não se troca.
  const parou = (id: string) => ({ ...p, imagem: { ...p.imagem, clips: p.imagem.clips.map((x) => (x.clip_id === id ? { ...x, parada: true } : x)) } }) as P;
  assert.equal(comCorreccoes(parou("c-b1"), p, novo, ["c-b1"]), null);
  assert.ok(comCorreccoes(parou("c-b0"), p, novo, ["c-b1"]), "noutro plano, não atrapalha");
  // E o mesmo se escolheu que parte dele se vê.
  const comParte = (x: number, por: string) => ({ ...p, imagem: { ...p.imagem, clips: [{ ...vazia("c-b1"), recorte: { centro: [x, 0.5], bruto_id: "b1", por } }] } }) as P;
  assert.equal(comCorreccoes(comParte(0.8, "davi"), comParte(0.3, "ia"), novo, ["c-b1"]), null);
});

test("o recorte que abre o vídeo e o plano de onde sai não trocam os defeitos", () => {
  // O recorte mostra 1,5 s do b1, por cima do mesmo trecho do plano inteiro.
  const abre = { id: "abre-1", estado: "feita", sugestao_ids: [], ordem: [], clip_ids: ["c-abre"], abre: { clip_id: "c-abre" } };
  const com = (clips: string[], decisoes: object[]) => {
    const p = montado(clips);
    const video = p.linha_do_tempo.faixas[0];
    const recorte = { ...clip("b1", 0), id: "c-abre", saida_ms: 2500 };
    return { ...p, linha_do_tempo: { ...p.linha_do_tempo, faixas: [{ ...video, clips: [recorte, ...video.clips.map((c) => ({ ...c, posicao_ms: c.posicao_ms + 1500 }))] }] }, ia: { ...p.ia, decisoes } } as unknown as P;
  };
  const p = com(["b0", "b1", "b2"], [abre]);
  const visto = (...defeitos: Defeito[]) => ({ ...p, ia: { ...p.ia, visto: { estado: "mau", visto_em: "", porque: "", edicao: edicaoDoVideo(p), defeitos } } }) as P;
  const doPlano = defeito("b1", "maos", { trecho: { bruto_id: "b1", inicio_ms: 1000, fim_ms: 2400 } });
  const doRecorte = { ...doPlano, id: "r", clip_id: "c-abre", tipo: "desfocado" };
  assert.deepEqual(porDecidir(visto(doPlano, doRecorte)).map((x) => [x.d.tipo, x.clip_id, x.aos_ms]), [["desfocado", "c-abre", 0], ["maos", "c-b1", 3500]]);
  // Tirado o recorte, o defeito dele já não está no vídeo, nem passa para o plano inteiro.
  const sem = { ...visto({ ...doRecorte, estado: "corrigido" }), linha_do_tempo: montado(["b0", "b1", "b2"]).linha_do_tempo, ia: { ...visto({ ...doRecorte, estado: "corrigido" }).ia, decisoes: [{ ...abre, estado: "desfeita" }] } } as P;
  assert.deepEqual([porDecidir(sem).length, corrigidos(sem).length], [0, 1]);
  // Um plano novo que caiba no recorte ainda não se viu: o que se viu foi só o pormenor.
  const curto = com(["b0", "b2"], [abre]);
  const depois = { ...curto, linha_do_tempo: { ...curto.linha_do_tempo, faixas: [{ ...curto.linha_do_tempo.faixas[0], clips: [...curto.linha_do_tempo.faixas[0].clips, { ...clip("b1", 3), id: "c-novo", saida_ms: 2400 }] }] } } as P;
  assert.deepEqual(mudados(curto, depois), ["c-novo"]);
  assert.deepEqual(mudados(p, p), []);
});

test("se a IA não responde, o que ela já tinha apontado fica", async () => {
  const p = montado(["b0", "b1"]);
  const apontado = editor(p, [resposta(defeito("b0", "desfocado"), defeito("b1"))]);
  await soVer(apontado.maos);
  const faltam = (q: P) => porDecidir(q).map((x) => x.d.tipo);
  for (const falha of ["sem ligação", { defeitos: [], por_ver: [], porque: "A IA respondeu a meio", custou: 0.04 }]) {
    const e = editor(apontado.p, [falha]);
    await soVer(e.maos);
    assert.deepEqual([faltam(e.p), e.juizo().estado], [["desfocado", "maos"], "nao_visto"]);
  }
  const sem = editor(apontado.p, []);
  await verECorrigir(false, sem.maos);
  assert.deepEqual(faltam(sem.p), ["desfocado", "maos"]);
  // Só não respondeu por um: desse vale o que disse antes, até o voltar a ver.
  const a_meio = { ...resposta(), por_ver: ["c-b1"], porque: "A IA não respondeu por 1 plano" };
  const e = editor(apontado.p, [a_meio]);
  await soVer(e.maos);
  assert.deepEqual(faltam(e.p), ["maos"]);
  const viu = editor(apontado.p, [a_meio, resposta()]);
  await verECorrigir(true, viu.maos);
  assert.deepEqual([faltam(viu.p), viu.titulo()], [[], "O vídeo está pronto"]);
});

test("deu-se por corrigido e ainda lá está: não passa por aceite", async () => {
  // A reserva do segundo foi o plano que o primeiro tinha acabado de deitar fora.
  const troca: Maos["corrigir"] = async (p, d) => ({ projecto: { ...montado(["b0", "b1", "r"]), ia: p.ia }, defeitos: d.map((x) => ({ ...x, estado: "corrigido" })), feito: ["Troquei 2 planos"] });
  const e = comCorte(editor(montado(["b0", "b1", "b2"]), [resposta(defeito("b1", "desfocado"), defeito("b2")), resposta()], troca));
  await verECorrigir(true, e.maos);
  assert.deepEqual([porDecidir(e.p).map((x) => [x.d.tipo, x.d.estado]), e.titulo()], [[["desfocado", ""]], "Falta decidir 1 plano"]);
});

test("montar outra vez não faz de uma correcção da IA uma escolha do Davi", async () => {
  const p = montado(["b0", "b1"]);
  const e = comCorte(editor(p, [resposta(defeito("b1")), resposta()], trocar));
  await verECorrigir(true, e.maos);
  // A montagem nova volta a escolher o b1.
  const nova = { ...comMontagem(e.p, e.p, { sugestoes: p.corte.sugestoes, decisoes: [] })!, linha_do_tempo: p.linha_do_tempo };
  const outra = comCorte(editor(nova, [resposta(defeito("b1")), resposta()], trocar));
  await verECorrigir(true, outra.maos);
  assert.deepEqual([outra.corrigiu.length, outra.titulo()], [1, "O vídeo está pronto"]);
  // Mas se foi ele que o pôs de volta antes de montar, continua a ser escolha dele.
  const desfez = { ...e.p, linha_do_tempo: p.linha_do_tempo };
  const dele = editor(comMontagem(desfez, desfez, { sugestoes: p.corte.sugestoes, decisoes: [] })!, [resposta(defeito("b1"))], trocar);
  await verECorrigir(true, dele.maos);
  assert.deepEqual(dele.corrigiu, []);
});

test("saiu o outro do par: já não repete nada", () => {
  const com = (quais: string[]) => {
    const p = montado(quais);
    const d = defeito("b1", "repetido", { outro: { bruto_id: "b0", inicio_ms: 1000, fim_ms: 3000 } });
    return { ...p, ia: { ...p.ia, visto: { estado: "mau", visto_em: "", porque: "", edicao: "", defeitos: [d] } } } as P;
  };
  assert.deepEqual([porDecidir(com(["b0", "b1"])).length, porDecidir(com(["r", "b1"])).length], [1, 0]);
});
