// O que o clique escolhe sozinho pelo objectivo e pela maneira como foi filmado (node --test): npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import type { Projecto } from "../src/ecras/corte/projecto";
import { brutosComVoz, comNomes, comPartes, comPercebido, comTitulo, comVozLimpa, haVoz, musicaParaMontar, oQueDizOFecho, receitaParaMontar, type MusicaGuardada } from "../src/ecras/ia/doObjectivo.ts";
import { calados, comConversaDeFundo, ditasNoVideo, paraSeOuvir, TAMBEM_SEM_VOZ } from "../src/ecras/ia/voz.ts";
import { camadasDoMotion, aparencia, ondeFicamAsPecas } from "../src/ecras/motion/tempos.ts";
import { corrigirLegenda } from "../src/ecras/corte/edicao.ts";
import { fechoPorTocar } from "../src/ecras/motion/fecho.ts";
import { mudarPeca, pecasNoVideo, proporPecas, tirarPeca } from "../src/ecras/motion/pecas.ts";
import { arrumarTitulo } from "../src/ecras/motion/sitio.ts";

const parado = { ligado: false, texto: "", texto_2: "", inicio_ms: 0, duracao_ms: 2500, cor: null, logo_id: null, imagem: null, desenho: null };
const clip = (id: string, bruto_id: string, e: number, s: number, posicao_ms: number) => ({ id, bruto_id, entrada_ms: e, saida_ms: s, posicao_ms, velocidade: 1 });
/** Uma palavra por cada meio segundo, de `de` a `ate`. */
const fala = (bruto_id: string, de: number, ate: number, texto = "então") => ({ bruto_id, palavras: Array.from({ length: Math.floor((ate - de) / 500) }, (_, k) => ({ texto, inicio_ms: de + k * 500, fim_ms: de + k * 500 + 400 })) });

interface Peca { codigo?: string; clips?: ReturnType<typeof clip>[]; falas?: ReturnType<typeof fala>[]; percebido?: object | null; ritmo?: object; motion?: object; som?: object; imagem?: object; musica?: object | null; ia?: object }
const projecto = ({ codigo = "falar", clips = [clip("1", "a", 0, 8000, 0), clip("2", "a", 9000, 14_000, 8000)], falas = [fala("a", 0, 14_000)], percebido = null, ritmo = {}, motion = {}, som = {}, imagem = {}, musica = null, ia = {} }: Peca = {}) => ({
  peca: { titulo: "" }, destino: { largura: 1080, altura: 1920, fps: 25 }, objectivo: { codigo, texto: "", por: "ia" },
  brutos: ["a", "b", "c"].map((id) => ({ id, media: { duracao_ms: 20_000 } })),
  linha_do_tempo: { editada_a_mao: false, faixas: [{ tipo: "video", mudo: false, clips }, ...(musica ? [{ id: "m1", tipo: "audio", clips: [], musica }] : [])] },
  corte: { transcricoes: falas, sugestoes: [] },
  ia: { planos: [], decisoes: [], capitulos: [], percebido, ...ia },
  ritmo: { ficheiro: null, receita_id: null, manda: "misto", encaixar: false, visual: { cor: null, imagem: null }, ...ritmo },
  som: { limpar: "nao", realcar: false, ...som }, imagem: { clips: [], ...imagem }, legendas: { textos: [], blocos: [], estilo: { margem_fundo_pct: 22, tamanho_px: 60 } },
  motion: { abertura: parado, nome: parado, fecho: parado, ...motion },
}) as unknown as Projecto;
const filmado = (como: Record<string, string>, mais: object = {}) => ({ titulo: "", pessoas: [], brutos: Object.entries(como).map(([bruto_id, c]) => ({ bruto_id, como: c, na_mao: false })), ...mais });
let n = 0;
const novoId = () => `n${++n}`;

test("há voz quando alguém fala para quem vê, e não quando quem filma diz duas coisas", () => {
  assert.equal(haVoz(projecto()), true);
  assert.equal(haVoz(projecto({ falas: [fala("a", 0, 3000)] })), false, "seis palavras não são uma explicação");
  // Doze palavras em vinte segundos de mãos a trabalhar: quem fala está atrás da câmara. Numa pessoa virada para a câmara, contam.
  const pouco = [{ bruto_id: "a", palavras: fala("a", 0, 6000).palavras.map((w) => ({ ...w, fim_ms: w.inicio_ms + 200 })) }];
  assert.equal(haVoz(projecto({ falas: pouco, percebido: filmado({ a: "maos" }) })), false);
  assert.equal(haVoz(projecto({ falas: pouco, percebido: filmado({ a: "para_a_camara" }) })), true);
});

test("a receita é a do objectivo, e muda se ninguém fala; o que já se escolheu fica", () => {
  const mudo = (codigo: string) => receitaParaMontar(projecto({ codigo, falas: [] }));
  const dito = (codigo: string) => receitaParaMontar(projecto({ codigo }));
  assert.deepEqual(["tecnica", "falar", "aula", "evento", "humor", "outro", ""].map(dito), ["casa-passo-a-passo", "casa-a-voz-primeiro", "casa-aula", "casa-passo-a-passo", "casa-passo-a-passo", "casa-a-voz-primeiro", "casa-a-voz-primeiro"]);
  assert.deepEqual(["tecnica", "promocao", "aula", "evento", "outro"].map(mudo), ["casa-so-o-resultado", "casa-ao-ritmo", "casa-aula", "casa-ao-ritmo", "casa-ao-ritmo"]);
  assert.deepEqual([mudo("produto"), dito("produto")], [null, null], "um anúncio tem regras suas");
  assert.equal(receitaParaMontar(projecto({ ritmo: { receita_id: "casa-ao-ritmo" } })), null);
  assert.equal(receitaParaMontar(projecto({ ritmo: { manda: "musica" } })), null);
  // As que se escolhem aqui existem mesmo no motor.
  const daCasa = readFileSync(new URL("../src-tauri/src/ritmo/receitas.rs", import.meta.url), "utf8");
  for (const x of ["tecnica", "falar", "aula", "promocao", "evento", "testemunho", "humor", "aviso", "outro"].flatMap((c) => [mudo(c), dito(c)])) assert.ok(x && daCasa.includes(`"${x}"`), `${x}`);
});

test("sem ninguém a falar vai buscar uma música, só com a licença escrita", () => {
  const m = (caminho: string, mais: Partial<MusicaGuardada> = {}): MusicaGuardada => ({ caminho, tipo: "musica", duracao_ms: 90_000, licenca: "Envato", por_perguntar: false, existe: true, entrou_em: "2026-12-01", contagem: null, ...mais });
  const p = projecto({ codigo: "evento", falas: [] });
  const todas = [m("sem-licenca", { licenca: null, entrou_em: "2026-12-20" }), m("por-perguntar", { por_perguntar: true }), m("apagada", { existe: false }), m("curta", { duracao_ms: 9000 }), m("video", { tipo: "video" }), m("velha"), m("nova", { entrou_em: "2026-12-10" })];
  assert.equal(musicaParaMontar(p, todas)?.caminho, "nova");
  assert.equal(musicaParaMontar(p, [...todas, m("contada", { contagem: {} })])?.caminho, "contada", "já se sabem as batidas");
  assert.equal(musicaParaMontar(p, todas.slice(0, 5)), null);
  assert.equal(musicaParaMontar(projecto({ codigo: "evento" }), todas), null, "com voz, a música é escolha do Davi");
  assert.equal(musicaParaMontar(projecto({ codigo: "evento", falas: [], musica: { caminho: "dele" } }), todas), null);
  assert.equal(musicaParaMontar(projecto({ codigo: "aula", falas: [] }), todas), null);
});

test("a voz limpa-se em qualquer objectivo em que alguém explica, e só se ninguém mexeu no som", () => {
  const som = (p: Projecto) => [p.som.limpar, p.som.realcar];
  assert.deepEqual(som(comVozLimpa(projecto({ codigo: "tecnica" }), false)), ["pouco", true]);
  assert.deepEqual(som(comVozLimpa(projecto({ codigo: "falar" }), true)), ["muito", true]);
  assert.deepEqual(som(comVozLimpa(projecto({ codigo: "humor" }), true)), ["pouco", true], "o riso à volta faz parte");
  const p = projecto({ som: { limpar: "pouco" } });
  assert.equal(comVozLimpa(p, true), p);
  const mudo = projecto({ falas: [] });
  assert.equal(comVozLimpa(mudo, false), mudo);
  assert.deepEqual(brutosComVoz(projecto({ falas: [fala("a", 0, 9000), fala("b", 0, 9000)] })), ["a"], "só os que ficaram no vídeo");
});

test("o título vem do que se percebeu, onde faz falta e onde ainda não há nenhum", () => {
  const percebido = filmado({}, { titulo: "O erro que *estraga* o gel" });
  const a = comTitulo(projecto({ percebido })).motion.abertura;
  assert.deepEqual([a.ligado, a.texto, a.inicio_ms, a.duracao_ms, a.imagem], [true, "O erro que *estraga* o gel", 0, 2500, null]);
  const comprido = comTitulo(projecto({ percebido: filmado({}, { titulo: "x".repeat(46) }) })).motion.abertura;
  assert.ok(comprido.duracao_ms > 3000 && comprido.duracao_ms <= 4000, `${comprido.duracao_ms}`);
  const igual = (x: Peca) => { const p = projecto({ percebido, ...x }); assert.equal(comTitulo(p), p); };
  igual({ codigo: "aula" });
  igual({ codigo: "testemunho" });
  igual({ codigo: "produto", imagem: { acabamento: { grao: 8, halo: 40, profundidade: 40, cena: 100 } } });
  igual({ percebido: filmado({}) });
  igual({ motion: { abertura: { ...parado, texto: "O do Davi" } } });
  igual({ motion: { abertura: { ...parado, desenho: "x" } } }); // já o tirou uma vez
  igual({ clips: [clip("1", "a", 0, 4000, 0)] }); // o título não é o vídeo todo
});

test("num vídeo curto escreve-se o título que se escolheu na lista", () => {
  const curto = (titulo: string, codigo = "falar") => ({ ...projecto({ codigo, percebido: filmado({}, { titulo: "O que a IA leu" }) }), peca: { titulo }, origem: { caminho: "/x" } }) as unknown as Projecto;
  assert.equal(comTitulo(curto("O erro do pincel")).motion.abertura.texto, "O erro do pincel");
  assert.equal(comTitulo(curto("Então o que eu vos queria…")).motion.abertura.texto, "O que a IA leu", "as primeiras palavras não são um título");
  assert.equal(comTitulo(curto("Mudou a minha vida", "testemunho")).motion.abertura.texto, "Mudou a minha vida");
});

test("o nome de quem fala entra depois do título, uma vez cada pessoa, e sai com ela", () => {
  const percebido = filmado({}, { pessoas: [{ bruto_id: "a", nome: "Marta Pinto", funcao: "Formadora" }, { bruto_id: "b", nome: "Rui Sá", funcao: "" }, { bruto_id: "c", nome: "Fora do vídeo", funcao: "" }] });
  const clips = [clip("1", "a", 1000, 4000, 0), clip("2", "a", 5000, 9000, 3000), clip("3", "b", 0, 1500, 7000), clip("4", "a", 9000, 12_000, 8500), clip("5", "b", 2000, 7000, 11_500)];
  const p = projecto({ clips, falas: [fala("a", 0, 14_000), fala("b", 0, 8000)], percebido, motion: { abertura: { ...parado, ligado: true, texto: "Título" } } });
  const q = comNomes(p, novoId);
  const onde = ondeFicamAsPecas(q, 16_500).map((x) => [x.peca.texto, x.peca.texto_2, x.inicio_ms, x.fim_ms]);
  // O corte entre dois planos da mesma pessoa não lhe tira o nome; no segundo e meio em que o Rui aparece primeiro, não dava para o ler.
  assert.deepEqual(onde, [["Marta Pinto", "Formadora", 2500, 6000], ["Rui Sá", "", 11_900, 15_400]]);
  assert.deepEqual(comNomes(q, novoId).motion.pecas?.length, 2, "outra vez, não os repete");
  assert.equal(comNomes(projecto({ codigo: "humor", clips, percebido }), novoId).motion.pecas, undefined);
  assert.equal(comNomes(projecto({ clips, percebido, motion: { nome: { ...parado, ligado: true, texto: "O do Davi" } } }), novoId).motion.pecas, undefined);
  // Enquanto se lê o nome, a marca pequena sai do canto.
  const comImagem = { ...q, motion: { ...q.motion, pecas: q.motion.pecas!.map((x) => ({ ...x, imagem: "n.png" })), marca: { ...parado, ligado: true, imagem: "m.png", por: "ia" } } } as unknown as Projecto;
  const marca = camadasDoMotion(comImagem, 16_500)[0];
  assert.deepEqual([marca.fixa, marca.salta], [true, [[2500, 6000], [11_900, 15_400]]]);
  assert.deepEqual([1000, 3000, 7000, 12_000].map((t) => aparencia(marca, t) !== null), [true, false, true, false]);
});

test("os capítulos de uma aula põem-se; os passos, os que se ouviram ou se reconhecem de ver", () => {
  const ia = { capitulos: [{ bruto_id: "a", inicio_ms: 0, titulo: "Preparar a unha" }, { bruto_id: "a", inicio_ms: 9000, titulo: "Aplicar" }] };
  const aula = comPartes(projecto({ codigo: "aula", ia }), novoId);
  assert.deepEqual([aula.postas, aula.porConfirmar, aula.projecto.motion.pecas?.map((x) => [x.tipo, x.texto, x.por])], ["capitulo", 0, [["capitulo", "Preparar a unha", "ia"], ["capitulo", "Aplicar", "ia"]]]);
  assert.equal(comPartes(aula.projecto, novoId).projecto.motion.pecas?.length, 2, "outra vez, não os repete");
  const plano = (id: string, i: number, f: number, descricao: string) => ({ id, bruto_id: "a", inicio_ms: i, fim_ms: f, descricao, papel: "processo", etiquetas: [], desfocado: [], marcas_de_outros: [] });
  const planos = [plano("p1", 0, 8000, "Limar"), plano("p2", 9000, 14_000, "Pintar")];
  const visto = comPartes(projecto({ codigo: "tecnica", ia: { planos } }), novoId);
  assert.deepEqual([visto.postas, visto.porConfirmar, visto.projecto.motion.pecas], [null, 2, undefined]);
  const ouvido = comPartes(projecto({ codigo: "tecnica", ia: { planos }, falas: [{ bruto_id: "a", palavras: [...fala("a", 0, 8000, "limar").palavras, ...fala("a", 9000, 14_000, "pintar").palavras] }] }), novoId);
  assert.deepEqual([ouvido.postas, ouvido.porConfirmar, ouvido.projecto.motion.pecas?.length], ["passo", 0, 2]);
  // Sem ninguém a falar: os gestos levam nome, o produto fica por confirmar, e o nome não passa para cima do resultado.
  const mudos = [plano("p1", 0, 3000, "Lima a unha do polegar"), plano("p2", 3000, 6000, "Aplica gel transparente na unha"), { ...plano("p3", 6000, 8000, "Pinta a pétala vermelha"), etiquetas: [] }, { ...plano("p4", 9000, 14_000, "Mostra as unhas prontas"), papel: "resultado" }];
  const clips = [clip("1", "a", 0, 3000, 0), clip("2", "a", 3000, 6000, 3000), clip("3", "a", 6000, 8000, 6000), clip("4", "a", 9000, 14_000, 8000)];
  const mudo = comPartes(projecto({ codigo: "tecnica", ia: { planos: mudos }, clips }), novoId);
  assert.deepEqual([mudo.postas, mudo.porConfirmar, mudo.projecto.motion.pecas?.map((x) => [x.texto, x.no_bruto_ms, x.duracao_ms])], ["passo", 1, [["Limar a unha", 0, 4000], ["Pintar a pétala", 6000, 2000]]]);
});

test("o título sai com o plano, se só lhe faltava um bocadinho", () => {
  // Os mesmos números de `o_titulo_sai_com_o_plano_se_so_lhe_faltava_um_bocadinho`, em `motion/mod.rs`.
  const acaba = (planos: number[], inicio_ms: number) => {
    let t = 0;
    const clips = planos.map((d, k) => clip(String(k), "a", 0, d, (t += d) - d));
    const p = projecto({ clips, motion: { abertura: { ...parado, ligado: true, texto: "Título", imagem: "t.png", inicio_ms, duracao_ms: 2500 } } });
    return camadasDoMotion(p, t)[0].fim_ms;
  };
  assert.deepEqual([acaba([2140, 850, 3000], 0), acaba([1800, 6000], 0), acaba([2600, 3000], 0), acaba([1000, 1000, 4000], 0), acaba([2300, 4000], 1000)], [2140, 2500, 2500, 2000, 3500]);
});

test("o título sai de cima da cara, se houver lugar por baixo dela", () => {
  const q = { l: 1080, a: 1920 };
  // Duas linhas, com qualquer letra.
  const onde = (ocupado: [number, number, number, number] | null, legendas = 480) => arrumarTitulo(q, (t) => t * 2.24, ocupado, legendas);
  assert.deepEqual(onde(null), { t: 118, y: 300 });
  assert.deepEqual(onde([0.3, 0.4, 0.7, 0.6]), { t: 118, y: 300 }, "por cima há lugar");
  assert.deepEqual(onde([0.3, 0.18, 0.7, 0.45]), { t: 118, y: 0.45 * 1920 + 28 });
  assert.deepEqual(onde([0.3, 0.18, 0.7, 0.6]), { t: 100, y: 0.6 * 1920 + 28 }, "com a letra mais pequena já cabe por baixo");
  // Uma cara que enche o quadro, com legendas: nem em cima nem por baixo. Vai para o pescoço, e não para os olhos.
  assert.deepEqual(onde([0.1, 0.07, 0.85, 0.6], 640), { t: 84, y: 1920 - 640 - 30 - 84 * 2.24 });
});

test("o cartão do fim diz a data e o local de uma formação, com o tempo de os ler", () => {
  const percebido = filmado({}, { cartao: ["Dia 12 de janeiro, às 19h", "no Porto"] });
  const precisa = [{ nome: "a data", padrao: "janeiro" }];
  assert.deepEqual(oQueDizOFecho(projecto({ codigo: "promocao", percebido }), { precisa }), { texto: "Dia 12 de janeiro, às 19h · No Porto", texto_2: "Inscreve-te", duracao_ms: 1200 + (36 + 11) * 60 });
  const comChamada = { ...percebido, cartao: ["no Porto", "Inscreve-te no link da bio"] };
  assert.deepEqual(oQueDizOFecho(projecto({ codigo: "promocao", percebido: comChamada }), { precisa }), { texto: "No Porto", texto_2: "Inscreve-te no link da bio", duracao_ms: 1200 + (8 + 26) * 60 });
  assert.equal(oQueDizOFecho(projecto({ codigo: "evento", percebido }), { precisa: [] }), null, "o que já aconteceu não tem de dizer quando é");
  assert.equal(oQueDizOFecho(projecto({ codigo: "promocao" }), { precisa }), null);
  assert.equal(oQueDizOFecho(projecto({ codigo: "aviso", percebido: filmado({}, { cartao: Array(3).fill("x".repeat(34)) }) }), { precisa })?.duracao_ms, 6000);
});

test("a conversa de quem filma não se legenda nem conta como voz, onde o vídeo também se faz sem ela", () => {
  // Doze palavras em vinte segundos: há quem fale atrás da câmara.
  const falas = [fala("a", 0, 6000)];
  const quantas = (codigo: string, como: string, mais: object = {}) => ditasNoVideo({ ...projecto({ codigo, falas, percebido: filmado({ a: como }), ...mais }) }).length;
  assert.equal(quantas("evento", "ambiente"), 0);
  assert.equal(quantas("produto", "maos"), 0);
  assert.deepEqual([quantas("evento", "conversa"), quantas("tecnica", "maos"), quantas("testemunho", "ambiente")], [12, 12, 12]);
  assert.equal(quantas("evento", "ambiente", { ia: { planos: [{ bruto_id: "a", papel: "fala", inicio_ms: 1000, fim_ms: 3000 }] } }), 12, "a IA viu alguém a falar neste plano");
  assert.equal(ditasNoVideo(projecto({ codigo: "evento", falas, percebido: null })).length, 12, "sem se saber como foi filmado, fica como era");
});

test("com música, cala-se a câmara nos planos em que quem filma fala; sem música, não", () => {
  const peca = { codigo: "evento", falas: [fala("a", 0, 6000)], percebido: filmado({ a: "ambiente" }) };
  assert.deepEqual(calados(projecto(peca)), []);
  assert.deepEqual(calados(projecto({ ...peca, musica: { nome: "x" } })), [[0, 8000]], "no segundo plano ninguém diz nada");
  assert.deepEqual(calados(projecto({ ...peca, codigo: "tecnica", musica: { nome: "x" } })), []);
});

test("os objectivos que também se fazem sem voz são os que têm um molde para isso", () => {
  const fichas: { codigo: string; publicidade?: object; sem_voz?: object }[] = JSON.parse(readFileSync(new URL("../src-tauri/src/ia/objectivos.json", import.meta.url), "utf8"));
  assert.deepEqual(fichas.filter((f) => f.publicidade || f.sem_voz).map((f) => f.codigo).sort(), [...TAMBEM_SEM_VOZ].sort());
});

test("o nome entra num plano em que se vê a pessoa, e nunca com outro por cima", () => {
  const percebido = filmado({ a: "conversa" }, { pessoas: [{ nome: "Marta Pinto", funcao: "Formadora", bruto_id: "a" }] });
  const tapa = { bruto_id: "c", inicio_ms: 0 };
  const clips = [{ ...clip("1", "a", 0, 4000, 0), por_cima: tapa }, clip("2", "a", 4000, 9000, 4000)];
  const nomes = (v: object[]) => (comNomes(projecto({ clips: v as typeof clips, percebido }), novoId).motion.pecas ?? []).filter((x) => x.tipo === "nome");
  const [so] = nomes(clips);
  assert.ok(so.no_bruto_ms >= 4000, `entra aos ${so.no_bruto_ms}`);
  // Sai quando lhe põem uma imagem por cima, e se não der para ler, espera por outro plano.
  const [curto] = nomes([clip("1", "a", 0, 1500, 0), { ...clip("2", "a", 1500, 4000, 1500), por_cima: tapa }, clip("3", "a", 4000, 9000, 4000)]);
  assert.ok(curto.no_bruto_ms >= 4000, `entra aos ${curto.no_bruto_ms}`);
});

// ── «Fazer outra vez» ──

const passoVisto = (id: string, i: number, f: number, descricao: string) => ({ id, bruto_id: "a", inicio_ms: i, fim_ms: f, descricao, papel: "processo", etiquetas: [], desfocado: [], marcas_de_outros: [] });
const nomesDe = (p: Projecto) => (p.motion.pecas ?? []).filter((x) => x.ligado).map((x) => [x.tipo, x.texto]);

test("um nome corrigido ou tirado fica como a pessoa o deixou", () => {
  const p = projecto({ percebido: filmado({}, { pessoas: [{ bruto_id: "a", nome: "Marta Pito", funcao: "" }] }) });
  const posto = comNomes(p, novoId);
  const id = posto.motion.pecas![0].id;
  const certo = comNomes(mudarPeca(posto, id, { texto: "Marta Pinto", por: "davi" }), novoId);
  assert.deepEqual(nomesDe(certo), [["nome", "Marta Pinto"]], "o errado não volta");
  const sem = comNomes(tirarPeca(posto, id), novoId);
  assert.deepEqual(nomesDe(sem), []);
  assert.equal(pecasNoVideo(sem).length, 0);
  // Corrigido e depois tirado também não volta, e muito menos com o erro da IA.
  assert.deepEqual(nomesDe(comNomes(tirarPeca(mudarPeca(posto, id, { texto: "Marta Pinto", por: "davi" }), id), novoId)), []);
});

test("corrigir ou tirar um passo não leva os outros", () => {
  const planos = [passoVisto("p1", 0, 4000, "Lima a unha do polegar"), passoVisto("p2", 4000, 8000, "Pinta a unha de vermelho"), passoVisto("p3", 8000, 12_000, "Pinta a pétala branca")];
  const clips = [clip("1", "a", 0, 4000, 0), clip("2", "a", 4000, 8000, 4000), clip("3", "a", 8000, 12_000, 8000)];
  const { projecto: p } = comPartes(projecto({ codigo: "tecnica", falas: [], ia: { planos }, clips }), novoId);
  assert.equal(p.motion.pecas?.length, 3);
  const [, segundo, terceiro] = p.motion.pecas!;
  const mudado = comPartes(mudarPeca(p, segundo.id, { texto: "Pintar a cor base", por: "davi" }), novoId).projecto;
  assert.deepEqual(nomesDe(mudado).map((x) => x[1]), [p.motion.pecas![0].texto, "Pintar a cor base", terceiro.texto]);
  const tirado = tirarPeca(p, terceiro.id);
  assert.deepEqual(nomesDe(comPartes(tirado, novoId).projecto).length, 2);
  assert.ok(!proporPecas(tirado).some((x) => x.texto === terceiro.texto), "nem se torna a propor");
  const outro = tirarPeca(mudarPeca(p, terceiro.id, { texto: "Fazer a flor", por: "davi" }), terceiro.id);
  assert.ok(!proporPecas(outro).some((x) => x.texto === terceiro.texto), "nem corrigido antes de tirar");
});

test("o nome de quem fala não tira o primeiro capítulo", () => {
  const capitulos = [{ bruto_id: "a", inicio_ms: 0, titulo: "Preparar a unha" }, { bruto_id: "a", inicio_ms: 9000, titulo: "Aplicar" }];
  const p = comNomes(projecto({ codigo: "aula", ia: { capitulos }, percebido: filmado({}, { pessoas: [{ bruto_id: "a", nome: "Marta Pinto", funcao: "" }] }) }), novoId);
  assert.deepEqual(nomesDe(comPartes(p, novoId).projecto), [["nome", "Marta Pinto"], ["capitulo", "Preparar a unha"], ["capitulo", "Aplicar"]]);
});

test("um passo que o título não deixa ler não passa para cima do gesto seguinte", () => {
  const planos = [passoVisto("p1", 0, 2000, "Lima a unha do polegar"), passoVisto("p2", 2000, 7000, "Pinta a unha de vermelho"), passoVisto("p3", 7000, 12_000, "Pinta a pétala branca")];
  const clips = [clip("1", "a", 0, 2000, 0), clip("2", "a", 2000, 7000, 2000), clip("3", "a", 7000, 12_000, 7000)];
  const { projecto: p } = comPartes(projecto({ codigo: "tecnica", falas: [], ia: { planos }, clips, motion: { abertura: { ...parado, ligado: true, texto: "Flor vermelha" } } }), novoId);
  assert.deepEqual(p.motion.pecas?.map((x) => [x.texto, x.no_bruto_ms]), [["Pintar a unha", 2000], ["Pintar a pétala", 7000]], "o título sai com o plano dele");
});

test("se a data mudou no Hub, o título e o cartão que a montagem escreveu mudam com ela; os da pessoa ficam", () => {
  const precisa = [{ nome: "a data", padrao: "janeiro" }];
  const era = filmado({}, { titulo: "Curso a 12 de janeiro", cartao: ["dia 12 de janeiro"] });
  const passa = { ...era, titulo: "Curso a 19 de janeiro", cartao: ["dia 19 de janeiro"] } as never;
  const p0 = projecto({ codigo: "promocao", percebido: era });
  const cartao = oQueDizOFecho(p0, { precisa })!;
  const p = { ...comTitulo(p0), motion: { ...comTitulo(p0).motion, fecho: { ...parado, ligado: true, ...cartao, desenho: "x", logo_id: "l" } } } as unknown as Projecto;
  const q = comPercebido(p, passa, { precisa });
  // Já ligados e com o texto novo: se a montagem parar logo a seguir, o vídeo não fica sem título nem data.
  const { abertura: a, fecho: f } = q.motion;
  assert.deepEqual([a.ligado, a.texto, a.desenho, f.ligado, f.texto, f.texto_2, f.logo_id, f.desenho], [true, "Curso a 19 de janeiro", null, true, "Dia 19 de janeiro", cartao.texto_2, "l", null]);
  // Os que alguém desligou mudam de texto, e continuam desligados.
  const desligados = { ...p, motion: { ...p.motion, abertura: { ...p.motion.abertura, ligado: false }, fecho: { ...p.motion.fecho, ligado: false } } };
  const d = comTitulo(comPercebido(desligados, passa, { precisa }));
  assert.deepEqual([d.motion.abertura.ligado, d.motion.fecho.ligado, fechoPorTocar(d)], [false, false, false]);
  // Montou-se antes de haver data: o cartão só tinha a chamada, e passa a dizê-la.
  const semData = { ...p, ia: { ...p.ia, percebido: { ...era, cartao: [] } }, motion: { ...p.motion, fecho: { ...p.motion.fecho, texto: "", texto_2: cartao.texto_2 } } } as unknown as Projecto;
  assert.equal(comPercebido(semData, passa, { precisa }).motion.fecho.texto, "Dia 19 de janeiro");
  // E se deixou de haver título, sai.
  assert.equal(comPercebido(p, { ...era, titulo: "" } as never, { precisa }).motion.abertura.ligado, false);
  const dela = { ...p, motion: { ...p.motion, abertura: { ...p.motion.abertura, texto: "O meu título" }, fecho: { ...p.motion.fecho, texto: "Só a marca" } } };
  assert.equal(comPercebido(dela, passa, { precisa }).motion, dela.motion);
  assert.equal(comPercebido(p, era as never, { precisa }).motion, p.motion, "não mudou nada");
});

test("uma explicação curta atrás da câmara é a voz do vídeo; e o que se achou conversa pode voltar", () => {
  // Um minuto de mãos com nove segundos de explicação seguida: menos de um quarto do ficheiro.
  const minuto = (falas: ReturnType<typeof fala>[], codigo = "produto", mais: Peca = {}) => {
    const p = projecto({ codigo, falas, percebido: filmado({ a: "maos" }), clips: [clip("1", "a", 0, 60_000, 0)], ...mais });
    return { ...p, brutos: p.brutos.map((b) => ({ ...b, media: { ...b.media, duracao_ms: 60_000 } })) } as Projecto;
  };
  assert.equal(ditasNoVideo(minuto([fala("a", 10_000, 19_000)])).length, 18);
  assert.equal(haVoz(minuto([fala("a", 10_000, 19_000)])), true);
  assert.equal(haVoz(minuto([fala("a", 10_000, 19_000)], "tecnica")), true);
  // Frases soltas de quem filma, espalhadas: nenhuma chega a ser uma explicação.
  const soltas = { bruto_id: "a", palavras: [0, 20_000, 40_000].flatMap((t) => fala("a", t, t + 3000).palavras) };
  const p = minuto([soltas], "evento", { musica: { nome: "x" } });
  assert.deepEqual([ditasNoVideo(p).length, calados(p), comConversaDeFundo(p).length, haVoz(p)], [0, [[0, 60_000]], 1, false]);
  const q = paraSeOuvir(p);
  assert.deepEqual([ditasNoVideo(q).length, calados(q), comConversaDeFundo(q).length, haVoz(q)], [18, [], 0, true]);
  assert.equal(paraSeOuvir(q).legendas.textos.length, 18, "outra vez, não repete");
  // Corrigir uma palavra e voltar atrás não a cala outra vez.
  const o = [{ bruto_id: "a", inicio_ms: 0, ouvido: "então" }];
  const mexida = ["olha", "então"].reduce((x, t) => ({ ...x, legendas: { ...x.legendas, textos: corrigirLegenda(x.legendas.textos, o, ["então"], t) } }), q);
  assert.deepEqual([mexida.legendas.textos.length, calados(mexida)], [18, []]);
  // Um plano por cima não muda o que se ouve: calam-se os mesmos segundos, e se a fala é para se ouvir, ouve-se toda.
  const tapa = { bruto_id: "b", inicio_ms: 0, plano: "1" };
  const partes = [clip("1", "a", 0, 1000, 0), { ...clip("x-p1", "a", 1000, 2000, 1000), por_cima: tapa }, clip("x-d", "a", 2000, 60_000, 2000)];
  const comTapa = (ia: object) => minuto([soltas], "evento", { musica: { nome: "x" }, clips: partes, ia });
  assert.deepEqual([calados(comTapa({})), comConversaDeFundo(comTapa({})).length], [[[0, 60_000]], 1]);
  const alguemFala = comTapa({ planos: [{ bruto_id: "a", papel: "fala", inicio_ms: 0, fim_ms: 900 }] });
  assert.deepEqual([calados(alguemFala), ditasNoVideo(alguemFala).length], [[], 18]);
});

test("um vídeo que já vem montado traz a música dele", () => {
  const m = { caminho: "x", tipo: "musica", duracao_ms: 90_000, licenca: "Envato", por_perguntar: false, existe: true, entrou_em: "2026-12-01", contagem: null };
  const p = projecto({ codigo: "evento", falas: [], percebido: filmado({ a: "ja_montado" }) });
  assert.equal(musicaParaMontar(p, [m])?.caminho, "x", "sem som, faz falta");
  assert.equal(musicaParaMontar({ ...p, brutos: p.brutos.map((b) => ({ ...b, media: { ...b.media, audio: {} } })) } as unknown as Projecto, [m]), null);
});
