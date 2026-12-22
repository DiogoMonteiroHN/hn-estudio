// Imagem · O que se faz com o rato em cima do vídeo: escolher o que se segue (carregar ou desenhar uma caixa), e arrastar um efeito.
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

/** Menos do que isto (parte da largura) é um clique e não uma caixa. */
const ARRASTAR = 0.04;
type Sitio = [number, number];

/** Espera um clique ou uma caixa desenhada no vídeo. Devolve os sítios no quadro, de 0 a 1, já sem o zoom que o plano tenha. */
export function ApontarNoVisor({ destino, frase, escolher, desistir }: { destino: Sitio; frase: string; escolher: (a: Sitio, b: Sitio | null) => void; desistir: () => void }) {
  const [caixa, setCaixa] = useState<[Sitio, Sitio] | null>(null);
  const arrastou = useRef(false);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && desistir();
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [desistir]);
  const onde = (e: { clientX: number; clientY: number; currentTarget: Element }): Sitio => {
    const r = e.currentTarget.getBoundingClientRect();
    const entre = (v: number) => Math.min(1, Math.max(0, v));
    return [entre((e.clientX - r.left) / r.width), entre((e.clientY - r.top) / r.height)];
  };
  const semZoom = ([x, y]: Sitio): Sitio => {
    const base = quadroNaTela()?.base;
    if (!base) return [x, y];
    const [u, v] = aplicar(base, x * destino[0], y * destino[1]);
    return [u / destino[0], v / destino[1]];
  };
  const grande = ([a, b]: [Sitio, Sitio]) => Math.abs(a[0] - b[0]) > ARRASTAR && Math.abs(a[1] - b[1]) > ARRASTAR / 2;
  return (
    <NoQuadro>
      <button
        type="button"
        className="im-apontar"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          arrastou.current = false;
          setCaixa([onde(e), onde(e)]);
        }}
        onPointerMove={(e) => caixa && setCaixa([caixa[0], onde(e)])}
        onPointerUp={(e) => {
          if (caixa && grande([caixa[0], onde(e)])) {
            arrastou.current = true;
            escolher(semZoom(caixa[0]), semZoom(onde(e)));
          }
          setCaixa(null);
        }}
        onPointerCancel={() => setCaixa(null)}
        onClick={(e) => {
          e.nativeEvent.stopPropagation(); // senão o visor começava a tocar
          if (!arrastou.current) escolher(semZoom(onde(e)), null);
        }}
      >
        <span>{frase}</span>
        {caixa && grande(caixa) && (
          <i style={{
            left: `${Math.min(caixa[0][0], caixa[1][0]) * 100}%`, top: `${Math.min(caixa[0][1], caixa[1][1]) * 100}%`,
            width: `${Math.abs(caixa[0][0] - caixa[1][0]) * 100}%`, height: `${Math.abs(caixa[0][1] - caixa[1][1]) * 100}%`,
          }} />
        )}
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

/** Mostra onde está a luz: um ponto no que ela segue e o contorno da oval. Com o vídeo a tocar esconde-se. */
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
