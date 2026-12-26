import assert from "node:assert/strict";
import { test } from "node:test";
import type { Procura } from "../src/ecras/corte/api";
import type { Bruto, Projecto } from "../src/ecras/corte/projecto";
import { jaNoProjecto } from "../src/ecras/ia/juntar.ts";
import { oQueFalta, semRemedio } from "../src/ecras/montar/faltas.ts";

const bruto = (id: string, disco: string | null = "DAVI") =>
  ({ id, nome: `${id}.MP4`, original: { caminho: `D:\\${id}.MP4`, disco, tamanho_bytes: 10, modificado_em: null }, media: { duracao_ms: 1000 } }) as unknown as Bruto;
const projecto = (brutos: Bruto[], musica?: string) =>
  ({ brutos, sons: [], linha_do_tempo: { faixas: musica ? [{ id: "m1", musica: { caminho: musica, nome: "Leve.mp3" } }] : [] } }) as unknown as Projecto;
const procura = (de: Record<string, "original" | "copia" | "nenhuma">, m: Partial<Procura> = {}, trocado: string[] = []): Procura => ({
  fontes: Object.entries(de).map(([bruto_id, de]) => ({ bruto_id, de, trocado: trocado.includes(bruto_id), curta: false })),
  sem_nada: [], sons_em_falta: [], ligados: 0, em_duvida: [], parou: false, ...m,
});
const nove = Array.from({ length: 9 }, (_, i) => `C000${i + 1}`);

test("diz o que falta e o disco onde estava", () => {
  const f = (n: number, disco: string | null = "DAVI") =>
    oQueFalta(projecto(nove.slice(0, n).map((x) => bruto(x, disco))), procura(Object.fromEntries(nove.slice(0, n).map((x) => [x, "nenhuma"]))), null).frases;
  assert.deepEqual(f(1), ["Não encontro o vídeo C0001. Liga o disco DAVI, ou diz-me em que pasta está."]);
  assert.deepEqual(f(1, null), ["Não encontro o vídeo C0001. Diz-me em que pasta está."]);
  assert.deepEqual(f(3), ["Não encontro 3 vídeos: C0001, C0002 e C0003. Liga o disco DAVI, ou diz-me em que pasta estão."]);
  assert.match(f(8)[0], /8 vídeos: C0001, C0002, C0003 e mais 5\./);
});

test("tudo no sítio, ou ainda a ver: não se diz nada", () => {
  const p = projecto([bruto("C0001")], "D:\\Leve.mp3");
  assert.deepEqual(oQueFalta(p, null, null), { frases: [], falta: false });
  assert.deepEqual(oQueFalta(p, procura({ C0001: "original" }), { ligados: 1, parou: false }), { frases: [], falta: false });
});

test("com a cópia comprimida pode-se continuar", () => {
  const r = oQueFalta(projecto([bruto("C0001"), bruto("C0002")]), procura({ C0001: "copia", C0002: "copia" }), null);
  assert.equal(r.falta, false);
  assert.deepEqual(r.frases, ["2 vídeos estão a usar a cópia comprimida: não encontro os originais. Podes continuar."]);
  const [t] = oQueFalta(projecto([bruto("C0001")]), procura({ C0001: "copia" }, {}, ["C0001"]), null).frases;
  assert.equal(t, "Um vídeo está a usar a cópia comprimida: no lugar do original está outro vídeo com o mesmo nome. Podes continuar.");
});

test("o que deu a pasta que se escolheu", () => {
  const p = projecto([bruto("C0001"), bruto("C0002"), bruto("C0003")]);
  const x = procura({ C0001: "original", C0002: "original", C0003: "nenhuma" });
  assert.deepEqual(oQueFalta(p, x, { ligados: 2, parou: false }).frases[0], "Encontrei 2.");
  assert.deepEqual(oQueFalta(p, x, { ligados: 0, parou: false }).frases[0], "Não está nessa pasta. Escolhe outra.");
  assert.match(oQueFalta(p, x, { ligados: 0, parou: true }).frases[0], /Não deu tempo/);
  const duvida = oQueFalta(p, { ...x, em_duvida: ["C0003.MP4"] }, { ligados: 0, parou: false }).frases;
  assert.ok(!duvida.some((f) => f.includes("nessa pasta")) && duvida.some((f) => f.startsWith("Há dois ficheiros parecidos com C0003")));
});

test("outro vídeo no lugar, e a música que falta", () => {
  const p = projecto([bruto("C0001")], "D:\\Leve.mp3");
  const r = oQueFalta(p, procura({ C0001: "nenhuma" }, { sons_em_falta: ["D:\\Leve.mp3"] }, ["C0001"]), null);
  assert.deepEqual(r.frases, ["No sítio do vídeo C0001 está outro com o mesmo nome. Diz-me em que pasta está o certo.", "Não encontro a música «Leve»."]);
});

test("só não se faz o vídeo se faltar ouvir um, ou se nem houver cópia de ver", () => {
  const p = projecto([bruto("C0001"), bruto("C0002"), bruto("C0003")]);
  const x = procura({ C0001: "nenhuma", C0002: "nenhuma", C0003: "original" }, { sem_nada: ["C0002"] });
  assert.deepEqual(semRemedio(p, x, () => false), ["C0002.MP4"], "o C0001 já se ouviu e vê-se pela cópia");
  assert.deepEqual(semRemedio(p, x, () => true), ["C0001.MP4", "C0002.MP4"]);
});

test("o mesmo caminho noutro cartão é outro vídeo", () => {
  const p = projecto([bruto("C0001")]);
  const novo = { ...bruto("x"), nome: "C0001.MP4" };
  novo.original = { ...novo.original, caminho: "D:\\C0001.MP4", tamanho_bytes: 99 };
  assert.equal(jaNoProjecto(p, novo), undefined);
  novo.original.tamanho_bytes = 10;
  assert.equal(jaNoProjecto(p, novo)?.id, "C0001");
});
