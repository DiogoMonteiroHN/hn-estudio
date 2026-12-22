// O passo seguinte, já a contar com a chave da Anthropic: sem ela a IA não monta.
import { useEffect, useState } from "react";
import { chavesEstado } from "../corte/api";
import type { Projecto } from "../corte/projecto";
import { aSeguir } from "./aSeguir";

let ultima = false; // a última resposta, para o texto não saltar ao mudar de separador

export function useASeguir(projecto: Projecto) {
  const [temChave, setTemChave] = useState(ultima);
  const vistos = projecto.ia.planos.length;
  // A chave põe-se antes de ver os brutos: volta-se a perguntar quando passa a haver brutos vistos.
  useEffect(() => {
    let vivo = true;
    chavesEstado().then((c) => {
      ultima = c.anthropic;
      if (vivo) setTemChave(ultima);
    }).catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [projecto.id, vistos]);
  const agora = aSeguir(projecto, temChave);
  /** `chave`: muda quando o passo é outro, não quando só desce o número do que falta. */
  return { ...agora, chave: agora.titulo.replace(/\d+ \S+/, "") };
}
