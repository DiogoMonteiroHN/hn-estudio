// «Para que é este vídeo»: o editor propõe, o Davi muda num toque. Manda no que a IA procura, corta e confere.
import { useEffect, useState } from "react";
import { corteSugerir } from "../corte/api";
import type { Objectivo, Projecto } from "../corte/projecto";
import type { NoMontar } from "../montar/contexto";
import { FICHAS } from "./fichas";
import { objectivoProposto } from "./objectivos";
import "./ia.css";

/** As pausas a sugerir dependem do objectivo: as que ainda ninguém decidiu fazem-se de novo. */
async function comObjectivo(p: Projecto, objectivo: Objectivo): Promise<Projecto> {
  const q = { ...p, objectivo };
  return p.corte.transcricoes.length === 0 ? q : { ...q, corte: { ...q.corte, sugestoes: await corteSugerir(q) } };
}

export function ObjectivoDoVideo({ projecto, edicao, alterar }: NoMontar) {
  const o = projecto.objectivo;
  const [texto, setTexto] = useState(o.texto);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => setTexto(o.texto), [o.texto]);

  // A proposta acompanha o título e o que a IA for vendo, até o Davi escolher ou haver montagem.
  const proposto = objectivoProposto(FICHAS, projecto)?.codigo ?? null;
  useEffect(() => {
    if (!proposto) return;
    let vivo = true;
    void comObjectivo(projecto, { codigo: proposto, texto: "", por: "ia" })
      .then((q) => {
        if (!vivo) return;
        alterar((p) => {
          if (objectivoProposto(FICHAS, p)?.codigo !== proposto) return p;
          const igual = JSON.stringify(p.corte.sugestoes) === JSON.stringify(projecto.corte.sugestoes);
          return { ...p, objectivo: q.objectivo, corte: igual ? { ...p.corte, sugestoes: q.corte.sugestoes } : p.corte };
        });
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [proposto]); // eslint-disable-line react-hooks/exhaustive-deps

  const mudar = (novo: Objectivo) => {
    setErro(null);
    edicao.transformar("Mudar o objectivo", (p) => comObjectivo(p, novo)).catch((e) => setErro(`Não mudei o objectivo: ${String(e)}`));
  };
  const montado = projecto.ia.decisoes.some((d) => d.area === "corte" && d.estado === "feita" && !d.pedido);
  return (
    <section className="cartao ia-objectivo" aria-label="Para que é este vídeo">
      <h2>Para que é este vídeo</h2>
      <select className="campo" aria-label="Objectivo" value={o.codigo} onChange={(e) => mudar({ codigo: e.target.value, texto: "", por: "davi" })}>
        {o.codigo === "" && <option value="">Por definir</option>}
        {FICHAS.map((f) => <option key={f.codigo} value={f.codigo}>{f.nome}</option>)}
      </select>
      {o.codigo === "outro" && (
        <input
          className="campo"
          aria-label="Descreve o objectivo"
          maxLength={200}
          placeholder="Ex.: convite para a festa da equipa"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onBlur={() => texto.trim() !== o.texto && mudar({ ...o, texto: texto.trim(), por: "davi" })}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
      )}
      <span className="mut pequeno">
        {o.por === "ia" ? "Proposto pelo editor. Se não for isto, muda aqui." : o.codigo === "" ? "Diz à IA o que procurar, o que cortar e o que conferir." : ""}
        {o.por === "davi" && montado && !projecto.linha_do_tempo.editada_a_mao ? "O vídeo já montado fica como está. Para o refazer com este objectivo, carrega em «Montar outra vez»." : ""}
      </span>
      {erro && <p className="corte-erro" role="alert">{erro}</p>}
    </section>
  );
}
