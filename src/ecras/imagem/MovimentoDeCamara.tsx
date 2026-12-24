// Imagem · Separador Plano: a câmara a mexer dentro do plano. Simples: o que se propõe e porquê, aceita-se ou troca-se com um
// toque. Profissional: ponto, tamanho, quando, curva e rasto. As contas são de `imagem/realizar.rs`, iguais no visor e no vídeo.
import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Botao, Interruptor } from "../base/componentes";
import { clipsDeVideo, duracaoDoClip } from "../corte/edicao";
import type { Clip, ImagemDoClip, Movimento, Projecto } from "../corte/projecto";
import { moverCursorDoVisor } from "../corte/visorEventos";
import type { NoMontar } from "../montar/contexto";
import { caixaNoBruto } from "./camadas";
import { imagemDoClip } from "./doClip";
import { comCamaraParada, comMovimento, daMontagem, daParaMexer, fraseDoLimite, MOVIMENTOS, naPalavra, nomeDoMovimento, novoMovimento, proporMovimento, type Limite, type TipoDeMovimento } from "./movimento";
import { Cursor, Escolher, Seccao, useImagemDoClip, useTempoNoClip, planoVisto } from "./pecas";
import { SeguirOAssunto, useSeguir } from "./Seguir";
import { ApontarNoVisor } from "./SobreOVisor";
import { cobre, seguirDe } from "./valoresDaLuz";
import "./imagem.css";

/** Até onde a câmara se pode aproximar neste plano; `null` = a ver. */
function useLimite(p: Projecto, clip: Clip): Limite | null {
  const [limite, setLimite] = useState<Limite | null>(null);
  const vistos = (p.ia?.planos ?? []).filter((v) => v.bruto_id === clip.bruto_id).map((v) => [v.inicio_ms, v.fim_ms, v.foco]);
  const { estabilizar: firme, recorte } = imagemDoClip(p, clip.id) ?? {};
  const chave = JSON.stringify([clip, p.destino.largura, p.destino.altura, vistos, recorte, firme?.ligada && [firme.forca, firme.pontos.length, firme.tremor]]);
  useEffect(() => {
    let vivo = true;
    const leve: Projecto = { ...p, corte: { transcricoes: [], sugestoes: [] }, legendas: { ...p.legendas, blocos: [], textos: [] }, imagem: { ...p.imagem, clips: firme || recorte ? [{ clip_id: clip.id, estabilizar: firme, recorte } as ImagemDoClip] : [] } };
    invoke<Limite | null>("imagem_limite", { projecto: leve, clipId: clip.id })
      .then((l) => vivo && setLimite(l))
      .catch(() => vivo && setLimite(null));
    return () => void (vivo = false);
  }, [chave]); // eslint-disable-line react-hooks/exhaustive-deps
  return limite;
}

function useMovimento(m: NoMontar, clip: Clip) {
  const { projecto } = m;
  const d = useImagemDoClip(m);
  const s = useSeguir(m, clip, d.imagem);
  const t = useTempoNoClip(clip);
  const limite = useLimite(projecto, clip);
  const clips = clipsDeVideo(projecto);
  const anterior = clips[clips.findIndex((c) => c.id === clip.id) - 1] ?? null;
  const proposta = useMemo(() => limite && proporMovimento(projecto, clip, anterior, limite), [projecto, clip, anterior, limite]);
  const por = (nome: string, x: Movimento | null) => d.guardar(nome, comMovimento(x));
  const escolher = (tipo: TipoDeMovimento | null) => {
    if (!tipo || !limite) return d.guardar("Câmara parada", comCamaraParada);
    const novo = novoMovimento(projecto, clip, tipo, limite, naPalavra(projecto, m.clip ?? clip, t));
    const nome = `Câmara: ${nomeDoMovimento(tipo).toLowerCase()}`;
    if (tipo === "acompanhar" && !seguirDe(d.imagem, clip)) {
      // Para ir atrás é preciso saber de quê: a IA diz, ou o Davi mostra no vídeo.
      const mais = { nome, f: () => comMovimento(novo) };
      if (!s.pelaIa(mais)) s.apontar(s.assunto, mais);
      return;
    }
    por(nome, novo);
    moverCursorDoVisor(clip.posicao_ms + novo.inicio_ms);
  };
  return { d, s, limite, proposta, por, escolher, actual: d.imagem.movimento ?? null };
}
type Estado = ReturnType<typeof useMovimento>;

function Escolhas({ m, clip, x }: { m: NoMontar; clip: Clip; x: Estado }) {
  const { limite, actual, proposta, s, d } = x;
  if (!limite) return <p className="mut pequeno" role="status">A ver até onde se pode aproximar…</p>;
  const da = daParaMexer(limite);
  const sugerido = proposta?.movimento ?? null;
  const seguir = seguirDe(d.imagem, clip);
  const posto = daMontagem(actual);
  return (
    <>
      {actual ? actual.porque && <p className="pequeno">{actual.porque}</p> : proposta && da && <p className="pequeno">{proposta.porque}</p>}
      {da && sugerido && !actual && (
        <div className="corte-linha">
          <Botao variante="principal" onClick={() => { x.por(`Câmara: ${nomeDoMovimento(sugerido.tipo).toLowerCase()}`, sugerido); moverCursorDoVisor(clip.posicao_ms); }}>{nomeDoMovimento(sugerido.tipo)}, como sugerido</Botao>
        </div>
      )}
      {(da || actual) && (
        <div className="im-visuais" role="group" aria-label="Movimento de câmara">
          <button type="button" aria-pressed={!actual} onClick={() => x.escolher(null)}><b>Parada</b><span>A imagem como foi filmada</span></button>
          {posto && <button type="button" aria-pressed><b>{posto.nome}</b><span>{posto.frase}</span></button>}
          {MOVIMENTOS.map((q) => (
            <button key={q.id} type="button" aria-pressed={actual?.tipo === q.id} disabled={!da || s.estado.tipo === "a_seguir"} onClick={() => x.escolher(q.id)}><b>{q.nome}</b><span>{q.frase}</span></button>
          ))}
        </div>
      )}
      {(actual?.tipo === "acompanhar" || s.estado.tipo !== "parado") && <SeguirOAssunto m={m} clip={clip} c={d} s={s} />}
      {actual?.tipo === "acompanhar" && !seguir && s.estado.tipo === "parado" && <p className="corte-aviso">Sem saber o que seguir, a câmara fica parada.</p>}
      {actual?.tipo === "acompanhar" && seguir && !cobre(seguir, clip) && <p className="corte-aviso">Na parte que falta seguir, a câmara fica onde estava.</p>}
      {actual?.por !== "montagem" && <p className="mut pequeno">{fraseDoLimite(limite)}</p>}
      {d.nota && <p className="corte-aviso" role="status">{d.nota}</p>}
    </>
  );
}

export function MovimentoSimples(m: NoMontar) {
  return m.clip ? <Simples key={m.clip.id} m={m} clip={planoVisto(m)!} /> : null;
}

function Simples({ m, clip }: { m: NoMontar; clip: Clip }) {
  const x = useMovimento(m, clip);
  return (
    <section className="cartao im-cartao" aria-label="Movimento de câmara">
      <h2>Movimento de câmara</h2>
      <Escolhas m={m} clip={clip} x={x} />
    </section>
  );
}

export function MovimentoProfissional(m: NoMontar) {
  if (!m.clip) return <div className="montar-vazio"><p>Primeiro o corte: a câmara mexe-se plano a plano, e ainda não há nenhum.</p></div>;
  return <Profissional key={m.clip.id} m={m} clip={planoVisto(m)!} />;
}

const CURVAS: { id: string; nome: string; curva: Movimento["curva"] }[] = [
  { id: "propria", nome: "Própria", curva: null },
  { id: "suave", nome: "Suave", curva: [0.45, 0.05, 0.55, 0.95] },
  { id: "chega", nome: "Assenta", curva: [0.2, 0.9, 0.3, 1] },
  { id: "igual", nome: "Igual", curva: [0.33, 0.33, 0.67, 0.67] },
];

function Profissional({ m, clip }: { m: NoMontar; clip: Clip }) {
  const x = useMovimento(m, clip);
  const [aApontar, setAApontar] = useState(false);
  const { largura, altura } = m.projecto.destino;
  const destino = useMemo<[number, number]>(() => [largura, altura], [largura, altura]);
  const a = x.actual;
  const dura = Math.round(duracaoDoClip(clip));
  const com = (q: Partial<Movimento>): Movimento => ({ ...a!, ...q, por: "davi" });
  const ver = (q: Partial<Movimento>) => a && x.d.ver(comMovimento(com(q)));
  const mudar = (nome: string, q: Partial<Movimento>) => a && x.por(`Câmara: ${nome}`, com(q));
  /** O início anda com o movimento todo; a duração estica o fim. Nunca passa do fim do plano. */
  const comecar = (v: number) => ({ inicio_ms: v, fim_ms: Math.min(dura, v + a!.fim_ms - a!.inicio_ms) });
  return (
    <Seccao nome="Movimento de câmara" aberta>
      <Escolhas m={m} clip={clip} x={x} />
      {a && !daMontagem(a) && x.limite && daParaMexer(x.limite) && (
        <>
          <Cursor id="im-mo-quanto" nome="Tamanho" valor={Math.round(Math.min(a.quanto, x.limite.maximo) * 100)} min={105} max={Math.max(106, Math.round(x.limite.maximo * 100))} unidade="%" neutro={105} aoVer={(v) => ver({ quanto: v / 100 })} aoLargar={(v) => mudar("tamanho", { quanto: v / 100 })} />
          <Cursor id="im-mo-inicio" nome="Começa aos" valor={a.inicio_ms} min={0} max={Math.max(50, dura - 100)} passo={50} unidade=" ms" aoVer={(v) => ver(comecar(v))} aoLargar={(v) => mudar("quando começa", comecar(v))} />
          <Cursor id="im-mo-dura" nome="Dura" valor={a.fim_ms - a.inicio_ms} min={100} max={Math.max(150, dura - a.inicio_ms)} passo={50} unidade=" ms" neutro={100} aoVer={(v) => ver({ fim_ms: a.inicio_ms + v })} aoLargar={(v) => mudar("duração", { fim_ms: a.inicio_ms + v })} />
          <Escolher rotulo="Como arranca e pára" itens={CURVAS} valor={CURVAS.find((c) => JSON.stringify(c.curva) === JSON.stringify(a.curva))?.id ?? null} escolher={(id) => mudar("curva", { curva: CURVAS.find((c) => c.id === id)!.curva })} />
          <Interruptor titulo="Rasto do movimento" detalhe="Como numa câmara a sério, quando anda depressa" ligado={a.desfoque} onMudar={(v) => mudar("rasto", { desfoque: v })} />
          {a.tipo !== "acompanhar" && (
            <div className="corte-linha"><Botao onClick={() => setAApontar(true)}>Escolher o ponto no vídeo</Botao></div>
          )}
          {aApontar && (
            <ApontarNoVisor
              destino={destino} frase="Carrega no que fica no sítio enquanto a câmara se mexe" desistir={() => setAApontar(false)}
              escolher={([u, v], b) => {
                const [cx, cy, l, h] = caixaNoBruto(m.projecto, clip, b ? (u + b[0]) / 2 : u, b ? (v + b[1]) / 2 : v, 0.01);
                setAApontar(false);
                mudar("ponto", { foco: [cx + l / 2, cy + h / 2] });
              }}
            />
          )}
        </>
      )}
    </Seccao>
  );
}
