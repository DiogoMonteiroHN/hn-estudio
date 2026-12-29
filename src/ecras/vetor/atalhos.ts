// Os atalhos escrevem-se como no motor («Ctrl+Shift+G»). O mesmo sinal está em teclas diferentes num teclado português, francês
// ou americano, e muda com o Shift: por isso uma tecla dá várias leituras, da mais certa para a menos, e serve a primeira
// que for atalho de alguma coisa.
type Tecla = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

/** O que cada tecla escreve sem o Shift, no teclado desta pessoa. O WebView2 sabe-o; onde não houver, fica vazio. */
let desteTeclado: ReadonlyMap<string, string> | null = null;
export function lerTeclado() {
  const k = (navigator as { keyboard?: { getLayoutMap?: () => Promise<ReadonlyMap<string, string>> } }).keyboard;
  k?.getLayoutMap?.().then((m) => { desteTeclado = m; }, () => undefined);
}

export function leiturasDe(e: Tecla, teclado: ReadonlyMap<string, string> | null = desteTeclado): string[] {
  const com = (k: string, shift = e.shiftKey) => [(e.ctrlKey || e.metaKey) && "Ctrl", e.altKey && "Alt", shift && "Shift", k].filter(Boolean).join("+");
  if (/^[a-z]$/i.test(e.key)) return [com(e.key.toUpperCase())];
  const v: string[] = [];
  const fisica = /^(?:Key|Digit)(.)$/.exec(e.code)?.[1];
  if (e.key.length === 1 && !/\d/.test(e.key) && e.key !== " ") v.push(com(e.key), com(e.key, false)); // o sinal que saiu, com ou sem o Shift que foi preciso
  if (fisica) v.push(com(fisica));
  const semShift = teclado?.get(e.code);
  if (semShift && !fisica) v.push(com(semShift.toUpperCase()));
  if (e.code === "Backquote") v.push(com("~"));
  if (e.key.length > 1) v.push(com(e.key));
  return [...new Set(v)];
}
/** A primeira coisa de uma lista cujo atalho é esta tecla. */
export function deAtalho<T>(leituras: string[], lista: readonly T[], atalho: (x: T) => string | string[] | null | undefined): T | undefined {
  for (const l of leituras) {
    const x = lista.find((y) => { const a = atalho(y); return Array.isArray(a) ? a.includes(l) : a?.toUpperCase() === l.toUpperCase(); });
    if (x) return x;
  }
  return undefined;
}

/** Se a tecla é do campo em que se está. Numa lista ou numa cor não se escreve: os atalhos com Ctrl e o apagar são do desenho. */
export function eDoCampo(ev: KeyboardEvent): boolean {
  const c = (ev.target as Element | null)?.closest?.("textarea:not(.vetor-escrita), select, input:not([type=checkbox])");
  if (!c) return false;
  const semLetras = c.matches("select, [type=color], [type=range], [type=radio]");
  return !(semLetras && (ev.ctrlKey || ev.metaKey || ev.key === "Delete" || ev.key === "Backspace"));
}
