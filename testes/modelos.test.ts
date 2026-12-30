// Passar uma arte de uma medida para outra: nada se estica, o logótipo fica no canto, e avisa-se do que ficou pior.
import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const pasta = mkdtempSync(join(tmpdir(), "hn-modelos-"));
let m: any;
before(async () => {
  const outfile = join(pasta, "medir.mjs");
  await build({ entryPoints: [fileURLToPath(new URL("../src/ecras/modelos/medir.ts", import.meta.url))], outfile, bundle: true, format: "esm", logLevel: "silent" });
  m = await import(pathToFileURL(outfile).href);
});
after(() => rmSync(pasta, { recursive: true, force: true }));

const STORY = { largura: 1080, altura: 1920 };
const POST = { largura: 1080, altura: 1350 };
const DEITADA = { largura: 1920, altura: 1080 };
const arte = () => [
  { id: 1, papel: "fundo", limites: [0, 0, 1080, 1920] },
  { id: 2, papel: "imagem", limites: [240, 700, 600, 800] },
  { id: 3, papel: "texto", limites: [90, 250, 900, 260] },
  { id: 4, papel: "preso", limites: [64, 64, 160, 80] },
  { id: 5, papel: "texto", limites: [340, 1756, 400, 100] },
];
const de = (lugares: any[], id: number) => lugares.find((l) => l.id === id);

test("nenhuma parte muda de forma, em medida nenhuma", () => {
  for (const para of [POST, DEITADA, { largura: 1080, altura: 1080 }, STORY])
    for (const l of m.passarParaMedida(arte(), STORY, para)) {
      const [, , largura, altura] = arte().find((p) => p.id === l.id)!.limites;
      assert.ok(Math.abs(l.limites[2] / l.limites[3] - largura / altura) < 1e-9);
    }
});

test("a mesma medida deixa tudo onde estava", () => {
  for (const l of m.passarParaMedida(arte(), STORY, STORY)) l.limites.forEach((v: number, i: number) => assert.ok(Math.abs(v - arte().find((p) => p.id === l.id)!.limites[i]) < 1e-9));
});

test("do story para o post: o logótipo fica no canto e do mesmo tamanho, e a linha de baixo à mesma distância do fim", () => {
  const l = m.passarParaMedida(arte(), STORY, POST);
  assert.deepEqual(de(l, 4).limites, [64, 64, 160, 80]);
  const [, y, , a] = de(l, 5).limites;
  assert.equal(POST.altura - y - a, STORY.altura - 1756 - 100);
});

test("o que estava por baixo continua por baixo, e o que cabe não sai da folha", () => {
  const folhas = [STORY, POST, DEITADA, { largura: 1080, altura: 1080 }];
  for (const origem of folhas) for (const para of folhas) {
    const pilha = [];
    for (let y = 0; y + 80 <= origem.altura; y += 20) pilha.push({ id: y, papel: "texto", limites: [250, y, 700, 80] });
    const l = m.passarParaMedida(pilha, origem, para);
    l.forEach((p: any, i: number) => {
      if (i) assert.ok(p.limites[1] >= l[i - 1].limites[1] - 1e-9, `${origem.altura}→${para.altura}: ${p.id}`);
      const [x, y, larg, alt] = p.limites;
      assert.ok(x >= 0 && y >= 0 && x + larg <= para.largura + 1e-9 && y + alt <= para.altura + 1e-9);
    });
  }
});

test("o fundo enche a folha toda", () => {
  for (const para of [POST, DEITADA]) {
    const [x, y, l, a] = de(m.passarParaMedida(arte(), STORY, para), 1).limites;
    assert.ok(x <= 0 && y <= 0 && x + l >= para.largura - 1e-6 && y + a >= para.altura - 1e-6);
  }
});

test("avisa do que ficou cortado, fora ou por cima, e não do que já estava assim", () => {
  const ver = (depois: any[], naoCabem: number[] = [], antes: any[] = arte()) => m.avisosDaMedida(antes, STORY, depois, POST, naoCabem);
  const igual = (id: number, limites: number[]) => ({ id, limites });
  assert.deepEqual(ver([igual(2, [240, 1000, 600, 700])]), [{ tipo: "imagem_cortada", id: 2, parte: 0.5 }]);
  assert.deepEqual(ver([igual(3, [90, 1300, 900, 260])]), [{ tipo: "texto_fora", id: 3 }]);
  assert.deepEqual(ver([igual(4, [-80, 64, 160, 80])]), [{ tipo: "preso_fora", id: 4 }]);
  assert.deepEqual(ver([igual(2, [240, 400, 600, 800]), igual(3, [90, 250, 900, 260])]), [{ tipo: "sobrepostos", id: 2, com: 3 }]);
  assert.deepEqual(ver([igual(3, [90, 250, 900, 260])], [3]), [{ tipo: "texto_nao_cabe", id: 3 }]);
  const jaFora = [{ id: 2, papel: "imagem", limites: [-300, 700, 600, 600] }];
  assert.deepEqual(ver([igual(2, [-300, 300, 600, 600])], [], jaFora), []);
  assert.deepEqual(ver([igual(4, [64, 64, 160, 80])]), []);
});
