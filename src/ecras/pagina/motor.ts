// A conversa com o motor da Página (src-tauri/src/pagina). Um pedido de cada vez, pela ordem em que se fazem, como no Vetor.
import { invoke } from "@tauri-apps/api/core";
import { paraErro } from "../../motores/erro";
import { abrirResposta, type Exportado } from "../vetor/motor";
import type { Aviso, DadosDoTrabalho, EmEspera, Evento, Letra, Quadro, Trabalho, Verificacao, Vista } from "./tipos";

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
/** No Windows, a memória por onde passam as telas (src-tauri/src/pagina/partilha.rs). Sem ela, vêm na resposta. */
const memoriaPartilhada = () =>
  (memoria ??= new Promise((ok) => {
    const w = (window as { chrome?: { webview?: WebView2 } }).chrome?.webview;
    let espera: ReturnType<typeof setTimeout> | undefined;
    // A Foto e o Vetor recebem a memória deles pelo mesmo aviso: só serve a que diz ser da Página.
    const ouvir = (e: AvisoDaMemoria) => { if (e.additionalData?.de === "pagina") { largar(); ok(e.getBuffer()); } };
    const largar = () => { clearTimeout(espera); w?.removeEventListener("sharedbufferreceived", ouvir); };
    const sem = (porque: unknown) => { largar(); if (window.__hnTeste) window.__hnTeste.paginaSemMemoria = String(porque); ok(null); };
    if (!w?.addEventListener) return sem("não é o WebView2");
    espera = setTimeout(() => sem("a página não a recebeu em 6 segundos"), 6000);
    w.addEventListener("sharedbufferreceived", ouvir);
    invoke("pagina_partilhar").catch(sem);
  }));

const pedir = <T>(pedido: string, p: Record<string, unknown> = {}) =>
  naFila(async () => {
    const m = await memoriaPartilhada();
    return abrirResposta<T>(await chamar("pagina_pedir", { pedido: { ...p, pedido }, partilhada: m !== null }), m);
  });

export interface Novo { largura: number; altura: number; paginas: number; frente: boolean; margens: number; colunas: number; intervalo: number; sangria: number }
type Aberto = Quadro<{ avisos: Aviso[] }>;
/** A letra com que se começa: a da marca, a partir palavras em português. */
const LETRA = { fontFamily: "Montserrat", fontStyle: "Regular", size: 10, language: "Portuguese" };

export const motor = {
  novo: ({ margens: m, sangria: s, ...p }: Novo, titulo: string, vista: Vista) => pedir<Quadro>("novo", { ...p, titulo, margens: [m, m, m, m], sangria: [s, s, s, s], letra: LETRA, vista }),
  /** Um trabalho nosso abre logo; um do InDesign fica à espera de `aceitar` ou `recusar`. */
  abrir: (caminho: string, vista: Vista, origem?: string | null) => pedir<Aberto | EmEspera>("abrir", { caminho, vista, origem }),
  aceitar: (vista: Vista) => pedir<Quadro>("aceitar", { vista }),
  recusar: () => pedir<unknown>("recusar"),
  estado: <T>() => pedir<T>("estado"),
  ler: <T>(id: string, p?: unknown) => pedir<T>("ler", { id, p }),
  letras: () => pedir<{ letras: Letra[] }>("letras"),
  quadro: (vista: Vista, tudo = false) => pedir<Quadro>("quadro", { vista, tudo }),
  ponteiro: (eventos: Evento[], vista: Vista) => pedir<Quadro>("ponteiro", { eventos, vista }),
  tecla: (tecla: string, m: string, so = false) => pedir<Quadro<{ apanhada: boolean }>>("tecla", { tecla, m, so }),
  texto: (texto: string) => pedir<Quadro>("texto", { texto }),
  ferramenta: (id: string) => pedir<Quadro>("ferramenta", { id }),
  fazer: <T = unknown>(id: string, p?: unknown) => pedir<Quadro<T>>("fazer", { id, p }),
  colocar: (caminho: string, params?: Record<string, unknown>) => pedir<Aberto>("colocar", { caminho, params }),
  verificar: () => pedir<Verificacao>("verificar"),
  /** `aceites`: as chaves dos problemas que alguém leu e aceitou. `sobrepor`: os ficheiros por cima dos quais disse que sim. */
  exportar: (p: { caminho: string; opcoes?: Record<string, unknown>; aceites?: string[]; sobrepor?: string[] }) => pedir<Exportado>("exportar", p),
  miniatura: (folha: number, lado: number) => pedir<{ largura: number; altura: number }>("miniatura", { folha, lado }),
  colocarBytes: (bytes: Uint8Array, extensao: string, vista: Vista) =>
    naFila(async () => abrirResposta<Aberto>(await chamar("pagina_bytes", { bytes: Array.from(bytes), extensao, pedido: { pedido: "colocar", vista } }))),
  criar: (titulo: string, dados: DadosDoTrabalho) => naFila(() => chamar<Trabalho>("pagina_criar", { titulo, dados })),
  guardar: (caminho: string, dados: DadosDoTrabalho) => naFila(() => chamar<{ revisao: number }>("pagina_guardar", { caminho, dados })),
  trabalhos: () => chamar<Trabalho[]>("pagina_trabalhos"),
  /** Fora da fila, de propósito: é para quando o que está à frente não acaba. */
  parar: () => chamar<void>("pagina_parar"),
};
