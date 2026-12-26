// O som próprio de um vídeo de publicidade e a música a entrar com a gama: as contas do ecrã, e o clique inteiro com um motor a fingir.
// Junta-se com o esbuild (vem com o vite).
import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const pasta = mkdtempSync(join(tmpdir(), "hn-som-proprio-"));
let x: any;
before(async () => {
  const src = (f: string) => JSON.stringify(fileURLToPath(new URL(`../src/ecras/${f}`, import.meta.url)));
  const contents = `export * from ${src("ia/acabarOVideo.ts")}; export * from ${src("ritmo/momentos.ts")}; export * from ${src("ritmo/contar.ts")}; export { edicaoDe } from ${src("corte/edicaoDoProjecto.ts")};
    export { quantoDesce, quantoSobe, volumeEm } from ${src("corte/musicaNoVisor.ts")}; export { semOrigem } from ${src("corte/musicaDaPeca.ts")};`;
  await build({ stdin: { contents, resolveDir: fileURLToPath(new URL("..", import.meta.url)) }, bundle: true, format: "esm", platform: "node", jsx: "automatic", define: { "import.meta.env": "{}" }, outfile: join(pasta, "x.mjs"), banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' }, loader: { ".png": "dataurl", ".svg": "dataurl", ".woff2": "dataurl", ".wasm": "dataurl" }, logLevel: "error" });
  x = await import(pathToFileURL(join(pasta, "x.mjs")).href);
});
after(() => rmSync(pasta, { recursive: true, force: true }));

// ── Um motor a fingir: guarda o projecto e responde como o Rust. ──
let disco: any;
let pedidos: string[] = [];
let responde: Record<string, (a: any) => unknown> = {};
(globalThis as any).window = Object.assign((globalThis as any).window ?? {}, {
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
  dispatchEvent: () => true,
  __TAURI_INTERNALS__: {
    invoke: async (cmd: string, a: any) => {
      pedidos.push(cmd);
      const f = responde[cmd];
      if (!f) throw new Error(`sem resposta para ${cmd}`);
      return f(a);
    },
  },
});

const parado = { ligado: false, texto: "", texto_2: "", inicio_ms: 0, duracao_ms: 2500, cor: null, logo_id: null, imagem: null, desenho: null };
const musica = { caminho: "m.mp3", nome: "Música de teste", duracao_ms: 60_000, volume_db: -10, baixar_db: 8, entrada_ms: 1000, saida_ms: 1500, inicio_no_ficheiro_ms: 0 };
const contagem = { ficheiro: "m.mp3", bpm: 120, batidas_ms: [100, 600, 1100], fortes_ms: [100], compassos: [{ ms: 100, db: -14 }], pausas_ms: [[8000, 9000]], entradas: [{ ms: 9100, forca: 12 }], remate: { ms: 53_100, cauda_ms: 1500 } };
const ritmo = { ...contagem, manda: "misto", encaixar: true, acertos: [], receita_id: null, origem: null, licenca: null, visual: {} };
const clip = (id: string, bruto_id: string, dura: number, posicao_ms: number) => ({ id, bruto_id, entrada_ms: 0, saida_ms: dura, posicao_ms, velocidade: 1 });
const projecto = (mais: any = {}, comMusica = true): any => ({
  id: "p", revisao: 1, gravado_em: "", peca: { titulo: "Linha Rosa · Gel Cristal", marca: null }, objectivo: { codigo: "produto", texto: "", por: "davi" },
  destino: { largura: 1080, altura: 1920, fps: 25 }, brutos: ["a", "b"].map((id) => ({ id, caminho: `${id}.mp4`, media: { duracao_ms: 20_000, audio: null } })),
  linha_do_tempo: { editada_a_mao: false, faixas: [{ id: "v1", tipo: "video", mudo: false, clips: [clip("1", "a", 6000, 0), clip("2", "b", 4000, 6000)] }, ...(comMusica ? [{ id: "m1", tipo: "audio", mudo: false, clips: [], musica: { ...musica } }] : [])] },
  ia: { planos: [], decisoes: [], frases: [], capitulos: [] }, corte: { transcricoes: [], sugestoes: [], definicoes: {} }, camadas: [], pontos: [], sons: [], gravacoes: [],
  motion: { abertura: parado, nome: parado, fecho: { ...parado, ligado: true, duracao_ms: 3000 }, pecas: [], marca: null }, imagem: { clips: [], transicoes: [], acabamento: { cena: 1 } },
  legendas: { blocos: [], textos: [], estilo: {} }, som: { voz: {}, musica: {}, voz_db: 0, limpar: "nao", realcar: false, ambiente: false }, ritmo, ...mais,
});
const comeco = { inicio_ms: 3100, entrada_ms: 1000, saida_ms: 1500, cai_em: "gama", ms: 6000 };
const remate = { ms: 53_100, cauda_ms: 1500 };
const onde = { luz: { ms: 0, porque: null }, gama: { ms: 6000, porque: null }, logotipo: { ms: 10_000, porque: null }, fecho_da_musica: { ms: 10_000, porque: null } };
beforeEach(() => {
  pedidos = [];
  responde = {
    projecto_abrir: () => structuredClone(disco),
    projecto_gravar: ({ projecto }) => (disco = structuredClone({ ...projecto, revisao: projecto.revisao + 1 })),
    imagem_produto: () => [null, null],
    ia_recortar: () => [],
    ia_saltos: () => ({ planos: [], cortes: 0 }),
    imagem_igualar_sozinho: () => [],
    ritmo_contar: () => ({ ...contagem, versao: 1, onda: [0, 1] }),
    ritmo_encaixar: ({ projecto: p }) => ({ clips: p.linha_do_tempo.faixas[0].clips, acertos: [], pedidos: 2, na_batida: 2, ficaram: [] }),
    ritmo_entrada: () => ({ comeco, encaixe: null, porque: null }),
    ritmo_momentos: () => onde,
  };
});
let n = 0;
/** Cada vídeo com o seu ficheiro: o «Desfazer» é por projecto. */
async function clique(p: any) {
  const id = p.id === "p" ? `p${n++}` : p.id;
  disco = { ...p, id };
  const r = await x.acabarOVideo({ id, caminho: `${id}.hnestudio`, comIa: false, primeira: false });
  return { ...r, p: disco, edicao: x.edicaoDe(`${id}.hnestudio`, id) };
}
const daMusica = (p: any) => p.linha_do_tempo.faixas.find((f: any) => f.musica)?.musica;

test("no clique, a música passa a entrar com a gama e o vídeo ganha os sons próprios, cada coisa com o seu «Desfazer»", async () => {
  const { p, feito, avisos, edicao } = await clique(projecto());
  assert.equal(daMusica(p).inicio_no_ficheiro_ms, 3100);
  assert.equal(p.ritmo.inicio_por, "montagem");
  assert.deepEqual(p.som.momentos, x.TODOS);
  assert.ok(feito.includes("A gama entra quando a música entra com força"), feito.join(" | "));
  assert.ok(feito.includes("Som próprio na luz a acender, na gama a entrar e no logótipo") && feito.includes("A música acaba no logótipo"), feito.join(" | "));
  assert.ok(!avisos.some((a: string) => /música|som|sons/i.test(a)), avisos.join(" | "));
  assert.equal(await edicao.andar("desfazer"), "Sons próprios e fecho da música");
  assert.ok(!disco.som.momentos, "desfeito, volta a não haver sons próprios");
  assert.equal(await edicao.andar("desfazer"), "A gama entra com a música");
  assert.deepEqual([daMusica(disco).inicio_no_ficheiro_ms, disco.ritmo.inicio_por ?? null], [0, null]);
});

test("os cortes que se acertam à música nova vão no mesmo passo, e o «Desfazer» repõe-nos com ela", async () => {
  responde.ritmo_entrada = ({ projecto: p }) => {
    const [a, b] = p.linha_do_tempo.faixas[0].clips;
    return { comeco, porque: null, encaixe: { clips: [{ ...a, saida_ms: 6020 }, { ...b, posicao_ms: 6020 }], acertos: [{ clip_id: "1", antes: [0, 6000], depois: [0, 6020] }], pedidos: 2, na_batida: 2, ficaram: [] } };
  };
  const fins = (p: any) => p.linha_do_tempo.faixas[0].clips.map((c: any) => c.saida_ms);
  const { p, edicao } = await clique(projecto());
  assert.deepEqual([fins(p), p.ritmo.acertos.length, p.linha_do_tempo.editada_a_mao], [[6020, 4000], 1, false]);
  await edicao.andar("desfazer");
  await edicao.andar("desfazer");
  assert.deepEqual([fins(disco), disco.ritmo.acertos, daMusica(disco).inicio_no_ficheiro_ms], [[6000, 4000], [], 0]);
});

test("o que o Davi desligou fica desligado quando se faz o vídeo outra vez", async () => {
  const momentos = { ...{ luz: { ligado: false, volume_db: 0 }, gama: { ligado: true, volume_db: -6 }, logotipo: { ligado: false, volume_db: 0 } }, fecho_da_musica: false };
  const { p, feito } = await clique(projecto({ som: { ...projecto().som, momentos } }));
  assert.deepEqual(p.som.momentos, momentos);
  assert.ok(feito.includes("Som próprio na gama a entrar") && !feito.includes("A música acaba no logótipo"), feito.join(" | "));
});

test("um som que não se vai ouvir não se diz que se pôs", async () => {
  responde.ritmo_momentos = () => ({ ...onde, gama: { ms: null, porque: "há voz nesse momento" }, fecho_da_musica: { ms: null, porque: "a música acaba antes do cartão" } });
  const { feito } = await clique(projecto());
  assert.ok(feito.includes("Som próprio na luz a acender e no logótipo") && !feito.includes("A música acaba no logótipo"), feito.join(" | "));
});

test("um vídeo de produto sem música avisa; com ela em mudo, não", async () => {
  const falta = "O vídeo não tem música: escolhe uma em «Estilo e música»";
  assert.ok((await clique(projecto({}, false))).avisos.includes(falta));
  assert.ok(!pedidos.includes("ritmo_entrada"));
  const emMudo = projecto();
  emMudo.linha_do_tempo.faixas[1].mudo = true;
  assert.ok(!(await clique(emMudo)).avisos.includes(falta));
});

test("um vídeo sem a luz de publicidade fica como estava", async () => {
  const { p, avisos } = await clique(projecto({ objectivo: { codigo: "falar", texto: "", por: "davi" }, imagem: { clips: [], transicoes: [] } }, false));
  assert.ok(!p.som.momentos && !pedidos.some((c) => c.startsWith("ritmo_")), pedidos.join(" "));
  // Ninguém fala e não há música: isso diz-se em qualquer objectivo, e mais nada sobre ela.
  assert.deepEqual(avisos.filter((a: string) => a.includes("música")), ["O vídeo não tem música: escolhe uma em «Estilo e música»"]);
  assert.equal(x.comMomentosNovos(p), p);
});

test("cada plano enquadra-se antes do resto, e os cortes a meio da fala disfarçam-se: um passo do «Desfazer» para cada", async () => {
  const recorte = { centro: [0.25, 0.5], bruto_id: "a", por: "ia" };
  const perto = { tipo: "fixar", inicio_ms: 0, fim_ms: 4000, quanto: 1.12, foco: [0.3, 0.3], curva: null, desfoque: false, porque: "", por: "montagem" };
  responde.ia_recortar = () => [{ clip_id: "1", recorte }];
  responde.ia_saltos = ({ projecto: p }) => {
    assert.deepEqual(p.imagem.clips.find((i: any) => i.clip_id === "1").recorte, recorte, "os saltos já se escolhem na parte que se vê");
    return { planos: [{ clip_id: "2", movimento: perto }], cortes: 1 };
  };
  const { p, feito, avisos, edicao } = await clique(projecto({ objectivo: { codigo: "falar", texto: "", por: "davi" }, imagem: { clips: [], transicoes: [] } }, false));
  assert.deepEqual(p.imagem.clips.map((i: any) => [i.clip_id, i.recorte ?? null, i.movimento]), [["1", recorte, null], ["2", null, perto]]);
  assert.ok(feito.includes("Enquadrei 1 plano pelo que interessa") && feito.includes("Disfarcei 1 corte a meio da fala"), feito.join(" | "));
  assert.ok(!avisos.some((a: string) => /enquadr|cortes/i.test(a)), avisos.join(" | "));
  const passos = [];
  for (let k = 0; k < 9; k++) passos.push(await edicao.andar("desfazer"));
  assert.ok(passos.indexOf("Disfarçar os cortes a meio da fala") < passos.indexOf("Enquadrar cada plano") && passos.includes("Disfarçar os cortes a meio da fala"), passos.join(" | "));
  assert.deepEqual(disco.imagem.clips, []);
});

test("com a luz de publicidade enquadra-se antes da textura e do produto, e não se mexe nos cortes da fala", async () => {
  await clique(projecto());
  assert.ok(pedidos.includes("ia_recortar") && pedidos.indexOf("ia_recortar") < pedidos.indexOf("imagem_abertura") && pedidos.indexOf("ia_recortar") < pedidos.indexOf("imagem_produto"), pedidos.join(" "));
  assert.ok(!pedidos.includes("ia_saltos"));
});

test("uma música por contar conta-se no clique, e os cortes vão às batidas antes do resto", async () => {
  const { p } = await clique(projecto({ ritmo: { ...ritmo, ficheiro: null, bpm: null, batidas_ms: [], fortes_ms: [], compassos: [], pausas_ms: [], entradas: [], encaixar: false } }));
  assert.deepEqual([p.ritmo.ficheiro, p.ritmo.encaixar, p.ritmo.entradas, "onda" in p.ritmo, "versao" in p.ritmo], ["m.mp3", true, contagem.entradas, false, false]);
  assert.ok(pedidos.indexOf("ritmo_encaixar") < pedidos.indexOf("ritmo_entrada") && pedidos.includes("ritmo_encaixar"));
});

test("num projecto contado antes de haver entradas juntam-se só elas: as batidas que o Davi acertou ficam", async () => {
  const { compassos: _, pausas_ms: __, entradas: ___, remate: ____, ...antigo } = ritmo;
  const { p } = await clique(projecto({ ritmo: { ...antigo, bpm: 60, batidas_ms: [600, 1600], fortes_ms: [600] } }));
  assert.deepEqual([p.ritmo.bpm, p.ritmo.batidas_ms, p.ritmo.fortes_ms, p.ritmo.entradas], [60, [600, 1600], [600], contagem.entradas]);
});

test("se a conta falhar, o vídeo fica feito e diz-se", async () => {
  responde.ritmo_entrada = () => { throw new Error("o ficheiro não abre."); };
  const { p, avisos } = await clique(projecto());
  assert.ok(avisos.includes("A música ficou a começar onde estava: o ficheiro não abre"), avisos.join(" | "));
  assert.deepEqual([daMusica(p).inicio_no_ficheiro_ms, p.som.momentos], [0, x.TODOS]);
});

test("ligar um som num vídeo que não os tinha não liga os outros", () => {
  const p = x.comMomentos(projecto(), { gama: { ligado: true, volume_db: 0 } });
  assert.deepEqual([p.som.momentos.gama.ligado, p.som.momentos.luz.ligado, p.som.momentos.logotipo.ligado, p.som.momentos.fecho_da_musica], [true, false, false, false]);
});

test("outra música não herda quem escolheu o começo da anterior", () => {
  assert.equal(x.semOrigem(projecto({ ritmo: { ...ritmo, inicio_por: "davi" } })).ritmo.inicio_por, null);
});

test("onde ninguém fala durante uns segundos a música sobe devagar, e já está em baixo antes da palavra seguinte", () => {
  // Os mesmos números do teste do motor (`sobe_onde_ninguem_fala`, em corte/musica.rs).
  const sobe = [[-600, 3800], [8100, 12_400]] as [number, number][];
  assert.deepEqual([0, 2000, 3600, 3800, 5000, 8100, 8400, 8700, 12_000].map((t) => x.quantoSobe(sobe, t)), [1, 1, 0.5, 0, 0, 0, 0.5, 1, 1]);
  assert.deepEqual([0, 3400, 3600, 3800, 6000, 8100, 8400, 8700].map((t) => x.quantoDesce([[4000, 8100]], t)), [0, 0, 0.5, 1, 1, 1, 0.5, 0], "em baixo antes da palavra, e só sobe depois da última");
  const v = { ganho_db: -18, fala: [[4000, 8000]], baixar_db: 12, sobe, subir_db: 8, acaba: null };
  const db = (t: number, w: any = v) => Math.round(20 * Math.log10(x.volumeEm({ ...musica, entrada_ms: 0, saida_ms: 0 }, w, t, 12_000)));
  assert.deepEqual([db(2000), db(6000), db(10_000), db(10_000, { ...v, subir_db: 0 })], [-10, -30, -10, -18]);
});

test("no visor a música acaba onde a exportação a acaba, e o som volta a pedir-se quando isso muda", () => {
  const v = { ganho_db: 0, fala: [], baixar_db: 0, sobe: [], subir_db: 0, acaba: [10_120, 10_400] as [number, number] };
  const em = (t: number, w: any = v) => Math.round(x.volumeEm(musica, w, t, 13_000) * 100) / 100;
  assert.deepEqual([em(10_000), em(10_119), em(10_260), em(10_400), em(12_000)], [1, 1, 0.5, 0, 0]);
  assert.deepEqual([em(11_000, { ...v, acaba: null }), em(12_250, { ...v, acaba: undefined })], [1, 0.5], "sem fecho, a saída suave de sempre");
  const p = x.comMomentosNovos(projecto());
  const fecho = (m: object) => x.chaveDosMomentos({ ...p, motion: { ...p.motion, fecho: { ...p.motion.fecho, ...m } } });
  assert.ok(fecho({}) !== fecho({ duracao_ms: 2000 }) && fecho({}) !== fecho({ ligado: false }));
  const semSons = (m: object) => x.chaveDosMomentos({ ...projecto(), motion: { ...p.motion, fecho: { ...p.motion.fecho, ...m } } });
  assert.deepEqual([semSons({ ligado: false }), semSons({ ligado: true, duracao_ms: 2000 })], ["", "2000"], "sem sons próprios, só conta o cartão: a música toca até ao fim dele");
});

/** A música tem de entrar no instante em que entra o último plano (entrada aos 9100 do ficheiro), como em `ritmo/entrada.rs`. */
const comAGama = ({ projecto: p }: any) => {
  const ultimo = p.linha_do_tempo.faixas[0].clips.at(-1);
  return { comeco: { inicio_ms: 9100 - ultimo.posicao_ms, entrada_ms: 1000, cai_em: "gama", ms: ultimo.posicao_ms }, encaixe: null, porque: null };
};
/** Onde entra a gama, e onde a música bate no vídeo. */
const bate = (p: any) => [p.linha_do_tempo.faixas[0].clips.at(-1).posicao_ms, 9100 - daMusica(p).inicio_no_ficheiro_ms];
const comClipsNovos = (clips: any[], editada = true) => (p: any) => ({ ...p, linha_do_tempo: { ...p.linha_do_tempo, editada_a_mao: editada, faixas: p.linha_do_tempo.faixas.map((f: any) => (f.tipo === "video" ? { ...f, clips } : f)) } });
const camara = (clip_id: string, fim_ms: number) => ({ clip_id, nitidez: 0, cantos: 0, grao: 0, curvas: [[], [], [], []], camadas: [], luz: [], movimento: { tipo: "aproximar", inicio_ms: 0, fim_ms, quanto: 1.07, foco: [0.5, 0.5], curva: null, desfoque: false, porque: "", por: "montagem" } });

test("mudou-se um corte: a música volta a entrar com a gama no mesmo passo, seja por onde for", async () => {
  responde.ritmo_entrada = comAGama;
  const curtos = [clip("1", "a", 4800, 0), clip("2", "b", 4000, 4800)];
  const fazer: Record<string, (e: any) => Promise<unknown>> = {
    "na linha do tempo": (e) => e.editar("Aparar", comClipsNovos(curtos)),
    "a pedido, num vídeo editado à mão": async (e) => {
      responde.corte_acertar = ({ projecto: p }) => ({ clips: p.linha_do_tempo.faixas[0].clips, avisos: [] });
      await e.mudarCorte("Pedir mudanças", comClipsNovos(curtos));
    },
    "a desligar as batidas": (e) => {
      responde.ritmo_encaixar = () => ({ clips: curtos, acertos: [], pedidos: 0, na_batida: 0, ficaram: [] });
      return e.encaixar("Cortar nas batidas", false, (p: any) => ({ ...p, ritmo: { ...p.ritmo, encaixar: false } }));
    },
    "por uma receita": (e) => e.transformar("Receita", async (p: any) => comClipsNovos(curtos, false)(p)),
    "a montar do zero": (e) => {
      responde.corte_montar = () => ({ faixas: [{ tipo: "video", clips: curtos }] });
      responde.ritmo_acabar = ({ projecto: p }) => p;
      return e.voltarAoAutomatico();
    },
  };
  for (const [nome, f] of Object.entries(fazer)) {
    const { p, edicao } = await clique(projecto({ ritmo: { ...ritmo, visual: { cor: null, imagem: null } } }));
    assert.deepEqual(bate(p), [6000, 6000], nome);
    await f(edicao);
    assert.deepEqual(bate(disco), [4800, 4800], nome);
    if (!disco.linha_do_tempo.editada_a_mao) assert.equal(disco.imagem.clips.find((i: any) => i.clip_id === "1").movimento.fim_ms, 4800, `${nome}: a câmara acaba com o plano`);
    assert.ok(await edicao.andar("desfazer"), nome);
    assert.deepEqual(bate(disco), [6000, 6000], `${nome}: um «Desfazer» repõe as duas coisas`);
  }
});

test("o começo que o Davi escolheu não anda com os cortes", async () => {
  responde.ritmo_entrada = comAGama;
  const curtos = comClipsNovos([clip("1", "a", 4800, 0), clip("2", "b", 4000, 4800)]);
  for (const mais of [{ ritmo: { ...ritmo, inicio_por: "davi" }, som: { ...projecto().som, momentos: x.TODOS } }, { imagem: { clips: [], transicoes: [] }, ritmo: { ...ritmo, inicio_por: "davi" } }]) {
    disco = { ...projecto(mais), id: `p${n++}` };
    const e = x.edicaoDe(`${disco.id}.hnestudio`, disco.id);
    await e.editar("Aparar", curtos);
    assert.deepEqual([daMusica(disco).inicio_no_ficheiro_ms, pedidos.includes("ritmo_entrada")], [0, false]);
  }
});

/** Um vídeo que não é um anúncio: o último golpe da música cai no fim dele. */
const semLuz = (mais: any = {}) => projecto({ objectivo: { codigo: "falar", texto: "", por: "davi" }, imagem: { clips: [], transicoes: [] }, ...mais });
const comOFim = ({ projecto: p }: any) => {
  const fim = p.linha_do_tempo.faixas[0].clips.reduce((t: number, c: any) => t + c.saida_ms - c.entrada_ms, 0) + (p.motion.fecho.ligado ? 0 : -1500);
  return fim > 20_000
    ? { comeco: { inicio_ms: 0, entrada_ms: 1000, saida_ms: 2000, cai_em: "principio", ms: 0 }, encaixe: null, porque: "o final da música não chega ao fim do vídeo" }
    : { comeco: { inicio_ms: remate.ms - fim, entrada_ms: 1000, saida_ms: 1100, cai_em: "fim", ms: fim }, encaixe: null, porque: null };
};

test("fora dos anúncios, a música acaba com o vídeo; um corte ou o cartão que se tire levam-na atrás, e «Desfazer» repõe tudo", async () => {
  responde.ritmo_entrada = comOFim;
  const { p, feito, edicao } = await clique(semLuz());
  const comeca = () => [daMusica(disco).inicio_no_ficheiro_ms, daMusica(disco).saida_ms, disco.ritmo.inicio_por];
  assert.deepEqual([comeca(), p.som.momentos], [[43_100, 1100, "montagem"], undefined]);
  assert.ok(feito.includes("A música dá o último golpe no fim do vídeo"), feito.join(" | "));
  await edicao.editar("Aparar", comClipsNovos([clip("1", "a", 4800, 0), clip("2", "b", 4000, 4800)]));
  assert.deepEqual(comeca(), [44_300, 1100, "montagem"]);
  await edicao.editar("Sem cartão", (q: any) => ({ ...q, motion: { ...q.motion, fecho: { ...q.motion.fecho, ligado: false } } }));
  assert.deepEqual(comeca(), [45_800, 1100, "montagem"]);
  // Comprido de mais para o que a música ainda tem: volta a começar do princípio, com a saída suave de sempre.
  await edicao.editar("Alongar", comClipsNovos([clip("1", "a", 19_000, 0), clip("2", "b", 9000, 19_000)]));
  assert.deepEqual(comeca(), [0, 2000, "montagem"]);
  // Voltou a caber: a música volta a acabar com ele.
  await edicao.editar("Encurtar", comClipsNovos([clip("1", "a", 4800, 0), clip("2", "b", 4000, 4800)]));
  assert.deepEqual(comeca(), [45_800, 1100, "montagem"]);
  for (const nome of ["Encurtar", "Alongar", "Sem cartão", "Aparar"]) assert.equal(await edicao.andar("desfazer"), nome);
  assert.deepEqual([comeca(), disco.motion.fecho.ligado], [[43_100, 1100, "montagem"], true], "o cartão volta com a música");
  while (await edicao.andar("desfazer"));
  assert.deepEqual(comeca(), [0, 1500, null]);
});

test("se à primeira o final não cabia no vídeo, volta a tentar-se quando ele muda, sem um «Desfazer» a mais", async () => {
  responde.ritmo_entrada = comOFim;
  const comprido = semLuz();
  comprido.linha_do_tempo.faixas[0].clips = [clip("1", "a", 19_000, 0), clip("2", "b", 9000, 19_000)];
  Object.assign(comprido.linha_do_tempo.faixas.find((f: any) => f.musica).musica, { saida_ms: 2000 });
  const { p, edicao } = await clique(comprido);
  assert.deepEqual([daMusica(p).inicio_no_ficheiro_ms, p.ritmo.inicio_por ?? null], [0, null]);
  await edicao.editar("Encurtar", comClipsNovos([clip("1", "a", 4800, 0), clip("2", "b", 4000, 4800)]));
  assert.deepEqual([daMusica(disco).inicio_no_ficheiro_ms, disco.ritmo.inicio_por], [44_300, "montagem"]);
  assert.equal(await edicao.andar("desfazer"), "Encurtar");
  assert.deepEqual([daMusica(disco).inicio_no_ficheiro_ms, disco.ritmo.inicio_por ?? null], [0, null]);
});

test("quem desfaz «A música acaba com o vídeo» não a vê voltar para lá ao cortar a seguir", async () => {
  responde.ritmo_entrada = comOFim;
  const { edicao } = await clique(semLuz());
  assert.equal(disco.ritmo.inicio_por, "montagem");
  while (disco.ritmo.inicio_por) assert.ok(await edicao.andar("desfazer"));
  await edicao.editar("Aparar", comClipsNovos([clip("1", "a", 4800, 0), clip("2", "b", 4000, 4800)]));
  assert.deepEqual([daMusica(disco).inicio_no_ficheiro_ms, disco.ritmo.inicio_por ?? null], [0, null]);
});

test("um anúncio sem sons próprios só mexe na música se ela já não chegar ao fim", async () => {
  responde.ritmo_entrada = () => ({ comeco: { inicio_ms: 0, entrada_ms: 1000, saida_ms: 2000, cai_em: "principio", ms: 0 }, encaixe: null, porque: null });
  const comeca = async (dura: number) => {
    disco = { ...projecto({ ritmo: { ...ritmo, inicio_por: "montagem" } }), id: `p${n++}` };
    Object.assign(daMusica(disco), { inicio_no_ficheiro_ms: 3100, duracao_ms: 20_000 });
    await x.edicaoDe(`${disco.id}.hnestudio`, disco.id).editar("Esticar", comClipsNovos([clip("1", "a", dura, 0)]));
    return daMusica(disco).inicio_no_ficheiro_ms;
  };
  assert.deepEqual([await comeca(9000), await comeca(18_000)], [3100, 0]);
});

test("uma música trocada não fica com o começo nem com a saída da de antes, mas fica com o volume", () => {
  const nova = { ...musica, caminho: "n.mp3", nome: "Outra", volume_db: -10, entrada_ms: 1000, saida_ms: 2000 };
  const com = (inicio_por: string | null, mais = {}) => {
    const p = semLuz({ ritmo: { ...ritmo, inicio_por, entradas: [{ ms: 43_450, forca: 9 }], remate: { ...remate, cauda_ms: 500 } } });
    Object.assign(daMusica(p), { volume_db: -14, entrada_ms: 300, saida_ms: 200, inicio_no_ficheiro_ms: 43_100, ...mais });
    const m = x.noLugarDe(p, nova);
    return [m.caminho, m.volume_db, m.entrada_ms, m.saida_ms, m.inicio_no_ficheiro_ms];
  };
  assert.deepEqual(com("montagem"), ["n.mp3", -14, 1000, 2000, 0]);
  assert.deepEqual(com("montagem", { entrada_ms: 0, saida_ms: 4000 }), ["n.mp3", -14, 0, 4000, 0], "as suavidades que ele mudou também");
  assert.deepEqual(com("davi"), ["n.mp3", -14, 300, 200, 0], "o que ele afinou é para manter");
  assert.equal(x.noLugarDe(projecto({}, false), nova), nova);
});

test("se a conta da música falhar, o corte fica feito", async () => {
  const { edicao } = await clique(projecto());
  responde.ritmo_entrada = () => { throw new Error("falhou"); };
  await edicao.editar("Aparar", comClipsNovos([clip("1", "a", 4800, 0), clip("2", "b", 4000, 4800)]));
  assert.deepEqual([disco.linha_do_tempo.faixas[0].clips[1].posicao_ms, daMusica(disco).inicio_no_ficheiro_ms], [4800, 3100]);
});

test("mexer no volume, na entrada suave ou no começo da música depois de um corte não estraga o «Desfazer»", async () => {
  responde.ritmo_entrada = comAGama;
  const mexer: [object, number][] = [[{ volume_db: -14 }, 3100], [{ entrada_ms: 3000 }, 3100], [{ inicio_no_ficheiro_ms: 2000 }, 2000]];
  for (const [m, comeca] of mexer) {
    const { edicao } = await clique(projecto());
    await edicao.editar("Aparar", comClipsNovos([clip("1", "a", 4800, 0), clip("2", "b", 4000, 4800)]));
    // As réguas da música gravam fora do «Desfazer».
    disco = { ...disco, linha_do_tempo: { ...disco.linha_do_tempo, faixas: disco.linha_do_tempo.faixas.map((f: any) => (f.musica ? { ...f, musica: { ...f.musica, ...m } } : f)) } };
    assert.equal(await edicao.andar("desfazer"), "Aparar", JSON.stringify(m));
    assert.deepEqual(disco.linha_do_tempo.faixas[0].clips.map((c: any) => c.saida_ms), [6000, 4000]);
    assert.deepEqual({ ...daMusica(disco), ...m }, daMusica(disco), "o que se mexeu na música fica");
    assert.equal(daMusica(disco).inicio_no_ficheiro_ms, comeca);
    assert.ok(await edicao.andar("desfazer"), "e os passos de antes continuam lá");
  }
});

test("a textura não se conseguiu procurar: diz-se com que é que o vídeo abre", async () => {
  responde.imagem_abertura = () => { throw new Error("o disco está desligado"); };
  assert.ok((await clique(projecto())).avisos.some((a: string) => a.startsWith("O vídeo abre com o primeiro plano")));
  const abre = { id: "abre-1", area: "corte", titulo: "", estado: "feita", trancada: false, sugestao_ids: [], clip_ids: ["1"], ordem: [], abre: { clip_id: "1", trecho: { bruto_id: "a", inicio_ms: 0, fim_ms: 1500 }, movimento: { ...camara("1", 1500).movimento, tipo: "abrir" }, produto: null } };
  const p = projecto({ ia: { ...projecto().ia, decisoes: [abre] }, imagem: { ...projecto().imagem, clips: [{ ...camara("1", 1500), movimento: abre.abre.movimento }] } });
  assert.ok((await clique(p)).avisos.some((a: string) => a.startsWith("O vídeo abre no pormenor que já tinha")));
});
