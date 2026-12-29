// As réguas, em milímetros a contar do canto da prancheta. Arrastar de uma para dentro do desenho põe uma guia.
import { useEffect, useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import { fazer, useVetor, vetorAgora } from "./trabalho";
import { aoDocumento, PT_POR_MM } from "./vista";

export const LARGURA = 20;
/** De quantos em quantos milímetros há um número, para não se atropelarem. */
export const passoDaRegua = (pixeisPorMm: number) => [0.1, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((p) => p * pixeisPorMm >= 45) ?? 5000;

export function Reguas() {
  const { t } = useLingua();
  const { vista, estado } = useVetor();
  const cima = useRef<HTMLCanvasElement>(null);
  const lado = useRef<HTMLCanvasElement>(null);
  const [guia, setGuia] = useState<{ vertical: boolean; em: number } | null>(null);
  const p = estado?.documento?.artboards?.[0] ?? { x: 0, y: 0 };
  useEffect(() => {
    const riscar = (c: HTMLCanvasElement | null, vertical: boolean) => {
      if (!c) return;
      const tam = vertical ? vista.altura : vista.largura;
      const d = vista.densidade;
      Object.assign(c, { width: (vertical ? LARGURA : tam) * d, height: (vertical ? tam : LARGURA) * d });
      const g = c.getContext("2d")!;
      if (vista.rotacao) return; // rodadas, as medidas não caem em sítio nenhum da régua: fica em branco
      g.scale(d, d);
      const cor = getComputedStyle(c);
      g.strokeStyle = g.fillStyle = cor.color;
      g.font = `9px ${cor.fontFamily}`;
      const porMm = vista.zoom * PT_POR_MM;
      const passo = passoDaRegua(porMm);
      const zero = ((vertical ? p.y - vista.y : p.x - vista.x) as number) * vista.zoom;
      g.beginPath();
      for (let i = Math.floor(-zero / porMm / passo) * 10; ; i++) {
        const x = zero + (i * passo * porMm) / 10;
        if (x > tam) break;
        const alto = i % 10 === 0 ? LARGURA : i % 5 === 0 ? 7 : 4;
        const r = Math.round(x) + 0.5;
        if (vertical) { g.moveTo(LARGURA, r); g.lineTo(LARGURA - alto, r); } else { g.moveTo(r, LARGURA); g.lineTo(r, LARGURA - alto); }
        if (i % 10) continue;
        const n = String(Math.round((i / 10) * passo * 10) / 10).replace(".", ",");
        g.save();
        if (vertical) { g.translate(9, r + 3); g.rotate(Math.PI / 2); g.fillText(n, 0, 0); } else g.fillText(n, r + 3, 9);
        g.restore();
      }
      g.globalAlpha = 0.6;
      g.stroke();
    };
    riscar(cima.current, false);
    riscar(lado.current, true);
  }, [vista, p.x, p.y]);
  // A guia puxa-se da régua para a folha: enquanto dura, o rato ouve-se na janela toda (ver Tela.tsx).
  const puxar = (vertical: boolean) => (e: React.PointerEvent) => {
    if (e.button !== 0 || vista.rotacao) return;
    e.preventDefault();
    const onde = (ev: PointerEvent) => {
      const r = cima.current!.parentElement!.getBoundingClientRect();
      return vertical ? ev.clientX - r.left - LARGURA : ev.clientY - r.top - LARGURA;
    };
    const deste = e.pointerId;
    const mexer = (ev: PointerEvent) => { if (ev.pointerId === deste) setGuia({ vertical, em: onde(ev) }); };
    const acabar = (ev: PointerEvent) => {
      if (ev.pointerId !== deste) return;
      window.removeEventListener("pointermove", mexer);
      window.removeEventListener("pointerup", acabar);
      window.removeEventListener("pointercancel", acabar);
      setGuia(null);
      const em = onde(ev);
      if (ev.type !== "pointerup" || em <= 0) return;
      const [x, y] = aoDocumento(vetorAgora().vista, vertical ? em : 0, vertical ? 0 : em);
      void fazer("guide.add", { vertical, pos: vertical ? x : y });
    };
    window.addEventListener("pointermove", mexer);
    window.addEventListener("pointerup", acabar);
    window.addEventListener("pointercancel", acabar);
  };
  return (
    <>
      <canvas ref={cima} className="vetor-regua cima" aria-label={t("vt.ver.reguas")} onPointerDown={puxar(false)} />
      <canvas ref={lado} className="vetor-regua lado" aria-label={t("vt.ver.reguas")} onPointerDown={puxar(true)} />
      <span className="vetor-regua canto">mm</span>
      {guia && guia.em > 0 && <span className={`vetor-guia-nova ${guia.vertical ? "em-pe" : ""}`} style={guia.vertical ? { left: guia.em + LARGURA } : { top: guia.em + LARGURA }} />}
    </>
  );
}
