// O trabalho de Foto aberto. Vive fora dos componentes: sai-se do ecrã, volta-se, e está como ficou.
// Guarda sozinho na pasta dos trabalhos, pouco depois de cada mudança.
import { abrirForaDaTroca, comAFichaDeAgora } from "../modelos/fichaDeAgora";
import { useSyncExternalStore } from "react";
import { linguaAgora, traduzir } from "../../lingua/lingua";
import type { PecaNaFila } from "../inicio/hub";
import { destinosDaImagem, medidaDaPeca } from "./medidas";
import { ErroDaFoto, motor, paraErro } from "./motor";
import type { Aviso, DadosDoTrabalho, Documento, Passo, PecaDaFoto, Resposta, Trabalho } from "./tipos";

export interface EstadoDaFoto {
  fase: "vazio" | "a_abrir" | "aberto" | "caiu";
  /** Pediu-se para abrir outra coisa, e está a guardar-se esta antes. */
  aSair: boolean;
  doc: Documento | null;
  caminho: string | null;
  dados: DadosDoTrabalho | null;
  guardado: "guardado" | "por_guardar" | "a_guardar" | "falhou";
  /** A última coisa que correu mal; sai quando se fecha ou quando a seguinte corre bem. */
  erro: ErroDaFoto | null;
  /** O que o ficheiro aberto tinha e o motor não respeita. */
  avisos: Aviso[];
  /** Há um pedido à espera há mais do que um instante. */
  aTrabalhar: boolean;
}

const VAZIO: EstadoDaFoto = { fase: "vazio", aSair: false, doc: null, caminho: null, dados: null, guardado: "guardado", erro: null, avisos: [], aTrabalhar: false };
let e = VAZIO;
const ouvintes = new Set<() => void>();
function mudar(m: Partial<EstadoDaFoto>) {
  e = { ...e, ...m };
  ouvintes.forEach((f) => f());
}
export const fotoAgora = () => e;
export const useFoto = () => useSyncExternalStore((f) => (ouvintes.add(f), () => void ouvintes.delete(f)), fotoAgora);

export type Dano = Resposta["dano"];
/** Quem desenha a tela: recebe o que mudou e diz quando o que se vê já está em dia. */
type Tela = { /** `rapida`: a meio de um gesto; a certa vem quando ele parar. */ refazer: (dano: Dano, passos: Passo[] | null, rapida?: boolean) => Promise<void>; miniatura: () => string | null; /** Troca já a versão rápida pela certa. */ certa: () => Promise<void> };
let tela: Tela | null = null;
export function ligarTela(t: Tela) {
  tela = t;
  porMiniatura();
  return () => {
    if (tela === t) tela = null;
  };
}

/** Um trabalho aberto e ainda não mexido também se reconhece na lista. */
function porMiniatura() {
  const { caminho } = e;
  if (!caminho || e.dados?.miniatura) return;
  setTimeout(() => {
    if (e.caminho !== caminho || e.fase !== "aberto" || e.dados?.miniatura) return;
    const miniatura = tela?.miniatura();
    if (miniatura) void anotar({ miniatura }).catch(() => undefined);
  }, 1200);
}

const t = (chave: Parameters<typeof traduzir>[1]) => traduzir(linguaAgora().lingua, chave);
/** Que imagem é, ao certo. */
export const versaoDe = (d: Pick<Documento, "abertura" | "revisao">) => `${d.abertura}:${d.revisao}`;
export const daFoto = (p: PecaNaFila): PecaDaFoto => ({ id: p.id, titulo: p.titulo, marca: p.marca ?? null, destinos: destinosDaImagem(p) });

// ── À espera ──
let aEspera = 0;
async function comEspera<T>(f: () => Promise<T>): Promise<T> {
  aEspera++;
  const relogio = setTimeout(() => mudar({ aTrabalhar: true }), 400);
  try {
    return await f();
  } finally {
    clearTimeout(relogio);
    if (--aEspera === 0 && e.aTrabalhar) mudar({ aTrabalhar: false });
  }
}

// ── Guardar ──
let relogioDeGuardar: ReturnType<typeof setTimeout> | null = null;
/** Desde quando há mudanças por gravar: quem não pára de mexer também tem de ficar guardado. */
let porGuardarDesde = 0;
/** A revisão que está no disco. */
let noDisco = -1;
function marcarPorGuardar() {
  if (relogioDeGuardar) clearTimeout(relogioDeGuardar);
  porGuardarDesde ||= Date.now();
  if (e.guardado !== "a_guardar") mudar({ guardado: "por_guardar" });
  if (porDecidir) return;
  relogioDeGuardar = setTimeout(() => void guardarJa(), Math.min(1500, Math.max(0, porGuardarDesde + 15_000 - Date.now())));
}

/** Há uma janela aberta a mostrar o que faria: enquanto não se aplica nem se cancela, não vai para o disco. Isto cancela-a. */
let porDecidir: (() => Promise<void>) | null = null;
export function ficaPorDecidir(cancelar: (() => Promise<void>) | null) {
  porDecidir = cancelar;
  if (!cancelar && e.fase === "aberto" && e.doc && e.doc.revisao !== noDisco) marcarPorGuardar();
}
/** Sair do ecrã com uma janela aberta: o que ela mostrava não fica. */
export async function sair() {
  await porDecidir?.();
  await guardarJa();
}

let aGuardar: Promise<void> | null = null;
export function guardarJa(): Promise<void> {
  if (relogioDeGuardar) clearTimeout(relogioDeGuardar);
  relogioDeGuardar = null;
  if (porDecidir) return Promise.resolve();
  // Um de cada vez; se entretanto se mexeu, o que está a correr volta a marcar.
  return (aGuardar ??= (async () => {
    await tela?.certa(); // a miniatura tira-se da tela
    if (porDecidir) return; // abriu-se uma janela entretanto: grava-se quando ela fechar
    const { caminho, dados, doc, fase } = e;
    if (fase !== "aberto" || !caminho || !dados || !doc) return;
    if (doc.revisao === noDisco) {
      if (e.guardado !== "guardado") mudar({ guardado: "guardado" });
      return;
    }
    const novos = { ...dados, largura: doc.largura, altura: doc.altura, miniatura: tela?.miniatura() ?? dados.miniatura };
    mudar({ guardado: "a_guardar", dados: novos });
    porGuardarDesde = 0;
    try {
      const { revisao } = await motor.guardar(caminho, novos);
      if (e.caminho !== caminho) return;
      noDisco = revisao;
      if (e.doc?.revisao === revisao) mudar({ guardado: "guardado" });
      else {
        mudar({ guardado: "por_guardar" });
        marcarPorGuardar();
      }
    } catch (x) {
      if (e.caminho === caminho) falhou(x, { guardado: "falhou" });
    }
  })().finally(() => (aGuardar = null)));
}

function falhou(x: unknown, m: Partial<EstadoDaFoto> = {}) {
  const erro = paraErro(x);
  mudar({ ...m, erro, ...(erro.codigo === "motor_parou" && e.fase === "aberto" ? { fase: "caiu" as const } : {}) });
}
/** Desenhar também pode falhar, e aí ninguém pediu mudança nenhuma que o dissesse. */
export const telaFalhou = (x: unknown) => void (e.fase === "aberto" && falhou(x));
export const calarErro = () => mudar({ erro: null });
export const calarAvisos = () => mudar({ avisos: [] });

// ── Abrir ──
/** Abre qualquer coisa, uma de cada vez. Se falhar, o que estava aberto continua. */
async function abrirCom(f: () => Promise<{ r: Resposta; trabalho: Trabalho; avisos?: Aviso[]; noDisco: number }>): Promise<boolean> {
  if (e.aSair || e.fase === "a_abrir") return false;
  const havia = e.fase === "aberto";
  let largado = false;
  try {
    mudar({ aSair: true, erro: null });
    if (havia) {
      await emDia();
      if (e.guardado !== "guardado" || emCurso()) throw new ErroDaFoto("por_guardar", e.erro?.detalhe ?? "");
    }
    largado = true;
    mudar({ fase: "a_abrir" });
    const { r, trabalho, avisos, noDisco: gravada } = await comEspera(f);
    noDisco = gravada;
    mudar({ fase: "aberto", aSair: false, doc: r.estado, caminho: trabalho.caminho, dados: trabalho.dados, avisos: avisos ?? [], guardado: "guardado", erro: null });
    void tela?.refazer(null, null);
    if (tela) porMiniatura();
    return true;
  } catch (x) {
    const erro = paraErro(x);
    if (!largado) mudar({ aSair: false, erro }); // nem se chegou a pedir o outro
    else mudar({ ...((havia && (await voltarAoDeAntes())) || VAZIO), erro, aSair: false });
    return false;
  }
}

/** O motor só larga o documento de antes depois de ter lido o novo. Se já o largou, abre-se do disco, onde ficou guardado. */
async function voltarAoDeAntes(): Promise<Partial<EstadoDaFoto> | null> {
  const { doc, caminho } = e;
  if (!doc || !caminho) return null;
  let r: Resposta | null = await motor.estado().catch(() => null);
  if (r?.estado.abertura !== doc.abertura) {
    r = await motor.abrir(caminho, t("f.camada.fotografia")).catch(() => null);
    if (r) noDisco = r.estado.revisao;
  }
  return r && { fase: "aberto", doc: r.estado, guardado: "guardado" };
}

const trabalhoNovo = (titulo: string, peca: PecaDaFoto | null, origem: string | null, d: Documento): DadosDoTrabalho => ({
  titulo, peca, origem, largura: d.largura, altura: d.altura, miniatura: null, entrega: null,
});

export function comecar(p: { largura: number; altura: number; titulo: string; peca?: PecaDaFoto | null }) {
  return abrirCom(async () => {
    const r = await motor.novo({ largura: p.largura, altura: p.altura, cor: "#ffffff", nome: p.titulo, nomeDoFundo: t("f.camada.fundo") });
    const trabalho = await motor.criar(p.titulo, trabalhoNovo(p.titulo, p.peca ?? null, null, r.estado));
    return { r, trabalho, noDisco: r.estado.revisao };
  });
}

const nomeSemExtensao = (caminho: string) => (caminho.split(/[\\/]/).pop() ?? "").replace(/\.[^.]+$/, "") || "Foto";

/** Um ficheiro de fora passa logo a trabalho nosso: o original não se volta a tocar. */
export function abrirFicheiro(caminho: string, peca: PecaDaFoto | null = null) {
  return abrirCom(async () => {
    const r = await motor.abrir(caminho, t("f.camada.fotografia"));
    const titulo = peca?.titulo ?? nomeSemExtensao(caminho);
    const trabalho = await motor.criar(titulo, trabalhoNovo(titulo, peca, caminho, r.estado));
    return { r, trabalho, avisos: r.resultado.avisos, noDisco: r.estado.revisao };
  });
}

/** Outro módulo vai escrever nestes ficheiros: se um deles é o que está aberto, grava-se e larga-se, para não haver dois a escrever. */
export async function largarSe(caminhos: string[]) {
  if (!e.caminho || !caminhos.includes(e.caminho)) return;
  if (e.fase === "aberto") {
    await sair();
    await emDia();
    if (e.guardado !== "guardado" || emCurso()) throw new ErroDaFoto("por_guardar", e.erro?.detalhe ?? "");
  }
  mudar(VAZIO);
}

export function abrirTrabalho(tr: Trabalho) {
  if (e.fase === "aberto" && e.caminho === tr.caminho) return Promise.resolve(true);
  return abrirForaDaTroca(() => abrirCom(async () => {
    const r = await motor.abrir(tr.caminho, t("f.camada.fotografia"));
    const dados = (await comAFichaDeAgora(motor.trabalhos, tr)) ?? trabalhoNovo(nomeSemExtensao(tr.caminho), null, null, r.estado);
    return { r, trabalho: { ...tr, dados }, avisos: r.resultado.avisos, noDisco: r.estado.revisao };
  }));
}

/** A peça do Hub: continua o trabalho dela, se já houver neste computador, ou começa um na medida do destino. */
export async function abrirPeca(peca: PecaDaFoto): Promise<boolean> {
  if (e.fase === "aberto" && e.dados?.peca?.id === peca.id) {
    if (JSON.stringify(e.dados.peca) !== JSON.stringify(peca)) await anotar({ peca }).catch(falhou); // o destino pode ter mudado no Hub entretanto
    return true;
  }
  let trabalhos: Trabalho[];
  try {
    trabalhos = await motor.trabalhos();
  } catch (x) {
    // Sem a lista não se sabe se já há trabalho desta peça: começar outro em branco escondia-o.
    mudar({ erro: paraErro(x) });
    return false;
  }
  const existente = trabalhos.find((x) => x.dados?.peca?.id === peca.id);
  if (existente?.dados) return abrirTrabalho({ ...existente, dados: { ...existente.dados, peca } });
  const m = medidaDaPeca(peca.destinos);
  return comecar({ largura: m.largura, altura: m.altura, titulo: peca.titulo, peca });
}

/** Depois de o motor cair: a última gravação. */
export async function reabrir(): Promise<boolean> {
  const { caminho, dados } = e;
  if (!caminho) return false;
  mudar({ fase: "vazio" });
  const abriu = await abrirTrabalho({ caminho, dados, mexido_ms: 0 });
  if (!abriu) mudar({ fase: "caiu", caminho, dados }); // o botão fica: pode ser só o ficheiro preso por um instante
  return abriu;
}

// ── Mexer ──
/** O que se pediu ao motor e ainda não está feito, pela ordem em que se pediu. `chave`: é uma prévia. */
interface Pedido { chave: string | null; f: () => Promise<Resposta>; passos: Passo[] | null; fim?: (x: Feito) => void }
type Feito = { r: Resposta | null; tudo?: boolean };
const fila: Pedido[] = [];
let aFazer: Promise<void> | null = null;
/** Antes de gravar, exportar ou abrir outra coisa, espera-se por isto. */
export const emCurso = () => aFazer !== null;

function pedir(p: Pedido): Promise<void> {
  fila.push(p);
  return (aFazer ??= (async () => {
    try {
      for (let q = fila.shift(); q; q = fila.shift()) {
        const x = await pedirMudanca(q.f);
        q.fim?.(x);
        // Numa prévia espera-se pelo desenho: é o que faz saltar as que chegam depressa de mais.
        if (q.chave !== null) await desenhar(x, q.passos, true);
      }
    } finally {
      aFazer = null; // no mesmo instante em que a fila se esgota: o pedido seguinte já não apanha esta volta
    }
  })());
}
const desenhar = async (x: Feito, passos: Passo[] | null, rapida = false) => void ((x.tudo || x.r) && (await tela?.refazer(x.r?.dano ?? null, passos, rapida).catch(() => undefined)));

async function mexer(f: () => Promise<Resposta>, passos: Passo[] | null): Promise<Resposta | null> {
  const x = await new Promise<Feito>((fim) => void pedir({ chave: null, f, passos, fim }));
  await desenhar(x, passos);
  return x.r;
}
/** `tudo`: falhou, e o ecrã refaz-se inteiro. */
async function pedirMudanca(f: () => Promise<Resposta>): Promise<Feito> {
  if (e.fase !== "aberto") return { r: null };
  try {
    const r = await comEspera(f);
    mudar({ doc: r.estado, erro: null });
    if (r.estado.revisao !== noDisco) marcarPorGuardar();
    return { r };
  } catch (x) {
    falhou(x);
    if (e.fase !== "aberto") return { r: null };
    // Um gesto falhado volta atrás no motor; o ecrã pergunta-lhe como ficou.
    const r = await motor.estado().catch(() => null);
    if (r) mudar({ doc: r.estado });
    if (r && r.estado.revisao !== noDisco) marcarPorGuardar();
    return { r: null, tudo: r !== null };
  }
}

const nomesDeFabrica = () => ({ Layer: t("f.tipo.pixeis"), Group: t("f.tipo.grupo"), Shape: t("f.fer.forma"), Background: t("f.camada.fundo"), copy: t("f.copia_de") });

/** Um gesto: os passos fazem-se todos ou nenhum, e desfazem-se de uma vez. */
export const fazer = (...passos: Passo[]) => mexer(() => motor.fazer(passos, undefined, nomesDeFabrica()), passos);

/**
 * Enquanto se arrasta: cada chamada com a mesma chave substitui a anterior, na imagem e no «Desfazer». As que chegam mais
 * depressa do que o motor desenha saltam-se; a última de cada chave faz-se sempre.
 */
export function previa(chave: string, passos: Passo[]): Promise<void> {
  const f = () => motor.fazer(passos, chave, nomesDeFabrica());
  const ultimo = fila[fila.length - 1];
  if (ultimo?.chave !== chave || !aFazer) return pedir({ chave, f, passos });
  Object.assign(ultimo, { f, passos });
  return aFazer;
}
/** Até a última prévia pedida estar na imagem. */
export const esperarPrevia = async () => void (await aFazer);
let numeroDoGesto = 0;
/** Uma chave por gesto: arrastar o mesmo botão duas vezes são dois passos no «Desfazer». */
export const novoGesto = (nome: string) => `${nome}#${++numeroDoGesto}`;

const andar = (f: () => Promise<Resposta>) => mexer(f, null);
/** Salta para um passo do histórico; 0 é como se abriu. */
export const andarPara = (passo: number) => andar(() => motor.irPara(passo));
export const desfazer = () => andar(motor.desfazer);
export const refazer = () => andar(motor.refazer);
export const aceitarPrevia = (chave: string) => andar(() => motor.aceitar(chave));
/** Desiste do gesto com esta chave: sai da imagem e do «Desfazer», se lá chegou a estar. */
export const largarPrevia = (chave: string) => andar(() => motor.largar(chave));
export const colocar = (caminho: string) => andar(() => motor.colocar(caminho, nomeSemExtensao(caminho)));
export const colocarBytes = (bytes: Uint8Array, extensao: string, nome: string) => andar(() => motor.colocarBytes(bytes, extensao, nome));

/** O que se sabe do trabalho além da imagem (a entrega). */
export async function anotar(m: Partial<DadosDoTrabalho>) {
  if (!e.dados || !e.caminho) return;
  const dados = { ...e.dados, ...m };
  mudar({ dados });
  await motor.anotar(e.caminho, dados);
}
/** Espera pelo que estiver a correr e grava: antes de exportar, entregar ou abrir outra coisa. */
export async function emDia() {
  await porDecidir?.();
  // A gravação que já ia a meio pode ser de antes da última mudança: repete-se até nada faltar.
  for (let i = 0; i < 5; i++) {
    while (aFazer) await aFazer;
    await guardarJa();
    if (e.guardado === "falhou" || (e.guardado === "guardado" && !emCurso())) return;
  }
}
