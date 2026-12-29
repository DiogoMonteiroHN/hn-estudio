// A tela: o desenho que o motor faz, as guias por cima, e o rato e o teclado que lhe mandamos. Nenhuma ferramenta está
// escrita aqui: quem sabe o que um arrasto faz é o motor.
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as Ponteiro } from "react";
import { cursorDe, desenharMarca } from "./desenhar";
import { carregarTecla, escrever, ligarTela, mudarVista, ponteiro, useVetor, vetorAgora } from "./trabalho";
import type { Quadro, TipoDeEvento, Vista } from "./tipos";
import { aproximada, arrastada } from "./vista";

const DO_MOTOR = new Set(["Enter", "Escape", "Backspace", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab", "Home", "End", "[", "]"]);
type Teclas = { shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean };
export const teclas = (ev: Teclas, espaco = false) => `${ev.shiftKey ? "s" : ""}${ev.altKey ? "a" : ""}${ev.ctrlKey || ev.metaKey ? "c" : ""}${espaco ? "e" : ""}`;

export function Tela() {
  const { ferramenta } = useVetor();
  const caixa = useRef<HTMLDivElement>(null);
  const fundo = useRef<HTMLCanvasElement>(null);
  const cima = useRef<HTMLCanvasElement>(null);
  const quadro = useRef<{ q: Quadro; vista: Vista } | null>(null);
  const [cursor, setCursor] = useState("default");
  const [espaco, setEspaco] = useState(false);
  const arrasto = useRef<{ x: number; y: number } | null>(null);
  const baixo = useRef(false);
  const cliques = useRef({ n: 0, x: 0, y: 0, em: 0 });

  // Entre um quadro e o seguinte, o que já está no ecrã acompanha a vista: não se espera pelo motor para arrastar.
  const acompanhar = () => {
    const f = fundo.current;
    const c = cima.current;
    const k = quadro.current;
    if (!f || !c || !k) return;
    const v = vetorAgora().vista;
    const z = v.zoom / k.vista.zoom;
    const r = (v.rotacao * Math.PI) / 180;
    const [dx, dy] = [(k.vista.x - v.x) * v.zoom, (k.vista.y - v.y) * v.zoom];
    const m = v === k.vista ? "none" : `translate(${dx * Math.cos(r) - dy * Math.sin(r)}px, ${dx * Math.sin(r) + dy * Math.cos(r)}px) rotate(${v.rotacao - k.vista.rotacao}deg) scale(${z})`;
    f.style.transform = c.style.transform = m;
  };

  useEffect(() => ligarTela((q, vista) => {
    const f = fundo.current;
    const c = cima.current;
    if (!f || !c) return;
    quadro.current = { q, vista };
    if (q.tela) {
      const [l, a] = q.tela;
      if (f.width !== l || f.height !== a) Object.assign(f, { width: l, height: a });
      f.style.width = `${vista.largura}px`;
      f.style.height = `${vista.altura}px`;
      f.getContext("2d", { alpha: false })!.putImageData(new ImageData(q.pixeis, l, a), 0, 0);
    }
    const [l, a] = [Math.round(vista.largura * vista.densidade), Math.round(vista.altura * vista.densidade)];
    if (c.width !== l || c.height !== a) Object.assign(c, { width: l, height: a });
    c.style.width = `${vista.largura}px`;
    c.style.height = `${vista.altura}px`;
    const g = c.getContext("2d")!;
    g.setTransform(vista.densidade, 0, 0, vista.densidade, 0, 0);
    g.clearRect(0, 0, vista.largura, vista.altura);
    for (const m of [...q.marcas, ...q.guias]) desenharMarca(g, m);
    setCursor(cursorDe(q.cursor));
    acompanhar();
  }), []);

  useLayoutEffect(() => {
    const el = caixa.current!;
    const medir = () => {
      const cor = getComputedStyle(el).backgroundColor.match(/[\d.]+/g)?.slice(0, 3).map(Number) as [number, number, number] | undefined;
      const v = vetorAgora().vista;
      mudarVista({ ...v, largura: Math.max(1, el.clientWidth), altura: Math.max(1, el.clientHeight), densidade: window.devicePixelRatio, fundo: cor ?? v.fundo });
    };
    medir();
    const o = new ResizeObserver(medir);
    o.observe(el);
    // O tema muda a cor à volta das pranchetas, que é o motor que pinta.
    const tema = new MutationObserver(medir);
    tema.observe(document.documentElement, { attributes: true });
    // Sem isto o navegador aproximava a página inteira.
    const roda = (ev: WheelEvent) => {
      ev.preventDefault();
      const r = el.getBoundingClientRect();
      const v = vetorAgora().vista;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) mudarVista(aproximada(v, v.zoom * Math.exp(-ev.deltaY * 0.0015), ev.clientX - r.left, ev.clientY - r.top));
      else mudarVista(arrastada(v, ev.shiftKey ? -ev.deltaY : -ev.deltaX, ev.shiftKey ? 0 : -ev.deltaY));
      acompanhar();
    };
    el.addEventListener("wheel", roda, { passive: false });
    return () => {
      o.disconnect();
      tema.disconnect();
      el.removeEventListener("wheel", roda);
    };
  }, []);

  const mandar = (t: TipoDeEvento, ev: Ponteiro | PointerEvent) => {
    const r = caixa.current!.getBoundingClientRect();
    ponteiro({ t, x: ev.clientX - r.left, y: ev.clientY - r.top, m: teclas(ev, espaco && baixo.current), ...(ev.pointerType === "pen" ? { p: ev.pressure } : {}) });
  };
  const naMao = espaco || ferramenta === "hand";
  const aoCarregar = (ev: Ponteiro) => {
    caixa.current!.focus({ preventScroll: true });
    caixa.current!.setPointerCapture(ev.pointerId);
    if (ev.button === 1 || (ev.button === 0 && naMao)) return void (arrasto.current = { x: ev.clientX, y: ev.clientY });
    if (ev.button !== 0) return;
    const r = caixa.current!.getBoundingClientRect();
    if (ferramenta === "zoom") {
      const v = vetorAgora().vista;
      return mudarVista(aproximada(v, v.zoom * (ev.altKey ? 0.5 : 2), ev.clientX - r.left, ev.clientY - r.top));
    }
    const c = cliques.current;
    const perto = Math.hypot(ev.clientX - c.x, ev.clientY - c.y) < 5 && ev.timeStamp - c.em < 400;
    cliques.current = { n: perto ? c.n + 1 : 1, x: ev.clientX, y: ev.clientY, em: ev.timeStamp };
    baixo.current = true;
    mandar("baixo", ev);
  };
  const aoMexer = (ev: Ponteiro) => {
    if (arrasto.current) {
      mudarVista(arrastada(vetorAgora().vista, ev.clientX - arrasto.current.x, ev.clientY - arrasto.current.y));
      arrasto.current = { x: ev.clientX, y: ev.clientY };
      return acompanhar();
    }
    if (!baixo.current) return mandar("passa", ev);
    // Os pontos que o sistema juntou num só: à mão livre contam todos.
    const todos = ev.nativeEvent.getCoalescedEvents?.() ?? [];
    (todos.length ? todos : [ev.nativeEvent]).forEach((x) => mandar("arrasta", x));
  };
  const aoLargar = (ev: Ponteiro) => {
    arrasto.current = null;
    if (!baixo.current) return;
    baixo.current = false;
    mandar("cima", ev);
    if (cliques.current.n === 2) mandar("duplo", ev);
    if (cliques.current.n === 3) mandar("triplo", ev);
  };

  return (
    <div
      ref={caixa} className="vetor-tela" tabIndex={0} data-ferramenta={ferramenta} style={{ cursor: naMao ? (arrasto.current ? "grabbing" : "grab") : ferramenta === "zoom" ? "zoom-in" : cursor }}
      onPointerDown={aoCarregar} onPointerMove={aoMexer} onPointerUp={aoLargar} onPointerCancel={aoLargar} onContextMenu={(ev) => ev.preventDefault()}
      onKeyDown={(ev) => {
        const escreve = quadro.current?.q.escreve;
        const m = teclas(ev);
        // AltGr chega como Ctrl e Alt juntos: num teclado português é escrever, não é um atalho.
        const letra = [...ev.key].length === 1 && (!(ev.ctrlKey || ev.metaKey) || ev.getModifierState("AltGraph"));
        if (escreve && letra) {
          ev.preventDefault();
          ev.stopPropagation();
          return void escrever(ev.key);
        }
        if (ev.key === " ") {
          ev.preventDefault();
          return setEspaco(true);
        }
        if (DO_MOTOR.has(ev.key)) {
          if (ev.key === "Tab" && !quadro.current?.q.ocupada && !escreve) return;
          ev.preventDefault();
          ev.stopPropagation();
          void carregarTecla(ev.key, m);
        }
      }}
      onKeyUp={(ev) => ev.key === " " && setEspaco(false)} onBlur={() => setEspaco(false)}
    >
      <canvas ref={fundo} />
      <canvas ref={cima} />
    </div>
  );
}
