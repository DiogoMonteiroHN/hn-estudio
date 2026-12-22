// Imagem · O vídeo escondido que mostra o outro lado de uma transição: o plano que ainda não entrou, ou o que já saiu. Vai
// atrás do cursor do visor e nunca se ouve. O leitor (corte/leitor.ts) não sabe dele.

/** Ao tocar, até esta diferença acerta-se a andar um pouco mais depressa ou mais devagar; acima dela, salta-se. */
const SALTAR_S = 0.12;

export class Sombra {
  readonly video = document.createElement("video");
  private url = "";
  constructor() {
    this.video.muted = true;
    this.video.playsInline = true;
    this.video.preload = "auto";
    this.video.crossOrigin = "anonymous";
  }

  /** Põe-se no instante pedido (ms do bruto). `tocar` = o visor está a andar e já se vê; senão fica parada à espera. */
  ir(url: string, ms: number, velocidade: number, tocar: boolean) {
    const v = this.video;
    if (this.url !== url) {
      this.url = url;
      v.src = url;
      v.load();
    }
    if (v.readyState < 1 || v.seeking) return;
    const falta = Math.max(0, ms / 1000) - v.currentTime;
    if (!tocar) {
      if (!v.paused) v.pause();
      if (Math.abs(falta) > 0.0005) v.currentTime = Math.max(0, ms / 1000);
      return;
    }
    if (Math.abs(falta) > SALTAR_S) v.currentTime = Math.max(0, ms / 1000);
    v.playbackRate = Math.max(0.25, Math.min(4, velocidade * (1 + Math.max(-0.5, Math.min(0.5, falta * 4)))));
    // Interrompido por outro pedido não é um erro: no fotograma seguinte volta a tentar.
    if (v.paused) v.play().catch(() => undefined);
  }

  get pronta() {
    return this.video.readyState >= 2 && !this.video.seeking;
  }

  largar() {
    this.url = "";
    this.video.pause();
    this.video.removeAttribute("src");
    this.video.load();
  }
}
