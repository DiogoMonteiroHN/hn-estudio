import assert from "node:assert/strict";
import { test } from "node:test";
import type { ImagemDoClip, Separacao } from "../src/ecras/corte/projecto.ts";
import { mudaAlgumaCoisa, vazia } from "../src/ecras/imagem/doClip.ts";
import { AMBIENTES, comAmbiente, comLuzDaCamada, cresceu, propor, temCamadas } from "../src/ecras/camadas/valores.ts";

const base: Separacao = { ligada: true, bruto_id: "b", de_ms: 0, ate_ms: 5000, qualidade: "boa", porque: "", ambiente: "", forca: 0, desfocar: 0, luzes: [], por: "ia" };
const com = (s: Separacao): ImagemDoClip => ({ ...vazia("c"), separacao: s });

test("só conta como camadas o que muda a imagem", () => {
  assert.equal(temCamadas(null), false);
  assert.equal(temCamadas(vazia("c")), false);
  assert.equal(temCamadas(com(base)), false);
  assert.equal(temCamadas(com({ ...base, desfocar: 10 })), true);
  assert.equal(temCamadas(com({ ...base, desfocar: 10, qualidade: "ma" })), false);
  assert.equal(temCamadas(com({ ...base, desfocar: 10, ligada: false })), false);
  const suave = comAmbiente(base, "suave", "ia");
  assert.ok(temCamadas(com(suave)) && mudaAlgumaCoisa(com(suave)));
  assert.equal(temCamadas(com({ ...suave, forca: 0, desfocar: 0 })), false);
});

test("nenhum ambiente mexe no tom da pessoa", () => {
  for (const a of AMBIENTES) for (const l of a.luzes.filter((x) => x.camada === "pessoa")) assert.ok(l.temperatura === 0 && l.tinta === 0 && l.tipo !== "cor", `${a.nome}: ${l.id}`);
});

test("mudar uma luz à mão tira o nome ao ambiente e não estraga o modelo", () => {
  const s = comLuzDaCamada(comAmbiente(base, "estudio", "ia"), "pessoa", { forca: 5 });
  assert.equal(s.ambiente, "");
  assert.equal(s.por, "davi");
  assert.equal(s.luzes.find((l) => l.id === "pessoa")!.forca, 5);
  assert.notEqual(AMBIENTES[1].luzes[0].forca, 5);
});

test("a proposta existe para qualquer objectivo, e sabe quando o plano cresceu", () => {
  for (const o of [undefined, "", "aula", "evento", "promocao", "outro"]) assert.ok(AMBIENTES.some((a) => a.codigo === propor(o).codigo) && propor(o).porque);
  assert.equal(cresceu(base, { entrada_ms: 0, saida_ms: 5000 }), false);
  assert.equal(cresceu(base, { entrada_ms: 0, saida_ms: 6000 }), true);
});
