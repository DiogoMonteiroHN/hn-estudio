// O que o módulo Modelos sabe fazer com um documento, seja da Foto ou do Vetor. Há um motor por ferramenta e um documento
// aberto em cada um: `naMesa` faz um trabalho inteiro de cada vez (abrir, mudar, gravar), sem outro pelo meio.
import { invoke } from "@tauri-apps/api/core";
import { paraErro } from "../../motores/erro";
import type { Passo } from "../foto/tipos";
import type { Folha } from "./medir";
import { mesaDaFoto } from "./mesaDaFoto";
import { mesaDoVetor } from "./mesaDoVetor";
import type { Aberto, Ferramenta, ParteDoModelo, TrabalhoDoConjunto } from "./tipos";

export interface Imagem { largura: number; altura: number; pixeis: Uint8ClampedArray<ArrayBuffer> }
export interface Mesa {
  abrir: (caminho: string) => Promise<Aberto>;
  /** Uma folha nova, montada pelos passos de um modelo do programa. */
  fabricar: (folha: Folha, passos: Passo[]) => Promise<Aberto>;
  estado: () => Promise<Aberto>;
  mudarTexto: (id: number, texto: string) => Promise<Aberto>;
  mudarCor: (id: number, cor: string) => Promise<Aberto>;
  /** `nova`: a imagem que ficou no lugar da outra é outra camada. */
  trocarImagem: (id: number, caminho: string) => Promise<Aberto & { nova: number }>;
  passarPara: (partes: ParteDoModelo[], para: Folha) => Promise<Aberto>;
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
      relogio = setTimeout(() => void invoke("modelos_largar").catch(() => undefined), PARADO);
    }
  });
  vez = r.catch(() => undefined);
  return r;
}

export const gravar = (ferramenta: Ferramenta, caminho: string | null, titulo: string, dados: unknown) =>
  invoke<TrabalhoDoConjunto>("modelos_gravar", { ferramenta, caminho, titulo, dados }).catch((e) => { throw paraErro(e); });

const chamar = (comando: string, args: Record<string, unknown>) => invoke<void>(comando, args).catch((e) => { throw paraErro(e); });
/** Uma cópia de cada trabalho antes de se mudarem todos, para os pôr tal como estavam se algum falhar. */
export const copias = {
  guardar: (ferramenta: Ferramenta, caminhos: string[]) => chamar("modelos_copias_guardar", { ferramenta, caminhos }),
  /** Só o que se escreveu, e só se ninguém lá mexeu depois. */
  repor: (ferramenta: Ferramenta, escritos: { caminho: string; mexido_ms: number }[]) => chamar("modelos_copias_repor", { ferramenta, escritos }),
  /** Dá a mudança por feita. */
  largar: (ferramenta: Ferramenta) => chamar("modelos_copias_largar", { ferramenta }),
};

export function paraDataUrl(i: Imagem, tipo = "image/jpeg"): string {
  const c = Object.assign(document.createElement("canvas"), { width: i.largura, height: i.altura });
  c.getContext("2d")!.putImageData(new ImageData(i.pixeis, i.largura, i.altura), 0, 0);
  return c.toDataURL(tipo, 0.85);
}
