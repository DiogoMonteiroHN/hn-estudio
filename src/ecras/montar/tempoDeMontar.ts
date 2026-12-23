// Quanto demora ouvir, ver e montar. Da primeira vez é um palpite; depois conta-se pelo que demorou neste computador.
const CHAVE = "hn-estudio.montar.ritmo";
/** Palpite: 30 s por minuto de vídeo, e minuto e meio para montar e ver de perto o que se escolheu. */
const PALPITE = 0.5;
const FIXO_MS = 90_000;

/** `ritmo`: ms de trabalho por ms de vídeo. */
export function minutosDeMontar(videoMs: number, ritmo: number | null): number {
  return Math.max(1, Math.ceil((FIXO_MS + videoMs * (ritmo ?? PALPITE)) / 60_000));
}
export const ritmoDe = (demorouMs: number, videoMs: number) => Math.min(5, Math.max(0.02, (demorouMs - FIXO_MS) / Math.max(1, videoMs)));

export function lerRitmo(): number | null {
  try {
    const v = Number(localStorage.getItem(CHAVE));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}
export function guardarRitmo(demorouMs: number, videoMs: number) {
  try {
    localStorage.setItem(CHAVE, String(ritmoDe(demorouMs, videoMs)));
  } catch {
    /* fica o palpite */
  }
}
