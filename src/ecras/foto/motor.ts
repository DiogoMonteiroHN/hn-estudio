// A conversa com o motor da Foto (src-tauri/src/foto). O motor faz uma coisa de cada vez e a ordem conta: os pedidos entram
// todos na mesma fila, aqui, porque do lado do Rust a ordem de chegada não é certa.
import { invoke } from "@tauri-apps/api/core";
import type { Aviso, DadosDoTrabalho, Passo, Resposta, Trabalho } from "./tipos";

export class ErroDaFoto extends Error {
  codigo: string;
  detalhe: string;
  constructor(codigo: string, detalhe: string) {
    super(detalhe || codigo);
    this.codigo = codigo;
    this.detalhe = detalhe;
  }
}
export function paraErro(e: unknown): ErroDaFoto {
  if (e instanceof ErroDaFoto) return e;
  const o = e as { codigo?: unknown; detalhe?: unknown } | null;
  if (o && typeof o === "object" && typeof o.codigo === "string") return new ErroDaFoto(o.codigo, String(o.detalhe ?? ""));
  return new ErroDaFoto("outro", e instanceof Error ? e.message : String(e));
}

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

const pedir = <T>(pedido: Record<string, unknown>) => naFila(() => chamar<T>("foto_pedir", { pedido }));

export interface Imagem {
  largura: number;
  altura: number;
  pixeis: Uint8ClampedArray<ArrayBuffer>;
}
// ── A memória partilhada (só no Windows) ──
/** `undefined`: ainda não se pediu; `null`: não há. */
let partilhada: ArrayBuffer | null | undefined;
async function pedirMemoria(): Promise<ArrayBuffer | null> {
  const w = (window as { chrome?: { webview?: EventTarget } }).chrome?.webview;
  if (!w) return null;
  let prazo: ReturnType<typeof setTimeout> | undefined;
  let ouvir: ((e: Event) => void) | undefined;
  try {
    const veio = new Promise<ArrayBuffer | null>((r) => {
      ouvir = (e) => (e as Event & { additionalData?: { de?: string } }).additionalData?.de === "foto" && r((e as Event & { getBuffer(): ArrayBuffer }).getBuffer());
      w.addEventListener("sharedbufferreceived", ouvir);
      prazo = setTimeout(() => r(null), 6000);
    });
    return (await invoke<boolean>("foto_partilhar")) ? await veio : null;
  } catch {
    return null;
  } finally {
    clearTimeout(prazo);
    if (ouvir) w.removeEventListener("sharedbufferreceived", ouvir);
  }
}
/** Por onde vêm os píxeis: para os ensaios saberem o que mediram. */
export const viaDosPixeis = () => (partilhada ? "memória partilhada" : "mensagem");

const pixeis = (pedido: Record<string, unknown>) =>
  naFila(async (): Promise<Imagem> => {
    if (partilhada === undefined) partilhada = await pedirMemoria();
    const r = await chamar<ArrayBuffer | number[]>("foto_pixeis", { pedido: partilhada ? { ...pedido, partilha: true } : pedido });
    const b = r instanceof ArrayBuffer ? r : new Uint8Array(r).buffer;
    const v = new DataView(b);
    const [largura, altura] = [v.getUint32(0, true), v.getUint32(4, true)];
    // Só o cabeçalho: os píxeis estão na memória partilhada, e copiam-se já porque o pedaço seguinte escreve no mesmo sítio.
    if (partilhada && b.byteLength === 8 && largura * altura > 0) return { largura, altura, pixeis: new Uint8ClampedArray(partilhada.slice(0, largura * altura * (pedido.pedido === "seleccao" ? 1 : 4))) };
    return { largura, altura, pixeis: new Uint8ClampedArray(b, 8) };
  });

export interface Exportado {
  caminho: string;
  bytes: number;
  largura: number;
  altura: number;
  avisos: Aviso[];
}

export const motor = {
  novo: (p: { largura: number; altura: number; cor: string | null; nome: string; nomeDoFundo: string }) => pedir<Resposta>({ pedido: "novo", ...p }),
  abrir: (caminho: string, nomeDaCamada: string) => pedir<Resposta<{ avisos: Aviso[] }>>({ pedido: "abrir", caminho, nomeDaCamada }),
  estado: () => pedir<Resposta>({ pedido: "estado" }),
  /** `nomes`: como se chama, na língua do ecrã, o que nasce sem nome dado por nós. */
  fazer: (passos: Passo[], previa?: string, nomes?: Record<string, string>) => pedir<Resposta>({ pedido: "fazer", passos, previa, nomes }),
  colocar: (caminho: string, nome: string) => pedir<Resposta>({ pedido: "colocar", caminho, nome }),
  colocarBytes: (bytes: Uint8Array, extensao: string, nome: string) =>
    naFila(() => chamar<Resposta>("foto_colocar_bytes", { bytes: Array.from(bytes), extensao, pedido: { nome } })),
  desfazer: () => pedir<Resposta>({ pedido: "desfazer" }),
  /** «Aplicar»: a prévia passa a ser um gesto como os outros. */
  aceitar: (previa: string) => pedir<Resposta>({ pedido: "aceitar", previa }),
  largar: (previa: string) => pedir<Resposta>({ pedido: "largar", previa }),
  refazer: () => pedir<Resposta>({ pedido: "refazer" }),
  exportar: (p: { caminho: string; qualidade?: number; largura?: number; altura?: number; sobrepor?: boolean; abertura?: string; revisao?: number }) => pedir<Exportado>({ pedido: "exportar", ...p }),
  fontes: () => pedir<{ families: string[] }>({ pedido: "fontes" }),
  /** Os pesos que essa letra tem mesmo neste computador. */
  pesos: (familia: string) => pedir<{ pesos: number[] }>({ pedido: "fontes", familia }),
  /** `rapida`: um píxel por célula, para enquanto se arrasta. */
  tela: (x: number, y: number, l: number, a: number, f: number, rapida = false) => pixeis({ pedido: "tela", x, y, l, a, f, rapida }),
  miniatura: (camada: number, lado: number, mascara = false) => pixeis({ pedido: "miniatura", camada, lado, mascara }),
  /** Quatro vezes 256 contagens: vermelho, verde, azul e luminosidade. */
  histograma: () => pedir<number[][]>({ pedido: "histograma" }),
  consultar: <T>(id: string, params: Record<string, unknown> = {}) => pedir<T>({ pedido: "consultar", id, params }),
  /** Salta para um passo do histórico: 0 é o documento como se abriu. */
  irPara: (passo: number) => pedir<Resposta>({ pedido: "ir_para", passo }),
  seleccao: (f: number) => pixeis({ pedido: "seleccao", f }),
  criar: (titulo: string, dados: DadosDoTrabalho) => naFila(() => chamar<Trabalho>("foto_criar", { titulo, dados })),
  guardar: (caminho: string, dados: DadosDoTrabalho) => naFila(() => chamar<{ revisao: number }>("foto_guardar", { caminho, dados })),
  anotar: (caminho: string, dados: DadosDoTrabalho) => naFila(() => chamar<void>("foto_anotar", { caminho, dados })),
  trabalhos: () => chamar<Trabalho[]>("foto_trabalhos"),
  paraEntregar: (titulo: string, extensao: string) => chamar<string>("foto_para_entregar", { titulo, extensao }),
  /** Fora da fila, de propósito: é para quando o que está à frente não acaba. */
  parar: () => chamar<void>("foto_parar"),
};
