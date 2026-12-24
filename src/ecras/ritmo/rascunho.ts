// Ritmo · Uma régua que entra no «Desfazer»: o que se está a mexer vê-se logo; ao projecto só vai quando a mão pára, ou ao sair daqui.
// Senão cada milímetro era um passo, e o som voltava a fazer-se a cada um.
import { useEffect, useRef, useState } from "react";

/** Tratar o som leva segundos: só se pede quando a mão pára. */
const ESPERA_MS = 500;

/** `nome`: o que se está a mexer. Ao mudar de nome, o que estava por guardar guarda-se no de antes. */
export function useRascunho<N extends string, T>(nome: N, guardado: T, guardar: (nome: N, valor: T) => void) {
  const [rascunho, setRascunho] = useState<{ nome: N; valor: T } | null>(null);
  const porGuardar = useRef<{ nome: N; valor: T } | null>(null);
  const gravar = useRef(guardar);
  gravar.current = guardar;
  const despejar = useRef(() => {
    const x = porGuardar.current;
    porGuardar.current = null;
    if (x) gravar.current(x.nome, x.valor);
  });
  useEffect(() => {
    if (!rascunho) return;
    porGuardar.current = rascunho;
    const t = setTimeout(() => despejar.current(), ESPERA_MS);
    return () => clearTimeout(t);
  }, [rascunho]);
  // Mudou de nome ou desfez-se: vale o que está no projecto.
  const chave = JSON.stringify(guardado);
  useEffect(() => {
    if (!porGuardar.current) setRascunho(null);
  }, [chave]);
  useEffect(() => {
    const d = despejar.current;
    return () => {
      d();
      setRascunho(null);
    };
  }, [nome]);
  return { valor: rascunho?.nome === nome ? rascunho.valor : guardado, mudar: (valor: T) => setRascunho({ nome, valor }) };
}
