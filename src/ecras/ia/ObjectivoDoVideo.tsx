// «Para que é este vídeo»: o editor propõe, o Davi muda num toque. Manda no que a IA procura, corta e confere.
import { useEffect, useState } from "react";
import { corteSugerir } from "../corte/api";
import type { Objectivo, Projecto } from "../corte/projecto";
import type { NoMontar } from "../montar/contexto";
import { ouvirOQueFalta } from "../corte/PrimeiroCorte";
import { Botao } from "../base/componentes";
import { iaRelerCusto } from "./api";
import { useDisponivel } from "./disponivel";
import { FICHAS } from "./fichas";
import { dolares } from "./planos";
import { objectivoProposto, porComecar } from "./objectivos";
import "./ia.css";

/**
 * As pausas a sugerir dependem do objectivo: num vídeo ainda por decidir, fazem-se de novo. Depois disso não: apareciam
 * cortes por decidir num vídeo já montado, e o «Desfazer» não os tirava. «Montar outra vez» usa sempre as regras de agora.
 */
async function comObjectivo(p: Projecto, objectivo: Objectivo): Promise<Projecto> {
  const q = { ...p, objectivo };
  return p.corte.transcricoes.length === 0 || !porComecar(p) ? q : { ...q, corte: { ...q.corte, sugestoes: await corteSugerir(q) } };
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
  // O texto foi lido com as regras de outro objectivo: propõe-se ler outra vez, com o custo à vista. Nunca sozinho.
  const [reler, setReler] = useState<{ quantos: number; custo: number } | null>(null);
  const [aLer, setALer] = useState(false);
  const temIa = useDisponivel()?.ia === null;
  const lidos = projecto.corte.transcricoes.map((t) => t.claude?.objectivo ?? "-").join();
  useEffect(() => {
    let vivo = true;
    void iaRelerCusto(projecto).then((r) => vivo && setReler(r)).catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [o.codigo, lidos]); // eslint-disable-line react-hooks/exhaustive-deps
  const lerOutraVez = async () => {
    setErro(null);
    setALer(true);
    try {
      const erros = await ouvirOQueFalta(projecto, edicao.mudarCorte, "reler");
      if (erros.length > 0) setErro(erros.map(([nome, e]) => `${nome}: ${e}`).join(" "));
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    } finally {
      setALer(false);
    }
  };
  const montado = projecto.ia.decisoes.some((d) => d.area === "corte" && d.estado === "feita" && !d.pedido);
  const percebido = projecto.ia.percebido;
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
        {o.por === "ia" && percebido?.objectivo === o.codigo
          ? `${percebido.porque} Se não for isto, muda aqui.`
          : o.por === "ia"
            ? "Proposto pelo editor. Se não for isto, muda aqui."
            : o.codigo === ""
              ? "O editor percebe sozinho quando fizer o vídeo. Se já sabes, escolhe aqui."
              : ""}
        {o.por === "davi" && montado && !projecto.linha_do_tempo.editada_a_mao ? "O vídeo já montado fica como está. Para o refazer com este objectivo, manda fazer outra vez." : ""}
      </span>
      {montado && percebido?.falta && <span className="pequeno">Faltou filmar: {percebido.falta}</span>}
      {reler !== null && reler.quantos > 0 && temIa && (
        <div className="corte-pilha-curta">
          <span className="pequeno">A IA leu o que se diz a pensar noutro objectivo: as repetições que propôs podem não servir. Ler outra vez custa cerca de {dolares(reler.custo)}.</span>
          <div><Botao disabled={aLer} onClick={() => void lerOutraVez()}>{aLer ? "A ler…" : "Ler outra vez"}</Botao></div>
        </div>
      )}
      {erro && <p className="corte-erro" role="alert">{erro}</p>}
    </section>
  );
}
