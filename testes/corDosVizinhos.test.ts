// A cor de um bruto sem etiqueta, pelos outros da peça (node --test): npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Projecto } from "../src/ecras/corte/projecto";
import { comCorDosVizinhos, semConversao } from "../src/ecras/corte/corDosVizinhos.ts";

const bruto = (nome: string, curva: string | null, fonte: string | null, largura: number | null = 1920) => ({ id: nome, nome, media: { largura, cor: { curva, gamut: curva, fonte } } });
/** Ainda sem nada montado, ou com estes clips. */
const linha = (...clips: object[]) => ({ faixas: [{ id: "v1", tipo: "video", clips }] });
const com = (...brutos: ReturnType<typeof bruto>[]) => comCorDosVizinhos({ brutos } as unknown as Projecto);
const [a, b, duvida] = [bruto("a", "rec709", "imagem"), bruto("b", "rec709", "imagem"), bruto("x", null, null)];

test("um bruto sem etiqueta fica com a cor dos outros, se vieram do mesmo sítio", () => {
  const r = com(a, b, duvida, bruto("som", null, null, null));
  assert.deepEqual([r.quais, r.projecto.brutos.map((x) => x.media.cor.curva)], [["x"], ["rec709", "rec709", "rec709", null]]);
  assert.equal(r.projecto.brutos[2].media.cor.fonte, "vizinhos");
});

test("sem outros que cheguem, ou com log na peça, continua por saber", () => {
  assert.deepEqual(com(a, duvida).quais, []);
  assert.deepEqual(com(a, b, duvida, bruto("sony", "s-log3", "xml-sony")).quais, []);
  assert.deepEqual(com(bruto("a", "rec709", "ffprobe"), bruto("b", "rec709", "ffprobe"), duvida).quais, [], "os outros traziam etiqueta: este não é como eles");
  const p = { brutos: [a, b] } as unknown as Projecto;
  assert.equal(comCorDosVizinhos(p).projecto, p);
});

test("um vídeo em HDR diz-se antes de se gastar; os que o editor converte, e os que só dão som, não", () => {
  const p = { linha_do_tempo: linha(), brutos: [bruto("sony", "s-log3", "xml-sony"), bruto("s", "s-cinetone", "xml-sony"), a, duvida, bruto("iphone", "hlg", "ffprobe"), bruto("hdr10", "pq", "ffprobe"), bruto("velha", "s-log2", "xml-sony"), bruto("lapela", "hlg", "ffprobe", null)] };
  assert.deepEqual(semConversao(p as unknown as Projecto), [{ nome: "iphone", cor: "HDR (HLG)", da_o_som: false }, { nome: "hdr10", cor: "HDR (PQ)", da_o_som: false }, { nome: "velha", cor: "S-LOG2", da_o_som: false }]);
});

test("numa aula com várias câmaras, a que só entra se alguém a escolher não pára o vídeo; a que dá o som, sim", () => {
  const camara = (id: string) => ({ id, ficheiros: [{ bruto_id: id, inicio_ms: 0, relogio: 1, acerto: "som" }] });
  const aula = (som: string, sony = bruto("sony", "s-log3", "xml-sony"), ...clips: object[]) =>
    semConversao({ linha_do_tempo: linha(...clips), brutos: [sony, bruto("iphone", "hlg", "ffprobe")], gravacoes: [{ id: "g", confirmada: true, som, camaras: [camara("sony"), camara("iphone")] }] } as unknown as Projecto);
  assert.deepEqual(aula("sony"), []);
  assert.deepEqual(aula("iphone"), [{ nome: "iphone", cor: "HDR (HLG)", da_o_som: true }]);
  // Já alguém a escolheu num plano: esse saía com as cores erradas.
  const sony = bruto("sony", "s-log3", "xml-sony");
  assert.deepEqual([aula("sony", sony, { bruto_id: "sony", camara: "iphone" }).length, aula("sony", sony, { bruto_id: "sony", camara: "sony" }).length], [1, 0]);
  // Só um gravador a dar o som: a imagem vem das câmaras.
  assert.equal(aula("sony", bruto("sony", null, null, null)).length, 1);
});

test("com um gravador a dar o som, vê-se a primeira câmara: a de HDR a seguir só conta onde essa não gravou", () => {
  const f = (bruto_id: string, inicio_ms = 0) => ({ id: bruto_id, ficheiros: [{ bruto_id, inicio_ms, relogio: 1, acerto: "som" }] });
  const com = (nome: string, curva: string | null, duracao_ms: number, largura: number | null = 1920) => {
    const b = bruto(nome, curva, "ffprobe", largura);
    return { ...b, media: { ...b.media, duracao_ms } };
  };
  const brutos = [com("gravador", null, 60_000, null), com("sony", "s-log3", 62_000), com("iphone", "hlg", 50_000)];
  const quais = (camaras: object[]) => semConversao({ linha_do_tempo: linha(), brutos, gravacoes: [{ id: "g", confirmada: true, som: "gravador", camaras: [f("gravador"), ...camaras] }] } as unknown as Projecto).map((x) => x.nome);
  assert.deepEqual(quais([f("sony", -1000), f("iphone", 5000)]), []);
  assert.deepEqual(quais([f("sony", 8000), f("iphone", 5000)]), ["iphone"], "a Sony começou depois");
  assert.deepEqual(quais([f("iphone", 5000), f("sony", -1000)]), ["iphone"], "é a primeira que se vê");
});
