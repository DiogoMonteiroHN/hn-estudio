// Imagem · A imagem profissional no visor: uma tela por cima do vídeo, desenhada pelo motor (motor.ts) com as tabelas que o
// Rust faz. Só aparece nos planos que a usam; nos outros o visor é o de sempre (vídeo e filtro da cor simples).
import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { eNeutra } from "../corte/corDoClip";
import { usePreviaDaCor, type VistaDaCor } from "../corte/corNoVisor";
import { clipsDeVideo } from "../corte/edicao";
import type { AjusteDeCor, Clip, ImagemDoClip, Projecto } from "../corte/projecto";
import { imagemDoClip, mudaAlgumaCoisa } from "./doClip";
import { temLuz } from "./valoresDaLuz";
import { lerFolha, lerQuadros, type QuadrosDoClip } from "./lerEfeitos";
import { lerTabelas, MotorDoVisor, type Folha, type Quadro, type Tabelas } from "./motor";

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

// ── O que se pede ao Rust ──
// Guarda-se pelo conteúdo do pedido: voltar atrás, ou passar de plano, não pede outra vez.
const GUARDADAS = 48;
class Pedidos<T> {
  private readonly prontos = new Map<string, T>();
  private readonly aCaminho = new Set<string>();
  ver = (chave: string) => this.prontos.get(chave);
  pedir(chave: string, buscar: () => Promise<T>, pronta: () => void, falhou: (e: string) => void) {
    // Dois de cada vez: a arrastar, os do meio saltam-se. Quando um acaba, o visor volta a pedir o que lhe falta.
    if (this.prontos.has(chave) || this.aCaminho.has(chave) || this.aCaminho.size >= 2) return;
    this.aCaminho.add(chave);
    buscar()
      .then((x) => {
        this.prontos.set(chave, x);
        if (this.prontos.size > GUARDADAS) this.prontos.delete(this.prontos.keys().next().value!);
      })
      .catch((e) => falhou(String(e)))
      .finally(() => {
        this.aCaminho.delete(chave);
        pronta();
      });
  }
}
const tabelas = new Pedidos<Tabelas>();
const quadros = new Pedidos<QuadrosDoClip>();
const folhas = new Pedidos<Folha>();

interface PedidoDoClip {
  clip: Clip;
  cor: AjusteDeCor | null;
  imagem: ImagemDoClip | null;
  isolar: boolean;
  chaveDaCor: string;
  /** Vazia sem efeitos nem luz. */
  chaveDosEfeitos: string;
}

/** O projecto só com o que os efeitos precisam: as transcrições e as legendas pesam e não contam. */
const leve = (p: Projecto, i: ImagemDoClip): Projecto => ({
  ...p,
  corte: { transcricoes: [], sugestoes: [] },
  legendas: { ...p.legendas, blocos: [], textos: [] },
  ia: { planos: [], decisoes: [] },
  imagem: { clips: [i], transicoes: p.imagem.transicoes ?? [] },
});

const chaveDaFolha = (folha: string, largura: number) => `${largura}|${folha}`;

function pedir(p: Projecto, x: PedidoDoClip, pronta: () => void, falhou: (e: string) => void) {
  tabelas.pedir(x.chaveDaCor, () => invoke<ArrayBuffer>("imagem_tabelas", { cor: x.cor, imagem: x.imagem, isolar: x.isolar }).then(lerTabelas), pronta, falhou);
  if (!x.chaveDosEfeitos || !x.imagem) return;
  const largura = p.destino.largura;
  const i = x.imagem;
  quadros.pedir(x.chaveDosEfeitos, () => invoke<ArrayBuffer>("imagem_quadros", { projecto: leve(p, i), clipId: x.clip.id }).then(lerQuadros), pronta, falhou);
  for (const f of quadros.ver(x.chaveDosEfeitos)?.folhas ?? []) {
    folhas.pedir(chaveDaFolha(f, largura), () => invoke<ArrayBuffer>("imagem_folha", { chave: f, largura }).then(lerFolha), pronta, falhou);
  }
}

interface DoVisor {
  /** Há planos com imagem profissional: a tela existe (escondida nos outros), para não se atrasar no corte. */
  ha: boolean;
  /** As tabelas do plano à vista; com elas, a tela faz a cor toda e o visor não põe o filtro da cor simples. */
  tabelas: Tabelas | null;
  efeitos: QuadrosDoClip | null;
  /** Onde o plano à vista começa, na linha do tempo. */
  inicio_ms: number;
  falhou: (e: string) => void;
  erro: string | null;
}

/** O que o plano à vista tem de imagem profissional. Pede já o dos outros planos, para o corte não esperar. */
export function useImagemNoVisor(projecto: Projecto, clipId: string | undefined): DoVisor {
  const p = useSyncExternalStore(ouvir, () => previa);
  const sempre = useSyncExternalStore(ouvir, () => querem > 0);
  const corAMexer = usePreviaDaCor();
  const [, refrescar] = useReducer((n: number) => n + 1, 0);
  const [erro, falhou] = useState<string | null>(null);
  const ultimas = useRef<{ clip: string; tabelas?: Tabelas; efeitos?: QuadrosDoClip } | null>(null);
  const { linha_do_tempo, imagem: daPeca, destino, ritmo, brutos } = projecto;

  const pedidos = useMemo(() => {
    const musica = linha_do_tempo.faixas.find((f) => f.musica)?.musica;
    const batidas = [musica?.caminho, musica?.inicio_no_ficheiro_ms, ritmo?.ficheiro, ritmo?.batidas_ms];
    return clipsDeVideo(projecto).flatMap((clip): PedidoDoClip[] => {
      const aMexer = p?.clip_id === clip.id ? p : null;
      const imagem = aMexer?.imagem ?? imagemDoClip(projecto, clip.id);
      const isolar = Boolean(aMexer?.isolar);
      if (!mudaAlgumaCoisa(imagem) && !isolar && !(sempre && clip.id === clipId)) return [];
      const c = corAMexer?.clip_id === clip.id ? corAMexer.cor : (clip.cor ?? null);
      const cor = eNeutra(c) ? null : c;
      const media = brutos.find((b) => b.id === clip.bruto_id)?.media;
      return [{
        clip, cor, imagem, isolar,
        chaveDaCor: JSON.stringify([cor, imagem && [imagem.rodas, imagem.curvas, imagem.uma_cor, imagem.nitidez, imagem.cantos, imagem.grao], isolar]),
        chaveDosEfeitos: imagem && (imagem.camadas.some((x) => x.ligada) || temLuz(imagem))
          ? JSON.stringify([imagem.camadas, imagem.seguir, imagem.luz, { ...clip, cor: null }, media?.largura, media?.altura, destino.largura, destino.altura, destino.fps, batidas])
          : "",
      }];
    });
  }, [p, corAMexer, sempre, clipId, linha_do_tempo, daPeca, destino, ritmo, brutos]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sem lista de dependências nas folhas: só se sabe quais são quando chegam os quadros.
  useEffect(() => {
    if (!erro) pedidos.forEach((x) => pedir(projecto, x, refrescar, falhou));
  });

  const agora = pedidos.find((x) => x.clip.id === clipId);
  const usa = Boolean(agora) && !erro;
  // A arrastar, o último que houve deste plano serve até chegar o novo.
  if (ultimas.current?.clip !== clipId) ultimas.current = clipId ? { clip: clipId } : null;
  const t = agora && tabelas.ver(agora.chaveDaCor);
  const q = agora?.chaveDosEfeitos ? quadros.ver(agora.chaveDosEfeitos) : undefined;
  if (ultimas.current && t) ultimas.current.tabelas = t;
  if (ultimas.current && q) ultimas.current.efeitos = q;
  return {
    ha: !erro && pedidos.length > 0,
    tabelas: (usa && (t ?? ultimas.current?.tabelas)) || null,
    efeitos: (usa && agora?.chaveDosEfeitos && (q ?? ultimas.current?.efeitos)) || null,
    inicio_ms: agora?.clip.posicao_ms ?? 0,
    falhou,
    erro,
  };
}

/** Quem quer ver a imagem já tratada (os gráficos da cor): recebe a tela logo depois de desenhada. */
const aVer = new Set<(tela: HTMLCanvasElement) => void>();
let naTela: HTMLCanvasElement | null = null;
export function ouvirImagem(f: (tela: HTMLCanvasElement) => void): () => void {
  aVer.add(f);
  if (naTela) f(naTela); // com o vídeo parado não vinha mais nenhuma
  return () => void aVer.delete(f);
}

/** O que se desenhou por último: diz onde está cada efeito, para o arrastar no vídeo e para escolher a unha. */
let desenhado: Quadro | null = null;
export const quadroNaTela = () => desenhado;

// A cor da unha sem a luz e com ela, enquanto o separador Luz estiver aberto (`verniz.ts` diz se mudou).
export interface MedidaDaUnha {
  antes: number[];
  depois: number[];
}
let medida: MedidaDaUnha | null = null;
let aMedir = 0;
const MEDIR_A_TOCAR_MS = 500;
const porMedida = (m: MedidaDaUnha | null) => {
  if (JSON.stringify(m) === JSON.stringify(medida)) return;
  medida = m;
  ouvintes.forEach((f) => f());
};
export function useMedidaDaUnha(): MedidaDaUnha | null {
  useEffect(() => {
    aMedir++;
    return () => {
      aMedir--;
      if (aMedir === 0) medida = null;
    };
  }, []);
  return useSyncExternalStore(ouvir, () => medida);
}

/** Até onde se vê a imagem sem cor, a contar da esquerda. */
const CORTE: Record<VistaDaCor, number> = { depois: 0, metade: 0.5, antes: 1 };

/** Abaixo disto a tela passa a metade do tamanho: mais vale fluida do que a tremer. */
const LENTO_MS = 45;

export function TelaDaImagem({ imagem, t, fps, vista, destino }: { imagem: DoVisor; t: number; fps: number; vista: VistaDaCor; destino: [number, number] }) {
  const lugar = useRef<HTMLDivElement>(null);
  /** Quantas vezes a placa gráfica se foi abaixo: recomeça-se com uma tela nova, até três vezes. */
  const [perdidas, setPerdidas] = useState(0);
  const estado = useRef({ tabelas: imagem.tabelas, efeitos: imagem.efeitos, n: 0, noClip: 0, corte: 0 });
  const n = Math.floor((t * fps) / 1000 + 0.01);
  // Os clips começam no fotograma mais próximo do instante deles, como em `imagens_por_clip` na exportação.
  estado.current = { tabelas: imagem.tabelas, efeitos: imagem.efeitos, n, noClip: n - Math.round((imagem.inicio_ms * fps) / 1000), corte: CORTE[vista] };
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
    let desenhada: { chave: string; tabelas: Tabelas; quadro: Quadro | null } | null = null;
    let antes = 0;
    let medido = 0;
    let lentos = 0;
    const ciclo = (agora: number) => {
      pedido = requestAnimationFrame(ciclo);
      const { tabelas: tab, efeitos, n, noClip, corte } = estado.current;
      if (!tab) {
        sitio.dataset.pronta = "nao";
        desenhada = null;
        desenhado = null;
        return;
      }
      const video = sitio.parentElement?.querySelector<HTMLVideoElement>("video.activo");
      if (!video || video.readyState < 2 || video.seeking) return;
      const quadro = efeitos?.quadros[Math.max(0, Math.min(efeitos.quadros.length - 1, noClip))] ?? null;
      let postas = 0;
      for (const f of efeitos?.folhas ?? []) {
        const folha = folhas.ver(chaveDaFolha(f, l));
        if (folha) postas++;
        if (folha) m.porFolha(f, folha);
      }
      const chave = `${video.currentSrc}|${video.currentTime}|${n}|${corte}|${tela.width}|${postas}|${aMedir > 0}`;
      if (desenhada?.chave === chave && desenhada.tabelas === tab && desenhada.quadro === quadro) return;
      desenhada = { chave, tabelas: tab, quadro };
      desenhado = quadro;
      if (!video.paused && tela.width === l) {
        lentos = agora - antes > LENTO_MS && agora - antes < 1000 ? lentos + 1 : Math.max(0, lentos - 1);
        if (lentos > 20) [tela.width, tela.height] = [Math.round(l / 2), Math.round(a / 2)];
      }
      antes = agora;
      m.porTabelas(tab);
      m.desenhar(video, [video.videoWidth, video.videoHeight], [l, a], n, corte, quadro);
      if (aMedir > 0 && (video.paused || agora - medido > MEDIR_A_TOCAR_MS)) {
        medido = agora;
        porMedida(quadro?.luz ? m.medirNaUnha([l, a], quadro) : null);
      }
      sitio.dataset.pronta = "sim";
      naTela = tela;
      aVer.forEach((f) => f(tela));
    };
    pedido = requestAnimationFrame(ciclo);
    return () => {
      cancelAnimationFrame(pedido);
      naTela = null;
      desenhado = null;
      tela.removeEventListener("webglcontextlost", perdeu);
      m.largar();
    };
  }, [l, a, falhou, perdidas]);

  return <div ref={lugar} className="visor-imagem" data-pronta="nao" aria-hidden="true" />;
}
