// Chamadas ao Rust da Envato pelo Hub (src-tauri/src/hub/envato.rs).
import { invoke } from "@tauri-apps/api/core";

/** Escondida até a Envato aceitar por escrito uma aplicação nossa. O Hub tem o seu próprio interruptor. */
export const ENVATO = import.meta.env.VITE_ENVATO === "1";

export interface EstadoDaEnvato {
  pode: boolean;
  disponivel: boolean;
  ligada: boolean;
}
export type TipoDeItem = "musica" | "efeito" | "video" | "imagem";
export type TipoAGerar = TipoDeItem | "voz";
export interface ItemDaEnvato {
  id: string;
  nome: string;
  autor: string | null;
  duracao_s: number | null;
  pagina: string | null;
}
export interface FicheiroDaEnvato {
  url: string;
  nome: string;
  licenca: string | null;
  /** `null` = a Envato não disse. */
  creditos: number | null;
  feito_com_ia: boolean;
}
export const envatoEstado = () => invoke<EstadoDaEnvato>("hub_envato_estado");
export const envatoLigar = () => invoke<void>("hub_envato_ligar");
export const envatoDesligar = () => invoke<boolean>("hub_envato_desligar");
export const envatoProcurar = (texto: string, tipo: TipoDeItem) => invoke<ItemDaEnvato[]>("hub_envato_procurar", { texto, tipo });
export const envatoVer = (pagina: string) => invoke<void>("hub_envato_ver", { pagina });
/** Gastam: chamar só depois de a pessoa confirmar, com um `pedido` novo por confirmação. */
export const envatoLicenciar = (pedido: string, item: string, projecto: string, peca: string | null) =>
  invoke<FicheiroDaEnvato>("hub_envato_licenciar", { pedido, confirmado: true, item, projecto, peca });
export const envatoGerar = (pedido: string, tipo: TipoAGerar, texto: string, peca: string | null) =>
  invoke<FicheiroDaEnvato>("hub_envato_gerar", { pedido, confirmado: true, tipo, texto, peca });
/** Descarrega o que já se pagou; pode repetir-se. */
export const envatoGuardar = (ficheiro: FicheiroDaEnvato) =>
  invoke<{ caminho: string; tipo: "musica" | "video" | null }>("hub_envato_guardar", { ficheiro });
