// Uma peça em várias medidas: cada medida é um trabalho normal da Foto ou do Vetor, e a ficha de cada um diz a que conjunto
// pertence. O modelo só se lê. Vive fora dos componentes: sai-se do ecrã a meio de uma gravação e ela acaba.
import { trocarSozinho } from "./fichaDeAgora";
import { useSyncExternalStore } from "react";
import { paraErro, type ErroDoMotor } from "../../motores/erro";
import { motor as motorDaFoto } from "../foto/motor";
import { entregaAcabada } from "../foto/entregar";
import type { PecaDaFoto } from "../foto/tipos";
import { fotoAgora, largarSe as largarDaFoto } from "../foto/trabalho";
import { motor as motorDoVetor } from "../vetor/motor";
import { largarSe as largarDoVetor, vetorAgora } from "../vetor/trabalho";
import { DE_FABRICA } from "./deFabrica";
import type { AvisoDaMedida } from "./medir";
import { gravar, naMesa, paraDataUrl, preparar, trocar, type Mesa, jaExistem } from "./mesa";
import { avisosDe, folhaDa, levarLugares, paraMedir, textosQueNaoCabem } from "./partes";
import type { Aberto, Conjunto, Ferramenta, IdDaMedida, Modelo, ParteDoModelo, TrabalhoDoConjunto, LugarDaImagem } from "./tipos";

/** O lado maior da imagem com que se vê cada medida, e o da miniatura que fica na ficha. */
const A_VER = 900;
const MINIATURA = 320;

export interface MedidaAberta {
  trabalho: TrabalhoDoConjunto;
  aberto: Aberto | null;
  imagem: string | null;
  avisos: AvisoDaMedida[];
  erro: ErroDoMotor | null;
}
export interface EstadoDoConjunto { id: string | null; titulo: string; ferramenta: Ferramenta; medidas: MedidaAberta[]; aFazer: boolean; /** Campos em que se está a escrever e que ainda não se mandaram gravar. */ aEscrever: number; /** Campos com o que se escreveu e não se conseguiu gravar. */ porGravar: number; erro: ErroDoMotor | null }

const VAZIO: EstadoDoConjunto = { id: null, titulo: "", ferramenta: "foto", medidas: [], aFazer: false, aEscrever: 0, porGravar: 0, erro: null };
let e = VAZIO;
const ouvintes = new Set<() => void>();
const mudar = (m: Partial<EstadoDoConjunto>) => { e = { ...e, ...m }; ouvintes.forEach((f) => f()); };
export const conjuntoAgora = () => e;
export const useConjunto = () => useSyncExternalStore((f) => (ouvintes.add(f), () => void ouvintes.delete(f)), conjuntoAgora);
export const calarErro = () => { if (e.id) porDizer.delete(e.id); mudar({ erro: null }); };

const conjuntoDe = (t: TrabalhoDoConjunto) => t.dados?.conjunto as Conjunto;
async function largar(f: Ferramenta, caminhos: string[]) {
  // O que está a abrir ainda não diz o que é: podia ser um destes, com a versão que se vai mudar.
  while ((f === "foto" ? fotoAgora() : vetorAgora()).fase === "a_abrir") await new Promise((r) => setTimeout(r, 50));
  if (f === "vetor") return largarDoVetor(caminhos);
  if (caminhos.includes(fotoAgora().caminho ?? "")) await entregaAcabada();
  return largarDaFoto(caminhos);
}

const trabalhosDe = async (f: Ferramenta) => (await (f === "foto" ? motorDaFoto : motorDoVetor).trabalhos()) as unknown as TrabalhoDoConjunto[];

const ORDEM: IdDaMedida[] = ["story", "post", "quadrado", "deitada"];
const porOrdem = (v: TrabalhoDoConjunto[]) => [...v].sort((a, b) => ORDEM.indexOf(conjuntoDe(a).medida) - ORDEM.indexOf(conjuntoDe(b).medida));

/** A ficha como está no disco: a Foto também lá escreve (a entrega, a peça), e a que o ecrã leu pode já ser velha. */
const doDisco = async (f: Ferramenta, t: TrabalhoDoConjunto) => (await trabalhosDe(f)).find((x) => x.caminho === t.caminho && x.dados?.conjunto) ?? t;

/** Um trabalho aberto e a ficha dele, lidos do disco ao mesmo tempo: uma mudança a meio trocava os números das camadas a um só deles. */
export const lerParaGuardar = (f: Ferramenta, caminho: string) => naFila(() => naMesa(f, async (m) => {
  const aberto = await m.abrir(caminho);
  const conjunto = (await trabalhosDe(f)).find((x) => x.caminho === caminho)?.dados?.conjunto ?? null;
  return { aberto, imagem: paraDataUrl(await m.imagem(900)), conjunto };
}));

/** As peças em várias medidas que há neste computador, a última mexida primeiro. */
export async function conjuntos(): Promise<TrabalhoDoConjunto[][]> {
  const todos = (await Promise.all([trabalhosDe("foto"), trabalhosDe("vetor")])).flat().filter((t) => t.dados?.conjunto?.id);
  const por = new Map<string, TrabalhoDoConjunto[]>();
  for (const t of todos) por.set(conjuntoDe(t).id, [...(por.get(conjuntoDe(t).id) ?? []), t]);
  const ultima = (v: TrabalhoDoConjunto[]) => Math.max(...v.map((t) => t.mexido_ms));
  return [...por.values()].sort((a, b) => ultima(b) - ultima(a)).map(porOrdem);
}

async function fichaDe(m: Mesa, titulo: string, aberto: Aberto, conjunto: Conjunto, resto: Record<string, unknown>) {
  const miniatura = paraDataUrl(await m.imagem(MINIATURA));
  return { ...resto, titulo, largura: aberto.largura, altura: aberto.altura, miniatura, conjunto } as unknown as NonNullable<TrabalhoDoConjunto["dados"]>;
}
async function gravarNova(m: Mesa, f: Ferramenta, titulo: string, aberto: Aberto, conjunto: Conjunto, resto: Record<string, unknown>) {
  return gravar(f, titulo, await fichaDe(m, titulo, aberto, conjunto, resto));
}

export interface Comeco {
  modelo: Modelo;
  medidas: IdDaMedida[];
  titulo: string;
  peca: PecaDaFoto | null;
  medidaDaPeca: IdDaMedida | null;
  t: Parameters<(typeof DE_FABRICA)[number]["passos"]>[0];
}
/**
 * Um trabalho por medida. O modelo abre-se, nunca se grava: o que se cria são ficheiros novos. Se uma medida falhar, ficam as que
 * já se fizeram e `erro` diz porquê: a que falta junta-se depois, em vez de se criarem todas outra vez.
 */
export function comecarDoModelo({ modelo, medidas, titulo, peca, medidaDaPeca, t }: Comeco): Promise<{ feitos: TrabalhoDoConjunto[]; erro: ErroDoMotor | null }> {
  const ficha = modelo.ficha;
  if (!ficha) return Promise.reject(paraErro({ codigo: "sem_modelo", detalhe: "" }));
  const f = ficha.ferramenta;
  const id = crypto.randomUUID();
  return naMesa(f, async (m) => {
    const feitos: TrabalhoDoConjunto[] = [];
    const fazer = async (medida: IdDaMedida) => {
      const fabrica = modelo.de === "programa" ? DE_FABRICA.find((x) => `p:${x.id}` === modelo.chave) : null;
      const original = fabrica ? await m.fabricar(fabrica.folha, fabrica.passos(t)) : await m.abrir(modelo.caminho as string);
      const partes: ParteDoModelo[] = fabrica ? fabrica.partes(t, original.partes) : ficha.partes;
      const antes = { largura: original.largura, altura: original.altura, partes: paraMedir(original.partes, partes, original) };
      // Um modelo com a forma certa e outro tamanho (em milímetros, ou ao dobro) também passa: o que o ecrã diz é o que sai.
      await m.passarPara(partes, folhaDa(medida));
      const aberto = await m.prender(partes);
      const conjunto: Conjunto = { id, titulo, ferramenta: f, medida, marca: ficha.marca, partes: levarLugares(partes, original, aberto), antes, modelo: { nome: modelo.nome, versao: ficha.versao, caminho: modelo.caminho, equipa: modelo.equipa && { id: modelo.equipa.id, ficheiro: modelo.equipa.ficheiro } } };
      // A peça do Hub só fica no trabalho da medida dela: há um por peça, e é esse que se entrega.
      feitos.push(await gravarNova(m, f, titulo, aberto, conjunto, { origem: null, ...(f === "foto" && { peca: medida === medidaDaPeca ? peca : null, entrega: null }) }));
    };
    // A da peça primeiro: é a que se entrega, e sem ela não se começa.
    for (const medida of ORDEM.filter((x) => medidas.includes(x)).sort((a, b) => Number(b === medidaDaPeca) - Number(a === medidaDaPeca))) {
      try {
        await fazer(medida);
      } catch (x) {
        if (!feitos.length) throw x;
        return { feitos, erro: paraErro(x) };
      }
    }
    return { feitos, erro: null };
  });
}

async function ver(m: Mesa, trabalho: TrabalhoDoConjunto, aberto: Aberto): Promise<MedidaAberta> {
  return { trabalho, aberto, imagem: paraDataUrl(await m.imagem(A_VER)), avisos: avisosDe(aberto, conjuntoDe(trabalho)), erro: null };
}
const por = (id: string, caminho: string, nova: MedidaAberta) => { if (e.id === id) mudar({ medidas: e.medidas.map((x) => (x.trabalho.caminho === caminho ? nova : x)) }); };

let aEspera = 0;
async function comEspera<T>(f: () => Promise<T>): Promise<T | null> {
  aEspera++;
  const { id } = e;
  mudar({ aFazer: true, erro: null });
  try {
    return await f();
  } catch (x) {
    // Já se saiu, ou está à vista outra peça: guarda-se para quando se voltar a esta.
    if (id && !(noEcra && e.id === id)) porDizer.set(id, paraErro(x));
    if (e.id === id) mudar({ erro: paraErro(x) });
    return null;
  } finally {
    if (--aEspera === 0) mudar({ aFazer: false });
  }
}

const lerMedida = (f: Ferramenta, trabalho: TrabalhoDoConjunto): Promise<MedidaAberta> =>
  naMesa(f, async (m) => { const aberto = await m.abrir(trabalho.caminho); return ver(m, await doDisco(f, trabalho), aberto); })
    .catch((x) => ({ trabalho, aberto: null, imagem: null, avisos: [], erro: paraErro(x) }));

/** Uma medida que não abre diz porquê no sítio dela, e as outras vêem-se na mesma. */
export function abrirConjunto(trabalhos: TrabalhoDoConjunto[], falhou: ErroDoMotor | null = null): Promise<unknown> {
  const c = conjuntoDe(trabalhos[0]);
  mudar({ id: c.id, titulo: c.titulo, ferramenta: c.ferramenta, medidas: porOrdem(trabalhos).map((trabalho) => ({ trabalho, aberto: null, imagem: null, avisos: [], erro: null })), erro: null });
  return comEspera(() => naFila(async () => {
    // Só agora: o que estava na fila antes disto também pode ter falhado.
    if (e.id === c.id) { mudar({ erro: falhou ?? porDizer.get(c.id) ?? e.erro }); porDizer.delete(c.id); }
    // Se a que está aberta no editor não se conseguir gravar, diz-se, e vêem-se todas na mesma: é por aqui que se volta a ela.
    await largar(c.ferramenta, trabalhos.map((t) => t.caminho)).catch((x) => { if (e.id === c.id) mudar({ erro: paraErro(x) }); });
    for (const { trabalho } of e.medidas) {
      if (e.id !== c.id) return;
      por(c.id, trabalho.caminho, await lerMedida(c.ferramenta, trabalho));
    }
  }));
}
/** Volta a ler do disco: depois de se acertar uma medida na Foto ou no Vetor. */
export async function relerConjunto(id: string): Promise<boolean> {
  const v = await comEspera(conjuntos);
  const este = v?.find((c) => conjuntoDe(c[0]).id === id);
  if (este) await abrirConjunto(este);
  else if (v) mudar(vazio());
  return !!este;
}
/** O que estiver a gravar-se acaba primeiro: a meio, umas medidas ficavam com o texto novo e outras com o velho. */
export const fecharConjunto = async () => { if (await tudoGravado()) mudar(vazio()); };

type Mudanca = (m: Mesa, parte: ParteDoModelo) => Promise<Aberto & { nova?: number; lugar?: LugarDaImagem }>;
/** Uma mudança inteira de cada vez: duas ao mesmo tempo gravavam por cima uma da outra, medida sim, medida não. */
let fila: Promise<unknown> = Promise.resolve();
const naFila = <T,>(f: () => Promise<T>): Promise<T> => { const r = fila.then(f); fila = r.catch(() => undefined); return r; };
/**
 * `n`: a parte, pela ordem do modelo. O número da camada já pode não ser o mesmo em todas as medidas.
 * Ou mudam todas ou nenhuma: se uma falhar, os ficheiros voltam ao que eram.
 */
export function mudarEmTodas(n: number, f: Mudanca): Promise<boolean> {
  const { id, ferramenta, titulo } = e;
  if (!id) return Promise.resolve(false);
  const aVista = e.medidas.filter((x) => !x.erro).map((x) => x.trabalho.caminho);
  return comEspera(() => naFila(async () => {
    // As medidas lêem-se do disco: entretanto pode ter-se aberto outra peça, ou juntado uma medida a esta.
    const medidas = porOrdem((await trabalhosDe(ferramenta)).filter((t) => t.dados?.conjunto?.id === id));
    const caminhos = medidas.map((t) => t.caminho);
    const falta = aVista.find((c) => !caminhos.includes(c));
    if (falta || !caminhos.length) throw paraErro({ codigo: "ficheiro_nao_encontrado", detalhe: falta ?? "" });
    await largar(ferramenta, caminhos);
    const vez = crypto.randomUUID();
    const feitas: MedidaAberta[] = [];
    const aTrocar: TrabalhoDoConjunto[] = [];
    try {
      for (const t of medidas) feitas.push(await naMesa(ferramenta, async (m) => {
        // Largar o editor pode ter gravado o que lá estava: a ficha lê-se outra vez.
        const antes = await doDisco(ferramenta, t);
        const c = conjuntoDe(antes);
        const parte = c.partes[n];
        const agora = await m.abrir(t.caminho).catch(() => { throw paraErro({ codigo: "medida_nao_abre", detalhe: `${folhaDa(c.medida).largura} × ${folhaDa(c.medida).altura}` }); });
        // Escondida também se muda: quando voltasse a mostrar-se, trazia o preço antigo.
        const esconder = agora.partes.some((p) => p.id === parte.id) ? null : await m.mostrar(parte.id);
        if (!esconder && !agora.partes.some((p) => p.id === parte.id)) return ver(m, antes, agora); // apagou-se nesta medida
        const feito = await f(m, parte);
        const aberto = esconder ? { ...feito, ...(await esconder(feito.nova ?? parte.id)) } : feito;
        const outro = (x: number) => (aberto.nova !== undefined && x === parte.id ? aberto.nova : x);
        const conjunto = { ...c, partes: c.partes.map((p) => ({ ...p, id: outro(p.id), ...(p === parte && aberto.lugar && { lugar: aberto.lugar }) })), antes: { ...c.antes, partes: c.antes.partes.map((p) => ({ ...p, id: outro(p.id) })) } };
        const dados = await fichaDe(m, titulo, aberto, conjunto, antes.dados ?? {});
        await preparar(ferramenta, vez, t.caminho, dados);
        aTrocar.push(antes);
        return ver(m, { ...antes, dados }, aberto);
      }));
    } catch (x) {
      await trocar(ferramenta, vez, []).catch(() => undefined);
      throw x;
    }
    // Até aqui nenhum ficheiro mudou. Se entretanto se abriu um deles no editor, larga-se: se lá se mexeu, a troca recusa-se.
    const trocados = await trocarSozinho(
      () => largar(ferramenta, caminhos).catch(async (x) => { await trocar(ferramenta, vez, []).catch(() => undefined); throw x; }),
      () => trocar(ferramenta, vez, aTrocar),
    ).catch(async (x) => {
      // Se nem voltar atrás se conseguiu, o ecrã mostra o que ficou nos ficheiros, e o campo diz que estão diferentes.
      for (const t of medidas) por(id, t.caminho, await lerMedida(ferramenta, t));
      throw x;
    });
    for (const m of feitas) por(id, m.trabalho.caminho, { ...m, trabalho: trocados.find((t) => t.caminho === m.trabalho.caminho) ?? m.trabalho });
    return true;
  })).then((r) => { if (r !== true) falhas++; return r === true; });
}

/** Uma medida a mais, feita da que já existe com a forma mais parecida, para levar o que entretanto se escreveu. */
export async function juntarMedida(medida: IdDaMedida): Promise<boolean> {
  const { id, ferramenta, titulo } = e;
  // A cópia faz-se do ficheiro: tem de lá estar o que se acabou de escrever. E é desta peça, não da que se abriu entretanto.
  if (!(await tudoGravado()) || e.id !== id) return false;
  const boas = e.medidas.filter((x) => !x.erro);
  if (!id || !boas.length || e.medidas.some((x) => conjuntoDe(x.trabalho).medida === medida)) return false;
  const para = folhaDa(medida);
  const forma = (x: MedidaAberta) => Math.abs(Math.log((x.trabalho.dados!.largura / x.trabalho.dados!.altura) / (para.largura / para.altura)));
  const de = boas.reduce((a, b) => (forma(b) < forma(a) ? b : a)).trabalho;
  return comEspera(() => naFila(async () => {
    await largar(ferramenta, [de.caminho]);
    const nova = await naMesa(ferramenta, async (m) => {
      const ficha = await doDisco(ferramenta, de);
      const c = conjuntoDe(ficha);
      const origem = await m.abrir(de.caminho);
      // As contas e os avisos são contra o modelo, e não contra esta medida, que já vem encolhida e pode já estar mal.
      const aberto = await m.passarPara(c.partes, para, c.antes);
      const dados = { ...ficha.dados, ...(ferramenta === "foto" && { peca: null, entrega: null }) };
      return ver(m, await gravarNova(m, ferramenta, titulo, aberto, { ...c, partes: levarLugares(c.partes, origem, aberto), medida }, dados), aberto);
    });
    if (e.id === id) mudar({ medidas: [...e.medidas, nova].sort((a, b) => ORDEM.indexOf(conjuntoDe(a.trabalho).medida) - ORDEM.indexOf(conjuntoDe(b.trabalho).medida)) });
    return true;
  })).then((r) => r === true);
}

/** Todas para uma pasta. `nome`: o ficheiro de cada medida, sem a pasta. `aceites`: os textos que não cabem e que se viram e aceitaram. */
export function exportarTodas(nome: (medida: IdDaMedida) => string, sobrepor: boolean, aceites: string[]): Promise<string[] | null> {
  const { ferramenta, medidas } = e;
  // Na fila das mudanças: uma a meio deixava o texto velho numas imagens e o novo nas outras.
  return comEspera(() => naFila(async () => {
    await largar(ferramenta, medidas.map((x) => x.trabalho.caminho));
    // Primeiro vêem-se todas: ou saem todas certas, ou não sai nenhuma sem se ter dito que falta texto.
    for (const { trabalho } of medidas) {
      const a = await naMesa(ferramenta, (m) => m.abrir(trabalho.caminho));
      const naoCabem = new Set(textosQueNaoCabem(a.partes));
      if (a.partes.some((p) => naoCabem.has(p.id) && !aceites.includes(p.texto ?? ""))) throw paraErro({ codigo: "texto_a_mais", detalhe: "" });
    }
    const la = sobrepor ? [] : await jaExistem(medidas.map(({ trabalho }) => nome(conjuntoDe(trabalho).medida)));
    if (la.length) throw paraErro({ codigo: "ja_existe", detalhe: la.join("\n") });
    const saida: string[] = [];
    for (const { trabalho } of medidas) {
      const caminho = nome(conjuntoDe(trabalho).medida);
      await naMesa(ferramenta, async (m) => { await m.abrir(trabalho.caminho); await m.exportar(caminho, sobrepor); });
      saida.push(caminho);
    }
    return saida;
  }));
}
/** O que se escreveu ou escolheu há menos de um segundo e ainda não se mandou gravar (Medidas.tsx). */
export const porMandar = new Set<() => void>();
/** Dos campos acima, aqueles em que há mesmo alguma coisa por mandar. */
const aEscrever = new Set<() => void>();
export const escreveu = (mandar: () => void) => { if (!aEscrever.has(mandar)) { aEscrever.add(mandar); mudar({ aEscrever: aEscrever.size }); } };
export const mandou = (mandar: () => void) => { if (aEscrever.delete(mandar)) mudar({ aEscrever: aEscrever.size }); };
/** Os campos que não se conseguiram gravar, e como se devolve cada um ao que está no ficheiro. */
const falhados = new Map<() => void, () => void>();
export const naoGravou = (mandar: () => void, repor: () => void) => { falhados.set(mandar, repor); mudar({ porGravar: falhados.size }); };
export const gravou = (mandar: () => void) => { if (falhados.delete(mandar)) mudar({ porGravar: falhados.size }); };
/** Falhou depois de se sair do ecrã: diz-se quando se voltar. */
/** O que falhou com o ecrã já fechado: diz-se quando se voltar a abrir a peça. */
const porDizer = new Map<string, ErroDoMotor>();
let noEcra = false;
export const estarNoEcra = () => { noEcra = true; return () => { noEcra = false; }; };
/** A saída quando não há maneira de gravar: os campos voltam ao que está nos ficheiros. */
export const largarMudancas = () => { [...falhados.values()].forEach((f) => f()); falhados.clear(); mudar({ porGravar: 0, erro: null }); };
let falhas = 0;
const vazio = () => ({ ...VAZIO, aEscrever: aEscrever.size, porGravar: falhados.size });
/**
 * Manda o que falta, o que falhou incluído, e espera que acabe de se gravar: antes de sair, de exportar, de juntar uma medida ou
 * de abrir uma na Foto ou no Vetor. `false`: não se gravou, e o que está no disco não é o que se vê nos campos.
 */
export async function tudoGravado(): Promise<boolean> {
  const antes = falhas;
  // Outra vez se entretanto se escreveu mais: quem chama vai sair ou exportar, e isso perdia-se.
  do {
    porMandar.forEach((f) => f());
    while (aEspera > 0) await naMesa(e.ferramenta, async () => undefined).then(() => new Promise((r) => setTimeout(r, 20)));
  } while (aEscrever.size && falhas === antes);
  return falhas === antes;
}
