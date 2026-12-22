// Ritmo · No Entregar: guardar o estilo deste vídeo para o próximo.
import { useState } from "react";
import { Botao, Cartao } from "../base/componentes";
import type { NoSitio } from "../base/registo";
import { receitaGuardar } from "./api";

export function GuardarReceita({ projecto }: NoSitio) {
  const [nome, setNome] = useState("");
  const [nota, setNota] = useState<{ bem: boolean; texto: string } | null>(null);
  if (!projecto) return null;
  const guardar = async () => {
    try {
      const r = await receitaGuardar(projecto, nome);
      setNota({ bem: true, texto: `Guardada como «${r.nome}». Aparece em Montar, em «Estilo e música».` });
      setNome("");
    } catch (e) {
      setNota({ bem: false, texto: `Não ficou guardada: ${String(e)}.` });
    }
  };
  return (
    <Cartao rotulo="Guardar como receita">
      <details className="ritmo-recolhido">
      <summary>Guardar como receita</summary>
      <p className="mut">Fica com a música, quem manda nos cortes, as legendas, o som, a cor e os efeitos deste vídeo.</p>
      <div className="corte-linha">
        <input className="cresce" value={nome} onChange={(e) => setNome(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void guardar()} placeholder="Ex.: Passo a passo rosa" aria-label="Nome da receita" />
        <Botao onClick={() => void guardar()} disabled={!nome.trim()}>Guardar receita</Botao>
      </div>
      {nota && <p className={nota.bem ? "corte-ok" : "corte-erro"} role="status">{nota.texto}</p>}
      </details>
    </Cartao>
  );
}
