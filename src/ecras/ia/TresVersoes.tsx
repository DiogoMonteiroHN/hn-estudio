// «O que a IA fez»: pedir versões do mesmo material com intenções diferentes, e escolher uma. Só a pedido, com o custo antes.
import { useEffect, useState } from "react";
import { Botao } from "../base/componentes";
import { duracao } from "../corte/api";
import { clipsDeVideo } from "../corte/edicao";
import { alterarProjecto } from "../corte/projecto";
import type { NoMontar } from "../montar/contexto";
import { iaPropostas, iaPropostasCusto } from "./api";
import { useDisponivel } from "./disponivel";
import { duracaoDoDestino } from "./EscolhasDaIa";
import { fichaDe } from "./fichas";
import { dolares, porVerNoProjecto } from "./planos";
import { aindaServem, baseDasPropostas, usar } from "./propostas";
import "./ia.css";

/** Fora do componente: pedir demora uns segundos e já está pago, mesmo que se mude de separador. */
const aPedir = new Set<string>();

export function TresVersoes({ projecto, caminho, edicao }: NoMontar) {
  const { id } = projecto;
  const temIa = useDisponivel()?.ia === null;
  const [custo, setCusto] = useState<number | null>(null);
  const [custou, setCustou] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [, redesenhar] = useState(0);
  const ouvidos = projecto.corte.transcricoes.length;
  const versoes = fichaDe(projecto.objectivo.codigo).versoes;
  useEffect(() => {
    if (ouvidos === 0 || !temIa) return;
    let vivo = true;
    void iaPropostasCusto(projecto).then((c) => vivo && setCusto(c)).catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [id, ouvidos, temIa, projecto.objectivo.codigo, projecto.ia.planos.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const propostas = projecto.ia.propostas ?? [];
  if (ouvidos === 0 || (!temIa && propostas.length === 0)) return null;
  const servem = aindaServem(projecto);
  const pedir = async () => {
    setErro(null);
    aPedir.add(id);
    redesenhar((n) => n + 1);
    try {
      const r = await iaPropostas(projecto, duracaoDoDestino(projecto));
      setCustou(r.custou);
      await alterarProjecto(caminho, id, (p) => ({ ...p, ia: { ...p.ia, propostas: r.propostas, propostas_nota: r.nota, propostas_base: baseDasPropostas(projecto), em_uso: "" } }));
    } catch (e) {
      setErro(`Não fiz as versões: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      aPedir.delete(id);
      redesenhar((n) => n + 1);
    }
  };
  const escolher = (x: (typeof propostas)[number]) => {
    setErro(null);
    edicao.mudarCorte(`Usar a versão «${x.nome}»`, (p) => usar(p, x.id)).then((a) => a.length > 0 && setErro(a.join(" "))).catch((e) => setErro(String(e)));
  };
  return (
    <section className="cartao corte-pilha" aria-label="Versões diferentes">
      <div className="corte-pilha-curta">
        <h2>Versões diferentes</h2>
        <span className="mut pequeno">Do mesmo material: {versoes.map((v) => v.nome.toLocaleLowerCase("pt-PT")).join(", ")}. Comparas e ficas com a que quiseres.</span>
      </div>
      {servem && (
        <ul className="ia-planos">
          {propostas.map((x) => (
            <li key={x.id} className="ia-plano ia-proposta">
              <span className="corte-linha corte-entre"><b>{x.nome}</b><span className="mut pequeno">{duracao(x.duracao_ms)} · {x.clips.length === 1 ? "1 plano" : `${x.clips.length} planos`}</span></span>
              <span className="pequeno">{x.ideia}</span>
              {x.fala_fora.length > 0 && (
                <details className="corte-definicoes">
                  <summary>{x.fala_fora.length === 1 ? "1 frase fica de fora" : `${x.fala_fora.length} frases ficam de fora`}</summary>
                  <ul className="ia-confirmar">{x.fala_fora.map((t, i) => <li key={i}>«{t}»</li>)}</ul>
                </details>
              )}
              <span>{projecto.ia.em_uso === x.id ? <span className="chip chip-ok">É a que está no vídeo</span> : <Botao onClick={() => escolher(x)}>Usar esta</Botao>}</span>
            </li>
          ))}
        </ul>
      )}
      {servem && projecto.ia.propostas_nota && <p className="mut pequeno">{projecto.ia.propostas_nota}</p>}
      {servem && clipsDeVideo(projecto).length > 0 && <p className="mut pequeno">Usar outra troca a montagem toda, também o que mexeste à mão. «Desfazer» traz tudo de volta.</p>}
      {!servem && propostas.length > 0 && <p className="mut pequeno">O material mudou desde que pediste versões: as antigas já não servem.</p>}
      {temIa && (aPedir.has(id) ? (
        <p className="mut pequeno" role="status">A IA está a fazer as versões. Demora cerca de um minuto.</p>
      ) : (
        <div className="corte-pilha-curta">
          <div><Botao disabled={custo === null} onClick={() => void pedir()}>{servem ? "Pedir outras versões" : `Pedir ${versoes.length} versões`}</Botao></div>
          {custo !== null && <span className="mut pequeno">Custa cerca de {dolares(custo)}.{porVerNoProjecto(projecto) > 0 ? " A IA ainda não viu os vídeos todos: escolhe só pelo que ouviu." : ""}</span>}
        </div>
      ))}
      {custou !== null && <p className="mut pequeno" role="status">Custou {dolares(custou)}.</p>}
      {erro && <p className="corte-aviso" role="alert">{erro}</p>}
    </section>
  );
}
