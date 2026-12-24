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
    export { volumeEm } from ${src("corte/musicaNoVisor.ts")}; export { semOrigem } from ${src("corte/Musica.tsx")};`;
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
const contagem = { ficheiro: "m.mp3", bpm: 120, batidas_ms: [100, 600, 1100], fortes_ms: [100], compassos: [{ ms: 100, db: -14 }], pausas_ms: [[8000, 9000]], entradas: [{ ms: 9100, forca: 12 }] };
const ritmo = { ...contagem, manda: "misto", encaixar: true, acertos: [], receita_id: null, origem: null, licenca: null, visual: {} };
const clip = (id: string, bruto_id: string, dura: number, posicao_ms: number) => ({ id, bruto_id, entrada_ms: 0, saida_ms: dura, posicao_ms, velocidade: 1 });
const projecto = (mais: any = {}, comMusica = true): any => ({
  id: "p", revisao: 1, gravado_em: "", peca: { titulo: "Linha Rosa · Gel Cristal", marca: null }, objectivo: { codigo: "produto", texto: "", por: "davi" },
  destino: { largura: 1080, altura: 1920, fps: 25 }, brutos: ["a", "b"].map((id) => ({ id, caminho: `${id}.mp4`, media: { duracao_ms: 20_000, audio: null } })),
  linha_do_tempo: { editada_a_mao: false, faixas: [{ id: "v1", tipo: "video", mudo: false, clips: [clip("1", "a", 6000, 0), clip("2", "b", 4000, 6000)] }, ...(comMusica ? [{ id: "m1", tipo: "audio", mudo: false, clips: [], musica }] : [])] },
  ia: { planos: [], decisoes: [], frases: [], capitulos: [] }, corte: { transcricoes: [], sugestoes: [], definicoes: {} }, camadas: [], pontos: [], sons: [], gravacoes: [],
  motion: { abertura: parado, nome: parado, fecho: { ...parado, ligado: true, duracao_ms: 3000 }, pecas: [], marca: null }, imagem: { clips: [], transicoes: [], acabamento: { cena: 1 } },
  legendas: { blocos: [], textos: [], estilo: {} }, som: { voz: {}, musica: {}, voz_db: 0, limpar: "nao", realcar: false, ambiente: false }, ritmo, ...mais,
});
const comeco = { inicio_ms: 3100, entrada_ms: 1000, cai_em: "gama", ms: 6000 };
const onde = { luz: { ms: 0, porque: null }, gama: { ms: 6000, porque: null }, logotipo: { ms: 10_000, porque: null }, fecho_da_musica: { ms: 10_000, porque: null } };
beforeEach(() => {
  pedidos = [];
  responde = {
    projecto_abrir: () => structuredClone(disco),
    projecto_gravar: ({ projecto }) => (disco = structuredClone({ ...projecto, revisao: projecto.revisao + 1 })),
    imagem_produto: () => [null, null],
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
  assert.ok(!avisos.some((a: string) => a.includes("música")), avisos.join(" | "));
  assert.equal(x.comMomentosNovos(p), p);
});

test("uma música por contar conta-se no clique, e os cortes vão às batidas antes do resto", async () => {
  const { p } = await clique(projecto({ ritmo: { ...ritmo, ficheiro: null, bpm: null, batidas_ms: [], fortes_ms: [], compassos: [], pausas_ms: [], entradas: [], encaixar: false } }));
  assert.deepEqual([p.ritmo.ficheiro, p.ritmo.encaixar, p.ritmo.entradas, "onda" in p.ritmo, "versao" in p.ritmo], ["m.mp3", true, contagem.entradas, false, false]);
  assert.ok(pedidos.indexOf("ritmo_encaixar") < pedidos.indexOf("ritmo_entrada") && pedidos.includes("ritmo_encaixar"));
});

test("num projecto contado antes de haver entradas juntam-se só elas: as batidas que o Davi acertou ficam", async () => {
  const { compassos: _, pausas_ms: __, entradas: ___, ...antigo } = ritmo;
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

test("no visor a música acaba onde a exportação a acaba, e o som volta a pedir-se quando isso muda", () => {
  const v = { ganho_db: 0, fala: [], baixar_db: 0, acaba: [10_120, 10_400] as [number, number] };
  const em = (t: number, w: any = v) => Math.round(x.volumeEm(musica, w, t, 13_000) * 100) / 100;
  assert.deepEqual([em(10_000), em(10_119), em(10_260), em(10_400), em(12_000)], [1, 1, 0.5, 0, 0]);
  assert.deepEqual([em(11_000, { ...v, acaba: null }), em(12_250, { ...v, acaba: undefined })], [1, 0.5], "sem fecho, a saída suave de sempre");
  const p = x.comMomentosNovos(projecto());
  const fecho = (m: object) => x.chaveDosMomentos({ ...p, motion: { ...p.motion, fecho: { ...p.motion.fecho, ...m } } });
  assert.ok(fecho({}) !== fecho({ duracao_ms: 2000 }) && fecho({}) !== fecho({ ligado: false }));
  assert.equal(x.chaveDosMomentos(projecto()), "", "sem sons próprios não há nada que mude");
});
