// O passo seguinte, já a contar com a IA se poder usar agora (quem o sabe é o Hub): sem ela não se manda montar com ela.
import type { Projecto } from "../corte/projecto";
import { useDisponivel } from "../ia/disponivel"; // olhos
import { aSeguir } from "./aSeguir";

export function useASeguir(projecto: Projecto) {
  const agora = aSeguir(projecto, useDisponivel()?.ia === null);
  /** `chave`: muda quando o passo é outro, não quando só desce o número do que falta. */
  return { ...agora, chave: agora.titulo.replace(/\d+ \S+/, "") };
}
