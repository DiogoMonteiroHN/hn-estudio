// Vídeos curtos tirados de uma gravação comprida: o que se pode propor, o que se escolheu e quanto custa. Só funções puras; quem procura,
// corta e põe na fila é `fazerCurtos.ts`. O que a IA propõe e porquê está em `src-tauri/src/ia/curtos.rs`.
import { calados, porConfirmar, temImagem } from "../camaras/camaras.ts";
import { cadenciaCerta } from "../corte/cadencia.ts";
import type { Curto, Projecto } from "../corte/projecto";
import type { NaFila } from "./lote";

/** Abaixo disto não vale a pena procurar: o vídeo já é curto. */
const COMPRIDA_MS = 5 * 60_000;
/** Muitos planos de poucos segundos somam minutos, e não são uma gravação de alguém a falar. */
const FICHEIRO_MINIMO_MS = 2 * 60_000;
/** Quantos vêm já escolhidos, dos mais fortes. */
export const DE_ORIGEM = 3;

/** O Hub só aceita um pedido se ainda couber hoje o máximo que ele pode custar, e não o que se espera que custe. */
export const RESERVA_DO_HUB = 0.45;

/** Os ficheiros de onde se pode tirar um: compridos, com o som que se ouve no vídeo, e com imagem (deles, ou de uma câmara da mesma aula). */
const compridos = (p: Projecto) => {
  const mudos = calados(p);
  const camaras = (id: string) => (p.gravacoes ?? []).filter((g) => g.confirmada).map((g) => g.camaras.flatMap((c) => c.ficheiros.map((f) => f.bruto_id))).find((v) => v.includes(id)) ?? [];
  const comImagem = (id: string) => p.brutos.some((b) => (b.id === id || camaras(id).includes(b.id)) && temImagem(b));
  return p.brutos.filter((b) => !mudos.has(b.id) && b.media.audio && b.media.duracao_ms >= FICHEIRO_MINIMO_MS && comImagem(b.id));
};

/** Dá para procurar? Um vídeo curto não dá outros, e com câmaras por confirmar ouvia-se a mesma aula duas vezes. */
export const daParaCurtos = (p: Projecto): boolean =>
  !p.origem && porConfirmar(p).length === 0 && compridos(p).reduce((s, b) => s + b.media.duracao_ms, 0) >= COMPRIDA_MS;

/** O que falta ouvir antes de procurar. */
export const porOuvir = (p: Projecto): number => {
  const mudos = calados(p);
  return p.brutos.filter((b) => !mudos.has(b.id) && !p.corte.transcricoes.some((t) => t.bruto_id === b.id)).length;
};

/** Junta os novos ao fim: os que já lá estão podem ter projecto, e só daqui se chega a ele. A nota é a da última procura. */
export function comCurtos(p: Projecto, novos: Curto[], nota: string): Projecto {
  const antes = p.ia.curtos ?? [];
  return { ...p, ia: { ...p.ia, curtos: [...antes, ...novos.filter((x) => !antes.some((y) => y.id === x.id))], curtos_nota: nota } };
}

export const comCaminho = (p: Projecto, id: string, caminho: string): Projecto => ({
  ...p,
  ia: { ...p.ia, curtos: (p.ia.curtos ?? []).map((x) => (x.id === id ? { ...x, caminho } : x)) },
});

/** Como está cada um: por cortar, à espera de se fazer o vídeo, ou feito. */
export type EstadoDoCurto = "proposto" | "por_fazer" | "feito";

/** Os que vêm escolhidos quando se abre a lista. */
export const escolhidosDeOrigem = (v: Curto[], estados: Record<string, EstadoDoCurto>): string[] =>
  v.filter((x) => (estados[x.id] ?? "proposto") !== "feito").slice(0, DE_ORIGEM).map((x) => x.id);

/** O que custam e ocupam os escolhidos. Os que já se cortaram não ocupam mais. */
export function somar(conta: { id: string; dolares: number; bytes: number }[], v: Curto[], ids: string[]): { dolares: number; bytes: number } {
  return ids.reduce((s, id) => {
    const c = conta.find((x) => x.id === id);
    const cortado = Boolean(v.find((x) => x.id === id)?.caminho);
    return { dolares: s.dolares + (c?.dolares ?? 0), bytes: s.bytes + (cortado ? 0 : (c?.bytes ?? 0)) };
  }, { dolares: 0, bytes: 0 });
}

/** O que a fila ainda vai gastar hoje, do que se disse que custava. */
export const porGastar = (v: NaFila[]): number => v.filter((x) => x.estado.startsWith("a_")).reduce((s, x) => s + Math.max(0, x.dito - x.custou), 0);

/** Quantos se fazem hoje, por esta ordem, com o que resta do dia. `null` = não há limite. */
export function cabemHoje(custos: number[], resta: number | null): number {
  if (resta === null) return custos.length;
  let gasto = 0;
  const primeiraForaDoDia = custos.findIndex((c) => (gasto += c) + RESERVA_DO_HUB > resta);
  return primeiraForaDoDia < 0 ? custos.length : primeiraForaDoDia;
}

/** O que se diz no trecho, para se ler sem esperar pelo vídeo. */
export function oQueSeDiz(p: Projecto, c: Curto): string {
  const t = p.corte.transcricoes.find((x) => x.bruto_id === c.bruto_id);
  return (t?.palavras ?? []).filter((w) => w.inicio_ms >= c.inicio_ms && w.fim_ms <= c.fim_ms).map((w) => w.texto).join(" ");
}

/** As imagens por segundo de um projecto que já nasce com o vídeo lá dentro: as da câmara, se ninguém escolheu outras. */
export const comCadenciaDaCamara = (p: Projecto): Projecto =>
  p.cadencia_por === "auto" ? { ...p, destino: { ...p.destino, fps: cadenciaCerta(p.brutos, p.destino.codigo) } } : p;

/** «12:40», para dizer onde fica na gravação. */
export function aos(ms: number): string {
  const s = Math.floor(ms / 1000);
  const [h, m] = [Math.floor(s / 3600), Math.floor(s / 60) % 60];
  return `${h > 0 ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s % 60).padStart(2, "0")}`;
}
