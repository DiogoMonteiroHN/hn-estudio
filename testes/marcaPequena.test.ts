// A marca pequena durante o vídeo todo (node --test): npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { deveEstarLigada, medirLogo, mudarMarca } from "../src/ecras/motion/marcaPequena.ts";
import { legendasDoVideo, MARCA, ocupadoEmBaixo, sitioDaMarca, sitioLivre } from "../src/ecras/motion/sitio.ts";
import { aparencia, camadasDoMotion } from "../src/ecras/motion/tempos.ts";

type P = Parameters<typeof deveEstarLigada>[0];
const parado = { ligado: false, inicio_ms: 0, duracao_ms: 2500, texto: "", imagem: null };
const clip = { id: "1", bruto_id: "b", entrada_ms: 0, saida_ms: 6000, posicao_ms: 0, velocidade: 1 };
const projecto = (motion: object = {}, mais: object = {}) => ({
  destino: { largura: 1080, altura: 1920, fps: 25 }, linha_do_tempo: { faixas: [{ tipo: "video", mudo: false, clips: [clip] }] },
  imagem: { clips: [], transicoes: [] }, corte: { transcricoes: [] }, legendas: { estilo: { margem_fundo_pct: 25, tamanho_px: 64 }, textos: [] },
  motion: { abertura: parado, nome: parado, fecho: parado, ...motion }, ...mais,
}) as unknown as P;
const dita = (texto: string) => ({ corte: { transcricoes: [{ bruto_id: "b", palavras: [{ texto, inicio_ms: 1000, fim_ms: 1300 }] }] } });

test("liga-se sozinha onde o objectivo a pede, e a última palavra é do Davi", () => {
  const p = projecto();
  assert.deepEqual([deveEstarLigada(p, true, true), deveEstarLigada(p, false, true)], [true, false]);
  assert.equal(deveEstarLigada(p, true, false), false, "sem se saber a marca, podia sair o nome de outra");
  const daIa = mudarMarca(p, { ligado: true, por: "ia" });
  assert.deepEqual([deveEstarLigada(daIa, true, false), deveEstarLigada(daIa, false, true)], [true, false], "o Hub falhar não a tira; mudar o objectivo sim");
  assert.equal(deveEstarLigada(mudarMarca(p, { ligado: false, por: "davi" }), true, true), false);
  assert.equal(deveEstarLigada(mudarMarca(p, { ligado: true, por: "davi" }), false, false), true);
  assert.equal(deveEstarLigada(projecto({}, { linha_do_tempo: { faixas: [] } }), true, true), false, "ainda não há vídeo");
});

test("está do princípio ao fim, menos quando se lê o nome, e por baixo do fecho", () => {
  const p = projecto({ marca: { ligado: true, imagem: "m.png" }, nome: { ...parado, ligado: true, imagem: "n.png", inicio_ms: 2000 }, fecho: { ...parado, ligado: true, imagem: "f.png", duracao_ms: 2000 } });
  const v = camadasDoMotion(p, 6000);
  assert.deepEqual(v.map((c) => c.imagem), ["m.png", "n.png", "f.png"], "a ordem é a de quem tapa quem");
  assert.deepEqual([0, 1000, 3000, 5000, 7900].map((t) => aparencia(v[0], t)?.opacidade ?? 0), [1, 1, 0, 1, 1]);
  assert.deepEqual(camadasDoMotion(projecto({ marca: { ligado: false, imagem: "m.png" } }), 6000), []);
});

test("fica à esquerda, por cima do que as redes tapam e das legendas que houver", () => {
  const q = { l: 1080, a: 1920 };
  const calado = sitioDaMarca(q, MARCA, legendasDoVideo(projecto()));
  assert.ok(calado.x < 120 && calado.y + MARCA.a <= 1536 && calado.y > 1300);
  const comFala = projecto({ marca: { ligado: true } }, dita("Olá"));
  const y = sitioDaMarca(q, MARCA, legendasDoVideo(comFala)).y;
  assert.ok(y + MARCA.a < 1920 * 0.75 - 2 * 64 * 1.25, "as duas linhas de legenda ficam livres");
  // Uma frase empurrada para baixo pelo produto não lhe cai em cima.
  const frase = { l: 400, a: 160 };
  const s = sitioLivre(q, frase, [0, 0, 1, 0.4], ocupadoEmBaixo(comFala));
  assert.ok(s.livre && s.y + frase.a <= y);
  assert.equal(legendasDoVideo(projecto({}, { ...dita("Olá"), legendas: { estilo: { margem_fundo_pct: 25, tamanho_px: 64 }, textos: [{ bruto_id: "b", inicio_ms: 1000, texto: "" }] } })), 0, "uma palavra apagada não é legenda");
});

test("um logótipo com fundo não serve: em branco era uma mancha", () => {
  const imagem = (cheio: (x: number, y: number) => boolean) => Array.from({ length: 20 * 10 * 4 }, (_, i) => (i % 4 === 3 && cheio(((i - 3) / 4) % 20, Math.floor(i / 80)) ? 255 : 0));
  assert.deepEqual(medirLogo(imagem((x, y) => x >= 5 && x < 15 && (y === 2 || y === 6)), 20, 10), { x: 5, y: 2, l: 10, a: 5 }, "sem as margens vazias");
  assert.equal(medirLogo(imagem(() => true), 20, 10), null);
  assert.equal(medirLogo(imagem((x, y) => x > 4 && x < 15 && y > 1 && y < 8), 20, 10), null, "uma placa no meio também é fundo");
  assert.equal(medirLogo(imagem(() => false), 20, 10), null);
});
