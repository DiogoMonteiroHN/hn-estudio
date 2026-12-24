// Um plano por cima de quem fala: ouve-se um ficheiro e vê-se outro. O que o põe é `ia/por_cima.rs`; aqui está o que o ecrã faz com ele.
import assert from "node:assert/strict";
import { test } from "node:test";
import { comoSeVe, corDoPlano, imagemDoPlano, imagensSeguidas } from "../src/ecras/camaras/camaras.ts";
import { aparar, clipsDeVideo, dividir, duracaoDoClip, encostar } from "../src/ecras/corte/edicao.ts";
import type { Clip, Estabilizacao, Projecto } from "../src/ecras/corte/projecto.ts";
import { continuaDe, imagemEm, type Pedaco } from "../src/ecras/corte/visorTempo.ts";
import { ondeCai, ondeToca } from "../src/ecras/envato/entrar.ts";
import { verificacaoFinal } from "../src/ecras/ia/conferirPlanos.ts";
import { comPostos } from "../src/ecras/ia/passagens.ts";
import { comCamaraLenta } from "../src/ecras/ia/publicidade.ts";
import { edicaoDoVideo, mudados } from "../src/ecras/ia/visto.ts";
import { estaFirme, imagemDoClip } from "../src/ecras/imagem/doClip.ts";
import { comMedidos, porMedir } from "../src/ecras/imagem/firme.ts";
import { ondeFicamAsPecas } from "../src/ecras/motion/tempos.ts";
import { oQueLeva } from "../src/ecras/montar/pronto.ts";

const clip = (id: string, bruto_id: string, entrada_ms: number, saida_ms: number, mais: Partial<Clip> = {}): Clip => ({ id, bruto_id, entrada_ms, saida_ms, posicao_ms: 0, velocidade: 1, ...mais });
const cor = { exposicao: 0.2, contraste: 1, temperatura: 0, tinta: 0, saturacao: 1 };
const parado = { ligado: false, texto: "", texto_2: "", inicio_ms: 0, duracao_ms: 2500 };
/** Quem fala diz duas frases, com um corte entre elas; a «mesa» vê-se por cima do fim de uma e do princípio da outra. */
const tapado = [
  clip("a", "cara", 1000, 5000, { cor }),
  clip("d-p0", "cara", 5000, 6000, { por_cima: { bruto_id: "mesa", inicio_ms: 400, plano: "a", cor } }),
  clip("d-p1", "cara", 9000, 10_500, { por_cima: { bruto_id: "mesa", inicio_ms: 1400, plano: "b" } }),
  clip("b", "cara", 10_500, 14_000),
];
const inteiro = [clip("a", "cara", 1000, 6000, { cor }), clip("b", "cara", 9000, 14_000)];
const projecto = (clips: Clip[], mais: object = {}) => ({
  brutos: [{ id: "cara", media: { duracao_ms: 60_000 } }, { id: "mesa", media: { duracao_ms: 8000 } }],
  corte: { transcricoes: [], sugestoes: [] },
  linha_do_tempo: { editada_a_mao: false, faixas: [{ id: "v1", tipo: "video", nome: "", clips: encostar(clips), mudo: false }] },
  som: { limpar: "nao", realcar: false }, imagem: { clips: [], transicoes: [] }, legendas: { blocos: [] }, objectivo: { codigo: "falar" },
  motion: { abertura: parado, nome: parado, fecho: parado, pecas: [] }, ia: { planos: [], decisoes: [] }, destino: { largura: 1080, altura: 1920, fps: 30 },
  ...mais,
}) as unknown as Projecto;

test("vê-se o de cima à velocidade normal, com a cor dele, e o som é o de quem fala", () => {
  const p = projecto(tapado);
  const [, x, y] = comoSeVe(p).linha_do_tempo.faixas[0].clips;
  assert.deepEqual([[x.bruto_id, x.entrada_ms, x.saida_ms, x.cor], [y.bruto_id, y.entrada_ms, y.saida_ms]], [["mesa", 400, 1400, null], ["mesa", 1400, 2900]]);
  assert.deepEqual(p.linha_do_tempo.faixas[0].clips.map((c) => c.bruto_id), ["cara", "cara", "cara", "cara"]);
  // Por baixo de uma fala acelerada, o de cima não acelera.
  assert.deepEqual((({ entrada_ms, saida_ms, velocidade }) => [entrada_ms, saida_ms, velocidade])(imagemDoPlano(p, clip("r", "cara", 0, 3000, { velocidade: 1.5, por_cima: { bruto_id: "mesa", inicio_ms: 100 } }))), [100, 2100, 1]);
  // Ganha à câmara escolhida, com a cor da câmara a que o ficheiro pertence; e se o ficheiro já não está na peça, vê-se quem fala.
  const camara = (id: string, bruto_id: string, c = null as typeof cor | null) => ({ id, nome: id, cor: c, ficheiros: [{ bruto_id, inicio_ms: 0, relogio: 1, acerto: "som", aviso: null }] });
  const aula = { ...p, gravacoes: [{ id: "g", confirmada: true, som: "c1", camaras: [camara("c1", "cara"), camara("c2", "mesa", cor)] }] } as unknown as Projecto;
  const c = { ...tapado[1], camara: "c1" };
  assert.deepEqual([imagemDoPlano(aula, c).bruto_id, corDoPlano(aula, c)], ["mesa", cor]);
  assert.equal(imagemDoPlano({ ...p, brutos: p.brutos.slice(0, 1) }, tapado[1]), tapado[1]);
});

test("os dois lados de um corte da fala são um plano só, e medem-se juntos", () => {
  const p = projecto(tapado);
  assert.deepEqual(imagensSeguidas(p).map((x) => [x.clips.map((c) => c.id), x.visto.bruto_id, x.visto.entrada_ms, x.visto.saida_ms]), [[["a"], "cara", 1000, 5000], [["d-p0", "d-p1"], "mesa", 400, 2900], [["b"], "cara", 10_500, 14_000]]);
  const outro = projecto(tapado.map((c) => (c.id === "d-p1" ? { ...c, por_cima: { bruto_id: "mesa", inicio_ms: 5000 } } : c)));
  assert.equal(imagensSeguidas(outro).length, 4, "do mesmo ficheiro, mas noutro sítio: são dois");
  const e: Estabilizacao = { ligada: false, forca: 0, bruto_id: "mesa", pontos: Array.from({ length: 70 }, (_, i) => [400 + i * 40, 0, 0, 0]), tremor: 0.6, qualidade: "boa", por: "" };
  const q = comMedidos(p, [{ clip_id: "d-p0", e }], () => true, "ia");
  assert.deepEqual(["d-p0", "d-p1", "a"].map((id) => estaFirme(imagemDoClip(q, id))), [true, true, false]);
  assert.equal(porMedir(p, imagensSeguidas(p)).length, 3);
});

test("partir e aparar andam também com o que está por cima", () => {
  const v = dividir(encostar(tapado), 6000, () => "n")!; // a meio do segundo lado
  assert.deepEqual(v.map((c) => [c.id, c.entrada_ms, c.por_cima?.inicio_ms]), [["a", 1000, undefined], ["d-p0", 5000, 400], ["d-p1", 9000, 1400], ["n", 10_000, 2400], ["b", 10_500, undefined]]);
  assert.equal(aparar(encostar(tapado), "d-p1", { entrada_ms: 9300 }, 60_000)[2].por_cima!.inicio_ms, 1700);
  // Nem antes do princípio do ficheiro que se vê, nem depois do fim dele.
  const [a, b] = [{ entrada_ms: 0 }, { saida_ms: 20_000 }].map((x, i) => aparar(encostar(tapado), i === 0 ? "d-p0" : "d-p1", x, 60_000, 8000)[i + 1]);
  assert.deepEqual([a.por_cima!.inicio_ms, a.entrada_ms, b.por_cima!.inicio_ms + duracaoDoClip(b) <= 8000], [0, 4600, true]);
});

test("ao atravessar o corte a imagem não salta nem se repete (o mesmo caso em `exportar.rs`)", () => {
  // Durações que não calham em imagens inteiras: é aí que o primeiro fotograma do segundo lado se repetia ou saltava.
  const p = projecto([clip("a", "cara", 0, 417), clip("p0", "cara", 417, 1009, { por_cima: { bruto_id: "mesa", inicio_ms: 212 } }), clip("p1", "cara", 1500, 2298, { por_cima: { bruto_id: "mesa", inicio_ms: 804 } }), clip("b", "cara", 2298, 2891)]);
  const vistos = comoSeVe(p).linha_do_tempo.faixas[0].clips;
  const ps = continuaDe(vistos.map((c): Pedaco => ({ bruto_id: c.bruto_id, entrada_ms: c.entrada_ms, saida_ms: c.saida_ms, velocidade: c.velocidade, clip_id: c.id })), (x) => x.bruto_id === "mesa");
  for (const fps of [24, 25, 30, 50]) {
    const deCima = Array.from({ length: Math.floor(2.4 * fps) }, (_, n) => imagemEm(ps, (n * 1000) / fps + 1, fps)!).filter((x) => x.indice === 1 || x.indice === 2);
    assert.ok(deCima.some((x) => x.indice === 1) && deCima.some((x) => x.indice === 2));
    // O último pode encostar ao fim do trecho, como em qualquer plano.
    deCima.slice(2, -1).forEach((x, i) => assert.ok(Math.abs(x.no_bruto_ms - deCima[i + 1].no_bruto_ms - 1000 / fps) < 1e-6, `${fps}: ${JSON.stringify(deCima)}`));
  }
  const em = (t: number) => Math.round(imagemEm(ps, t, 25)!.no_bruto_ms * 10) / 10;
  assert.deepEqual([em(1001), em(1041)], [795.5, 835.5]);
});

test("pôr um plano por cima não conta como mexido à mão, e um som preso à fala fica onde estava", () => {
  const som = { clip_id: "a", no_bruto_ms: 5500 };
  const [antes, x] = [projecto(inteiro), { clips: encostar(tapado), decisoes: [{ id: "d", area: "por_cima", estado: "feita" }], postos: 1, avisos: [] }];
  const p = comPostos(antes, x as unknown as Parameters<typeof comPostos>[1]);
  assert.deepEqual([p.linha_do_tempo.editada_a_mao, p.ia.decisoes.length, clipsDeVideo(p).length], [false, 1, 4]);
  assert.deepEqual([ondeToca(antes, som), ondeToca(p, som)], [4500, 4500]);
  // Posto com o cursor em cima do que se vê, prende-se a quem fala; e com a fala toda tapada continua a tocar.
  assert.deepEqual(ondeCai(p, 4500, null, 500), som);
  assert.equal(ondeToca(projecto([{ ...tapado[1], entrada_ms: 1000 }]), som), 4500);
});

test("a frase escrita e a câmara lenta não se partem com ele", () => {
  const pecas = [{ ...parado, id: "f", tipo: "frase", ligado: true, bruto_id: "cara", no_bruto_ms: 4500, duracao_ms: 1400 }];
  const p = projecto(tapado, { motion: { abertura: parado, nome: parado, fecho: parado, pecas } });
  assert.deepEqual(ondeFicamAsPecas(p, 10_000).map((x) => [x.inicio_ms, x.fim_ms]), [[3500, 4900]]);
  const q = comCamaraLenta(p);
  assert.deepEqual(["a", "d-p0", "d-p1", "b"].map((id) => Boolean(imagemDoClip(q, id)?.movimento)), [true, false, false, true]);
});

test("a IA volta a ver o que passou a estar por cima, e o que se confirma no fim é o que se vê", () => {
  const [antes, p] = [projecto(inteiro), projecto(tapado)];
  assert.deepEqual(mudados(antes, p), ["d-p0", "d-p1"]);
  assert.notEqual(edicaoDoVideo(antes), edicaoDoVideo(p));
  const planos = [
    { bruto_id: "cara", inicio_ms: 0, fim_ms: 20_000, descricao: "a cara", desfocado: [{ inicio_ms: 5000, fim_ms: 6000 }], marcas_de_outros: [], etiquetas: [] },
    { bruto_id: "mesa", inicio_ms: 0, fim_ms: 8000, descricao: "a mesa", desfocado: [], marcas_de_outros: ["Marca Inventada"], etiquetas: [] },
  ];
  const transcricoes = [{ bruto_id: "cara", motor: "ElevenLabs Scribe v2", palavras: [{ texto: "lâmpada", inicio_ms: 4700, fim_ms: 5300 }] }];
  const v = verificacaoFinal({ ...p, ia: { ...p.ia, planos }, corte: { transcricoes, sugestoes: [] } } as unknown as Projecto, { conferir: [], precisa: [] } as unknown as Parameters<typeof verificacaoFinal>[1]);
  assert.deepEqual(v.filter((x) => !x.ok).map((x) => [x.texto, x.aos_ms]), [["Lê-se «Marca Inventada»", 4000]]);
});

test("o que o vídeo leva conta-o uma vez", () => {
  assert.deepEqual(oQueLeva(projecto(tapado)), ["1 plano por cima de quem fala", "1 plano com a cor acertada"]);
  assert.deepEqual(oQueLeva(projecto(inteiro)), ["1 plano com a cor acertada"]);
});
