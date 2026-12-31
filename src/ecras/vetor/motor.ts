// A conversa com o motor do Vetor (src-tauri/src/vetor). O motor faz uma coisa de cada vez e a ordem conta: os pedidos
// entram todos na mesma fila, aqui, porque do lado do Rust a ordem de chegada não é certa.
import { invoke } from "@tauri-apps/api/core";
import { paraErro } from "../../motores/erro";
import type { Aviso, DadosDoTrabalho, Evento, Quadro, Trabalho, Vista } from "./tipos";

const chamar = async <T>(comando: string, args?: Record<string, unknown>): Promise<T> => {
  try {
    return await invoke<T>(comando, args);
  } catch (e) {
    throw paraErro(e);
  }
};

let fila: Promise<unknown> = Promise.resolve();
function naFila<T>(f: () => Promise<T>): Promise<T> {
  const r = fila.then(f);
  fila = r.catch(() => undefined);
  return r;
}

interface AvisoDaMemoria { getBuffer(): ArrayBuffer; additionalData?: { de?: string } }
interface WebView2 { addEventListener(t: "sharedbufferreceived", f: (e: AvisoDaMemoria) => void): void; removeEventListener(t: "sharedbufferreceived", f: (e: AvisoDaMemoria) => void): void }
let memoria: Promise<ArrayBuffer | null> | null = null;
/** No Windows, a memória por onde passam as telas (src-tauri/src/vetor/partilha.rs). Pede-se uma vez; sem ela, vêm na resposta. */
export const memoriaPartilhada = () =>
  (memoria ??= new Promise((ok) => {
    const w = (window as { chrome?: { webview?: WebView2 } }).chrome?.webview;
    let espera: ReturnType<typeof setTimeout> | undefined;
    // A Foto recebe a memória dela pelo mesmo aviso: só serve a que diz ser do Vetor.
    const ouvir = (e: AvisoDaMemoria) => { if (e.additionalData?.de === "vetor") { largar(); ok(e.getBuffer()); } };
    const largar = () => { clearTimeout(espera); w?.removeEventListener("sharedbufferreceived", ouvir); };
    const sem = (porque: unknown) => { largar(); if (window.__hnTeste) window.__hnTeste.vetorSemMemoria = String(porque); ok(null); };
    if (!w?.addEventListener) return sem("não é o WebView2");
    espera = setTimeout(() => sem("a página não a recebeu em 6 segundos"), 6000);
    w.addEventListener("sharedbufferreceived", ouvir);
    invoke("vetor_partilhar").catch(sem);
  }));

/** Quatro bytes com o tamanho do JSON, o JSON, e a tela em RGBA, se não veio pela memória partilhada. */
export function abrirResposta<T>(r: ArrayBuffer | number[], partilhada: ArrayBuffer | null = null): T & { pixeis: Uint8ClampedArray<ArrayBuffer> } {
  const b = r instanceof ArrayBuffer ? r : new Uint8Array(r).buffer;
  const n = new DataView(b).getUint32(0, true);
  const v = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))) as T & { partilhada?: [number, number] };
  if (partilhada && v.partilhada) return { ...v, pixeis: new Uint8ClampedArray(partilhada, ...v.partilhada) };
  return { ...v, pixeis: new Uint8ClampedArray(b, 4 + n) };
}

const pedir = <T>(pedido: string, p: Record<string, unknown> = {}) =>
  naFila(async () => {
    const m = await memoriaPartilhada();
    return abrirResposta<T>(await chamar("vetor_pedir", { pedido: { ...p, pedido }, partilhada: m !== null }), m);
  });

export interface Exportado { caminhos: string[]; bytes: number; avisos: Aviso[] }
type Aberto = Quadro<{ avisos: Aviso[] }>;

export const motor = {
  novo: (p: { largura: number; altura: number; vista: Vista }) => pedir<Quadro>("novo", p),
  abrir: (caminho: string, vista: Vista, p: { senha?: string; paginas?: string; origem?: string | null } = {}) => pedir<Aberto>("abrir", { caminho, vista, ...p }),
  estado: <T>() => pedir<T>("estado"),
  /** As partes que se vêem, e em cada texto se ficaram linhas fora da caixa. */
  partes: () => pedir<{ partes: { texto?: string; naoCabe?: boolean }[] }>("partes"),
  ler: <T>(id: string, p?: unknown) => pedir<T>("ler", { id, p }),
  quadro: (vista: Vista, tudo = false) => pedir<Quadro>("quadro", { vista, tudo }),
  ponteiro: (eventos: Evento[], vista: Vista) => pedir<Quadro>("ponteiro", { eventos, vista }),
  tecla: (tecla: string, m: string, so = false) => pedir<Quadro<{ apanhada: boolean }>>("tecla", { tecla, m, so }),
  texto: (texto: string) => pedir<Quadro>("texto", { texto }),
  letras: (cortar: boolean) => pedir<Quadro<{ texto: string | null }>>("letras", { cortar }),
  tique: (dt: number) => pedir<Quadro>("tique", { dt }),
  ferramenta: (id: string) => pedir<Quadro>("ferramenta", { id }),
  opcao: (p: unknown) => pedir<Quadro>("opcao", { p }),
  fazer: <T = unknown>(id: string, p?: unknown) => pedir<Quadro<T>>("fazer", { id, p }),
  colocar: (caminho: string) => pedir<Aberto>("colocar", { caminho }),
  /** `sobrepor`: os ficheiros, um a um, por cima dos quais a pessoa disse que sim. */
  exportar: (p: { caminho: string; opcoes?: Record<string, unknown>; sobrepor?: string[] }) => pedir<Exportado>("exportar", p),
  miniatura: (lado: number) => pedir<{ largura: number; altura: number }>("miniatura", { lado }),
  bytes: (pedido: "abrir" | "colocar", bytes: Uint8Array, extensao: string, vista: Vista) =>
    naFila(async () => abrirResposta<Aberto>(await chamar("vetor_bytes", { bytes: Array.from(bytes), extensao, pedido: { pedido, vista } }))),
  criar: (titulo: string, dados: DadosDoTrabalho) => naFila(() => chamar<Trabalho>("vetor_criar", { titulo, dados })),
  guardar: (caminho: string, dados: DadosDoTrabalho) => naFila(() => chamar<{ revisao: number }>("vetor_guardar", { caminho, dados })),
  anotar: (caminho: string, dados: DadosDoTrabalho) => naFila(() => chamar<void>("vetor_anotar", { caminho, dados })),
  trabalhos: () => chamar<Trabalho[]>("vetor_trabalhos"),
  /** Fora da fila, de propósito: é para quando o que está à frente não acaba. */
  parar: () => chamar<void>("vetor_parar"),
};
