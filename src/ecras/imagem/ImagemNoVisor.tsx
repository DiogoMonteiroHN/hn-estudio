// Imagem · A imagem profissional no visor: uma tela por cima do vídeo, desenhada pelo motor (motor.ts) com as tabelas que o
// Rust faz. Só aparece nos planos que a usam; nos outros o visor é o de sempre (vídeo e filtro da cor simples).
import { useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Mascaras } from "../camadas/motor";
import { eNeutra } from "../corte/corDoClip";
import { usePreviaDaCor, type VistaDaCor } from "../corte/corNoVisor";
import { imagemDoPlano } from "../camaras/camaras";
import { clipsDeVideo } from "../corte/edicao";
import type { Acabamento, AjusteDeCor, Clip, Estabilizacao, ImagemDoClip, Projecto } from "../corte/projecto";
import { useCopiasProntas } from "../corte/visorEventos";
import { doTempo } from "./tempos";
import { parteVista, recorteDe, sobraDe } from "./medidas";
import { fimNoBruto, FOLGA_DO_INSTANTE_MS, numeroDaImagem, type Tempo } from "../corte/visorTempo";
import { comAcabamento, estaFirme, imagemDoClip, mudaAlgumaCoisa, temMovimento } from "./doClip";
import { chaveDoTrecho, mascaras, type Trecho } from "../camadas/mascaras";
import { temCamadas } from "../camadas/valores";
import { temLuz } from "./valoresDaLuz";
import { acertarAoVisto } from "./firme";
import { lerFolha, lerQuadros, type QuadrosDoClip } from "./lerEfeitos";
import { lerTabelas, MotorDoVisor, type Folha, type Janela, type Plano, type Quadro, type Tabelas } from "./motor";
import { Sombra } from "./sombra";

// ── Enquanto se arrasta ──
// A mudança vai directa ao visor sem mexer no projecto, que só muda ao largar. `isolar` mostra o que «mudar só uma cor»
// apanha: é uma ajuda ao Davi, nunca sai no vídeo.
interface Previa {
  clip_id: string;
  imagem: ImagemDoClip;
  isolar?: boolean;
}
let previa: Previa | null = null;
/** O acabamento do vídeo todo, enquanto se arrasta. */
let previaDoAcabamento: Acabamento | null = null;
const ouvintes = new Set<() => void>();
export function porPreviaDaImagem(p: Previa | null) {
  previa = p;
  ouvintes.forEach((f) => f());
}
export function porPreviaDoAcabamento(a: Acabamento | null) {
  previaDoAcabamento = a;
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
const SEM_JANELAS: Janela[] = [];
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
const janelas = new Pedidos<Janela[]>();

/** Muda quando se acaba de analisar um plano: o que se pediu antes, sem as máscaras, já não serve. */
let versao = 0;
const versaoDasCamadas = () => versao;
export function camadasFeitas() {
  versao++;
  ouvintes.forEach((f) => f());
}

interface PedidoDoClip {
  clip: Clip;
  cor: AjusteDeCor | null;
  imagem: ImagemDoClip | null;
  isolar: boolean;
  chaveDaCor: string;
  /** Vazia sem efeitos nem luz. */
  chaveDosEfeitos: string;
}

/** O que decide a janela de cada transição (`janelas`, em `transicoes.rs`); as transcrições e as legendas não contam. */
const paraAsJanelas = (p: Projecto): Projecto => ({
  ...p,
  corte: { transcricoes: doTempo(p).transcricoes, sugestoes: [] },
  legendas: { ...p.legendas, blocos: [], textos: [] },
  ia: { planos: p.ia?.planos ?? [], decisoes: [] },
  imagem: { clips: doTempo(p).clips, transicoes: p.imagem.transicoes },
});

/** O projecto só com o que os efeitos precisam: as transcrições e as legendas pesam e não contam. */
const leve = (p: Projecto, i: ImagemDoClip): Projecto => ({
  ...p,
  corte: { transcricoes: doTempo(p).transcricoes, sugestoes: [] },
  legendas: { ...p.legendas, blocos: [], textos: [] },
  ia: { planos: i.movimento ? (p.ia?.planos ?? []) : doTempo(p).planos, decisoes: [] },
  imagem: { clips: [i, ...doTempo(p, i.clip_id).clips], transicoes: p.imagem.transicoes ?? [] },
});

/** Diz qual é o caminho sem o escrever todo: são centenas de pontos por plano, e isto faz-se a cada mudança. */
const resumo = (e: Estabilizacao) => [e.forca, e.bruto_id, e.tremor, e.pontos.length, e.pontos[0], e.pontos[e.pontos.length - 1]];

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

/** Um dos dois planos de uma transição, com o que é preciso para o desenhar. */
interface Lado {
  clip: Clip;
  /** Onde acaba no bruto: com a velocidade mudada não é na saída. */
  fim_ms: number;
  tabelas: Tabelas | null;
  efeitos: QuadrosDoClip | null;
  camadas: Trecho | null;
  centro: [number, number] | null;
}
export interface PassagemNoVisor {
  janela: Janela;
  sai: Lado;
  entra: Lado;
}

interface DoVisor {
  /** Há planos com imagem profissional: a tela existe (escondida nos outros), para não se atrasar no corte. */
  ha: boolean;
  /** As tabelas do plano à vista; com elas, a tela faz a cor toda e o visor não põe o filtro da cor simples. */
  tabelas: Tabelas | null;
  efeitos: QuadrosDoClip | null;
  /** O trecho analisado do plano à vista, se estiver separado em camadas. */
  camadas: Trecho | null;
  /** O centro do recorte do plano à vista, se o tem, e o mesmo para um vídeo simples (`object-position`). */
  centro: [number, number] | null;
  sitio: string | undefined;
  /** Onde o plano à vista começa, na linha do tempo. */
  inicio_ms: number;
  /** O plano à vista não tem nada a desenhar a não ser a passagem: fora dela vê-se o vídeo, sem gastar nada. */
  so_passagem: boolean;
  passagens: PassagemNoVisor[];
  falhou: (e: string) => void;
  erro: string | null;
}

/** O que o plano à vista tem de imagem profissional. Pede já o dos outros planos, para o corte não esperar. */
export function useImagemNoVisor(projecto: Projecto, clipId: string | undefined, tempos: Record<string, Tempo> | null): DoVisor {
  const p = useSyncExternalStore(ouvir, () => previa);
  const acabamento = useSyncExternalStore(ouvir, () => previaDoAcabamento) ?? projecto.imagem.acabamento;
  const sempre = useSyncExternalStore(ouvir, () => querem > 0);
  const dasCamadas = useSyncExternalStore(ouvir, versaoDasCamadas);
  const corAMexer = usePreviaDaCor();
  const [, refrescar] = useReducer((n: number) => n + 1, 0);
  const [erro, falhou] = useState<string | null>(null);
  const ultimas = useRef<{ clip: string; tabelas?: Tabelas; efeitos?: QuadrosDoClip } | null>(null);
  const { linha_do_tempo, imagem: daPeca, destino, ritmo, brutos } = projecto;

  const comTransicoes = (daPeca.transicoes ?? []).length > 0;
  const planosVistos = projecto.ia?.planos;
  const chaveDasJanelas = useMemo(
    () => (comTransicoes ? JSON.stringify([daPeca.transicoes, clipsDeVideo(projecto).map((c) => ({ ...c, cor: null })), destino.fps, projecto.gravacoes, brutos.map((b) => [b.id, b.media.duracao_ms]), (planosVistos ?? []).map((v) => [v.bruto_id, v.inicio_ms, v.fim_ms]), tempos]) : ""),
    [comTransicoes, tempos, daPeca, linha_do_tempo, destino, brutos, planosVistos], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => {
    if (chaveDasJanelas && !erro) janelas.pedir(chaveDasJanelas, () => invoke<Janela[]>("imagem_janelas", { projecto: paraAsJanelas(projecto) }), refrescar, falhou);
  });
  const doProjecto = (chaveDasJanelas && janelas.ver(chaveDasJanelas)) || SEM_JANELAS;

  const pedidos = useMemo(() => {
    const musica = linha_do_tempo.faixas.find((f) => f.musica)?.musica;
    const batidas = [musica?.caminho, musica?.inicio_no_ficheiro_ms, ritmo?.ficheiro, ritmo?.batidas_ms];
    return clipsDeVideo(projecto).flatMap((clip): PedidoDoClip[] => {
      const aMexer = p?.clip_id === clip.id ? p : null;
      const imagem = comAcabamento(aMexer?.imagem ?? imagemDoClip(projecto, clip.id), clip.id, acabamento);
      const isolar = Boolean(aMexer?.isolar);
      const visto = imagemDoPlano(projecto, clip);
      // O que a IA viu limita o movimento da câmara (`realizar.rs`).
      const vistos = temMovimento(imagem) && (planosVistos ?? []).filter((v) => v.bruto_id === visto.bruto_id && v.inicio_ms < visto.saida_ms && v.fim_ms > visto.entrada_ms).map((v) => [v.inicio_ms, v.fim_ms, v.foco]);
      const passa = doProjecto.some((j) => j.clip_id === clip.id || j.sai_id === clip.id);
      if (!mudaAlgumaCoisa(imagem) && !isolar && !passa && !(sempre && clip.id === clipId)) return [];
      const c = corAMexer?.clip_id === clip.id ? corAMexer.cor : (clip.cor ?? null);
      const cor = eNeutra(c) ? null : c;
      const media = brutos.find((b) => b.id === visto.bruto_id)?.media;
      return [{
        clip, cor, imagem, isolar,
        chaveDaCor: JSON.stringify([cor, imagem && [imagem.rodas, imagem.curvas, imagem.uma_cor, imagem.nitidez, imagem.cantos, imagem.grao, imagem.halo, imagem.profundidade], isolar]),
        chaveDosEfeitos: imagem && (imagem.camadas.some((x) => x.ligada) || temLuz(imagem) || temMovimento(imagem) || temCamadas(imagem) || estaFirme(imagem) || (imagem.cena ?? 0) > 0)
          ? JSON.stringify([imagem.camadas, imagem.seguir, imagem.luz, imagem.movimento, imagem.recorte, vistos, estaFirme(imagem) && resumo(imagem.estabilizar!), imagem.separacao, versaoDasCamadas(), { ...clip, cor: null }, media?.largura, media?.altura, destino.largura, destino.altura, destino.fps, batidas, passa && chaveDasJanelas, tempos?.[clip.id], ...((imagem.cena ?? 0) > 0 ? [imagem.cena, imagem.produto] : [])])
          : "",
      }];
    });
  }, [tempos, p, acabamento, corAMexer, sempre, clipId, dasCamadas, doProjecto, chaveDasJanelas, linha_do_tempo, daPeca, destino, ritmo, brutos]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const trechoDe = (x: PedidoDoClip): Trecho | null => {
    const s = temCamadas(x.imagem) ? x.imagem!.separacao! : null;
    const bruto = s && s.bruto_id === imagemDoPlano(projecto, x.clip).bruto_id ? brutos.find((b) => b.id === s.bruto_id) : undefined;
    return s && bruto ? { bruto, de_ms: s.de_ms, ate_ms: s.ate_ms } : null;
  };
  const daVista = (c: Clip) => (p?.clip_id === c.id ? p.imagem : imagemDoClip(projecto, c.id));
  const centroDe = (c: Clip) => recorteDe(daVista(c), c)?.centro ?? null;
  const naVista = clipsDeVideo(projecto).find((c) => c.id === clipId);
  const centro = naVista ? centroDe(naVista) : null;
  return {
    centro,
    sitio: centro ? sobraDe(parteVista(projecto, naVista!, daVista(naVista!))).map((x) => `${(x * 100).toFixed(3)}%`).join(" ") : undefined,
    ha: !erro && pedidos.length > 0,
    tabelas: (usa && (t ?? ultimas.current?.tabelas)) || null,
    efeitos: (usa && agora?.chaveDosEfeitos && (q ?? ultimas.current?.efeitos)) || null,
    camadas: usa && agora ? trechoDe(agora) : null,
    inicio_ms: agora?.clip.posicao_ms ?? 0,
    so_passagem: Boolean(agora && !agora.cor && !agora.isolar && !sempre && !mudaAlgumaCoisa(agora.imagem)),
    passagens: erro ? [] : doProjecto.flatMap((janela) => {
      const [sai, entra] = [janela.sai_id, janela.clip_id].map((id) => pedidos.find((x) => x.clip.id === id));
      const lado = (x: PedidoDoClip): Lado => ({ clip: imagemDoPlano(projecto, x.clip), fim_ms: fimNoBruto({ ...imagemDoPlano(projecto, x.clip), tempo: tempos?.[x.clip.id] }), tabelas: tabelas.ver(x.chaveDaCor) ?? null, efeitos: (x.chaveDosEfeitos && quadros.ver(x.chaveDosEfeitos)) || null, camadas: trechoDe(x), centro: centroDe(imagemDoPlano(projecto, x.clip)) });
      return sai && entra ? [{ janela, sai: lado(sai), entra: lado(entra) }] : [];
    }),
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

/** Com quanta antecedência se vão buscar os planos de uma transição. */
const PREPARAR_MS = 1500;

/** Abaixo disto a tela passa a metade do tamanho: mais vale fluida do que a tremer. */
const LENTO_MS = 60;

/** O instante do último fotograma que cada vídeo mostrou: a tocar, `currentTime` já pode ir no seguinte. */
const mostrados = new WeakMap<HTMLVideoElement, number>();
function instanteMostrado(v: HTMLVideoElement): number {
  if (!mostrados.has(v) && v.requestVideoFrameCallback) {
    mostrados.set(v, NaN);
    const outro = (_: number, m: VideoFrameCallbackMetadata) => {
      mostrados.set(v, m.mediaTime * 1000);
      v.requestVideoFrameCallback(outro);
    };
    v.requestVideoFrameCallback(outro);
  }
  const m = mostrados.get(v);
  return m === undefined || Number.isNaN(m) ? v.currentTime * 1000 : m;
}

export function TelaDaImagem({ imagem, t, fps, vista, destino }: { imagem: DoVisor; t: number; fps: number; vista: VistaDaCor; destino: [number, number] }) {
  const lugar = useRef<HTMLDivElement>(null);
  const urls = useCopiasProntas();
  /** Quantas vezes a placa gráfica se foi abaixo: recomeça-se com uma tela nova, até três vezes. */
  const [perdidas, setPerdidas] = useState(0);
  const estado = useRef({ tabelas: imagem.tabelas, efeitos: imagem.efeitos, camadas: imagem.camadas, centro: imagem.centro, n: 0, noClip: 0, corte: 0, t: 0, fpsAgora: fps, soPassagem: imagem.so_passagem, passagens: imagem.passagens, urls });
  const n = numeroDaImagem(t, fps);
  // Os clips começam no fotograma mais próximo do instante deles, como em `imagens_por_clip` na exportação.
  estado.current = { tabelas: imagem.tabelas, efeitos: imagem.efeitos, camadas: imagem.camadas, centro: imagem.centro, n, noClip: n - Math.round((imagem.inicio_ms * fps) / 1000), corte: CORTE[vista], t, fpsAgora: fps, soPassagem: imagem.so_passagem, passagens: imagem.passagens, urls };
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
    let desenhada: { chave: string; tabelas: Tabelas; quadro: Quadro | null; mascara: Mascaras | null; outra: Mascaras | null } | null = null;
    let antes = 0;
    let medido = 0;
    /** Sem placa gráfica desenha-se mais pequeno enquanto toca (1, 2 ou 4 vezes); parado, vê-se sempre inteiro. */
    let encolhe = 1;
    let lento = 0;
    let tocava = false;
    const sombras = [new Sombra(), new Sombra()] as const;
    const porFolhas = (e: QuadrosDoClip | null) =>
      (e?.folhas ?? []).filter((f) => {
        const folha = folhas.ver(chaveDaFolha(f, l));
        if (folha) m.porFolha(f, folha);
        return folha;
      }).length;
    const quadroDe = (e: QuadrosDoClip | null, noClip: number, v: HTMLVideoElement): Quadro | null => {
      const k = e ? Math.max(0, Math.min(e.quadros.length - 1, noClip + e.antes)) : 0;
      const q = e?.quadros[k] ?? null;
      return q && !v.paused && e!.estavel.length > 0 ? acertarAoVisto(q, e!.estavel, e!.corrigido[k], instanteMostrado(v)) : q;
    };
    /** A máscara do fotograma que o vídeo mostra: a tocar, pode ir uma imagem atrás do relógio. */
    const ultimas = new Map<string, Mascaras>();
    const mascaraDe = (q: Quadro | null, trecho: Trecho | null, v: HTMLVideoElement): Mascaras | null => {
      const z = q?.separacao;
      if (!z || !trecho) return null;
      const noVideo = v.currentTime * 1000;
      const certa = mascaras.ver(trecho, Math.abs(noVideo - z.ms) < 250 ? noVideo : z.ms);
      const chave = chaveDoTrecho(trecho);
      if (certa) ultimas.set(chave, certa);
      // Enquanto a certa não chega, serve a última deste plano: melhor um bordo atrasado do que o fundo a piscar.
      return certa ?? (v.paused ? null : (ultimas.get(chave) ?? null));
    };
    // Passar um fotograma inteiro do vídeo ao desenho é o que mais custa sem placa (medido: 13 ms contra 3 já reduzido).
    const reduzidas = [0, 1].map(() => document.createElement("canvas").getContext("2d", { alpha: false }));
    const fonteDe = (v: HTMLVideoElement, qual: 0 | 1): TexImageSource => {
      const k = Math.max(tela.width / v.videoWidth, tela.height / v.videoHeight);
      const x = reduzidas[qual];
      if (v.paused || encolhe === 1 || k > 0.75 || !x) return v;
      const [w, h] = [v.videoWidth, v.videoHeight].map((z) => Math.ceil(z * k));
      if (x.canvas.width !== w || x.canvas.height !== h) [x.canvas.width, x.canvas.height] = [w, h];
      x.drawImage(v, 0, 0, w, h);
      return x.canvas;
    };
    const ciclo = (agora: number) => {
      pedido = requestAnimationFrame(ciclo);
      const { tabelas: tab, efeitos, camadas, centro, n, noClip, corte, t, fpsAgora, soPassagem, passagens, urls } = estado.current;
      if (!tab) {
        sitio.dataset.pronta = "nao";
        desenhada = null;
        desenhado = null;
        return;
      }
      const video = sitio.parentElement?.querySelector<HTMLVideoElement>("video.activo");
      // As sombras preparam-se antes de fazerem falta: a primeira é o plano que entra, a segunda o que sai.
      const x = passagens.find((x) => t >= x.janela.inicio_ms - PREPARAR_MS && n < x.janela.fim);
      const dentro = x && n >= x.janela.inicio ? x : undefined;
      const corteMs = x?.entra.clip.posicao_ms ?? 0;
      if (x) {
        const [entra, sai] = [x.entra.clip, x.sai.clip];
        const aTocar = Boolean(video && !video.paused);
        // Parado, a imagem que sai no vídeo (a mesma regra do leitor); a tocar, manda o relógio.
        const [agoraMs, folga] = aTocar ? [t, 0] : [(n * 1000) / fpsAgora, FOLGA_DO_INSTANTE_MS];
        const entrou = aTocar ? t >= corteMs : n >= x.janela.corte;
        const desde = Math.max(agoraMs, x.janela.inicio_ms) - corteMs;
        if (urls[entra.bruto_id] && !entrou) sombras[0].ir(urls[entra.bruto_id], entra.entrada_ms + desde * entra.velocidade + folga, entra.velocidade, aTocar && Boolean(dentro));
        else sombras[0].video.pause();
        if (urls[sai.bruto_id]) sombras[1].ir(urls[sai.bruto_id], x.sai.fim_ms + (entrou ? agoraMs - corteMs : 0) * sai.velocidade + folga, sai.velocidade, aTocar && entrou);
      } else sombras.forEach((s) => s.video.paused || s.video.pause());
      if (soPassagem && !dentro) {
        sitio.dataset.pronta = "nao";
        desenhada = null;
        desenhado = null;
        return;
      }
      if (!video || video.readyState < 2 || video.seeking) return;
      const quadro = quadroDe(efeitos, noClip, video);
      const antesDoCorte = Boolean(dentro && n < dentro.janela.corte);
      const sombra = dentro && sombras[antesDoCorte ? 0 : 1];
      const outro = dentro && (antesDoCorte ? dentro.entra : dentro.sai);
      // Sem o outro plano à mão vê-se o corte seco, e desenha-se outra vez quando ele chegar.
      const pronta = sombra?.pronta && outro?.tabelas ? sombra : undefined;
      const postas = porFolhas(efeitos) + porFolhas(pronta ? outro!.efeitos : null);
      const mascara = mascaraDe(quadro, camadas, video);
      const doOutro = pronta ? quadroDe(outro!.efeitos, antesDoCorte ? n - dentro!.janela.corte : n - Math.round((outro!.clip.posicao_ms * fps) / 1000), pronta.video) : null;
      const outraMascara = pronta ? mascaraDe(doOutro, outro!.camadas, pronta.video) : null;
      sitio.dataset.camadas = !quadro?.separacao ? "nao" : mascara ? "sim" : "a-ler";
      const tamanho = [l, a].map((x) => Math.round(x / (video.paused ? 1 : encolhe)));
      if (tela.width !== tamanho[0]) [tela.width, tela.height] = tamanho;
      const chave = `${video.currentSrc}|${video.currentTime}|${n}|${corte}|${tela.width}|${postas}|${aMedir > 0}|${pronta?.video.currentTime}|${centro}|${pronta && outro!.centro}`;
      if (desenhada?.chave === chave && desenhada.tabelas === tab && desenhada.quadro === quadro && desenhada.mascara === mascara && desenhada.outra === outraMascara) return;
      desenhada = { chave, tabelas: tab, quadro, mascara, outra: outraMascara };
      desenhado = quadro;
      if (!video.paused && tocava) {
        const passou = agora - antes;
        lento = passou > LENTO_MS ? lento + Math.min(passou, 500) : Math.max(0, lento - 50);
        // Conta-se em tempo e não em imagens: a 3 por segundo, esperar por 20 lentas eram 7 segundos aos soluços.
        if (lento > 700 && encolhe < 4) [encolhe, lento] = [encolhe * 2, 0];
      }
      tocava = !video.paused;
      antes = agora;
      const este: Plano = { fonte: fonteDe(video, 0), medidas: [video.videoWidth, video.videoHeight], tabelas: tab, quadro, mascaras: mascara, centro };
      if (dentro && pronta && outro?.tabelas) {
        const v = pronta.video;
        const lado: Plano = { fonte: fonteDe(v, 1), medidas: [v.videoWidth, v.videoHeight], tabelas: outro.tabelas, quadro: doOutro, mascaras: outraMascara, centro: outro.centro };
        const [sai, entra] = antesDoCorte ? [este, lado] : [lado, este];
        m.desenharPassagem(sai, entra, dentro.janela, [l, a], n, corte);
        sitio.dataset.passagem = dentro.janela.codigo;
      } else {
        delete sitio.dataset.passagem;
        m.porTabelas(tab);
        m.desenhar(este.fonte, este.medidas, [l, a], n, corte, quadro, null, mascara, centro);
      }
      if (aMedir > 0 && !dentro && (video.paused || agora - medido > MEDIR_A_TOCAR_MS)) {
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
      sombras.forEach((s) => s.largar());
      m.largar();
    };
  }, [l, a, fps, falhou, perdidas]);

  return <div ref={lugar} className="visor-imagem" data-pronta="nao" aria-hidden="true" />;
}
