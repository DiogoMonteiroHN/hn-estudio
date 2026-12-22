import assert from "node:assert/strict";
import test from "node:test";
import type { Clip, Projecto } from "../src/ecras/corte/projecto";
import { ACABAMENTOS, acabamentoDe, comAcabamentoDoVideo, comAcertos, emPalavras, nomeDoAcabamento, planoAIgualar } from "../src/ecras/imagem/acabamento.ts";
import { comAcabamento, mudaAlgumaCoisa, vazia } from "../src/ecras/imagem/doClip.ts";

const clip = (id: string): Clip => ({ id, bruto_id: "b", entrada_ms: 0, saida_ms: 2000, posicao_ms: 0, velocidade: 1, cor: null });
const plano = (papel: string, foco: number[] | null) => ({ id: "p", bruto_id: "b", inicio_ms: 0, fim_ms: 2000, descricao: "", etiquetas: [], desfocado: [], foco, marcas_de_outros: [], papel, assunto_desfocado: false, duvida: "" });
const projecto = (papel = "processo", foco: number[] | null = [0.4, 0.4, 0.2, 0.1]) =>
  ({ brutos: [], gravacoes: [], imagem: { clips: [], transicoes: [] }, ia: { planos: [plano(papel, foco)], decisoes: [] }, linha_do_tempo: { editada_a_mao: false, faixas: [{ tipo: "video", mudo: false, clips: [clip("a"), clip("c")] }] } }) as unknown as Projecto;

test("o acabamento é do vídeo todo: vale num plano que não tem nada, e tudo a zero sai do projecto", () => {
  const discreto = ACABAMENTOS[1].valores;
  const p = comAcabamentoDoVideo(projecto(), discreto);
  assert.equal(nomeDoAcabamento(acabamentoDe(p)), "discreto");
  assert.ok(mudaAlgumaCoisa(comAcabamento(null, "a", p.imagem.acabamento)));
  assert.equal(comAcabamento(null, "a", undefined), null);
  // Do grão vale o mais forte: um plano com mais fica com o dele.
  assert.equal(comAcabamento({ ...vazia("a"), grao: 50 }, "a", discreto)!.grao, 50);
  assert.equal(comAcabamento({ ...vazia("a"), grao: 2 }, "a", discreto)!.grao, discreto.grao);
  assert.equal(nomeDoAcabamento({ ...discreto, halo: 41 }), null);
  assert.equal("acabamento" in JSON.parse(JSON.stringify(comAcabamentoDoVideo(p, ACABAMENTOS[0].valores).imagem)), false);
});

test("ao comparar a pele, o sítio do verniz fica de fora; o da cara não", () => {
  assert.deepEqual(planoAIgualar(projecto(), clip("a")).fora, [0.4, 0.4, 0.2, 0.1]);
  assert.equal(planoAIgualar(projecto("fala"), clip("a")).fora, null);
});

test("igualar só mexe nos planos com proposta, e diz-se em palavras o que muda", () => {
  const cor = { exposicao: 0.4, contraste: 1, temperatura: -30, tinta: 0, saturacao: 1 };
  const q = comAcertos(projecto(), [{ clip_id: "c", estado: "acertar", cor, muda: [0.4, -30] }, { clip_id: "a", estado: "longe", cor: null, muda: [1, 0] }]);
  assert.deepEqual(q.linha_do_tempo.faixas[0].clips.map((c) => c.cor), [null, cor]);
  assert.equal(emPalavras([0.4, -30]), "mais claro e um pouco mais frio");
  assert.equal(emPalavras([-0.2, 0]), "um pouco mais escuro");
  assert.equal(emPalavras([0, 0]), "com o mesmo contraste");
});
