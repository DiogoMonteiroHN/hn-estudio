// As versões do mesmo material, lado a lado, no lugar do visor. Só a pedido. Toca uma de cada vez: há um leitor só, que
// muda de coluna, em vez de três vídeos abertos. O projecto que se edita continua a ser um: escolhe-se uma versão, ou
// traz-se um plano de outra; as que ficam guardam-se com o projecto.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Botao } from "../base/componentes";
import { duracao } from "../corte/api";
import { useLeitor } from "../corte/leitor";
import { Miniaturas } from "../corte/Miniaturas";
import type { Projecto, Proposta } from "../corte/projecto";
import { useCopiasProntas } from "../corte/visorEventos";
import type { Pedaco } from "../corte/visorTempo";
import { acabarOVideo } from "../ia/acabarOVideo";
import { aindaServem, jaLaEsta, trazer, usar } from "../ia/propostas";
import { NoPalco, type NoMontar } from "../montar/contexto";
import "./versoes.css";

const EVENTO = "hn:comparar-versoes";
/** Abre a comparação (o botão está no cartão das versões, ecras/ia). */
export const compararVersoes = () => void window.dispatchEvent(new Event(EVENTO));

export function CompararVersoes({ projecto, caminho, edicao }: NoMontar) {
  const [aberto, setAberto] = useState(false);
  useEffect(() => {
    const abrir = () => setAberto(true);
    window.addEventListener(EVENTO, abrir);
    return () => window.removeEventListener(EVENTO, abrir);
  }, []);
  if (!aberto || !aindaServem(projecto)) return null;
  return (
    <NoPalco>
      <Comparacao projecto={projecto} caminho={caminho} edicao={edicao} fechar={() => setAberto(false)} />
    </NoPalco>
  );
}

function Comparacao({ projecto, caminho, edicao, fechar }: Pick<NoMontar, "projecto" | "caminho" | "edicao"> & { fechar: () => void }) {
  const propostas = projecto.ia.propostas ?? [];
  const [aVer, setAVer] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => titulo.current?.focus(), []);
  const falhou = (e: unknown) => setErro(`Não ficou feito: ${String(e)}`);

  const escolher = (x: Proposta) => {
    setErro(null);
    edicao
      .mudarCorte(`Usar a versão «${x.nome}»`, (p) => usar(p, x.id))
      .then((avisos) => {
        void acabarOVideo({ id: projecto.id, caminho, comIa: false, primeira: false }).catch(() => undefined); // os planos são outros
        return avisos.length > 0 ? setErro(avisos.join(" ")) : fechar();
      })
      .catch(falhou);
  };
  const trazerPlano = (x: Proposta, n: number) => {
    setErro(null);
    edicao.editar(`Trazer um plano de «${x.nome}»`, (p) => trazer(p, x.id, n, crypto.randomUUID())).catch(falhou);
  };
  return (
    <div className="versoes" onKeyDown={(e) => e.key === "Escape" && fechar()}>
      <div className="corte-linha corte-entre">
        <div>
          <h1 ref={titulo} tabIndex={-1}>Comparar versões</h1>
          <span className="mut pequeno">Só a montagem: sem cor, legendas nem música. Toca uma de cada vez.</span>
        </div>
        <Botao onClick={fechar}>Voltar ao vídeo</Botao>
      </div>
      {erro && <p className="corte-aviso" role="alert">{erro}</p>}
      <div className="versoes-colunas" style={{ gridTemplateColumns: `repeat(${propostas.length}, minmax(0, 1fr))` }}>
        {propostas.map((x) => (
          <section key={x.id} className="versoes-coluna" aria-label={x.nome}>
            <Quadro projecto={projecto} x={x} aVer={aVer === x.id} ver={() => setAVer(x.id)} parar={() => setAVer(null)} />
            <div className="corte-linha corte-entre">
              <h2>{x.nome}</h2>
              <span className="mut pequeno">{duracao(x.duracao_ms)}</span>
            </div>
            <p className="pequeno">{x.ideia}</p>
            {projecto.ia.em_uso === x.id ? <span><span className="chip chip-ok">É a que está no vídeo</span></span> : <div><Botao onClick={() => escolher(x)}>Usar esta</Botao></div>}
            {x.fala_fora.length > 0 && (
              <details className="corte-definicoes">
                <summary>{x.fala_fora.length === 1 ? "1 frase fica de fora" : `${x.fala_fora.length} frases ficam de fora`}</summary>
                <ul className="versoes-fora pequeno">{x.fala_fora.map((t, i) => <li key={i}>«{t}»</li>)}</ul>
              </details>
            )}
            <details className="corte-definicoes">
              <summary>{x.clips.length === 1 ? "1 plano" : `${x.clips.length} planos`}</summary>
              <Planos projecto={projecto} x={x} trazer={(n) => trazerPlano(x, n)} />
            </details>
          </section>
        ))}
      </div>
      <p className="mut pequeno">«Usar esta» troca a montagem toda. «Trazer» junta um plano ao vídeo que tens. As duas desfazem-se, e as versões que não escolheres ficam guardadas.</p>
    </div>
  );
}

const pedacosDe = (x: Proposta): Pedaco[] => x.clips.map((c) => ({ bruto_id: c.bruto_id, entrada_ms: c.inicio_ms, saida_ms: c.fim_ms, velocidade: 1 }));

function Quadro({ projecto, x, aVer, ver, parar }: { projecto: Projecto; x: Proposta; aVer: boolean; ver: () => void; parar: () => void }) {
  const copias = useCopiasProntas();
  const { largura, altura } = projecto.destino;
  const primeiro = x.clips[0];
  const pronta = x.clips.every((c) => copias[c.bruto_id]);
  return (
    <div className="versoes-quadro" style={{ aspectRatio: `${largura} / ${altura}` }}>
      {aVer ? (
        <Leitor x={x} copias={copias} parar={parar} />
      ) : (
        <>
          {primeiro && <Miniaturas url={copias[primeiro.bruto_id]} entrada_ms={primeiro.inicio_ms} saida_ms={Math.min(primeiro.fim_ms, primeiro.inicio_ms + 1000)} uma />}
          <Botao className="versoes-ver" disabled={!pronta} aria-label={`Ver «${x.nome}»`} onClick={ver}>{pronta ? "Ver" : "A preparar…"}</Botao>
        </>
      )}
    </div>
  );
}

/** O leitor do visor, só com os cortes desta versão. */
function Leitor({ x, copias, parar }: { x: Proposta; copias: Record<string, string>; parar: () => void }) {
  const pedacos = useMemo(() => pedacosDe(x), [x]);
  const urlDe = useCallback((id: string) => copias[id] ?? null, [copias]);
  const l = useLeitor(pedacos, urlDe);
  const { preparar, tocar } = l;
  useEffect(() => {
    preparar(0, false);
    tocar();
  }, [preparar, tocar]);
  return (
    <>
      {([0, 1] as const).map((k) => <video key={k} {...l.propsDoVideo(k)} className={k === l.activo ? "activo" : ""} />)}
      <div className="versoes-comandos">
        <Botao onClick={() => (l.aTocar ? l.parar() : l.tocar())}>{l.aTocar ? "Parar" : "Tocar"}</Botao>
        <input type="range" aria-label={`Posição em «${x.nome}»`} min={0} max={Math.max(1, Math.round(l.total))} value={Math.round(l.t)} onChange={(e) => l.irPara(Number(e.target.value))} />
        <Botao variante="fantasma" aria-label="Fechar este vídeo" onClick={parar}>✕</Botao>
      </div>
      {l.erro && <p className="corte-aviso">{l.erro}</p>}
    </>
  );
}

function Planos({ projecto, x, trazer }: { projecto: Projecto; x: Proposta; trazer: (n: number) => void }) {
  const copias = useCopiasProntas();
  const palavras = useMemo(() => new Map(projecto.corte.transcricoes.map((t) => [t.bruto_id, t.palavras])), [projecto.corte.transcricoes]);
  const fala = (c: Proposta["clips"][number]) => {
    const v = (palavras.get(c.bruto_id) ?? []).filter((w) => w.inicio_ms >= c.inicio_ms - 60 && w.fim_ms <= c.fim_ms + 60).map((w) => w.texto);
    return v.length === 0 ? "Sem fala" : `«${v.slice(0, 9).join(" ")}${v.length > 9 ? "…" : ""}»`;
  };
  return (
    <ul className="versoes-planos">
      {x.clips.map((c, n) => (
        <li key={`${n} ${c.bruto_id} ${c.inicio_ms}`}>
          <span className="versoes-mini"><Miniaturas url={copias[c.bruto_id]} entrada_ms={c.inicio_ms} saida_ms={c.fim_ms} uma /></span>
          <span className="pequeno corte-cresce">{fala(c)} <span className="mut">{((c.fim_ms - c.inicio_ms) / 1000).toFixed(1).replace(".", ",")} s</span></span>
          {jaLaEsta(projecto, x.id, n) ? <span className="mut pequeno">Já lá está</span> : <Botao aria-label={`Trazer o plano ${n + 1} de «${x.nome}»`} onClick={() => trazer(n)}>Trazer</Botao>}
        </li>
      ))}
    </ul>
  );
}
