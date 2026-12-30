// As letras deste computador. A lista só muda quando se instala ou tira uma: lê-se uma vez por cada vez que se abre a Página.
import { useEffect, useState } from "react";
import { motor } from "./motor";
import type { Letra } from "./tipos";

let lidas: Promise<Letra[]> | null = null;
export function useLetras(): Letra[] {
  const [v, setV] = useState<Letra[]>([]);
  useEffect(() => {
    let vivo = true;
    lidas ??= motor.letras().then((r) => r.letras);
    lidas.then((l) => vivo && setV(l), () => { lidas = null; }); // falhou: tenta-se outra vez da próxima
    return () => { vivo = false; };
  }, []);
  return v;
}
