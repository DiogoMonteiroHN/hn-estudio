// Imagem · A imagem profissional no visor: uma tela por cima do vídeo, desenhada pelo motor (motor.ts) com as tabelas que o
// Rust faz. Só aparece nos planos que a usam; nos outros o visor é o de sempre (vídeo e filtro da cor simples).
import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { eNeutra } from "../corte/corDoClip";
import { usePreviaDaCor, type VistaDaCor } from "../corte/corNoVisor";
import { clipsDeVideo } from "../corte/edicao";
import type { AjusteDeCor, ImagemDoClip, Projecto } from "../corte/projecto";
import { imagemDoClip, mudaAlgumaCoisa } from "./doClip";
import { lerTabelas, MotorDoVisor, type Tabelas } from "./motor";

// ── Enquanto se arrasta ──
// A mudança vai directa ao visor sem mexer no projecto, que só muda ao largar. `isolar` mostra o que «mudar só uma cor»
// apanha: é uma ajuda ao Davi, nunca sai no vídeo.
interface Previa {
  clip_id: string;
  imagem: ImagemDoClip;
  isolar?: boolean;
}
let previa: Previa | null = null;
const ouvintes = new Set<() => void>();
export function porPreviaDaImagem(p: Previa | null) {
  previa = p;
  ouvintes.forEach((f) => f());
}
const ouvir = (f: () => void) => {
  ouvintes.add(f);
  return () => void ouvintes.delete(f);
};

// Quem precisa da tela mesmo num plano sem cor profissional (os gráficos): enquanto houver alguém, desenha-se sempre.
let querem = 0;
export function useQuererAImagem() {
  useEffect(() => {
    querem++;
    ouvintes.forEach((f) => f());
    return () => {
      querem--;
      ouvintes.forEach((f) => f());
    };
  }, []);
}

// ── Tabelas ──
const GUARDADAS = 48;
const tabelas = new Map<string, Tabelas>();
const aCaminho = new Set<string>();
const chaveDe = (cor: AjusteDeCor | null, i: ImagemDoClip | null, isolar: boolean) =>
  JSON.stringify([cor, i && [i.rodas, i.curvas, i.uma_cor, i.nitidez, i.cantos, i.grao], isolar]);

function pedir(chave: string, cor: AjusteDeCor | null, imagem: ImagemDoClip | null, isolar: boolean, pronta: () => void, falhou: (e: string) => void) {
  if (tabelas.has(chave) || aCaminho.has(chave)) return;
  aCaminho.add(chave);
  invoke<ArrayBuffer>("imagem_tabelas", { cor, imagem, isolar })
    .then((b) => {
      tabelas.set(chave, lerTabelas(b));
      if (tabelas.size > GUARDADAS) tabelas.delete(tabelas.keys().next().value!);
    })
    .catch((e) => falhou(String(e)))
    .finally(() => {
      aCaminho.delete(chave);
      pronta();
    });
}

interface DoVisor {
  /** Há planos com imagem profissional: a tela existe (escondida nos outros), para não se atrasar no corte. */
  ha: boolean;
  /** As tabelas do plano à vista; com elas, a tela faz a cor toda e o visor não põe o filtro da cor simples. */
  tabelas: Tabelas | null;
  falhou: (e: string) => void;
  erro: string | null;
}

/** O que o plano à vista tem de imagem profissional. Pede já as tabelas dos outros planos, para o corte não esperar. */
export function useImagemNoVisor(projecto: Projecto, clipId: string | undefined): DoVisor {
  const p = useSyncExternalStore(ouvir, () => previa);
  const sempre = useSyncExternalStore(ouvir, () => querem > 0);
  const corAMexer = usePreviaDaCor();
  const [, refrescar] = useReducer((n: number) => n + 1, 0);
  const [erro, falhou] = useState<string | null>(null);
  const clips = useMemo(() => clipsDeVideo(projecto), [projecto.linha_do_tempo]); // eslint-disable-line react-hooks/exhaustive-deps
  const ultimas = useRef<{ clip: string; t: Tabelas } | null>(null);

  const doClip = (id: string) => {
    const aMexer = p?.clip_id === id ? p : null;
    const imagem = aMexer?.imagem ?? imagemDoClip(projecto, id);
    const cor = corAMexer?.clip_id === id ? corAMexer.cor : (clips.find((c) => c.id === id)?.cor ?? null);
    const isolar = Boolean(aMexer?.isolar);
    const usa = mudaAlgumaCoisa(imagem) || isolar || (sempre && id === clipId);
    const c = eNeutra(cor) ? null : cor;
    return { usa, cor: c, imagem, isolar, chave: usa ? chaveDe(c, imagem, isolar) : "" };
  };
  const agora = clipId ? doClip(clipId) : null;
  const usa = Boolean(agora?.usa) && !erro;

  useEffect(() => {
    if (erro) return;
    const todos = [clipId, ...projecto.imagem.clips.map((x) => x.clip_id)];
    for (const id of todos) {
      const x = id ? doClip(id) : null;
      if (x?.usa) pedir(x.chave, x.cor, x.imagem, x.isolar, refrescar, falhou);
    }
  }, [agora?.chave, projecto.imagem, projecto.linha_do_tempo, erro]); // eslint-disable-line react-hooks/exhaustive-deps

  const prontas = agora?.usa ? tabelas.get(agora.chave) : undefined;
  if (prontas && clipId) ultimas.current = { clip: clipId, t: prontas };
  // A arrastar, as últimas tabelas deste plano servem até chegarem as novas.
  const servem = prontas ?? (ultimas.current?.clip === clipId ? ultimas.current?.t : null) ?? null;
  return { ha: !erro && (usa || projecto.imagem.clips.some(mudaAlgumaCoisa)), tabelas: usa ? servem : null, falhou, erro };
}

/** Quem quer ver a imagem já tratada (os gráficos da cor): recebe a tela logo depois de desenhada. */
const aVer = new Set<(tela: HTMLCanvasElement) => void>();
let naTela: HTMLCanvasElement | null = null;
export function ouvirImagem(f: (tela: HTMLCanvasElement) => void): () => void {
  aVer.add(f);
  if (naTela) f(naTela); // com o vídeo parado não vinha mais nenhuma
  return () => void aVer.delete(f);
}

/** Até onde se vê a imagem sem cor, a contar da esquerda. */
const CORTE: Record<VistaDaCor, number> = { depois: 0, metade: 0.5, antes: 1 };

/** Abaixo disto a tela passa a metade do tamanho: mais vale fluida do que a tremer. */
const LENTO_MS = 45;

export function TelaDaImagem({ imagem, t, fps, vista, destino }: { imagem: DoVisor; t: number; fps: number; vista: VistaDaCor; destino: [number, number] }) {
  const lugar = useRef<HTMLDivElement>(null);
  /** Quantas vezes a placa gráfica se foi abaixo: recomeça-se com uma tela nova, até três vezes. */
  const [perdidas, setPerdidas] = useState(0);
  const estado = useRef({ tabelas: imagem.tabelas, n: 0, corte: 0 });
  estado.current = { tabelas: imagem.tabelas, n: Math.floor((t * fps) / 1000 + 0.01), corte: CORTE[vista] };
  const { falhou } = imagem;
  const [l, a] = destino;

  useEffect(() => {
    const sitio = lugar.current;
    if (!sitio) return;
    // A tela nasce aqui e não no React: uma tela que perdeu a placa gráfica não se volta a usar.
    const tela = document.createElement("canvas");
    [tela.width, tela.height] = [l, a];
    let motor: MotorDoVisor | null = null;
    try {
      motor = perdidas < 3 ? MotorDoVisor.criar(tela) : null;
    } catch (e) {
      console.warn(e);
    }
    if (!motor) return falhou("Este computador não mostra a cor profissional no visor. No vídeo exportado sai na mesma.");
    const m = motor;
    sitio.replaceChildren(tela);
    const perdeu = () => setPerdidas((x) => x + 1);
    tela.addEventListener("webglcontextlost", perdeu);
    let pedido = 0;
    let desenhada: { chave: string; tabelas: Tabelas } | null = null;
    let antes = 0;
    let lentos = 0;
    const ciclo = (agora: number) => {
      pedido = requestAnimationFrame(ciclo);
      const { tabelas: tab, n, corte } = estado.current;
      if (!tab) {
        sitio.dataset.pronta = "nao";
        desenhada = null;
        return;
      }
      const video = sitio.parentElement?.querySelector<HTMLVideoElement>("video.activo");
      if (!video || video.readyState < 2 || video.seeking) return;
      const chave = `${video.currentSrc}|${video.currentTime}|${n}|${corte}|${tela.width}`;
      if (desenhada?.chave === chave && desenhada.tabelas === tab) return;
      desenhada = { chave, tabelas: tab };
      if (!video.paused && tela.width === l) {
        lentos = agora - antes > LENTO_MS && agora - antes < 1000 ? lentos + 1 : Math.max(0, lentos - 1);
        if (lentos > 20) [tela.width, tela.height] = [Math.round(l / 2), Math.round(a / 2)];
      }
      antes = agora;
      m.porTabelas(tab);
      m.desenhar(video, [video.videoWidth, video.videoHeight], [l, a], n, corte);
      sitio.dataset.pronta = "sim";
      naTela = tela;
      aVer.forEach((f) => f(tela));
    };
    pedido = requestAnimationFrame(ciclo);
    return () => {
      cancelAnimationFrame(pedido);
      naTela = null;
      tela.removeEventListener("webglcontextlost", perdeu);
      m.largar();
    };
  }, [l, a, falhou, perdidas]);

  return <div ref={lugar} className="visor-imagem" data-pronta="nao" aria-hidden="true" />;
}
