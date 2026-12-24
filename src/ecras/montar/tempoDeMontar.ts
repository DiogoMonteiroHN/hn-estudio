// Quanto demora ouvir, ver e montar. Da primeira vez é um palpite; depois conta-se pelo que demorou neste computador.
const CHAVE = "hn-estudio.montar.ritmo";
/** Palpite: 30 s por minuto de vídeo, e minuto e meio para montar e ver de perto o que se escolheu. */
const PALPITE = 0.5;
const FIXO_MS = 90_000;
/** Outro palpite: exportar o vídeo para a IA o ver no fim, e às vezes confirmar o que se corrigiu. */
const VER_NO_FIM_MS = 120_000;
const fixo = (verNoFim: boolean) => FIXO_MS + (verNoFim ? VER_NO_FIM_MS : 0);

/** `ritmo`: ms de trabalho por ms de vídeo. */
export function minutosDeMontar(videoMs: number, ritmo: number | null, verNoFim = false): number {
  return Math.max(1, Math.ceil((fixo(verNoFim) + videoMs * (ritmo ?? PALPITE)) / 60_000));
}
export const ritmoDe = (demorouMs: number, videoMs: number, verNoFim = false) => Math.min(5, Math.max(0.02, (demorouMs - fixo(verNoFim)) / Math.max(1, videoMs)));

export function lerRitmo(): number | null {
  try {
    const v = Number(localStorage.getItem(CHAVE));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}
export function guardarRitmo(demorouMs: number, videoMs: number, verNoFim: boolean) {
  try {
    localStorage.setItem(CHAVE, String(ritmoDe(demorouMs, videoMs, verNoFim)));
  } catch {
    /* fica o palpite */
  }
}
