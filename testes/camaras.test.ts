// Várias câmaras: as contas do ecrã. Os mesmos casos que em src-tauri/src/camaras/testes.rs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { calados, imagemDoPlano, vistas } from "../src/ecras/camaras/camaras.ts";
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
