// Testes da edição à mão (node --test, sem dependências): npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import * as e from "../src/ecras/corte/edicao.ts";

type Clip = Parameters<typeof e.encostar>[0][number];
type Projecto = Parameters<typeof e.fatiaDe>[0];

const clip = (id: string, entrada_ms: number, saida_ms: number, velocidade = 1): Clip => ({ id, bruto_id: "a", entrada_ms, saida_ms, posicao_ms: 0, velocidade });
const linha = (...c: Clip[]) => e.encostar(c);
const ver = (v: Clip[] | null) => v?.map((c) => [c.id, c.entrada_ms, c.saida_ms, c.posicao_ms]) ?? null;
const projecto = (clips: Clip[]): Projecto =>
  ({
    brutos: [{ id: "a" }],
    linha_do_tempo: { editada_a_mao: false, faixas: [{ id: "v1", tipo: "video", nome: "", clips, mudo: false }, { id: "m1", tipo: "audio", nome: "", clips: [], mudo: false }] },
    legendas: { textos: [], blocos: [] },
    imagem: { clips: [] },
    corte: { transcricoes: [], sugestoes: [{ id: "s", estado: "pendente" }] },
  }) as unknown as Projecto;

test("dividir no cursor, também em câmara lenta, e recusar junto às pontas", () => {
  const v = linha(clip("1", 0, 2000), clip("2", 5000, 7000, 0.5));
  assert.deepEqual(ver(e.dividir(v, 3000, () => "n")), [["1", 0, 2000, 0], ["2", 5000, 5500, 2000], ["n", 5500, 7000, 3000]]);
  assert.equal(e.dividir(v, 2050, () => "n"), null);
  assert.equal(e.dividir(v, 1900, () => "n"), null);
  assert.equal(e.dividir(v, 99_999, () => "n"), null);
});

test("apagar e mover não deixam buracos", () => {
  const v = linha(clip("1", 0, 1000), clip("2", 2000, 4000), clip("3", 5000, 6000));
  assert.deepEqual(ver(e.apagar(v, "2")), [["1", 0, 1000, 0], ["3", 5000, 6000, 1000]]);
  assert.deepEqual(ver(e.mover(v, "3", 0)), [["3", 5000, 6000, 0], ["1", 0, 1000, 1000], ["2", 2000, 4000, 2000]]);
  assert.deepEqual(e.mover(v, "1", 9).map((c) => c.id), ["2", "3", "1"]);
});

test("aparar fica dentro do bruto e nunca faz um pedaço curto demais", () => {
  const v = linha(clip("1", 1000, 2000), clip("2", 0, 500));
  assert.deepEqual(ver(e.aparar(v, "1", { entrada_ms: -500 }, 9000)), [["1", 0, 2000, 0], ["2", 0, 500, 2000]]);
  assert.deepEqual(ver(e.aparar(v, "1", { saida_ms: 99_000 }, 9000))![0], ["1", 1000, 9000, 0]);
  assert.deepEqual(ver(e.aparar(v, "1", { entrada_ms: 1990 }, 9000))![0], ["1", 1800, 2000, 0]);
  assert.deepEqual(ver(e.aparar(v, "1", { saida_ms: 900 }, 9000))![0], ["1", 1000, 1200, 0]);
  assert.deepEqual(ver(e.apararNoCursor(v, 400, "entrada")), [["1", 1400, 2000, 0], ["2", 0, 500, 600]]);
  assert.deepEqual(ver(e.apararNoCursor(v, 400, "saida")), [["1", 1000, 1400, 0], ["2", 0, 500, 400]]);
  assert.equal(e.apararNoCursor(v, 900, "entrada"), null);
});

test("o texto novo reparte-se pelas palavras, que mantêm os tempos", () => {
  const d = e.distribuir;
  assert.deepEqual(d(["o", "jel", "seca"], "o gel seca"), ["o", "gel", "seca"]);
  assert.deepEqual(d(["o", "jel", "seca"], "o gel UV seca"), ["o", "gel UV", "seca"]);
  assert.deepEqual(d(["o", "hum", "gel"], "o gel"), ["o", "", "gel"]);
  assert.deepEqual(d(["o", "gel"], "olha o gel bem"), ["olha o", "gel bem"]);
  assert.deepEqual(d(["o", "gel UV", "seca"], "o gel seca"), ["o", "gel", "seca"]);
  assert.deepEqual(d(["um", "dois"], "três"), ["três", ""]);
  assert.deepEqual(d(["um", "dois"], "  "), ["", ""]);
  // Nada se perde nem se repete, seja qual for a mudança.
  const s = ["a", "b", "a", "c", "b", "d"];
  let x = 7;
  const acaso = (n: number) => (x = (x * 1103515245 + 12345) % 2147483648) % n;
  for (let k = 0; k < 2000; k++) {
    const antigas = Array.from({ length: 1 + acaso(4) }, () => s[acaso(6)]);
    const novo = Array.from({ length: acaso(6) }, () => s[acaso(6)]).join(" ");
    const r = d(antigas, novo);
    assert.equal(r.length, antigas.length);
    assert.equal(r.filter(Boolean).join(" "), novo, `${antigas} → ${novo}`);
  }
});

test("corrigir uma legenda, e voltar ao que se ouviu", () => {
  const o = ["o", "jel"].map((ouvido, i) => ({ bruto_id: "a", inicio_ms: i * 300, ouvido }));
  const t = e.corrigirLegenda([{ bruto_id: "b", inicio_ms: 300, ouvido: "x", texto: "y" }], o, ["o", "jel"], "o gel");
  assert.deepEqual(t.map((c) => [c.bruto_id, c.inicio_ms, c.texto]), [["b", 300, "y"], ["a", 300, "gel"]]);
  assert.deepEqual(e.corrigirLegenda(t, o, ["o", "gel"], "o jel").map((c) => [c.bruto_id, c.texto]), [["b", "y"], ["a", "jel"]], "fica escrita como se ouviu");
});

test("analisar de novo: as correcções reencaixam ou são devolvidas para avisar", () => {
  const tr = (feita_em: string, ...ps: [string, number][]) =>
    [{ bruto_id: "a", feita_em, palavras: ps.map(([texto, inicio_ms]) => ({ texto, inicio_ms, fim_ms: inicio_ms + 200, confianca: null })) }] as unknown as Projecto["corte"]["transcricoes"];
  const cs = [
    { bruto_id: "a", inicio_ms: 1000, ouvido: "jel", texto: "gel" },
    { bruto_id: "a", inicio_ms: 5000, ouvido: "onha", texto: "unha" },
  ];
  const antes = tr("1", ["jel", 1000], ["onha", 5000]);
  const r = e.reencaixarTextos(cs, antes, tr("2", ["Jel,", 1080], ["unha", 5000]));
  assert.deepEqual(r.textos.map((c) => [c.inicio_ms, c.texto]), [[1080, "gel"]]);
  assert.deepEqual(r.perdidas.map((c) => c.texto), ["unha"]);
  assert.deepEqual(e.reencaixarTextos([{ ...cs[1], texto: "onha" }], antes, tr("2", ["unha", 5000])), { textos: [], perdidas: [] }, "uma que está como se ouviu não é correcção");
  // O Claude corrigiu o texto da mesma audição: os tempos são os mesmos e nada se perde.
  assert.equal(e.reencaixarTextos(cs, antes, tr("1", ["gel", 1000], ["unha", 5000])).textos.length, 2);
});

test("desfazer e refazer repõem clips, textos e decisões", () => {
  const p0 = projecto(linha(clip("1", 0, 2000), clip("2", 5000, 7000)));
  const p1 = e.comClips(p0, e.apagar(e.clipsDeVideo(p0), "1"), true);
  const p2 = { ...p1, corte: { ...p1.corte, sugestoes: p1.corte.sugestoes.map((s) => ({ ...s, estado: "aceite" as const })) } };
  let h = e.registar(e.HISTORICO_VAZIO, { nome: "apagar", antes: e.fatiaDe(p0), depois: e.fatiaDe(p1) });
  h = e.registar(h, { nome: "aceitar", antes: e.fatiaDe(p1), depois: e.fatiaDe(p2) });
  h = e.registar(h, { nome: "nada", antes: e.fatiaDe(p2), depois: e.fatiaDe(p2) });
  assert.equal(h.feitos.length, 2);
  const a = e.andarNoHistorico(JSON.parse(JSON.stringify(p2)), h, "desfazer")!;
  const b = e.andarNoHistorico(a.p, a.h, "desfazer")!;
  assert.deepEqual(e.fatiaDe(b.p), e.fatiaDe(p0));
  assert.equal(e.andarNoHistorico(b.p, b.h, "desfazer"), null);
  const c = e.andarNoHistorico(b.p, b.h, "refazer")!;
  assert.deepEqual([c.nome, e.clipsDeVideo(c.p).length, c.p.linha_do_tempo.editada_a_mao], ["apagar", 1, true]);
  // O projecto mudou por outro lado: não se repõe nada por cima.
  assert.equal(e.andarNoHistorico(e.comClips(b.p, [], true), b.h, "refazer"), null);
});

test("desfazer tira o título que o clique escreveu, e guarda o desenho para não voltar sozinho", () => {
  const abertura = { ligado: false, texto: "", imagem: null, desenho: null };
  const p0 = { ...projecto(linha(clip("1", 0, 2000))), motion: { abertura } } as unknown as Projecto;
  const p1 = { ...p0, motion: { abertura: { ...abertura, ligado: true, texto: "Título" } } } as unknown as Projecto;
  const h = e.registar(e.HISTORICO_VAZIO, { nome: "título", antes: e.fatiaDe(p0), depois: e.fatiaDe(p1) });
  const desenhado = { ...p1, motion: { abertura: { ...p1.motion.abertura, imagem: "t.png", desenho: "d" } } } as unknown as Projecto;
  assert.deepEqual(e.andarNoHistorico(desenhado, h, "desfazer")!.p.motion.abertura, { ...abertura, imagem: "t.png", desenho: "d" });
  // O nome em baixo também; o desenho dele refaz-se.
  const nome = { ligado: true, texto: "Ana Sousa", imagem: "n.png", desenho: "n" };
  const [n0, n1] = [nome, { ...nome, texto: "Ana Souza" }].map((x) => ({ ...p0, motion: { abertura, nome: x } }) as unknown as Projecto);
  const hn = e.registar(e.HISTORICO_VAZIO, { nome: "Pedido: o nome é Ana Souza", antes: e.fatiaDe(n0), depois: e.fatiaDe(n1) });
  assert.deepEqual(e.andarNoHistorico(n1, hn, "desfazer")!.p.motion.nome, { ...nome, desenho: null });
});

test("a cor avançada e os efeitos acompanham os clips e desfazem-se com eles", () => {
  const efeitos = (clip_id: string, tempo_ms = 0) => ({ clip_id, nitidez: 10, camadas: [{ id: "k", chaves: [{ tempo_ms }] }], luz: [{ zona: "unha", chaves: [{ tempo_ms }] }] });
  const com = (p: Projecto) => ({ ...p, imagem: { clips: [efeitos("1", 1500)] } }) as unknown as Projecto;
  const p = com(projecto(linha(clip("1", 0, 4000), clip("2", 5000, 7000))));
  // Dividir: a segunda metade fica com o mesmo, e o keyframe continua no mesmo instante do vídeo.
  const d = e.comClips(p, e.dividir(e.clipsDeVideo(p), 1000, () => "n")!, true);
  assert.deepEqual(d.imagem.clips, [efeitos("1", 1500), efeitos("n", 500)]);
  // O movimento de câmara também: a segunda metade continua-o de onde ia, sem saltar.
  const aMexer = { ...p, imagem: { clips: [{ ...efeitos("1"), movimento: { inicio_ms: 0, fim_ms: 4000 } }] } } as unknown as Projecto;
  const partido = e.comClips(aMexer, e.dividir(e.clipsDeVideo(aMexer), 1000, () => "n")!, true);
  assert.deepEqual(partido.imagem.clips.map((x) => [x.movimento?.inicio_ms, x.movimento?.fim_ms]), [[0, 4000], [-1000, 3000]]);
  // E as marcas do foco.
  const comFoco = { ...p, imagem: { clips: [{ ...efeitos("1"), separacao: { foco: { chaves: [{ tempo_ms: 1500, onde: null }] } } }] } } as unknown as Projecto;
  const outro = e.comClips(comFoco, e.dividir(e.clipsDeVideo(comFoco), 1000, () => "n")!, true);
  assert.deepEqual(outro.imagem.clips.map((x) => x.separacao?.foco?.chaves[0].tempo_ms), [1500, 500]);
  // Apagar leva-os; desfazer trá-los de volta.
  const a = e.comClips(p, e.apagar(e.clipsDeVideo(p), "1"), true);
  assert.deepEqual(a.imagem.clips, []);
  assert.deepEqual(e.porFatia(a, e.fatiaDe(p)).imagem, p.imagem);
  // Montado outra vez, com ids novos: herda quem mostra o mesmo trecho; outro bruto não herda nada.
  const m = e.comClips(p, linha(clip("x", 200, 3000), { ...clip("y", 0, 900), bruto_id: "b" }), false);
  assert.deepEqual(m.imagem.clips, [efeitos("x", 1300)]);
  // Dois clips a mostrar o mesmo (o recorte que abre um anúncio e o plano de onde sai): dividido, cada bocado fica com o do clip onde estava.
  const dois = { ...projecto(linha(clip("r", 1000, 2500), clip("p", 0, 4000))), imagem: { clips: [efeitos("r"), { ...efeitos("p"), nitidez: 20 }] } } as unknown as Projecto;
  const nitidez = (ms: number) => e.comClips(dois, e.dividir(e.clipsDeVideo(dois), ms, () => "n")!, true).imagem.clips.find((x) => x.clip_id === "n")?.nitidez;
  assert.deepEqual([nitidez(700), nitidez(1500 + 1700)], [10, 20]);
  // Um plano que volta com outro nome não fica com o recorte apertado de quem abre; um pedaço desse recorte, sim.
  const abre = { ...efeitos("r"), movimento: { tipo: "abrir", inicio_ms: 0, fim_ms: 1500 } };
  const so = { ...projecto(linha(clip("r", 1000, 2500), clip("2", 8000, 9000))), imagem: { clips: [abre] } } as unknown as Projecto;
  assert.deepEqual(e.comClips(so, linha(clip("r", 1000, 2500), clip("p", 0, 4000)), false).imagem.clips.map((x) => x.clip_id), ["r"]);
  assert.deepEqual(e.comClips(so, e.dividir(e.clipsDeVideo(so), 700, () => "n")!, true).imagem.clips.map((x) => x.clip_id), ["r", "n"]);
  // Mudar só a imagem entra no desfazer.
  assert.equal(e.iguais(e.fatiaDe(p), e.fatiaDe({ ...p, imagem: { clips: [] } })), false);
});

test("desfazer a montagem da IA leva os «hum» que ela decidiu e traz as perguntas de antes; refazer trá-los", () => {
  const sug = (id: string, tipo: string, estado: string, inicio_ms = 2000, fim_ms = 3000) => ({ id, tipo, estado, bruto_id: "a", inicio_ms, fim_ms });
  const com = (clips: Clip[], ...sugestoes: object[]) => ({ ...projecto(clips), corte: { transcricoes: [], sugestoes } }) as unknown as Projecto;
  const de = (p: Projecto) => p.corte.sugestoes.map((s) => [s.id, s.estado]);
  // A montagem refaz as que estavam por decidir, com outros nomes.
  const p0 = com(linha(clip("1", 0, 8000)), sug("x1", "pausa", "pendente"), sug("x2", "pausa", "pendente", 5000, 6000));
  const p1 = com(linha(clip("1", 0, 2000), clip("2", 3000, 8000)), sug("y1", "pausa", "aceite"), sug("h", "hesitacao", "aceite", 2900, 3400), sug("y2", "pausa", "pendente", 5000, 5900));
  const h = e.registar(e.HISTORICO_VAZIO, { nome: "montar", antes: e.fatiaDe(p0), depois: e.fatiaDe(p1) });
  const a = e.andarNoHistorico(JSON.parse(JSON.stringify(p1)), h, "desfazer")!;
  assert.deepEqual(de(a.p), [["y2", "pendente"], ["x1", "pendente"]], "a segunda já cá está, refeita");
  const b = e.andarNoHistorico(a.p, a.h, "refazer")!;
  assert.deepEqual(de(b.p).filter(([, x]) => x === "aceite"), [["y1", "aceite"], ["h", "aceite"]]);
  // De um bruto que entretanto se tirou, não volta nada: o projecto deixava de se gravar.
  const semBruto = { ...a.p, brutos: [] } as unknown as Projecto;
  assert.ok(!de(e.andarNoHistorico(semBruto, a.h, "refazer")!.p).some(([id]) => id === "h"));
});

/** Um vídeo com música, título, legendas e cartão do fim, e um passo de cada vez. */
const completo = () => {
  const p = projecto(linha(clip("1", 0, 10_000))) as unknown as Record<string, never> & Projecto;
  p.linha_do_tempo.faixas[1] = { ...p.linha_do_tempo.faixas[1], musica: { caminho: "/x.mp3", nome: "x", duracao_ms: 60_000, inicio_no_ficheiro_ms: 48_000, entrada_ms: 1000, saida_ms: 800, volume_db: -10, baixar_db: 12, subir_db: 8 } } as never;
  return { ...p, legendas: { textos: [], blocos: [], estilo: { tamanho_px: 60 } }, motion: { fecho: { ligado: false, duracao_ms: 2400, texto: "", texto_2: "" }, pecas: [] }, ritmo: { ficheiro: "/x.mp3", acertos: [], compassos: [{ ms: 0, db: 1 }] } } as unknown as Projecto;
};
const musicaDe = (p: Projecto) => p.linha_do_tempo.faixas.find((f) => f.musica);
const comNaMusica = (p: Projecto, m: object, faixa: object = {}) => ({ ...p, linha_do_tempo: { ...p.linha_do_tempo, faixas: p.linha_do_tempo.faixas.map((f) => (f.musica ? { ...f, ...faixa, musica: { ...f.musica, ...m } } : f)) } }) as Projecto;
const passo = (h: Parameters<typeof e.registar>[0], antes: Projecto, depois: Projecto) => e.registar(h, { nome: "Pedido", antes: e.fatiaDe(antes), depois: e.fatiaDe(depois) });

test("afinar à mão o que se pediu por palavras não impede de desfazer, nem deita fora os passos", () => {
  const p = completo();
  const baixa = comNaMusica(p, { volume_db: -13 });
  const h = passo(e.HISTORICO_VAZIO, p, baixa);
  assert.equal(musicaDe(e.andarNoHistorico(baixa, h, "desfazer")!.p)!.musica!.volume_db, -10);
  assert.equal(musicaDe(e.andarNoHistorico(comNaMusica(baixa, { volume_db: -15 }), h, "desfazer")!.p)!.musica!.volume_db, -15, "a régua ficou");
  const comEstilo = (q: Projecto, x: object) => ({ ...q, legendas: { ...q.legendas, estilo: { ...q.legendas.estilo, ...x } } });
  const sem = comEstilo(p, { ligadas: false });
  const volta = e.andarNoHistorico(comEstilo(sem, { tamanho_px: 76 }), passo(e.HISTORICO_VAZIO, p, sem), "desfazer")!.p;
  assert.deepEqual([volta.legendas.estilo.ligadas, volta.legendas.estilo.tamanho_px], [true, 76]);
});

test("desfazer o cartão do fim desliga-o, ainda que se tenha escrito nele depois", () => {
  const p = completo();
  const fecho = (q: Projecto, x: object) => ({ ...q, motion: { ...q.motion, fecho: { ...q.motion.fecho, ...x } } });
  const ligado = comNaMusica(fecho(p, { ligado: true }), { inicio_no_ficheiro_ms: 45_600 });
  const h = passo(e.HISTORICO_VAZIO, p, ligado);
  const q = e.andarNoHistorico(fecho(ligado, { texto: "Segue-nos" }), h, "desfazer")!.p;
  assert.deepEqual([q.motion.fecho.ligado, q.motion.fecho.texto, musicaDe(q)!.musica!.inicio_no_ficheiro_ms], [false, "Segue-nos", 48_000]);
  const escrito = fecho(ligado, { texto: "Junho em Braga" });
  assert.equal(e.andarNoHistorico(escrito, passo(h, ligado, escrito), "desfazer")!.p.motion.fecho.texto, "");
});

test("tirar ou trocar a música desfaz-se inteiro: o ficheiro, o volume, o sítio e o que se contou nela", () => {
  const p = comNaMusica(completo(), { volume_db: -14 }, { mudo: true });
  const sem = { ...p, linha_do_tempo: { ...p.linha_do_tempo, faixas: p.linha_do_tempo.faixas.filter((f) => !f.musica) }, ritmo: { ...p.ritmo, ficheiro: null, compassos: [] } } as Projecto;
  const limpo = (x: Projecto) => JSON.parse(JSON.stringify(x));
  assert.deepEqual(limpo(e.andarNoHistorico(sem, passo(e.HISTORICO_VAZIO, p, sem), "desfazer")!.p), limpo(p));
  const outra = { ...comNaMusica(p, { caminho: "/y.mp3", volume_db: -10, inicio_no_ficheiro_ms: 0 }), ritmo: { ...p.ritmo, ficheiro: "/y.mp3", compassos: [{ ms: 0, db: 5 }] } } as Projecto;
  assert.deepEqual(limpo(e.andarNoHistorico(outra, passo(e.HISTORICO_VAZIO, p, outra), "desfazer")!.p), limpo(p));
});
