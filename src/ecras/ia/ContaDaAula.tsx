// Numa aula, a conta toda antes de começar: o que custa ouvir, ler, ver e montar, e se cabe no que resta de hoje.
import { useEffect, useState } from "react";
import { eLongo } from "../aula/aula";
import type { NoMontar } from "../montar/contexto";
import { iaCustoTotal, type CustoTotal } from "./api";
import { useDisponivel } from "./disponivel";
import { dolares } from "./planos";
import "./ia.css";

const PASSOS: [keyof CustoTotal, string][] = [["ouvir", "Ouvir"], ["ler", "Ler o que se diz"], ["ver", "Ver os vídeos"], ["montar", "Montar"]];

export function ContaDaAula({ projecto }: NoMontar) {
  const temIa = useDisponivel()?.ia === null;
  const comprido = eLongo(projecto) || projecto.brutos.reduce((s, b) => s + b.media.duracao_ms, 0) >= 10 * 60_000;
  const montada = projecto.ia.decisoes.some((d) => d.area === "corte");
  const [c, setC] = useState<CustoTotal | null>(null);
  const quando = [projecto.objectivo.codigo, projecto.brutos.length, projecto.ia.planos.length, ...projecto.corte.transcricoes.map((t) => (t.claude ? 2 : 1))].join();
  useEffect(() => {
    if (!temIa || !comprido || montada) return;
    let vivo = true;
    void iaCustoTotal(projecto).then((x) => vivo && setC(x)).catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [projecto.id, temIa, comprido, montada, quando]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!temIa || !comprido || montada || !c || c.total === 0) return null;
  const cabe = c.resta_hoje === null || c.total <= c.resta_hoje;
  return (
    <section className={`cartao corte-pilha ${cabe ? "" : "ia-por-conferir"}`} aria-label="Quanto custa esta aula">
      <h2>Quanto custa preparar tudo</h2>
      <ul className="ia-planos">
        {PASSOS.filter(([k]) => (c[k] ?? 0) > 0).map(([k, nome]) => (
          <li key={k} className="ia-plano ia-linha"><span>{nome}</span><span className="mut ia-quando">{dolares(c[k] ?? 0)}</span></li>
        ))}
        <li className="ia-plano ia-linha"><b>No total, cerca de</b><b className="ia-quando">{dolares(c.total)}</b></li>
      </ul>
      <p className={cabe ? "mut pequeno" : "pequeno"}>
        {c.resta_hoje === null ? "" : cabe ? `Hoje ainda há ${dolares(c.resta_hoje)} para todos. ` : `Hoje só restam ${dolares(c.resta_hoje)} para todos: não chega para tudo. Podes fazer uma parte hoje e o resto amanhã. `}
        É uma estimativa. Cada passo começa quando o pedes, e o que já estiver feito não se paga outra vez.
      </p>
    </section>
  );
}
