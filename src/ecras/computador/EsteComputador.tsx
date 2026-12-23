// «Este computador»: um ensaio de cerca de um minuto que diz se a placa gráfica está a ser usada e onde se vai o tempo.
import { useState } from "react";
import { Botao } from "../base/componentes";
import type { Bruto } from "../corte/projecto";
import { computadorEnsaiar, type Ensaio, type Linha } from "./api";

const numero = (x: number) => (x >= 10 ? Math.round(x).toString() : x.toFixed(1).replace(".", ","));
const medida = (l: Linha) => (l.por_segundo === null ? "não deu" : `${numero(l.por_segundo)} fotogramas/s`);

export function EsteComputador({ brutos }: { brutos: Bruto[] }) {
  const [ensaio, setEnsaio] = useState<Ensaio | null>(null);
  const [aEnsaiar, setAEnsaiar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const ensaiar = async () => {
    setErro(null);
    setCopiado(false);
    setAEnsaiar(true);
    try {
      setEnsaio(await computadorEnsaiar(brutos[0] ?? null));
    } catch (e) {
      setErro(String(e));
    }
    setAEnsaiar(false);
  };
  const copiar = (t: string) => navigator.clipboard.writeText(t).then(() => setCopiado(true)).catch(() => setErro("Não consegui copiar. Selecciona o texto e carrega em Ctrl+C."));
  return (
    <details className="corte-definicoes">
      <summary>Este computador</summary>
      <div className="corte-pilha-curta">
        <p className="mut">
          Vê se a placa gráfica está a ajudar e onde se vai o tempo. Leva cerca de um minuto{brutos.length > 0 ? ", com o primeiro bruto desta peça" : ""}.
        </p>
        <div className="corte-linha">
          <Botao disabled={aEnsaiar} onClick={() => void ensaiar()}>{aEnsaiar ? "A ensaiar…" : ensaio ? "Ensaiar outra vez" : "Ensaiar este computador"}</Botao>
          {ensaio && !aEnsaiar && <Botao onClick={() => void copiar(ensaio.texto)}>{copiado ? "Copiado" : "Copiar resultado"}</Botao>}
        </div>
        {erro && <p className="corte-erro" role="alert">{erro}</p>}
        {ensaio && (
          <>
            <p>
              <b>{ensaio.placas.length > 0 ? `${ensaio.placas.join(" e ")}.` : "Não encontrei nenhuma placa gráfica."}</b> Grava: {ensaio.grava}. Este vídeo é {ensaio.le}.
            </p>
            {ensaio.grupos.map((g) => (
              <div key={g.titulo} className="corte-pilha-curta">
                <span className="forte">{g.titulo}</span>
                <ul className="computador-linhas">
                  {g.linhas.map((l) => (
                    !l.nome ? <li key="frase">{l.nota}</li> : <li key={l.nome}>
                      {l.nome}: <b>{medida(l)}</b>
                      {l.nucleos !== null && <span className="mut"> · {numero(l.nucleos)} de {ensaio.nucleos} núcleos</span>}
                      {l.nota && <span className="mut"> · {l.nota}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <p className="mut">O resultado copiado não leva nomes de ficheiros nem dados teus.</p>
          </>
        )}
      </div>
    </details>
  );
}
