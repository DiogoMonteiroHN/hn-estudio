// A tela: as páginas que o motor desenha, as guias por cima, e o rato e o teclado que lhe mandamos. Nenhuma ferramenta está
// escrita aqui: quem sabe o que um arrasto faz é o motor.
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as Ponteiro } from "react";
import { eDoCampo } from "../vetor/atalhos";
import { cursorDe, desenharMarca } from "./desenhar";
import { carregarTecla, escrever, estaAMeio, ligarTela, mudarMedida, mudarVista, ponteiro, usePagina, paginaAgora } from "./trabalho";
import type { Quadro, TipoDeEvento, Vista } from "./tipos";
import { aproximada, arrastada } from "./vista";

const DO_MOTOR = new Set(["Enter", "Escape", "Backspace", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab", "Home", "End"]);
type Teclas = { shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean };
export const teclas = (ev: Teclas, espaco = false) => `${ev.shiftKey ? "s" : ""}${ev.altKey ? "a" : ""}${ev.ctrlKey || ev.metaKey ? "c" : ""}${espaco ? "e" : ""}`;

export function Tela() {
  const { ferramenta } = usePagina();
  const caixa = useRef<HTMLDivElement>(null);
  const fundo = useRef<HTMLCanvasElement>(null);
  const cima = useRef<HTMLCanvasElement>(null);
  const quadro = useRef<{ q: Quadro; vista: Vista } | null>(null);
  const [cursor, setCursor] = useState("default");
  const [espaco, setEspaco] = useState(false);
  const arrasto = useRef<{ x: number; y: number } | null>(null);
  const escrita = useRef<HTMLTextAreaElement>(null);
  const aCompor = useRef(false);
  const mandarEscrito = () => {
    const texto = escrita.current!.value;
    escrita.current!.value = "";
    if (texto && paginaAgora().fase === "aberto") void escrever(texto);
  };
  /** A meio de um arrasto que é da vista e não do desenho: aproximar puxando para os lados. */
  const daVista = useRef<{ x: number; y: number; de: Vista; andou: boolean } | null>(null);
  const baixo = useRef(false);
  const cliques = useRef({ n: 0, x: 0, y: 0, em: 0 });

  // Entre um quadro e o seguinte, o que já está no ecrã acompanha a vista: não se espera pelo motor para arrastar.
  const acompanhar = () => {
    const f = fundo.current;
    const c = cima.current;
    const k = quadro.current;
    if (!f || !c || !k) return;
    const v = paginaAgora().vista;
    const z = v.zoom / k.vista.zoom;
    const m = v === k.vista ? "none" : `translate(${(k.vista.x - v.x) * v.zoom}px, ${(k.vista.y - v.y) * v.zoom}px) scale(${z})`;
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
    // Um acento são duas teclas, e só um campo de texto a sério as junta numa letra: enquanto se escreve, o teclado é dele.
    const foco = document.activeElement;
    if (q.escreve && (foco === caixa.current || foco === document.body)) escrita.current!.focus({ preventScroll: true });
    if (!q.escreve && foco === escrita.current) caixa.current!.focus({ preventScroll: true });
  }), []);

  useLayoutEffect(() => {
    const el = caixa.current!;
    let canto: DOMRect | null = null;
    const medir = () => {
      const cor = getComputedStyle(el).backgroundColor.match(/[\d.]+/g)?.slice(0, 3).map(Number) as [number, number, number] | undefined;
      // A barra das opções cresce e encolhe com a ferramenta: a folha muda de tamanho, mas o desenho fica parado no ecrã.
      const [antes, agora] = [canto, el.getBoundingClientRect()];
      canto = agora;
      const v = antes ? arrastada(paginaAgora().vista, antes.left - agora.left, antes.top - agora.top) : paginaAgora().vista;
      mudarMedida({ ...v, largura: Math.max(1, el.clientWidth), altura: Math.max(1, el.clientHeight), densidade: window.devicePixelRatio, fundo: cor ?? v.fundo });
    };
    medir();
    const o = new ResizeObserver(medir);
    o.observe(el);
    // O tema muda a cor à volta das páginas, que é o motor que pinta.
    const tema = new MutationObserver(medir);
    tema.observe(document.documentElement, { attributes: true });
    // Sem isto o navegador aproximava a página inteira.
    const roda = (ev: WheelEvent) => {
      ev.preventDefault();
      const r = el.getBoundingClientRect();
      const v = paginaAgora().vista;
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

  // As teclas do desenho ouvem-se na janela toda: quem carregou num botão da barra não tem de voltar a clicar na folha.
  useEffect(() => {
    const tecla = (ev: KeyboardEvent) => {
      const alvo = ev.target as HTMLElement;
      if (document.querySelector("dialog[open], [role=menu]") || eDoCampo(ev)) return;
      const naTela = caixa.current?.contains(alvo);
      if (!naTela && ["Enter", " ", "Tab"].includes(ev.key) && alvo.closest?.("button, input, [role=tab], a")) return; // são do botão
      const q = quadro.current?.q;
      const isto = (f: () => unknown) => {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        void f();
      };
      // AltGr chega como Ctrl e Alt juntos: num teclado português é escrever, não é um atalho.
      const letra = [...ev.key].length === 1 && (!(ev.ctrlKey || ev.metaKey) || ev.getModifierState("AltGraph"));
      if (q?.escreve && (letra || ev.isComposing || ev.key === "Dead" || ev.key === "Process")) {
        escrita.current!.focus({ preventScroll: true }); // a letra cai lá, já com o acento posto
        return ev.stopImmediatePropagation();
      }
      if (ev.key === " ") return isto(() => setEspaco(true));
      if (!DO_MOTOR.has(ev.key)) return;
      if (ev.key === "Tab" && !estaAMeio() && !q?.escreve) return;
      isto(() => carregarTecla(ev.key, teclas(ev)));
    };
    const largarEspaco = (ev: Event) => (!(ev instanceof KeyboardEvent) || ev.key === " ") && setEspaco(false);
    window.addEventListener("keydown", tecla);
    window.addEventListener("keyup", largarEspaco);
    window.addEventListener("blur", largarEspaco);
    return () => {
      window.removeEventListener("keydown", tecla);
      window.removeEventListener("keyup", largarEspaco);
      window.removeEventListener("blur", largarEspaco);
    };
  }, []);

  // Um arrasto pode acabar fora da folha, em cima dos painéis: enquanto dura, o rato ouve-se na janela toda. Prendê-lo
  // (setPointerCapture) devia bastar, mas no teste em Windows o que se fez lá fora não chegou cá.
  const qual = useRef(-1); // só conta o ponteiro que começou o arrasto: com a caneta a desenhar, um dedo no painel não o acaba
  const deFora = useRef<(ev: PointerEvent) => void>(() => undefined);
  useEffect(() => {
    const ouvir = (ev: PointerEvent) => { if (ev.pointerId === qual.current && !caixa.current?.contains(ev.target as Node)) deFora.current(ev); };
    const tipos = ["pointermove", "pointerup", "pointercancel"] as const;
    tipos.forEach((t) => window.addEventListener(t, ouvir));
    return () => tipos.forEach((t) => window.removeEventListener(t, ouvir));
  }, []);

  const mandar = (t: TipoDeEvento, ev: Ponteiro | PointerEvent) => {
    const r = caixa.current!.getBoundingClientRect();
    ponteiro({ t, x: ev.clientX - r.left, y: ev.clientY - r.top, m: teclas(ev, espaco && baixo.current), ...(ev.pointerType === "pen" ? { p: ev.pressure } : {}) });
  };
  const naMao = espaco || ferramenta === "hand";
  const aoCarregar = (ev: Ponteiro) => {
    caixa.current!.focus({ preventScroll: true });
    caixa.current!.setPointerCapture(ev.pointerId);
    qual.current = ev.pointerId;
    if (ev.button === 1 || (ev.button === 0 && naMao)) return void (arrasto.current = { x: ev.clientX, y: ev.clientY });
    if (ev.button !== 0) return;
    const r = caixa.current!.getBoundingClientRect();
    if (ferramenta === "zoom") return void (daVista.current = { x: ev.clientX - r.left, y: ev.clientY - r.top, de: paginaAgora().vista, andou: false });
    const c = cliques.current;
    const perto = Math.hypot(ev.clientX - c.x, ev.clientY - c.y) < 5 && ev.timeStamp - c.em < 400;
    cliques.current = { n: perto ? c.n + 1 : 1, x: ev.clientX, y: ev.clientY, em: ev.timeStamp };
    baixo.current = true;
    mandar("baixo", ev);
  };
  const aoMexer = (ev: Ponteiro | PointerEvent) => {
    if (arrasto.current) {
      mudarVista(arrastada(paginaAgora().vista, ev.clientX - arrasto.current.x, ev.clientY - arrasto.current.y));
      arrasto.current = { x: ev.clientX, y: ev.clientY };
      return acompanhar();
    }
    const k = daVista.current;
    if (k) {
      const r = caixa.current!.getBoundingClientRect();
      const [x, y] = [ev.clientX - r.left, ev.clientY - r.top];
      k.andou ||= Math.hypot(x - k.x, y - k.y) > 3;
      if (!k.andou) return;
      mudarVista(aproximada(k.de, k.de.zoom * Math.exp((x - k.x) * 0.008), k.x, k.y));
      return acompanhar();
    }
    if (!baixo.current) return mandar("passa", ev);
    // Os pontos que o sistema juntou num só: à mão livre contam todos.
    const nativo = "nativeEvent" in ev ? ev.nativeEvent : ev;
    const todos = nativo.getCoalescedEvents?.() ?? [];
    (todos.length ? todos : [nativo]).forEach((x) => mandar("arrasta", x));
  };
  const aoLargar = (ev: Ponteiro | PointerEvent) => {
    arrasto.current = null;
    const k = daVista.current;
    daVista.current = null;
    if (k && !k.andou) return mudarVista(aproximada(k.de, k.de.zoom * (ev.altKey ? 0.5 : 2), k.x, k.y));
    if (!baixo.current) return;
    baixo.current = false;
    mandar("cima", ev);
    // Carregar e arrastar não é clicar.
    if (Math.hypot(ev.clientX - cliques.current.x, ev.clientY - cliques.current.y) >= 5) cliques.current.n = 0;
    if (cliques.current.n === 2) mandar("duplo", ev);
    if (cliques.current.n === 3) mandar("triplo", ev);
  };
  deFora.current = (ev) => { if (baixo.current || arrasto.current || daVista.current) (ev.type === "pointermove" ? aoMexer : aoLargar)(ev); };

  return (
    <div
      ref={caixa} className="vetor-tela" tabIndex={0} data-ferramenta={ferramenta} style={{ cursor: naMao ? (arrasto.current ? "grabbing" : "grab") : ferramenta === "zoom" ? "zoom-in" : cursor }}
      onPointerDown={aoCarregar} onPointerMove={aoMexer} onPointerUp={aoLargar} onPointerCancel={aoLargar} onContextMenu={(ev) => ev.preventDefault()}
    >
      <canvas ref={fundo} />
      <canvas ref={cima} />
      <textarea
        ref={escrita} className="vetor-escrita" tabIndex={-1} aria-hidden="true" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
        onInput={() => aCompor.current || mandarEscrito()} onCompositionStart={() => { aCompor.current = true; }} onCompositionEnd={() => { aCompor.current = false; mandarEscrito(); }}
      />
    </div>
  );
}
