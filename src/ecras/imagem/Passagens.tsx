// Imagem · Separador Efeitos: como se passa do plano anterior para este. Simples: carrega-se numa e vê-se. Profissional:
// duração, onde cai o corte, aceleração e direcção. A linha do tempo não mexe (docs/motor-da-imagem.md).
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Botao } from "../base/componentes";
import { comoSeVe } from "../camaras/camaras";
import { clipsDeVideo } from "../corte/edicao";
import type { Clip, Projecto, Transicao } from "../corte/projecto";
import { moverCursorDoVisor } from "../corte/visorEventos";
import type { NoMontar } from "../montar/contexto";
import type { Janela } from "./motor";
import { comPassagem, DIRECOES, novaPassagem, nomeDaPassagem, PASSAGENS, passagemDe, type TipoDePassagem } from "./transicoes";
import { Cursor, Escolher, Seccao, planoVisto } from "./pecas";
import "./imagem.css";

const segundos = (ms: number) => `${(ms / 1000).toFixed(1).replace(".", ",")} s`;

/** Quanto cabe entre os dois planos, em ms: com a passagem que lá está ou, sem nenhuma, com a mais comprida. `null` = a ver. */
function useCabe(p: Projecto, sai: Clip | undefined, entra: Clip): number | null {
  const t = passagemDe(p, entra.id);
  const [cabe, setCabe] = useState<number | null>(null);
  const planos = p.ia?.planos;
  const chave = sai ? JSON.stringify([t?.duracao_ms, t?.corte, sai.entrada_ms, sai.saida_ms, entra.entrada_ms, entra.saida_ms, sai.bruto_id, entra.bruto_id, planos?.length]) : "";
  useEffect(() => {
    if (!sai) return;
    let vivo = true;
    const pedida = t ?? novaPassagem(p, "luz", sai, entra);
    const leve: Projecto = { ...p, corte: { transcricoes: [], sugestoes: [] }, legendas: { ...p.legendas, blocos: [], textos: [] }, imagem: { clips: [], transicoes: [pedida] } };
    invoke<Janela[]>("imagem_janelas", { projecto: leve })
      .then((v) => vivo && setCabe(v[0] ? v[0].fim_ms - v[0].inicio_ms : 0))
      .catch(() => vivo && setCabe(null));
    return () => void (vivo = false);
  }, [chave]); // eslint-disable-line react-hooks/exhaustive-deps
  return cabe;
}

function usePassagem(m: NoMontar, entra: Clip) {
  const { projecto, edicao } = m;
  const clips = clipsDeVideo(comoSeVe(projecto));
  const sai = clips[clips.findIndex((c) => c.id === entra.id) - 1] as Clip | undefined;
  const actual = passagemDe(projecto, entra.id);
  const cabe = useCabe(projecto, sai, entra);
  const [nota, setNota] = useState<string | null>(null);
  const [aVer, setAVer] = useState(false);
  const guardar = (nome: string, t: Transicao | null) => {
    setNota(null);
    return edicao.editar(nome, (p) => comPassagem(p, entra.id, t)).catch((e) => setNota(`Não ficou feito: ${String(e)}`));
  };
  const escolher = async (codigo: TipoDePassagem | null) => {
    if (!codigo || !sai) return guardar("Corte seco", null);
    let direcao: number | null = null;
    if (codigo === "movimento") {
      // Vai atrás do movimento que já lá está: é o que faz parecer uma câmara e não um efeito.
      const bruto = (c: Clip, ms: number) => [projecto.brutos.find((b) => b.id === c.bruto_id), ms];
      setAVer(true);
      direcao = await invoke<number | null>("imagem_direcao", { sai: bruto(sai, sai.saida_ms), entra: bruto(entra, entra.entrada_ms) }).catch(() => null);
      setAVer(false);
    }
    await guardar(`Passagem: ${nomeDaPassagem(codigo).toLowerCase()}`, novaPassagem(projecto, codigo, sai, entra, direcao));
    moverCursorDoVisor(entra.posicao_ms);
  };
  return { sai, actual, cabe, nota, aVer, guardar, escolher };
}

type Estado = ReturnType<typeof usePassagem>;

function Escolhas({ x }: { x: Estado }) {
  if (!x.sai) return <p className="mut pequeno">Este é o primeiro plano: não há de onde passar.</p>;
  if (x.cabe === 0) {
    return (
      <>
        <p className="mut pequeno">Aqui fica corte seco: não sobra imagem filmada de um dos lados do corte. Encurta um pouco um dos planos para haver.</p>
        {x.actual && <div className="corte-linha"><Botao onClick={() => void x.escolher(null)}>Tirar a passagem</Botao></div>}
      </>
    );
  }
  return (
    <>
      <div className="im-visuais" role="group" aria-label="Passagem para este plano">
        <button type="button" aria-pressed={!x.actual} disabled={x.aVer} onClick={() => void x.escolher(null)}><b>Corte seco</b><span>Passa logo para este</span></button>
        {PASSAGENS.map((t) => (
          <button key={t.id} type="button" aria-pressed={x.actual?.codigo === t.id} disabled={x.aVer} onClick={() => void x.escolher(t.id)}><b>{t.nome}</b><span>{t.frase}</span></button>
        ))}
      </div>
      {x.aVer && <p className="pequeno" role="status">A ver para que lado anda a imagem…</p>}
      {x.actual && x.cabe !== null && x.cabe < x.actual.duracao_ms - 40 && (
        <p className="mut pequeno">Só cabem {segundos(x.cabe)}: é a imagem filmada que sobra de cada lado.</p>
      )}
      {x.nota && <p className="corte-aviso" role="status">{x.nota}</p>}
    </>
  );
}

export function PassagemSimples(m: NoMontar) {
  return m.clip ? <Simples key={m.clip.id} m={m} clip={planoVisto(m)!} /> : null;
}

function Simples({ m, clip }: { m: NoMontar; clip: Clip }) {
  const x = usePassagem(m, clip);
  return (
    <section className="cartao im-cartao" aria-label="Passagem para este plano">
      <h2>Passagem para este plano</h2>
      <Escolhas x={x} />
    </section>
  );
}

export function PassagemProfissional(m: NoMontar) {
  return m.clip ? <Profissional key={m.clip.id} m={m} clip={planoVisto(m)!} /> : null;
}

function Profissional({ m, clip }: { m: NoMontar; clip: Clip }) {
  const x = usePassagem(m, clip);
  const t = x.actual;
  const nada = () => undefined;
  const mudar = (nome: string, com: Partial<Transicao>) => t && void x.guardar(`Passagem: ${nome}`, { ...t, ...com, por: "davi" });
  return (
    <Seccao nome="Passagem para este plano" aberta={Boolean(t)}>
      <Escolhas x={x} />
      {t && x.sai && x.cabe !== 0 && (
        <>
          <Cursor id="im-pa-duracao" nome="Duração" valor={t.duracao_ms} min={240} max={1200} passo={20} unidade=" ms" aoVer={nada} aoLargar={(v) => mudar("duração", { duracao_ms: v || 600 })} />
          <Cursor id="im-pa-corte" nome="Parte antes do corte" valor={Math.round(t.corte * 100)} min={20} max={80} unidade="%" neutro={50} aoVer={nada} aoLargar={(v) => mudar("onde cai o corte", { corte: v / 100 })} />
          {(t.codigo === "movimento" || t.codigo === "aproximacao") && (
            <Cursor id="im-pa-aceleracao" nome="Aceleração" valor={t.aceleracao} min={2} max={6} passo={0.5} neutro={4} aoVer={nada} aoLargar={(v) => mudar("aceleração", { aceleracao: v })} />
          )}
          {t.codigo === "movimento" && (
            <Escolher rotulo="Para onde anda a imagem" itens={DIRECOES} valor={String(t.direcao)} escolher={(id) => mudar("direcção", { direcao: Number(id) })} />
          )}
          {t.codigo === "luz" && (
            <Cursor id="im-pa-direcao" nome="Direcção da luz" valor={t.direcao} min={0} max={359} unidade="°" neutro={20} aoVer={nada} aoLargar={(v) => mudar("direcção", { direcao: v })} />
          )}
        </>
      )}
    </Seccao>
  );
}
