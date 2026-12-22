// Pode-se usar a IA agora? Quem o sabe é o Hub (sessão, permissão, limite do dia). As chaves nunca estão neste computador.
import { useEffect, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";

export interface Disponivel {
  /** Porque é que a IA não se pode usar; `null` = pode. */
  ia: string | null;
  /** O mesmo para a transcrição do ElevenLabs. */
  ouvir: string | null;
}
export const iaDisponivel = () => invoke<Disponivel>("ia_disponivel");

let ultima: Disponivel | null = null;
let aPerguntar = false;
const ouvintes = new Set<() => void>();
export function perguntar() {
  if (aPerguntar) return;
  aPerguntar = true;
  void iaDisponivel()
    .then((d) => {
      if (JSON.stringify(d) === JSON.stringify(ultima)) return;
      ultima = d;
      ouvintes.forEach((f) => f());
    })
    .catch(() => undefined)
    .finally(() => {
      aPerguntar = false;
    });
}

/** `null` enquanto não se sabe. Volta a perguntar ao abrir o ecrã, ao voltar à janela e, enquanto não der, de 30 em 30 s. */
export function useDisponivel(): Disponivel | null {
  const d = useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => void ouvintes.delete(f);
    },
    () => ultima,
  );
  const falta = d === null || d.ia !== null || d.ouvir !== null;
  useEffect(() => {
    perguntar();
    window.addEventListener("focus", perguntar);
    const i = falta ? setInterval(perguntar, 30_000) : undefined;
    return () => {
      window.removeEventListener("focus", perguntar);
      clearInterval(i);
    };
  }, [falta]);
  return d;
}
