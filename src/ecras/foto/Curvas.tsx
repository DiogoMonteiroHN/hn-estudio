// O gráfico das curvas: carregar põe um ponto, arrastar mexe-o, duplo clique tira-o.
import { useEffect, useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import type { Chave } from "../../lingua/textos";
import { novoGesto } from "./trabalho";

type Curva = [number, number][];
const CANAIS: { id: "points" | "red" | "green" | "blue"; nome: Chave; cor: string }[] = [
  { id: "points", nome: "f.curvas.todas", cor: "currentColor" },
  { id: "red", nome: "f.curvas.vermelho", cor: "#e0444f" },
  { id: "green", nome: "f.curvas.verde", cor: "#1f9d61" },
  { id: "blue", nome: "f.curvas.azul", cor: "#3d6ff0" },
];
const NEUTRA: Curva = [[0, 0], [255, 255]];

/** Os pontos não se cruzam, não saem do quadrado, e os do princípio e do fim ficam sempre. */
export function mexerPonto(c: Curva, i: number, x: number, y: number): Curva {
  const min = i === 0 ? 0 : c[i - 1][0] + 2;
  const max = i === c.length - 1 ? 255 : c[i + 1][0] - 2;
  return c.map((p, j) => (j === i ? [Math.round(Math.min(max, Math.max(min, x))), Math.round(Math.min(255, Math.max(0, y)))] : p));
}
export function porPonto(c: Curva, x: number, y: number): { curva: Curva; i: number } | null {
  if (c.length >= 14 || c.some((p) => Math.abs(p[0] - x) < 4)) return null;
  const i = c.findIndex((p) => p[0] > x);
  const onde = i < 0 ? c.length : i;
  return { curva: [...c.slice(0, onde), [Math.round(x), Math.round(y)], ...c.slice(onde)], i: onde };
}

export function Curvas({ valores, onMudar }: { valores: Record<string, unknown>; onMudar: (v: Record<string, unknown>, chave: string) => void }) {
  const { t } = useLingua();
  const [canal, setCanal] = useState<(typeof CANAIS)[number]["id"]>("points");
  const [viva, setViva] = useState<Curva | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const preso = useRef<{ i: number; chave: string } | null>(null);
  useEffect(() => { if (!preso.current) setViva(null); }, [valores]);
  const de = (id: string) => (valores[id] as Curva | undefined) ?? NEUTRA;
  const curva = viva ?? de(canal);
  const onde = (e: React.PointerEvent): [number, number] => {
    const r = (svg.current as SVGSVGElement).getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * 255, 255 - ((e.clientY - r.top) / r.height) * 255];
  };
  const mudar = (c: Curva, chave: string) => {
    setViva(c);
    onMudar({ [canal]: c }, chave);
  };
  return (
    <div className="foto-curvas">
      <div className="segmentos">
        {CANAIS.map((c) => <button key={c.id} type="button" aria-pressed={canal === c.id} onClick={() => { setViva(null); setCanal(c.id); }}>{t(c.nome)}</button>)}
      </div>
      <svg
        ref={svg} viewBox="0 0 255 255" role="img" aria-label={t("f.aj.curves")}
        onPointerDown={(e) => {
          const [x, y] = onde(e);
          let i = curva.findIndex((p) => Math.hypot(p[0] - x, p[1] - y) < 12);
          const chave = novoGesto("curvas");
          if (i < 0) {
            const novo = porPonto(curva, x, y);
            if (!novo) return;
            i = novo.i;
            mudar(novo.curva, chave);
          }
          preso.current = { i, chave };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => preso.current && mudar(mexerPonto(curva, preso.current.i, ...onde(e)), preso.current.chave)}
        onPointerUp={() => (preso.current = null)}
        onPointerCancel={() => (preso.current = null)}
        onDoubleClick={(e) => {
          const [x, y] = onde(e as unknown as React.PointerEvent);
          const i = curva.findIndex((p) => Math.hypot(p[0] - x, p[1] - y) < 12);
          if (i > 0 && i < curva.length - 1) mudar(curva.filter((_, j) => j !== i), novoGesto("curvas"));
        }}
      >
        <path d="M64 0v255M128 0v255M191 0v255M0 64h255M0 128h255M0 191h255M0 255L255 0" className="foto-curvas-grelha" />
        <path d={caminho(curva)} fill="none" stroke={CANAIS.find((c) => c.id === canal)?.cor} strokeWidth={2.5} />
        {curva.map(([x, y], i) => <circle key={i} cx={x} cy={255 - y} r={5} className="foto-curvas-ponto" />)}
      </svg>
      <p className="mut pequeno sem-espaco">{t("f.curvas.como")}</p>
    </div>
  );
}

/** Só para se ver: a linha que passa pelos pontos com curvas suaves. A imagem usa as contas do motor. */
function caminho(c: Curva): string {
  const p = c.map(([x, y]) => [x, 255 - y]);
  let d = `M0 ${p[0][1]}L${p[0][0]} ${p[0][1]}`;
  for (let i = 0; i < p.length - 1; i++) {
    const [a, b1, c1, e] = [p[Math.max(0, i - 1)], p[i], p[i + 1], p[Math.min(p.length - 1, i + 2)]];
    d += `C${b1[0] + (c1[0] - a[0]) / 6} ${b1[1] + (c1[1] - a[1]) / 6} ${c1[0] - (e[0] - b1[0]) / 6} ${c1[1] - (e[1] - b1[1]) / 6} ${c1[0]} ${c1[1]}`;
  }
  return `${d}L255 ${p[p.length - 1][1]}`;
}
