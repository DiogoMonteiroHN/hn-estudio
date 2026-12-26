// Frente «olhos»: juntar ao projecto o que a IA viu, o custo e as notas de cada plano.
import assert from "node:assert/strict";
import { test } from "node:test";
import { comPlanos, dolares, notas, passouDoDito, porJuntar, porPagar, porVerNoProjecto } from "../src/ecras/ia/planos.ts";
import type { PlanoVisto, Projecto } from "../src/ecras/corte/projecto.ts";

const plano = (id: string, bruto_id: string, mais: Partial<PlanoVisto> = {}): PlanoVisto => ({
  id, bruto_id, inicio_ms: 0, fim_ms: 4000, descricao: id, etiquetas: [], desfocado: [], foco: null, marcas_de_outros: [],
  papel: "processo", assunto_desfocado: false, duvida: "", ...mais,
});
const projecto = (brutos: string[], planos: PlanoVisto[]) =>
  ({ brutos: brutos.map((id) => ({ id })), ia: { planos, decisoes: [] } }) as unknown as Projecto;
const estado = (bruto_id: string, planos: PlanoVisto[]) => ({ bruto_id, preparado: true, por_ver: 0, custo: 0, rever: 0, custo_de_rever: 0, gasto: 0, planos, maior_bom_ms: null });

test("os planos novos trocam os do mesmo bruto e os de brutos tirados saem", () => {
  const p = projecto(["a", "b"], [plano("a1", "a"), plano("b1", "b"), plano("z1", "tirado")]);
  const r = comPlanos(p, [estado("a", [plano("a2", "a"), plano("a3", "a")]), estado("tirado", [plano("z2", "tirado")])]);
  assert.deepEqual(r.ia.planos.map((x) => x.id), ["b1", "a2", "a3"]);
  // Um estado sem planos (por ver) não apaga o que já se sabia.
  assert.deepEqual(comPlanos(p, [estado("a", [])]).ia.planos.map((x) => x.id), ["a1", "b1"]);
});

test("só se junta o que o projecto ainda não tem", () => {
  const p = projecto(["a", "b"], [plano("a1", "a")]);
  const e = [estado("a", [plano("a1", "a")]), estado("b", [plano("b1", "b")])];
  assert.deepEqual(porJuntar(p, e).map((x) => x.bruto_id), ["b"]);
  assert.equal(porJuntar(comPlanos(p, e), e).length, 0);
  // Visto outra vez: valem os planos novos. O que se viu à antiga nunca tira o lugar a um novo.
  const outro = estado("a", [plano("a9", "a")]);
  assert.equal(porJuntar(p, [{ ...outro, antigo: false }]).length, 1);
  assert.equal(porJuntar(p, [{ ...outro, antigo: true }]).length, 0);
  assert.equal(porPagar({ ...outro, custo: 0.1, custo_de_rever: 0.2, antigo: false }).toFixed(2), "0.10");
  assert.equal(porPagar({ ...outro, custo: 0.1, custo_de_rever: 0.2, antigo: true }).toFixed(2), "0.30");
});

test("um bruto só com planos pretos ou por ver ainda não foi visto pela IA", () => {
  const p = projecto(["a", "b", "c", "d"], [plano("a1", "a"), plano("b1", "b", { papel: "descartar", etiquetas: ["preto"] }), plano("c1", "c", { papel: "" })]);
  assert.equal(porVerNoProjecto(p), 3);
});

test("dinheiro em português, e só se volta a perguntar quando a diferença conta", () => {
  assert.equal(dolares(1.254), "1,25 dólares");
  assert.equal(dolares(0.004), "menos de 1 cêntimo de dólar");
  assert.equal(passouDoDito(0.4, 0.45), false);
  assert.equal(passouDoDito(0.02, 0.05), false);
  assert.equal(passouDoDito(0.4, 0.7), true);
});

test("as notas dizem o que há a rever em cada plano", () => {
  assert.deepEqual(notas(plano("x", "a")), []);
  const n = notas(plano("x", "a", { assunto_desfocado: true, desfocado: [{ inicio_ms: 0, fim_ms: 1200 }], marcas_de_outros: ["Gelish"], duvida: "Não se vê a cor" }));
  assert.deepEqual(n.map((x) => x.tipo), ["aviso", "aviso", "pergunta", "info"]);
  assert.equal(n[1].texto, "1,2 s desfocados ou tremidos");
  assert.equal(notas(plano("x", "a", { desfocado: [{ inicio_ms: 0, fim_ms: 4000 }] }))[0].texto, "Desfocado ou tremido");
  assert.equal(notas(plano("x", "a", { preparacao: [{ inicio_ms: 0, fim_ms: 1500 }] }))[0].texto, "1,5 s ainda a preparar a filmagem");
  assert.deepEqual(notas(plano("x", "a", { fraco: [{ inicio_ms: 0, fim_ms: 2000 }] })), [{ tipo: "info", texto: "2,0 s fracos: só entram à falta de melhor" }]);
});

// ── As escolhas ──
import { comMalFilmado, comMontagem, escolhasDoTrecho, responder, semEstesCortes, trancar, trocar } from "../src/ecras/ia/decisoes.ts";
import { fatiaDe, HISTORICO_VAZIO, andarNoHistorico, registar } from "../src/ecras/corte/edicao.ts";

const corte = (id: string, tipo: string, estado: string, inicio_ms = 0, fim_ms = 1000) => ({ id, tipo, estado, bruto_id: "a", inicio_ms, fim_ms, motivo: "" });
const decisao = (id: string, sugestao_ids: string[], mais = {}) => ({
  id, area: "corte", titulo: id, viu: "", ouviu: "", fez: "", estado: "feita", trancada: false, clip_ids: [], sugestao_ids, ordem: [], ...mais,
});
const montada = () =>
  ({
    brutos: [{ id: "a" }],
    linha_do_tempo: { editada_a_mao: false, faixas: [{ id: "v1", tipo: "video", nome: "", clips: [], mudo: false }] },
    legendas: { textos: [], blocos: [] },
    corte: { transcricoes: [], sugestoes: [corte("p1", "pausa", "aceite"), corte("g1", "pausa", "recusada", 5000, 8000), corte("x1", "plano", "aceite", 9000, 9500), corte("q1", "plano", "pendente")] },
    ia: { planos: [], decisoes: [decisao("pausas", ["p1"]), decisao("guardei", ["g1"]), decisao("tirei", ["x1"]), decisao("pergunta", ["q1"], { estado: "pergunta" })] },
  }) as unknown as Projecto;
const estadosDe = (p: Projecto) => Object.fromEntries(p.corte.sugestoes.map((s) => [s.id, s.estado]));
const escolha = (p: Projecto, id: string) => p.ia.decisoes.find((d) => d.id === id)!;

test("desfazer troca só os cortes dessa escolha, nos dois sentidos", () => {
  const p = trocar(trocar(montada(), "tirei"), "guardei");
  assert.deepEqual(estadosDe(p), { p1: "aceite", g1: "aceite", x1: "recusada", q1: "pendente" });
  assert.equal(escolha(p, "tirei").estado, "desfeita");
  assert.deepEqual(trocar(trocar(montada(), "tirei"), "tirei"), montada());
  assert.equal(trocar(trancar(montada(), "tirei"), "tirei").ia.decisoes[2].trancada, false);
  // Uma pergunta não se desfaz: responde-se.
  assert.deepEqual(trocar(montada(), "pergunta"), montada());
});

test("responder a uma pergunta decide o corte e tranca", () => {
  const sim = responder(montada(), "pergunta", true);
  assert.equal(estadosDe(sim).q1, "aceite");
  assert.deepEqual([escolha(sim, "pergunta").estado, escolha(sim, "pergunta").trancada], ["feita", true]);
  assert.equal(estadosDe(responder(montada(), "pergunta", false)).q1, "recusada");
  assert.deepEqual(responder(sim, "pergunta", false), sim, "já respondida");
});

test("um corte decidido à mão deixa de ser da IA", () => {
  const ia = semEstesCortes(montada().ia, ["p1"]);
  assert.deepEqual(ia.decisoes.map((d) => d.id), ["guardei", "tirei", "pergunta"]);
  const so = { planos: [], decisoes: [decisao("ordem", [], { ordem: [{}] }), decisao("duas", ["a", "b"])] } as never;
  assert.deepEqual(semEstesCortes(so, ["a"]).decisoes.map((d) => [d.id, d.sugestao_ids]), [["ordem", []], ["duas", ["b"]]]);
});

test("a montagem que chega tarde não passa por cima do que se decidiu entretanto", () => {
  const base = montada();
  const r = { sugestoes: [], decisoes: [] };
  assert.equal(comMontagem(montada(), base, r)?.corte.sugestoes.length, 0);
  assert.equal(comMontagem(trocar(montada(), "tirei"), base, r), null);
});

test("o que se viu de perto e não presta fica escrito no plano, sem repetir nem sair dele", () => {
  const p = [plano("x", "a", { inicio_ms: 0, fim_ms: 6000, fraco: [{ inicio_ms: 0, fim_ms: 1000 }], melhor_ms: [500, 4000] }), plano("y", "a", { inicio_ms: 6000, fim_ms: 9000 }), plano("z", "b", { inicio_ms: 0, fim_ms: 6000 })];
  const q = comMalFilmado(p as never, [{ bruto_id: "a", inicio_ms: 800, fim_ms: 3000 }, { bruto_id: "a", inicio_ms: 5000, fim_ms: 7000 }]);
  assert.deepEqual(q[0].fraco, [{ inicio_ms: 0, fim_ms: 3000 }, { inicio_ms: 5000, fim_ms: 6000 }]);
  assert.deepEqual(q[0].melhor_ms, [500, 4000]);
  assert.deepEqual(q[1].fraco, [{ inicio_ms: 6000, fim_ms: 7000 }]);
  assert.equal(q[2], p[2]);
  assert.deepEqual(comMalFilmado(p as never, [{ bruto_id: "a", inicio_ms: 0, fim_ms: 800 }])[0].melhor_ms, [4000]);
  assert.equal(p[0].fraco?.length, 1, "não mexe no que recebe");
});

test("o desfazer geral repõe as escolhas e os cortes que vieram com elas", () => {
  const antes = { ...montada(), ia: { planos: [], decisoes: [] }, corte: { transcricoes: [], sugestoes: [corte("p1", "pausa", "pendente"), corte("g1", "pausa", "pendente", 5000, 8000)] } } as unknown as Projecto;
  const depois = montada();
  const h = registar(HISTORICO_VAZIO, { nome: "Montar com a IA", antes: fatiaDe(antes), depois: fatiaDe(depois) });
  const v = andarNoHistorico(depois, h, "desfazer")!;
  assert.deepEqual(estadosDe(v.p), { p1: "pendente", g1: "pendente" });
  assert.equal(v.p.ia.decisoes.length, 0);
  const r = andarNoHistorico(v.p, v.h, "refazer")!;
  assert.deepEqual(estadosDe(r.p), estadosDe(depois));
  assert.equal(r.p.ia.decisoes.length, 4);
});

test("o porquê de um plano são as escolhas que lhe tocam", () => {
  const ids = (entrada_ms: number, saida_ms: number) => escolhasDoTrecho(montada(), { bruto_id: "a", entrada_ms, saida_ms }).map((d) => d.id);
  assert.deepEqual(ids(1000, 4000), ["pausas"]);
  assert.deepEqual(ids(8500, 9000), ["tirei"]);
  assert.deepEqual(ids(2000, 4000), []);
});

// ── Pedidos por palavras ──
import { comPedido, pedidoSimples } from "../src/ecras/ia/decisoes.ts";

test("só os pedidos sem dúvida nenhuma se fazem sem a IA", () => {
  assert.equal(pedidoSimples("Tira este plano"), "tirar");
  assert.equal(pedidoSimples(" apaga  esse plano! "), "tirar");
  assert.equal(pedidoSimples("Volta atrás."), "desfazer");
  for (const [t, x] of [["Tira a música", "sem_musica"], ["Outra música", "outra_musica"], ["muda de música", "outra_musica"], ["Tira as legendas do vídeo", "sem_legendas"], ["Põe as legendas", "com_legendas"], ["Muda a capa", "capa"]]) assert.equal(pedidoSimples(t), x, t);
  for (const t of ["tira a música do princípio", "outra música mais calma", "tira as legendas do último plano", "põe legendas maiores", "tira este plano e o a seguir", "não tira este plano", "tira o plano do frasco", "mais curto", "desfaz a ordem", ""]) assert.equal(pedidoSimples(t), null, t);
});

test("um pedido que chega tarde não passa por cima do que se mudou", () => {
  const p = { ...montada(), som: { limpar: "nao" } } as unknown as Projecto;
  const novo = { ...trocar(p, "tirei"), som: { limpar: "muito" } } as unknown as Projecto;
  const r = comPedido(p, p, novo)!;
  assert.equal(r.som.limpar, "muito");
  assert.equal(estadosDe(r).x1, "recusada");
  assert.equal(comPedido(trancar(p, "tirei"), p, novo), null);
});

// ── Objectivos ──
import { readFileSync } from "node:fs";
import { capitulosNoVideo, faltaDizer, objectivoProposto, proporPeloQueSeVe, proporPeloTitulo, type Ficha } from "../src/ecras/ia/objectivos.ts";

const FICHAS = JSON.parse(readFileSync(new URL("../src-tauri/src/ia/objectivos.json", import.meta.url), "utf8")) as Ficha[];
const ficha = (c: string) => FICHAS.find((f) => f.codigo === c)!;

test("o objectivo propõe-se pelo título, e sem pistas não se inventa", () => {
  const de = (t: string) => proporPeloTitulo(FICHAS, t);
  assert.equal(de("Promoção do curso de gel: inscrições abertas"), "promocao");
  assert.equal(de("Curso: aplicação de gel passo a passo"), "aula");
  assert.equal(de("Flor em gel, passo a passo"), "tecnica");
  assert.equal(de("POV: quando a cliente chega atrasada"), "humor");
  assert.equal(de("Novo horário da loja"), "aviso");
  assert.equal(de("Bastidores da feira"), "evento");
  assert.equal(de("Testemunho de uma aluna"), "testemunho");
  assert.equal(de("3 erros com a lima"), "falar");
  assert.equal(de("Kit novo de cores"), "produto");
  assert.equal(de("Promoção de Natal: verniz gel"), "produto");
  assert.equal(de("Natal"), null);
  assert.equal(de("Gelado na praia"), null, "«gel» só como palavra inteira");
});

test("sem pista no título, vale o que ocupa mais tempo nas imagens", () => {
  const x = (...v: [string, number][]) => proporPeloQueSeVe(v.map(([papel, s], i) => plano(`${i}`, "a", { papel, inicio_ms: 0, fim_ms: s * 1000 })));
  assert.equal(x(["fala", 60], ["quadro", 30]), "aula");
  assert.equal(x(["publico", 20], ["espaco", 20], ["fala", 10]), "evento");
  assert.equal(x(["processo", 30], ["fala", 20]), "tecnica");
  assert.equal(x(["fala", 40], ["produto", 10]), "falar");
  assert.equal(x(["descartar", 40]), null);
  assert.equal(x(["", 40]), null, "por ver");
});

test("«Gel Cristal» com frascos nas imagens é um produto, e não uma técnica", () => {
  const p = (titulo: string, ...v: [string, number][]) =>
    ({ ...montada(), peca: { titulo }, objectivo: { codigo: "", texto: "", por: "" }, corte: { transcricoes: [], sugestoes: [] }, ia: { planos: v.map(([papel, s], i) => plano(`${i}`, "a", { papel, inicio_ms: 0, fim_ms: s * 1000 })), decisoes: [] } }) as unknown as Projecto;
  const de = (x: Projecto) => objectivoProposto(FICHAS, x)?.codigo ?? null;
  assert.equal(de(p("Gel Cristal", ["produto", 40], ["processo", 10])), "produto");
  assert.equal(de(p("Gel Cristal", ["produto", 20], ["processo", 20])), "produto", "a meias, pergunta-se primeiro pelo produto");
  assert.equal(de(p("Gel Cristal", ["processo", 40], ["produto", 10])), "tecnica");
  assert.equal(de(p("Gel Cristal")), "tecnica", "por ver, só há o título");
  assert.equal(de(p("Tutorial: Gel Cristal", ["produto", 40])), "tecnica", "o título diz mesmo que é uma técnica");
  assert.equal(de(p("Aula de gel", ["produto", 40])), "aula");
});

test("a proposta nunca passa por cima do Davi nem de um vídeo já começado", () => {
  const p = { ...montada(), peca: { titulo: "Aula de gel" }, objectivo: { codigo: "", texto: "", por: "" }, corte: { transcricoes: [], sugestoes: [] }, ia: { planos: [], decisoes: [] } } as unknown as Projecto;
  assert.deepEqual(objectivoProposto(FICHAS, p), { codigo: "aula", texto: "", por: "ia" });
  assert.equal(objectivoProposto(FICHAS, { ...p, objectivo: { codigo: "aula", texto: "", por: "ia" } }), null, "já lá está");
  assert.equal(objectivoProposto(FICHAS, { ...p, objectivo: { codigo: "humor", texto: "", por: "davi" } }), null);
  assert.equal(objectivoProposto(FICHAS, { ...montada(), peca: p.peca, objectivo: p.objectivo } as unknown as Projecto), null, "já há escolhas feitas");
});

test("o que a IA percebeu vale mais do que o título, a não ser que tenha dúvidas", () => {
  const p = (titulo: string, percebido?: { objectivo: string; certeza: string }, por = "") =>
    ({ ...montada(), peca: { titulo }, objectivo: { codigo: por && "humor", texto: "", por }, corte: { transcricoes: [], sugestoes: [] }, ia: { planos: [], decisoes: [], percebido } }) as unknown as Projecto;
  const de = (...x: Parameters<typeof p>) => objectivoProposto(FICHAS, p(...x))?.codigo ?? null;
  assert.equal(de("Kit novo de cores", { objectivo: "evento", certeza: "media" }), "evento");
  assert.equal(de("Kit novo de cores", { objectivo: "evento", certeza: "baixa" }), "produto", "com dúvidas, vale o título");
  assert.equal(de("story 2", { objectivo: "evento", certeza: "baixa" }), "evento", "mais vale isto do que nada");
  assert.equal(de("Kit novo de cores", { objectivo: "outro", certeza: "alta" }), "produto");
  assert.equal(de("story 2", { objectivo: "nao_existe", certeza: "alta" }), null);
  assert.equal(de("Kit novo de cores", { objectivo: "evento", certeza: "alta" }, "davi"), null, "o que o Davi escolheu não muda");
});

test("numa promoção, avisa do que não se ouve nem se lê, e só conta o que ficou no vídeo", () => {
  const palavras = "olá a formação é dia vinte de março na academia inscreve-te no link".split(" ").map((texto, i) => ({ texto, inicio_ms: i * 500, fim_ms: i * 500 + 400 }));
  const p = (saida_ms: number, motion = {}) =>
    ({ motion, linha_do_tempo: { faixas: [{ tipo: "video", clips: [{ id: "c", bruto_id: "a", entrada_ms: 0, saida_ms, posicao_ms: 0, velocidade: 1 }] }] }, corte: { sugestoes: [], transcricoes: [{ bruto_id: "a", motor: "", palavras }] }, ia: { planos: [], decisoes: [] } }) as unknown as Projecto;
  assert.deepEqual(faltaDizer(p(60_000), ficha("promocao")), []);
  assert.deepEqual(faltaDizer(p(4400), ficha("promocao")), ["o local", "a forma de inscrição"]);
  assert.deepEqual(faltaDizer(p(4400, { fecho: { ligado: true, texto: "Rua das Flores", texto_2: "Inscrições no site" } }), ficha("promocao")), []);
  assert.deepEqual(faltaDizer(p(4400), ficha("aula")), []);
  // O mesmo vídeo confere-se de maneira diferente.
  const textos = (c: string) => verificacaoFinal(p(4400), ficha(c)).map((x) => x.texto);
  assert.ok(textos("promocao").includes("Não encontrei o local, dito ou escrito no vídeo"));
  assert.ok(!textos("testemunho").some((x) => x.includes("verniz")) && textos("testemunho").some((x) => x.includes("mesmo sentido")));
});

test("os capítulos seguem o vídeo montado e o primeiro é no zero", () => {
  const clip = (entrada_ms: number, saida_ms: number, posicao_ms: number) => ({ id: `${entrada_ms}`, bruto_id: "a", entrada_ms, saida_ms, posicao_ms, velocidade: 1 });
  const cap = (inicio_ms: number, titulo: string) => ({ bruto_id: "a", inicio_ms, titulo });
  const p = { linha_do_tempo: { faixas: [{ tipo: "video", clips: [clip(1000, 60_000, 0), clip(90_000, 120_000, 59_000)] }] }, ia: { capitulos: [cap(100_000, "Lima"), cap(1200, "Material"), cap(75_000, "Saiu")] } } as unknown as Projecto;
  assert.deepEqual(capitulosNoVideo(p), [{ aos_ms: 0, titulo: "Material" }, { aos_ms: 69_000, titulo: "Lima" }]);
});

// ── Conferir ──
import { conferirLista, podeDesmontar, verificacaoFinal } from "../src/ecras/ia/conferirPlanos.ts";
import type { ListaDePlanos } from "../src/ecras/claquete/tipos.ts";

const take = (numero: number, bruto: string | null, gravado_em: number | null = 1) => ({ numero, bruto, gravado_em });
const lista = (...planos: ReturnType<typeof take>[][]) =>
  ({ peca_id: "p", peca_titulo: "Flor", cenas: [{ numero: 1, titulo: "Cena", planos: planos.map((takes, i) => ({ numero: i + 1, descricao: `plano ${i + 1}`, takes })) }] }) as unknown as ListaDePlanos;
const medido = (maior_bom_ms: number) => ({ ...estado("x", []), maior_bom_ms });

test("só se desmonta quando cada plano tem um take que se aproveita", () => {
  const m = { bom: medido(5000), mau: medido(300), partido: "não abre" };
  const ver = (l: ListaDePlanos) => conferirLista(l, m).map((x) => x.estado);
  assert.deepEqual(ver(lista([], [take(1, null)], [take(1, "novo")], [take(1, "bom"), take(2, "mau")], [take(1, "mau")], [take(1, "partido")])),
    ["falta", "por_importar", "por_ver", "bom", "mau", "mau"]);
  // Um take mau e outro por medir ainda não é um plano perdido.
  assert.deepEqual(ver(lista([take(1, "mau"), take(2, "novo")])), ["por_ver"]);
  const diz = (l: ListaDePlanos) => podeDesmontar(conferirLista(l, m));
  assert.equal(diz(lista([take(1, "bom")])).sim, true);
  assert.equal(diz(lista([take(1, "bom")], [])).titulo, "Ainda não desmontes: falta 1 plano");
  assert.equal(diz(lista([take(1, "bom")], [take(1, "mau")])).titulo, "Ainda não desmontes: 1 plano não se aproveita");
  assert.equal(diz(lista([take(1, "novo")])).sim, false);
});

test("a verificação final aponta o sítio no vídeo e nunca dá a cor por certa", () => {
  const clip = (bruto_id: string, entrada_ms: number, saida_ms: number, posicao_ms: number) => ({ id: bruto_id + entrada_ms, bruto_id, entrada_ms, saida_ms, posicao_ms, velocidade: 1 });
  const p = {
    linha_do_tempo: { faixas: [{ tipo: "video", clips: [clip("a", 10_000, 12_000, 0), clip("a", 0, 3000, 2000), clip("c", 0, 1000, 5000)] }] },
    corte: { sugestoes: [], transcricoes: [{ bruto_id: "a", motor: "ElevenLabs Scribe v1", silencios_ms: [[9000, 10_200]], palavras: [{ texto: "flor", inicio_ms: 2800, fim_ms: 3200 }, { texto: "eu", inicio_ms: 9700, fim_ms: 10_400 }, { texto: "fim", inicio_ms: 12_020, fim_ms: 12_300 }] }] },
    ia: { decisoes: [], planos: [plano("Pétala", "a", { inicio_ms: 0, fim_ms: 5000, desfocado: [{ inicio_ms: 1000, fim_ms: 2000 }, { inicio_ms: 4000, fim_ms: 5000 }] }), plano("Mão", "a", { inicio_ms: 9000, fim_ms: 13_000, marcas_de_outros: ["Gelish"] })] },
  } as unknown as Projecto;
  const maus = verificacaoFinal(p, ficha("tecnica")).filter((x) => !x.ok).map((x) => [x.texto, x.aos_ms]);
  assert.deepEqual(maus, [
    ["Ninguém viu o vídeo acabado", undefined],
    ["A IA não viu 1 dos vídeos usados: confirma tu o foco e as marcas", undefined],
    ["«Pétala»: 1,0 s desfocados ou tremidos", 3000],
    ["Lê-se «Gelish»", 0],
    ["Um corte apanha a palavra «flor» a meio", 5000],
    ["Os passos estão todos e pela ordem certa?", undefined],
    ["A cor do verniz é igual à verdadeira? Compara com o frasco", undefined],
  ]);
  const mexe = { ...p, ia: { decisoes: [], planos: [plano("Frasco", "a", { inicio_ms: 9000, fim_ms: 13_000, preparacao: [{ inicio_ms: 9000, fim_ms: 11_000 }] })] } } as unknown as Projecto;
  assert.ok(verificacaoFinal(mexe, ficha("tecnica")).some((x) => !x.ok && x.texto === "«Frasco»: ainda se vê a preparar a filmagem" && x.aos_ms === 0));
  assert.deepEqual(verificacaoFinal({ ...p, linha_do_tempo: { faixas: [] } } as unknown as Projecto, ficha("tecnica")), []);
});

// ── Lote ──
import { correrFila, PARADO } from "../src/ecras/ia/fila.ts";

test("uma peça que falha não pára as outras, e parar deixa as que faltam por fazer", async () => {
  const feitas: string[] = [];
  const diz: string[] = [];
  let parar = false;
  const fazer = async (x: string) => {
    if (x === "partida") throw new Error("não abre");
    if (x === "texto") throw "sem rede";
    if (x === "a meio") {
      parar = true;
      throw new Error(PARADO);
    }
    feitas.push(x);
  };
  await correrFila(["a", "partida", "b", "texto", "c", "a meio", "d"], fazer, () => parar, (x, r) => diz.push(`${x}: ${r.estado}${"nota" in r ? ` (${r.nota})` : ""}`));
  assert.deepEqual(feitas, ["a", "b", "c"]);
  assert.deepEqual(diz, ["partida: falhou (não abre)", "texto: falhou (sem rede)", "a meio: parada", "d: parada"]);
});

// ── Procurar ──
import { comPlanoNoVideo, jaNoProjecto, trechoBom } from "../src/ecras/ia/juntar.ts";

test("do plano achado usa-se o maior trecho nítido", () => {
  const x = (desfocado: [number, number][]) => trechoBom({ inicio_ms: 1000, fim_ms: 9000, desfocado: desfocado.map(([inicio_ms, fim_ms]) => ({ inicio_ms, fim_ms })) });
  assert.deepEqual(x([]), { inicio_ms: 1000, fim_ms: 9000 });
  assert.deepEqual(x([[8000, 9000], [1000, 2500]]), { inicio_ms: 2500, fim_ms: 8000 });
  assert.deepEqual(trechoBom({ inicio_ms: 0, fim_ms: 9000, desfocado: [{ inicio_ms: 3000, fim_ms: 4000 }], preparacao: [{ inicio_ms: 0, fim_ms: 3000 }] }), { inicio_ms: 4000, fim_ms: 9000 });
  assert.deepEqual(x([[1000, 8900]]), { inicio_ms: 1000, fim_ms: 9000 }, "sem nada nítido, vai inteiro");
  const comFraco = (fraco: [number, number]) => trechoBom({ inicio_ms: 0, fim_ms: 6000, desfocado: [{ inicio_ms: 0, fim_ms: 1000 }], fraco: [{ inicio_ms: fraco[0], fim_ms: fraco[1] }] });
  assert.deepEqual(comFraco([1000, 3000]), { inicio_ms: 3000, fim_ms: 6000 });
  assert.deepEqual(comFraco([1000, 5800]), { inicio_ms: 1000, fim_ms: 6000 }, "sem o fraco não sobrava um plano");
});

test("o plano achado entra a seguir ao do cursor, e desfaz-se", () => {
  const p = montada() as unknown as Projecto;
  p.linha_do_tempo.faixas[0].clips = ["c1", "c2"].map((id, i) => ({ id, bruto_id: "a", entrada_ms: i * 2000, saida_ms: i * 2000 + 1000, posicao_ms: i * 1000, velocidade: 1 }));
  const q = comPlanoNoVideo(p, "a", { inicio_ms: 5000, fim_ms: 8000 }, "c1", "novo");
  assert.deepEqual(q.linha_do_tempo.faixas[0].clips.map((c) => [c.id, c.posicao_ms]), [["c1", 0], ["novo", 1000], ["c2", 4000]]);
  assert.equal(q.linha_do_tempo.editada_a_mao, true);
  const h = registar(HISTORICO_VAZIO, { nome: "x", antes: fatiaDe(p), depois: fatiaDe(q) });
  assert.deepEqual(andarNoHistorico(q, h, "desfazer")?.p.linha_do_tempo.faixas[0].clips.map((c) => c.id), ["c1", "c2"]);
  assert.equal(comPlanoNoVideo(p, "a", { inicio_ms: 0, fim_ms: 1 }, null, "z").linha_do_tempo.faixas[0].clips[2].id, "z", "sem cursor, no fim");
  assert.equal(comPlanoNoVideo(p, "outro", { inicio_ms: 0, fim_ms: 1 }, null, "z"), p, "o bruto já não está na peça");
  const vazio = montada() as unknown as Projecto;
  assert.equal(comPlanoNoVideo(vazio, "a", { inicio_ms: 0, fim_ms: 1 }, null, "z"), vazio);
});

test("reconhece o bruto que já está na peça, mesmo noutro sítio", () => {
  const b = (id: string, caminho: string, tamanho_bytes = 5) => ({ id, nome: "C1.MP4", original: { caminho, tamanho_bytes }, media: { duracao_ms: 9 } });
  const p = { brutos: [b("x", "D:/C1.MP4")] } as unknown as Projecto;
  const acha = (y: unknown) => jaNoProjecto(p, y as never)?.id;
  assert.equal(acha(b("k", "D:/C1.MP4")), "x");
  assert.equal(acha(b("k", "D:/C1.MP4", 7)), undefined, "o cartão foi formatado: é outro C1");
  assert.equal(acha(b("k", "E:/C1.MP4")), "x");
  assert.equal(acha(b("k", "E:/C1.MP4", 6)), undefined);
});

// ── Versões ──
import { aindaServem, baseDasPropostas, jaLaEsta, trazer, usar } from "../src/ecras/ia/propostas.ts";

test("usar uma versão troca a montagem toda e desfaz-se; com outro material já não serve", () => {
  const t = (inicio_ms: number, fim_ms: number) => ({ bruto_id: "a", inicio_ms, fim_ms });
  const clip = (id: string, entrada_ms: number, saida_ms: number, posicao_ms: number) => ({ id, bruto_id: "a", entrada_ms, saida_ms, posicao_ms, velocidade: 1 });
  let p = { ...montada(), objectivo: { codigo: "tecnica", texto: "", por: "davi" } } as unknown as Projecto;
  p.linha_do_tempo = { ...p.linha_do_tempo, editada_a_mao: true, faixas: [{ ...p.linha_do_tempo.faixas[0], clips: [clip("c1", 0, 2000, 0), clip("c2", 6000, 8000, 2000)] }] };
  const v = { id: "v", nome: "Rápida", ideia: "", duracao_ms: 1, fala_fora: [], capitulos: [], sugestoes: [corte("n1", "plano", "aceite")], decisoes: [decisao("n", ["n1"])], clips: [t(0, 2000), t(3000, 5000), t(6000, 8000)] };
  p = { ...p, ia: { ...p.ia, propostas: [v] as never, propostas_base: baseDasPropostas(p), em_uso: "" } };
  const q = usar(p, "v");
  assert.deepEqual([q.corte.sugestoes.map((s) => s.id), q.ia.em_uso, q.linha_do_tempo.editada_a_mao], [["n1"], "v", false]);
  const h = registar(HISTORICO_VAZIO, { nome: "x", antes: fatiaDe(p), depois: fatiaDe(q) });
  const volta = andarNoHistorico(q, h, "desfazer")!.p;
  assert.deepEqual([volta.ia.em_uso, volta.ia.decisoes.length, volta.linha_do_tempo.editada_a_mao], ["", p.ia.decisoes.length, true]);
  const outro = { ...p, brutos: [...p.brutos, { id: "z" }] } as unknown as Projecto;
  assert.equal(aindaServem(outro), false);
  assert.equal(usar(outro, "v"), outro);

  // Trazer só o plano que falta: entra entre os que já lá estão.
  assert.deepEqual([0, 1, 2].map((n) => jaLaEsta(p, "v", n)), [true, false, true]);
  assert.deepEqual(trazer(p, "v", 1, "novo").linha_do_tempo.faixas[0].clips.map((c) => c.id), ["c1", "novo", "c2"]);
  assert.equal(trazer(p, "v", 0, "novo"), p);
  const semPrimeiro = { ...p, linha_do_tempo: { ...p.linha_do_tempo, faixas: [{ ...p.linha_do_tempo.faixas[0], clips: [clip("c2", 6000, 8000, 0)] }] } } as Projecto;
  assert.deepEqual(trazer(semPrimeiro, "v", 0, "novo").linha_do_tempo.faixas[0].clips.map((c) => c.id), ["novo", "c2"]);
});

test("uma pergunta respondida já não parece por responder", () => {
  const p = montada() as unknown as Projecto;
  const com = (titulo: string) => ({ ...p, ia: { ...p.ia, decisoes: p.ia.decisoes.map((d) => (d.id === "pergunta" ? { ...d, titulo } : d)) } }) as Projecto;
  const diz = (titulo: string, tirar: boolean) => responder(com(titulo), "pergunta", tirar).ia.decisoes.find((d) => d.id === "pergunta")!.titulo;
  assert.equal(diz("Lê-se «Gelish» em 2 planos. Tiro do vídeo?", true), "Tirei: lê-se «Gelish» em 2 planos");
  assert.equal(diz("Tiro este plano desfocado?", false), "Deixei ficar («Tiro este plano desfocado?»)");
});

// ── Entre os planos ──
import { clipDaEscolha, comEscolhas, comoEsta, porFalta, semFalta, trocarNoPlano, trocarPassagem } from "../src/ecras/ia/passagens.ts";

function comPassagens(): Projecto {
  const p = montada() as unknown as Projecto;
  const clip = (id: string, entrada_ms: number, posicao_ms: number) => ({ id, bruto_id: "a", entrada_ms, saida_ms: entrada_ms + 2000, posicao_ms, velocidade: 1 });
  const passagem = { clip_id: "c2", codigo: "foco", duracao_ms: 900, por: "ia" };
  const nova = (id: string, mais: object) => ({ ...decisao(id, []), ...mais });
  return {
    ...p, sons: [], gravacoes: [],
    imagem: { clips: [], transicoes: [passagem] },
    linha_do_tempo: { ...p.linha_do_tempo, faixas: [{ ...p.linha_do_tempo.faixas[0], clips: [clip("c1", 0, 0), clip("c2", 6000, 2000)] }] },
    ia: { ...p.ia, decisoes: [
      nova("passagem", { area: "passagem", passagem }),
      nova("falta", { area: "falta", estado: "proposta", falta: { clip_id: "c2", que: "filmado", trecho: { bruto_id: "a", inicio_ms: 3000, fim_ms: 5000 }, texto: "" } }),
    ] },
  } as unknown as Projecto;
}
const ver = (p: Projecto, id: string) => comoEsta(p, p.ia.decisoes.find((d) => d.id === id)!);

test("uma transição da IA desfaz-se, volta, e percebe-se quando o Davi lhe mexeu", () => {
  const p = comPassagens();
  const q = trocarPassagem(p, "passagem");
  assert.deepEqual([ver(p, "passagem"), ver(q, "passagem"), q.imagem.transicoes.length], ["feita", "desfeita", 0]);
  assert.deepEqual(trocarPassagem(q, "passagem").imagem.transicoes, p.imagem.transicoes);
  const mudada = { ...p, imagem: { ...p.imagem, transicoes: [{ ...p.imagem.transicoes[0], codigo: "luz", por: "davi" }] } } as Projecto;
  assert.equal(ver(mudada, "passagem"), "mudada");
  assert.equal(trocarPassagem(mudada, "passagem").imagem.transicoes[0].codigo, "foco");
  assert.equal(ver({ ...p, imagem: { ...p.imagem, transicoes: [] } } as Projecto, "passagem"), "tirada");
  const h = registar(HISTORICO_VAZIO, { nome: "x", antes: fatiaDe(p), depois: fatiaDe(q) });
  assert.equal(ver(andarNoHistorico(q, h, "desfazer")!.p, "passagem"), "feita");
});

test("o plano que faltava entra no sítio certo, e só se o Davi quiser", () => {
  const p = comPassagens();
  const q = porFalta(p, "falta", "novo");
  assert.deepEqual(q.linha_do_tempo.faixas[0].clips.map((c) => [c.id, c.posicao_ms]), [["c1", 0], ["novo", 2000], ["c2", 4000]]);
  assert.equal(q.ia.decisoes.find((d) => d.id === "falta")!.estado, "feita");
  assert.equal(semFalta(p, "falta").ia.decisoes.find((d) => d.id === "falta")!.estado, "desfeita");
  // O plano de que falava saiu do vídeo: já não há onde.
  const sem = { ...p, linha_do_tempo: { ...p.linha_do_tempo, faixas: [{ ...p.linha_do_tempo.faixas[0], clips: [] }] } } as Projecto;
  assert.equal(clipDaEscolha(sem, p.ia.decisoes[1]), undefined);
  assert.equal(porFalta(sem, "falta", "novo"), sem);
});

test("o que a IA escolheu não passa por cima do que o Davi fez entretanto", () => {
  const p = comPassagens();
  const novo = trocarPassagem(p, "passagem");
  assert.equal(comEscolhas({ ...p, revisao: 9 } as Projecto, p, novo)?.imagem.transicoes.length, 0);
  assert.equal(comEscolhas(semFalta(p, "falta"), p, novo), null);
});

test("um gravador só de som nunca fica por ver", () => {
  const p = projecto(["a", "g"], []);
  (p.brutos[1] as unknown as { media: object }).media = { largura: null, altura: null, codec_video: null, audio: {} };
  assert.equal(porVerNoProjecto(p), 1);
});

test("um movimento da IA desfaz-se e volta sem mexer na cor do plano", () => {
  const movimento = { tipo: "aproximar", inicio_ms: 0, fim_ms: 2000, quanto: 1.14, foco: [0.5, 0.5], porque: "x", por: "ia" };
  const base = comPassagens();
  const p = {
    ...base, imagem: { ...base.imagem, clips: [{ clip_id: "c1", curvas: [[], [], [], []], camadas: [], luz: [], nitidez: 20, cantos: 0, grao: 0, movimento }] },
    ia: { ...base.ia, decisoes: [{ ...decisao("m", []), area: "movimento", movimento: { clip_id: "c1", movimento } }] },
  } as unknown as Projecto;
  const q = trocarNoPlano(p, "m");
  assert.deepEqual([ver(p, "m"), ver(q, "m"), q.imagem.clips[0].movimento, q.imagem.clips[0].nitidez], ["feita", "desfeita", null, 20]);
  assert.deepEqual(trocarNoPlano(q, "m").imagem.clips[0].movimento, movimento);
});

test("uma mudança de tempo da IA desfaz-se e volta", () => {
  const velocidade = { inicio_ms: 0, fim_ms: 1000, quanto: 0.5, porque: "x", por: "ia" };
  const base = comPassagens();
  const p = {
    ...base, imagem: { ...base.imagem, clips: [{ clip_id: "c1", curvas: [[], [], [], []], camadas: [], luz: [], nitidez: 0, cantos: 0, grao: 0, velocidade }] },
    ia: { ...base.ia, decisoes: [{ ...decisao("v", []), area: "velocidade", velocidade: { clip_id: "c1", velocidade } }] },
  } as unknown as Projecto;
  const q = trocarNoPlano(p, "v");
  assert.deepEqual([ver(p, "v"), ver(q, "v"), q.imagem.clips.length], ["feita", "desfeita", 0]);
  assert.deepEqual(trocarNoPlano(q, "v").imagem.clips[0].velocidade, velocidade);
});
