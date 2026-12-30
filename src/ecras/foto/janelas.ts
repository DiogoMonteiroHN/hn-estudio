// O que os menus fazem: uma acção sem nada para regular vai logo ao motor; as outras abrem a janela ao lado da imagem, que
// mostra o resultado enquanto se mexe e só o deixa ficar com «Aplicar».
import { linguaAgora, traduzir } from "../../lingua/lingua";
import type { Chave } from "../../lingua/textos";
import { valoresDoAjuste } from "./ajustes";
import { accaoDe, passosDa, temJanela, valoresDaAccao, type Accao, type Situacao } from "./accoes";
import { encontrar } from "./geometria";
import { mesaAgora, mudarMesa } from "./mesa";
import type { Documento, Passo } from "./tipos";
import { aceitarPrevia, fazer, ficaPorDecidir, fotoAgora, largarPrevia, novoGesto, previa } from "./trabalho";

export function situacao(doc: Documento = fotoAgora().doc!): Situacao {
  const m = mesaAgora();
  return { doc, a: encontrar(doc.camadas, doc.activa), frente: m.frente, fundo: m.fundo, copiado: m.copiado, nome: (chave: Chave) => traduzir(linguaAgora().lingua, chave) };
}

/** A janela aberta, com a acção dela. */
export function janelaAgora() {
  const j = mesaAgora().accao;
  const x = j && accaoDe(j.id);
  if (!j || !x) return null;
  const passos = (): Passo[] => {
    const p = passosDa(x, j.valores, situacao(j.antes));
    return j.filtro ? [{ id: "layer.smartFilter.setParams", params: { ...j.filtro, params: p[0].params ?? {} } }] : p;
  };
  return { ...j, x, passos };
}
function mostrar() {
  const j = janelaAgora();
  if (!j || !j.previa) return;
  const p = j.passos();
  void (p.length ? previa(j.chave, p) : largarPrevia(j.chave));
}
/** `avisar`: o que dizer quando o gesto correu e não encontrou nada. */
export function abrirAccao(x: Accao, valores?: Record<string, unknown>, avisar?: (chave: Chave) => void) {
  const st = situacao();
  if (x.pode && !x.pode(st)) return;
  if (!temJanela(x)) return void fazer(...passosDa(x, {}, st)).then((r) => r && !r.estado.seleccao && (x.id === "select.sky" ? avisar?.("f.sem_ceu") : x.id === "select.subject" && avisar?.("f.sem_objecto")));
  mudarMesa({ accao: { id: x.id, valores: valores ?? valoresDaAccao(x, st), antes: st.doc, chave: novoGesto("janela"), previa: !x.semPrevia } });
  ficaPorDecidir(cancelarAccao);
  mostrar();
}
/** Tem janela para se voltar a regular. */
export const regulavel = (comando: string) => { const x = accaoDe(comando); return !!x && temJanela(x); };
/** Regular outra vez um filtro que a camada já tem. */
export function abrirFiltro(layer: number, index: number, comando: string, params: Record<string, unknown>) {
  const x = accaoDe(comando);
  if (!x || !temJanela(x)) return;
  const st = situacao();
  mudarMesa({ accao: { id: x.id, valores: { ...valoresDaAccao(x, st), ...valoresDoAjuste(params) }, antes: st.doc, chave: novoGesto("filtro"), previa: true, filtro: { layer, index } } });
  ficaPorDecidir(cancelarAccao);
}
export function mudarAccao(v: Record<string, unknown>) {
  const j = mesaAgora().accao;
  if (!j) return;
  mudarMesa({ accao: { ...j, valores: { ...j.valores, ...v } } });
  mostrar();
}
export function reporAccao() {
  const j = janelaAgora();
  if (!j) return;
  mudarMesa({ accao: { ...mesaAgora().accao!, valores: valoresDaAccao(j.x, situacao(j.antes)) } });
  mostrar();
}
export function verAntes(comPrevia: boolean) {
  const j = mesaAgora().accao;
  if (!j) return;
  mudarMesa({ accao: { ...j, previa: comPrevia } });
  if (comPrevia) mostrar();
  else void largarPrevia(j.chave);
}
export async function aplicarAccao() {
  const j = janelaAgora();
  if (!j) return;
  mudarMesa({ accao: null });
  const p = j.previa ? [] : j.passos();
  // Uma guia nova tem de se ver, mesmo com as guias escondidas: puxá-la da régua já faz o mesmo.
  if (j.x.id.startsWith("view.newGuide")) mudarMesa({ guias: true });
  if (j.previa) await aceitarPrevia(j.chave);
  else if (p.length) await fazer(...p);
  if (!mesaAgora().accao) ficaPorDecidir(null);
}
export async function cancelarAccao() {
  const j = mesaAgora().accao;
  if (!j) return;
  mudarMesa({ accao: null });
  if (j.previa) await largarPrevia(j.chave);
  if (!mesaAgora().accao) ficaPorDecidir(null);
}
/** Ctrl+Z com a janela aberta: tira o último traço ou o último pino; sem nenhum, fecha-a. */
export function recuarAccao() {
  const v = mesaAgora().accao?.valores as { strokes?: unknown[]; pins?: unknown[] } | undefined;
  const k = v?.strokes?.length ? "strokes" : v?.pins?.length ? "pins" : null;
  if (!k) return void cancelarAccao();
  mudarAccao({ [k]: v![k]!.slice(0, -1) });
}
export interface Pino { src: [number, number]; dst: [number, number] }
/** Um pino novo numa imagem já deformada prende o píxel que lá está agora, não o que lá estava: desconta-se o que os vizinhos já puxaram. */
export function origemDoPino(p: [number, number], pinos: Pino[]): [number, number] {
  let [dx, dy, peso] = [0, 0, 0];
  for (const { src, dst } of pinos) {
    const w = 1 / (Math.hypot(p[0] - dst[0], p[1] - dst[1]) ** 2 + 1);
    dx += (dst[0] - src[0]) * w;
    dy += (dst[1] - src[1]) * w;
    peso += w;
  }
  return peso ? [p[0] - dx / peso, p[1] - dy / peso] : p;
}
/** Um clique na imagem com a janela aberta: com Shift junta cores, com Alt tira-as. */
export function apanharCor(p: [number, number], e: { shiftKey: boolean; altKey: boolean }) {
  const j = mesaAgora().accao;
  if (!j) return;
  const { points = [], subtractPoints = [] } = j.valores as { points?: [number, number][]; subtractPoints?: [number, number][] };
  mudarAccao(e.altKey ? { subtractPoints: [...subtractPoints, p] } : e.shiftKey ? { points: [...points, p] } : { points: [p], subtractPoints: [] });
}
