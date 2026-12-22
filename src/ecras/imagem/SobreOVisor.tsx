// Imagem · O que se faz com o rato em cima do vídeo: carregar na unha para a seguir, e arrastar um efeito.
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Desenho, Plana } from "./motor";
import { cursorDoVisor } from "../corte/visorEventos";
import { quadroNaTela } from "./ImagemNoVisor";

function NoQuadro({ children }: { children: ReactNode }) {
  const [quadro, setQuadro] = useState<Element | null>(null);
  useEffect(() => setQuadro(document.querySelector(".visor-quadro")), []);
  return quadro ? createPortal(children, quadro) : null;
}

const aplicar = (m: Plana, x: number, y: number): [number, number] => [m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]];

/** Espera um clique no vídeo. Devolve o sítio no quadro, de 0 a 1, já sem o zoom que o plano tenha. */
export function ApontarNoVisor({ destino, frase, escolher, desistir }: { destino: [number, number]; frase: string; escolher: (x: number, y: number) => void; desistir: () => void }) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && desistir();
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [desistir]);
  return (
    <NoQuadro>
      <button
        type="button"
        className="im-apontar"
        onClick={(e) => {
          e.nativeEvent.stopPropagation(); // senão o visor começava a tocar
          const r = e.currentTarget.getBoundingClientRect();
          const [x, y] = [((e.clientX - r.left) / r.width) * destino[0], ((e.clientY - r.top) / r.height) * destino[1]];
          const base = quadroNaTela()?.base;
          const [u, v] = base ? aplicar(base, x, y) : [x, y];
          escolher(u / destino[0], v / destino[1]);
        }}
      >
        <span>{frase}</span>
      </button>
    </NoQuadro>
  );
}

/** Centro, no vídeo, de uma folha desenhada. */
function centroDe(d: Desenho): [number, number] {
  const [a, b, c, e, f, g] = d.ate;
  const det = a * f - b * e;
  return [(f * (0.5 - c) - b * (0.5 - g)) / det, (-e * (0.5 - c) + a * (0.5 - g)) / det];
}

/** Onde está uma camada no fotograma à vista, em píxeis do vídeo. */
export const centroDaCamada = (camada: number): [number, number] | null => {
  const d = quadroNaTela()?.desenhos.find((x) => x.camada === camada);
  return d ? centroDe(d) : null;
};

/** A pega para arrastar no vídeo o que está em `onde` (tem de ser sempre a mesma função). `aoVer` e `aoLargar` recebem quanto andou, em % do quadro. */
export function PegaNoVisor({ onde, destino, nome, aoVer, aoLargar }: { onde: () => [number, number] | null; destino: [number, number]; nome: string; aoVer: (dx: number, dy: number) => void; aoLargar: (dx: number, dy: number) => void }) {
  const pega = useRef<HTMLDivElement>(null);
  const partida = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    // Vai atrás do que se desenha, sem passar pelo React: o efeito pode mexer-se em cada fotograma.
    let pedido = 0;
    const ciclo = () => {
      pedido = requestAnimationFrame(ciclo);
      const p = pega.current;
      if (!p) return;
      const c = onde();
      p.hidden = !c && !partida.current;
      if (!c) return;
      const [x, y] = c;
      p.style.left = `${(x / destino[0]) * 100}%`;
      p.style.top = `${(y / destino[1]) * 100}%`;
    };
    pedido = requestAnimationFrame(ciclo);
    return () => cancelAnimationFrame(pedido);
  }, [onde, destino]);
  const andou = (e: PointerEvent<HTMLElement>): [number, number] => {
    const r = pega.current!.parentElement!.getBoundingClientRect();
    const p = partida.current!;
    return [Math.round(((e.clientX - p.x) / r.width) * 1000) / 10, Math.round(((e.clientY - p.y) / r.height) * 1000) / 10];
  };
  return (
    <NoQuadro>
      <div
        ref={pega}
        className="im-pega"
        title={`Arrasta: ${nome}`}
        hidden
        onClick={(e) => e.nativeEvent.stopPropagation()}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          partida.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => partida.current && aoVer(...andou(e))}
        onPointerUp={(e) => {
          if (!partida.current) return;
          const [dx, dy] = andou(e);
          partida.current = null;
          if (dx || dy) aoLargar(dx, dy);
        }}
        onPointerCancel={() => {
          partida.current = null;
          aoLargar(0, 0);
        }}
      />
    </NoQuadro>
  );
}

/** Centro da oval da luz, em píxeis do vídeo; `null` se neste fotograma não há luz. */
export const centroDaLuz = (): [number, number] | null => {
  const z = quadroNaTela()?.luz;
  if (!z || z.visivel <= 0) return null;
  const [a, b, c, e, f, g] = z.m;
  const det = a * f - b * e;
  return [(b * g - f * c) / det, (e * c - a * g) / det];
};

/** Mostra em que unha está a luz: um ponto na unha e o contorno da oval. Com o vídeo a tocar esconde-se. */
export function MarcaDaLuz({ destino }: { destino: [number, number] }) {
  const ponto = useRef<HTMLDivElement>(null);
  const oval = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let pedido = 0;
    const ciclo = () => {
      pedido = requestAnimationFrame(ciclo);
      const [p, o] = [ponto.current, oval.current];
      if (!p || !o) return;
      const z = quadroNaTela()?.luz;
      const c = centroDaLuz();
      p.hidden = o.hidden = !z || !c || Boolean(cursorDoVisor()?.a_tocar);
      if (!z || !c) return;
      const por = (e: HTMLElement, [x, y]: [number, number]) => {
        e.style.left = `${(x / destino[0]) * 100}%`;
        e.style.top = `${(y / destino[1]) * 100}%`;
      };
      por(p, z.unha);
      por(o, c);
      o.style.width = `${(200 / Math.hypot(z.m[0], z.m[1])) / destino[0]}%`;
      o.style.height = `${(200 / Math.hypot(z.m[3], z.m[4])) / destino[1]}%`;
      o.style.transform = `translate(-50%, -50%) rotate(${Math.atan2(z.m[1], z.m[0])}rad)`;
    };
    pedido = requestAnimationFrame(ciclo);
    return () => cancelAnimationFrame(pedido);
  }, [destino]);
  return (
    <NoQuadro>
      <div ref={oval} className="im-oval" hidden aria-hidden="true" />
      <div ref={ponto} className="im-ponto" hidden aria-hidden="true" />
    </NoQuadro>
  );
}
