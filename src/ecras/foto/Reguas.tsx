// As réguas, em cima e à esquerda: dizem onde se está e delas se puxam as guias.
import { useEffect, useRef } from "react";
import type { Ponto } from "./geometria";

const PASSOS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
export function Reguas({ zoom, noDocumento, janela, zero, cursor, puxar }: { zoom: number; noDocumento: (e: { clientX: number; clientY: number }) => Ponto; janela: { current: HTMLDivElement | null }; zero: [number, number]; cursor: Ponto | null; puxar: (deitada: boolean, e: React.PointerEvent) => void }) {
  const [deitada, alta] = [useRef<HTMLCanvasElement>(null), useRef<HTMLCanvasElement>(null)];
  useEffect(() => {
    const j = janela.current;
    if (!j || !zoom) return;
    const desenhar = () => {
      // Ao fechar a imagem, a janela sai do ecrã (e isso conta como mudar de tamanho) antes de as réguas deixarem de a vigiar.
      if (!j.isConnected) return;
      const r = j.getBoundingClientRect();
      const [x0, y0] = noDocumento({ clientX: r.left, clientY: r.top });
      const d = window.devicePixelRatio;
      const passo = PASSOS.find((p) => p * zoom >= 50) ?? 10000;
      for (const [c, em, zeroAqui, onde] of [[deitada.current, x0, zero[0], cursor?.[0]], [alta.current, y0, zero[1], cursor?.[1]]] as const) {
        const g = c?.getContext("2d");
        if (!c || !g) continue;
        const ao = c === alta.current;
        const comprido = ao ? r.height : r.width;
        [c.width, c.height] = ao ? [20 * d, comprido * d] : [comprido * d, 20 * d];
        g.scale(d, d);
        const cor = getComputedStyle(c);
        g.fillStyle = g.strokeStyle = cor.color;
        g.font = "9px sans-serif";
        g.beginPath();
        for (let n = Math.floor((em - zeroAqui) / passo) * 5; ; n++) {
          const s = (zeroAqui + (n * passo) / 5 - em) * zoom;
          if (s > comprido) break;
          const alto = n % 5 === 0 ? 20 : 5;
          if (ao) { g.moveTo(20 - alto, s); g.lineTo(20, s); } else { g.moveTo(s, 20 - alto); g.lineTo(s, 20); }
          if (n % 5 !== 0) continue;
          const texto = String((n / 5) * passo);
          if (ao) { g.save(); g.translate(8, s + 2); g.rotate(-Math.PI / 2); g.textAlign = "right"; g.fillText(texto, 0, 0); g.restore(); } else g.fillText(texto, s + 3, 9);
        }
        g.globalAlpha = 0.5;
        g.stroke();
        if (onde !== undefined) {
          const s = (onde - em) * zoom;
          g.globalAlpha = 1;
          g.beginPath();
          if (ao) { g.moveTo(0, s); g.lineTo(20, s); } else { g.moveTo(s, 0); g.lineTo(s, 20); }
          g.stroke();
        }
      }
    };
    desenhar();
    j.addEventListener("scroll", desenhar, { passive: true });
    const o = new ResizeObserver(desenhar);
    o.observe(j);
    return () => {
      j.removeEventListener("scroll", desenhar);
      o.disconnect();
    };
  });
  return (
    <>
      <canvas ref={deitada} className="foto-regua-deitada" aria-hidden="true" onPointerDown={(e) => puxar(true, e)} />
      <canvas ref={alta} className="foto-regua-alta" aria-hidden="true" onPointerDown={(e) => puxar(false, e)} />
    </>
  );
}
