// Discreto, no topo do Montar: o que este computador está a fazer agora, ou se só espera pela IA. Sem nada, não ocupa espaço.
import { useEffect, useState } from "react";
import { quantoFalta } from "../inicio/hub";
import { computadorAFazer, type Trabalho } from "./api";

const DE_QUANTO_EM_QUANTO_MS = 1000;

const linha = (t: Trabalho) =>
  [
    t.de ? `${t.tipo} (${t.de})` : t.tipo,
    t.espera_da_ia ? "à espera da resposta" : !t.a_correr ? "na fila" : t.fraccao !== null ? `${Math.round(t.fraccao * 100)} %` : null,
    t.a_correr ? quantoFalta(t.segundos_restantes) : null,
    t.a_correr ? t.nota : null,
  ].filter(Boolean).join(" · ");

export function AFazer() {
  const [v, setV] = useState<Trabalho[]>([]);
  useEffect(() => {
    let vivo = true;
    const ver = () => void computadorAFazer().then((x) => vivo && setV(x ?? [])).catch(() => undefined);
    ver();
    const t = setInterval(ver, DE_QUANTO_EM_QUANTO_MS);
    return () => {
      vivo = false;
      clearInterval(t);
    };
  }, []);
  // Primeiro o que ocupa o computador; a IA só se mostra se não houver mais nada.
  const primeiro = v.find((t) => t.a_correr && !t.espera_da_ia) ?? v[0];
  if (!primeiro) return null;
  const mais = v.length - 1;
  const texto = [
    primeiro.espera_da_ia ? "À espera da IA" : primeiro.tipo,
    primeiro.a_correr && primeiro.fraccao !== null ? `${Math.round(primeiro.fraccao * 100)} %` : null,
    mais > 0 ? `e mais ${mais}` : null,
  ].filter(Boolean).join(" · ");
  return <div className="corte-estado" title={`Neste computador:\n${v.map(linha).join("\n")}`}><span className="ponto" />{texto}</div>;
}
