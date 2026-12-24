// F1 · Linha do tempo editável: dividir no cursor, apagar, aparar e mudar a ordem, (desfazer e refazer são do topo do Montar).
// O cursor é o do Visor (F4). Teclas: S divide, I e O aparam, Delete apaga.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type RefObject } from "react";
import { Botao } from "../base/componentes";
import { duracao } from "./api";
import { aparar, apagar, apararNoCursor, clipEm, clipsDeVideo, comClips, dividir, duracaoDoClip, mover } from "./edicao";
import { eNeutra } from "./corDoClip";
import type { Edicao } from "./edicaoDoProjecto";
import { Miniaturas } from "./Miniaturas";
import { nomeDoPlano } from "./nomeDoPlano";
import type { Clip, Projecto } from "./projecto";
import { LONGO_MS } from "../aula/aula";
import { imagemDoPlano, vista as camaraQueSeVe, vistas } from "../camaras/camaras";
import { temCamaras } from "../camaras/toque";
import { VistaGeral } from "../aula/VistaGeral";
import { MarcasDoEspectador } from "../versoes/MarcasDoEspectador";
import { PistaDasBatidas } from "../ritmo/Batidas"; // ritmo
import "../camaras/camaras.css";
import { cursorDoVisor, moverCursorDoVisor, useCopiasProntas, useCursorDoVisor } from "./visorEventos";

const ZOOMS = [1, 2, 4, 8, 16];
/** Num vídeo longo o zoom conta-se pelo tempo à vista: tudo, 15 min, 5 min, 90 s (assim se abre) e 30 s. */
const JANELAS_MS = [Infinity, 15 * 60_000, 5 * 60_000, 90_000, 30_000];
const JANELA_AO_ABRIR = 3;
/** Menos do que isto (px) é um clique, não um arrasto. */
const ARRASTO_MINIMO = 4;

type Arrasto = { id: string; tipo: "entrada" | "saida" | "mover"; x0: number; dx: number; msPorPx: number };

/** «0:07,4»: os pedaços são curtos e o segundo inteiro não chega para aparar. */
const decimos = (ms: number) => `${duracao(Math.floor(ms / 1000) * 1000)},${Math.floor((ms % 1000) / 100)}`;

export function LinhaDoTempo({ projecto, edicao, profissional }: { projecto: Projecto; edicao: Edicao; profissional: boolean }) {
  const { editar, voltarAoAutomatico } = edicao;
  const [seleccionado, setSeleccionado] = useState<string | null>(null);
  const [mais, setMais] = useState(false);
  const copias = useCopiasProntas();
  const [zoomCurto, setZoomCurto] = useState(0);
  const [zoomLongo, setZoomLongo] = useState(JANELA_AO_ABRIR);
  const [arrasto, setArrasto] = useState<Arrasto | null>(null);
  const [nota, setNota] = useState<string | null>(null);
  const pista = useRef<HTMLDivElement>(null);
  const rolo = useRef<HTMLDivElement>(null);

  const clips = clipsDeVideo(projecto);
  const indice = Object.fromEntries(projecto.brutos.map((b, i) => [b.id, i]));
  const brutoDe = (c: Clip) => projecto.brutos[indice[c.bruto_id]];
  const nomeDe = (id: string) => projecto.brutos[indice[id]]?.nome ?? "?";
  const total = Math.max(1, clips.reduce((t, c) => t + duracaoDoClip(c), 0));
  const longo = total >= LONGO_MS;
  const [grau, setGrau, graus] = longo ? [zoomLongo, setZoomLongo, JANELAS_MS.length] : [zoomCurto, setZoomCurto, ZOOMS.length];
  const zoom = longo ? Math.max(1, total / JANELAS_MS[grau]) : ZOOMS[grau];
  const vista = useVista(rolo, total, zoom);
  const brutos = projecto.brutos.filter((b) => clips.some((c) => c.bruto_id === b.id));
  const filmado = brutos.reduce((t, b) => t + b.media.duracao_ms, 0);
  const clip = clips.find((c) => c.id === seleccionado);

  // Várias câmaras: que câmara se vê em cada plano. Com uma só, nada disto existe.
  const variasCamaras = useMemo(() => temCamaras(projecto), [projecto]);
  const camaraDe = (c: Clip) => {
    const v = variasCamaras && !c.por_cima ? camaraQueSeVe(projecto, c) : null;
    return v && { nome: v.nome, numero: vistas(projecto, c).findIndex((x) => x.camara === v.camara) + 1 };
  };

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
  };

  const actuais = useRef(accoes);
  actuais.current = accoes;
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const alvo = e.target instanceof HTMLElement ? e.target : null;
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || alvo?.closest("input, select, textarea, [contenteditable]")) return;
      const k = e.key.toLowerCase();
      const a = actuais.current;
      const faz = k === "s" ? a.dividir : k === "i" ? () => a.aparar("entrada") : k === "o" ? () => a.aparar("saida") : k === "delete" ? a.apagar : null;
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
    const deCima = c.por_cima && p.brutos.find((x) => x.id === c.por_cima!.bruto_id)?.media.duracao_ms;
    return aparar(v, c.id, a.tipo === "entrada" ? { entrada_ms: c.entrada_ms + ms } : { saida_ms: c.saida_ms + ms }, b.media.duracao_ms, deCima ?? undefined);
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
  // Só se desenha o que está à vista e um pouco de cada lado: uma aula tem centenas de pedaços.
  const margem = vista.ate - vista.de;
  const perto = (c: Clip) => c.id === arrasto?.id || (c.posicao_ms < vista.ate + margem && c.posicao_ms + duracaoDoClip(c) > vista.de - margem);

  return (
    <section className="cartao corte-pilha" aria-label="Linha do tempo">
      <div className="corte-linha corte-entre">
        <div>
          <h2>Linha do tempo</h2>
          <div className="mut">
            {clips.length} plano{clips.length === 1 ? "" : "s"}, {duracao(clips.length ? total : 0)} de {duracao(filmado)} filmados
            {projecto.linha_do_tempo.editada_a_mao ? ". Mexeste tu nos cortes." : ""}
          </div>
        </div>
        <div className="corte-linha">
          {clip && (
            <>
              <Botao onClick={() => accoes.mover(-1)} disabled={clips[0] === clip} title="Troca o pedaço escolhido com o anterior">Passar para antes</Botao>
              <Botao onClick={() => accoes.mover(1)} disabled={clips[clips.length - 1] === clip} title="Troca o pedaço escolhido com o seguinte">Passar para depois</Botao>
              <Botao onClick={accoes.apagar} title="Tira o pedaço escolhido; o bruto não se apaga (Delete)">Apagar pedaço</Botao>
            </>
          )}
          <Botao onClick={accoes.dividir} disabled={clips.length === 0} title="Divide o pedaço no cursor do visor (S)">Dividir no cursor</Botao>
          {(mais || profissional) && (
            <>
              <Botao onClick={() => accoes.aparar("entrada")} disabled={clips.length === 0} title="O pedaço passa a começar no cursor (I)">Começa aqui</Botao>
              <Botao onClick={() => accoes.aparar("saida")} disabled={clips.length === 0} title="O pedaço passa a acabar no cursor (O)">Acaba aqui</Botao>
              <Botao onClick={() => setGrau(grau - 1)} disabled={grau === 0} aria-label="Ver mais tempo" title="Ver mais tempo">−</Botao>
              <Botao onClick={() => setGrau(grau + 1)} disabled={grau === graus - 1} aria-label="Ver de mais perto" title="Ver de mais perto">+</Botao>
              {projecto.linha_do_tempo.editada_a_mao && (
                <Botao variante="fantasma" onClick={() => { setNota(null); voltarAoAutomatico().catch(falhou); }} title="Monta outra vez só com as sugestões que aceitaste. Dá para desfazer.">
                  Voltar ao corte automático
                </Botao>
              )}
            </>
          )}
          {!profissional && <Botao variante="fantasma" aria-expanded={mais} onClick={() => setMais(!mais)}>{mais ? "Menos" : "Mais"}</Botao>}
        </div>
      </div>

      {longo && <VistaGeral projecto={projecto} total={total} vista={vista} />}
      <div className="corte-pista-rolo" ref={rolo}>
        <SeguirOCursor projectoId={projecto.id} total={total} zoom={zoom} rolo={rolo} />
        <div
          ref={pista}
          className="corte-pista"
          title="Arrasta as pontas para aparar e o meio para mudar a ordem"
          style={{ width: `${zoom * 100}%` }}
          onPointerDown={(e) => e.button === 0 && moverCursorDoVisor(Math.round(msDe(e.clientX)))}
        >
          {vistos.map((c, i) => {
            if (!perto(c)) return null;
            const camara = camaraDe(c);
            const imagem = imagemDoPlano(projecto, c);
            return (
            <div
              key={c.id}
              role="button"
              tabIndex={0}
              aria-pressed={c.id === seleccionado}
              aria-label={`Pedaço ${i + 1}: ${brutoDe(c)?.nome ?? "?"}, ${decimos(c.entrada_ms)} a ${decimos(c.saida_ms)}${camara ? `, câmara ${camara.numero}: ${camara.nome}` : ""}${c.por_cima ? `, por cima: ${nomeDe(c.por_cima.bruto_id)}` : ""}`}
              data-cor={eNeutra(c.cor) ? undefined : "ajustada"}
              className={"corte-pedaco" + (c.id === seleccionado ? " escolhido" : "") + (c.id === aMover?.id ? " a-mover" : "")}
              style={{
                left: pct(c.posicao_ms),
                width: pct(duracaoDoClip(c)),
                transform: c.id === aMover?.id ? `translateX(${aMover.dx}px)` : undefined,
              }}
              title={`${brutoDe(c)?.nome ?? "?"} · ${decimos(c.entrada_ms)}–${decimos(c.saida_ms)}${camara ? ` · Câmara ${camara.numero}: ${camara.nome}` : ""}${c.por_cima ? ` · Por cima: ${nomeDe(c.por_cima.bruto_id)}` : ""}`}
              onFocus={() => setSeleccionado(c.id)}
              onPointerDown={(e) => comecar(e, c, "mover")}
              onPointerMove={arrastar}
              onPointerUp={largar}
              onPointerCancel={() => setArrasto(null)}
            >
              <Miniaturas url={copias[imagem.bruto_id]} entrada_ms={imagem.entrada_ms} saida_ms={imagem.saida_ms} />
              {camara && <span className="camara-numero" data-camara={camara.numero}>{camara.numero}</span>}
              {c.por_cima && <span className="camara-numero por-cima">por cima</span>}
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
              <span className="corte-pedaco-nome">{nomeDoPlano(projecto, c)}</span>
              {!eNeutra(c.cor) && <span className="corte-pedaco-cor" title="Com a cor ajustada" />}
            </div>
            );
          })}
          {marca !== null && <div className="corte-marca" style={{ left: pct(marcaMs) }} />}
          <MarcasDoEspectador projecto={projecto} total={total} />
          <Cursor projectoId={projecto.id} total={total} />
        </div>
        <PistaDasBatidas projecto={projecto} total={total} largura={`${zoom * 100}%`} />
      </div>

      {nota && <p className="corte-aviso" role="status">{nota}</p>}
    </section>
  );
}

/** De quando a quando se vê na pista, em ms. */
function useVista(rolo: RefObject<HTMLDivElement>, total: number, zoom: number) {
  const [vista, setVista] = useState({ de: 0, ate: total });
  const medir = useCallback(() => {
    const r = rolo.current;
    if (!r || r.scrollWidth === 0) return;
    const de = (r.scrollLeft / r.scrollWidth) * total;
    const ate = ((r.scrollLeft + r.clientWidth) / r.scrollWidth) * total;
    setVista((v) => (v.de === de && v.ate === ate ? v : { de, ate }));
  }, [rolo, total]);
  useLayoutEffect(medir, [medir, zoom]);
  useEffect(() => {
    const r = rolo.current;
    if (!r) return;
    const tamanho = new ResizeObserver(medir);
    tamanho.observe(r);
    r.addEventListener("scroll", medir, { passive: true });
    return () => {
      tamanho.disconnect();
      r.removeEventListener("scroll", medir);
    };
  }, [rolo, medir]);
  return vista;
}

/** Com zoom, a pista vai atrás do cursor quando ele sai do que está à vista. Rolar à mão não o traz de volta. */
function SeguirOCursor({ projectoId, total, zoom, rolo }: { projectoId: string; total: number; zoom: number; rolo: RefObject<HTMLDivElement> }) {
  const c = useCursorDoVisor();
  const t = c?.na_linha && c.projecto_id === projectoId ? c.t_ms : null;
  useLayoutEffect(() => {
    const r = rolo.current;
    if (!r || t === null || zoom <= 1) return;
    const x = (t / total) * r.scrollWidth;
    if (x < r.scrollLeft || x > r.scrollLeft + r.clientWidth) r.scrollLeft = x - r.clientWidth * 0.2;
  }, [t, total, zoom, rolo]);
  return null;
}

/** Componente à parte: a tocar, muda a cada imagem. */
function Cursor({ projectoId, total }: { projectoId: string; total: number }) {
  const c = useCursorDoVisor();
  if (!c || !c.na_linha || c.projecto_id !== projectoId) return null;
  return <div className="corte-cursor" style={{ left: `${(Math.min(c.t_ms, total) / total) * 100}%` }} />;
}
