// O que o Vetor lê do Hub: as marcas e os pedidos de placa. Só se lê; nada aqui escreve no Hub.
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { useMarcaDaPeca } from "../capa/marca";
import { useSessaoDoHub } from "../inicio/hub";

export interface MarcaNaLista { codigo: string; nome: string }
export interface PedidoDePlaca { id: string; titulo: string; parceiro: string | null; escalao: string | null; ano: number | null; prazo: string | null; feito: boolean }

/** Uma leitura do Hub: `null` enquanto se lê ou sem sessão. O erro diz-se, não passa por lista vazia. */
function useDoHub<T>(comando: string, quem: unknown): { lido: T | null; erro: string | null } {
  const [r, setR] = useState<{ lido: T | null; erro: string | null }>({ lido: null, erro: null });
  const entrou = !!quem;
  useEffect(() => {
    setR({ lido: null, erro: null });
    if (!entrou) return;
    let vivo = true;
    invoke<T>(comando).then((lido) => vivo && setR({ lido, erro: null }), (x) => vivo && setR({ lido: null, erro: String(x) }));
    return () => { vivo = false; };
  }, [comando, entrou]);
  return r;
}

const GUARDADA = "vetor.marca";
/** A marca com que se está a trabalhar: a última escolhida neste computador, senão a primeira da lista do Hub. */
export function useMarcas() {
  const { quem } = useSessaoDoHub();
  const { lido, erro } = useDoHub<MarcaNaLista[]>("hub_marcas", quem);
  const [escolhida, setEscolhida] = useState(() => localStorage.getItem(GUARDADA));
  const codigo = lido ? (lido.find((m) => m.codigo === escolhida) ?? lido[0])?.codigo ?? null : null;
  const marca = useMarcaDaPeca(codigo);
  return {
    quem, erro, codigo, marca,
    marcas: lido ?? [],
    escolher: (c: string) => { localStorage.setItem(GUARDADA, c); setEscolhida(c); },
  };
}
export type Marcas = ReturnType<typeof useMarcas>;
export const usePedidosDePlaca = (quem: unknown) => useDoHub<PedidoDePlaca[]>("hub_placas", quem);
