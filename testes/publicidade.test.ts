// O vídeo com a luz de publicidade: o acabamento ao montar, a câmara devagar, as frases de anúncio e o cartão escuro.
import assert from "node:assert/strict";
import { test } from "node:test";
import { comClips } from "../src/ecras/corte/edicao.ts";
import { comMontagem, escolhasDoTrecho, trocar } from "../src/ecras/ia/decisoes.ts";
import { alguemExplica, camaraAteAoFim, clipQueAbre, comAbertura, comCamaraLenta, comORecorteInteiro, comProdutos, podeAbrirNaTextura, semAsDaIa, semCamaraLenta } from "../src/ecras/ia/publicidade.ts";
import { acabamentoAoMontar, ACABAMENTOS, ePublicidade } from "../src/ecras/imagem/acabamento.ts";
import { noBruto } from "../src/ecras/imagem/camadas.ts";
import { comImagem, vazia } from "../src/ecras/imagem/doClip.ts";
import { comCamaraParada } from "../src/ecras/imagem/movimento.ts";
import { tirarFundoLiso } from "../src/ecras/motion/marcaPequena.ts";
import { proporPecas } from "../src/ecras/motion/pecas.ts";
import { arrumarAnuncio, ondeEstaOProduto, tapadoPeloTitulo } from "../src/ecras/motion/sitio.ts";
import { apagado, aparencia, camadasDoMotion, ondeFicamAsPecas } from "../src/ecras/motion/tempos.ts";

type P = Parameters<typeof comCamaraLenta>[0];
const de = (id: string) => ({ ...ACABAMENTOS.find((a) => a.id === id)!.valores });
const parado = { ligado: false, texto: "", texto_2: "", inicio_ms: 0, duracao_ms: 2500, cor: null, logo_id: null, imagem: null, desenho: null };
const clip = (id: string, e: number, s: number, posicao_ms: number) => ({ id, bruto_id: "b", entrada_ms: e, saida_ms: s, posicao_ms, velocidade: 1 });
const projecto = (mais: object = {}, imagem: object = {}) => ({
  brutos: [{ id: "b", media: { duracao_ms: 90_000 } }], objectivo: { codigo: "produto", texto: "", por: "" }, destino: { largura: 1080, altura: 1920, fps: 25 }, peca: { titulo: "" },
  linha_do_tempo: { editada_a_mao: false, faixas: [{ tipo: "video", mudo: false, clips: [clip("1", 0, 2300, 0), clip("2", 10_000, 12_300, 2300), clip("3", 20_000, 22_300, 4600)] }] },
  ia: { planos: [], decisoes: [], frases: [] }, corte: { transcricoes: [], sugestoes: [] }, motion: { abertura: parado, nome: parado, fecho: parado },
  imagem: { clips: [], transicoes: [], acabamento: de("publicidade"), ...imagem }, legendas: { estilo: { margem_fundo_pct: 22, tamanho_px: 60 }, blocos: [], textos: [] }, ...mais,
}) as unknown as P;

test("fazer outra vez troca o «Discreto» da montagem de antes, e nunca o que alguém escolheu", () => {
  const com = (acabamento: object | undefined, primeira: boolean) => acabamentoAoMontar(projecto({}, { acabamento }), "publicidade", primeira);
  assert.ok(ePublicidade(com(undefined, true)) && ePublicidade(com(de("discreto"), false)));
  assert.ok(!ePublicidade(com(undefined, false)), "sem acabamento numa peça já montada: pode ter sido «Nenhum»");
  for (const a of [{ ...de("discreto"), escolhido: true }, de("marcado")]) assert.ok(!ePublicidade(com(a, false)));
});

test("a câmara anda devagar em todos os planos, à volta do produto; o que alguém escolheu fica", () => {
  const golpe = { tipo: "golpe", inicio_ms: 0, fim_ms: 300, quanto: 1.2, foco: [0.5, 0.5], curva: null, desfoque: true, porque: "", por: "davi" };
  const p = comProdutos(projecto({}, { clips: [{ ...vazia("2"), movimento: golpe }] }), [{ id: "1" }, { id: "3" }], [[0.2, 0.4, 0.4, 0.2], null]);
  const m = (q: P, id: string) => q.imagem.clips.find((x) => x.clip_id === id)?.movimento;
  const q = comCamaraLenta(p);
  assert.deepEqual(m(q, "2"), golpe);
  assert.deepEqual([m(q, "1")!.tipo, m(q, "1")!.fim_ms, m(q, "1")!.foco.map((x) => +x.toFixed(3)), m(q, "3")!.tipo, m(q, "3")!.foco], ["aproximar", 2300, [0.4, 0.5], "recuar", [0.5, 0.5]]);
  assert.deepEqual(comCamaraLenta(q), q, "outra vez, dá o mesmo");
  assert.deepEqual(["1", "3"].map((id) => m(q, id)!.curva![3]), [0.67, 1], "no último a câmara pára; nos outros não");
  assert.ok(m(q, "1")!.quanto <= 1.1, "acima disto o motor pára-a nos planos muito de perto (DEVAGAR, em realizar.rs)");
});

/** O tipo e o ponto que não anda, em três planos com o produto nestes sítios. */
const camaras = (caixas: ([number, number, number, number] | null)[], mais: object = {}) => {
  const p = projecto(mais);
  return comCamaraLenta(comProdutos(p, [{ id: "1" }, { id: "2" }, { id: "3" }], caixas)).imagem.clips.map(({ movimento: m }) => [m!.tipo, ...m!.foco.map((x) => +x.toFixed(3))]);
};

test("a câmara não corta frascos: encostado a uma borda recua, e o lado apertado não anda", () => {
  const livre: [number, number, number, number] = [0.2, 0.2, 0.6, 0.5];
  // Livre alterna; a gama, no fim, recua sempre.
  assert.deepEqual(camaras([livre, livre, livre]), [["aproximar", 0.5, 0.45], ["recuar", 0.5, 0.45], ["recuar", 0.5, 0.45]]);
  // Encostado à esquerda; quase a tocar à direita; de lado a lado e a tocar em cima.
  assert.deepEqual(camaras([[0, 0.2, 0.6, 0.5], [0.3, 0.2, 0.66, 0.5], [0, 0, 1, 0.6]]), [["recuar", 0, 0.45], ["recuar", 1, 0.45], ["recuar", 0.5, 0]]);
  // Com 1,07 a recuar para o lado livre, o que lá está continua no quadro.
  const [, foco] = camaras([[0.02, 0.2, 0.9, 0.5], livre, livre])[0] as [string, number];
  assert.ok(foco === 0 && 0.92 * 1.07 <= 1);
  // Um bruto deitado num vídeo em pé: a borda que conta é a do vídeo, a 0,342 do bruto.
  const deitado = { brutos: [{ id: "b", media: { duracao_ms: 90_000, largura: 3840, altura: 2160 } }] };
  assert.deepEqual(camaras([[0.35, 0.3, 0.2, 0.4], [0.45, 0.3, 0.1, 0.4], null], deitado), [["recuar", 0.342, 0.5], ["aproximar", 0.5, 0.5], ["recuar", 0.5, 0.5]]);
});

const abrir = { clip_id: "abre", trecho: { bruto_id: "b", inicio_ms: 10_400, fim_ms: 11_900 }, movimento: { tipo: "abrir", inicio_ms: 0, fim_ms: 1500, quanto: 2.2, foco: [0.4, 0.5] as [number, number], alvo: [0.5, 0.45] as [number, number], curva: null, desfoque: false, porque: "", por: "montagem" }, produto: [0.3, 0.4, 0.2, 0.2] as [number, number, number, number] };
const decisao = { id: "abre-1", area: "corte", titulo: "Abre na textura", viu: "", ouviu: "", fez: "", estado: "feita", trancada: false, sugestao_ids: [], clip_ids: ["abre"], ordem: [], abre: abrir } as unknown as NonNullable<Parameters<typeof comAbertura>[1]>;
/** Como a deixa a linha do tempo do Rust: o recorte à frente, e os outros planos como estavam. */
const montada = (p: P) => comClips(p, [clip("abre", 10_400, 11_900, 0), clip("1", 0, 2300, 1500), clip("2", 10_000, 12_300, 3800), clip("3", 20_000, 22_300, 6100)] as never, false);
const semAbrir = (p: P) => comClips(p, [clip("1", 0, 2300, 0), clip("2", 10_000, 12_300, 2300), clip("3", 20_000, 22_300, 4600)] as never, false);
const imagem = (p: P, id: string) => p.imagem.clips.find((x) => x.clip_id === id);

test("o recorte que abre leva a câmara e a luz dele, com o visual do plano de onde sai, e a câmara dos outros não lhe toca", () => {
  const p = projecto({}, { clips: [{ ...vazia("2"), nitidez: 30, produto: [0, 0, 1, 1] }] });
  const q = comCamaraLenta(montada(comAbertura(p, decisao)));
  assert.equal(clipQueAbre(q), "abre");
  assert.deepEqual([imagem(q, "abre")!.movimento, imagem(q, "abre")!.produto, imagem(q, "abre")!.nitidez], [abrir.movimento, abrir.produto, 30]);
  assert.deepEqual(["1", "2", "3"].map((id) => imagem(q, id)!.movimento!.tipo), ["aproximar", "recuar", "recuar"]);
  assert.deepEqual(imagem(semCamaraLenta(q), "abre")!.movimento, abrir.movimento, "o recorte não é um andar da câmara: tira-se pela escolha dele");
  // Montar outra vez troca-o, e não os acumula.
  const outra = comAbertura(q, { ...decisao, id: "abre-2" });
  assert.deepEqual(outra.ia.decisoes.map((d) => d.id), ["abre-2"]);
  assert.deepEqual(comAbertura(q, null).ia.decisoes, [], "se já não há onde abrir, não fica o antigo");
});

test("o título por cima do recorte desvia-se do produto como ele aí está, e não como está no plano de onde sai", () => {
  const q = montada(comAbertura(projecto({}, { clips: [{ ...vazia("2"), produto: [0, 0, 1, 1] }], acabamento: { grao: 0, halo: 0, profundidade: 0, cena: 100 } }), decisao));
  const abertura = { ligado: true, texto: "Colecção nova", texto_2: "", inicio_ms: 0, duracao_ms: 1400, cor: null, logo_id: null, imagem: null, desenho: null };
  assert.deepEqual(tapadoPeloTitulo({ ...q, motion: { ...q.motion, abertura } } as never), [0.28, 0.23, 0.72, 0.67]);
});

test("desfazer o recorte tira-o e voltar a pô-lo traz a mesma câmara; desfeito, trancado ou mexido à mão, não se lhe toca", () => {
  const q = montada(comAbertura(projecto(), decisao));
  const sem = semAbrir(trocar(q, "abre-1"));
  assert.deepEqual([clipQueAbre(sem), imagem(sem, "abre")], [null, undefined]);
  assert.ok(!podeAbrirNaTextura(sem) && comAbertura(sem, { ...decisao, id: "abre-2" }) === sem, "quem o desfez não o quer outra vez");
  assert.deepEqual(imagem(montada(trocar(sem, "abre-1")), "abre")!.movimento, abrir.movimento);
  assert.ok(podeAbrirNaTextura(q));
  const comEla = (mais: object) => ({ ...q, ia: { ...q.ia, decisoes: [{ ...decisao, ...mais }] } });
  assert.ok(!podeAbrirNaTextura(comEla({ trancada: true })));
  assert.ok(!podeAbrirNaTextura({ ...q, linha_do_tempo: { ...q.linha_do_tempo, editada_a_mao: true } }));
  assert.ok(!podeAbrirNaTextura(comImagem(q, "abre", comCamaraParada)));
  // A parte que se vê é a do plano de onde sai; se ele escolheu outra, a abertura já é dele.
  const recorte = (x: number, por: string) => ({ centro: [x, 0.5] as [number, number], bruto_id: "b", por });
  const comParte = (por: string) => comImagem(comImagem(q, "2", (i) => ({ ...i, recorte: recorte(0.3, "ia") })), "abre", (i) => ({ ...i, recorte: recorte(0.8, por) }));
  const outraVez = (por: string) => imagem(comAbertura(comParte(por), { ...decisao, id: "abre-2" }), "abre")!.recorte;
  assert.deepEqual([podeAbrirNaTextura(comParte("ia")), outraVez("ia")], [true, recorte(0.3, "ia")]);
  assert.deepEqual([podeAbrirNaTextura(comParte("davi")), outraVez("davi")], [false, recorte(0.8, "davi")]);
  // No ecrã, a escolha aparece no recorte, e não no plano de onde ele sai.
  const de = (id: string) => escolhasDoTrecho(q, q.linha_do_tempo.faixas[0].clips.find((c) => c.id === id)!).map((d) => d.id);
  assert.deepEqual([de("abre"), de("2")], [["abre-1"], []]);
});

test("o recorte que a IA tirou não impede de abrir noutro sítio, e o que o Davi repõe volta a ser dele", () => {
  const tirada = { ...decisao, estado: "desfeita", abre: { ...abrir, tirou_a_ia: true } };
  const p = semAbrir(projecto({ ia: { planos: [], decisoes: [tirada], frases: [] } }));
  const nova = { ...decisao, id: "abre-2", clip_ids: ["outro"], abre: { ...abrir, clip_id: "outro", trecho: { bruto_id: "b", inicio_ms: 20_000, fim_ms: 21_500 } } } as typeof decisao;
  const q = comAbertura(p, nova);
  assert.deepEqual([podeAbrirNaTextura(p), clipQueAbre(q), q.ia.decisoes.map((d) => d.id)], [true, "outro", ["abre-1", "abre-2"]], "a tirada fica escrita, para não se voltar ao mesmo sítio");
  const voltou = trocar(q, "abre-1");
  assert.deepEqual([clipQueAbre(voltou), voltou.ia.decisoes.map((d) => d.id)], ["abre", ["abre-1"]], "o vídeo só abre com um");
  assert.ok(!podeAbrirNaTextura(trocar(voltou, "abre-1")), "desfeita por ele, já não se procura outra");
});

test("fazer outra vez guarda a cor e a câmara que se deram ao recorte que abre", () => {
  const q = montada(comAbertura(projecto(), decisao));
  const cor = { exposicao: 0.3 };
  const pintado = { ...q, linha_do_tempo: { ...q.linha_do_tempo, faixas: q.linha_do_tempo.faixas.map((f) => ({ ...f, clips: f.clips.map((c) => (c.id === "abre" ? { ...c, cor } : c)) })) } } as unknown as P;
  const outra = comMontagem(pintado, pintado, { sugestoes: [], decisoes: [] })!;
  assert.equal(clipQueAbre(outra), "abre", "até se procurar outra vez");
  const de = (inicio_ms: number) => comAbertura(outra, { ...decisao, id: "abre-2", clip_ids: ["novo"], abre: { ...abrir, clip_id: "novo", trecho: { ...abrir.trecho, inicio_ms, fim_ms: inicio_ms + 1500 } } } as typeof decisao);
  // É pelo nome do clip que o Rust lhe devolve a cor (`montar_linha_do_tempo`).
  assert.deepEqual([clipQueAbre(de(10_600)), clipQueAbre(de(20_000))], ["abre", "novo"]);
  assert.deepEqual(de(10_600).ia.decisoes[0].clip_ids, ["abre"]);
  assert.equal(clipQueAbre(comMontagem({ ...pintado, imagem: { ...pintado.imagem, acabamento: null } } as unknown as P, { ...pintado, imagem: { ...pintado.imagem, acabamento: null } } as unknown as P, { sugestoes: [], decisoes: [] })!), null, "num vídeo que já não é de publicidade não fica");
});

test("o recorte apagado à mão volta inteiro, com a câmara dele", () => {
  const q = montada(comAbertura(projecto(), decisao));
  assert.equal(comORecorteInteiro(q), q);
  const volta = montada(comORecorteInteiro(semAbrir(q)));
  assert.deepEqual([imagem(volta, "abre")!.movimento, imagem(volta, "abre")!.produto], [abrir.movimento, abrir.produto]);
});

test("quando os cortes mudam, a câmara da montagem acaba com o plano; a que alguém pôs não se toca", () => {
  const golpe = { tipo: "golpe", inicio_ms: 0, fim_ms: 300, quanto: 1.2, foco: [0.5, 0.5], curva: null, desfoque: true, porque: "", por: "davi" };
  const p = comCamaraLenta(projecto({}, { clips: [{ ...vazia("2"), movimento: golpe }] }));
  const q = camaraAteAoFim(comClips(p, [clip("1", 0, 1800, 0), clip("2", 10_000, 12_600, 1800), clip("3", 19_700, 22_300, 4400)] as never, false));
  assert.deepEqual(["1", "2", "3"].map((id) => [imagem(q, id)!.movimento!.inicio_ms, imagem(q, id)!.movimento!.fim_ms]), [[0, 1800], [0, 300], [0, 2600]]);
  assert.equal(camaraAteAoFim(q), q);
});

test("a frase vai para o plano, e não para o recorte que repete um bocado dele", () => {
  const f = { bruto_id: "b", inicio_ms: 10_500, titulo: "Prisma Luz · Espelho", lido: "Prisma Luz · Espelho" };
  const p = comProdutos(montada(comAbertura(projecto({ ia: { planos: [], decisoes: [], frases: [f] } }), decisao)), [{ id: "1" }, { id: "2" }, { id: "3" }], [null, [0.05, 0.34, 0.9, 0.46], null]);
  const [x] = proporPecas(p);
  assert.equal(x.no_bruto_ms, 10_500);
  const peca = { ...parado, id: "f", tipo: "frase", por: "ia", ligado: true, bruto_id: "b", no_bruto_ms: x.no_bruto_ms, texto: x.texto, duracao_ms: 3000 };
  assert.deepEqual(ondeFicamAsPecas({ ...p, motion: { ...p.motion, pecas: [peca] } } as unknown as P, 8400).map((y) => y.inicio_ms), [4300], "aos 500 ms do plano, que começa aos 3800");
});

test("saem as transições e os movimentos da IA, menos os trancados e os do Davi", () => {
  const mov = (por: string, tipo = "aproximar") => ({ tipo, inicio_ms: 0, fim_ms: 900, quanto: 1.2, foco: [0.5, 0.5], curva: null, desfoque: true, porque: "", por });
  const d = (id: string, area: string, mais: object) => ({ id, area, estado: "feita", trancada: false, clip_ids: [], ...mais });
  const p = projecto(
    { ia: { planos: [], frases: [], decisoes: [d("a", "corte", {}), d("b", "passagem", { passagem: { clip_id: "2" } }), d("c", "passagem", { trancada: true, passagem: { clip_id: "3" } }), d("e", "movimento", { movimento: { clip_id: "1" } })] } },
    { transicoes: [{ clip_id: "2", por: "ia" }, { clip_id: "3", por: "ia" }, { clip_id: "1", por: "davi" }], clips: [{ ...vazia("1"), movimento: mov("ia") }, { ...vazia("2"), movimento: mov("davi") }, { ...vazia("3"), movimento: mov("ia", "fixar") }] },
  );
  const q = semAsDaIa(p);
  assert.deepEqual(q.imagem.transicoes.map((t) => t.clip_id), ["3", "1"]);
  assert.deepEqual(q.imagem.clips.filter((x) => x.movimento).map((x) => x.clip_id).sort(), ["2", "3"]);
  assert.deepEqual(q.ia.decisoes.map((x) => x.id), ["a", "c"]);
});

const q9 = { l: 1080, a: 1920 };
const medir = (s: string, t: number, parte: 0 | 1) => s.length * t * (parte === 0 ? 0.96 : 0.74);
test("a frase de anúncio vai para a faixa vazia: por cima do produto, por baixo, ou para lado nenhum", () => {
  const em = (o: [number, number, number, number] | null, texto = "Linha Rosa · Gel Cristal") => arrumarAnuncio(texto, q9, medir, o, 0);
  const cima = em([0.05, 0.32, 0.95, 0.8]);
  assert.deepEqual([cima.livre, cima.y, cima.linhas, cima.segunda], [true, 310, ["LINHA ROSA"], "Gel Cristal"]);
  assert.ok(cima.y + cima.a <= 0.32 * 1920);
  const baixo = em([0.05, 0.1, 0.95, 0.66]);
  assert.ok(baixo.livre && baixo.y >= 0.66 * 1920 && baixo.y + baixo.a <= 0.8 * 1920);
  assert.ok(!em([0.05, 0.1, 0.95, 0.9]).livre);
  assert.equal(em(null, "Brilho").segunda, "");
  assert.deepEqual([em(null, "A gama Linha Rosa").linhas, em(null, "A gama completa Linha Rosa").linhas], [["A GAMA LINHA ROSA"], ["A GAMA COMPLETA", "LINHA ROSA"]]);
});

test("num anúncio, o nome lido no rótulo serve e um inventado não; sem se saber onde está o produto não se põe nada", () => {
  const plano = (descricao: string) => ({ id: "p", bruto_id: "b", inicio_ms: 0, fim_ms: 3000, papel: "produto", descricao, foco: null, etiquetas: [] });
  const com = (descricao: string, titulo: string, produto: number[] | null) =>
    proporPecas(projecto({ ia: { planos: [plano(descricao)], decisoes: [], frases: [{ bruto_id: "b", inicio_ms: 100, titulo }] } }, { clips: [{ ...vazia("1"), produto }] })).map((x) => [x.texto, x.de]);
  const livre = [0.05, 0.34, 0.9, 0.46];
  assert.deepEqual(com("Frasco Linha Rosa, Gel Cristal, de perto", "Linha Rosa · Gel Cristal", livre), [["Linha Rosa · Gel Cristal", "rotulo"]]);
  assert.deepEqual(com("Frasco rosa, de perto", "Linha Rosa · Gel Cristal", livre), []);
  assert.deepEqual(com("Frasco de 30 ml, o melhor", "O melhor 30 ml", livre), [], "um número ou uma promessa não se lê: confirma-se");
  assert.deepEqual(com("Frasco Linha Rosa", "Linha Rosa", null), []);
  // O nome lido de perto serve sozinho, ou quando a frase não se prova; e não se repete noutro plano.
  const lidos = (frases: object[]) => proporPecas(projecto({ ia: { planos: [], decisoes: [], frases } }, { clips: ["1", "2", "3"].map((id) => ({ ...vazia(id), produto: livre })) })).map((x) => [x.texto, x.de, x.no_bruto_ms]);
  const f = (inicio_ms: number, titulo: string) => ({ bruto_id: "b", inicio_ms, titulo, lido: "Prisma Luz · Espelho" });
  assert.deepEqual(lidos([f(0, "Outro Nome Qualquer"), f(10_000, "Prisma Luz · Espelho"), f(20_000, "Brilho")]), [["Prisma Luz · Espelho", "rotulo", 0], ["Brilho", "imagem", 20_000]]);
  assert.deepEqual(ondeEstaOProduto(projecto({}, { clips: [{ ...vazia("1"), produto: livre }] }), { bruto_id: "b", no_bruto_ms: 0, duracao_ms: 2000 })!.map((x) => +x.toFixed(2)), [0.05, 0.34, 0.95, 0.8]);
});

test("o cartão escuro entra devagar e apaga-se; o branco continua como era", () => {
  const com = (acabamento: object) => camadasDoMotion(projecto({ motion: { abertura: parado, nome: parado, fecho: { ...parado, ligado: true, duracao_ms: 3000, imagem: "/f.png" } } }, { acabamento }), 6900)[0];
  const [escuro, branco] = [com(de("publicidade")), com(de("discreto"))];
  assert.deepEqual([aparencia(escuro, 7250)!.opacidade, aparencia(branco, 7350)!.opacidade], [0.5, 1]);
  assert.deepEqual([apagado(escuro, 9550), apagado(escuro, 9725), apagado(escuro, 9900), apagado(branco, 9900)], [0, 0.5, 1, 0]);
});

test("um logótipo com fundo liso perde-o; uma fotografia não", () => {
  const imagem = (f: (x: number, y: number) => number[]) => Uint8ClampedArray.from(Array.from({ length: 400 }, (_, i) => f(i % 20, Math.floor(i / 20))).flat());
  const dentro = (x: number, y: number) => x > 5 && x < 14 && y > 5 && y < 14;
  const rosa = imagem((x, y) => (dentro(x, y) ? [255, 255, 255, 255] : [240, 170, 200, 255]));
  assert.ok(tirarFundoLiso(rosa, 20, 20));
  assert.deepEqual([rosa[3], rosa[(10 * 20 + 10) * 4 + 3]], [0, 255]);
  assert.ok(!tirarFundoLiso(imagem((x, y) => [x * 12, y * 12, 80, 255]), 20, 20));
  assert.ok(!tirarFundoLiso(imagem(() => [240, 170, 200, 255]), 20, 20), "nada se distingue do fundo");
});

test("mudar de «Produto» para outro objectivo não deixa a luz nem a câmara do anúncio", () => {
  const anuncio = comCamaraLenta(projecto());
  const q = acabamentoAoMontar(anuncio, undefined, false);
  assert.ok(!ePublicidade(q) && q.imagem.acabamento === undefined);
  assert.ok(semCamaraLenta(q).imagem.clips.every((x) => !x.movimento));
  const dele = projecto({}, { acabamento: { ...de("publicidade"), escolhido: true } });
  assert.equal(acabamentoAoMontar(dele, undefined, false), dele, "o que alguém escolheu fica");
  const sem = projecto({}, { acabamento: undefined });
  assert.equal(semCamaraLenta(acabamentoAoMontar(sem, undefined, true)), sem, "sem nada para tirar, é o mesmo projecto");
});

test("com alguém a explicar no vídeo não se escurece à volta", () => {
  const palavras = (n: number, em = 0) => projecto({ corte: { sugestoes: [], transcricoes: [{ bruto_id: "b", palavras: Array.from({ length: n }, (_, k) => ({ texto: "sim", inicio_ms: em + k * 200, fim_ms: em + k * 200 + 150 })) }] } });
  assert.deepEqual([alguemExplica(palavras(11)), alguemExplica(palavras(4)), alguemExplica(palavras(11, 5000))], [true, false, false], "o que ficou de fora não conta");
});

test("um plano que alguém quis parado, ou que desfez, não volta a andar", () => {
  const p = comImagem(comCamaraLenta(projecto()), "2", comCamaraParada);
  const andam = (q: P) => q.imagem.clips.filter((x) => x.movimento).map((x) => x.clip_id).sort();
  assert.deepEqual(andam(comCamaraLenta(p)), ["1", "3"]);
  const desfeita = projecto({ ia: { planos: [], frases: [], decisoes: [{ id: "a", area: "movimento", estado: "desfeita", trancada: false, clip_ids: [], movimento: { clip_id: "1" } }] } });
  assert.deepEqual(andam(comCamaraLenta(desfeita)), ["2", "3"]);
});

test("uma frase comprida escrita à mão parte-se ou encolhe, e nunca sai do quadro", () => {
  for (const t of ["Um gel de construção que se lima bem e não aquece na lâmpada", "Construção com volume e brilho, mesmo em unhas curtas", "Otorrinolaringologista".repeat(2)]) {
    const x = arrumarAnuncio(t, q9, medir, null, 0);
    assert.ok(x.l <= 1080 * 0.84 + 0.01 && Math.max(...x.linhas.map((s) => medir(s, x.t[0], 0))) <= 1080 * 0.84 + 0.01, `${t}: ${JSON.stringify(x)}`);
  }
});

test("num cartão escuro curto o logótipo chega a ver-se inteiro antes de apagar", () => {
  const c = (fim_ms: number) => ({ imagem: "x", inicio_ms: 0, fim_ms, fecho: true, escuro: true });
  for (const fim of [800, 1000, 3000]) assert.ok(Array.from({ length: fim }, (_, t) => (aparencia(c(fim), t)?.opacidade ?? 0) * (1 - apagado(c(fim), t))).some((v) => v === 1), `${fim}`);
  assert.deepEqual([aparencia(c(3000), 350)!.opacidade, apagado(c(3000), 2825)], [0.5, 0.5]);
});

test("num bruto que se roda, o ponto escolhido no vídeo é o que o motor usa", () => {
  const p = projecto({ brutos: [{ id: "b", media: { duracao_ms: 9000, largura: 3840, altura: 2160, rotacao: -90 } }] });
  assert.deepEqual(noBruto(p, clip("1", 0, 2300, 0) as never, 0.25, 0.5), [0.25, 0.5]);
});
