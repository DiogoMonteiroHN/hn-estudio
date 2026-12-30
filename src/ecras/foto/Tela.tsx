// A tela: a imagem que o motor desenha, aos quadrados, e o que se faz com o rato em cima dela.
// Só se pede o que se vê e o que mudou. O resto da imagem vem depois, quando não há mais nada a fazer.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as Ponteiro } from "react";
import { useLingua } from "../../lingua/lingua";
import type { Chave } from "../../lingua/textos";
import { GuiaZonaSegura } from "../base/GuiaZonaSegura";
import { CATALOGO, type Ferramenta } from "./catalogo";
import { curvar, bicos, dentroDoTroco, desenho, ladoPerto, manipuloPerto, no, noPerto, simplificar, type Caminho, type No } from "./caminhos";
import { alvosDe, anguloDaLinha, anguloDe, cantos, encaixarPonto, encontrar, esticar, girar, limitesDe, juntar, maisUmPonto, meioDe, mexerNaMalha, mexerNoQuadro, mover, novoRecorte, quadroDe, raizes, rectangulo, rodar, rodarQuadro, todas, type Alvos, type Pega, type Ponto, type Quadro, type Recorte } from "./geometria";
import { QUADRADO, quadrados, reducao } from "./medidas";
import { aplicar, contexto, escolherFerramenta, mesaAgora, mudarMesa, mudarTransformacao, proporcaoDe, useMesa, valoresDe, type AccaoAberta, type Transformacao } from "./mesa";
import { accaoDe } from "./accoes";
import { apanharCor, mudarAccao, origemDoPino, type Pino } from "./janelas";
import { motor } from "./motor";
import { Notas } from "./Notas";
import { contornoDoGesto, passoDaSeleccao, passoDoCaminho, passoDoRemendo, passosDaArea, passosDaForma, passosDoCaminhoAcabado, passosDoClique, passosDoDegrade, passosDoTexto, passosDoTraco, naMascara, SO_NA_IMAGEM, type Clonagem, type Contexto, type Degrade, type Modo } from "./passos";
import { PorCima, type Vivo } from "./PorCima";
import { Reguas } from "./Reguas";
import type { Camada, Documento, Limites, Passo } from "./tipos";
import { esperarPrevia, fazer, fotoAgora, ligarTela, novoGesto, previa, telaFalhou, type Dano } from "./trabalho";

type Accao =
  | { tipo: "arrastar_vista"; x: number; y: number; sl: number; st: number }
  | { tipo: "rodar_vista"; de: number; antes: number }
  | { tipo: "zoom"; x: number; y: number; z: number; mexeu: boolean; alt: boolean }
  | { tipo: "mover"; de: Ponto; chave: string; caixa: Limites | null; alvos: Alvos; pronto: Promise<unknown>; mexeu: boolean; antes: Passo[]; seleccao: boolean; preso: boolean; ate?: { dx: number; dy: number; livre: boolean } }
  | { tipo: "esticar"; pega: Pega; caixa: Limites; chave: string }
  | { tipo: "rodar"; de: Ponto; caixa: Limites; chave: string }
  | { tipo: "traco"; pontos: number[][]; c: Contexto | null; modo: Modo; chave: string; eixo: 0 | 1 | null; ligado: boolean; vivo: boolean; alt: boolean }
  | { tipo: "area"; /** Onde se carregou mesmo, antes de encaixar. */ cru: Ponto; de: Ponto; ate: Ponto; caixa: Limites; modo: Modo; preso: { shift: boolean; alt: boolean }; chave: string; vivo: boolean; mostrou: boolean }
  | { tipo: "laco"; pontos: Ponto[]; modo: Modo }
  | { tipo: "seleccao"; de: Ponto; ate: Ponto; remendo: boolean; mexeu: boolean }
  | { tipo: "recorte"; pega: Pega | "dentro" | "rodar"; antes: Recorte; de: Ponto }
  | { tipo: "endireitar"; de: Ponto; ate: Ponto }
  | { tipo: "perspectiva"; canto: number | null; antes: Quadro; de: Ponto }
  | { tipo: "transformar"; pega: Pega | "dentro" | "rodar" | number; antes: Transformacao; de: Ponto }
  | { tipo: "caneta"; base: Caminho; sub: number; de: Ponto; fecha: boolean; chave: string; novo: Caminho }
  | { tipo: "nos"; de: Ponto; chave: string; passo: ((p: Ponto, alt: boolean) => Passo) | null; mexeu: boolean; clique: (() => Passo) | null; area: boolean }
  | { tipo: "dissolver"; antes: unknown[]; traco: Record<string, unknown>; pontos: Ponto[] }
  | { tipo: "pino"; i: number }
  | { tipo: "guia"; deitada: boolean; indice: number; em: number };

export const ZOOM_MIN = 0.03;
export const ZOOM_MAX = 32;
/** Acima disto (em milissegundos por imagem) deixa de se ver o resultado enquanto se arrasta: vê-se por onde se passa. */
const DEMORADO = 160;

export interface ComandosDaTela {
  aproximar: (vezes: number) => void;
  ajustar: () => void;
  igual: () => void;
  /** Enter e Esc com um contorno ou um caminho a meio. Dizem se havia alguma coisa. */
  acabar: () => boolean;
  largar: () => boolean;
  /** Apaga o último ponto do contorno, ou os nós escolhidos do caminho. */
  apagar: () => boolean;
  /** O caminho que se vê: o de trabalho, ou o da forma escolhida. */
  caminho: () => { nome: "work" | "layer"; caminho: Caminho } | null;
}

export function Tela({
  doc, zona, aoEscolherTexto, comandos, aoMudarZoom, avisar, degrade, nota, mudarNota,
}: {
  doc: Documento;
  zona: boolean;
  aoEscolherTexto: () => void;
  comandos: { current: ComandosDaTela | null };
  aoMudarZoom: (z: number) => void;
  avisar: (chave: Chave) => void;
  degrade: Degrade | null;
  nota: number | null;
  mudarNota: (i: number | null) => void;
}) {
  const { t } = useLingua();
  const mesa = useMesa();
  const { ferramenta } = mesa;
  const def = CATALOGO[ferramenta];
  const janelaDaImagem = mesa.accao && accaoDe(mesa.accao.id);
  const v = valoresDe(ferramenta);
  const janela = useRef<HTMLDivElement>(null);
  const folha = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const contorno = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(0);
  const zoomRef = useRef(0);
  const ancora = useRef<{ p: Ponto; x: number; y: number } | null>(null);
  const { largura, altura } = doc;

  // ── Do ecrã ao documento ──
  // A folha pode estar rodada: o que não muda ao rodar é o centro.
  const noDocumento = useCallback((e: { clientX: number; clientY: number }): Ponto => {
    const r = (folha.current as HTMLDivElement).getBoundingClientRect();
    const d = fotoAgora().doc ?? { largura: 0, altura: 0 };
    const z = zoomRef.current || 1;
    const [x, y] = girar([(e.clientX - r.left - r.width / 2) / z, (e.clientY - r.top - r.height / 2) / z], [0, 0], -mesaAgora().angulo);
    return [x + d.largura / 2, y + d.altura / 2];
  }, []);
  const noEcra = useCallback((p: Ponto): Ponto => {
    const r = (folha.current as HTMLDivElement).getBoundingClientRect();
    const d = fotoAgora().doc ?? { largura: 0, altura: 0 };
    const [x, y] = girar([(p[0] - d.largura / 2) * zoomRef.current, (p[1] - d.altura / 2) * zoomRef.current], [0, 0], mesaAgora().angulo);
    return [x + r.left + r.width / 2, y + r.top + r.height / 2];
  }, []);

  // ── Aproximar e afastar ──
  const mudarZoom = useCallback((z: number, onde?: { x: number; y: number }) => {
    const j = janela.current;
    const c = canvas.current;
    if (!j || !c) return;
    const novo = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
    const r = j.getBoundingClientRect();
    const { x, y } = onde ?? { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    if (zoomRef.current) ancora.current = { p: noDocumento({ clientX: x, clientY: y }), x, y };
    zoomRef.current = novo;
    setZoom(novo);
    aoMudarZoom(novo);
  }, [aoMudarZoom, noDocumento]);
  const ajustar = useCallback(() => {
    const j = janela.current;
    if (!j) return;
    ancora.current = null;
    const z = Math.min((j.clientWidth - 64) / largura, (j.clientHeight - 64) / altura);
    zoomRef.current = 0;
    mudarZoom(Math.min(z, 1));
  }, [largura, altura, mudarZoom]);
  useLayoutEffect(ajustar, [ajustar]); // abre ajustada, e volta a ajustar quando a medida muda

  // Assenta a folha em píxeis inteiros do ecrã: a meio de um, a 100% a imagem perde nitidez e o rato cai em meios píxeis.
  useLayoutEffect(() => {
    const assentar = () => {
      const f = folha.current;
      if (!f) return;
      f.style.marginLeft = f.style.marginTop = "0px";
      if (mesa.angulo) return;
      const r = f.getBoundingClientRect();
      const falta = (v: number) => `${Math.round(v * devicePixelRatio) / devicePixelRatio - v}px`;
      [f.style.marginLeft, f.style.marginTop] = [falta(r.left), falta(r.top)];
    };
    assentar();
    const o = new ResizeObserver(assentar);
    o.observe(janela.current!);
    return () => o.disconnect();
  }, [zoom, largura, altura, mesa.angulo, mesa.reguas]);
  useLayoutEffect(() => {
    // O ponto que estava debaixo do rato continua debaixo do rato.
    const a = ancora.current;
    const j = janela.current;
    if (!a || !j || !folha.current) return;
    ancora.current = null;
    const [x, y] = noEcra(a.p);
    j.scrollLeft += x - a.x;
    j.scrollTop += y - a.y;
  }, [zoom, noEcra]);

  // ── Os quadrados ──
  const velhos = useRef(new Set<string>());
  const forma = useRef({ l: 0, a: 0, f: 1, serie: 0 });
  /** Os que têm a redução rápida, de enquanto se arrastava: falta-lhes a imagem certa. */
  const provisorios = useRef(new Set<string>());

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
    provisorios.current.clear();
    velhos.current = new Set(quadrados([0, 0, d.largura, d.altura], f, d.largura, d.altura).map(String));
    return true;
  }, []);

  const aPedir = useRef(0);
  /** Diz na própria tela que ainda há quadrados a caminho: os ensaios esperam por eles. */
  const contar = (n: 1 | -1 | 0) => { aPedir.current += n; canvas.current?.toggleAttribute("data-a-desenhar", aPedir.current > 0 || provisorios.current.size > 0); };
  const pedirQuadrados = useCallback(async (quais: string[], rapida = false) => {
    contar(1);
    try { await trazerQuadrados(quais, rapida); } finally { contar(-1); }
  }, []);
  const trazerQuadrados = async (quais: string[], rapida: boolean) => {
    const { l: L, a: A, f, serie } = forma.current;
    for (const k of quais) {
      velhos.current.delete(k);
      if (rapida) provisorios.current.add(k);
      else provisorios.current.delete(k);
    }
    const feitos = await Promise.all(
      quais.map(async (k) => {
        const [i, j] = k.split(",").map(Number);
        const [x, y] = [i * QUADRADO * f, j * QUADRADO * f];
        const img = await motor.tela(x, y, Math.min(QUADRADO * f, L - x), Math.min(QUADRADO * f, A - y), f, rapida);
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
  };

  const aVista = useCallback((): string[] => {
    const c = canvas.current;
    const j = janela.current;
    if (!c || !j || !zoomRef.current) return [];
    const r = j.getBoundingClientRect();
    const { l, a, f } = forma.current;
    const q = [[r.left, r.top], [r.right, r.top], [r.right, r.bottom], [r.left, r.bottom]].map(([clientX, clientY]) => noDocumento({ clientX, clientY }));
    const [x, y] = [q.map((p) => p[0]), q.map((p) => p[1])];
    return quadrados([Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)], f, l, a).map(String).filter((k) => velhos.current.has(k));
  }, [noDocumento]);

  const relogioDoResto = useRef<ReturnType<typeof setTimeout>>();
  const relogioDaCerta = useRef<ReturnType<typeof setTimeout>>();
  const acabar = useCallback(async (rapida = false) => {
    clearTimeout(relogioDoResto.current);
    clearTimeout(relogioDaCerta.current);
    // A 100% não há nada para reduzir: a rápida seria a mesma.
    const depressa = rapida && forma.current.f > 1;
    try {
      for (let v = aVista(); v.length; v = aVista()) await pedirQuadrados(v, depressa);
    } catch {
      return; // já está dito no ecrã, e estes quadrados voltam a pedir-se
    }
    // Só depois de as rápidas cá estarem: assim a certa nunca é tapada por uma que se atrasou.
    clearTimeout(relogioDaCerta.current);
    if (provisorios.current.size)
      relogioDaCerta.current = setTimeout(() => {
        // Passam todos a velhos: os que estão à vista pedem-se já, os que entretanto saíram dela ficam para o resto.
        for (const k of provisorios.current) velhos.current.add(k);
        provisorios.current.clear();
        contar(0);
        void acabar();
      }, 160);
    const resto = () => {
      const [k] = velhos.current;
      if (k) pedirQuadrados([k]).then(() => (relogioDoResto.current = setTimeout(resto, 40)), () => undefined);
    };
    clearTimeout(relogioDoResto.current);
    relogioDoResto.current = setTimeout(resto, 250);
  }, [aVista, pedirQuadrados]);

  const certa = useCallback(async () => {
    if (provisorios.current.size) await pedirQuadrados([...provisorios.current]).catch(() => undefined);
  }, [pedirQuadrados]);

  const refazer = useCallback(async (dano: Dano, _passos: unknown, rapida = false) => {
    if (!preparar()) return;
    const { l, a, f } = forma.current;
    for (const q of quadrados(dano ?? [0, 0, l, a], f, l, a)) velhos.current.add(String(q));
    await acabar(rapida);
  }, [preparar, acabar]);

  useEffect(() => {
    const largar = ligarTela({
      refazer,
      certa,
      miniatura: () => {
        const c = canvas.current;
        if (!c?.width || velhos.current.size || provisorios.current.size) return null;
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
      clearTimeout(relogioDaCerta.current);
    };
  }, [refazer, certa]);
  useEffect(() => {
    if (zoom && preparar()) void acabar();
  }, [zoom, mesa.angulo, preparar, acabar]);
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
  /** A selecção, reduzida `f` vezes: serve para saber se um clique caiu dentro dela. */
  const mapa = useRef<{ f: number; l: number; a: number; m: Uint8ClampedArray; de: string } | null>(null);
  const qualSeleccao = JSON.stringify(doc.seleccao);
  const dentroDaSeleccao = ([x, y]: Ponto) => {
    const s = mapa.current;
    if (!doc.seleccao) return false;
    // O mapa desta selecção ainda vem a caminho: até lá vale o rectângulo dela, senão arrastar logo a seguir fazia outra.
    if (!s || s.de !== qualSeleccao) return x >= doc.seleccao[0] && y >= doc.seleccao[1] && x < doc.seleccao[0] + doc.seleccao[2] && y < doc.seleccao[1] + doc.seleccao[3];
    const [i, j] = [Math.floor(x / s.f), Math.floor(y / s.f)];
    return i >= 0 && j >= 0 && i < s.l && j < s.a && s.m[j * s.l + i] > 127;
  };
  useEffect(() => {
    const c = contorno.current;
    if (!c) return;
    if (!temSeleccao) {
      c.width = 0;
      mapa.current = null;
      return;
    }
    let vivo = true;
    const espera = setTimeout(() => {
      const f = reducao(zoomRef.current || 1, 1, Math.max(largura, altura));
      motor.seleccao(f).then((m) => {
        if (!vivo || !m.largura) return;
        mapa.current = { f, l: m.largura, a: m.altura, m: m.pixeis, de: qualSeleccao };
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

  // ── O caminho à vista ──
  const activa = encontrar(doc.camadas, doc.activa);
  const mexeEmCaminhos = def.grupo === "caneta" || def.grupo === "caminho" || mesa.transformar?.que === "caminho";
  const alvoDoCaminho = doc.caminhoDeTrabalho ? "work" as const : mexeEmCaminhos && activa?.tipo === "forma" ? "layer" as const : null;
  const verCaminho = alvoDoCaminho !== null && (mexeEmCaminhos || def.grupo === "texto" || def.grupo === "forma");
  const [caminho, setCaminho] = useState<{ nome: "work" | "layer"; caminho: Caminho } | null>(null);
  /** O mesmo, sem esperar pelo ecrã: dois cliques seguidos da caneta contam os dois. */
  const caminhoRef = useRef(caminho);
  const mostrarCaminho = (c: typeof caminho) => {
    caminhoRef.current = c;
    setCaminho(c);
  };
  const [nos, setNos] = useState<[number, number][]>([]);
  /** A última leitura do caminho ao motor. */
  const lerCaminho = useRef<Promise<unknown>>(Promise.resolve());
  /** O troço que a caneta tem a meio. */
  const aberto = useRef<number | null>(null);
  const cantosDaCurva = useRef(new Set<number>());
  useEffect(() => {
    if (!verCaminho || !alvoDoCaminho) {
      mostrarCaminho(null);
      setNos([]);
      aberto.current = null;
      return;
    }
    let vivoAinda = true;
    lerCaminho.current = motor.consultar<{ path: Caminho }>("path.info", { name: alvoDoCaminho }).then((r) => vivoAinda && gesto.current?.tipo !== "caneta" && mostrarCaminho({ nome: alvoDoCaminho, caminho: r.path }), () => vivoAinda && mostrarCaminho(null));
    return () => { vivoAinda = false; };
  }, [verCaminho, alvoDoCaminho, revisao, doc.activa]);
  // O primeiro clique da caneta cria o caminho de trabalho: isso não é mudar de caminho, é continuá-lo.
  const daForma = alvoDoCaminho === "layer";
  useEffect(() => {
    setNos([]);
    aberto.current = null;
    cantosDaCurva.current.clear();
  }, [ferramenta, doc.activa]);
  useEffect(() => { if (daForma) { setNos([]); aberto.current = null; } }, [daForma]);

  // ── Os pontos de medir ──
  const [medidos, setMedidos] = useState<Ponto[]>([]);
  useEffect(() => {
    if (ferramenta !== "amostrador") return setMedidos([]);
    let vivoAinda = true;
    motor.consultar<{ samplers: { position: Ponto }[] }>("view.colorSamplers.list", { size: Number(v.lado) }).then((r) => vivoAinda && setMedidos(r.samplers.map((s) => s.position)), () => undefined);
    return () => { vivoAinda = false; };
  }, [ferramenta, revisao, v.lado]);

  // ── O rato ──
  const gesto = useRef<Accao | null>(null);
  /** O gesto anterior ainda por acabar: o seguinte só vê as camadas depois dele, senão não conhecia a que ele criou. */
  const gestoAnterior = useRef<Promise<unknown>>(Promise.resolve());
  const [vivo, setVivo] = useState<Vivo | null>(null);
  const [cursor, setCursor] = useState<Ponto | null>(null);
  const [espaco, setEspaco] = useState(false);
  const clonagem = useRef<Clonagem>({});
  const [origem, setOrigem] = useState<Ponto | null>(null);
  /** Onde acabou o último traço: Shift e carregar liga até aqui. */
  const ultimo = useRef<{ abertura: string; p: number[] } | null>(null);
  /** O contorno que se está a fazer ponto a ponto. */
  const [rascunho, setRascunho] = useState<Ponto[]>([]);
  const rascunhoRef = useRef<{ pontos: Ponto[]; modo: Modo }>({ pontos: [], modo: "replace" });
  const mudarRascunho = (pontos: Ponto[], modo = rascunhoRef.current.modo) => {
    rascunhoRef.current = { pontos, modo };
    setRascunho(pontos);
  };
  useEffect(() => mudarRascunho([]), [ferramenta]);
  useEffect(() => {
    clonagem.current = {};
    setOrigem(null);
  }, [doc.abertura]);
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

  const caixaDe = (d: Documento) => juntar(raizes(d.camadas, d.seleccionadas).map((c) => (c.trancada ? null : limitesDe(c))));
  const caixa = ferramenta === "mover" && v.caixa !== false ? caixaDe(doc) : null;
  const comPressao = (e: Ponteiro, [x, y]: Ponto) => (e.pointerType === "pen" ? [x, y, Math.max(0.05, e.pressure), e.tiltX, e.tiltY] : [x, y]);
  const perto = () => 7 / zoomRef.current;
  const alvosDoDocumento = (d: Documento, foraEstas: number[], guia?: { deitada: boolean; indice: number }): Alvos => alvosDe(d.largura, d.altura, {
    // Uma guia não se prende a ela própria.
    guias: mesa.guias ? { h: d.guias.h.filter((_, i) => !(guia?.deitada && i === guia.indice)), v: d.guias.v.filter((_, i) => !(guia && !guia.deitada && i === guia.indice)) } : undefined, grelha: mesa.grelha ? mesa.passoDaGrelha : undefined,
    caixas: [...todas(d.camadas)].filter((c) => c.visivel && !c.fundo && !c.filhas && c.limites && !foraEstas.includes(c.id)).slice(0, 60).map((c) => c.limites!),
  });
  const encaixar = (p: Ponto, e: { ctrlKey: boolean }, guia?: { deitada: boolean; indice: number }) => encaixarPonto(p, alvosDoDocumento(doc, [], guia), mesa.encaixe && !e.ctrlKey ? 6 / zoomRef.current : 0);
  /** O ponto preso a múltiplos de 45 graus de `de`. */
  const aos45 = (de: Ponto, p: Ponto): Ponto => {
    const g = (Math.round(anguloDe(de, p) / 45) * Math.PI) / 4;
    const d = (p[0] - de[0]) * Math.cos(g) + (p[1] - de[1]) * Math.sin(g);
    return [de[0] + Math.cos(g) * d, de[1] + Math.sin(g) * d];
  };
  const emFila = <T,>(f: () => Promise<T>): Promise<T> => {
    const r = gestoAnterior.current.then(f);
    gestoAnterior.current = r.catch(() => undefined);
    return r;
  };
  /** O gesto começou com um texto a ser escrito no painel. */
  const aEscrever = useRef(false);
  const contextoAgora = (alt = false): Contexto => contexto(fotoAgora().doc ?? doc, { alt, zoom: zoomRef.current, clonagem: clonagem.current });
  const soEmPixeis = () => {
    const d = fotoAgora().doc ?? doc;
    const a = encontrar(d.camadas, d.activa);
    const mascara = d.mascaraRapida || naMascara({ doc: d, activa: a });
    if (mascara && SO_NA_IMAGEM.has(ferramenta)) return avisar("f.fora_da_mascara"), false;
    if (!def.sobrePixeis || a?.tipo === "pixeis" || mascara) return true;
    avisar(!a ? "f.sem_camada" : a.tipo === "objecto" ? "f.so_pixeis.imagem" : "f.so_pixeis");
    return false;
  };
  async function colher(p: Ponto, paraOFundo: boolean) {
    const o = valoresDe("conta_gotas");
    const c = await motor.consultar<number[] | null>("document.sampleColor", { x: p[0], y: p[1], size: Number(o.lado), sampleLayer: o.amostra }).catch(() => null);
    if (c && c[3] > 0) mudarMesa({ [paraOFundo ? "fundo" : "frente"]: `#${c.slice(0, 3).map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, "0")).join("")}`.toUpperCase() });
  }
  /** Como se junta à selecção que já há: as teclas valem mais do que o que está escolhido em cima. */
  const modoDe = (e: { shiftKey: boolean; altKey: boolean }): Modo => {
    const base = (v.juntar as Modo | undefined) ?? "replace";
    if (ferramenta === "sel_rapida" || ferramenta === "sel_pincel") return e.altKey ? "subtract" : e.shiftKey ? "add" : base;
    if (!doc.seleccao) return base === "add" ? "add" : "replace";
    return e.shiftKey && e.altKey ? "intersect" : e.shiftKey ? "add" : e.altKey ? "subtract" : base;
  };
  /** O caminho com um troço mudado ou acrescentado. */
  const comTroco = (c: Caminho, sub: number, knots: No[], closed: boolean): Caminho => ({ ...c, subpaths: sub < c.subpaths.length ? c.subpaths.map((s, i) => (i === sub ? { ...s, knots, closed } : s)) : [...c.subpaths, { knots, closed }] });

  function baixarCaneta(p0: Ponto, e: Ponteiro) {
    const base: Caminho = caminhoRef.current?.nome === "work" ? caminhoRef.current.caminho : { subpaths: [] };
    const curva = ferramenta === "caneta_curva";
    const sub = aberto.current;
    if (sub === null) {
      const n = noPerto(base, p0, perto());
      if (n) {
        const s = base.subpaths[n[0]];
        if (!s.closed && n[1] === s.knots.length - 1) return void (aberto.current = n[0]); // continua o que ficou por fechar
        if (curva) return void (gesto.current = { tipo: "nos", de: p0, chave: novoGesto("caneta"), mexeu: false, clique: null, area: false, passo: (p) => ({ id: "path.moveAnchors", params: { name: "work", anchors: [n], move: [p[0] - p0[0], p[1] - p0[1]], curvature: true } }) });
        return void emFila(() => fazer({ id: "path.deleteAnchor", params: { name: "work", subpath: n[0], knot: n[1] } }));
      }
      const l = ladoPerto(base, p0, perto());
      if (l) return void emFila(() => fazer({ id: "path.addAnchor", params: { name: "work", subpath: l.sub, knot: l.no, t: Math.min(0.98, Math.max(0.02, l.t)) } }));
      cantosDaCurva.current.clear();
    }
    const i = sub ?? base.subpaths.length;
    const antes = base.subpaths[i]?.knots ?? [];
    const fecha = antes.length > 1 && Math.hypot(antes[0].anchor[0] - p0[0], antes[0].anchor[1] - p0[1]) <= perto();
    const p = fecha ? antes[0].anchor : e.shiftKey && antes.length ? aos45(antes[antes.length - 1].anchor, p0) : encaixar(p0, e).p;
    if (curva && e.altKey) cantosDaCurva.current.add(antes.length);
    const knots = curva ? curvar([...antes.map((k) => k.anchor), ...(fecha ? [] : [p])], fecha, cantosDaCurva.current) : fecha ? antes : [...antes, no(p)];
    const novo = comTroco(base, i, knots, fecha);
    gesto.current = { tipo: "caneta", base, sub: i, de: p, fecha, chave: novoGesto("caneta"), novo };
    aberto.current = fecha ? null : i;
    mostrarCaminho({ nome: "work", caminho: novo });
    if (!curva) setNos([[i, fecha ? 0 : knots.length - 1]]);
  }

  function baixarNos(p: Ponto, e: Ponteiro) {
    const alvo = caminhoRef.current;
    if (!alvo) return avisar("f.sem_caminho");
    const { nome: name, caminho: c } = alvo;
    const g = (passo: ((p: Ponto, alt: boolean) => Passo) | null, clique: (() => Passo) | null = null, area = false) => void (gesto.current = { tipo: "nos", de: p, chave: novoGesto("nos"), passo, mexeu: false, clique, area });
    const n = noPerto(c, p, perto());
    const m = manipuloPerto(c, nos, p, perto());
    const l = ladoPerto(c, p, perto());
    const levarNos = (anchors: [number, number][]) => (q: Ponto): Passo => ({ id: "path.moveAnchors", params: { name, anchors, move: [q[0] - p[0], q[1] - p[1]] } });
    switch (ferramenta) {
      case "ancora_mais":
        if (l) g(null, () => ({ id: "path.addAnchor", params: { name, subpath: l.sub, knot: l.no, t: Math.min(0.98, Math.max(0.02, l.t)) } }));
        return;
      case "ancora_menos":
        if (n) g(null, () => ({ id: "path.deleteAnchor", params: { name, subpath: n[0], knot: n[1] } }));
        return;
      case "ancora_converter":
        if (m) return g((q) => ({ id: "path.moveHandle", params: { name, subpath: m.sub, knot: m.no, handle: m.lado, to: q, independent: true } }));
        if (n) {
          setNos([n]);
          g((q) => ({ id: "path.convertPoint", params: { name, subpath: n[0], knot: n[1], out: q } }), () => ({ id: "path.convertPoint", params: { name, subpath: n[0], knot: n[1] } }));
        }
        return;
      case "sel_caminho": {
        const s = l?.sub ?? c.subpaths.findIndex((t) => dentroDoTroco(t, p));
        if (s < 0) return e.shiftKey ? undefined : setNos([]);
        const destes = c.subpaths[s].knots.map((_, i): [number, number] => [s, i]);
        const ja = nos.some(([a]) => a === s);
        const novos = ja ? nos : e.shiftKey ? [...nos, ...destes] : destes;
        setNos(novos);
        return g(levarNos(novos));
      }
      default: {
        if (m) return g((q, alt) => ({ id: "path.moveHandle", params: { name, subpath: m.sub, knot: m.no, handle: m.lado, to: q, independent: alt } }));
        if (n) {
          const ja = nos.some(([a, b]) => a === n[0] && b === n[1]);
          const novos = ja ? nos : e.shiftKey ? [...nos, n] : [n];
          setNos(novos);
          return g(levarNos(novos));
        }
        if (l) {
          setNos([[l.sub, l.no], [l.sub, (l.no + 1) % c.subpaths[l.sub].knots.length]]);
          return g((q) => ({ id: "path.bendSegment", params: { name, subpath: l.sub, knot: l.no, t: l.t, move: [q[0] - p[0], q[1] - p[1]] } }));
        }
        if (!e.shiftKey) setNos([]);
        g(null, null, true);
      }
    }
  }

  function baixarMover(p: Ponto, pega: string | null, e: Ponteiro) {
    if (pega && pega !== "dentro" && caixa) {
      gesto.current = pega === "rodar" ? { tipo: "rodar", de: p, caixa, chave: novoGesto("rodar") } : { tipo: "esticar", pega: pega as Pega, caixa, chave: novoGesto("esticar") };
      return;
    }
    if (mesa.guias) for (const [deitada, lista, x] of [[true, doc.guias.h, p[1]], [false, doc.guias.v, p[0]]] as const) {
      const indice = lista.findIndex((q) => Math.abs(q - x) * zoomRef.current <= 4);
      if (indice >= 0) return void (gesto.current = { tipo: "guia", deitada, indice, em: lista[indice] });
    }
    const naSeleccao = dentroDaSeleccao(p) && activa?.tipo === "pixeis";
    const antes: Passo[] = e.altKey ? [naSeleccao ? { id: "layer.new.layerViaCopy" } : { id: "layer.duplicate" }] : [];
    const g: Accao = {
      tipo: "mover", de: p, chave: novoGesto("mover"), caixa: naSeleccao ? (doc.seleccao as Limites | null) : caixaDe(doc), alvos: alvosDoDocumento(doc, doc.seleccionadas),
      pronto: gestoAnterior.current, mexeu: false, antes, seleccao: naSeleccao && !e.altKey, preso: e.shiftKey,
    };
    if (v.sozinho && !naSeleccao) {
      const escolher = () => fazer({ id: "layer.pickAt", params: { x: Math.floor(p[0]), y: Math.floor(p[1]), mode: e.shiftKey ? "toggle" : "replace", moveAutoSelect: true } });
      g.pronto = gestoAnterior.current.then(escolher).then((r) => {
        g.caixa = r && caixaDe(r.estado);
        if (r) g.alvos = alvosDoDocumento(r.estado, r.estado.seleccionadas);
      });
    }
    gesto.current = g;
  }

  /** Acaba o contorno ponto a ponto. */
  function fecharRascunho() {
    const { pontos, modo } = rascunhoRef.current;
    mudarRascunho([]);
    const passo = passoDaSeleccao(ferramenta, { pontos }, contextoAgora(), modo);
    if (passo) void emFila(() => fazer(passo));
  }

  const comecarArea = (p: Ponto, e: Ponteiro, modo: Modo, encaixa = true) => {
    const s = encaixa ? encaixar(p, e).p : p;
    gesto.current = { tipo: "area", cru: p, de: s, ate: s, caixa: [s[0], s[1], 0, 0], modo, preso: { shift: e.shiftKey && modo !== "replace", alt: e.altKey && modo !== "replace" }, chave: novoGesto("area"), vivo: false, mostrou: false };
  };

  /** Com uma janela aberta, a imagem é só dela: dá cores, leva traços de dissolver ou pinos, ou não faz nada. */
  function baixarNaJanela(j: AccaoAberta, p: Ponto, e: Ponteiro) {
    const x = accaoDe(j.id);
    if (x?.pontos) return apanharCor([Math.floor(p[0]), Math.floor(p[1])], e);
    if (x?.gestos === "tracos") {
      const { tool, size, density, pressure, strokes } = j.valores as { strokes: unknown[]; [k: string]: unknown };
      gesto.current = { tipo: "dissolver", antes: strokes, traco: { tool, size, density, pressure }, pontos: [p] };
      return mudarAccao({ strokes: [...strokes, { tool, size, density, pressure, points: [p] }] });
    }
    if (x?.gestos !== "pinos") return;
    const pinos = j.valores.pins as Pino[];
    const este = (e.target as Element).getAttribute("data-pino");
    if (este !== null && e.altKey) return mudarAccao({ pins: pinos.filter((_, i) => i !== Number(este)) });
    if (este === null) mudarAccao({ pins: [...pinos, { src: origemDoPino(p, pinos), dst: p }] });
    gesto.current = { tipo: "pino", i: este === null ? pinos.length : Number(este) };
  }

  function baixar(e: Ponteiro<HTMLDivElement>) {
    const j = janela.current;
    if (!j || gesto.current) return;
    if (e.target === j && (e.nativeEvent.offsetX > j.clientWidth || e.nativeEvent.offsetY > j.clientHeight)) return; // a barra de rolar
    const campo = document.activeElement;
    aEscrever.current = campo instanceof HTMLTextAreaElement && campo.matches(".foto-texto");
    (campo as HTMLElement | null)?.blur?.(); // um texto a meio fica escrito antes do gesto seguinte
    // Apagou-se tudo o que lá estava escrito: a camada vazia não se via nem se apanhava, e por isso sai.
    if (aEscrever.current && e.button === 0 && !espaco && def.gesto !== "mao" && activa?.texto && !(campo as HTMLTextAreaElement).value.trim()) void emFila(() => fazer({ id: "layer.delete", params: { layer: activa.id } }));
    j.setPointerCapture(e.pointerId);
    if (espaco || e.button === 1 || (def.gesto === "mao" && e.button === 0)) {
      gesto.current = { tipo: "arrastar_vista", x: e.clientX, y: e.clientY, sl: j.scrollLeft, st: j.scrollTop };
      return;
    }
    if (e.button !== 0) return;
    const p = noDocumento(e);
    if (mesa.accao) return baixarNaJanela(mesa.accao, p, e);
    const pega = (e.target as Element).getAttribute("data-pega") as Pega | "rodar" | "dentro" | null;
    if (mesa.transformar) {
      const malha = (e.target as Element).getAttribute("data-malha");
      if (mesa.transformar.malha && malha === null) return;
      gesto.current = { tipo: "transformar", pega: malha !== null ? Number(malha) : pega ?? "rodar", antes: mesa.transformar, de: p };
      return;
    }
    if (e.altKey && (def.grupo === "encher" || ["pincel", "lapis", "misturador", "substituir_cor"].includes(ferramenta))) return void colher(p, false);
    const modo = modoDe(e);
    // Com «nova selecção», arrastar por dentro da que já há leva-lhe só o contorno.
    const pegaNoContorno = modo === "replace" && ["sel_rect", "sel_elipse", "laco"].includes(ferramenta) && dentroDaSeleccao(p);
    if (pegaNoContorno) return void (gesto.current = { tipo: "seleccao", de: p, ate: p, remendo: false, mexeu: false });

    switch (def.gesto) {
      case "mover":
        return baixarMover(p, pega, e);
      case "traco": {
        if (ferramenta === "clonar" || ferramenta === "corrigir_fonte") {
          if (e.altKey) {
            clonagem.current = { origem: p };
            return setOrigem(p);
          }
          if (!clonagem.current.origem) return avisar("f.clonar.escolhe");
        }
        if (!soEmPixeis()) return;
        const ligado = e.shiftKey && !def.selecciona && ultimo.current?.abertura === doc.abertura;
        const pontos = [...(ligado ? [ultimo.current!.p] : []), comPressao(e, p)];
        const g: Accao = { tipo: "traco", pontos, c: null, modo, chave: novoGesto(ferramenta), eixo: null, ligado, vivo: !!def.aoVivo, alt: e.altKey };
        gesto.current = g;
        if (!g.vivo) return setVivo({ pontos: [...pontos], grosso: true });
        return void gestoAnterior.current.then(() => {
          g.c = contextoAgora(g.alt);
          if (gesto.current === g) aoVivo(g.chave, () => passosDoTraco(ferramenta, g.pontos, g.c!), () => { g.vivo = false; });
        });
      }
      case "area":
      case "linha":
        return comecarArea(p, e, modo);
      case "clique_ou_area":
        return comecarArea(p, e, modo, ferramenta !== "sel_objecto");
      case "laco":
        gesto.current = { tipo: "laco", pontos: [p], modo };
        return;
      case "caneta_livre":
        gesto.current = { tipo: "laco", pontos: [p], modo: "replace" };
        return;
      case "remendo":
        if (!soEmPixeis()) return;
        gesto.current = dentroDaSeleccao(p) && !e.shiftKey && !e.altKey ? { tipo: "seleccao", de: p, ate: p, remendo: true, mexeu: false } : { tipo: "laco", pontos: [p], modo };
        return;
      case "poligonal": {
        const { pontos } = rascunhoRef.current;
        const q = e.shiftKey && pontos.length ? aos45(pontos[pontos.length - 1], p) : p;
        if (pontos.length > 2 && Math.hypot(pontos[0][0] - p[0], pontos[0][1] - p[1]) <= perto()) return fecharRascunho();
        return mudarRascunho([...pontos, q], pontos.length ? undefined : modo);
      }
      case "clique":
        return void clicar(p, modo, e.altKey);
      case "recorte":
        if (!mesa.recorte) return;
        gesto.current = mesa.endireitar ? { tipo: "endireitar", de: p, ate: p } : { tipo: "recorte", pega: pega ?? "rodar", antes: mesa.recorte, de: p };
        return;
      case "perspectiva":
        if (!mesa.perspectiva) return comecarArea(p, e, "replace");
        if (pega) gesto.current = { tipo: "perspectiva", canto: pega === "dentro" ? null : (["ce", "cd", "bd", "be"] as string[]).indexOf(pega), antes: mesa.perspectiva, de: p };
        return;
      case "caneta":
        // O caminho que já há ainda vem a caminho: espera-se por ele, senão este ponto ficava no lugar dele todo.
        if (doc.caminhoDeTrabalho && caminhoRef.current?.nome !== "work") return void lerCaminho.current.then(() => {
          if (gesto.current || caminhoRef.current?.nome !== "work") return;
          baixarCaneta(p, e);
          if (!j.hasPointerCapture(e.pointerId)) void largar(e);
        });
        return baixarCaneta(p, e);
      case "nos":
        return baixarNos(p, e);
      case "rodar_vista":
        gesto.current = { tipo: "rodar_vista", de: anguloNaJanela(e), antes: mesa.angulo };
        return;
      case "zoom":
        gesto.current = { tipo: "zoom", x: e.clientX, y: e.clientY, z: zoomRef.current, mexeu: false, alt: e.altKey };
        return;
      case "regua":
        return comecarArea(p, e, "replace");
    }
  }

  const anguloNaJanela = (e: { clientX: number; clientY: number }) => {
    const r = janela.current!.getBoundingClientRect();
    return anguloDe([r.left + r.width / 2, r.top + r.height / 2], [e.clientX, e.clientY]);
  };

  async function clicar(p: Ponto, modo: Modo, alt: boolean) {
    if (ferramenta === "conta_gotas") return emFila(() => colher(p, alt));
    if (ferramenta === "texto_mascara" || ferramenta === "texto_mascara_vertical") {
      if (mesaAgora().textoParaSeleccao !== null) return aplicar(); // carregar fora acaba o que se estava a escrever
      const r = await emFila(() => fazer(...passosDoTexto(ferramenta, { ponto: p }, contextoAgora())));
      if (r) mudarMesa({ textoParaSeleccao: r.estado.activa });
      return r && aoEscolherTexto();
    }
    if (ferramenta === "amostrador" && alt) {
      const i = medidos.findIndex((m) => Math.hypot(m[0] - p[0], m[1] - p[1]) <= perto() * 1.5);
      return i >= 0 ? emFila(() => fazer({ id: "view.colorSamplers.delete", params: { index: i } })) : undefined;
    }
    if (ferramenta === "contagem" && alt) return doc.contagem.length ? emFila(() => fazer({ id: "count.remove", params: { x: p[0], y: p[1], radius: Math.max(6, perto() * 1.5) } })) : undefined;
    if (def.selecciona) {
      const passo = passoDaSeleccao(ferramenta, { ponto: p }, contextoAgora(), modo);
      return passo ? emFila(() => fazer(passo)) : undefined;
    }
    await gestoAnterior.current;
    if (!soEmPixeis()) return;
    const r = await emFila(() => fazer(...passosDoClique(ferramenta, p, contextoAgora(alt))));
    if (r && ferramenta === "nota") mudarNota(r.estado.notas.length - 1);
  }

  /** Mostra o resultado enquanto se arrasta, um pedido de cada vez; se o motor não acompanhar, desiste até ao fim do gesto. */
  const ocupado = useRef(false);
  function aoVivo(chave: string, passos: () => Passo[], desistir: () => void) {
    if (ocupado.current) return;
    const p = passos();
    if (!p.length) return;
    ocupado.current = true;
    const comeco = performance.now();
    void previa(chave, p).then(() => {
      ocupado.current = false;
      if (performance.now() - comeco > DEMORADO) desistir();
    });
  }

  /** Leva a camada até onde o rato está. */
  function levar(g: Extract<Accao, { tipo: "mover" }>) {
    if (!g.caixa || !g.ate) return;
    const m = mover(g.caixa, g.ate.dx, g.ate.dy, g.alvos, g.ate.livre ? 0 : 6 / zoomRef.current);
    if (gesto.current === g) setVivo({ caixa: g.caixa, matriz: [1, 0, 0, 1, m.dx, m.dy], x: m.x, y: m.y });
    void previa(g.chave, [...g.antes, { id: "layer.translate", params: { dx: m.dx, dy: m.dy, ...(g.seleccao ? { selection: true } : {}) } }]);
  }

  /** A área que se está a marcar, com o estilo escolhido em cima e as teclas. */
  function medirArea(g: Extract<Accao, { tipo: "area" }>, p0: Ponto, e: { shiftKey: boolean; altKey: boolean; ctrlKey: boolean }) {
    if (!e.shiftKey) g.preso.shift = false;
    if (!e.altKey) g.preso.alt = false;
    const [quadrado, doCentro] = [e.shiftKey && !g.preso.shift, e.altKey && !g.preso.alt];
    const enc = ferramenta === "sel_objecto" ? { p: p0, x: [], y: [] } : encaixar(p0, e);
    let p = enc.p;
    if ((def.gesto === "linha" || def.gesto === "regua") && quadrado) p = aos45(g.de, p0);
    g.ate = p;
    const [l, a] = [Number(v.largura), Number(v.altura)];
    if (v.estilo === "fixo" && def.grupo === "area") g.caixa = [Math.round(p[0]), Math.round(p[1]), l, a];
    else {
      let q = p;
      if (v.estilo === "proporcao" && def.grupo === "area") {
        const w = Math.max(Math.abs(p[0] - g.de[0]), (Math.abs(p[1] - g.de[1]) * l) / a);
        q = [g.de[0] + Math.sign(p[0] - g.de[0] || 1) * w, g.de[1] + (Math.sign(p[1] - g.de[1] || 1) * w * a) / l];
      }
      const c = rectangulo(g.de, q, quadrado && def.gesto !== "linha");
      g.caixa = doCentro ? [g.de[0] - c[2], g.de[1] - c[3], c[2] * 2, c[3] * 2] : c;
    }
    return enc;
  }

  function mostrarArea(g: Extract<Accao, { tipo: "area" }>, enc: { x: number[]; y: number[] }) {
    const linhas = { x: enc.x, y: enc.y };
    if (def.gesto === "linha" || def.gesto === "regua") return setVivo({ forma: "linha", de: g.de, ate: g.ate, ...linhas });
    if (def.grupo === "forma" && ferramenta !== "f_personalizada") return setVivo({ forma: "caminho", caixa: g.caixa, desenho: desenho({ subpaths: [{ closed: true, knots: contornoDoGesto(ferramenta, g, v) }] }, zoomRef.current), ...linhas });
    setVivo({ forma: ferramenta === "sel_elipse" || (ferramenta === "moldura" && v.forma === "ellipse") ? "elipse" : "rect", caixa: g.caixa, ...linhas });
  }

  function mexer(e: Ponteiro<HTMLDivElement>) {
    if (!folha.current || !zoomRef.current) return;
    const p = noDocumento(e);
    if (def.gesto === "traco" || mesa.accao || rascunhoRef.current.pontos.length || mesa.reguas) setCursor(p);
    const { pontos: marcados } = rascunhoRef.current;
    if (ferramenta === "laco_magnetico" && marcados.length && !gesto.current) {
      // O magnético vai marcando sozinho por onde se passa; a frequência diz de quanto em quanto.
      const u = marcados[marcados.length - 1];
      if (Math.hypot(p[0] - u[0], p[1] - u[1]) * zoomRef.current > 4 + (100 - Number(v.frequencia)) * 0.4) mudarRascunho([...marcados, p]);
    }
    const g = gesto.current;
    const j = janela.current;
    if (!g || !j) return;
    switch (g.tipo) {
      case "dissolver": {
        const u = g.pontos[g.pontos.length - 1];
        if (Math.hypot(p[0] - u[0], p[1] - u[1]) * zoomRef.current < 2) return;
        g.pontos.push(p);
        mudarAccao({ strokes: [...g.antes, { ...g.traco, points: [...g.pontos] }] });
        break;
      }
      case "pino":
        mudarAccao({ pins: (mesaAgora().accao?.valores.pins as Pino[]).map((x, i) => (i === g.i ? { ...x, dst: p } : x)) });
        break;
      case "arrastar_vista":
        j.scrollLeft = g.sl - (e.clientX - g.x);
        j.scrollTop = g.st - (e.clientY - g.y);
        break;
      case "rodar_vista": {
        const a = g.antes + anguloNaJanela(e) - g.de;
        mudarMesa({ angulo: Math.round(((((e.shiftKey ? Math.round(a / 15) * 15 : a) + 180) % 360) + 360) % 360 - 180) });
        break;
      }
      case "zoom":
        if (!g.mexeu && Math.abs(e.clientX - g.x) < 4) return;
        g.mexeu = true;
        mudarZoom(g.z * Math.exp((e.clientX - g.x) / 150), { x: g.x, y: g.y });
        break;
      case "mover": {
        let [dx, dy] = [p[0] - g.de[0], p[1] - g.de[1]];
        if (!g.mexeu && Math.hypot(dx, dy) * zoomRef.current < 4) return;
        if (!e.shiftKey) g.preso = false;
        if (e.shiftKey && !g.preso) [dx, dy] = Math.abs(dx) > Math.abs(dy) ? [dx, 0] : [0, dy];
        g.mexeu = true;
        g.ate = { dx, dy, livre: e.ctrlKey || !mesa.encaixe };
        void g.pronto.then(() => gesto.current === g && levar(g));
        break;
      }
      case "esticar":
      case "rodar": {
        const matriz = g.tipo === "esticar" ? esticar(g.caixa, g.pega, p, e.shiftKey, e.altKey) : rodar(g.caixa, g.de, p, e.shiftKey);
        setVivo({ caixa: g.caixa, matriz });
        void previa(g.chave, [{ id: "edit.transform", params: { matrix: matriz } }]);
        break;
      }
      case "traco": {
        // O rato dá mais pontos do que os que o ecrã desenha; o traço usa-os todos.
        const eventos = e.nativeEvent.getCoalescedEvents?.() ?? [];
        const prende = e.shiftKey && !g.ligado && !def.selecciona;
        const p1 = g.pontos[g.pontos.length - 1];
        if (!prende) g.eixo = null;
        else if (g.eixo === null && Math.hypot(p[0] - p1[0], p[1] - p1[1]) * zoomRef.current > 3) g.eixo = Math.abs(p[0] - p1[0]) > Math.abs(p[1] - p1[1]) ? 1 : 0;
        if (prende && g.eixo === null) break;
        for (const c of eventos.length ? eventos : [e.nativeEvent]) {
          const q = comPressao(e, noDocumento(c));
          if (g.eixo !== null) q[g.eixo] = p1[g.eixo];
          maisUmPonto(g.pontos, q, Math.max(0.5, Number(v.tamanho) / 20));
        }
        if (g.vivo && g.c) aoVivo(g.chave, () => passosDoTraco(ferramenta, g.pontos, g.c!), () => { g.vivo = false; });
        if (!g.vivo) setVivo({ pontos: [...g.pontos], grosso: true });
        break;
      }
      case "area":
        mostrarArea(g, medirArea(g, p, e));
        break;
      case "laco":
        maisUmPonto(g.pontos, p, 2 / zoomRef.current);
        setVivo({ pontos: [...g.pontos] });
        break;
      case "seleccao":
        g.ate = e.shiftKey ? aos45(g.de, p) : p;
        if (!g.mexeu && Math.hypot(p[0] - g.de[0], p[1] - g.de[1]) * zoomRef.current < 3) return;
        g.mexeu = true;
        setVivo({ desvio: [g.ate[0] - g.de[0], g.ate[1] - g.de[1]] });
        break;
      case "recorte":
        mudarMesa({ recorte: novoRecorte(g.antes, g.pega, g.de, p, proporcaoDe(v.proporcao) ?? (e.shiftKey ? g.antes.caixa[2] / g.antes.caixa[3] : null), { aos15: e.shiftKey, doCentro: e.altKey }) });
        break;
      case "endireitar":
        g.ate = p;
        setVivo({ forma: "linha", de: g.de, ate: p });
        break;
      case "perspectiva": {
        const d: Ponto = [p[0] - g.de[0], p[1] - g.de[1]];
        mudarMesa({ perspectiva: g.antes.map((q, i) => (g.canto === null || g.canto === i ? [q[0] + d[0], q[1] + d[1]] : q)) as Quadro });
        break;
      }
      case "transformar": {
        const { antes: a } = g;
        const d: Ponto = [p[0] - g.de[0], p[1] - g.de[1]];
        if (typeof g.pega === "number") mudarTransformacao({ malha: mexerNaMalha(a.malha!, g.pega, d) });
        else if (g.pega === "dentro") {
          const m = e.shiftKey ? (Math.abs(d[0]) > Math.abs(d[1]) ? [d[0], 0] : [0, d[1]]) : d;
          mudarTransformacao({ quadro: a.quadro.map((q) => [q[0] + m[0], q[1] + m[1]]) as Quadro });
        } else if (g.pega === "rodar") {
          const c = meioDe(a.quadro);
          const v0 = anguloDe(c, p) - anguloDe(c, g.de);
          mudarTransformacao({ quadro: rodarQuadro(a.quadro, e.shiftKey ? Math.round(v0 / 15) * 15 : v0) });
        } else mudarTransformacao({ quadro: mexerNoQuadro(a.quadro, g.pega, g.de, p, e.ctrlKey ? "distorcer" : a.modo, { livre: e.shiftKey, doCentro: e.altKey }) });
        break;
      }
      case "caneta": {
        if (ferramenta === "caneta_curva" || Math.hypot(p[0] - g.de[0], p[1] - g.de[1]) * zoomRef.current < 3) return;
        const knots = [...g.novo.subpaths[g.sub].knots];
        const i = g.fecha ? 0 : knots.length - 1;
        knots[i] = no(g.de, e.shiftKey ? aos45(g.de, p) : p);
        g.novo = comTroco(g.base, g.sub, knots, g.fecha);
        mostrarCaminho({ nome: "work", caminho: g.novo });
        break;
      }
      case "nos":
        if (!g.mexeu && Math.hypot(p[0] - g.de[0], p[1] - g.de[1]) * zoomRef.current < 3) return;
        g.mexeu = true;
        if (g.area) setVivo({ forma: "rect", caixa: rectangulo(g.de, p) });
        else if (g.passo) void previa(g.chave, [g.passo(e.shiftKey ? aos45(g.de, p) : p, e.altKey)]);
        break;
      case "guia":
        g.em = Math.round(encaixar(p, e, g).p[g.deitada ? 1 : 0]);
        setVivo(g.deitada ? { y: [g.em] } : { x: [g.em] });
        break;
    }
  }

  async function largarArea(g: Extract<Accao, { tipo: "area" }>, p: Ponto, e: { shiftKey: boolean; altKey: boolean; ctrlKey: boolean }) {
    const foiClique = Math.hypot(p[0] - g.cru[0], p[1] - g.cru[1]) * zoomRef.current < 4 && v.estilo !== "fixo";
    medirArea(g, p, e);
    if (def.selecciona) {
      const passo = foiClique ? (ferramenta === "sel_objecto" ? passoDaSeleccao(ferramenta, { ponto: g.de }, contextoAgora(), g.modo) : null) : passoDaSeleccao(ferramenta, { caixa: g.caixa }, contextoAgora(), g.modo);
      if (passo) {
        const r = await emFila(() => fazer(passo));
        if (r && ferramenta === "sel_objecto" && !r.estado.seleccao) avisar("f.sem_objecto");
      } else if (g.modo === "replace" && doc.seleccao) await emFila(() => fazer({ id: "select.deselect" })); // carregar fora tira a selecção
      return;
    }
    if (ferramenta === "texto" || ferramenta === "texto_vertical") {
      const r = await emFila(() => {
        const c = contextoAgora();
        const dentro = (l: Limites) => p[0] >= l[0] && p[0] <= l[0] + l[2] && p[1] >= l[1] && p[1] <= l[1] + l[3];
        const la = foiClique && [...todas(c.doc.camadas)].find((x) => x.texto && x.visivel && x.limites && dentro(x.limites));
        if (la) return fazer({ id: "layer.select", params: { layer: la.id } });
        if (foiClique && aEscrever.current) return Promise.resolve(null); // carregar fora acaba de escrever, não começa outro texto
        const noCaminho = foiClique && caminhoRef.current?.nome === "work" && ladoPerto(caminhoRef.current.caminho, p, perto() * 1.5);
        return fazer(...passosDoTexto(ferramenta, { ponto: g.de, caixa: foiClique ? undefined : g.caixa }, c, noCaminho ? { at: p } : null));
      });
      return void (r && aoEscolherTexto());
    }
    if (def.gesto === "perspectiva") return foiClique ? undefined : mudarMesa({ perspectiva: quadroDe(g.caixa) });
    if (def.gesto === "regua") return void (await emFila(() => fazer({ id: "image.analysis.rulerTool", params: foiClique ? { clear: true } : { start: g.de, end: g.ate } })));
    if (foiClique) return;
    const passos = () => {
      const c = contextoAgora(e.altKey);
      return ferramenta === "gradiente" ? passosDoDegrade(g, c, degrade) : def.grupo === "forma" ? passosDaForma(ferramenta, g, c) : passosDaArea(ferramenta, g.caixa, c);
    };
    await emFila(async () => {
      const lista = passos();
      if (lista.length) await fazer(...lista);
    });
  }

  async function largar(e: Ponteiro<HTMLDivElement>) {
    const g = gesto.current;
    gesto.current = null;
    if (!g) return;
    const p = noDocumento(e);
    const teclas = { shiftKey: e.shiftKey, altKey: e.altKey, ctrlKey: e.ctrlKey };
    try {
      switch (g.tipo) {
        case "traco": {
          ultimo.current = { abertura: doc.abertura, p: g.pontos[g.pontos.length - 1].slice(0, 2) };
          if (def.selecciona) {
            const passo = passoDaSeleccao(ferramenta, { pontos: g.pontos }, contextoAgora(), g.modo);
            if (passo) await emFila(() => fazer(passo));
            break;
          }
          await emFila(async () => {
            const c = g.c ?? contextoAgora(g.alt);
            // Já houve prévias deste traço: a última leva-o inteiro, e fica um passo só no histórico.
            await previa(g.chave, passosDoTraco(ferramenta, g.pontos, c));
            await esperarPrevia();
            const { origem: o, distancia } = clonagem.current;
            if ((ferramenta === "clonar" || ferramenta === "corrigir_fonte") && v.alinhado && o && !distancia) clonagem.current = { origem: o, distancia: [o[0] - g.pontos[0][0], o[1] - g.pontos[0][1]] };
          });
          break;
        }
        case "laco": {
          if (def.gesto === "caneta_livre") {
            if (g.pontos.length < 3) break;
            const pts = simplificar(g.pontos, Number(v.ajuste)) as Ponto[];
            const fecha = pts.length > 3 && Math.hypot(pts[0][0] - p[0], pts[0][1] - p[1]) <= perto() * 1.5;
            const nosDele = fecha ? pts.slice(0, -1) : pts;
            const troco = { closed: fecha, knots: curvar(nosDele, fecha, bicos(g.pontos as Ponto[], nosDele, fecha)) };
            await emFila(() => fazer({ id: "path.set", params: { name: "work", path: { subpaths: [troco] }, ...(fotoAgora().doc?.caminhoDeTrabalho ? { op: "combine" } : {}) } }, ...passosDoCaminhoAcabado(contextoAgora())));
            break;
          }
          const passo = passoDaSeleccao("laco", { pontos: g.pontos }, contextoAgora(), g.modo);
          if (passo) await emFila(() => fazer(passo));
          else if (g.modo === "replace" && doc.seleccao) await emFila(() => fazer({ id: "select.deselect" }));
          break;
        }
        case "area":
          await largarArea(g, p, teclas);
          break;
        case "seleccao": {
          const d: Ponto = [Math.round(g.ate[0] - g.de[0]), Math.round(g.ate[1] - g.de[1])];
          if (!g.mexeu) {
            if (!g.remendo) await emFila(() => fazer({ id: "select.deselect" }));
          } else if (g.remendo) await emFila(() => fazer(passoDoRemendo(ferramenta, d, contextoAgora())));
          else await emFila(() => fazer({ id: "select.transformSelection", params: { dx: d[0], dy: d[1], stepName: "Move Selection" } }));
          break;
        }
        case "mover":
          // O rato pode largar-se antes de o motor dizer que camada é: a deslocação faz-se na mesma.
          await emFila(async () => {
            await g.pronto;
            levar(g);
            await esperarPrevia();
          });
          break;
        case "esticar":
        case "rodar":
        case "transformar":
          await esperarPrevia();
          break;
        case "endireitar":
          if (mesaAgora().recorte && Math.hypot(g.ate[0] - g.de[0], g.ate[1] - g.de[1]) > 4) mudarMesa({ recorte: { ...mesaAgora().recorte!, angulo: anguloDaLinha(g.de, g.ate) }, endireitar: false });
          break;
        case "zoom":
          if (!g.mexeu) mudarZoom(zoomRef.current * (g.alt ? 1 / 1.5 : 1.5), { x: g.x, y: g.y });
          break;
        case "caneta":
          await emFila(() => fazer(passoDoCaminho(g.novo), ...(g.fecha ? passosDoCaminhoAcabado(contextoAgora()) : [])));
          break;
        case "nos":
          if (g.area && g.mexeu) {
            const [x, y, l, a] = rectangulo(g.de, p);
            const dentro = caminhoRef.current?.caminho.subpaths.flatMap((s, i) => s.knots.flatMap((k, n): [number, number][] => (k.anchor[0] >= x && k.anchor[0] <= x + l && k.anchor[1] >= y && k.anchor[1] <= y + a ? [[i, n]] : []))) ?? [];
            setNos((n) => (e.shiftKey ? [...n, ...dentro] : dentro));
          } else if (!g.mexeu && g.clique) await emFila(() => fazer(g.clique!()));
          else await esperarPrevia();
          break;
        case "guia": {
          const fora = g.em < 0 || g.em > (g.deitada ? altura : largura);
          const orientation = g.deitada ? "horizontal" : "vertical";
          if (g.indice >= 0) await emFila(() => fazer(fora ? { id: "view.deleteGuide", params: { orientation, index: g.indice } } : { id: "view.moveGuide", params: { orientation, index: g.indice, position: g.em } }));
          else if (!fora) await emFila(() => fazer({ id: "view.newGuide", params: { orientation, position: g.em } }));
          break;
        }
      }
    } finally {
      if (!gesto.current) setVivo(null);
    }
  }
  const puxarGuia = (deitada: boolean, e: React.PointerEvent) => {
    janela.current?.setPointerCapture(e.pointerId);
    mudarMesa({ guias: true });
    gesto.current = { tipo: "guia", deitada, indice: -1, em: -1 };
  };

  // ── O que a barra e os atalhos mandam fazer ──
  comandos.current = {
    aproximar: (vezes) => mudarZoom(zoomRef.current * vezes),
    ajustar,
    igual: () => mudarZoom(1 / window.devicePixelRatio),
    acabar: () => {
      if (rascunhoRef.current.pontos.length) return fecharRascunho(), true;
      if (aberto.current === null) return false;
      const n = caminhoRef.current?.caminho.subpaths[aberto.current]?.knots.length ?? 0;
      aberto.current = null;
      const passos = n > 1 ? passosDoCaminhoAcabado(contextoAgora()) : [];
      if (passos.length) void emFila(() => fazer(...passos));
      return true;
    },
    largar: () => {
      if (rascunhoRef.current.pontos.length) return mudarRascunho([]), true;
      if (aberto.current !== null) return (aberto.current = null), true;
      if (nos.length) return setNos([]), true;
      return false;
    },
    apagar: () => {
      if (rascunhoRef.current.pontos.length) return mudarRascunho(rascunhoRef.current.pontos.slice(0, -1)), true;
      const c = caminhoRef.current;
      if (!nos.length || !c || !mexeEmCaminhos) return false;
      // Do fim para o princípio: tirar um nó muda o número dos que vêm depois.
      const ordem = [...nos].sort((a, b) => b[0] - a[0] || b[1] - a[1]);
      const tudo = c.nome === "work" && ordem.length === c.caminho.subpaths.reduce((s, x) => s + x.knots.length, 0);
      setNos([]);
      aberto.current = null;
      void emFila(() => fazer(...(tudo ? [{ id: "path.delete", params: { name: "work" } }] : ordem.map(([subpath, knot]) => ({ id: "path.deleteAnchor", params: { name: c.nome, subpath, knot } })))));
      return true;
    },
    caminho: () => caminhoRef.current,
  };

  const ponta = def.gesto === "traco" && !espaco ? Number(v.tamanho) : 0;
  const px = (n: number) => n * zoom;
  // Rodada, a folha precisa de mais espaço à volta do que a sua medida.
  const g = (Math.abs(mesa.angulo) * Math.PI) / 180;
  const [L, A] = [px(largura), px(altura)];
  const [porFora, porForaA] = [Math.abs(L * Math.cos(g)) + Math.abs(A * Math.sin(g)), Math.abs(L * Math.sin(g)) + Math.abs(A * Math.cos(g))];
  const deTraco = vivo?.pontos && gesto.current?.tipo === "traco" ? gesto.current.pontos : null;
  const cruz = !["clonar", "corrigir_fonte"].includes(ferramenta) || !origem ? null
    : deTraco && !(v.alinhado && clonagem.current.distancia) ? ([origem[0] + deTraco[deTraco.length - 1][0] - deTraco[0][0], origem[1] + deTraco[deTraco.length - 1][1] - deTraco[0][1]] as Ponto)
    : v.alinhado && clonagem.current.distancia && cursor ? ([cursor[0] + clonagem.current.distancia[0], cursor[1] + clonagem.current.distancia[1]] as Ponto) : origem;

  return (
    <>
      <div
        ref={janela}
        className={`foto-janela cur-${espaco ? "mao" : janelaDaImagem ? (janelaDaImagem.gestos === "tracos" ? "traco" : janelaDaImagem.pontos ? "clique" : "mover") : def.gesto}${mesa.reguas ? " com-reguas" : ""}`}
        onPointerDown={baixar}
        onPointerMove={mexer}
        onPointerUp={(e) => void largar(e)}
        onPointerCancel={(e) => void largar(e)}
        onPointerLeave={() => setCursor(null)}
        onDoubleClick={() => {
          if (def.gesto === "poligonal") return void (rascunhoRef.current.pontos.length > 2 && fecharRascunho());
          // Dois cliques num texto, com o Mover: escreve-se nele.
          if (ferramenta === "mover" && activa?.texto && !mesa.accao && !mesa.transformar) { escolherFerramenta(activa.texto.vertical ? "texto_vertical" : "texto"); aoEscolherTexto(); }
        }}
        onAuxClick={(e) => e.preventDefault()}
      >
        <div className="foto-espaco" style={{ width: porFora, height: porForaA }}>
          <div ref={folha} className="foto-folha" style={{ width: L, height: A, transform: `translate(-50%, -50%) rotate(${mesa.angulo}deg)` }}>
            <canvas ref={canvas} className="foto-imagem" role="img" aria-label={t("f.tela", { l: largura, a: altura })} />
            <canvas ref={contorno} className="foto-contorno" aria-hidden="true" style={vivo?.desvio && { transform: `translate(${px(vivo.desvio[0])}px, ${px(vivo.desvio[1])}px)` }} />
            {zona && <GuiaZonaSegura rosto={false} />}
            <PorCima
              doc={doc} mesa={mesa} zoom={zoom} vivo={vivo} caixa={mesa.accao ? null : caixa} ferramenta={ferramenta} cursor={cursor} ponta={mesa.accao ? (janelaDaImagem?.gestos === "tracos" ? Number(mesa.accao.valores.size) : 0) : ponta} origem={cruz}
              rascunho={rascunho} caminho={verCaminho ? caminho?.caminho ?? null : null} nos={nos} pontosMedidos={medidos} contados={ferramenta === "contagem" ? doc.contagem : []}
            />
            <Notas doc={doc} zoom={zoom} aberta={nota} abrir={mudarNota} />
          </div>
        </div>
      </div>
      {mesa.reguas && <Reguas zoom={zoom} noDocumento={noDocumento} janela={janela} zero={doc.zeroDaRegua} cursor={cursor} puxar={puxarGuia} />}
    </>
  );
}
