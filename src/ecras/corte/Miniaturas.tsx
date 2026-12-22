// As imagens do vídeo dentro de cada pedaço da linha do tempo. Tiram-se das cópias leves do visor, uma de cada vez e só com o
// visor parado, para não lhe roubar o vídeo. Desenham-se num canvas que só se mostra (não se lê de volta).
import { useEffect, useRef } from "react";
import { cursorDoVisor } from "./visorEventos";

const ALTURA = 56;
/** Uma imagem por meio segundo chega: pedaços vizinhos e zooms diferentes reaproveitam-nas. */
const PASSO_MS = 500;
/** Num pedaço muito largo as imagens repetem-se mais espaçadas, em vez de se tirarem dezenas. */
const MAXIMO_POR_PEDACO = 8;
const GUARDADAS_NO_MAXIMO = 600;

const guardadas = new Map<string, HTMLCanvasElement>();
let fila: Promise<unknown> = Promise.resolve();

const acontece = (v: HTMLVideoElement, nome: string) =>
  new Promise<void>((ok, falha) => {
    const fim = setTimeout(() => falha(new Error("o vídeo não respondeu")), 8000);
    v.addEventListener(nome, () => (clearTimeout(fim), ok()), { once: true });
    v.addEventListener("error", () => (clearTimeout(fim), falha(new Error("vídeo ilegível"))), { once: true });
  });

/** Pedaços vizinhos são do mesmo ficheiro: fica aberto um instante, em vez de se abrir uma vez por pedaço. */
let aberto: { url: string; v: HTMLVideoElement } | null = null;
let fechar: ReturnType<typeof setTimeout> | undefined;
function largar() {
  clearTimeout(fechar);
  // Largar o ficheiro: «Limpar as cópias» tem de o poder apagar.
  aberto?.v.removeAttribute("src");
  aberto?.v.load();
  aberto = null;
}
async function abrir(url: string): Promise<HTMLVideoElement> {
  clearTimeout(fechar);
  if (aberto?.url === url) return aberto.v;
  largar();
  const v = document.createElement("video");
  v.muted = true;
  v.preload = "auto";
  const pronto = acontece(v, "loadeddata");
  aberto = { url, v };
  v.src = url;
  await pronto;
  return v;
}

/** Tira as imagens que faltam deste vídeo; `cada` é chamada à medida que ficam prontas. */
function tirar(url: string, momentos: number[], cancelado: () => boolean, cada: () => void) {
  const chave = (ms: number) => `${url}|${ms}`;
  const correr = async () => {
    const faltam = momentos.filter((ms) => !guardadas.has(chave(ms)));
    if (cancelado() || faltam.length === 0) return;
    let bem = false;
    try {
      const v = await abrir(url);
      for (const ms of faltam) {
        while (!cancelado() && cursorDoVisor()?.a_tocar) await new Promise((r) => setTimeout(r, 300));
        if (cancelado()) return;
        const chegou = acontece(v, "seeked");
        v.currentTime = Math.min(ms / 1000, Math.max(0, v.duration - 0.05));
        await chegou;
        const c = document.createElement("canvas");
        c.height = ALTURA * 2;
        c.width = Math.max(1, Math.round((c.height * v.videoWidth) / Math.max(1, v.videoHeight)));
        c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
        if (guardadas.size >= GUARDADAS_NO_MAXIMO) guardadas.delete(guardadas.keys().next().value!);
        guardadas.set(chave(ms), c);
        cada();
      }
      bem = true;
    } finally {
      if (bem || cancelado()) fechar = setTimeout(largar, 700);
      else largar(); // não respondeu: a seguir abre-se de novo
    }
  };
  fila = fila.then(correr).catch(() => undefined); // sem miniatura fica o fundo liso
}

/** `uma`: uma imagem só, a encher o sítio (fora da linha do tempo). */
export function Miniaturas({ url, entrada_ms, saida_ms, uma = false }: { url: string | undefined; entrada_ms: number; saida_ms: number; uma?: boolean }) {
  const tela = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = tela.current;
    if (!c || !url) return;
    let vivo = true;
    let espera: ReturnType<typeof setTimeout> | undefined;
    const fazer = () => {
      const largura = c.clientWidth;
      if (largura < 4) return;
      const n = uma ? 1 : Math.max(1, Math.min(MAXIMO_POR_PEDACO, Math.round(largura / 40)));
      const momentos = Array.from({ length: n }, (_, i) => Math.round((entrada_ms + ((i + 0.5) * (saida_ms - entrada_ms)) / n) / PASSO_MS) * PASSO_MS);
      const desenhar = () => {
        if (!vivo) return;
        c.width = largura * 2;
        c.height = (uma ? c.clientHeight : ALTURA) * 2;
        const x = c.getContext("2d");
        const casa = c.width / n;
        let feitas = 0;
        momentos.forEach((ms, i) => {
          const m = guardadas.get(`${url}|${ms}`);
          if (!x || !m) return;
          // Enche a casa e corta o que sobra, um pouco acima do meio (onde costuma estar a mão).
          const escala = Math.max(casa / m.width, c.height / m.height);
          const [w, h] = [casa / escala, c.height / escala];
          x.drawImage(m, (m.width - w) / 2, (m.height - h) * 0.45, w, h, i * casa, 0, casa, c.height);
          feitas++;
        });
        c.dataset.imagens = String(feitas); // para os testes
      };
      desenhar();
      tirar(url, [...new Set(momentos)], () => !vivo, desenhar);
    };
    // Aparar e mudar o zoom mudam a largura muitas vezes seguidas: espera-se que assente.
    const agendar = () => {
      clearTimeout(espera);
      espera = setTimeout(fazer, 200);
    };
    const ver = new ResizeObserver(agendar);
    ver.observe(c);
    return () => {
      vivo = false;
      clearTimeout(espera);
      ver.disconnect();
    };
  }, [url, entrada_ms, saida_ms, uma]);
  return <canvas ref={tela} className="corte-miniaturas" aria-hidden="true" />;
}
