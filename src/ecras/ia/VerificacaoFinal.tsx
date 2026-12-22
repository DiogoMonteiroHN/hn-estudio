// Entregar · «Verificação final»: o que a IA viu e mediu, contra o vídeo como ficou. É só aviso: quem aprova é o Davi.
import { useMemo } from "react";
import type { NoSitio } from "../base/registo";
import { Cartao } from "../base/componentes";
import { duracao } from "../corte/api";
import type { Projecto } from "../corte/projecto";
import { verificacaoFinal } from "./conferirPlanos";
import { fichaDe } from "./fichas";
import "./ia.css";

export function VerificacaoFinal({ projecto }: NoSitio) {
  return projecto ? <Pontos projecto={projecto} /> : null;
}

function Pontos({ projecto }: { projecto: Projecto }) {
  const v = useMemo(() => verificacaoFinal(projecto, fichaDe(projecto.objectivo.codigo)).sort((a, b) => Number(a.ok) - Number(b.ok)), [projecto]);
  if (v.length === 0) return null;
  const rever = v.filter((x) => !x.ok).length;
  return (
    <Cartao titulo="Verificação final" contagem={rever === 1 ? "1 coisa a confirmar" : `${rever} coisas a confirmar`}>
      <ul className="ia-planos">
        {v.map((x, i) => (
          <li key={i} className="ia-plano ia-linha">
            <span className={`ia-ponto ${x.ok ? "ok" : ""}`}>
              <span className="so-leitor">{x.ok ? "Certo: " : "Confirma: "}</span>
              {x.texto}
            </span>
            {x.aos_ms !== undefined && <span className="mut pequeno ia-quando">aos {duracao(x.aos_ms)}</span>}
          </li>
        ))}
      </ul>
    </Cartao>
  );
}
