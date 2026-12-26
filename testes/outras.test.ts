// «Pedir mudanças» com música, textos e legendas: o que a IA devolve, posto no vídeo com o que os botões já usam.
import assert from "node:assert/strict";
import { test } from "node:test";
import { comOutras, semAsMexidas, trechoPara } from "../src/ecras/ia/outras.ts";
import type { Lida } from "../src/ecras/ritmo/musicaNova.ts";

type Projecto = Parameters<typeof comOutras>[0];
const musica = (caminho: string) => ({ caminho, nome: caminho.slice(1), duracao_ms: 60_000, inicio_no_ficheiro_ms: 0, entrada_ms: 1000, saida_ms: 2000, volume_db: -10, baixar_db: 12, subir_db: 8 });
const elemento = (x = {}) => ({ ligado: false, texto: "", texto_2: "", inicio_ms: 0, duracao_ms: 2500, cor: null, logo_id: null, imagem: null, desenho: "velho", ...x });
const projecto = (motion = {}) =>
  ({
    brutos: [], objectivo: { codigo: "outro" }, som: {}, corte: { transcricoes: [], sugestoes: [] }, ia: { decisoes: [] },
    linha_do_tempo: { editada_a_mao: false, faixas: [{ id: "v1", tipo: "video", nome: "", mudo: false, clips: [] }, { id: "m1", tipo: "audio", nome: "Música", clips: [], mudo: true, musica: musica("/velha.mp3") }] },
    legendas: { textos: [], blocos: [], estilo: { tamanho_px: 64, ligadas: true } },
    motion: { abertura: elemento(), nome: elemento(), fecho: elemento(), pecas: [{ ...elemento({ ligado: true, texto: "Seca" }), id: "f1", tipo: "frase", por: "ia" }], ...motion },
    imagem: { clips: [] },
    ritmo: { ficheiro: "/velha.mp3", encaixar: true, receita_id: null, visual: {}, fontes: [] },
  }) as unknown as Projecto;
const texto = (onde: string, t: string) => ({ que: "texto" as const, onde, texto: t });

test("um título novo liga-se no princípio, com o tempo de se ler; tirado, sai do vídeo", () => {
  const q = comOutras(projecto(), [texto("abertura", "Uma *flor* vermelha para o Natal")], null).motion.abertura;
  assert.deepEqual([q.ligado, q.texto, q.inicio_ms, q.duracao_ms, q.desenho], [true, "Uma *flor* vermelha para o Natal", 0, 2500, null]);
  // Um que já lá estava fica onde o puseram, e nunca com menos tempo.
  const ja = comOutras(projecto({ abertura: elemento({ ligado: true, texto: "a", inicio_ms: 800, duracao_ms: 5000 }) }), [texto("abertura", "b")], null).motion.abertura;
  assert.deepEqual([ja.texto, ja.inicio_ms, ja.duracao_ms], ["b", 800, 5000]);
  assert.equal(comOutras(projecto({ abertura: elemento({ ligado: true, texto: "a" }) }), [texto("abertura", "")], null).motion.abertura.ligado, false);
});

test("o cartão do fim muda linha a linha, e sai quando não diz nada", () => {
  const velho = { fecho: elemento({ texto: "de outra vez", texto_2: "x" }) };
  const q = comOutras(projecto(velho), [texto("fecho", "12 de março"), texto("fecho_2", "Inscreve-te")], null).motion.fecho;
  assert.deepEqual([q.ligado, q.texto, q.texto_2], [true, "12 de março", "Inscreve-te"]);
  assert.equal(comOutras(projecto(velho), [texto("fecho", "12 de março")], null).motion.fecho.texto_2, "", "não volta com o que dizia desligado");
  const ligado = { fecho: elemento({ ligado: true, texto: "a", texto_2: "b" }) };
  assert.equal(comOutras(projecto(ligado), [texto("fecho", "")], null).motion.fecho.ligado, true);
  assert.equal(comOutras(projecto(ligado), [texto("fecho", ""), texto("fecho_2", "")], null).motion.fecho.ligado, false);
});

test("uma frase mudada passa a ser de quem pediu; tirada, não volta sozinha", () => {
  const muda = comOutras(projecto(), [texto("f1", "Seca num minuto")], null).motion.pecas![0];
  assert.deepEqual([muda.texto, muda.por, muda.desenho], ["Seca num minuto", "davi", null]);
  const tira = comOutras(projecto(), [texto("f1", "")], null).motion.pecas![0];
  assert.deepEqual([tira.ligado, tira.por, tira.texto], [false, "davi", "Seca"]);
});

test("a música entra antes do volume, que volta a ouvir-se; e as legendas não mexem em mais nada", () => {
  const lida = { musica: musica("/nova.mp3"), contagem: null, item: null, receitas: [] } as unknown as Lida;
  const faixa = (p: Projecto) => p.linha_do_tempo.faixas.find((f) => f.id === "m1");
  const q = comOutras(projecto(), [{ que: "volume_da_musica", volume_db: -20 }, { que: "musica", caminho: "/nova.mp3" }, { que: "legendas", ligadas: false }, { que: "tamanho_das_legendas", tamanho_px: 80 }], lida);
  assert.deepEqual([faixa(q)!.musica!.caminho, faixa(q)!.musica!.volume_db, faixa(q)!.mudo], ["/nova.mp3", -20, false]);
  assert.deepEqual([q.legendas.estilo.ligadas, q.legendas.estilo.tamanho_px], [false, 80]);
  assert.equal(faixa(comOutras(projecto(), [{ que: "musica", caminho: null }], null)), undefined);
  assert.equal(faixa(comOutras(projecto(), [{ que: "volume_da_musica", volume_db: -20 }], null))!.mudo, false);
});

test("o plano pedido entra pelo trecho que o editor já propunha, ou à volta da melhor imagem dele", () => {
  const t = (inicio_ms: number, fim_ms: number, bruto_id = "b") => ({ bruto_id, inicio_ms, fim_ms });
  const quer = { trecho: t(6000, 12_000), melhor_ms: 11_500, viu: "Flor" };
  const propostos = [{ trecho: t(0, 2000), descricao: "Outro" }, { trecho: t(7000, 9000), descricao: "Flor perto" }];
  assert.deepEqual(trechoPara(propostos, quer, [2000, 2000]), { trecho: t(7000, 9000), viu: "Flor perto" });
  assert.deepEqual(trechoPara([], quer, [2000, 2000]), { trecho: t(10_000, 12_000), viu: "Flor" });
  assert.deepEqual(trechoPara([], quer, [1500, 4000])!.trecho, t(8000, 12_000));
  assert.equal(trechoPara([], quer, [7000, 7000]), null);
});

test("o cartão do fim inteiro sai com as duas linhas", () => {
  const q = comOutras(projecto({ fecho: elemento({ ligado: true, texto: "a", texto_2: "b" }) }), [texto("cartao", "")], null).motion.fecho;
  assert.deepEqual([q.ligado, q.texto_2], [false, "b"], "o que dizia fica para o «Desfazer»");
});

test("o que se mudou à mão enquanto a IA pensava fica como está; o que muda sozinho não conta", () => {
  const base = projecto();
  const pedido: Parameters<typeof comOutras>[1] = [texto("abertura", "Novo"), texto("fecho", "x"), texto("f1", "Seca já"), { que: "musica", caminho: "/nova.mp3" }, { que: "volume_da_musica", volume_db: -5 }, { que: "legendas", ligadas: false }];
  const como = (p: Projecto) => semAsMexidas(p, base, pedido);
  // O desenho, a duração do título e o princípio da música acertam-se em segundo plano.
  const desenhado = projecto({ abertura: elemento({ desenho: "novo", imagem: "/t.png" }) });
  desenhado.linha_do_tempo.faixas[1].musica!.inicio_no_ficheiro_ms = 900;
  assert.deepEqual([como(desenhado).ficam.length, como(desenhado).mexidas], [6, []]);
  const mexido = projecto({ abertura: elemento({ ligado: true, texto: "À mão" }), pecas: [] });
  mexido.linha_do_tempo.faixas[1].musica!.volume_db = -20;
  const { ficam, mexidas } = como(mexido);
  assert.deepEqual([ficam.map((x) => x.que), mexidas], [["texto", "musica", "legendas"], ["o título", "uma frase", "o volume da música"]]);
  assert.equal(comOutras(mexido, ficam, null).motion.abertura.texto, "À mão");
});
