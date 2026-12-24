// Que parte se vê de cada plano, e os planos que se chegam nos cortes a meio da fala (node --test): npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { comClips } from "../src/ecras/corte/edicao.ts";
import { comRecortes, comSaltos } from "../src/ecras/ia/enquadrarPlanos.ts";
import { camaraAteAoFim, semCamaraLenta } from "../src/ecras/ia/publicidade.ts";
import { caixaNoBruto } from "../src/ecras/imagem/camadas.ts";
import { imagemDoClip, vazia } from "../src/ecras/imagem/doClip.ts";
import { comParteEscolhida, doBrutoAoQuadro, parteVista } from "../src/ecras/imagem/medidas.ts";
import { comCamaraParada, daMontagem } from "../src/ecras/imagem/movimento.ts";

type P = Parameters<typeof comRecortes>[0];
const clip = (id: string, e: number, s: number, posicao_ms: number) => ({ id, bruto_id: "b", entrada_ms: e, saida_ms: s, posicao_ms, velocidade: 1 });
/** Três pedaços de um bruto deitado num vídeo ao alto. */
const projecto = (clips: object[] = [], decisoes: object[] = []) => ({
  brutos: [{ id: "b", media: { duracao_ms: 90_000, largura: 3840, altura: 2160 } }], destino: { largura: 1080, altura: 1920, fps: 25 },
  linha_do_tempo: { editada_a_mao: false, faixas: [{ tipo: "video", mudo: false, clips: [clip("1", 0, 3000, 0), clip("2", 5000, 8000, 3000), clip("3", 9000, 12_000, 6000)] }] },
  ia: { planos: [], decisoes }, imagem: { clips, transicoes: [] },
}) as unknown as P;
const recorte = (x: number, por = "ia", bruto_id = "b") => ({ centro: [x, 0.5] as [number, number], bruto_id, por });
const doPlano = (p: P, id: string) => imagemDoClip(p, id);
const fixar = (mais: object = {}) => ({ tipo: "fixar", inicio_ms: 0, fim_ms: 3000, quanto: 1.12, foco: [0.3, 0.3] as [number, number], curva: null, desfoque: false, porque: "", por: "montagem", ...mais });

test("o recorte escolhido sozinho não passa por cima do que o Davi escolheu", () => {
  const p = projecto([{ ...vazia("1"), recorte: recorte(0.7, "davi") }, { ...vazia("2"), recorte: recorte(0.7, "davi", "outro") }, { ...vazia("3"), recorte: recorte(0.4) }]);
  const q = comRecortes(p, [{ clip_id: "1", recorte: recorte(0.2) }, { clip_id: "2", recorte: recorte(0.2) }, { clip_id: "3", recorte: null }, { clip_id: "ja-nao-esta", recorte: recorte(0.2) }]);
  assert.equal(doPlano(q, "1")!.recorte!.centro[0], 0.7);
  assert.equal(doPlano(q, "2")!.recorte!.centro[0], 0.2, "o que ele escolheu era para outro bruto");
  assert.equal(doPlano(q, "3"), null, "ao meio, não fica nada escrito");
  assert.equal(q.imagem.clips.length, 2);
  assert.equal(comRecortes(p, []), p);
});

test("os planos que se chegam nos cortes da fala só onde ninguém escolheu a câmara", () => {
  const planos = ["1", "2", "3"].map((clip_id) => ({ clip_id, movimento: fixar() }));
  const p = projecto([{ ...vazia("1"), movimento: fixar({ por: "davi", tipo: "golpe" }) }, { ...comCamaraParada(vazia("2")) }]);
  const q = comSaltos(p, { planos, cortes: 2 });
  assert.deepEqual(["1", "2", "3"].map((id) => doPlano(q, id)?.movimento?.por), ["davi", undefined, "montagem"]);
  const desfeito = projecto([], [{ id: "m", area: "movimento", estado: "desfeita", movimento: { clip_id: "3" } }]);
  assert.equal(doPlano(comSaltos(desfeito, { planos, cortes: 2 }), "3"), null);
  // Fazer o vídeo outra vez começa por tirar os de antes.
  assert.deepEqual(semCamaraLenta(q).imagem.clips.map((i) => i.clip_id), ["1", "2"]);
  assert.deepEqual([daMontagem(fixar())!.nome, daMontagem(fixar({ por: "ia" }))!.nome, daMontagem(fixar({ tipo: "golpe" }))], ["Um pouco mais perto", "Igual aos outros", null]);
});

test("dividir ou encurtar um plano à mão leva o recorte e a câmara com ele", () => {
  const p = projecto([{ ...vazia("2"), recorte: recorte(0.2), movimento: fixar() }]);
  const q = camaraAteAoFim(comClips(p, [clip("1", 0, 3000, 0), clip("2", 5000, 6000, 3000), clip("novo", 6000, 8000, 4000), clip("3", 9000, 12_000, 6000)] as never, false));
  for (const [id, fim] of [["2", 1000], ["novo", 2000]] as const) {
    const i = doPlano(q, id)!;
    assert.deepEqual([i.recorte, i.movimento!.quanto, i.movimento!.inicio_ms, i.movimento!.fim_ms], [recorte(0.2), 1.12, 0, fim]);
  }
});

test("a parte que o Davi escolhe vai de uma ponta à outra, e o que estava posto num sítio do quadro anda com ela", () => {
  const p = projecto();
  const c = clip("1", 0, 3000, 0);
  const meio = (sobra: number) => comParteEscolhida(p, c, 0, sobra)(vazia("1")).recorte!;
  assert.deepEqual([0, 0.5, 1].map((s) => meio(s).centro), [[0.1582, 0.5], [0.5, 0.5], [0.8418, 0.5]]);
  assert.equal(meio(0).por, "davi");
  // A unha estava posta ao meio do quadro; com a janela 10 % dele mais para a direita, passa a ficar 10 % mais à esquerda.
  const i = { ...vazia("1"), movimento: fixar({ por: "ia", foco: [0.5, 0.5], alvo: [0.5, 0.5] }) };
  const v = parteVista(p, c);
  const nova = comParteEscolhida(p, c, 0, 0.5 + (0.1 * v.parte[0]) / (1 - v.parte[0]))(i as never);
  assert.ok(Math.abs(nova.movimento!.alvo![0] - 0.4) < 2e-3 && nova.movimento!.alvo![1] === 0.5, String(nova.movimento!.alvo));
  assert.ok(Math.abs(doBrutoAoQuadro(parteVista(p, c, nova), [0.5, 0.5])[0] - nova.movimento!.alvo![0]) < 1e-9);
});

test("carregar no visor vai dar ao sítio certo do bruto, com o recorte", () => {
  const p = projecto([{ ...vazia("1"), recorte: recorte(0.25) }]);
  const [x, y, l, a] = caixaNoBruto(p, clip("1", 0, 3000, 0) as never, 0.5, 0.5, 0.1);
  assert.ok(Math.abs(x + l / 2 - 0.25) < 1e-3 && Math.abs(y + a / 2 - 0.5) < 1e-6);
});
