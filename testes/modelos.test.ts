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
  const outfile = join(pasta, "tudo.mjs");
  const contents = ["ecras/modelos/medir", "ecras/modelos/partes", "ecras/modelos/lista", "ecras/modelos/deFabrica", "lingua/lingua"].map((f) => `export * from "./${f}";`).join("");
  await build({ stdin: { contents, resolveDir: fileURLToPath(new URL("../src", import.meta.url)), loader: "ts" }, outfile, bundle: true, format: "esm", logLevel: "silent" });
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
      const [, , largura, altura] = arte().find((p: any) => p.id === l.id)!.limites;
      assert.ok(Math.abs(l.limites[2] / l.limites[3] - largura / altura) < 1e-9);
    }
});

test("a mesma medida deixa tudo onde estava", () => {
  for (const l of m.passarParaMedida(arte(), STORY, STORY)) l.limites.forEach((v: number, i: number) => assert.ok(Math.abs(v - arte().find((p: any) => p.id === l.id)!.limites[i]) < 1e-9));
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

test("o texto pousado numa faixa anda com ela; uma moldura à volta de tudo não leva nada", () => {
  const faixa = [{ id: 1, papel: "preso", limites: [90, 860, 900, 300] }, { id: 2, papel: "texto", limites: [140, 890, 800, 240] }];
  for (const para of [STORY, DEITADA, { largura: 1080, altura: 1080 }, { largura: 2160, altura: 2700 }]) {
    const [f, t] = m.passarParaMedida(faixa, POST, para);
    [50, 30].forEach((v, i) => assert.ok(Math.abs(t.limites[i] - f.limites[i] - v * f.escala) < 1e-9));
    assert.equal(t.escala, f.escala);
  }
  const moldura = [{ id: 1, papel: "preso", limites: [40, 40, 1000, 1270] }, faixa[1]];
  assert.deepEqual(m.passarParaMedida(moldura, POST, DEITADA)[1], m.passarParaMedida([faixa[1]], POST, DEITADA)[0]);
});

test("um preço num selo que sai um pouco do cartão fica no selo", () => {
  const arte = [{ id: 1, papel: "preso", limites: [90, 800, 900, 400] }, { id: 2, papel: "preso", limites: [600, 1120, 300, 160] }, { id: 3, papel: "texto", limites: [640, 1130, 220, 60] }];
  for (const para of [POST, DEITADA, { largura: 1080, altura: 1080 }]) {
    const [, selo, preco] = m.passarParaMedida(arte, STORY, para);
    [40, 10].forEach((v, i) => assert.ok(Math.abs(preco.limites[i] - selo.limites[i] - v * selo.escala) < 1e-9));
  }
  // Todo dentro do cartão, o selo anda com ele, e o preço com o selo.
  const dentro = [arte[0], { ...arte[1], limites: [600, 1000, 300, 160] }, { ...arte[2], limites: [640, 1010, 220, 60] }];
  const [c, s, p] = m.passarParaMedida(dentro, STORY, DEITADA);
  assert.ok(Math.abs(s.limites[1] - c.limites[1] - 200 * c.escala) < 1e-9 && Math.abs(p.limites[1] - s.limites[1] - 10 * s.escala) < 1e-9);
});

test("um texto por baptizar guarda a marcação quando as letras mudam, mas só no mesmo trabalho", () => {
  const texto = (t: string) => ({ id: 5, nome: t, tipo: "texto", limites: [0, 0, 100, 20], dentroDe: null, preso: false, texto: t });
  const logo = (nome: string) => ({ id: 2, nome, tipo: "outra", limites: [0, 0, 50, 50], dentroDe: null, preso: true });
  const v1 = m.partesDoModelo([texto("Preço 25 €"), logo("Logótipo")], STORY).map((p: any) => (p.id === 5 ? m.marcar(p, false) : p));
  assert.equal(m.comoEstava(m.partesDoModelo([texto("Preço 30 €"), logo("Logótipo")], STORY), v1)[0].muda, false);
  assert.equal(m.comoEstava(m.partesDoModelo([texto("Outra coisa"), logo("Selo")], STORY), v1)[0].muda, true);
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

// ── Partes, lista e modelos do programa ──
const T0 = { transparencia: false, pixeis: false, posicao: false, tudo: false };
const camada = (id: number, tipo: string, nome: string, limites: number[] | null, mais: object = {}) => ({ id, tipo, nome, limites, visivel: true, trancas: T0, ...mais }) as never;

test("as partes de um trabalho: o que muda e o que fica preso", () => {
  const folha = { largura: 1080, altura: 1920 };
  const vistas = m.partesDaFoto([
    camada(9, "ajuste", "Curvas", null),
    camada(8, "objecto", "Logótipo", [80, 80, 200, 80]),
    camada(7, "texto", "Título", [90, 300, 900, 200], { texto: { texto: "Olá", naoCabe: true } }),
    camada(6, "objecto", "Fotografia", [-200, 700, 1600, 900], { visto: [140, 700, 800, 900] }),
    camada(5, "texto", "Escondido", [0, 0, 10, 10], { visivel: false, texto: { texto: "x", naoCabe: false } }),
    camada(4, "grupo", "Rodapé", [90, 1700, 900, 100], { filhas: [camada(3, "texto", "Linha", [100, 1710, 300, 60], { texto: { texto: "y", naoCabe: false } })] }),
    camada(1, "cor", "Fundo", null, { cor: "#ffffff" }),
  ]);
  const partes = m.partesDoModelo(vistas, folha);
  assert.deepEqual(partes.map((p: any) => [p.id, p.papel, p.muda]), [[8, "preso", false], [7, "texto", true], [6, "imagem", true], [4, "preso", false], [3, "texto", true], [1, "fundo", true]]);
  // Anda o grupo inteiro, não o que tem dentro; e de uma fotografia com máscara conta o que se vê.
  const medir = m.paraMedir(vistas, partes, folha);
  assert.deepEqual(medir.map((p: any) => p.id), [8, 7, 6, 4, 1]);
  assert.deepEqual(medir.find((p: any) => p.id === 6)?.limites, [140, 700, 800, 900]);
  // Soltar uma imagem trata-a como fotografia; prendê-la, como o logótipo.
  assert.equal(m.marcar(partes[0], true).papel, "imagem");
  assert.equal(m.marcar(partes[2], false).papel, "preso");
  assert.equal(m.marcar(partes[5], false).papel, "fundo");
});

test("a medida de uma folha", () => {
  assert.equal(m.medidaDaFolha({ largura: 2160, altura: 3840 }), "story");
  assert.equal(m.medidaDaFolha({ largura: 300, altura: 400 }), null);
});

test("procurar e filtrar: os do programa aparecem em qualquer marca", () => {
  const ficha = { ferramenta: "foto", medidas: ["story"] };
  const lista = [{ chave: "a", de: "computador", nome: "Promoção de curso", marca: "x", ficha }, { chave: "b", de: "programa", nome: "Só texto", marca: null, ficha }, { chave: "c", de: "equipa", nome: "Curso", marca: "y", ficha: null }] as never;
  const f = { nome: "", marca: "", medida: "", ferramenta: "" } as const;
  assert.deepEqual(m.filtrar(lista, { ...f, nome: "promocao" }).map((x: any) => x.chave), ["a"]);
  assert.deepEqual(m.filtrar(lista, { ...f, marca: "x" }).map((x: any) => x.chave), ["a", "b"]);
  assert.deepEqual(m.filtrar(lista, { ...f, medida: "post" }), []);
  assert.deepEqual(m.filtrar(lista, f).length, 3);
  assert.equal(m.nomeDaCopia("Curso", ["Curso"], "cópia"), "Curso (cópia)");
  assert.equal(m.nomeDaCopia("Curso", ["Curso (cópia)"], "cópia"), "Curso (cópia 2)");
});

test("os modelos do programa são neutros e passam para todas as medidas sem nada por cima de nada", () => {
  const t = (c: string) => m.traduzir("pt", c);
  for (const f of m.DE_FABRICA) {
    const { ficha, marca } = f.cartao(t);
    assert.equal(marca, null);
    assert.ok(ficha.miniatura.startsWith("data:image/svg+xml"));
    const caixas = f.passos(t).filter((p: any) => p.id !== "layer.setProps").map((p: any) => p.params.box ?? p.params.rect);
    const partes = ficha.partes.map((p: any, i: number) => ({ id: p.id, papel: p.papel, limites: caixas[i] }));
    const vista = (l: any[], larg: number, alt: number) => ({ largura: larg, altura: alt, letras: [], partes: l.map((d) => ({ id: d.id, limites: d.limites, dentroDe: null })) });
    for (const para of [POST, STORY, DEITADA, { largura: 1080, altura: 1080 }]) {
      const depois = m.passarParaMedida(partes, f.folha, para);
      const avisos = m.avisosDe(vista(depois, para.largura, para.altura), { antes: { ...f.folha, partes }, partes: ficha.partes });
      // Uma fotografia que enche a folha perde sempre um bocado: isso avisa-se, e é o único aviso.
      assert.deepEqual(avisos.filter((a: any) => a.tipo !== "imagem_cortada" || ficha.partes[a.id].tipo !== "imagem"), [], `${f.id} em ${para.largura}×${para.altura}`);
    }
  }
});

test("um texto que não cabe avisa-se sempre: dentro de um grupo, ou posto à mão depois", () => {
  const antes = { largura: 1080, altura: 1920, partes: [{ id: 4, papel: "preso", limites: [90, 1700, 900, 100] }] };
  const partes = [{ id: 4, nome: "Rodapé", tipo: "outra", papel: "preso", muda: false }];
  const p = (id: number, dentroDe: number | null, naoCabe: boolean) => ({ id, dentroDe, naoCabe, limites: [90, 1700, 900, 100] });
  const a = { largura: 1080, altura: 1920, letras: [], partes: [p(4, null, false), p(3, 4, true), p(12, null, true)] };
  assert.deepEqual(m.avisosDe(a, { antes, partes }), [{ tipo: "texto_nao_cabe", id: 3 }, { tipo: "texto_nao_cabe", id: 12 }]);
});

test("um grupo com tudo escondido e um texto em branco têm sítio: andam com a medida", () => {
  const texto = { texto: { texto: "", naoCabe: false } };
  const dentro = [camada(2, "pixeis", "Selo", [100, 1700, 200, 100], { visivel: false }), camada(3, "texto", "Preço", [400, 1700, 300, 80], { visivel: false, ...texto })];
  assert.deepEqual(m.sitioDe(camada(1, "grupo", "Promoção", null, { filhas: dentro })), [100, 1700, 600, 100]);
  assert.deepEqual(m.sitioDe(camada(4, "texto", "Data", [0, 0, 0, 0], { visto: [300, 1700, 0, 0], ...texto })), [300, 1700, 0, 0]);
  // Toda escondida pela máscara: vale o sítio da própria camada.
  assert.deepEqual(m.sitioDe(camada(5, "objecto", "Retrato", [10, 20, 300, 400], { visto: [0, 0, 0, 0] })), [10, 20, 300, 400]);
});

test("numa arte muito comprida, o que estava à esquerda continua à esquerda", () => {
  const partes = [900, 1400, 1900].map((x, id) => ({ id, papel: "texto", limites: [x, 200, 200, 60] }));
  for (const [de, para, eixo] of [[{ largura: 3000, altura: 500 }, { largura: 1080, altura: 1350 }, 0], [{ largura: 500, altura: 3000 }, { largura: 1920, altura: 1080 }, 1]] as const) {
    const v = m.passarParaMedida(partes.map((p) => ({ ...p, limites: eixo ? [200, p.limites[0], 60, 60] : p.limites })), de, para);
    const centros = v.map((l: any) => l.limites[eixo] + l.limites[eixo + 2] / 2);
    assert.ok(centros[0] < centros[1] && centros[1] < centros[2], centros.join(" "));
  }
});
