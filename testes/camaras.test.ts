// Várias câmaras: as contas do ecrã. Os mesmos casos que em src-tauri/src/camaras/testes.rs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { aMao, calados, comoSeVe, corDoPlano, corParaACamara, dizerInstante, gravacoesSem, imagemDoPlano, lerInstante, porInicio, porProcurar, vistas } from "../src/ecras/camaras/camaras.ts";
import { corridaEm, corridas, mesmoSom } from "../src/ecras/camaras/corridas.ts";
import type { Projecto } from "../src/ecras/corte/projecto.ts";

const bruto = (id: string, duracao_ms: number, imagem = true) => ({ id, media: { duracao_ms, largura: imagem ? 1920 : null, codec_video: null, audio: {} } });
const camara = (id: string, ...f: [string, number, number][]) => ({ id, nome: id, cor: null, ficheiros: f.map(([bruto_id, inicio_ms, relogio]) => ({ bruto_id, inicio_ms, relogio, acerto: "som", aviso: null })) });
const aula = (som = "cara", confirmada = true) =>
  ({
    brutos: [bruto("cara", 60_000), bruto("m1", 25_000), bruto("m2", 20_000), bruto("g", 60_000, false), bruto("q", 5_400_000)],
    gravacoes: [{ id: "a", confirmada, som, camaras: [camara("cara", ["cara", 0, 1]), camara("maos", ["m1", 5000, 1], ["m2", 40_000, 1]), camara("gravador", ["g", 0, 1]), camara("quadro", ["q", -1000, 1.00005])] }],
  }) as unknown as Projecto;
const plano = (entrada_ms: number, saida_ms: number, camara?: string, bruto_id = "cara") => ({ bruto_id, entrada_ms, saida_ms, velocidade: 1, camara });

test("a imagem troca, o tempo fica, e onde a câmara não gravava vê-se a do som", () => {
  const p = aula();
  assert.deepEqual(imagemDoPlano(p, plano(10_000, 14_000, "maos")), { bruto_id: "m1", entrada_ms: 5000, saida_ms: 9000, velocidade: 1, camara: "maos" });
  assert.equal(imagemDoPlano(p, plano(41_000, 43_000, "maos")).bruto_id, "m2");
  assert.equal(imagemDoPlano(p, plano(28_000, 32_000, "maos")).bruto_id, "cara");
  assert.deepEqual(vistas(p, plano(28_000, 32_000)).map((v) => [v.camara, v.imagem !== null]), [["cara", true], ["maos", false], ["quadro", true]]);
});

test("som de um gravador: vê-se sempre uma câmara, e só ele se transcreve", () => {
  const p = aula("gravador");
  assert.equal(imagemDoPlano(p, plano(28_000, 32_000, undefined, "g")).bruto_id, "cara");
  assert.deepEqual([...calados(p)].sort(), ["cara", "m1", "m2", "q"]);
});

test("o relógio desviado vai na velocidade, e só proposta não muda nada", () => {
  const v = imagemDoPlano(aula(), plano(0, 50_000, "quadro"));
  assert.ok(Math.abs((v.saida_ms - v.entrada_ms) / v.velocidade - 50_000) < 1e-6);
  const c = plano(10_000, 14_000, "maos");
  assert.equal(imagemDoPlano(aula("cara", false), c), c);
  assert.equal(calados({ brutos: [] } as unknown as Projecto).size, 0);
});

test("trocar de câmara a meio não parte o som; um corte parte", () => {
  const p = (entrada_ms: number, saida_ms: number) => ({ bruto_id: "g", entrada_ms, saida_ms, velocidade: 1 });
  const v = corridas([p(0, 4000), p(4000, 9000), p(12_000, 13_000)]);
  assert.deepEqual(v.map((c) => [c.entrada_ms, c.inicio_ms, c.fim_ms]), [[0, 0, 9000], [12_000, 9000, 10_000]]);
  assert.deepEqual([0, 8999, 9000, 10_000].map((t) => corridaEm(v, t)), [0, 0, 1, -1]);
});

test("os instantes lêem-se como se escrevem", () => {
  for (const ms of [0, 5000, -5000, 65_500, 3_723_040, -3_600_000]) assert.equal(lerInstante(dizerInstante(ms)), ms);
  assert.deepEqual(["12", "1:30", "-0:05,5", "1.5", "já", ""].map(lerInstante), [12_000, 90_000, -5500, 1500, null, null]);
});

test("acertar à mão mexe só nesse ficheiro e tira o aviso", () => {
  const g = porInicio(aula().gravacoes![0], "m2", (x) => x - 40);
  assert.deepEqual(g.camaras[1].ficheiros.map((f) => [f.inicio_ms, f.acerto]), [[5000, "som"], [39_960, "mao"]]);
});

test("tirar um bruto tira-o da aula, e sem o microfone já não há aula", () => {
  assert.deepEqual(gravacoesSem(aula(), "q")![0].camaras.map((c) => c.id), ["cara", "maos", "gravador"]);
  assert.deepEqual(gravacoesSem(aula(), "m1")![0].camaras[1].ficheiros.map((f) => f.bruto_id), ["m2"]);
  assert.deepEqual(gravacoesSem(aula(), "cara"), []);
});

test("procura-se quando há dois vídeos compridos e um ainda não tem resposta", () => {
  const p = aula();
  assert.deepEqual(porProcurar(p), []);
  p.brutos.push(bruto("novo", 90_000) as never);
  assert.ok(porProcurar(p).some((b) => b.id === "novo"));
  assert.deepEqual(porProcurar({ ...p, gravacoes: undefined, brutos: p.brutos.slice(0, 2) } as Projecto), []);
});

test("à mão começa-se pelo gravador, ou pelo mais comprido", () => {
  const p = { ...aula(), gravacoes: [] } as Projecto;
  let n = 0;
  const id = () => `i${n++}`;
  assert.equal(aMao(p, id)!.camaras[0].ficheiros[0].bruto_id, "g");
  assert.equal(aMao({ ...p, brutos: p.brutos.filter((b) => b.id !== "g") }, id)!.camaras[0].ficheiros[0].bruto_id, "q");
});

test("a cor de um plano passa a toda a câmara, e só a ela", () => {
  const cor = { exposicao: 0.3, contraste: 1, temperatura: 0, tinta: 0, saturacao: 1 };
  const c = (id: string, entrada_ms: number, camara?: string, dele: unknown = null) => ({ id, ...plano(entrada_ms, entrada_ms + 1000, camara), cor: dele });
  const p = { ...aula(), linha_do_tempo: { faixas: [{ tipo: "video", clips: [c("1", 10_000, "maos", cor), c("2", 12_000, "maos", { ...cor, exposicao: 1 }), c("3", 14_000)] }] } } as unknown as Projecto;
  const q = corParaACamara(p, "1");
  assert.deepEqual(q.linha_do_tempo.faixas[0].clips.map((x) => corDoPlano(q, x)), [cor, cor, null]);
  assert.deepEqual(comoSeVe(q).linha_do_tempo.faixas[0].clips.map((x) => [x.bruto_id, x.cor]), [["m1", cor], ["m1", cor], ["cara", null]]);
});

test("trocar de câmara ou cortar mais à frente deixa o som a tocar; tirar o que está antes não", () => {
  const p = (entrada_ms: number, saida_ms: number) => ({ bruto_id: "g", entrada_ms, saida_ms, velocidade: 1 });
  const [x] = corridas([p(1000, 9000)]);
  assert.ok(mesmoSom(corridas([p(1000, 4000), p(4000, 9000)])[0], x));
  assert.ok(mesmoSom(corridas([p(1000, 6000), p(7000, 9000)])[0], x));
  assert.ok(!mesmoSom(corridas([p(2000, 9000)])[0], x));
});
