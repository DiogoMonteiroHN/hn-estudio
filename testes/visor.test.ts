// Visor: os pedaços partidos pelo que já há da cópia de um bruto comprido.
import assert from "node:assert/strict";
import { test } from "node:test";
import { andarUmaImagem, imagemEm, duracaoTotal, emPartes, parteDe, type Parte, type Pedaco } from "../src/ecras/corte/visorTempo.ts";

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

test("parado, o visor mostra a imagem que sai no vídeo (as contas de `contas`, em exportar.rs)", () => {
  const p = (bruto_id: string, entrada_ms: number, saida_ms: number, velocidade = 1) => ({ bruto_id, entrada_ms, saida_ms, velocidade });
  const ps = [p("a", 0, 417), p("b", 1013, 1590), p("a", 3000, 4133, 1.5)];
  const em = (t: number, fps: number) => {
    const x = imagemEm(ps, t, fps)!;
    return [x.indice, Math.round(x.no_bruto_ms * 10) / 10];
  };
  // A 30, o segundo plano começa na imagem 13 (433 ms, a mais próxima de 417); dentro da mesma imagem não muda nada.
  assert.deepEqual([em(432, 30), em(434, 30), em(460, 30)], [[0, 400.5], [1, 1029.8], [1, 1029.8]]);
  // A 25, começa na 10 (400 ms, antes dos 417): mostra a entrada, nunca o que vem antes dela.
  assert.deepEqual([em(399, 25), em(400, 25), em(441, 25)], [[0, 360.5], [1, 1013.5], [1, 1036.5]]);
  assert.deepEqual(em(1040, 25), [2, 3069.5], "com velocidade, anda 1,5 vezes");
  assert.equal(imagemEm([], 0, 30), null);
});

test("uma imagem de cada vez é uma imagem do vídeo, e não passa das pontas", () => {
  const ps = [{ bruto_id: "a", entrada_ms: 0, saida_ms: 1000, velocidade: 1 }];
  assert.deepEqual([0, 41, 960, 999].map((t) => andarUmaImagem(ps, t, 1, 25)), [40, 80, 960, 960]);
  assert.deepEqual([0, 41, 960].map((t) => andarUmaImagem(ps, t, -1, 25)), [0, 0, 920]);
  let t = 0;
  for (let i = 0; i < 18; i++) t = andarUmaImagem(ps, t, 1, 30);
  assert.equal(t, 600);
});
