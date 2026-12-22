// F4 · Pedir ao visor do Corte que mostre um trecho de um bruto (ex.: o botão «Ver» de uma sugestão).
// Um evento da janela em vez de um contexto: quem pede não precisa de estar dentro do visor.

export interface TrechoAVer {
  bruto_id: string;
  /** O trecho que a sugestão tira, em ms do bruto. O visor mostra ~1 s de cada lado. */
  inicio_ms: number;
  fim_ms: number;
  motivo?: string;
}

const EVENTO = "hn-visor-trecho";

export function mostrarTrecho(trecho: TrechoAVer) {
  window.dispatchEvent(new CustomEvent<TrechoAVer>(EVENTO, { detail: trecho }));
}

export function ouvirTrechos(fn: (trecho: TrechoAVer) => void): () => void {
  const ouvir = (e: Event) => fn((e as CustomEvent<TrechoAVer>).detail);
  window.addEventListener(EVENTO, ouvir);
  return () => window.removeEventListener(EVENTO, ouvir);
}
