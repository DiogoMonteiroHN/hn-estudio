// O que a IA aprende com o Davi: a mesma mudança em três vídeos dá uma pergunta; em «O meu trabalho» vê-se a lista e esquece-se.
import { useEffect, useState } from "react";
import { Botao, Cartao } from "../base/componentes";
import type { Projecto } from "../corte/projecto";
import { iaAprender, iaAprendido, iaEsquecer, type Aprendido } from "./api";
import "./ia.css";

function Perguntas({ a, responder }: { a: Aprendido; responder: (chave: string, sim: boolean) => void }) {
  return (
    <>
      {a.perguntas.map((x) => (
        <div key={x.chave} className="ia-pergunta" role="group" aria-label={x.frase}>
          <span>{x.frase}</span>
          <div className="corte-linha">
            <Botao onClick={() => responder(x.chave, true)}>Sim, passa a ser assim</Botao>
            <Botao onClick={() => responder(x.chave, false)}>Não</Botao>
          </div>
        </div>
      ))}
    </>
  );
}

function useAprendido(ler: () => Promise<Aprendido>, quando: string) {
  const [a, setA] = useState<Aprendido | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const pedir = (x: Promise<Aprendido>) => x.then((r) => { setA(r); setErro(null); }).catch((e) => setErro(String(e)));
  useEffect(() => {
    let vivo = true;
    ler().then((r) => vivo && setA(r)).catch((e) => vivo && setErro(String(e)));
    return () => {
      vivo = false;
    };
  }, [quando]); // eslint-disable-line react-hooks/exhaustive-deps
  return { a, erro, pedir };
}

/** Em «As escolhas da IA»: repara no que o Davi mudou nesta peça e pergunta à terceira. */
export function AprenderComEsta({ projecto }: { projecto: Projecto }) {
  // Só as escolhas com que se aprende, e o que lhes aconteceu.
  const quando = JSON.stringify(
    projecto.ia.decisoes.filter((d) => d.habito).map((d) => [d.id, d.estado, projecto.corte.sugestoes.filter((s) => d.sugestao_ids.includes(s.id)).map((s) => s.estado)]),
  );
  const { a, erro, pedir } = useAprendido(() => iaAprendido(projecto), `${projecto.id} ${quando}`);
  return (
    <>
      {a && <Perguntas a={a} responder={(c, sim) => void pedir(iaAprender(c, sim))} />}
      {erro && <p className="corte-aviso" role="alert">{erro}</p>}
    </>
  );
}

/** Em «O meu trabalho»: o que já aprendeu, com «Esquecer». */
export function OQueAIaAprendeu() {
  const { a, erro, pedir } = useAprendido(() => iaAprendido(null), "");
  if (!erro && (!a || a.perguntas.length + a.regras.length === 0)) return null;
  return (
    <Cartao titulo="O que a IA aprendeu contigo">
      {a && <Perguntas a={a} responder={(c, sim) => void pedir(iaAprender(c, sim))} />}
      {a && a.regras.length > 0 && (
        <>
          <p className="mut sem-margem">Vale para as próximas montagens. Fica só neste computador.</p>
          <ul className="ia-planos">
            {a.regras.map((x) => (
              <li key={x.chave} className="ia-plano ia-linha">
                <span>{x.frase}</span>
                <span><Botao aria-label={`Esquecer: ${x.frase}`} onClick={() => void pedir(iaEsquecer(x.chave))}>Esquecer</Botao></span>
              </li>
            ))}
          </ul>
        </>
      )}
      {erro && <p className="corte-erro" role="alert">{erro}</p>}
    </Cartao>
  );
}
