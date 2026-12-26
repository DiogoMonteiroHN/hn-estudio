// O aviso dos ficheiros que este computador não encontra, com o botão de dizer em que pasta estão. Encontrou-se tudo sozinho: não se diz nada.
import { useEffect, useState } from "react";
import { Botao } from "../base/componentes";
import type { Projecto } from "../corte/projecto";
import { DescarregarEmFalta } from "../inicio/BrutosNoHub"; // F3
import { oQueFalta } from "./faltas";
import { procurarNumaPasta, useLigados } from "./ligados";

export function FaltamVideos({ projecto, caminho, comHub = false }: { projecto: Projecto; caminho: string; comHub?: boolean }) {
  const { procura, naPasta, aProcurar, erro } = useLigados(projecto.id);
  const { frases, falta } = oQueFalta(projecto, procura, naPasta);
  const achou = frases.length === 0 && naPasta && naPasta.ligados > 0 ? naPasta : null;
  const [visto, setVisto] = useState(achou);
  useEffect(() => {
    if (!achou) return;
    const t = setTimeout(() => setVisto(achou), 6000);
    return () => clearTimeout(t);
  }, [achou]);

  if (achou) return achou === visto ? null : <p className="corte-ok" role="status">{achou.ligados === 1 ? "Encontrei-o." : `Encontrei os ${achou.ligados}.`}</p>;
  if (frases.length === 0) return erro ? <p className="corte-erro" role="alert">{erro}</p> : null;
  return (
    <div className="corte-aviso corte-pilha-curta" role="status">
      {frases.map((x) => <span key={x}>{x}</span>)}
      {erro && <span>Não consegui procurar: {erro}</span>}
      <div className="corte-linha">
        <Botao variante={falta ? "principal" : "secundario"} disabled={aProcurar} onClick={() => void procurarNumaPasta(projecto, caminho)}>
          {aProcurar ? "A procurar…" : "Procurar numa pasta"}
        </Botao>
        {comHub && <DescarregarEmFalta projecto={projecto} caminho={caminho} />}
      </div>
    </div>
  );
}
