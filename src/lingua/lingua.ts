// A língua do ecrã: a escolhida neste computador ou, sem escolha, a da conta do Hub (`profiles.idioma`, só se lê); sem
// nenhuma das duas, português. As cinco são as do Hub.
import { useSyncExternalStore } from "react";
import { PT, TEXTOS, type Chave } from "./textos.ts";

export type Lingua = keyof typeof TEXTOS;
export const LINGUAS: { id: Lingua; nome: string }[] = [
  { id: "pt", nome: "Português" },
  { id: "en", nome: "English" },
  { id: "fr", nome: "Français" },
  { id: "it", nome: "Italiano" },
  { id: "es", nome: "Español" },
];

const CHAVE_ESCOLHIDA = "hn-estudio.lingua-escolhida";
/** A da conta fica lembrada, para o editor abrir logo nela, antes de o Hub responder. */
const CHAVE_DA_CONTA = "hn-estudio.lingua-da-conta";

export const lerLingua = (v: unknown): Lingua | null => LINGUAS.find((l) => l.id === v)?.id ?? null;

function guardada(chave: string): Lingua | null {
  try {
    return lerLingua(localStorage.getItem(chave));
  } catch {
    return null;
  }
}
function guardar(chave: string, l: Lingua | null) {
  try {
    if (l) localStorage.setItem(chave, l);
    else localStorage.removeItem(chave);
  } catch {
    /* fica só nesta sessão */
  }
}

export interface EstadoDaLingua {
  lingua: Lingua;
  escolhida: Lingua | null;
  daConta: Lingua | null;
}
const ouvintes = new Set<() => void>();
const montar = (escolhida: Lingua | null, daConta: Lingua | null): EstadoDaLingua => ({ lingua: escolhida ?? daConta ?? "pt", escolhida, daConta });
let estado = montar(guardada(CHAVE_ESCOLHIDA), guardada(CHAVE_DA_CONTA));

function aplicar(novo: EstadoDaLingua) {
  estado = novo;
  if (typeof document !== "undefined") document.documentElement.lang = novo.lingua === "pt" ? "pt-PT" : novo.lingua;
  ouvintes.forEach((f) => f());
}
aplicar(estado);

export const linguaAgora = () => estado;

/** `null` volta à da conta do Hub. */
export function escolherLingua(l: Lingua | null) {
  guardar(CHAVE_ESCOLHIDA, l);
  aplicar(montar(l, estado.daConta));
}
/** O que o Hub disse ao entrar. Quem nunca escolheu lá, ou saiu do Hub, não tem. */
export function mudarLinguaDaConta(idioma: unknown) {
  const l = lerLingua(idioma);
  guardar(CHAVE_DA_CONTA, l);
  aplicar(montar(estado.escolhida, l));
}

export function traduzir(lingua: Lingua, chave: Chave, valores: Record<string, string | number> = {}): string {
  return (TEXTOS[lingua][chave] ?? PT[chave]).replace(/\{(\w+)\}/g, (tal, nome: string) => String(valores[nome] ?? tal));
}

export function useLingua() {
  const e = useSyncExternalStore((f) => (ouvintes.add(f), () => void ouvintes.delete(f)), linguaAgora);
  return { ...e, t: (chave: Chave, valores?: Record<string, string | number>) => traduzir(e.lingua, chave, valores) };
}
