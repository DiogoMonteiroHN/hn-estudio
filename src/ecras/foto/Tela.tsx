// A tela: a imagem que o motor desenha, aos quadrados, e o que se faz com o rato em cima dela.
// Só se pede o que se vê e o que mudou. O resto da imagem vem depois, quando não há mais nada a fazer.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as Ponteiro } from "react";
import { useLingua } from "../../lingua/lingua";
import { GuiaZonaSegura } from "../base/GuiaZonaSegura";
import { DE_TRACO, passoDaForma, passoDaSeleccao, passoDoTexto, passosDoTraco, type Clonagem, type Ferramenta, type Modo, type Opcoes } from "./ferramentas";
import { aplicar, cantos, encontrar, esticar, juntar, maisUmPonto, mover, novoRecorte, raizes, rectangulo, rodar, todas, type Matriz, type Pega, type Ponto } from "./geometria";
import { QUADRADO, quadrados, reducao } from "./medidas";
import { motor } from "./motor";
import type { Camada, Documento, Limites } from "./tipos";
import { esperarPrevia, fazer, fotoAgora, ligarTela, novoGesto, previa, telaFalhou, type Dano } from "./trabalho";

type Gesto =
  | { tipo: "arrastar_vista"; x: number; y: number; sl: number; st: number }
  | { tipo: "mover"; de: Ponto; chave: string; caixa: Limites | null; pronto: Promise<unknown>; mexeu: boolean; ate?: { dx: number; dy: number; livre: boolean } }
  | { tipo: "esticar"; pega: Pega; caixa: Limites; chave: string }
  | { tipo: "rodar"; de: Ponto; caixa: Limites; chave: string }
  | { tipo: "traco"; pontos: number[][] }
  | { tipo: "area"; de: Ponto; modo: Modo }
  | { tipo: "laco"; pontos: Ponto[]; modo: Modo }
  | { tipo: "recorte"; pega: Pega | "dentro"; caixa: Limites; de: Ponto };

/** O que se desenha por cima da imagem enquanto o gesto dura. */
type Vivo = { matriz?: Matriz; caixa?: Limites | null; pontos?: number[][]; de?: Ponto; ate?: Ponto; meioX?: boolean; meioY?: boolean } | null;

const PEGAS: Pega[] = ["ce", "cd", "be", "bd"];
export const ZOOM_MIN = 0.03;
export const ZOOM_MAX = 16;

export interface ComandosDaTela {
  aproximar: (vezes: number) => void;
  ajustar: () => void;
  igual: () => void;
}

export function Tela({
  doc, ferramenta, op, mudarOp, zona, recorte, mudarRecorte, aoEscolherTexto, comandos, aoMudarZoom, avisar,
}: {
  doc: Documento;
  ferramenta: Ferramenta;
  op: Opcoes;
  mudarOp: (m: Partial<Opcoes>) => void;
  zona: boolean;
  recorte: Limites | null;
  mudarRecorte: (r: Limites) => void;
  aoEscolherTexto: () => void;
  comandos: { current: ComandosDaTela | null };
  aoMudarZoom: (z: number) => void;
  avisar: (chave: "f.clonar.escolhe") => void;
}) {
  const { t } = useLingua();
  const janela = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const contorno = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(0);
  const zoomRef = useRef(0);
  const ancora = useRef<{ p: Ponto; x: number; y: number } | null>(null);
  const { largura, altura } = doc;

  // ── Aproximar e afastar ──
  const mudarZoom = useCallback((z: number, onde?: { x: number; y: number }) => {
    const j = janela.current;
    const c = canvas.current;
    if (!j || !c) return;
    const novo = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
    const r = j.getBoundingClientRect();
    const { x, y } = onde ?? { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    const rc = c.getBoundingClientRect();
    if (zoomRef.current) ancora.current = { p: [(x - rc.left) / zoomRef.current, (y - rc.top) / zoomRef.current], x, y };
    zoomRef.current = novo;
    setZoom(novo);
    aoMudarZoom(novo);
  }, [aoMudarZoom]);
  const ajustar = useCallback(() => {
    const j = janela.current;
    if (!j) return;
    ancora.current = null;
    const z = Math.min((j.clientWidth - 64) / largura, (j.clientHeight - 64) / altura);
    zoomRef.current = 0;
    mudarZoom(Math.min(z, 1));
  }, [largura, altura, mudarZoom]);
  useLayoutEffect(ajustar, [ajustar]); // abre ajustada, e volta a ajustar quando a medida muda
  comandos.current = { aproximar: (v) => mudarZoom(zoomRef.current * v), ajustar, igual: () => mudarZoom(1 / window.devicePixelRatio) };

  useLayoutEffect(() => {
    // O ponto que estava debaixo do rato continua debaixo do rato.
    const a = ancora.current;
    const j = janela.current;
    const c = canvas.current;
    if (!a || !j || !c) return;
    ancora.current = null;
    const rc = c.getBoundingClientRect();
    j.scrollLeft += rc.left + a.p[0] * zoom - a.x;
    j.scrollTop += rc.top + a.p[1] * zoom - a.y;
  }, [zoom]);

  // ── Os quadrados ──
  const velhos = useRef(new Set<string>());
  const forma = useRef({ l: 0, a: 0, f: 1, serie: 0 });

  const preparar = useCallback(() => {
    const c = canvas.current;
    const d = fotoAgora().doc;
    if (!c || !d || !zoomRef.current) return false;
    const f = reducao(zoomRef.current, window.devicePixelRatio, Math.max(d.largura, d.altura));
    const v = forma.current;
    if (v.l === d.largura && v.a === d.altura && v.f === f) return true;
    const [l, a] = [Math.ceil(d.largura / f), Math.ceil(d.altura / f)];
    // Ao aproximar fica à vista o que já lá estava, esticado, até chegar o novo.
    const antes = v.l === d.largura && v.a === d.altura && c.width > 0 ? Object.assign(document.createElement("canvas"), { width: c.width, height: c.height }) : null;
    antes?.getContext("2d")?.drawImage(c, 0, 0);
    c.width = l;
    c.height = a;
    if (antes) c.getContext("2d")?.drawImage(antes, 0, 0, l, a);
    forma.current = { l: d.largura, a: d.altura, f, serie: v.serie + 1 };
    velhos.current = new Set(quadrados([0, 0, d.largura, d.altura], f, d.largura, d.altura).map(String));
    return true;
  }, []);

  const pedirQuadrados = useCallback(async (quais: string[]) => {
    const { l: L, a: A, f, serie } = forma.current;
    for (const k of quais) velhos.current.delete(k);
    const feitos = await Promise.all(
      quais.map(async (k) => {
        const [i, j] = k.split(",").map(Number);
        const [x, y] = [i * QUADRADO * f, j * QUADRADO * f];
        const img = await motor.tela(x, y, Math.min(QUADRADO * f, L - x), Math.min(QUADRADO * f, A - y), f);
        return { i, j, img };
      }),
    ).catch((x) => {
      if (forma.current.serie !== serie) return []; // eram da imagem de antes
      for (const k of quais) velhos.current.add(k);
      telaFalhou(x);
      throw x;
    });
    const g = canvas.current?.getContext("2d");
    if (!g || forma.current.serie !== serie) return;
    for (const { i, j, img } of feitos) if (img.largura && img.altura) g.putImageData(new ImageData(img.pixeis, img.largura, img.altura), i * QUADRADO, j * QUADRADO);
  }, []);

  const aVista = useCallback((): string[] => {
    const c = canvas.current;
    const j = janela.current;
    if (!c || !j || !zoomRef.current) return [];
    const [rc, rj] = [c.getBoundingClientRect(), j.getBoundingClientRect()];
    const z = zoomRef.current;
    const { l, a, f } = forma.current;
    const v = quadrados([(rj.left - rc.left) / z, (rj.top - rc.top) / z, (rj.right - rc.left) / z, (rj.bottom - rc.top) / z], f, l, a).map(String);
    return v.filter((k) => velhos.current.has(k));
  }, []);

  const relogioDoResto = useRef<ReturnType<typeof setTimeout>>();
  const acabar = useCallback(async () => {
    clearTimeout(relogioDoResto.current);
    try {
      for (let v = aVista(); v.length; v = aVista()) await pedirQuadrados(v);
    } catch {
      return; // já está dito no ecrã, e estes quadrados voltam a pedir-se
    }
    const resto = () => {
      const [k] = velhos.current;
      if (k) pedirQuadrados([k]).then(() => (relogioDoResto.current = setTimeout(resto, 40)), () => undefined);
    };
    clearTimeout(relogioDoResto.current);
    relogioDoResto.current = setTimeout(resto, 250);
  }, [aVista, pedirQuadrados]);

  const refazer = useCallback(async (dano: Dano) => {
    if (!preparar()) return;
    const { l, a, f } = forma.current;
    for (const q of quadrados(dano ?? [0, 0, l, a], f, l, a)) velhos.current.add(String(q));
    await acabar();
  }, [preparar, acabar]);

  useEffect(() => {
    const largar = ligarTela({
      refazer,
      miniatura: () => {
        const c = canvas.current;
        if (!c?.width || velhos.current.size) return null;
        const e = Math.min(1, 320 / Math.max(c.width, c.height));
        const m = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(c.width * e)), height: Math.max(1, Math.round(c.height * e)) });
        const g = m.getContext("2d");
        if (!g) return null;
        g.fillStyle = "#fff";
        g.fillRect(0, 0, m.width, m.height);
        g.drawImage(c, 0, 0, m.width, m.height);
        return m.toDataURL("image/jpeg", 0.8);
      },
    });
    return () => {
      largar();
      clearTimeout(relogioDoResto.current);
    };
  }, [refazer]);
  useEffect(() => {
    if (zoom && preparar()) void acabar();
  }, [zoom, preparar, acabar]);
  useEffect(() => {
    const j = janela.current;
    if (!j) return;
    const aoRolar = () => void acabar();
    const aRoda = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      mudarZoom(zoomRef.current * Math.exp(-e.deltaY / 400), { x: e.clientX, y: e.clientY });
    };
    const tamanho = new ResizeObserver(aoRolar);
    tamanho.observe(j);
    j.addEventListener("scroll", aoRolar, { passive: true });
    j.addEventListener("wheel", aRoda, { passive: false });
    return () => {
      tamanho.disconnect();
      j.removeEventListener("scroll", aoRolar);
      j.removeEventListener("wheel", aRoda);
    };
  }, [acabar, mudarZoom]);

  // ── O contorno da selecção ──
  const temSeleccao = doc.seleccao !== null;
  const { revisao } = doc;
  useEffect(() => {
    const c = contorno.current;
    if (!c) return;
    if (!temSeleccao) {
      c.width = 0;
      return;
    }
    let vivo = true;
    const espera = setTimeout(() => {
      motor.seleccao(reducao(zoomRef.current || 1, 1, Math.max(largura, altura))).then((m) => {
        if (!vivo || !m.largura) return;
        c.width = m.largura;
        c.height = m.altura;
        const img = new ImageData(m.largura, m.altura);
        const dentro = (x: number, y: number) => x >= 0 && y >= 0 && x < m.largura && y < m.altura && m.pixeis[y * m.largura + x] > 127;
        for (let y = 0; y < m.altura; y++) for (let x = 0; x < m.largura; x++) {
          if (!dentro(x, y) || (dentro(x - 1, y) && dentro(x + 1, y) && dentro(x, y - 1) && dentro(x, y + 1))) continue;
          const i = (y * m.largura + x) * 4;
          img.data.fill(((x + y) >> 2) & 1 ? 255 : 20, i, i + 3);
          img.data[i + 3] = 255;
        }
        c.getContext("2d")?.putImageData(img, 0, 0);
      }, () => undefined);
    }, 60);
    return () => {
      vivo = false;
      clearTimeout(espera);
    };
  }, [temSeleccao, revisao, zoom, largura, altura]);

  // ── O rato ──
  const gesto = useRef<Gesto | null>(null);
  /** O gesto anterior ainda por acabar: o seguinte só vê as camadas depois dele, senão não conhecia a que ele criou. */
  const gestoAnterior = useRef<Promise<unknown>>(Promise.resolve());
  const [vivo, setVivo] = useState<Vivo>(null);
  const [cursor, setCursor] = useState<Ponto | null>(null);
  const [espaco, setEspaco] = useState(false);
  const clonagem = useRef<Clonagem>({});
  const [origemDoClone, setOrigemDoClone] = useState<Ponto | null>(null);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.code !== "Space" || (e.target as HTMLElement).closest?.("input, textarea, select, button")) return;
      e.preventDefault();
      setEspaco(e.type === "keydown");
    };
    window.addEventListener("keydown", tecla);
    window.addEventListener("keyup", tecla);
    return () => {
      window.removeEventListener("keydown", tecla);
      window.removeEventListener("keyup", tecla);
    };
  }, []);

  const activa = encontrar(doc.camadas, doc.activa);
  /** Um grupo não traz limites do motor: são os das camadas que se vêem dentro dele. */
  const limitesDe = (c: Camada): Limites | null => (!c.visivel ? null : c.filhas ? juntar(c.filhas.map(limitesDe)) : c.limites);
  const caixaDe = (d: Documento) => juntar(raizes(d.camadas, d.seleccionadas).map((c) => (c.trancada ? null : limitesDe(c))));
  const caixa = ferramenta === "mover" ? caixaDe(doc) : null;

  const noDocumento = (e: { clientX: number; clientY: number }): Ponto => {
    const r = (canvas.current as HTMLCanvasElement).getBoundingClientRect();
    return [(e.clientX - r.left) / zoomRef.current, (e.clientY - r.top) / zoomRef.current];
  };
  const comPressao = (e: Ponteiro, [x, y]: Ponto) => (e.pointerType === "pen" ? [x, y, Math.max(0.05, e.pressure)] : [x, y]);

  function baixar(e: Ponteiro<HTMLDivElement>) {
    const j = janela.current;
    if (!j || gesto.current) return;
    if (e.target === j && (e.nativeEvent.offsetX > j.clientWidth || e.nativeEvent.offsetY > j.clientHeight)) return; // a barra de rolar
    (document.activeElement as HTMLElement | null)?.blur?.(); // um texto a meio fica escrito antes do gesto seguinte
    j.setPointerCapture(e.pointerId);
    if (espaco || e.button === 1) {
      gesto.current = { tipo: "arrastar_vista", x: e.clientX, y: e.clientY, sl: j.scrollLeft, st: j.scrollTop };
      return;
    }
    if (e.button !== 0) return;
    const p = noDocumento(e);
    const pega = (e.target as Element).getAttribute("data-pega") as Pega | "rodar" | "dentro" | null;
    const modo: Modo = e.shiftKey ? "add" : e.altKey ? "subtract" : "replace";
    if (DE_TRACO.includes(ferramenta)) {
      if (ferramenta === "clonar" && e.altKey) {
        clonagem.current = { origem: p };
        setOrigemDoClone(p);
        return;
      }
      if (ferramenta === "clonar" && !clonagem.current.origem && !clonagem.current.distancia) return avisar("f.clonar.escolhe");
      const pontos = [comPressao(e, p)];
      gesto.current = { tipo: "traco", pontos };
      setVivo({ pontos: [...pontos] });
      return;
    }
    switch (ferramenta) {
      case "mover":
        if (pega && pega !== "dentro" && caixa) {
          gesto.current = pega === "rodar" ? { tipo: "rodar", de: p, caixa, chave: novoGesto("rodar") } : { tipo: "esticar", pega, caixa, chave: novoGesto("esticar") };
        } else {
          const g: Gesto = { tipo: "mover", de: p, chave: novoGesto("mover"), caixa, pronto: Promise.resolve(), mexeu: false };
          if (op.sozinho) {
            const escolher = () => fazer({ id: "layer.pickAt", params: { x: Math.floor(p[0]), y: Math.floor(p[1]), mode: e.shiftKey ? "toggle" : "replace", moveAutoSelect: true } });
            g.pronto = gestoAnterior.current.then(escolher).then((r) => {
              g.caixa = r && caixaDe(r.estado);
            });
          }
          gesto.current = g;
        }
        break;
      case "seleccionar":
        if (op.seleccao === "varinha") {
          const passo = passoDaSeleccao(op, { ponto: p }, modo);
          if (passo) void fazer(passo);
        } else gesto.current = op.seleccao === "laco" ? { tipo: "laco", pontos: [p], modo } : { tipo: "area", de: p, modo };
        break;
      case "forma":
        gesto.current = { tipo: "area", de: p, modo };
        break;
      case "recortar":
        if (recorte && pega && pega !== "rodar") gesto.current = { tipo: "recorte", pega, caixa: recorte, de: p };
        break;
      case "texto": {
        const clique = gestoAnterior.current.then(() => {
          const agora = fotoAgora().doc ?? doc;
          const la = [...todas(agora.camadas)].find((c) => c.texto && c.visivel && c.limites && p[0] >= c.limites[0] && p[0] <= c.limites[0] + c.limites[2] && p[1] >= c.limites[1] && p[1] <= c.limites[1] + c.limites[3]);
          return fazer(la ? { id: "layer.select", params: { layer: la.id } } : passoDoTexto(p, op, agora));
        });
        gestoAnterior.current = clique;
        void clique.then((r) => r && aoEscolherTexto());
        break;
      }
      case "conta_gotas":
        void fazer({ id: "document.sampleColor", params: { x: p[0], y: p[1] } }).then((r) => {
          const c = r?.resultado as number[] | null | undefined;
          if (c && c[3] > 0) mudarOp({ cor: `#${c.slice(0, 3).map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("")}`.toUpperCase() });
        });
        break;
    }
  }

  /** Leva a camada até onde o rato está. */
  function levar(g: Extract<Gesto, { tipo: "mover" }>) {
    if (!g.caixa || !g.ate) return;
    const m = mover(g.caixa, g.ate.dx, g.ate.dy, largura, altura, g.ate.livre ? 0 : 6 / zoomRef.current);
    if (gesto.current === g) setVivo({ caixa: g.caixa, matriz: [1, 0, 0, 1, m.dx, m.dy], meioX: m.meioX, meioY: m.meioY });
    void previa(g.chave, [{ id: "layer.translate", params: { dx: m.dx, dy: m.dy } }]);
  }

  function mexer(e: Ponteiro<HTMLDivElement>) {
    if (!canvas.current || !zoomRef.current) return;
    const p = noDocumento(e);
    if (DE_TRACO.includes(ferramenta)) setCursor(p);
    const g = gesto.current;
    const j = janela.current;
    if (!g || !j) return;
    switch (g.tipo) {
      case "arrastar_vista":
        j.scrollLeft = g.sl - (e.clientX - g.x);
        j.scrollTop = g.st - (e.clientY - g.y);
        break;
      case "mover": {
        const [dx, dy] = [p[0] - g.de[0], p[1] - g.de[1]];
        if (!g.mexeu && Math.hypot(dx, dy) * zoomRef.current < 4) return;
        g.mexeu = true;
        g.ate = { dx, dy, livre: e.altKey };
        void g.pronto.then(() => gesto.current === g && levar(g));
        break;
      }
      case "esticar":
      case "rodar": {
        const matriz = g.tipo === "esticar" ? esticar(g.caixa, g.pega, p, e.shiftKey) : rodar(g.caixa, g.de, p, e.shiftKey);
        setVivo({ caixa: g.caixa, matriz });
        void previa(g.chave, [{ id: "edit.transform", params: { matrix: matriz } }]);
        break;
      }
      case "traco": {
        // O rato dá mais pontos do que os que o ecrã desenha; o traço usa-os todos.
        const eventos = e.nativeEvent.getCoalescedEvents?.() ?? [];
        for (const c of eventos.length ? eventos : [e.nativeEvent]) maisUmPonto(g.pontos, comPressao(e, noDocumento(c)), Math.max(0.5, op.tamanho / 20));
        setVivo({ pontos: [...g.pontos] });
        break;
      }
      case "area":
        setVivo({ de: g.de, ate: p, caixa: rectangulo(g.de, p, e.shiftKey && ferramenta === "forma") });
        break;
      case "laco":
        maisUmPonto(g.pontos, p, 2 / zoomRef.current);
        setVivo({ pontos: [...g.pontos] });
        break;
      case "recorte":
        mudarRecorte(novoRecorte(g.caixa, g.pega, g.de, p, op.proporcao, largura, altura));
        break;
    }
  }

  async function largar(e: Ponteiro<HTMLDivElement>) {
    const g = gesto.current;
    gesto.current = null;
    if (!g) return;
    const p = noDocumento(e);
    try {
      if (g.tipo === "traco") {
        gestoAnterior.current = gestoAnterior.current.then(async () => {
          const agora = fotoAgora().doc ?? doc;
          const r = await fazer(...passosDoTraco(ferramenta, g.pontos, op, agora, encontrar(agora.camadas, agora.activa), clonagem.current));
          const nova = (r?.resultado as { offset?: Ponto } | null)?.offset;
          if (ferramenta === "clonar" && nova) clonagem.current = { distancia: nova };
        });
        await gestoAnterior.current;
      } else if (g.tipo === "laco" || (g.tipo === "area" && ferramenta === "seleccionar")) {
        const passo = passoDaSeleccao(op, g.tipo === "laco" ? { pontos: g.pontos } : { caixa: rectangulo(g.de, p) }, g.modo);
        if (passo) await fazer(passo);
        else if (g.modo === "replace" && doc.seleccao) await fazer({ id: "select.deselect" }); // carregar fora tira a selecção
      } else if (g.tipo === "area") {
        const passo = passoDaForma(op, g.de, p, rectangulo(g.de, p, e.shiftKey));
        if (passo) await fazer(passo);
      } else if (g.tipo === "mover") {
        // O rato pode largar-se antes de o motor dizer que camada é: a deslocação faz-se na mesma.
        gestoAnterior.current = g.pronto.then(() => levar(g)).then(esperarPrevia);
        await gestoAnterior.current;
      } else if (g.tipo === "esticar" || g.tipo === "rodar") {
        await esperarPrevia();
      }
    } finally {
      if (!gesto.current) setVivo(null);
    }
  }

  const px = (v: number) => v * zoom;
  const pontosDe = (m: Matriz, c: Limites) => (["ce", "cd", "bd", "be"] as Pega[]).map((k) => aplicar(m, cantos(c)[k]).map(px).join(",")).join(" ");
  const deTraco = DE_TRACO.includes(ferramenta);
  const mostrada = vivo?.matriz ? vivo.caixa : caixa;
  const linha = (pontos: number[][]) => pontos.map(([x, y]) => `${px(x)},${px(y)}`).join(" ");

  return (
    <div
      ref={janela}
      className={`foto-janela fer-${espaco ? "mao" : ferramenta}`}
      onPointerDown={baixar}
      onPointerMove={mexer}
      onPointerUp={(e) => void largar(e)}
      onPointerCancel={(e) => void largar(e)}
      onPointerLeave={() => setCursor(null)}
      onAuxClick={(e) => e.preventDefault()}
    >
      <div className="foto-folha" style={{ width: px(largura), height: px(altura) }}>
        <canvas ref={canvas} className="foto-imagem" role="img" aria-label={t("f.tela", { l: largura, a: altura })} />
        <canvas ref={contorno} className="foto-contorno" aria-hidden="true" />
        {zona && <GuiaZonaSegura rosto={false} />}
        <svg className="foto-por-cima" width={px(largura)} height={px(altura)} aria-hidden="true">
          {mostrada && !recorte && (
            <>
              <polygon points={pontosDe(vivo?.matriz ?? [1, 0, 0, 1, 0, 0], mostrada)} className="foto-caixa" />
              {!vivo && PEGAS.map((k) => {
                const [x, y] = cantos(mostrada)[k];
                return <rect key={k} data-pega={k} className={`foto-pega pega-${k}`} x={px(x) - 6} y={px(y) - 6} width={12} height={12} rx={3} />;
              })}
              {!vivo && <circle data-pega="rodar" className="foto-pega pega-rodar" cx={px(mostrada[0] + mostrada[2] / 2)} cy={px(mostrada[1]) - 24} r={7} />}
              {vivo?.meioX && <line className="foto-meio" x1={px(largura / 2)} x2={px(largura / 2)} y1={0} y2={px(altura)} />}
              {vivo?.meioY && <line className="foto-meio" y1={px(altura / 2)} y2={px(altura / 2)} x1={0} x2={px(largura)} />}
            </>
          )}
          {recorte && (
            <>
              <path className="foto-sombra" fillRule="evenodd" d={`M0 0H${px(largura)}V${px(altura)}H0Z M${px(recorte[0])} ${px(recorte[1])}v${px(recorte[3])}h${px(recorte[2])}v${-px(recorte[3])}Z`} />
              <rect data-pega="dentro" className="foto-caixa foto-recorte" x={px(recorte[0])} y={px(recorte[1])} width={px(recorte[2])} height={px(recorte[3])} />
              {PEGAS.map((k) => {
                const [x, y] = cantos(recorte)[k];
                return <rect key={k} data-pega={k} className={`foto-pega pega-${k}`} x={px(x) - 7} y={px(y) - 7} width={14} height={14} rx={3} />;
              })}
            </>
          )}
          {vivo?.pontos && deTraco && (
            <polyline
              points={linha(vivo.pontos.length > 1 ? vivo.pontos : [vivo.pontos[0], vivo.pontos[0]])} fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth={px(op.tamanho)}
              stroke={ferramenta === "pincel" && !doc.alvoMascara ? op.cor : "#808088"} opacity={ferramenta === "pincel" ? op.opacidade : 0.45}
            />
          )}
          {vivo?.pontos && !deTraco && <polyline points={linha(vivo.pontos)} className="foto-laco" />}
          {vivo?.de && vivo.ate && vivo.caixa && (ferramenta === "forma" && op.forma === "line"
            ? <line x1={px(vivo.de[0])} y1={px(vivo.de[1])} x2={px(vivo.ate[0])} y2={px(vivo.ate[1])} className="foto-laco" />
            : (ferramenta === "forma" ? op.forma === "ellipse" : op.seleccao === "elipse")
              ? <ellipse className="foto-laco" cx={px(vivo.caixa[0] + vivo.caixa[2] / 2)} cy={px(vivo.caixa[1] + vivo.caixa[3] / 2)} rx={px(vivo.caixa[2] / 2)} ry={px(vivo.caixa[3] / 2)} />
              : <rect className="foto-laco" x={px(vivo.caixa[0])} y={px(vivo.caixa[1])} width={px(vivo.caixa[2])} height={px(vivo.caixa[3])} />)}
          {ferramenta === "clonar" && origemDoClone && <path className="foto-meio" d={`M${px(origemDoClone[0]) - 9} ${px(origemDoClone[1])}h18m-9 -9v18`} />}
          {cursor && deTraco && !espaco && (
            <>
              <circle cx={px(cursor[0])} cy={px(cursor[1])} r={Math.max(1.5, px(op.tamanho) / 2)} className="foto-ponta-fora" />
              <circle cx={px(cursor[0])} cy={px(cursor[1])} r={Math.max(1.5, px(op.tamanho) / 2)} className="foto-ponta" />
            </>
          )}
        </svg>
      </div>
    </div>
  );
}
