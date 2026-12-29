// O meu trabalho · «Deixar a montar»: escolhem-se as peças, vê-se quanto custa, e o editor monta-as uma a uma.
import { useEffect, useState } from "react";
import { Botao, Cartao } from "../base/componentes";
import { custoDaPeca, montarLote, pararLote, pecasPorMontar, useLote, type EstadoNaFila, type NaFila, type Peca } from "./lote";
import { useNavegacao } from "../base/navegacao";
import { abrirNoMontar } from "../montar/abrirProjecto";
import { useDisponivel } from "./disponivel";
import { dolares } from "./planos";
import "./ia.css";

const NOMES: Record<EstadoNaFila, string> = {
  a_espera: "À espera",
  a_ouvir: "A ouvir",
  a_ver: "A ver",
  a_montar: "A montar",
  a_acabar: "A acabar",
  feita: "Pronta para veres",
  falhou: "Não montou",
  parada: "Parada",
};

/** Um vídeo curto é «pronto», uma peça é «pronta». */
export const nomeDoEstado = (x: NaFila) => (x.curto && x.estado === "feita" ? "Pronto para veres" : x.curto && x.estado === "parada" ? "Parado" : NOMES[x.estado]);

export function MontarEmLote() {
  const { fila, aCorrer, aParar } = useLote();
  const [pecas, setPecas] = useState<(Peca & { dito: number | null })[]>([]);
  const [fora, setFora] = useState<Set<string>>(new Set());
  const disponivel = useDisponivel();
  const temIa = disponivel?.ia === null;
  const nav = useNavegacao();

  useEffect(() => {
    if (aCorrer) return;
    let vivo = true;
    void pecasPorMontar().then(async (v) => {
      if (!vivo) return;
      setPecas(v.map((x) => ({ ...x, dito: null })));
      for (const x of v) {
        const dito = await custoDaPeca(x.projecto).catch(() => null);
        if (!vivo) return;
        setPecas((l) => l.map((y) => (y.caminho === x.caminho ? { ...y, dito } : y)));
      }
    });
    return () => {
      vivo = false;
    };
  }, [aCorrer]);

  if (pecas.length === 0 && fila.length === 0) return null;
  const escolhidas = pecas.filter((x) => !fora.has(x.caminho));
  const total = escolhidas.reduce((s, x) => s + (x.dito ?? 0), 0);
  const contado = escolhidas.every((x) => x.dito !== null);

  return (
    <Cartao titulo="Deixar a montar" contagem={aCorrer ? `${fila.filter((x) => x.estado === "feita").length} de ${fila.length}` : undefined}>
      {fila.length > 0 && (
        <ul className="ia-planos" aria-live="polite">
          {fila.map((x) => (
            <li key={x.caminho} className="ia-plano ia-linha">
              <span className="corte-pilha-curta">
                <b>{x.titulo}</b>
                {x.nota && <span className="mut pequeno">{x.nota}</span>}
              </span>
              <span className="corte-linha">
                <span className={`chip ${x.estado === "feita" ? "chip-ok" : ""}`}>{nomeDoEstado(x)}</span>
                {x.curto && x.estado === "feita" && <Botao onClick={() => abrirNoMontar(nav, x.caminho)}>Abrir</Botao>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {aCorrer ? (
        <div className="corte-linha corte-entre">
          <span className="mut pequeno">Deixa o computador ligado e sem adormecer. Podes continuar a trabalhar.</span>
          <Botao disabled={aParar} onClick={pararLote}>{aParar ? "A parar…" : "Parar"}</Botao>
        </div>
      ) : pecas.length > 0 && (
        <>
          <p className="mut sem-margem">A IA monta estas peças sozinha, uma a uma. Se uma falhar, passa à seguinte. Nada é entregue sem o veres.</p>
          <ul className="ia-planos">
            {pecas.map((x) => (
              <li key={x.caminho} className="ia-plano">
                <label className="ia-linha">
                  <span className="corte-linha">
                    <input
                      type="checkbox"
                      checked={!fora.has(x.caminho)}
                      onChange={() =>
                        setFora((v) => {
                          const n = new Set(v);
                          if (!n.delete(x.caminho)) n.add(x.caminho);
                          return n;
                        })
                      }
                    />
                    <b>{x.projecto.peca.titulo || "Peça sem título"}</b>
                  </span>
                  <span className="mut pequeno">{x.projecto.brutos.length === 1 ? "1 vídeo" : `${x.projecto.brutos.length} vídeos`}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="corte-linha corte-entre">
            <span className="mut pequeno">
              {disponivel === null
                ? "A ver se a IA está pronta…"
                : !temIa
                  ? "Sem a IA, monta só com as regras do corte."
                  : contado
                    ? `Custa à volta de ${dolares(total)}, mais a transcrição do que ainda não se ouviu.`
                    : "A fazer as contas…"}
            </span>
            <Botao
              variante="principal"
              disabled={escolhidas.length === 0 || disponivel === null || (temIa && !contado)}
              onClick={() => void montarLote(escolhidas.map((x) => ({ ...x, dito: x.dito ?? 0, comIa: temIa })))}
            >
              Montar {escolhidas.length === 1 ? "1 peça" : `${escolhidas.length} peças`}
            </Botao>
          </div>
        </>
      )}
    </Cartao>
  );
}
