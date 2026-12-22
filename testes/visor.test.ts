// Visor: os pedaços partidos pelo que já há da cópia de um bruto comprido.
import assert from "node:assert/strict";
import { test } from "node:test";
import { duracaoTotal, emPartes, parteDe, type Parte, type Pedaco } from "../src/ecras/corte/visorTempo.ts";

const p = (bruto_id: string, entrada_ms: number, saida_ms: number): Pedaco => ({ bruto_id, entrada_ms, saida_ms, velocidade: 1, clip_id: `${bruto_id}${entrada_ms}` });
const partes: Parte[] = [{ inicio_ms: 0, fim_ms: 30_160, url: "0" }, { inicio_ms: 30_160, fim_ms: 60_320, url: "1" }];
const de = (id: string) => (id === "longo" ? partes : []);

test("cada bocado começa em zero, e o que falta espera com o id do bruto", () => {
  const ps = [p("curto", 0, 5000), p("longo", 20_000, 40_000), p("longo", 55_000, 90_000), p("longo", 100_000, 101_000)];
  const r = emPartes(ps, de);
  assert.deepEqual(r.pedacos.map((x) => [x.bruto_id, x.entrada_ms, x.saida_ms]), [
    ["curto", 0, 5000], ["longo#0", 20_000, 30_160], ["longo#1", 0, 9840], ["longo#1", 24_840, 30_160], ["longo", 60_320, 90_000], ["longo", 100_000, 101_000],
  ]);
  assert.deepEqual(r.de, [0, 1, 1, 2, 2, 3]);
  assert.equal(duracaoTotal(r.pedacos), duracaoTotal(ps));
  assert.deepEqual(parteDe("longo#1"), { bruto_id: "longo", n: 1 });
  assert.equal(parteDe("longo"), null);
});

test("sem partes fica tudo como estava", () => {
  const ps = [p("longo", 20_000, 40_000)];
  assert.deepEqual(emPartes(ps, () => []).pedacos, ps);
});
