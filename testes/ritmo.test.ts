// Ritmo · contas das batidas no ecrã e o desfazer dos cortes com a música. Junta-se com o esbuild (vem com o vite).
import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { instanteAgora } from "../src/ecras/corte/visorTempo.ts";

const pasta = mkdtempSync(join(tmpdir(), "hn-ritmo-"));
let r: any;
let e: any;
let m: any;
let o: any;
let d: any;
before(async () => {
  const src = (f: string) => fileURLToPath(new URL(`../src/ecras/${f}`, import.meta.url));
  await build({ entryPoints: { ritmo: src("ritmo/ritmo.ts"), edicao: src("corte/edicao.ts"), musica: src("corte/musicaNoVisor.ts"), objectivos: src("ritmo/objectivos.ts"), desenho: src("ritmo/desenhoNoVisor.ts") }, bundle: true, format: "esm", platform: "node", outdir: pasta, outExtension: { ".js": ".mjs" }, logLevel: "error" });
  r = await import(pathToFileURL(join(pasta, "ritmo.mjs")).href);
  e = await import(pathToFileURL(join(pasta, "edicao.mjs")).href);
  d = await import(pathToFileURL(join(pasta, "desenho.mjs")).href);
  o = await import(pathToFileURL(join(pasta, "objectivos.mjs")).href);
  m = await import(pathToFileURL(join(pasta, "musica.mjs")).href);
});
after(() => rmSync(pasta, { recursive: true, force: true }));

const batidas = (n: number, de = 100, passo = 500) => Array.from({ length: n }, (_, i) => de + i * passo);
const ritmo = (m = {}) => ({
  ficheiro: "m.mp3", bpm: 120, batidas_ms: batidas(17), fortes_ms: batidas(5, 100, 2000), manda: "misto", encaixar: true, acertos: [],
  receita_id: null, origem: null, licenca: null, ...m,
});
const projecto = (duracoes: number[], m = {}, inicio = 0): any => {
  let t = 0;
  const clips = duracoes.map((d, i) => ({ id: `c${i}`, bruto_id: "a", entrada_ms: 0, saida_ms: d, posicao_ms: (t += d) - d, velocidade: 1 }));
  return {
    linha_do_tempo: { editada_a_mao: false, faixas: [{ id: "v1", tipo: "video", clips }, { id: "m1", tipo: "audio", clips: [], musica: { caminho: "m.mp3", inicio_no_ficheiro_ms: inicio } }] },
    ritmo: ritmo(m), legendas: { textos: [] }, corte: { sugestoes: [] },
  };
};

test("as batidas na linha do tempo contam a partir de onde a música começa", () => {
  const v = r.batidasNaLinha(projecto([1000, 1110], {}, 100));
  assert.deepEqual(v.map((b: any) => b.ms), [0, 500, 1000, 1500, 2000]);
  assert.deepEqual(v.map((b: any) => b.forte), [true, false, false, false, true]);
  assert.deepEqual(v.map((b: any) => b.corte), [false, false, true, false, false], "o corte aos 1000 está na batida; o dos 2110 não");
  assert.deepEqual(r.batidasNaLinha(projecto([1000], { ficheiro: "outra.mp3" })), [], "as batidas são de outra música");
});

test("metade, dobro e «a forte é aqui»", () => {
  const m = r.metade(ritmo());
  assert.deepEqual([m.bpm, m.batidas_ms.slice(0, 3), m.fortes_ms.slice(0, 2)], [60, [100, 1100, 2100], [100, 4100]]);
  const d = r.dobro(ritmo());
  assert.deepEqual([d.bpm, d.batidas_ms.slice(0, 3), d.fortes_ms.slice(0, 2)], [240, [100, 350, 600], [100, 1100]]);
  assert.deepEqual(r.metade(d).batidas_ms, ritmo().batidas_ms);
  const f = r.forteAqui(ritmo(), 1130);
  assert.deepEqual(f.fortes_ms, [1100, 3100, 5100, 7100]);
  assert.equal(r.compassoDe(f), 4);
  // A forte não é a primeira batida: a metade continua a passar por ela.
  assert.ok(r.metade(r.forteAqui(ritmo(), 600)).batidas_ms.includes(600));
  assert.equal(r.compassoDe({ batidas_ms: batidas(9), fortes_ms: batidas(3, 100, 1500) }), 3);
});

test("desfazer os cortes com a música não deita fora a contagem, e escolher música não estraga os passos de antes", () => {
  const antes = projecto([1000, 1000], { ficheiro: null, bpm: null, batidas_ms: [], fortes_ms: [], encaixar: false });
  const cortado = { ...antes, linha_do_tempo: projecto([900, 1000]).linha_do_tempo };
  let h = e.registar(e.HISTORICO_VAZIO, { nome: "Aparar", antes: e.fatiaDe(antes), depois: e.fatiaDe(cortado) });
  // Chega a contagem (fora do histórico) e depois os cortes com a música.
  const contado = { ...cortado, ritmo: ritmo({ encaixar: false }) };
  const encaixado = { ...contado, linha_do_tempo: projecto([600, 1500]).linha_do_tempo, ritmo: ritmo({ acertos: [{ clip_id: "c0", antes: [0, 900], depois: [0, 600] }] }) };
  h = e.registar(h, { nome: "Cortes com a música", antes: e.fatiaDe(contado), depois: e.fatiaDe(encaixado) });
  const um = e.andarNoHistorico(encaixado, h, "desfazer");
  assert.equal(um.nome, "Cortes com a música");
  assert.deepEqual([um.p.ritmo.encaixar, um.p.ritmo.batidas_ms.length, um.p.ritmo.acertos], [false, 17, []]);
  const dois = e.andarNoHistorico(um.p, um.h, "desfazer");
  assert.equal(dois?.nome, "Aparar");
  assert.equal(dois.p.ritmo.batidas_ms.length, 17);
});

test("desfazer «Metade» repõe as batidas", () => {
  const p = projecto([1000]);
  const q = { ...p, ritmo: r.metade(p.ritmo) };
  const h = e.registar(e.HISTORICO_VAZIO, { nome: "Metade", antes: e.fatiaDe(p), depois: e.fatiaDe(q) });
  assert.deepEqual(e.andarNoHistorico(q, h, "desfazer").p.ritmo, p.ritmo);
});

test("desfazer «Começar na batida» repõe o sítio onde a música começava", () => {
  const [p, q] = [projecto([1000, 1000], {}, 0), projecto([800, 1200], {}, 100)];
  const h = e.registar(e.HISTORICO_VAZIO, { nome: "Começar na batida", antes: e.fatiaDe(p), depois: e.fatiaDe(q) });
  assert.deepEqual(e.andarNoHistorico(q, h, "desfazer").p, p);
});

test("avisa da licença por escrever e da imagem feita com IA, só do que está no vídeo", () => {
  const p = projecto([1000], { origem: null, licenca: null, fontes: [] });
  p.linha_do_tempo.faixas[1] = { ...p.linha_do_tempo.faixas[1], musica: { caminho: "m.mp3", nome: "Leve.mp3", inicio_no_ficheiro_ms: 0 } };
  p.brutos = [{ id: "a", nome: "Neve.mp4", original: { caminho: "/d/Neve.mp4" } }, { id: "b", nome: "Outro.mp4", original: { caminho: "/d/Outro.mp4" } }];
  assert.deepEqual(r.avisosDasFontes(p).length, 1);
  assert.match(r.avisosDasFontes(p)[0], /música «Leve» não tem licença escrita/);
  const itens = [
    { caminho: "/d/Neve.mp4", origem: "artlist", licenca: "Pro", feito_com_ia: true },
    { caminho: "/d/Outro.mp4", origem: "envato", licenca: null, feito_com_ia: true }, // não está na linha do tempo
    { caminho: "m.mp3", origem: "artlist", licenca: "Social", feito_com_ia: false },
  ];
  const q = r.comFontes(p, itens);
  assert.deepEqual([q.ritmo.origem, q.ritmo.licenca, q.ritmo.fontes.length], ["artlist", "Social", 2]);
  const avisos = r.avisosDasFontes(q);
  assert.equal(avisos.length, 2);
  assert.match(avisos[0], /«Social» do Artlist, que não cobre anúncios pagos/);
  assert.match(avisos[1], /imagem feita com IA \(«Neve»\).*rótulo/);
  assert.equal(r.comFontes(q, itens), q, "sem nada a mudar devolve o mesmo projecto");
  // Importado do sítio para onde mudou: continua a ser o mesmo, com o rótulo de IA.
  const mudou = { ...p, brutos: [{ ...p.brutos[0], original: { caminho: "/e/Neve.mp4" } }] };
  assert.equal(r.comFontes(mudou, [{ ...itens[0], mudou_para: "/e/Neve.mp4" }]).ritmo.fontes[0].feito_com_ia, true);
  assert.equal(r.comFontes(p, [{ ...itens[0], caminho: "/x.mp4", origem: "outra", mudou_para: "/d/Neve.mp4" }, itens[0]]).ritmo.fontes[0].origem, "artlist", "o que lá está agora ganha");
  // Saiu um bruto do projecto: a fonte dele também.
  assert.deepEqual(r.comFontes({ ...q, brutos: [q.brutos[0]] }, itens).ritmo.fontes.map((f: any) => f.bruto_id), ["a"]);
  // Com a música em mudo não há licença a pedir.
  q.ritmo.licenca = null;
  assert.equal(r.avisosDasFontes(q).length, 2);
  q.linha_do_tempo.faixas[1].mudo = true;
  assert.equal(r.avisosDasFontes(q).length, 1);
  // O «Outro» passa a ver-se por cima, sem se ouvir: também pede licença e rótulo.
  q.linha_do_tempo.faixas[0].clips[0].por_cima = { bruto_id: "b", inicio_ms: 0 };
  assert.match(r.avisosDasFontes(q)[0], /«Outro» não tem licença escrita/);
  assert.match(r.avisosDasFontes(q)[1], /\(«Neve», «Outro»\)/);
});

test("uma origem que já não se escolhe continua à vista no ficheiro que a tem, e só nele", () => {
  assert.equal(r.nomeDaOrigem("artlist"), "Artlist");
  assert.deepEqual(r.origensPara("artlist").map((o) => o.id), ["artlist", "envato", "hub", "outra"]);
  for (const g of [null, "envato"]) assert.deepEqual(r.origensPara(g).map((o) => o.id), ["envato", "hub", "outra"]);
});

test("aberturas e línguas: o nome do ficheiro diz qual é e avisa quando ninguém leu", () => {
  const p = projecto([1000, 1000, 1000], { versoes: { aberturas: ["c2", "c1"], linguas: ["es"], traducoes: [] } });
  const nome = (abertura: string | null, lingua: string, por_ler = false) => r.nomeDaVersao("Peça", p, { abertura, lingua, por_ler });
  assert.equal(nome(null, "pt"), "Peça");
  assert.equal(nome("c2", "pt"), "Peça · abertura 2");
  assert.equal(nome("c1", "es", true), "Peça · abertura 3 · espanhol (por ler)");
  assert.equal(nome(null, "es"), "Peça · espanhol");
});

test("corrigir uma frase obriga a lê-la outra vez, e guardar uma língua não toca nas outras", () => {
  const t = (lingua: string) => ({ lingua, lida_por: "Ana", frases: [{ chave: "k", original: "Olá", texto: "Hola" }, { chave: "j", original: "Cor", texto: "Color" }] });
  const p = projecto([1000], { versoes: { aberturas: [], linguas: ["es"], traducoes: [t("fr"), t("es")] } });
  assert.equal(r.corrigirFrase(p, "es", "k", "Olá", "Hola"), p, "sem mudança não perde quem leu");
  const q = r.corrigirFrase(p, "es", "k", "Olá", "Buenas");
  const es = q.ritmo.versoes.traducoes.find((x: any) => x.lingua === "es");
  assert.deepEqual([es.lida_por, es.frases.map((f: any) => f.texto)], [null, ["Buenas", "Color"]]);
  assert.deepEqual(q.ritmo.versoes.traducoes.find((x: any) => x.lingua === "fr"), t("fr"));
});

test("a música que arranca 0,1 s atrasada está no sítio ao fim de um segundo, sem passar para o outro lado", () => {
  for (const inicio of [0.1, -0.1, 0.19]) {
    let falta = inicio;
    for (let i = 0; i < 60; i++) falta -= (m.velocidadeDaMusica(falta) - 1) / 60;
    assert.ok(Math.abs(falta) <= (Math.abs(inicio) > 0.15 ? 0.06 : 0.03) && falta * inicio >= 0, `de ${inicio} s ficou a ${falta}`);
  }
  assert.equal(m.velocidadeDaMusica(0.01), 1);
});

test("a música acerta com o vídeo mesmo quando o ecrã demora a desenhar", () => {
  /** Ao fim de 4 s: o vídeo e a música andam sempre, e o acerto só corre `demora` ms depois de se ler o vídeo. */
  const ficaA = (demora: number, conta: boolean) => {
    let [video, musica, ritmo] = [0, -100, 1];
    const passa = (ms: number) => { video += ms; musica += ms * ritmo; };
    for (let i = 0; i < 100; i++) {
      const lido = video;
      passa(demora);
      ritmo = m.velocidadeDaMusica(((conta ? instanteAgora(lido, 0, demora) : lido) - musica) / 1000);
      passa(40 - demora);
    }
    return Math.round(musica - video);
  };
  for (const demora of [0, 15, 35]) assert.ok(Math.abs(ficaA(demora, true)) <= 20, `com ${demora} ms ficou a ${ficaA(demora, true)}`);
  assert.ok(ficaA(35, false) < -45, "sem contar com a demora ficava atrás");
  assert.deepEqual([instanteAgora(1000, 50, 90), instanteAgora(1000, 90, 50), instanteAgora(1000, 0, 9000)], [1040, 1000, 1200]);
});

test("objectivo: por definir não propõe nada; com objectivo, os planos bons para abrir vêm à frente", () => {
  const p = { ...projecto([1000, 1000, 1000]), objectivo: { codigo: "", texto: "", por: "" }, som: { limpar: "nao", realcar: false } };
  const clips = p.linha_do_tempo.faixas[0].clips.map((c: any, i: number) => ({ ...c, entrada_ms: i * 1000, saida_ms: (i + 1) * 1000 }));
  p.ia = { planos: [{ bruto_id: "a", inicio_ms: 0, fim_ms: 1000, papel: "fala" }, { bruto_id: "a", inicio_ms: 2000, fim_ms: 3000, papel: "resultado" }] };
  const ordem = (q: any) => o.porInteresse(q, clips).map((x: any) => [x.clip.id, x.bom]);
  assert.equal(o.propostaPara(p), null);
  assert.equal(o.propostaPara({ ...p, objectivo: undefined }), null);
  assert.deepEqual(ordem(p), [["c0", false], ["c1", false], ["c2", false]]);
  const tecnica = { ...p, objectivo: { codigo: "tecnica" } };
  assert.deepEqual(ordem(tecnica), [["c2", true], ["c0", false], ["c1", false]]);
  assert.equal(o.propostaPara({ ...p, objectivo: { codigo: "aula" } }).receita, "casa-aula");
  assert.ok(o.somPorTocar(p) && !o.somPorTocar({ ...p, som: { limpar: "pouco", realcar: false } }));
});

test("o silêncio antes do corte cala depressa e volta mesmo no corte", () => {
  const v = (t: number) => d.volumeNoSilencio([[1910, 2000]], t);
  assert.deepEqual([v(1900), v(1910), v(2000), v(2100)], [1, 1, 1, 1]);
  assert.ok(v(1960) < 0.04 && v(1925) < 0.3 && v(1925) > 0.04);
});
