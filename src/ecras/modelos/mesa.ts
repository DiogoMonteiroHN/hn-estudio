// O que o módulo Modelos sabe fazer com um documento, seja da Foto ou do Vetor. Há um motor por ferramenta e um documento
// aberto em cada um: `naMesa` faz um trabalho inteiro de cada vez (abrir, mudar, gravar), sem outro pelo meio.
import { invoke } from "@tauri-apps/api/core";
import { paraErro } from "../../motores/erro";
import type { Passo } from "../foto/tipos";
import type { Folha } from "./medir";
import { mesaDaFoto } from "./mesaDaFoto";
import { mesaDoVetor } from "./mesaDoVetor";
import type { Aberto, Ferramenta, ParteDoModelo, TrabalhoDoConjunto, LugarDaImagem } from "./tipos";

export interface Imagem { largura: number; altura: number; pixeis: Uint8ClampedArray<ArrayBuffer> }
export interface Mesa {
  abrir: (caminho: string) => Promise<Aberto>;
  /** Uma folha nova, montada pelos passos de um modelo do programa. */
  fabricar: (folha: Folha, passos: Passo[]) => Promise<Aberto>;
  estado: () => Promise<Aberto>;
  mudarTexto: (id: number, texto: string) => Promise<Aberto>;
  mudarCor: (id: number, cor: string) => Promise<Aberto>;
  /** `nova`: a imagem que ficou no lugar da outra é outra camada. */
  trocarImagem: (id: number, caminho: string, lugar?: LugarDaImagem) => Promise<Aberto & { nova: number; lugar?: LugarDaImagem }>;
  /** Mostra uma parte escondida, para se mudar como as outras, e devolve como se volta a esconder. `null`: não existe aqui. */
  mostrar: (id: number) => Promise<((agora: number) => Promise<Aberto>) | null>;
  /** `modelo`: a folha do modelo, quando o que está aberto já é uma medida tirada dele. */
  passarPara: (partes: ParteDoModelo[], para: Folha, modelo?: Folha) => Promise<Aberto>;
  prender: (partes: ParteDoModelo[]) => Promise<Aberto>;
  /** `lado`: o maior, mais ou menos, em píxeis. */
  imagem: (lado: number) => Promise<Imagem>;
  exportar: (caminho: string, sobrepor: boolean) => Promise<void>;
}

const MESAS: Record<Ferramenta, Mesa> = { foto: mesaDaFoto, vetor: mesaDoVetor };

let vez: Promise<unknown> = Promise.resolve();
let relogio: ReturnType<typeof setTimeout> | null = null;
/** Parado há um minuto, o motor fecha-se: o seguinte abre-se sozinho quando fizer falta. */
const PARADO = 60_000;

export function naMesa<T>(ferramenta: Ferramenta, f: (m: Mesa) => Promise<T>): Promise<T> {
  const r = vez.then(async () => {
    if (relogio) clearTimeout(relogio);
    relogio = null;
    try {
      return await f(MESAS[ferramenta]);
    } catch (e) {
      throw paraErro(e);
    } finally {
      // Na mesma fila: quem voltar nesse instante espera que ele se feche, em vez de o apanhar a meio.
      relogio = setTimeout(() => { vez = vez.then(() => invoke("modelos_largar")).catch(() => undefined); }, PARADO);
    }
  });
  vez = r.catch(() => undefined);
  return r;
}

export const jaExistem = (caminhos: string[]) => invoke<string[]>("modelos_ja_existem", { caminhos }).catch((e) => { throw paraErro(e); });

export const gravar = (ferramenta: Ferramenta, titulo: string, dados: unknown) =>
  invoke<TrabalhoDoConjunto>("modelos_gravar", { ferramenta, titulo, dados }).catch((e) => { throw paraErro(e); });

/** Grava ao lado a versão nova do que está aberto: o trabalho só muda em `trocar`. `vez` junta as que se trocam ao mesmo tempo. */
export const preparar = (ferramenta: Ferramenta, vez: string, caminho: string, dados: unknown) =>
  invoke<void>("modelos_preparar", { ferramenta, vez, caminho, dados }).catch((e) => { throw paraErro(e); });
/** Põe todas no lugar, ou nenhuma. Lista vazia: deita fora o que se preparou. */
export const trocar = (ferramenta: Ferramenta, vez: string, trabalhos: TrabalhoDoConjunto[]) =>
  invoke<TrabalhoDoConjunto[]>("modelos_trocar", { ferramenta, vez, trabalhos }).catch((e) => { throw paraErro(e); });

export function paraDataUrl(i: Imagem, tipo = "image/jpeg"): string {
  const c = Object.assign(document.createElement("canvas"), { width: i.largura, height: i.altura });
  const x = c.getContext("2d")!;
  x.putImageData(new ImageData(i.pixeis, i.largura, i.altura), 0, 0);
  // O JPEG não tem transparência: sem isto, o que é transparente saía preto.
  x.globalCompositeOperation = "destination-over";
  x.fillStyle = "#ffffff";
  x.fillRect(0, 0, i.largura, i.altura);
  return c.toDataURL(tipo, 0.85);
}
