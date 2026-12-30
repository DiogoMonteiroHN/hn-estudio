import type { Limites, PecaDaFoto } from "../foto/tipos";
import type { Folha, Papel, Parte } from "./medir";

export type Ferramenta = "foto" | "vetor";
export type IdDaMedida = "story" | "post" | "quadrado" | "deitada";
/** O que se troca numa parte: as letras, a fotografia ou a cor. `outra` só se pode prender ou deixar mexer à mão. */
export type TipoDeParte = "texto" | "imagem" | "cor" | "outra";

/** Uma parte do modelo. `id` é o número da camada (ou do objecto), que se mantém ao gravar e ao copiar. */
export interface ParteDoModelo { id: number; nome: string; tipo: TipoDeParte; papel: Papel; muda: boolean; lugar?: LugarDaImagem; /** Um texto por baptizar: no Vetor o nome são as primeiras letras dele, e muda com elas. */ semNome?: boolean }
/** Onde assenta uma imagem que se trocou, e o que ficou a ver-se dela: enquanto isso não mudar, a moldura é esta. */
export interface LugarDaImagem { moldura: Limites; ficou: Limites }

/** O que está agora no documento aberto, visto como partes. */
export interface ParteVista {
  id: number;
  nome: string;
  tipo: TipoDeParte;
  /** O que se vê dela; `null` enche tudo (uma camada de cor). */
  limites: Limites | null;
  /** A camada de cima em que está, se está num grupo: é ela que anda e estica. */
  dentroDe: number | null;
  /** Já vem preso do documento. */
  preso: boolean;
  texto?: string;
  naoCabe?: boolean;
  cor?: string | null;
}
export interface Aberto extends Folha { partes: ParteVista[]; /** As letras do documento que não estão neste computador. */ letras: string[] }

/** A ficha de um modelo (`<nome>.json`, ao lado do documento). */
export interface Ficha extends Folha {
  nome: string;
  ferramenta: Ferramenta;
  marca: string | null;
  medidas: IdDaMedida[];
  partes: ParteDoModelo[];
  versao: number;
  /** ISO, de quando se guardou esta versão. */
  guardado_em: string;
  por?: string | null;
  miniatura: string | null;
  /** Uma versão nova de um que a equipa já tem: ao partilhar, toma o lugar dele. */
  equipa?: { id: string; ficheiro: string; /** O nome que tinha no Hub: diz se foi aqui que se mudou. */ nome?: string } | null;
}
export interface FicheiroDeModelo { caminho: string; mexido_ms: number; dados: Ficha | null }

/** O que o Hub diz de um modelo da equipa (src-tauri/src/hub/modelos.rs). */
export interface ModeloDaEquipa {
  id: string; marca: string; nome: string; uso: string | null; ficheiro: string; criado_em: string | null; por: string | null;
  modelo: FicheiroDeModelo | null;
}

/** Um cartão da lista. */
export interface Modelo {
  chave: string;
  de: "equipa" | "computador" | "programa";
  nome: string;
  marca: string | null;
  /** `null`: é da equipa e ainda não chegou a este computador. */
  ficha: Ficha | null;
  caminho: string | null;
  equipa: { id: string; ficheiro: string; por: string | null; em: string | null; uso: string | null } | null;
}

/** O que liga as medidas de uma mesma peça: vai na ficha do trabalho de cada uma (`dados.conjunto`). */
export interface Conjunto {
  id: string;
  titulo: string;
  ferramenta: Ferramenta;
  medida: IdDaMedida;
  marca: string | null;
  modelo: { nome: string; versao: number; caminho: string | null; equipa: { id: string; ficheiro: string } | null };
  partes: ParteDoModelo[];
  /** Como estava no modelo: é com isto que se compara para avisar. */
  antes: Folha & { partes: Parte[] };
}
export interface TrabalhoDoConjunto { caminho: string; mexido_ms: number; dados: { titulo: string; largura: number; altura: number; miniatura: string | null; origem: string | null; peca?: PecaDaFoto | null; conjunto?: Conjunto | null } | null }
