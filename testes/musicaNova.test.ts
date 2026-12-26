// Trocar de música, pelo botão ou por palavras: num só passo, com o que se contou nela e o que se sabe da licença.
import assert from "node:assert/strict";
import { test } from "node:test";
import { andarNoHistorico, fatiaDe, HISTORICO_VAZIO, registar } from "../src/ecras/corte/edicao.ts";
import { comContagem, comMusicaNova, semMusicaNenhuma, type Lida } from "../src/ecras/ritmo/musicaNova.ts";
import { comFontes, musicaDe, naBiblioteca } from "../src/ecras/ritmo/ritmo.ts";

type Projecto = Parameters<typeof comMusicaNova>[0];
const musica = (caminho: string, x = {}) => ({ caminho, nome: caminho.slice(1), duracao_ms: 60_000, inicio_no_ficheiro_ms: 0, entrada_ms: 1000, saida_ms: 2000, volume_db: -10, baixar_db: 12, subir_db: 8, ...x });
const contagem = (caminho: string) => ({ ficheiro: caminho, bpm: 120, batidas_ms: [500, 1000], fortes_ms: [500], compassos: [{ ms: 0, db: -3 }], pausas_ms: [], entradas: [], remate: { ms: 58_000, cauda_ms: 900 }, versao: 1, onda: [0.5] });
const item = (caminho: string, x = {}) => ({ id: caminho, caminho, nome: caminho, tipo: "musica" as const, duracao_ms: 60_000, origem: "envato", licenca: "L-2", certificado: "/c.pdf", feito_com_ia: false, entrou_em: "", contagem: null, por_perguntar: false, palpite: null, existe: true, ...x });
const lida = (caminho: string, x: Partial<Lida> = {}) => ({ musica: musica(caminho), contagem: contagem(caminho), item: item(caminho), receitas: [], ...x }) as unknown as Lida;
const projecto = (x: { musica?: object | null; ritmo?: object; imagem?: object; som?: object } = {}) =>
  ({
    brutos: [{ id: "a", original: { caminho: "/a.mp4" } }],
    objectivo: { codigo: "outro" },
    linha_do_tempo: {
      editada_a_mao: false,
      faixas: [
        { id: "v1", tipo: "video", nome: "", mudo: false, clips: [{ id: "1", bruto_id: "a", entrada_ms: 0, saida_ms: 10_000, posicao_ms: 0, velocidade: 1 }] },
        ...(x.musica === null ? [] : [{ id: "m1", tipo: "audio", nome: "Música", clips: [], mudo: true, musica: musica("/velha.mp3", { volume_db: -14, inicio_no_ficheiro_ms: 9000, ...x.musica }) }]),
      ],
    },
    legendas: { textos: [], blocos: [], estilo: { tamanho_px: 60 } },
    motion: { abertura: { ligado: false, texto: "" }, fecho: { ligado: false, duracao_ms: 0, texto: "", texto_2: "" }, pecas: [] },
    imagem: { clips: [], ...x.imagem },
    som: x.som ?? {},
    corte: { transcricoes: [], sugestoes: [] },
    ia: { decisoes: [] },
    ritmo: { ficheiro: "/velha.mp3", bpm: 90, batidas_ms: [1], fortes_ms: [], compassos: [], pausas_ms: [], entradas: [], remate: null, manda: "misto", encaixar: true, acertos: [], origem: "outra", licenca: "L-1", certificado: null, feito_com_ia: true, inicio_por: "davi", receita_id: null, visual: { cor: null, imagem: null }, fontes: [], ...x.ritmo },
  }) as unknown as Projecto;

test("a música nova entra com as batidas, a licença dela e o volume que se tinha afinado, e volta a ouvir-se", () => {
  const p = projecto();
  const q = comMusicaNova(p, lida("/nova.mp3"));
  const faixa = q.linha_do_tempo.faixas[1];
  assert.deepEqual([faixa.mudo, faixa.musica!.caminho, faixa.musica!.volume_db, faixa.musica!.inicio_no_ficheiro_ms], [false, "/nova.mp3", -14, 0]);
  const r = q.ritmo;
  assert.deepEqual([r.ficheiro, r.bpm, r.origem, r.licenca, r.certificado, r.feito_com_ia, r.inicio_por, r.encaixar], ["/nova.mp3", 120, "envato", "L-2", "/c.pdf", false, null, true]);
  assert.equal("onda" in r, false);
  // Quem vigia a biblioteca não tem mais nada a escrever: fora do passo, apagava o «Desfazer».
  assert.equal(comFontes(q, [item("/nova.mp3")]), q);
});

test("a que mudou de disco, escolhida no sítio novo, leva logo a licença dela, e desfaz-se", () => {
  // Escolhida outra vez no sítio novo, entra na biblioteca como se fosse outra, de que não se sabe nada.
  const itens = [item("/nova.mp3", { origem: null, licenca: null, certificado: null }), item("/d/nova.mp3", { mudou_para: "/nova.mp3" })];
  const antes = projecto({ ritmo: { origem: null, licenca: null, feito_com_ia: false } });
  const depois = comMusicaNova(antes, lida("/nova.mp3", { item: naBiblioteca(itens, "/nova.mp3") }));
  assert.equal(depois.ritmo.licenca, "L-2");
  assert.equal(comFontes(depois, itens), depois);
  const h = registar(HISTORICO_VAZIO, { nome: "Trocar a música", antes: fatiaDe(antes), depois: fatiaDe(depois) });
  assert.deepEqual(andarNoHistorico(depois, h, "desfazer")!.p.ritmo, antes.ritmo);
});

test("de uma música de que não se sabe nada, não fica a licença da outra", () => {
  const { ritmo: r } = comMusicaNova(projecto(), lida("/nova.mp3", { item: null }));
  assert.deepEqual([r.origem, r.licenca, r.certificado, r.feito_com_ia], [null, null, null, false]);
});

test("sem contagem entra à mesma, e conta-se depois; os cortes que não seguiam as batidas continuam assim", () => {
  const q = comMusicaNova(projecto(), lida("/nova.mp3", { contagem: null }));
  assert.deepEqual([musicaDe(q)!.caminho, q.ritmo.ficheiro], ["/nova.mp3", "/velha.mp3"]);
  assert.equal(comMusicaNova(projecto({ ritmo: { encaixar: false } }), lida("/nova.mp3")).ritmo.encaixar, false);
});

test("num anúncio com sons próprios, a nova volta a procurar a gama", () => {
  const momentos = { luz: { ligado: true, volume_db: 0 } };
  assert.equal(comMusicaNova(projecto({ imagem: { acabamento: { cena: 1 } }, som: { momentos } }), lida("/nova.mp3")).ritmo.inicio_por, "montagem");
});

test("a primeira música leva o volume da receita; uma contagem de outra não serve", () => {
  const p = projecto({ musica: null, ritmo: { ficheiro: null, encaixar: false, receita_id: "r" } });
  const receitas = [{ id: "r", encaixar: true, volume_db: -18 }] as unknown as Lida["receitas"];
  const q = comMusicaNova(p, lida("/nova.mp3", { receitas }));
  assert.deepEqual([musicaDe(q)!.volume_db, q.ritmo.encaixar], [-18, true]);
  const contada = { ...lida("/nova.mp3"), contagem: contagem("/nova.mp3") } as unknown as Parameters<typeof comContagem>[2];
  assert.deepEqual(comContagem(q, "/outra.mp3", contada, false), { p: q, ligar: false });
  const so = comContagem(q, "/nova.mp3", contada, true);
  assert.deepEqual([so.ligar, so.p.ritmo.remate], [false, null]);
});

test("trocar e tirar desfazem-se e refazem-se inteiros", () => {
  const limpo = (x: unknown) => JSON.parse(JSON.stringify(x));
  const p = projecto();
  for (const q of [comMusicaNova(p, lida("/nova.mp3")), semMusicaNenhuma(p)]) {
    const h = registar(HISTORICO_VAZIO, { nome: "Música", antes: fatiaDe(p), depois: fatiaDe(q) });
    const atras = andarNoHistorico(q, h, "desfazer")!;
    assert.deepEqual(limpo(atras.p), limpo(p));
    assert.deepEqual(limpo(andarNoHistorico(atras.p, atras.h, "refazer")!.p), limpo(q));
  }
  assert.equal(musicaDe(semMusicaNenhuma(p)), null);
  assert.equal(semMusicaNenhuma(p).ritmo.ficheiro, null);
});
