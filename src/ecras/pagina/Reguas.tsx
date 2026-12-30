// As réguas, em milímetros a contar do canto da folha que está à frente. Arrastar de uma para dentro dela põe uma guia.
import { useEffect, useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import { fazer, paginaAgora, usePagina } from "./trabalho";
import { LARGURA, passoDaRegua } from "../vetor/Reguas";
import { folhaDoMotor } from "./comandos";
import { aoDocumento, folhaAVista, naFolha, PT_POR_MM } from "./vista";


export function Reguas() {
  const { t } = useLingua();
  const { vista, estado } = usePagina();
  const cima = useRef<HTMLCanvasElement>(null);
  const lado = useRef<HTMLCanvasElement>(null);
  const [guia, setGuia] = useState<{ vertical: boolean; em: number } | null>(null);
  const folhas = estado?.folhas ?? [];
  const [x0, y0] = folhas.length ? folhas[folhaAVista(folhas, vista)].caixa : [0, 0];
  useEffect(() => {
    const riscar = (c: HTMLCanvasElement | null, vertical: boolean) => {
      if (!c) return;
      const tam = vertical ? vista.altura : vista.largura;
      const d = vista.densidade;
      Object.assign(c, { width: (vertical ? LARGURA : tam) * d, height: (vertical ? tam : LARGURA) * d });
      const g = c.getContext("2d")!;
      g.scale(d, d);
      const cor = getComputedStyle(c);
      g.strokeStyle = g.fillStyle = cor.color;
      g.font = `9px ${cor.fontFamily}`;
      const porMm = vista.zoom * PT_POR_MM;
      const passo = passoDaRegua(porMm);
      const zero = (vertical ? y0 - vista.y : x0 - vista.x) * vista.zoom;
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
  }, [vista, x0, y0]);
  // A guia puxa-se da régua para a folha: enquanto dura, o rato ouve-se na janela toda (ver Tela.tsx).
  const puxar = (vertical: boolean) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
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
      const { vista: v, estado: e } = paginaAgora();
      if (!e) return;
      // Largada em cima de uma folha é dela, mesmo que a do meio do ecrã seja outra.
      const r = cima.current!.parentElement!.getBoundingClientRect();
      const ponto = aoDocumento(v, ev.clientX - r.left - LARGURA, ev.clientY - r.top - LARGURA);
      const dela = e.folhas.findIndex(({ caixa: [a, b, c, d] }) => ponto[0] >= a && ponto[0] <= c && ponto[1] >= b && ponto[1] <= d);
      const spread = dela >= 0 ? dela : folhaAVista(e.folhas, v);
      const [x, y] = naFolha(e.folhas[spread], ponto);
      void fazer("guide.add", { orientation: vertical ? "vertical" : "horizontal", position: vertical ? x : y, at: vertical ? y : x, spread: folhaDoMotor(e, spread) });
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
