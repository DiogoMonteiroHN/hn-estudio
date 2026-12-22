// Imagem · O que se segue em cada plano, e o que cada objectivo sugere (node --test): npm test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ASSUNTOS, assuntoDe, dadosDe, proporAssunto, SUGESTOES, sugestaoDe } from "../src/ecras/imagem/assunto.ts";
import { caixaDesenhada, TIPOS } from "../src/ecras/imagem/camadas.ts";
import { vazia } from "../src/ecras/imagem/doClip.ts";
import { proposta } from "../src/ecras/imagem/valoresDaLuz.ts";
import { VISUAIS } from "../src/ecras/imagem/visuais.ts";

type P = Parameters<typeof proporAssunto>[0];
const clip = { id: "c", bruto_id: "b", entrada_ms: 0, saida_ms: 4000, posicao_ms: 0, velocidade: 1 };
const projecto = (codigo: string, visto?: object) =>
  ({ objectivo: { codigo, texto: "", por: "" }, destino: { largura: 1080, altura: 1920 }, brutos: [{ id: "b", media: { largura: 1080, altura: 1920 } }],
    ia: { planos: visto ? [{ bruto_id: "b", inicio_ms: 0, fim_ms: 6000, descricao: "", etiquetas: [], foco: [0.3, 0.2, 0.3, 0.2], papel: "", ...visto }] : [], decisoes: [] } }) as unknown as P;

test("o assunto vem do que a IA viu no plano e, sem isso, do objectivo do vídeo", () => {
  const de = (codigo: string, visto?: object) => proporAssunto(projecto(codigo, visto), clip).assunto;
  assert.deepEqual([de("tecnica"), de("falar"), de("produto"), de("outro"), de("")], ["unha", "cara", "produto", "zona", "unha"]);
  // Numa técnica também há planos de alguém a falar; numa aula, também se mostram mãos, quadros e unhas.
  assert.equal(de("tecnica", { papel: "fala" }), "cara");
  assert.equal(de("aula", { papel: "quadro" }), "quadro");
  assert.equal(de("aula", { papel: "processo", descricao: "Dobra o papel" }), "maos");
  assert.equal(de("aula", { papel: "processo", descricao: "Pinta a unha do polegar" }), "unha");
  assert.equal(de("", { papel: "processo" }), "unha");
});

test("o verniz conta-se mesmo quando se segue uma cara, e um projecto antigo continua a seguir a unha", () => {
  const p = proporAssunto(projecto("falar", { papel: "fala", etiquetas: ["Verniz", "frasco"] }), clip);
  assert.deepEqual([p.assunto, p.verniz, p.onde?.ms], ["cara", true, 3000]);
  assert.equal(proporAssunto(projecto("falar", { papel: "fala", descricao: "Fala de um papel" }), clip).verniz, false);
  const seguir = { pontos: [[0, 0.5, 0.5]] as [number, number, number][], perdida_ms: [], sem_ver_ms: [], bruto_id: "b", assunto: "" };
  assert.equal(assuntoDe({ ...vazia("c"), seguir }, clip, p), "unha");
  assert.equal(assuntoDe({ ...vazia("c"), seguir: { ...seguir, assunto: "produto" } }, clip, p), "produto");
  assert.equal(assuntoDe(vazia("c"), clip, p), "cara");
  assert.equal(dadosDe("de-uma-versao-nova").id, "zona");
});

test("numa cara a luz começa mais fraca, sem cor, e a oval é a da caixa", () => {
  const p = projecto("falar");
  for (const a of ASSUNTOS) {
    const l = proposta(p, clip, null, false, a.id);
    assert.deepEqual([l.temperatura, l.tinta, l.zona], [0, 0, "unha"], a.id);
  }
  assert.ok(proposta(p, clip, null, false, "cara").forca < proposta(p, clip, null, false, "unha").forca);
  assert.equal(proposta(p, clip, [0.3, 0.2, 0.4, 0.3], false, "cara").tamanho, 64);
  assert.deepEqual(caixaDesenhada(p, clip, [0.7, 0.6], [0.3, 0.2]).map((v) => Math.round(v * 100)), [30, 20, 40, 40]);
});

test("todos os objectivos têm sugestões que existem, e a aula não sugere brilhos", () => {
  const fichas = JSON.parse(readFileSync(new URL("../src-tauri/src/ia/objectivos.json", import.meta.url), "utf8")) as { codigo: string }[];
  assert.deepEqual(fichas.map((f) => f.codigo).filter((c) => c !== "outro").sort(), Object.keys(SUGESTOES).sort());
  for (const [codigo, s] of Object.entries(SUGESTOES)) {
    assert.ok(s.efeitos.every((e) => TIPOS.some((t) => t.id === e)) && s.visuais.every((v) => VISUAIS.some((x) => x.id === v)), codigo);
    assert.equal(Boolean(s.semEfeitos), s.efeitos.length === 0, codigo);
  }
  assert.deepEqual(sugestaoDe(projecto("aula"))?.efeitos, []);
  assert.equal(sugestaoDe(projecto("")), null, "sem objectivo mostra-se tudo, como antes");
});
