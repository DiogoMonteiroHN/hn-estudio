import assert from "node:assert/strict";
import { test } from "node:test";
import type { ImagemDoClip, Separacao } from "../src/ecras/corte/projecto.ts";
import { nova } from "../src/ecras/imagem/camadas.ts";
import { mudaAlgumaCoisa, vazia } from "../src/ecras/imagem/doClip.ts";
import { AMBIENTES, comAmbiente, comFocoEm, comLuzDaCamada, comMaisUmaLuz, comTituloPorTras, cresceu, FOCO_NOVO, nomeDaLuz, passarOFoco, propor, semLuz, temCamadas, tituloPorTras } from "../src/ecras/camadas/valores.ts";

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

test("nas mãos a luz é metade e sem contorno; quem está à frente tem a sua", () => {
  const mesa = comAmbiente({ ...base, tipo: "mesa" }, "estudio", "ia");
  assert.ok(mesa.luzes.every((l) => l.tipo !== "contraluz"));
  assert.equal(mesa.luzes.find((l) => l.camada === "pessoa")!.forca, AMBIENTES[1].luzes[0].forca / 2);
  assert.ok(comAmbiente({ ...base, frente: true }, "suave", "ia").luzes.some((l) => l.camada === "frente" && l.forca < 0));
  assert.ok(comAmbiente(base, "suave", "ia").luzes.every((l) => l.camada !== "frente"));
});

test("o texto por trás põe-se, muda-se e tira-se, e basta ele para as camadas contarem", () => {
  const clip = { id: "c", bruto_id: "b", entrada_ms: 0, saida_ms: 4000, posicao_ms: 0, velocidade: 1, cor: null };
  const novo = () => nova("titulo", clip, { id: "t", segue: false, batidas: false, cor: null, separado: true });
  const um = comTituloPorTras(com(base), "NOVO", novo);
  assert.ok(temCamadas(um) && tituloPorTras(um)?.texto === "NOVO");
  assert.equal(temCamadas({ ...um, separacao: { ...base, qualidade: "ma" } }), false);
  const dois = comTituloPorTras(um, "JÁ", novo);
  assert.deepEqual(dois.camadas.map((c) => c.texto), ["JÁ"]);
  assert.equal(comTituloPorTras(dois, " ", novo).camadas.length, 0);
});

test("juntam-se luzes à mesma camada, com nome próprio, até ao máximo que o motor desenha", () => {
  let s = comAmbiente(base, "suave", "ia");
  s = comMaisUmaLuz(s, "pessoa", "principal", "nova");
  assert.deepEqual([s.ambiente, nomeDaLuz(s, s.luzes[0]), nomeDaLuz(s, s.luzes[s.luzes.length - 1])], ["", "Pessoa: luz", "Pessoa: luz 2"]);
  for (let i = 0; i < 20; i++) s = comMaisUmaLuz(s, "fundo", "cor", `f${i}`);
  assert.equal(s.luzes.length, 8);
  assert.ok(semLuz(s, "nova").luzes.every((l) => l.id !== "nova"));
});

test("o foco nasce na pessoa, marca-se por ordem e passa a meio do plano", () => {
  assert.ok(temCamadas(com({ ...base, foco: FOCO_NOVO })) && !temCamadas(com({ ...base, foco: { ...FOCO_NOVO, abertura: 0 } })));
  const f = comFocoEm(comFocoEm(comFocoEm(FOCO_NOVO, 2000, null), 500, 0.1), 2010, 0.3);
  assert.deepEqual(f.chaves.map((k) => [k.tempo_ms, k.onde]), [[500, 0.1], [2010, 0.3]]);
  const [a, b] = passarOFoco(f, 4000, 0.1, null).chaves;
  assert.ok(a.tempo_ms > 1000 && b.tempo_ms < 3000 && b.tempo_ms - a.tempo_ms === 1200 && a.onde === 0.1 && b.onde === null);
});
