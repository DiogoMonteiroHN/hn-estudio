// Imagem · Separador Plano: abrandar um gesto ou acelerar uma espera. O plano dura o mesmo; o som e as batidas não mexem.
import { useEffect, useState } from "react";
import type { Clip, Velocidade } from "../corte/projecto";
import { moverCursorDoVisor } from "../corte/visorEventos";
import type { NoMontar } from "../montar/contexto";
import { Cursor, planoVisto, Seccao, useImagemDoClip, useTempoNoClip } from "./pecas";
import { pedirLimite, type LimiteDoTempo } from "./tempos";
import { comVelocidade, fraseDoTempo, novaVelocidade, podeAbrandar, podeAcelerar } from "./velocidade";
import "./imagem.css";

function useVelocidade(m: NoMontar, clip: Clip) {
  const d = useImagemDoClip(m);
  const t = useTempoNoClip(clip);
  const { projecto: p } = m;
  const [limite, setLimite] = useState<LimiteDoTempo | null>(null);
  const chave = JSON.stringify([clip, p.destino.fps, p.corte.transcricoes.find((x) => x.bruto_id === clip.bruto_id)?.palavras.length, (p.ia?.planos ?? []).filter((v) => v.bruto_id === clip.bruto_id).map((v) => v.papel)]);
  useEffect(() => {
    let vivo = true;
    pedirLimite(p, clip).then((l) => vivo && setLimite(l)).catch(() => vivo && setLimite(null));
    return () => void (vivo = false);
  }, [chave]); // eslint-disable-line react-hooks/exhaustive-deps
  const por = (nome: string, v: Velocidade | null) => d.guardar(nome, comVelocidade(v));
  const escolher = (tipo: "abrandar" | "acelerar" | null) => {
    if (!tipo || !limite) return por("Velocidade normal", null);
    const v = novaVelocidade(clip, tipo, limite, t);
    por(tipo === "abrandar" ? "Abrandar um trecho" : "Acelerar um trecho", v);
    moverCursorDoVisor(clip.posicao_ms + v.inicio_ms);
  };
  return { d, limite, por, escolher, actual: d.imagem.velocidade ?? null };
}
type Estado = ReturnType<typeof useVelocidade>;

function Escolhas({ m, x }: { m: NoMontar; x: Estado }) {
  const { limite: l, actual: v } = x;
  if (!l) return <p className="mut pequeno" role="status">A ver o que este plano permite…</p>;
  const tipo = !v ? null : v.quanto < 1 ? "abrandar" : "acelerar";
  return (
    <>
      {v?.porque && <p className="pequeno">{v.porque}</p>}
      {(podeAbrandar(l) || podeAcelerar(l) || v) && (
        <div className="im-visuais" role="group" aria-label="Velocidade do plano">
          <button type="button" aria-pressed={!tipo} onClick={() => x.escolher(null)}><b>Normal</b><span>Como foi filmado</span></button>
          <button type="button" aria-pressed={tipo === "abrandar"} disabled={!podeAbrandar(l)} onClick={() => x.escolher("abrandar")}><b>Abrandar</b><span>O gesto onde está o cursor</span></button>
          <button type="button" aria-pressed={tipo === "acelerar"} disabled={!podeAcelerar(l)} onClick={() => x.escolher("acelerar")}><b>Acelerar</b><span>A espera onde está o cursor</span></button>
        </div>
      )}
      <p className="mut pequeno">{fraseDoTempo(l, m.projecto.destino.fps)}</p>
      {v && <p className="mut pequeno">O plano dura o mesmo: mostra {v.quanto < 1 ? "um pouco menos" : "um pouco mais, se sobrar filmado,"} do fim.</p>}
      {x.d.nota && <p className="corte-aviso" role="status">{x.d.nota}</p>}
    </>
  );
}

export function VelocidadeSimples(m: NoMontar) {
  return m.clip ? <Simples key={m.clip.id} m={m} clip={planoVisto(m)!} /> : null;
}
function Simples({ m, clip }: { m: NoMontar; clip: Clip }) {
  const x = useVelocidade(m, clip);
  return (
    <section className="cartao im-cartao" aria-label="Velocidade">
      <h2>Velocidade</h2>
      <Escolhas m={m} x={x} />
    </section>
  );
}

export function VelocidadeProfissional(m: NoMontar) {
  return m.clip ? <Profissional key={m.clip.id} m={m} clip={planoVisto(m)!} /> : null;
}
function Profissional({ m, clip }: { m: NoMontar; clip: Clip }) {
  const x = useVelocidade(m, clip);
  const { actual: v, limite: l } = x;
  const dura = Math.round((clip.saida_ms - clip.entrada_ms) / clip.velocidade);
  const nada = () => undefined;
  const mudar = (nome: string, com: Partial<Velocidade>) => v && x.por(`Velocidade: ${nome}`, { ...v, ...com, por: "davi" });
  return (
    <Seccao nome="Velocidade" aberta={Boolean(v)}>
      <Escolhas m={m} x={x} />
      {v && l && (
        <>
          <Cursor id="im-ve-quanto" nome="Velocidade do trecho" valor={Math.round(v.quanto * 100)} min={Math.round(l.minimo * 100)} max={Math.round(l.maximo * 100)} passo={5} unidade="%" neutro={100} aoVer={nada} aoLargar={(q) => mudar("quanto", { quanto: q / 100 })} />
          <Cursor id="im-ve-inicio" nome="Começa aos" valor={v.inicio_ms} min={0} max={Math.max(50, dura - 200)} passo={50} unidade=" ms" aoVer={nada} aoLargar={(q) => mudar("onde começa", { inicio_ms: q, fim_ms: Math.min(dura, q + v.fim_ms - v.inicio_ms) })} />
          <Cursor id="im-ve-dura" nome="Dura" valor={v.fim_ms - v.inicio_ms} min={200} max={Math.max(250, dura - v.inicio_ms)} passo={50} unidade=" ms" neutro={200} aoVer={nada} aoLargar={(q) => mudar("duração", { fim_ms: v.inicio_ms + q })} />
        </>
      )}
    </Seccao>
  );
}
