// Envato: o que se propõe, o que nunca se gera, o custo, e o que entra no projecto.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const pasta = mkdtempSync(join(tmpdir(), "hn-envato-"));
let t: any;
let x: any;
let r: any;
before(async () => {
  const src = (f: string) => fileURLToPath(new URL(`../src/ecras/${f}`, import.meta.url));
  await build({ entryPoints: { termos: src("envato/termos.ts"), entrar: src("envato/entrar.ts"), ritmo: src("ritmo/ritmo.ts") }, bundle: true, format: "esm", platform: "node", outdir: pasta, outExtension: { ".js": ".mjs" }, logLevel: "error" });
  [t, x, r] = await Promise.all(["termos", "entrar", "ritmo"].map((f) => import(pathToFileURL(join(pasta, `${f}.mjs`)).href)));
});
after(() => rmSync(pasta, { recursive: true, force: true }));

const clip = (id: string, entrada_ms: number, posicao_ms: number, velocidade = 1) => ({ id, bruto_id: "b", entrada_ms, saida_ms: entrada_ms + 2000 * velocidade, posicao_ms, velocidade });
const projecto = (m: object = {}): any => ({
  brutos: [{ id: "b", nome: "Fala.mp4", original: { caminho: "/d/Fala.mp4" } }], sons: [],
  linha_do_tempo: { editada_a_mao: false, faixas: [{ id: "v1", tipo: "video", nome: "Vídeo 1", mudo: false, clips: [clip("c1", 5000, 0), clip("c2", 1000, 2000, 2)] }] },
  ritmo: { origem: null, licenca: null, fontes: [] }, ...m,
});
const D = { licenca: "LIC-1", certificado: "/c.pdf", feito_com_ia: true };

test("cada objectivo tem o que propor em tudo o que se procura", () => {
  const fichas: { codigo: string }[] = JSON.parse(readFileSync(new URL("../src-tauri/src/ia/objectivos.json", import.meta.url), "utf8"));
  for (const codigo of [...fichas.map((f) => f.codigo), "", "um que ainda não existe"])
    for (const uso of ["musica", "efeito", "video", "imagem"] as const) assert.ok(t.termosPara(codigo, uso).length > 0, `${codigo} ${uso}`);
});

test("o que se propõe procurar nunca é uma das coisas que se filmam", () => {
  for (const codigo of ["tecnica", "produto", "falar", "aula", "promocao", "evento", "testemunho", "humor", "aviso", "outro"])
    for (const uso of ["video", "imagem"] as const) for (const x of t.termosPara(codigo, uso)) assert.equal(t.nuncaSeGera(uso, `${x.nome} ${x.texto}`), null, x.texto);
});

test("nunca se geram unhas, produto, resultado, cor nem pessoas; o ambiente e a voz passam", () => {
  const nao: [string, string][] = [["Unhas de Natal", "unhas"], ["close up of NAILS", "unhas"], ["frasco na neve", "produto"], ["antes e depois", "resultado"], ["a cor do verão", "cor"], ["uma mulher na praia", "pessoas"], ["mãos ao sol", "pessoas"], ["crianças a brincar", "pessoas"]];
  for (const [texto, que] of nao) for (const uso of ["video", "imagem"] as const) assert.equal(t.nuncaSeGera(uso, texto), que, texto);
  for (const texto of ["neve a cair num pinhal", "luzes desfocadas", "mármore claro", "corredor de um hotel vazio", "manhã no mar"]) assert.equal(t.nuncaSeGera("video", texto), null, texto);
  for (const uso of ["voz", "musica", "efeito"] as const) assert.equal(t.nuncaSeGera(uso, "as tuas unhas, a tua cor"), null);
});

test("o custo diz-se antes, e sem créditos que cheguem não se deixa gerar", () => {
  assert.deepEqual(t.fraseDoCusto({ creditos: 20, restam: 274 }), { texto: "Gasta 20 créditos da tua conta Envato. Ficas com 254.", chega: true });
  assert.deepEqual(t.fraseDoCusto({ creditos: 20, restam: 5 }), { texto: "Isto custa 20 créditos e só tens 5 créditos.", chega: false });
  assert.equal(t.fraseDoCusto({ creditos: null, restam: 0 }).chega, false);
  for (const c of [null, { creditos: null, restam: null }]) {
    assert.equal(t.fraseDoCusto(c).chega, true);
    assert.match(t.fraseDoCusto(c).texto, /Quantos, ela não disse/);
  }
});

test("um efeito cai no instante do cursor e anda com o plano", () => {
  const p = projecto();
  assert.deepEqual(x.ondeCai(p, 500, null, 400), { clip_id: "c1", no_bruto_ms: 5500 });
  const onde = x.ondeCai(p, 3000, null, 400)!; // a meio do segundo, que vai ao dobro da velocidade
  assert.deepEqual(onde, { clip_id: "c2", no_bruto_ms: 3000 });
  assert.equal(x.ondeToca(p, onde), 3000);
  p.linha_do_tempo.faixas[0].clips[1].posicao_ms = 500;
  assert.equal(x.ondeToca(p, onde), 1500);
  assert.equal(x.ondeToca(p, { clip_id: "saiu", no_bruto_ms: 0 }), null);
  assert.deepEqual(x.ondeCai(p, null, p.linha_do_tempo.faixas[0].clips[1], 400), { clip_id: "c2", no_bruto_ms: 1000 });
  assert.equal(x.ondeCai(projecto({ linha_do_tempo: { faixas: [] } }), 0, null, 400), null);
});

test("com o cursor no fim do vídeo, o efeito acaba com ele em vez de ficar onde nunca toca", () => {
  const p = projecto(); // dois planos de 2 s: acaba aos 4000 ms
  const ultimo = p.linha_do_tempo.faixas[0].clips[1];
  for (const cursor of [4000, 3967, 9000]) for (const clip of [ultimo, p.linha_do_tempo.faixas[0].clips[0], null]) assert.equal(x.ondeToca(p, x.ondeCai(p, cursor, clip, 800)), 3200, `${cursor}`);
  assert.equal(x.ondeToca(p, x.ondeCai(p, 3500, null, 800)), 3500, "com vídeo à frente, começa onde se pediu");
  assert.equal(x.ondeToca(p, x.ondeCai(p, 4000, ultimo, 60_000)), 0, "mais comprido do que o vídeo: desde o princípio");
});

test("o som leva origem, licença, certificado e «feito com IA», e o Entregar avisa", () => {
  const g = { caminho: "/e/Sino.wav", nome: "Sino.wav", duracao_ms: 400 };
  const s = x.somSolto("s", "efeito", g, { clip_id: "c1", no_bruto_ms: 5000 }, D);
  assert.deepEqual([s.tipo, s.origem, s.licenca, s.certificado, s.feito_com_ia], ["efeito", "envato", "LIC-1", "/c.pdf", true]);
  assert.equal(x.somSolto("s", "voz", g, { clip_id: "c1", no_bruto_ms: 0 }, D).tipo, "voz");
  assert.deepEqual(r.avisosDasFontes(projecto({ sons: [s] })), ["Há som feito com IA («Sino»): põe o rótulo de IA ao publicar."]);
  assert.match(r.avisosDasFontes(projecto({ sons: [{ ...s, licenca: null, feito_com_ia: false }] }))[0], /efeito «Sino» não tem licença escrita/);
});

test("o certificado fica com o vídeo e com a música, e um projecto antigo não muda por causa dele", () => {
  const p = projecto();
  p.ritmo.fontes = [{ bruto_id: "b", origem: "artlist", licenca: "Pro", feito_com_ia: false }];
  assert.equal(r.comFontes(p, []), p);
  const q = r.comFontes(p, [{ caminho: "/d/Fala.mp4", origem: "envato", ...D }]);
  assert.deepEqual(q.ritmo.fontes, [{ bruto_id: "b", origem: "envato", ...D }]);
});

test("o material deles sem etiqueta de cor é de ecrã; o que a traz fica como está", () => {
  const b = (curva: string | null): any => ({ media: { cor: { curva, gamut: null, fonte: null } } });
  assert.equal(x.comCorDeEcra(b(null)).media.cor.curva, "rec709");
  assert.equal(x.comCorDeEcra(b("hlg")).media.cor.curva, "hlg");
  assert.deepEqual(x.trechoDeAmbiente(12_000), { inicio_ms: 0, fim_ms: 4000 });
  assert.deepEqual(x.trechoDeAmbiente(1500), { inicio_ms: 0, fim_ms: 1500 });
});

test("o que se gera pede-se no formato do vídeo onde entra", async () => {
  const { formatoDe } = await import("../src/ecras/envato/termos.ts");
  assert.deepEqual([[1080, 1920], [1080, 1350], [1920, 1080], [1080, 1080]].map(([largura, altura]) => formatoDe({ largura, altura })), ["9:16", "9:16", "16:9", "1:1"]);
});
