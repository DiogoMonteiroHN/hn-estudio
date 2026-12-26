// Trocar um plano, mudar-lhe o bocado ou mover o corte: o resto do vídeo não pode mexer.
import assert from "node:assert/strict";
import { test } from "node:test";
import { clipsDeVideo, duracaoDoClip, encostar } from "../src/ecras/corte/edicao.ts";
import { bocadosDoPlano, comMudanca, deslizar, folgaDoCorte, moverCorte, ondePodeComecar, trocarPlano } from "../src/ecras/corte/noMesmoSitio.ts";
import type { Clip, Projecto } from "../src/ecras/corte/projecto.ts";
import { ondeToca } from "../src/ecras/envato/entrar.ts";
import { avisosDaTroca, trazFala } from "../src/ecras/ia/avisosDaTroca.ts";
import { ondeFicamOsCapitulos } from "../src/ecras/ia/objectivos.ts";
import { comoEsta } from "../src/ecras/ia/passagens.ts";
import { ondeFicamAsPecas } from "../src/ecras/motion/tempos.ts";

const clip = (id: string, bruto_id: string, entrada_ms: number, saida_ms: number, mais: Partial<Clip> = {}): Clip => ({ id, bruto_id, entrada_ms, saida_ms, posicao_ms: 0, velocidade: 1, cor: null, ...mais });
const parado = { ligado: false, texto: "", texto_2: "", inicio_ms: 0, duracao_ms: 2500, imagem: null, desenho: null };
const imagem = (clip_id: string, mais: object = {}) => ({ clip_id, rodas: null, curvas: [[], [], [], []], uma_cor: null, nitidez: 0, cantos: 0, grao: 0, camadas: [], seguir: null, luz: [], movimento: null, ...mais });
const projecto = (clips: Clip[], mais: object = {}) =>
  ({
    id: "p", destino: { fps: 25, largura: 1080, altura: 1920 }, objectivo: { codigo: "produto" }, gravacoes: [],
    brutos: ["b0", "b1", "b2"].map((id) => ({ id, nome: id, media: { duracao_ms: 20_000, largura: 1080, altura: 1920 } })),
    imagem: { clips: [], transicoes: [] }, sons: [], ia: { decisoes: [], planos: [], frases: [], capitulos: [] },
    motion: { abertura: parado, nome: parado, fecho: parado, pecas: [] }, corte: { transcricoes: [], sugestoes: [] }, legendas: { textos: [], blocos: [] }, ritmo: { acertos: [], visual: {} },
    linha_do_tempo: { editada_a_mao: false, faixas: [{ id: "v", tipo: "video", nome: "Vídeo 1", clips: encostar(clips) }] }, ...mais,
  }) as unknown as Projecto;
const peca = (id: string, tipo: string, bruto_id: string, no_bruto_ms: number) => ({ id, tipo, bruto_id, no_bruto_ms, texto: "x", texto_2: "", ligado: true, duracao_ms: 900, por: "ia" });
const com = (p: Projecto, pecas: object[], ia: object = {}): Projecto => ({ ...p, motion: { ...p.motion, pecas }, ia: { ...p.ia, ...ia } }) as unknown as Projecto;
const som = (clip_id: string, no_bruto_ms: number) => ({ id: "s", tipo: "efeito", caminho: "/s", nome: "s", duracao_ms: 300, clip_id, no_bruto_ms, volume_db: 0 });

const total = (p: Projecto) => clipsDeVideo(p).reduce((t, c) => t + duracaoDoClip(c), 0);
const escrito = (p: Projecto) => ondeFicamAsPecas(p, total(p)).map((x) => [x.peca.id, x.inicio_ms]);
const outros = (p: Projecto, id: string) => clipsDeVideo(p).filter((c) => c.id !== id);
const TRES = [clip("A", "b0", 5000, 6200), clip("K", "b1", 0, 1200), clip("Z", "b2", 0, 1500)];

test("outro plano no lugar: a mesma duração, e nada muda nos outros", () => {
  for (let velocidade = 0.25; velocidade <= 4; velocidade += 0.15) {
    const p = projecto([TRES[0], clip("K", "b1", 0, 1200, { velocidade }), TRES[2]]);
    const q = trocarPlano(p, "K", { bruto_id: "b2", inicio_ms: 6000 });
    assert.equal(total(q), total(p));
    assert.deepEqual(outros(q, "K"), outros(p, "K"));
    assert.deepEqual([clipsDeVideo(q)[1].bruto_id, clipsDeVideo(q)[1].entrada_ms, q.linha_do_tempo.editada_a_mao], ["b2", 6000, true]);
  }
  const p = projecto(TRES);
  assert.equal(trocarPlano(p, "nao-ha", { bruto_id: "b2", inicio_ms: 0 }), p);
  assert.equal(trocarPlano(p, "K", { bruto_id: "nao-ha", inicio_ms: 0 }), p);
  // Pedido para lá do fim do ficheiro: encosta ao fim.
  assert.equal(clipsDeVideo(trocarPlano(p, "K", { bruto_id: "b2", inicio_ms: 19_900 }))[1].saida_ms, 20_000);
});

test("o que está escrito, os capítulos, os sons e a passagem ficam no instante em que estavam", () => {
  const passagem = { clip_id: "K", codigo: "movimento", duracao_ms: 300, por: "ia" };
  const decisoes = [{ id: "d", area: "passagem", estado: "feita", clip_ids: ["K"], sugestao_ids: [], ordem: [], passagem }];
  const base = com(projecto(TRES, { sons: [som("K", 1000)], imagem: { clips: [], transicoes: [passagem] } }), [peca("f", "frase", "b1", 0)], {
    decisoes, capitulos: [{ bruto_id: "b0", inicio_ms: 5000, titulo: "um" }, { bruto_id: "b1", inicio_ms: 0, titulo: "dois" }], frases: [{ bruto_id: "b1", inicio_ms: 300, titulo: "x" }],
  });
  const ver = (p: Projecto) => [escrito(p), ondeFicamOsCapitulos(p).map((x) => x.aos_ms), ondeToca(p, p.sons![0]), comoEsta(p, p.ia.decisoes[0])];
  const antes = ver(base);
  assert.deepEqual(antes, [[["f", 1200]], [0, 1200], 2200, "feita"]);
  // Um bocado do ficheiro do plano da frente, a menos de segundo e meio dele: era para lá que a frase saltava.
  for (const novo of [{ bruto_id: "b0", inicio_ms: 3600 }, { bruto_id: "b1", inicio_ms: 500 }, { bruto_id: "b2", inicio_ms: 6000 }]) {
    const q = trocarPlano(base, "K", novo);
    assert.deepEqual(ver(q), antes, JSON.stringify(novo));
    assert.deepEqual([q.ia.frases![0].bruto_id, q.ia.frases![0].inicio_ms], [novo.bruto_id, novo.inicio_ms + 300]);
  }
  assert.deepEqual(ver(deslizar(base, "K", 4000)), antes);
  // O nome é de quem se via: sai com essa imagem, e volta com ela.
  const comNome = com(base, [peca("n", "nome", "b1", 0)]);
  const semNome = trocarPlano(comNome, "K", { bruto_id: "b2", inicio_ms: 6000 });
  assert.deepEqual(escrito(semNome), []);
  assert.deepEqual(escrito(trocarPlano(semNome, "K", { bruto_id: "b1", inicio_ms: clipsDeVideo(base)[1].entrada_ms })), escrito(comNome));
});

test("o que se escolheu para a imagem que sai não passa; o aspecto do vídeo passa", () => {
  const movimento = { tipo: "aproximar", inicio_ms: 0, fim_ms: 1200, quanto: 1.1, foco: [0.2, 0.2], por: "davi" };
  const dela = imagem("K", { grao: 20, movimento, recorte: { centro: [0.2, 0.5], bruto_id: "b1", por: "ia" }, produto: [0, 0, 1, 1], seguir: { pontos: [] }, camadas: [{ id: "a", segue: true }, { id: "b", segue: false }] });
  const decisoes = [
    { id: "m", area: "movimento", estado: "feita", clip_ids: ["K"], sugestao_ids: [], movimento: { ...movimento, clip_id: "K" } },
    { id: "e", area: "enquadramento", estado: "feita", clip_ids: ["K", "Z"], sugestao_ids: [] },
    { id: "z", area: "movimento", estado: "feita", clip_ids: ["Z"], sugestao_ids: [], movimento: { ...movimento, clip_id: "Z" } },
  ];
  const p = com(projecto(TRES, { imagem: { clips: [dela, imagem("Z", { grao: 20 })], transicoes: [] } }), [], { decisoes });
  const q = trocarPlano(p, "K", { bruto_id: "b2", inicio_ms: 6000 });
  const nova = q.imagem.clips.find((x) => x.clip_id === "K")!;
  assert.deepEqual([nova.grao, nova.movimento, nova.recorte, nova.produto, nova.seguir, nova.camadas.map((x) => x.id)], [20, null, undefined, undefined, null, ["b"]]);
  assert.equal(q.imagem.clips.find((x) => x.clip_id === "Z"), p.imagem.clips[1]);
  assert.deepEqual(q.ia.decisoes.map((d) => [d.id, d.clip_ids]), [["e", ["Z"]], ["z", ["Z"]]]);
});

test("a cor que o vídeo tem em todos os planos passa para o que entra; a que é só deste, não", () => {
  const cor = { brilho: 5 } as unknown as Clip["cor"];
  const comCor = (...v: (Clip["cor"] | null)[]) => projecto(TRES.map((c, i) => ({ ...c, cor: v[i] ?? null })));
  const entra = (p: Projecto, bruto_id = "b2") => clipsDeVideo(trocarPlano(p, "K", { bruto_id, inicio_ms: 6000 }))[1].cor;
  assert.deepEqual(entra(comCor(cor, null, cor)), cor);
  assert.equal(entra(comCor(null, cor, null)), null);
  assert.equal(entra(comCor(cor, cor, null)), null);
  // Igual em planos de um ficheiro só: é o acerto daquele ficheiro, e não serve a outro.
  const doMesmo = projecto([{ ...TRES[0], cor }, TRES[1], clip("Z", "b0", 9000, 10_000, { cor })]);
  assert.deepEqual([entra(doMesmo), entra(doMesmo, "b0")], [null, cor]);
});

test("trocar o que está por cima de quem fala: a voz fica, e quem está por baixo volta como estava", () => {
  const baixo = { plano: "A", cor: { brilho: 3 } as never };
  const passagem = { clip_id: "A", codigo: "movimento", duracao_ms: 300, por: "ia" };
  const p = projecto([clip("tapa", "b0", 5000, 6200, { por_cima: { bruto_id: "b1", inicio_ms: 0, ...baixo } }), TRES[1], TRES[2]], { imagem: { clips: [imagem("A", { grao: 9 })], transicoes: [passagem] }, sons: [som("A", 5500)] });
  const q = trocarPlano(p, "tapa", { bruto_id: "b2", inicio_ms: 6000 });
  const [c] = clipsDeVideo(q);
  assert.deepEqual([c.id, c.bruto_id, c.entrada_ms, c.saida_ms, c.por_cima], ["tapa", "b0", 5000, 6200, { bruto_id: "b2", inicio_ms: 6000, ...baixo }]);
  assert.deepEqual([q.imagem.clips, q.imagem.transicoes, ondeToca(q, q.sons![0])], [p.imagem.clips, [passagem], ondeToca(p, p.sons![0])]);
});

test("o que se mediu à parte entra no vídeo de agora, com o que se fez entretanto; se o vídeo mudou, não entra", () => {
  const base = com(projecto(TRES), [peca("f", "frase", "b1", 0)]);
  const medido = trocarPlano(base, "K", { bruto_id: "b2", inicio_ms: 6000 });
  const entretanto = { ...base, revisao: 7, legendas: { textos: [{ texto: "nova" }], blocos: [] }, motion: { ...base.motion, pecas: base.motion.pecas!.map((x) => ({ ...x, texto: "outro texto", imagem: "/novo.png" })) } } as unknown as Projecto;
  const q = comMudanca(entretanto, base, medido)!;
  assert.deepEqual([clipsDeVideo(q), q.legendas, (q as unknown as { revisao: number }).revisao], [clipsDeVideo(medido), entretanto.legendas, 7]);
  assert.deepEqual(q.motion.pecas!.map((x) => [x.texto, x.imagem, x.bruto_id, x.no_bruto_ms]), [["outro texto", "/novo.png", "b2", 6000]]);
  assert.equal(comMudanca(deslizar(base, "Z", 500), base, medido), null);
  assert.deepEqual(clipsDeVideo(comMudanca(base, base, medido)!), clipsDeVideo(medido));
});

test("um plano por cima com dois lados muda nos dois, e a escolha da IA vai com ele", () => {
  const cima = (inicio_ms: number, plano: string) => ({ por_cima: { bruto_id: "b1", inicio_ms, plano } });
  const clips = [clip("d-p0", "b0", 5000, 6200, cima(1000, "x")), clip("d-p1", "b0", 9000, 10_000, cima(2200, "y")), TRES[2]];
  const decisoes = [{ id: "d", area: "por_cima", estado: "feita", trancada: false, clip_ids: ["d-p0", "d-p1"], sugestao_ids: [], por_cima: { bruto_id: "b0", inicio_ms: 5000, fim_ms: 10_000, de: { bruto_id: "b1", inicio_ms: 1000, fim_ms: 3200 } } }];
  const p = com(projecto(clips), [], { decisoes });
  const q = trocarPlano(p, "d-p1", { bruto_id: "b2", inicio_ms: 4000 });
  assert.deepEqual(clipsDeVideo(q).slice(0, 2).map((c) => [c.id, c.entrada_ms, c.por_cima]), [["d-p0", 5000, { bruto_id: "b2", inicio_ms: 4000, plano: "x" }], ["d-p1", 9000, { bruto_id: "b2", inicio_ms: 5200, plano: "y" }]]);
  assert.deepEqual([q.ia.decisoes[0].por_cima!.de, q.ia.decisoes[0].trancada], [{ bruto_id: "b2", inicio_ms: 4000, fim_ms: 6200 }, true]);
  const r = deslizar(p, "d-p0", 500);
  assert.deepEqual([clipsDeVideo(r).slice(0, 2).map((c) => c.por_cima!.inicio_ms), r.ia.decisoes[0].por_cima!.de], [[1500, 2700], { bruto_id: "b1", inicio_ms: 1500, fim_ms: 3700 }]);
});

test("trocar o pormenor que abre o vídeo: passa a ser um plano como os outros", () => {
  const decisoes = [{ id: "abre-1", area: "corte", estado: "feita", trancada: false, clip_ids: [], sugestao_ids: [], abre: { clip_id: "A", trecho: { bruto_id: "b0", inicio_ms: 5000, fim_ms: 6200 } } }];
  const q = trocarPlano(com(projecto(TRES), [], { decisoes }), "A", { bruto_id: "b2", inicio_ms: 6000 });
  assert.equal(q.ia.decisoes[0].estado, "desfeita");
});

test("outro bocado: não passa das pontas do ficheiro, e uma câmara rápida gasta mais", () => {
  const p = projecto([TRES[0], clip("K", "b1", 3000, 7000), TRES[2]]);
  assert.deepEqual(ondePodeComecar(p, "K"), [[0, 16_000]]);
  const depressa = { ...p, imagem: { clips: [imagem("K", { velocidade: { inicio_ms: 1000, fim_ms: 3000, quanto: 3 } })], transicoes: [] } } as unknown as Projecto;
  assert.deepEqual(ondePodeComecar(depressa, "K"), [[0, 12_000]]);
  assert.deepEqual([deslizar(p, "K", -9000), deslizar(p, "K", 90_000)].map((q) => clipsDeVideo(q)[1].entrada_ms), [0, 16_000]);
  assert.equal(deslizar(p, "K", 0), p);
  assert.deepEqual(outros(deslizar(p, "K", 700), "K"), outros(p, "K"));
});

test("mover o corte: o vídeo dura o mesmo, com qualquer velocidade, e a frase vai com o plano dela", () => {
  const velocidades = [1, 0.4, 0.5, 1.5, 2, 1.1];
  for (const va of velocidades)
    for (const vb of velocidades)
      for (const ms of [-333, -40, 17, 40, 251]) {
        const p = projecto([clip("A", "b0", 5000, 8000, { velocidade: va }), clip("K", "b1", 3000, 6000, { velocidade: vb }), TRES[2]]);
        const q = moverCorte(p, "A", ms);
        assert.equal(total(q), total(p), `${va} ${vb} ${ms}`);
        assert.ok(Math.abs(clipsDeVideo(q)[1].posicao_ms - clipsDeVideo(p)[1].posicao_ms - ms) <= 20);
      }
  const p = com(projecto([TRES[0], clip("K", "b1", 3000, 7000), TRES[2]], { sons: [som("K", 3100)] }), [peca("f", "frase", "b1", 3000)]);
  assert.deepEqual([-400, 400, 2000].map((ms) => escrito(moverCorte(p, "A", ms))[0]), [["f", 1200], ["f", 1600], ["f", 3200]]);
  // O som continua a tocar quando tocava, ainda que agora se veja lá o plano de antes.
  const q = moverCorte(p, "A", 400);
  assert.deepEqual([q.sons![0].clip_id, ondeToca(q, q.sons![0])], ["A", ondeToca(p, p.sons![0])]);
  assert.deepEqual(folgaDoCorte(p, "A"), [1000, 3800]);
  assert.deepEqual(folgaDoCorte(p, "Z"), [0, 0]);
  assert.equal(moverCorte(p, "Z", 100), p);
});

test("mover o corte entre dois lados do mesmo plano por cima não lhe corta a imagem", () => {
  const cima = (inicio_ms: number) => ({ por_cima: { bruto_id: "b1", inicio_ms } });
  const p = projecto([clip("1", "b0", 5000, 6200, cima(1000)), clip("2", "b0", 9000, 10_000, cima(2200)), TRES[2]]);
  const [a, b] = clipsDeVideo(moverCorte(p, "1", 300));
  assert.equal(a.por_cima!.inicio_ms + duracaoDoClip(a), b.por_cima!.inicio_ms);
});

test("outro bocado: a barra anda dentro do plano que a IA viu, ou ali à volta se ele não der para mais", () => {
  const p = projecto([TRES[0], clip("K", "b1", 3000, 4000), TRES[2]]);
  const visto = (inicio_ms: number, fim_ms: number) => ({ ...p, ia: { ...p.ia, planos: [{ id: "x", bruto_id: "b1", inicio_ms, fim_ms }] } }) as unknown as Projecto;
  assert.deepEqual(bocadosDoPlano(visto(2000, 9000), "K"), [2000, 8000]);
  assert.deepEqual(bocadosDoPlano(visto(2900, 4100), "K"), [0, 19_000]);
  assert.deepEqual(bocadosDoPlano(p, "K"), [0, 19_000]);
  // Várias câmaras: a imagem escolhe-se por outro lado, e o som é de todas.
  const camaras = { ...p, gravacoes: [{ id: "g", confirmada: true, camaras: [{ id: "c", ficheiros: [{ bruto_id: "b1", inicio_ms: 0, relogio: 1, acerto: "som" }] }] }] } as unknown as Projecto;
  assert.equal(deslizar(camaras, "K", 500), camaras);
});

test("depois de trocar, diz o que está escrito por cima e se a capa era do plano que saiu", () => {
  const p = com({ ...projecto(TRES), capa: { tempo_ms: 1500, imagem: "/capa.jpg", titulo: null } }, [peca("f", "frase", "b1", 0), peca("z", "frase", "b2", 0), peca("c", "nome", "b1", 0)]);
  const q = trocarPlano(p, "K", { bruto_id: "b2", inicio_ms: 6000 });
  const v = avisosDaTroca(p, q, new Set(["K"]));
  assert.equal(v.length, 2);
  assert.ok(v[0].includes("«x»") && v[1].startsWith("A capa"));
  assert.deepEqual(avisosDaTroca(com(p, []), com(q, []), new Set(["A"])), []);
});

test("outro bocado salta por cima dos planos que já estão no vídeo: a frase deles vinha parar a este", () => {
  const p = com(projecto([clip("K", "b1", 3000, 4500), TRES[0], clip("Z", "b1", 9000, 10_000)]), [peca("k", "frase", "b1", 3000), peca("z", "frase", "b1", 9000)]);
  assert.deepEqual([ondePodeComecar(p, "K"), ondePodeComecar(p, "Z")], [[[0, 7500], [10_000, 18_500]], [[0, 2000], [4500, 19_000]]]);
  const para = (ms: number) => clipsDeVideo(deslizar(p, "K", ms - 3000))[0].entrada_ms;
  assert.deepEqual([7000, 7600, 9900, 12_000, 90_000, -5].map(para), [7000, 10_000, 10_000, 12_000, 18_500, 0]);
  for (const ms of [7600, 12_000]) assert.deepEqual(escrito(deslizar(p, "K", ms - 3000)), escrito(p));
  // Já uns por cima dos outros: sai-se de lá para qualquer dos lados.
  const juntos = projecto([clip("K", "b1", 3000, 4500), clip("Z", "b1", 4000, 5000)]);
  assert.deepEqual([-100, 100].map((ms) => clipsDeVideo(deslizar(juntos, "K", ms))[0].entrada_ms), [2500, 5000]);
  assert.equal(deslizar(juntos, "K", 0), juntos);
  // O que abre o anúncio é um bocado de um dos planos: não o prende.
  const decisoes = [{ id: "abre-1", area: "corte", estado: "feita", trancada: false, clip_ids: [], sugestao_ids: [], abre: { clip_id: "Z", trecho: {} } }];
  assert.deepEqual(ondePodeComecar({ ...p, ia: { ...p.ia, decisoes } } as unknown as Projecto, "K"), [[0, 18_500]]);
  // Por cima de quem fala, o que está escrito prende-se à voz: o que não se pode é ver a mesma coisa duas vezes.
  const porCima = (id: string, bruto_id: string, entrada_ms: number, inicio_ms: number) => clip(id, bruto_id, entrada_ms, entrada_ms + 1500, { por_cima: { bruto_id: "b1", inicio_ms } });
  assert.deepEqual(ondePodeComecar(projecto([porCima("K", "b0", 0, 3000), clip("Z", "b1", 9000, 10_000)]), "K"), [[0, 7500], [10_000, 18_500]]);
  assert.deepEqual(ondePodeComecar(projecto([clip("K", "b1", 3000, 4500), porCima("Z", "b0", 0, 9000)]), "K"), [[0, 7500], [10_500, 18_500]]);
});

test("uma frase presa um pouco antes da entrada anda com o plano dela, e a do plano seguinte não vem parar a este", () => {
  // Um corte tirou o princípio de cada plano, e as frases ficaram presas ao que já não se vê.
  const p = com(projecto([clip("K", "b1", 3000, 4500), clip("Z", "b1", 9000, 10_000)]), [peca("k", "frase", "b1", 2600), peca("z", "frase", "b1", 8600)]);
  assert.deepEqual(escrito(p), [["k", 0], ["z", 1500]]);
  for (const ms of [-1000, 500, 4400, 7000]) assert.deepEqual(escrito(deslizar(p, "K", ms)), escrito(p), String(ms));
  // Outro plano no lugar, tirado do bocado mesmo antes do Z.
  const t = com(projecto([clip("K", "b2", 3000, 4500), clip("Z", "b1", 9000, 10_000)]), [peca("z", "frase", "b1", 8600)]);
  for (const inicio_ms of [7250, 7400, 7500]) assert.deepEqual(escrito(trocarPlano(t, "K", { bruto_id: "b1", inicio_ms })), [["z", 1500]]);
});

test("mexer num plano não prende ao plano seguinte a frase de um que se encurtou: ao esticá-lo, ela volta", () => {
  const curto = (fim: number) => [clip("A", "b0", 0, fim), clip("K", "b1", 0, 1500), clip("Z", "b0", 3500, 5000)];
  const p = com(projecto(curto(2000)), [peca("a", "frase", "b0", 2500)], { capitulos: [{ bruto_id: "b0", inicio_ms: 2500, titulo: "x" }] });
  for (const q of [deslizar(p, "K", 4000), trocarPlano(p, "K", { bruto_id: "b2", inicio_ms: 0 })]) {
    assert.deepEqual([q.motion.pecas![0].no_bruto_ms, q.ia.capitulos![0].inicio_ms], [2500, 2500]);
  }
});

test("a frase de um plano que se tirou não volta para calar a do que vai para lá", () => {
  const p = com(projecto([clip("K", "b1", 3000, 4500), TRES[0]]), [peca("k", "frase", "b1", 3000), peca("z", "frase", "b1", 9000)]);
  for (const ms of [5500, 6000, 7000]) assert.deepEqual(escrito(deslizar(p, "K", ms)), [["k", 0]], String(ms));
  assert.deepEqual(escrito(trocarPlano(p, "K", { bruto_id: "b1", inicio_ms: 8800 })), [["k", 0]]);
});

test("com muitos planos do mesmo ficheiro, a conta do que está livre não pára o ecrã", () => {
  const muitos = Array.from({ length: 40 }, (_, k) => clip(`c${k}`, "b1", k * 400, k * 400 + 300, k % 2 ? {} : { por_cima: { bruto_id: "b1", inicio_ms: k * 400 } }));
  const antes = performance.now();
  assert.deepEqual(ondePodeComecar(projecto(muitos), "c39").at(-1), [15_500, 19_700]);
  assert.ok(performance.now() - antes < 500);
  // Um plano com um trecho mais depressa mostra o ficheiro para lá da saída dele.
  const rapido = { imagem: { clips: [imagem("Z", { velocidade: { inicio_ms: 0, fim_ms: 2000, quanto: 2, por: "davi" } })], transicoes: [] } };
  assert.deepEqual(ondePodeComecar(projecto([clip("K", "b1", 3000, 4500), clip("Z", "b1", 9000, 13_000)], rapido), "K"), [[0, 7500], [15_000, 18_500]]);
});

test("um plano partido em três: o do meio também anda, e a barra vai aonde há sítio", () => {
  const p = projecto([clip("A", "b1", 5000, 8000), clip("K", "b1", 8000, 11_000), clip("Z", "b1", 11_000, 14_000)]);
  // A IA viu o plano inteiro: dentro dele já não há nada livre, e a barra anda ali à volta.
  const visto = { ...p, ia: { ...p.ia, planos: [{ bruto_id: "b1", inicio_ms: 5000, fim_ms: 14_000 }] } } as unknown as Projecto;
  for (const q of [p, visto]) assert.deepEqual(bocadosDoPlano(q, "K"), [0, 17_000]);
  assert.deepEqual([100, -100].map((ms) => clipsDeVideo(deslizar(p, "K", ms))[1].entrada_ms), [14_000, 2000]);
  // Nada livre em lado nenhum: a barra não tem para onde ir.
  const cheio = projecto([clip("A", "b1", 0, 8000), clip("K", "b1", 8000, 11_000), clip("Z", "b1", 11_000, 20_000)]);
  assert.deepEqual([bocadosDoPlano(cheio, "K"), deslizar(cheio, "K", 100)], [[8000, 8000], cheio]);
});

test("um bocado com alguém a falar não entra; e diz-se o que ficou preso ao bocado de antes", () => {
  const palavras = Array.from({ length: 12 }, (_, k) => ({ texto: "olá", inicio_ms: 10_000 + k * 500, fim_ms: 10_450 + k * 500 }));
  const p = projecto([clip("K", "b1", 3000, 4500)], { objectivo: { codigo: "falar" }, corte: { sugestoes: [], transcricoes: [{ bruto_id: "b1", palavras }] } });
  assert.deepEqual([500, 8000].map((ms) => trazFala(p, deslizar(p, "K", ms), "K")), [false, true]);

  const seguir = { bruto_id: "b1", pontos: [[3000, 50, 50, 10, 10], [4500, 50, 50, 10, 10]] };
  const presa = [{ id: "e", ligada: true, segue: true, tipo: "etiqueta" }];
  const separacao = { qualidade: "boa", de_ms: 3000, ate_ms: 4500 };
  const avisos = (mais: object, ms: number) => {
    const x = projecto([clip("K", "b1", 3000, 4500)], { imagem: { clips: [imagem("K", mais)], transicoes: [] } });
    return avisosDaTroca(x, deslizar(x, "K", ms), new Set(["K"])).map((a) => a.split(" ").slice(0, 3).join(" "));
  };
  assert.deepEqual(avisos({ seguir, camadas: presa, separacao }, 6000), ["A luz ou", "As camadas deste"]);
  assert.deepEqual(avisos({ seguir, camadas: presa, separacao }, 60), []);
  assert.deepEqual(avisos({ seguir }, 6000), [], "um caminho que já ninguém usa");
});
