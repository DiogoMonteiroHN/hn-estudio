// Envato · Chamadas ao Rust (src-tauri/src/hub/envato.rs), que fala com o Hub. A autorização de cada pessoa nunca passa por aqui.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { testeGanchos } from "../corte/api";
import type { Musica } from "../corte/projecto";
import type { Contagem } from "../ritmo/api";
import type { Formato } from "./termos";

/** Ligada nos instaladores (`windows.yml`). Quem a vê decide-o o Hub, que tem o seu próprio interruptor. */
const ENVATO = import.meta.env.VITE_ENVATO === "1";
/** Esta versão traz a Envato? Também nos testes automáticos, que têm uma a fingir (`HN_TESTE_ENVATO`). */
export function useInterruptor(): boolean {
  const [sim, setSim] = useState(ENVATO);
  useEffect(() => {
    void testeGanchos().then((g) => g.envato && setSim(true));
  }, []);
  return sim;
}

export type Uso = "musica" | "efeito" | "voz" | "video" | "imagem";
export const eSom = (u: Uso) => u === "musica" || u === "efeito" || u === "voz";

/** O que correu mal, com o estado que o ecrã deve mostrar. */
export interface Falha {
  codigo: "por_ligar" | "caducada" | "sem_creditos" | "impedido" | "sem_resposta" | "talvez_feito" | "sem_rede" | "sem_sessao" | null;
  mensagem: string;
}
export const falhaDe = (e: unknown): Falha =>
  typeof e === "object" && e !== null && "mensagem" in e
    ? { codigo: (e as Falha).codigo ?? null, mensagem: String((e as Falha).mensagem) }
    : { codigo: null, mensagem: e instanceof Error ? e.message : String(e) };

export interface EstadoDaEnvato {
  pode: boolean;
  disponivel: boolean;
  ligada: boolean;
}
export interface ItemDaEnvato {
  id: string;
  nome: string;
  autor: string | null;
  duracao_s: number | null;
  pagina: string | null;
  previa: string | null;
  miniatura: string | null;
  bpm: number | null;
  /** Porque não se pode usar com esta conta; `null` = pode-se. */
  impedido: string | null;
}
export interface FicheiroDaEnvato {
  url: string;
  nome: string;
  licenca: string | null;
  /** `null` = a Envato não disse. */
  creditos: number | null;
  certificado: string | null;
  feito_com_ia: boolean;
}
export interface Guardado {
  caminho: string;
  nome: string;
  duracao_ms: number;
  /** Falso num ZIP: ficou na pasta, por abrir. */
  serve: boolean;
  certificado: string | null;
  previa: string | null;
  aviso: string | null;
}
export interface Custo {
  creditos: number | null;
  restam: number | null;
}
export interface Amostra {
  caminho: string;
  musica: Musica | null;
  contagem: Contagem | null;
}

export const envatoEstado = () => invoke<EstadoDaEnvato>("hub_envato_estado");
export const envatoLigar = () => invoke<void>("hub_envato_ligar");
export const envatoDesligar = () => invoke<boolean>("hub_envato_desligar");
export const envatoProcurar = (texto: string, tipo: Uso) => invoke<ItemDaEnvato[]>("hub_envato_procurar", { texto, tipo });
export const envatoVer = (pagina: string) => invoke<void>("hub_envato_ver", { pagina });
/** Um item de cada vez, quando a pessoa carrega: a Envato proíbe descargas em massa. */
export const envatoAmostra = (url: string, uso: Uso) => invoke<Amostra>("hub_envato_amostra", { url, uso });
export const envatoCusto = (tipo: Uso, texto: string, formato: Formato) => invoke<Custo>("hub_envato_custo", { tipo, texto, formato });
/** Gastam: chamar só depois de a pessoa confirmar, com um `pedido` novo por confirmação. */
export const envatoLicenciar = (pedido: string, item: string, projecto: string, peca: string | null) =>
  invoke<FicheiroDaEnvato>("hub_envato_licenciar", { pedido, confirmado: true, item, projecto, peca });
/** `maximo`: o preço que a pessoa viu; se entretanto subiu, a Envato não gera nem cobra. */
export const envatoGerar = (pedido: string, tipo: Uso, texto: string, peca: string | null, formato: Formato, maximo: number | null) =>
  invoke<FicheiroDaEnvato | { a_fazer: true }>("hub_envato_gerar", { pedido, confirmado: true, tipo, texto, peca, formato, maximo });
/** Não gasta: pergunta como está uma geração que ficou a fazer-se. */
export const envatoAcompanhar = (pedido: string) => invoke<FicheiroDaEnvato | { a_fazer: true }>("hub_envato_acompanhar", { pedido });
/** Descarrega o que já se pagou; pode repetir-se. */
export const envatoGuardar = (ficheiro: FicheiroDaEnvato, uso: Uso) => invoke<Guardado>("hub_envato_guardar", { ficheiro, uso });
