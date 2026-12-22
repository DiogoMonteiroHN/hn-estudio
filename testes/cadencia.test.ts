// As imagens por segundo do vídeo final (node --test): npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { cadenciaAoImportar, escolherCadencia, fraseDaCadencia, mudarDestino, outraCadencia, porCadencia } from "../src/ecras/corte/cadencia.ts";

type P = Parameters<typeof cadenciaAoImportar>[0];
const bruto = (fps: number, segundos: number, d = 1) => ({ id: `${fps}`, media: { fps_num: fps, fps_den: d, duracao_ms: segundos * 1000 } });
const destino = (codigo: string, fps = 30) => ({ codigo, nome: codigo, largura: 1080, altura: 1920, fps }) as P["destino"];
const projecto = (codigo: string, brutos: unknown[], cadencia_por: string | undefined = "auto", clips: unknown[] = []) =>
  ({ destino: destino(codigo), cadencia_por, brutos, linha_do_tempo: { faixas: [{ tipo: "video", clips }] } }) as unknown as P;
const sai = (p: P) => cadenciaAoImportar(p).destino.fps;

test("o vídeo segue o que se filmou, onde o destino aceita", () => {
  assert.deepEqual([bruto(25, 9), bruto(50, 9), bruto(30, 9), bruto(60000, 9, 1001), bruto(24000, 9, 1001)].map((b) => sai(projecto("reels", [b]))), [25, 25, 30, 30, 30]);
  assert.deepEqual(["reels", "stories", "tiktok", "shorts", "youtube", "feed", "meta", "aula", "novo"].map((c) => sai(projecto(c, [bruto(25, 9)]))), [25, 25, 25, 25, 25, 30, 30, 25, 30]);
  assert.equal(sai(projecto("reels", [{ id: "x", media: { duracao_ms: 1 } }])), 30, "sem se saber a do bruto, fica a 30");
});

test("misturados, manda a que tem mais tempo de vídeo, e diz-se", () => {
  const p = cadenciaAoImportar(projecto("reels", [bruto(30, 5), bruto(25, 3), bruto(50, 4)]));
  assert.equal(p.destino.fps, 25);
  assert.match(fraseDaCadencia(p), /25 imagens por segundo, como a maior parte/);
});

test("um projecto antigo, já com cortes, ou com a escolha do Davi não muda ao importar", () => {
  const antigo = projecto("reels", [bruto(25, 9)]);
  delete antigo.cadencia_por;
  assert.equal(cadenciaAoImportar(antigo), antigo);
  assert.equal(sai(projecto("reels", [bruto(25, 9)], "auto", [{ id: "c" }])), 30);
  assert.equal(sai(escolherCadencia(projecto("reels", [bruto(25, 9)]), 30)), 30);
  assert.equal(mudarDestino(antigo, destino("tiktok")).destino.fps, 30, "nem ao mudar de destino");
});

test("mudar de destino acerta a cadência, e a escolha do Davi fica onde se aceita", () => {
  const p = cadenciaAoImportar(projecto("reels", [bruto(50, 9)]));
  const meta = mudarDestino(p, destino("meta"));
  assert.deepEqual([meta.destino.codigo, meta.destino.fps, mudarDestino(meta, destino("tiktok")).destino.fps], ["meta", 30, 25]);
  assert.match(fraseDaCadencia(meta), /não encontrámos escrito que meta aceite 25/);
  // Cada ficheiro sai com a cadência do seu destino, e só isso: cortes, batidas e legendas são os mesmos objectos.
  const { destino: a, ...antes } = p;
  const { destino: b, ...depois } = meta;
  assert.ok(a !== b && Object.keys(antes).every((k) => antes[k as keyof typeof antes] === depois[k as keyof typeof depois]));
  assert.deepEqual([outraCadencia(p), outraCadencia(meta), outraCadencia(projecto("reels", [bruto(30, 9)]))], [30, null, null]);
  assert.equal(outraCadencia(escolherCadencia(p, 30)), 25, "e volta-se atrás");
  const davi = escolherCadencia(projecto("reels", [bruto(30, 9)]), 25);
  assert.deepEqual([mudarDestino(davi, destino("youtube")).destino.fps, mudarDestino(davi, destino("feed")).destino.fps], [25, 30]);
  assert.equal(porCadencia(meta, { fps: 25, por: "davi" }).destino.fps, 30, "o desfazer também não põe 25 onde não se aceita");
});
