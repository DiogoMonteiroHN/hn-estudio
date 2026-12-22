// F1 · Linha do tempo editável: dividir no cursor, apagar, aparar e mudar a ordem, com desfazer e refazer.
// O cursor é o do Visor (F4). Teclas: S divide, I e O aparam, Delete apaga, Ctrl+Z e Ctrl+Shift+Z.
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Botao } from "../base/componentes";
import { duracao } from "./api";
import { aparar, apagar, apararNoCursor, clipEm, clipsDeVideo, comClips, dividir, duracaoDoClip, mover } from "./edicao";
import type { Edicao } from "./edicaoDoProjecto";
import type { Clip, Projecto } from "./projecto";
import { cursorDoVisor, moverCursorDoVisor, useCursorDoVisor } from "./visorEventos";

const CORES_CLIPS = ["#E60F7D", "#7C5CFA", "#1F9D8B", "#F29131", "#2F7DE1", "#B0487F"];
const ZOOMS = [1, 2, 4, 8, 16];
/** Menos do que isto (px) é um clique, não um arrasto. */
const ARRASTO_MINIMO = 4;

type Arrasto = { id: string; tipo: "entrada" | "saida" | "mover"; x0: number; dx: number; msPorPx: number };

/** «0:07,4»: os pedaços são curtos e o segundo inteiro não chega para aparar. */
const decimos = (ms: number) => `${duracao(Math.floor(ms / 1000) * 1000)},${Math.floor((ms % 1000) / 100)}`;

export function LinhaDoTempo({ projecto, edicao }: { projecto: Projecto; edicao: Edicao }) {
  const { editar, andar, historico, voltarAoAutomatico } = edicao;
  const [seleccionado, setSeleccionado] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [arrasto, setArrasto] = useState<Arrasto | null>(null);
  const [nota, setNota] = useState<string | null>(null);
  const pista = useRef<HTMLDivElement>(null);

  const clips = clipsDeVideo(projecto);
  const indice = Object.fromEntries(projecto.brutos.map((b, i) => [b.id, i]));
  const brutoDe = (c: Clip) => projecto.brutos[indice[c.bruto_id]];
  const total = Math.max(1, clips.reduce((t, c) => t + duracaoDoClip(c), 0));
  const brutos = projecto.brutos.filter((b) => clips.some((c) => c.bruto_id === b.id));
  const filmado = brutos.reduce((t, b) => t + b.media.duracao_ms, 0);
  const clip = clips.find((c) => c.id === seleccionado);

  const falhou = (e: unknown) => setNota(`Não ficou feito: ${String(e)}`);
  const mudar = (nome: string, f: (v: Clip[], p: Projecto) => Clip[]) => {
    setNota(null);
    editar(nome, (p) => comClips(p, f(clipsDeVideo(p), p), true)).catch(falhou);
  };

  /** O cursor do visor, ou `null` com uma nota a dizer porquê. */
  const noCursor = (): number | null => {
    const c = cursorDoVisor();
    if (c && c.na_linha && c.projecto_id === projecto.id) return c.t_ms;
    setNota("O visor está a mostrar uma sugestão. Carrega em «Voltar à linha do tempo» e põe o cursor no sítio.");
    return null;
  };
  const accoes = {
    dividir: () => {
      const ms = noCursor();
      if (ms === null) return;
      const id = crypto.randomUUID();
      if (!dividir(clips, ms, () => id)) return setNota("O cursor está na ponta do pedaço: não há o que dividir aqui.");
      mudar("Dividir", (v) => dividir(v, ms, () => id) ?? v);
    },
    aparar: (lado: "entrada" | "saida") => {
      const ms = noCursor();
      if (ms === null) return;
      if (!apararNoCursor(clips, ms, lado)) return setNota("O cursor está na ponta do pedaço: não há o que aparar aqui.");
      const inicio = clipEm(clips, ms)?.posicao_ms;
      mudar("Aparar", (v) => apararNoCursor(v, ms, lado) ?? v);
      // «Começa aqui» puxa o resto para trás: o cursor vai com a imagem que se estava a ver.
      if (lado === "entrada" && inicio !== undefined) moverCursorDoVisor(inicio);
    },
    apagar: () => {
      if (!clip) return setNota("Escolhe primeiro um pedaço na linha do tempo.");
      const i = clips.indexOf(clip);
      mudar("Apagar", (v) => apagar(v, clip.id));
      setSeleccionado((clips[i + 1] ?? clips[i - 1])?.id ?? null);
    },
    mover: (sentido: 1 | -1) => {
      if (!clip) return;
      const i = clips.indexOf(clip);
      mudar("Mudar a ordem", (v) => mover(v, clip.id, i + sentido));
    },
    andar: (sentido: "desfazer" | "refazer") => {
      setNota(null);
      if ((sentido === "desfazer" ? historico.feitos : historico.desfeitos).length === 0) return;
      andar(sentido)
        .then((nome) => {
          if (nome === null) setNota("O projecto mudou entretanto por outro lado, por isso já não dá para voltar atrás a partir daqui.");
        })
        .catch(falhou);
    },
  };

  const actuais = useRef(accoes);
  actuais.current = accoes;
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target instanceof HTMLElement ? e.target : null;
      if (e.defaultPrevented || e.altKey || alvo?.closest("input, select, textarea, [contenteditable]")) return;
      const k = e.key.toLowerCase();
      const a = actuais.current;
      const faz = e.ctrlKey || e.metaKey
        ? k === "z" ? () => a.andar(e.shiftKey ? "refazer" : "desfazer") : k === "y" ? () => a.andar("refazer") : null
        : k === "s" ? a.dividir : k === "i" ? () => a.aparar("entrada") : k === "o" ? () => a.aparar("saida") : k === "delete" ? a.apagar : null;
      if (!faz) return;
      e.preventDefault();
      faz();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, []);

  // ── Arrastar: as pontas aparam, o meio muda a ordem ──
  const comecar = (e: PointerEvent<HTMLElement>, c: Clip, tipo: Arrasto["tipo"]) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const largura = pista.current?.getBoundingClientRect().width || 1;
    setSeleccionado(c.id);
    setArrasto({ id: c.id, tipo, x0: e.clientX, dx: 0, msPorPx: total / largura });
  };
  const arrastar = (e: PointerEvent) => arrasto && setArrasto({ ...arrasto, dx: e.clientX - arrasto.x0 });
  const aparado = (v: Clip[], a: Arrasto, p: Projecto): Clip[] => {
    const c = v.find((x) => x.id === a.id);
    const b = c && p.brutos.find((x) => x.id === c.bruto_id);
    if (!c || !b || a.tipo === "mover") return v;
    const ms = a.dx * a.msPorPx * c.velocidade;
    return aparar(v, c.id, a.tipo === "entrada" ? { entrada_ms: c.entrada_ms + ms } : { saida_ms: c.saida_ms + ms }, b.media.duracao_ms);
  };
  const msDe = (x: number) => {
    const r = pista.current?.getBoundingClientRect();
    return r && r.width > 0 ? Math.max(0, Math.min(total, ((x - r.left) / r.width) * total)) : 0;
  };
  /** Onde o pedaço arrastado cai: depois de todos os outros cujo meio fica antes do ponteiro. */
  const destino = (x: number, id: string) => clips.filter((c) => c.id !== id && c.posicao_ms + duracaoDoClip(c) / 2 < msDe(x)).length;
  const largar = (e: PointerEvent) => {
    const a = arrasto;
    setArrasto(null);
    if (!a) return;
    const fim = { ...a, dx: e.clientX - a.x0 };
    if (Math.abs(fim.dx) < ARRASTO_MINIMO) {
      if (a.tipo === "mover") moverCursorDoVisor(Math.round(msDe(e.clientX)));
      return;
    }
    if (a.tipo !== "mover") return mudar("Aparar", (v, p) => aparado(v, fim, p));
    const i = destino(e.clientX, a.id);
    if (clips[i]?.id !== a.id) mudar("Mudar a ordem", (v) => mover(v, a.id, i));
  };

  const vistos = arrasto ? aparado(clips, arrasto, projecto) : clips;
  const aMover = arrasto?.tipo === "mover" && Math.abs(arrasto.dx) >= ARRASTO_MINIMO ? arrasto : null;
  const marca = aMover ? destino(aMover.x0 + aMover.dx, aMover.id) : null;
  const outros = aMover ? clips.filter((c) => c.id !== aMover.id) : [];
  const marcaMs = marca === null ? 0 : marca < outros.length ? outros[marca].posicao_ms : total;
  const pct = (ms: number) => `${(ms / total) * 100}%`;
  const feito = historico.feitos[historico.feitos.length - 1];
  const desfeito = historico.desfeitos[historico.desfeitos.length - 1];

  return (
    <section className="cartao corte-pilha" aria-label="Linha do tempo">
      <div className="corte-linha corte-entre">
        <div>
          <h2>Linha do tempo</h2>
          <div className="mut">
            {duracao(clips.length ? total : 0)} de {duracao(filmado)} filmados · {clips.length} pedaço{clips.length === 1 ? "" : "s"}
            {projecto.linha_do_tempo.editada_a_mao ? " · editada à mão" : ""}
          </div>
        </div>
        <div className="corte-linha">
          <Botao onClick={() => accoes.andar("desfazer")} disabled={!feito} title={feito ? `Desfazer: ${feito.nome} (Ctrl+Z)` : "Nada para desfazer"}>Desfazer</Botao>
          <Botao onClick={() => accoes.andar("refazer")} disabled={!desfeito} title={desfeito ? `Refazer: ${desfeito.nome} (Ctrl+Shift+Z)` : "Nada para refazer"}>Refazer</Botao>
          <Botao onClick={() => setZoom(ZOOMS[ZOOMS.indexOf(zoom) - 1])} disabled={zoom === ZOOMS[0]} aria-label="Ver mais tempo" title="Ver mais tempo">−</Botao>
          <Botao onClick={() => setZoom(ZOOMS[ZOOMS.indexOf(zoom) + 1])} disabled={zoom === ZOOMS[ZOOMS.length - 1]} aria-label="Ver de mais perto" title="Ver de mais perto">+</Botao>
        </div>
      </div>

      <div className="corte-pista-rolo">
        <div
          ref={pista}
          className="corte-pista"
          style={{ width: `${zoom * 100}%` }}
          onPointerDown={(e) => e.button === 0 && moverCursorDoVisor(Math.round(msDe(e.clientX)))}
        >
          {vistos.map((c, i) => (
            <div
              key={c.id}
              role="button"
              tabIndex={0}
              aria-pressed={c.id === seleccionado}
              aria-label={`Pedaço ${i + 1}: ${brutoDe(c)?.nome ?? "?"}, ${decimos(c.entrada_ms)} a ${decimos(c.saida_ms)}`}
              className={"corte-pedaco" + (c.id === seleccionado ? " escolhido" : "") + (c.id === aMover?.id ? " a-mover" : "")}
              style={{
                left: pct(c.posicao_ms),
                width: pct(duracaoDoClip(c)),
                background: CORES_CLIPS[(indice[c.bruto_id] ?? 0) % CORES_CLIPS.length],
                transform: c.id === aMover?.id ? `translateX(${aMover.dx}px)` : undefined,
              }}
              title={`${brutoDe(c)?.nome ?? "?"} · ${decimos(c.entrada_ms)}–${decimos(c.saida_ms)}`}
              onFocus={() => setSeleccionado(c.id)}
              onPointerDown={(e) => comecar(e, c, "mover")}
              onPointerMove={arrastar}
              onPointerUp={largar}
              onPointerCancel={() => setArrasto(null)}
            >
              {(["entrada", "saida"] as const).map((lado) => (
                <span
                  key={lado}
                  className={`corte-ponta ${lado}`}
                  onPointerDown={(e) => comecar(e, c, lado)}
                  onPointerMove={arrastar}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    largar(e);
                  }}
                />
              ))}
              <span className="corte-pedaco-nome">{brutoDe(c)?.nome.replace(/\.[^.]+$/, "")}</span>
            </div>
          ))}
          {marca !== null && <div className="corte-marca" style={{ left: pct(marcaMs) }} />}
          <Cursor projectoId={projecto.id} total={total} />
        </div>
      </div>

      <div className="corte-linha">
        <Botao onClick={accoes.dividir} disabled={clips.length === 0} title="Divide o pedaço no cursor do visor (S)">Dividir no cursor</Botao>
        <Botao onClick={() => accoes.aparar("entrada")} disabled={clips.length === 0} title="O pedaço passa a começar no cursor (I)">Começa aqui</Botao>
        <Botao onClick={() => accoes.aparar("saida")} disabled={clips.length === 0} title="O pedaço passa a acabar no cursor (O)">Acaba aqui</Botao>
        <Botao onClick={() => accoes.mover(-1)} disabled={!clip || clips[0] === clip} title="Troca o pedaço escolhido com o anterior">Passar para antes</Botao>
        <Botao onClick={() => accoes.mover(1)} disabled={!clip || clips[clips.length - 1] === clip} title="Troca o pedaço escolhido com o seguinte">Passar para depois</Botao>
        <Botao onClick={accoes.apagar} disabled={!clip} title="Tira o pedaço escolhido; o bruto não se apaga (Delete)">Apagar pedaço</Botao>
        {projecto.linha_do_tempo.editada_a_mao && (
          <Botao variante="fantasma" onClick={() => { setNota(null); voltarAoAutomatico().catch(falhou); }} title="Monta outra vez só com as sugestões que aceitaste. Dá para desfazer.">
            Voltar ao corte automático
          </Botao>
        )}
      </div>
      {nota && <p className="corte-aviso" role="status">{nota}</p>}
      <div className="corte-linha corte-entre">
        <div className="corte-linha">
          {brutos.map((b) => (
            <span key={b.id} className="corte-legenda-cor">
              <span style={{ background: CORES_CLIPS[(indice[b.id] ?? 0) % CORES_CLIPS.length] }} />
              {b.nome}
            </span>
          ))}
        </div>
        <span className="mut">Arrasta as pontas para aparar e o meio para mudar a ordem.</span>
      </div>
    </section>
  );
}

/** Componente à parte: a tocar, muda a cada imagem. */
function Cursor({ projectoId, total }: { projectoId: string; total: number }) {
  const c = useCursorDoVisor();
  if (!c || !c.na_linha || c.projecto_id !== projectoId) return null;
  return <div className="corte-cursor" style={{ left: `${(Math.min(c.t_ms, total) / total) * 100}%` }} />;
}
