// Imagem · Separador Efeitos. Simples: carrega-se num efeito e fica feito. Profissional: camadas, keyframes, curva do
// movimento, seguir a unha, mistura, pulsar e desfoque. Tudo por plano; onde cada coisa se desenha sai do Rust
// (`imagem/efeitos.rs`), igual para o visor e para o vídeo.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Botao, Interruptor } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { coresDeDestaque, useMarcaDaPeca } from "../capa/marca";
import { clipsDeVideo, duracaoDoClip } from "../corte/edicao";
import type { Camada, Clip, ImagemDoClip, Propriedade, Seguimento } from "../corte/projecto";
import { moverCursorDoVisor, cursorDoVisor, useCursorDoVisor } from "../corte/visorEventos";
import type { NoMontar } from "../montar/contexto";
import { batidasNaLinha } from "../ritmo/ritmo";
import {
  caixaNoBruto, chaveEm, chavesDe, comCurva, comValor, curvaActual, CURVAS, focoDaIa, MISTURAS, moverChave, nomeDoTipo, nova, prendeSe, PROPRIEDADES, TIPOS, trocarChave, valorEm,
  type Curva, type TipoDeEfeito,
} from "./camadas";
import { comImagem, imagemDoClip } from "./doClip";
import { Cursor, Escolher, Seccao, useImagemDoClip, type DoClip } from "./pecas";
import { ApontarNoVisor, PegaNoVisor } from "./SobreOVisor";

const SEM_PLANOS = <div className="montar-vazio"><p>Primeiro o corte: os efeitos põem-se plano a plano, e ainda não há nenhum.</p></div>;

/** O instante do cursor dentro deste plano (ms). A tocar, muda dez vezes por segundo: chega para ler. */
function useTempoNoClip(clip: Clip): number {
  const c = useCursorDoVisor();
  const dentro = Math.max(0, Math.min(duracaoDoClip(clip), (c?.na_linha ? c.t_ms : 0) - clip.posicao_ms));
  return c?.a_tocar ? Math.round(dentro / 100) * 100 : dentro;
}

// ── Seguir a unha ──

type EstadoDoSeguir = { tipo: "parado" } | { tipo: "a_apontar" } | { tipo: "a_seguir" } | { tipo: "erro"; mensagem: string };

/** Segue a unha neste plano e guarda o caminho. Acaba mesmo que se mude de plano ou de separador. */
function useSeguir(m: NoMontar, clip: Clip) {
  const { projecto, edicao } = m;
  const [estado, setEstado] = useState<EstadoDoSeguir>({ tipo: "parado" });
  const vivo = useRef(true);
  useEffect(() => {
    vivo.current = true;
    return () => void (vivo.current = false);
  }, []);
  const correr = async (caixa: [number, number, number, number], partida_ms: number) => {
    const bruto = projecto.brutos.find((b) => b.id === clip.bruto_id);
    if (!bruto) return;
    setEstado({ tipo: "a_seguir" });
    try {
      const seguir = await invoke<Seguimento>("imagem_seguir", { bruto, deMs: Math.min(clip.entrada_ms, partida_ms), ateMs: Math.max(clip.saida_ms, partida_ms + 34), partidaMs: partida_ms, caixa });
      await edicao.editar("Seguir a unha", (p) =>
        comImagem(p, clip.id, (i) => ({ ...i, seguir, camadas: i.camadas.map((c) => (prendeSe(c.tipo) ? { ...c, segue: true } : c)) })),
      );
      if (vivo.current) setEstado({ tipo: "parado" });
    } catch (e) {
      if (vivo.current) setEstado({ tipo: "erro", mensagem: String(e) });
    }
  };
  return {
    estado,
    apontar: () => setEstado({ tipo: "a_apontar" }),
    desistir: () => setEstado({ tipo: "parado" }),
    /** Onde se carregou no vídeo (0 a 1 do quadro), no fotograma que se está a ver. */
    aqui: (x: number, y: number) => {
      const c = cursorDoVisor();
      const ms = c?.bruto_id === clip.bruto_id ? Math.min(clip.saida_ms, Math.max(clip.entrada_ms, c.no_bruto_ms)) : clip.entrada_ms;
      void correr(caixaNoBruto(projecto, clip, x, y), Math.round(ms));
    },
    pelaIa: () => {
      const f = focoDaIa(projecto, clip);
      if (f) void correr(f.caixa, f.ms);
      return Boolean(f);
    },
  };
}
type Seguir = ReturnType<typeof useSeguir>;

function SeguirAUnha({ m, clip, c, s }: { m: NoMontar; clip: Clip; c: DoClip; s: Seguir }) {
  const { seguir } = c.imagem;
  const { largura, altura } = m.projecto.destino;
  const destino = useMemo<[number, number]>(() => [largura, altura], [largura, altura]);
  const naLinha = (ms: number) => ((clip.posicao_ms + (ms - clip.entrada_ms) / clip.velocidade) / 1000).toFixed(1).replace(".", ",");
  const perdida = seguir?.perdida_ms.filter((x) => x >= clip.entrada_ms && x < clip.saida_ms) ?? [];
  return (
    <div className="im-seguir">
      {s.estado.tipo === "a_apontar" && <ApontarNoVisor destino={destino} frase="Carrega em cima da unha" escolher={s.aqui} desistir={s.desistir} />}
      <p className="pequeno" role="status">
        {s.estado.tipo === "a_seguir" ? "A seguir a unha neste plano…"
          : s.estado.tipo === "a_apontar" ? "Carrega na unha, no vídeo. Esc desiste."
          : seguir ? "Está a seguir a unha."
          : "Ainda não sabe onde está a unha: fica ao centro."}
      </p>
      {perdida.length > 0 && s.estado.tipo === "parado" && (
        <p className="corte-aviso">Deixou de ver a unha aos {perdida.map(naLinha).join(" s, ")} s. Vê se fica bem; se não, escolhe-a outra vez noutro momento.</p>
      )}
      {s.estado.tipo === "erro" && <p className="corte-erro" role="alert">Não consegui seguir: {s.estado.mensagem}</p>}
      <div className="corte-linha">
        <Botao disabled={s.estado.tipo === "a_seguir"} onClick={s.apontar}>{seguir ? "Escolher outra vez" : "Escolher a unha no vídeo"}</Botao>
      </div>
    </div>
  );
}

// ── Pôr e tirar ──

/** O que uma camada nova precisa de saber da peça. */
function useNascer(m: NoMontar) {
  const { peca } = useNavegacao();
  const marca = useMarcaDaPeca(peca?.marca ?? m.projecto.peca.marca);
  const cor = coresDeDestaque(marca.tipo === "lida" ? marca.marca : null)[0].hex;
  return (tipo: TipoDeEfeito, clip: Clip, i: ImagemDoClip | null) =>
    nova(tipo, clip, { id: crypto.randomUUID(), segue: Boolean(i?.seguir), batidas: batidasNaLinha(m.projecto).length > 0, cor });
}

const por = (nome: string, c: Camada) => (d: DoClip) => d.guardar(nome, (i) => ({ ...i, camadas: [...i.camadas, c] }));
const tirar = (nome: string, ids: string[]) => (d: DoClip) => d.guardar(nome, (i) => ({ ...i, camadas: i.camadas.filter((x) => !ids.includes(x.id)) }));
const trocar = (id: string, f: (c: Camada) => Camada) => (i: ImagemDoClip): ImagemDoClip => ({ ...i, camadas: i.camadas.map((x) => (x.id === id ? f(x) : x)) });

function TextoDoNome({ camada, d }: { camada: Camada; d: DoClip }) {
  const [texto, setTexto] = useState(camada.texto);
  useEffect(() => setTexto(camada.texto), [camada.texto]);
  const guardar = () => texto.trim() !== camada.texto && d.guardar("Nome do produto", trocar(camada.id, (c) => ({ ...c, texto: texto.trim() })));
  return (
    <label className="im-texto">
      Nome do produto
      <input
        className="campo"
        maxLength={40}
        value={texto}
        placeholder="Por exemplo: HN 123"
        onChange={(e) => {
          setTexto(e.target.value);
          d.ver(trocar(camada.id, (c) => ({ ...c, texto: e.target.value })));
        }}
        onBlur={guardar}
        onKeyDown={(e) => e.key === "Enter" && guardar()}
      />
      {!texto.trim() && <span className="mut pequeno">Escreve o nome para ele aparecer.</span>}
    </label>
  );
}

export function EfeitosSimples(m: NoMontar) {
  return m.clip ? <Simples key={m.clip.id} m={m} clip={m.clip} /> : SEM_PLANOS;
}

function Simples({ m, clip }: { m: NoMontar; clip: Clip }) {
  const d = useImagemDoClip(m);
  const s = useSeguir(m, clip);
  const nascer = useNascer(m);
  const { camadas } = d.imagem;
  const de = (tipo: string) => camadas.filter((c) => c.tipo === tipo && c.ligada);
  const nome = de("nome")[0];
  const presos = camadas.some((c) => prendeSe(c.tipo) && c.ligada);
  const semBatidas = useMemo(() => batidasNaLinha(m.projecto).length === 0, [m.projecto]);
  const carregar = (tipo: TipoDeEfeito, titulo: string) => {
    const ha = de(tipo);
    if (ha.length > 0) return tirar(`Tirar: ${titulo.toLowerCase()}`, ha.map((c) => c.id))(d);
    por(titulo, nascer(tipo, clip, d.imagem))(d);
    // A IA já disse onde está a unha: segue-se sem perguntar. Senão, o Davi carrega nela.
    if (prendeSe(tipo) && !d.imagem.seguir && s.estado.tipo === "parado") s.pelaIa();
    if (!tipo.startsWith("zoom")) moverCursorDoVisor(clip.posicao_ms + Math.min(900, duracaoDoClip(clip) / 2));
  };
  return (
    <section className="cartao im-cartao" aria-label="Efeitos deste plano">
      <div>
        <h2>Efeitos deste plano</h2>
        <p className="mut pequeno">Carrega num efeito para o pôr ou tirar.</p>
      </div>
      <div className="im-efeitos" role="group" aria-label="Efeitos">
        {TIPOS.map((t) => (
          <button key={t.id} type="button" aria-pressed={de(t.id).length > 0} onClick={() => carregar(t.id, t.nome)}>
            <b>{t.nome}</b>
            <span>{t.id === "zoom" && semBatidas ? "Aproxima devagar (com música, pulsa na batida)" : t.frase}</span>
          </button>
        ))}
      </div>
      {nome && <TextoDoNome key={nome.id} camada={nome} d={d} />}
      {presos && <SeguirAUnha m={m} clip={clip} c={d} s={s} />}
      {d.nota && <p className="corte-aviso" role="status">{d.nota}</p>}
    </section>
  );
}

// ── Profissional ──

// A camada escolhida, partilhada entre o painel e os losangos por baixo da linha do tempo.
let escolhida: { clip: string; id: string } | null = null;
let abertos = 0;
const aOuvir = new Set<() => void>();
const avisar = () => aOuvir.forEach((f) => f());
const ouvir = (f: () => void) => {
  aOuvir.add(f);
  return () => void aOuvir.delete(f);
};
const escolher = (clip: string, id: string) => {
  escolhida = { clip, id };
  avisar();
};
const useEscolhida = (clip: Clip, camadas: Camada[]) => {
  const e = useSyncExternalStore(ouvir, () => escolhida);
  return camadas.find((c) => e?.clip === clip.id && c.id === e.id) ?? camadas[camadas.length - 1];
};

export function EfeitosProfissional(m: NoMontar) {
  useEffect(() => {
    abertos++;
    avisar();
    return () => {
      abertos--;
      avisar();
    };
  }, []);
  return m.clip ? <Profissional key={m.clip.id} m={m} clip={m.clip} /> : SEM_PLANOS;
}

function Profissional({ m, clip }: { m: NoMontar; clip: Clip }) {
  const d = useImagemDoClip(m);
  const s = useSeguir(m, clip);
  const nascer = useNascer(m);
  const { camadas } = d.imagem;
  const camada = useEscolhida(clip, camadas);
  const clips = clipsDeVideo(m.projecto);
  const juntar = (tipo: TipoDeEfeito) => {
    const c = nascer(tipo, clip, d.imagem);
    escolher(clip.id, c.id);
    por(nomeDoTipo(tipo), c)(d);
    if (prendeSe(tipo) && !d.imagem.seguir && s.estado.tipo === "parado") s.pelaIa();
  };
  const trocarDeSitio = (id: string, para: 1 | -1) =>
    d.guardar("Ordem das camadas", (i) => {
      const v = [...i.camadas];
      const n = v.findIndex((c) => c.id === id);
      if (n + para < 0 || n + para >= v.length) return i;
      [v[n], v[n + para]] = [v[n + para], v[n]];
      return { ...i, camadas: v };
    });
  return (
    <div className="im-coluna">
      <p className="mut pequeno">Plano {clips.findIndex((x) => x.id === clip.id) + 1} de {clips.length}. A camada de cima da lista fica por cima no vídeo.</p>
      <ul className="im-camadas" aria-label="Camadas">
        {[...camadas].reverse().map((c) => (
          <li key={c.id}>
            <button type="button" className="im-camada" aria-pressed={c.id === camada?.id} onClick={() => escolher(clip.id, c.id)}>
              {nomeDoTipo(c.tipo)}{c.tipo === "nome" && c.texto ? `: ${c.texto}` : ""}{c.ligada ? "" : " (escondida)"}
            </button>
            <button type="button" className="im-icone" aria-label={`${nomeDoTipo(c.tipo)}: para cima`} disabled={c === camadas[camadas.length - 1]} onClick={() => trocarDeSitio(c.id, 1)}>↑</button>
            <button type="button" className="im-icone" aria-label={`${nomeDoTipo(c.tipo)}: para baixo`} disabled={c === camadas[0]} onClick={() => trocarDeSitio(c.id, -1)}>↓</button>
          </li>
        ))}
      </ul>
      <label className="im-escolha">
        <span className="so-leitor">Juntar camada</span>
        <select className="campo" value="" onChange={(e) => e.target.value && juntar(e.target.value as TipoDeEfeito)}>
          <option value="">Juntar uma camada…</option>
          {TIPOS.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
        </select>
      </label>
      {camada && <DaCamada key={camada.id} m={m} clip={clip} d={d} s={s} camada={camada} />}
      {d.nota && <p className="corte-aviso" role="status">{d.nota}</p>}
    </div>
  );
}

function DaCamada({ m, clip, d, s, camada }: { m: NoMontar; clip: Clip; d: DoClip; s: Seguir; camada: Camada }) {
  const t = useTempoNoClip(clip);
  const nome = nomeDoTipo(camada.tipo);
  const imagem_ms = 1000 / (m.projecto.destino.fps || 30);
  const guardar = (f: (c: Camada) => Camada, oque = nome) => d.guardar(oque, trocar(camada.id, f));
  const ver = (f: (c: Camada) => Camada) => d.ver(trocar(camada.id, f));
  const { largura, altura } = m.projecto.destino;
  const destino = useMemo<[number, number]>(() => [largura, altura], [largura, altura]);
  const solta = camada.tipo === "brilho" || camada.tipo === "nome";
  /** O flash enche o quadro: só se lhe muda a opacidade. */
  const propriedades = camada.tipo === "flash" ? PROPRIEDADES.filter((p) => p.id === "opacidade") : camada.tipo === "po" ? PROPRIEDADES.filter((p) => p.id !== "rotacao")
    : camada.tipo === "zoom" ? PROPRIEDADES.filter((p) => p.id !== "opacidade") : PROPRIEDADES;
  const arrastada = (dx: number, dy: number) => (c: Camada) => comValor(comValor(c, "x", t, valorEm(c, "x", t) + dx), "y", t, valorEm(c, "y", t) + dy);
  const curva = curvaActual(camada);
  return (
    <>
      <div className="corte-linha">
        <Botao onClick={() => guardar((c) => ({ ...c, ligada: !c.ligada }), camada.ligada ? "Esconder camada" : "Mostrar camada")}>{camada.ligada ? "Esconder" : "Mostrar"}</Botao>
        <Botao variante="fantasma" onClick={() => tirar(`Tirar: ${nome.toLowerCase()}`, [camada.id])(d)}>Tirar camada</Botao>
      </div>
      {camada.tipo === "nome" && <TextoDoNome camada={camada} d={d} />}
      {solta && camada.ligada && (
        <PegaNoVisor camada={d.imagem.camadas.indexOf(camada)} destino={destino} nome={nome} aoVer={(dx, dy) => ver(arrastada(dx, dy))}
          aoLargar={(dx, dy) => (dx || dy ? guardar(arrastada(dx, dy), `Mover: ${nome.toLowerCase()}`) : d.parar())} />
      )}
      <Seccao nome="Propriedades" aberta>
        {propriedades.map((p) => (
          <div key={p.id} className="im-propriedade">
            <Losango camada={camada} p={p.id} nome={p.nome} t={t} imagem_ms={imagem_ms} carregar={() => guardar((c) => trocarChave(c, p.id, t), `Keyframe: ${p.nome.toLowerCase()}`)} />
            <Cursor id={`im-ef-${p.id}`} nome={p.nome} valor={Math.round(valorEm(camada, p.id, t))} min={p.min} max={p.max} unidade={p.unidade} neutro={p.normal}
              aoVer={(v) => ver((c) => comValor(c, p.id, t, v))} aoLargar={(v) => guardar((c) => comValor(c, p.id, t, v), `${nome}: ${p.nome.toLowerCase()}`)} />
          </div>
        ))}
        <p className="mut pequeno">O losango guarda o valor neste instante. Com dois ou mais, o valor muda de um para o outro.{solta ? " Também podes arrastar no vídeo." : ""}</p>
      </Seccao>
      <Seccao nome="Curva do movimento">
        <Escolher rotulo="Curva" itens={CURVAS} valor={CURVAS.find((x) => JSON.stringify(x.curva) === JSON.stringify(curva))?.id ?? null}
          escolher={(id) => guardar((c) => comCurva(c, CURVAS.find((x) => x.id === id)!.curva), "Curva do movimento")} />
        <EditorDaCurva curva={curva ?? [0.33, 0.33, 0.67, 0.67]} aoVer={(b) => ver((c) => comCurva(c, b))} aoLargar={(b) => guardar((c) => comCurva(c, b), "Curva do movimento")} />
      </Seccao>
      <Seccao nome={camada.tipo === "zoom" || camada.tipo === "flash" ? "Ligar à música" : "Seguir e misturar"}>
        {solta && (
          <>
            <Interruptor ligado={camada.segue} onMudar={(sim) => guardar((c) => ({ ...c, segue: sim }), "Seguir a unha")} titulo="Seguir a unha" />
            {camada.segue && <SeguirAUnha m={m} clip={clip} c={d} s={s} />}
          </>
        )}
        {camada.tipo !== "zoom" && (
          <label className="im-escolha">
            <span>Modo de mistura</span>
            <select className="campo" value={camada.mistura} onChange={(e) => guardar((c) => ({ ...c, mistura: e.target.value }), "Modo de mistura")}>
              {MISTURAS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
            </select>
          </label>
        )}
        {camada.tipo !== "flash" && (
          <Cursor id="im-ef-pulsar" nome="Pulsar com a batida" valor={camada.pulsar} min={0} max={40} unidade="%"
            aoVer={(v) => ver((c) => ({ ...c, pulsar: v }))} aoLargar={(v) => guardar((c) => ({ ...c, pulsar: v }), "Pulsar com a batida")} />
        )}
        {camada.tipo !== "flash" && batidasNaLinha(m.projecto).length === 0 && <p className="mut pequeno">Ainda não há batidas contadas: escolhe uma música no Som para isto pulsar.</p>}
        {solta && <Interruptor ligado={camada.desfoque} onMudar={(sim) => guardar((c) => ({ ...c, desfoque: sim }), "Desfoque de movimento")} titulo="Desfoque de movimento" />}
      </Seccao>
    </>
  );
}

function Losango({ camada, p, nome, t, imagem_ms, carregar }: { camada: Camada; p: Propriedade; nome: string; t: number; imagem_ms: number; carregar: () => void }) {
  const aqui = Boolean(chaveEm(camada, p, t, imagem_ms));
  const texto = `${aqui ? "Tirar" : "Pôr"} keyframe em ${nome.toLowerCase()}`;
  return (
    <button type="button" className="im-losango" data-aqui={aqui} data-tem={chavesDe(camada, p).length > 0} aria-label={texto} title={texto} onClick={carregar}>
      <i />
    </button>
  );
}

function EditorDaCurva({ curva, aoVer, aoLargar }: { curva: Curva; aoVer: (b: Curva) => void; aoLargar: (b: Curva) => void }) {
  const [aMexer, setAMexer] = useState<Curva | null>(null);
  const b = aMexer ?? curva;
  const qual = useRef<0 | 1>(0);
  const [X, Y] = [(v: number) => 20 + v * 160, (v: number) => 175 - v * 95];
  const onde = (e: PointerEvent<SVGSVGElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [(((e.clientX - r.left) / r.width) * 200 - 20) / 160, (175 - ((e.clientY - r.top) / r.height) * 210) / 95];
  };
  const mexer = (e: PointerEvent<SVGSVGElement>) => {
    const [x, y] = onde(e);
    const entre = (v: number, a: number, z: number) => Math.round(Math.max(a, Math.min(z, v)) * 100) / 100;
    const n = [...b] as Curva;
    n[qual.current * 2] = entre(x, 0, 1);
    n[qual.current * 2 + 1] = entre(y, -0.25, 1.65);
    setAMexer(n);
    aoVer(n);
  };
  const acabar = () => {
    if (aMexer) aoLargar(aMexer);
    setAMexer(null);
  };
  return (
    <svg
      className="im-bezier"
      viewBox="0 0 200 210"
      role="img"
      aria-label="Curva do movimento: arrasta os dois pontos"
      onPointerDown={(e) => {
        const [x, y] = onde(e);
        qual.current = Math.hypot(b[0] - x, b[1] - y) <= Math.hypot(b[2] - x, b[3] - y) ? 0 : 1;
        e.currentTarget.setPointerCapture(e.pointerId);
        mexer(e);
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && mexer(e)}
      onPointerUp={acabar}
      onPointerCancel={acabar}
    >
      <path d="M20 175H180M20 80H180" stroke="var(--border)" />
      <path d={`M${X(0)} ${Y(0)}L${X(b[0])} ${Y(b[1])}M${X(1)} ${Y(1)}L${X(b[2])} ${Y(b[3])}`} stroke="var(--mut)" />
      <path d={`M${X(0)} ${Y(0)}C${X(b[0])} ${Y(b[1])} ${X(b[2])} ${Y(b[3])} ${X(1)} ${Y(1)}`} fill="none" stroke="var(--brand)" strokeWidth="3" />
      {[0, 1].map((k) => <circle key={k} cx={X(b[k * 2])} cy={Y(b[k * 2 + 1])} r="8" fill="var(--card)" stroke="var(--brand)" strokeWidth="2.5" />)}
    </svg>
  );
}

// ── Os losangos, por baixo da linha do tempo ──

/** Só aparece com os Efeitos em Profissional abertos. */
export function LinhaDosEfeitos(m: NoMontar) {
  const aberto = useSyncExternalStore(ouvir, () => abertos > 0);
  const camadas = m.clip ? (imagemDoClip(m.projecto, m.clip.id)?.camadas ?? []) : [];
  if (!aberto || !m.clip || camadas.length === 0) return null;
  return <Pistas key={m.clip.id} m={m} clip={m.clip} camadas={camadas} />;
}

function Pistas({ m, clip, camadas }: { m: NoMontar; clip: Clip; camadas: Camada[] }) {
  const d = useImagemDoClip(m);
  const camada = useEscolhida(clip, camadas);
  const dura = duracaoDoClip(clip);
  const t = useTempoNoClip(clip);
  const [aMexer, setAMexer] = useState<Camada | null>(null);
  const ir = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    moverCursorDoVisor(clip.posicao_ms + Math.max(0, Math.min(0.999, (e.clientX - r.left) / r.width)) * dura);
  };
  type DaPropriedade = (typeof PROPRIEDADES)[number];
  const linhas = [...camadas].reverse().flatMap((c): { c: Camada; p: DaPropriedade | null; animadas: DaPropriedade[] }[] => {
    const actual = aMexer?.id === c.id ? aMexer : c;
    const animadas = PROPRIEDADES.filter((p) => chavesDe(actual, p.id).length > 0);
    if (c.id !== camada?.id) return [{ c: actual, p: null, animadas }];
    return [{ c: actual, p: null, animadas: [] }, ...animadas.map((p) => ({ c: actual, p, animadas: [p] }))];
  });
  return (
    <div className="im-pistas" style={{ ["--t" as string]: `${(t / dura) * 100}%` }}>
      {linhas.map(({ c, p, animadas }) => (
        <div key={`${c.id}-${p?.id ?? ""}`} className="im-pista" data-escolhida={c.id === camada?.id}>
          {p ? <span>{p.curto}</span> : <button type="button" onClick={() => escolher(clip.id, c.id)}>{nomeDoTipo(c.tipo)}</button>}
          <div className="im-faixa" onPointerDown={(e) => e.target === e.currentTarget && ir(e)}>
            {animadas.flatMap((q) =>
              chavesDe(c, q.id).map((k, n) => (
                <button
                  key={`${q.id}-${n}`}
                  type="button"
                  className="im-chave"
                  style={{ left: `${Math.max(0, Math.min(100, (k.tempo_ms / dura) * 100))}%` }}
                  title={`${q.nome}: ${Math.round(k.valor)}${q.unidade} aos ${(k.tempo_ms / 1000).toFixed(2).replace(".", ",")} s`}
                  aria-label={`${q.nome}, keyframe ${n + 1}: ${Math.round(k.valor)}${q.unidade}. As setas mudam o tempo.`}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    escolher(clip.id, c.id);
                  }}
                  onPointerMove={(e) => {
                    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                    const r = e.currentTarget.parentElement!.getBoundingClientRect();
                    const novo = moverChave(c, q.id, n, ((e.clientX - r.left) / r.width) * dura, dura);
                    setAMexer(novo);
                    d.ver(trocar(c.id, () => novo));
                  }}
                  onPointerUp={() => {
                    if (aMexer) d.guardar("Mover keyframe", trocar(aMexer.id, () => aMexer));
                    setAMexer(null);
                  }}
                  onKeyDown={(e) => {
                    const s = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
                    if (!s) return;
                    e.preventDefault();
                    e.stopPropagation();
                    d.guardar("Mover keyframe", trocar(c.id, (x) => moverChave(x, q.id, n, k.tempo_ms + s * 40, dura)));
                  }}
                />
              )),
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

