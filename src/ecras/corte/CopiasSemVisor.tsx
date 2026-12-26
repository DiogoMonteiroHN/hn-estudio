import { useEffect } from "react";
import { useCopias } from "./copias";
import type { Projecto } from "./projecto";
import { juntarCopias } from "./visorEventos";

/** Com outra coisa no lugar do visor (comparar versões, a capa), as cópias leves continuam a fazer-se e a chegar a quem as mostra. */
export function CopiasSemVisor({ projecto }: { projecto: Projecto }) {
  const { porBruto } = useCopias(projecto, null);
  useEffect(() => juntarCopias(Object.fromEntries(Object.entries(porBruto).flatMap(([id, c]) => (c.tipo === "pronta" ? [[id, c.url]] : [])))), [porBruto]);
  return null;
}
