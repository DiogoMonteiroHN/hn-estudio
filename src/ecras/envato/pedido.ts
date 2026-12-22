// Envato · Para a IA que monta (frente «olhos»): propor um plano de ambiente entre duas partes.
//
//   const { ir } = useNavegacao(); const aVista = useEnvatoAVista();
//   if (aVista) pedirAmbiente({ modo: "gerar", tipo: "video", texto: "neve a cair num pinhal", depois_do_clip: clip.id }, ir);
//
// Só preenche o cartão «Ambiente» do separador Plano. Nunca procura, gasta nem põe nada no vídeo: isso é o Davi que carrega.
import { useSyncExternalStore } from "react";
import { nuncaSeGera, porqueNaoSeGera } from "./termos";

export interface PedidoDeAmbiente {
  modo: "procurar" | "gerar";
  tipo: "video" | "imagem";
  /** O que se quer ver. Em inglês encontra-se mais. */
  texto: string;
  /** O plano a seguir ao qual entra; sem ele, o do cursor. */
  depois_do_clip?: string | null;
  /** Porque se propõe, numa frase para o Davi. */
  porque?: string;
}

let pedido: PedidoDeAmbiente | null = null;
const ouvintes = new Set<() => void>();
const mudar = (p: PedidoDeAmbiente | null) => {
  pedido = p;
  ouvintes.forEach((f) => f());
};
/** Devolve porque não se pode pedir isto (unhas, resultado, produto, cor ou pessoas nunca se geram), ou `null` se abriu. */
export function pedirAmbiente(p: PedidoDeAmbiente, ir: (ecra: string) => void): string | null {
  const que = p.modo === "gerar" ? nuncaSeGera(p.tipo, p.texto) : null;
  if (que) return porqueNaoSeGera(que);
  mudar({ ...p, texto: p.texto.slice(0, p.modo === "gerar" ? 2000 : 200) });
  ir("montar/plano");
  return null;
}
export const esquecerPedido = () => mudar(null);
export const usePedidoDeAmbiente = () =>
  useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => void ouvintes.delete(f);
    },
    () => pedido,
  );
export { useEnvatoAVista } from "./ligacao";
