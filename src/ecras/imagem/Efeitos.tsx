// Imagem · Separador Efeitos. Simples: carrega-se num efeito e fica feito. Profissional: camadas, keyframes, curva do
// movimento, seguir o assunto, mistura, pulsar e desfoque. Tudo por plano; onde cada coisa se desenha sai do Rust
// (`imagem/efeitos.rs`), igual para o visor e para o vídeo.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Botao, Interruptor } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { coresDeDestaque, useMarcaDaPeca } from "../capa/marca";
import { clipsDeVideo, duracaoDoClip } from "../corte/edicao";
import type { Camada, Clip, ImagemDoClip, MascaraDoEfeito, Propriedade, Seguimento } from "../corte/projecto";
import { moverCursorDoVisor, cursorDoVisor, useCursorDoVisor } from "../corte/visorEventos";
import type { NoMontar } from "../montar/contexto";
import { batidasNaLinha } from "../ritmo/ritmo";
import {
  caixaNoBruto, chaveEm, chavesDe, comCurva, comValor, curvaActual, CURVAS, desvioNoVideo, MISTURAS, moverChave, nomeDoTipo, nova, prendeSe, PROPRIEDADES, TIPOS, trocarChave, valorEm, zonaDoReflexo,
  type Curva, type TipoDeEfeito,
} from "./camadas";
import { nomes, separado } from "../camadas/valores";
import { dadosDe, sugestaoDe } from "./assunto";
import { comImagem, imagemDoClip } from "./doClip";
import { Cursor, Escolher, Losango, Seccao, useImagemDoClip, useTempoNoClip, planoVisto, type DoClip } from "./pecas";
import { SeguirOAssunto, useSeguir, type Seguir } from "./Seguir";
import { seguirDe } from "./valoresDaLuz";
import { centroDaCamada, PegaNoVisor } from "./SobreOVisor";

const SEM_PLANOS = <div className="montar-vazio"><p>Primeiro o corte: os efeitos põem-se plano a plano, e ainda não há nenhum.</p></div>;

// ── Pôr e tirar ──

/** O que uma camada nova precisa de saber da peça. */
function useNascer(m: NoMontar) {
  const { peca } = useNavegacao();
  const marca = useMarcaDaPeca(peca?.marca ?? m.projecto.peca.marca);
  const cor = coresDeDestaque(marca.tipo === "lida" ? marca.marca : null)[0].hex;
  return (tipo: TipoDeEfeito, clip: Clip, i: ImagemDoClip | null, desvio?: [number, number]) =>
    nova(tipo, clip, { id: crypto.randomUUID(), desvio, segue: Boolean(i?.seguir), batidas: batidasNaLinha(m.projecto).length > 0, cor, separado: separado(i?.separacao) });
}

const por = (nome: string, c: Camada) => (d: DoClip) => d.guardar(nome, (i) => ({ ...i, camadas: [...i.camadas, c] }));
const tirar = (nome: string, ids: string[]) => (d: DoClip) => d.guardar(nome, (i) => ({ ...i, camadas: i.camadas.filter((x) => !ids.includes(x.id)) }));
const trocar = (id: string, f: (c: Camada) => Camada) => (i: ImagemDoClip): ImagemDoClip => ({ ...i, camadas: i.camadas.map((x) => (x.id === id ? f(x) : x)) });

const comTexto = (c: Camada) => c.tipo === "nome" || c.tipo === "titulo";

function TextoDoNome({ camada, d }: { camada: Camada; d: DoClip }) {
  const [texto, setTexto] = useState(camada.texto);
  useEffect(() => setTexto(camada.texto), [camada.texto]);
  const oque = nomeDoTipo(camada.tipo);
  const guardar = () => texto.trim() !== camada.texto && d.guardar(oque, trocar(camada.id, (c) => ({ ...c, texto: texto.trim() })));
  return (
    <label className="im-texto">
      {oque}
      <input
        className="campo"
        maxLength={40}
        value={texto}
        placeholder={camada.tipo === "titulo" ? "Por exemplo: NOVO" : "Por exemplo: HN 123"}
        onChange={(e) => {
          setTexto(e.target.value);
          d.ver(trocar(camada.id, (c) => ({ ...c, texto: e.target.value })));
        }}
        onBlur={guardar}
        onKeyDown={(e) => e.key === "Enter" && guardar()}
      />
      {!texto.trim() && <span className="mut pequeno">Escreve o texto para ele aparecer.</span>}
    </label>
  );
}

export function EfeitosSimples(m: NoMontar) {
  return m.clip ? <Simples key={m.clip.id} m={m} clip={planoVisto(m)!} /> : SEM_PLANOS;
}

function Simples({ m, clip }: { m: NoMontar; clip: Clip }) {
  const d = useImagemDoClip(m);
  const s = useSeguir(m, clip, d.imagem);
  const nascer = useNascer(m);
  /** `a_ver`, `sem` (não há reflexo) ou o que correu mal. */
  const [brilho, setBrilho] = useState<string | null>(null);
  const { camadas } = d.imagem;
  const de = (tipo: string) => camadas.filter((c) => c.tipo === tipo && c.ligada);
  const textos = [...de("nome").slice(0, 1), ...de("titulo").slice(0, 1)];
  const presos = camadas.some((c) => prendeSe(c.tipo) && c.ligada);
  const semBatidas = useMemo(() => batidasNaLinha(m.projecto).length === 0, [m.projecto]);
  const carregar = (tipo: TipoDeEfeito, titulo: string) => {
    const ha = de(tipo);
    setBrilho(null);
    if (ha.length > 0) return tirar(`Tirar: ${titulo.toLowerCase()}`, ha.map((c) => c.id))(d);
    if (tipo === "brilho") return void acender(titulo);
    por(titulo, nascer(tipo, clip, d.imagem))(d);
    // A IA já disse onde está: segue-se sem perguntar, menos numa cara. Senão, o Davi mostra.
    if (prendeSe(tipo) && !d.imagem.seguir && s.estado.tipo === "parado" && s.proposta.assunto !== "cara") s.pelaIa();
    if (!tipo.startsWith("zoom")) moverCursorDoVisor(clip.posicao_ms + Math.min(900, duracaoDoClip(clip) / 2));
  };
  /** Um brilho só se põe em cima de um reflexo verdadeiro, dentro do que se segue. Sem nenhum, não se põe e diz-se porquê. */
  const acender = async (titulo: string) => {
    const bruto = m.projecto.brutos.find((b) => b.id === clip.bruto_id);
    if (!bruto) return;
    const caminho = seguirDe(d.imagem, clip)?.pontos;
    const onde = s.proposta.assunto === "cara" ? null : s.proposta.onde;
    const ms = caminho ? clip.entrada_ms + Math.min(850, duracaoDoClip(clip) / 3) * clip.velocidade : (onde?.ms ?? (clip.entrada_ms + clip.saida_ms) / 2);
    const perto = caminho?.reduce((a, b) => (Math.abs(b[0] - ms) < Math.abs(a[0] - ms) ? b : a));
    const [, , cl, ca] = caixaNoBruto(m.projecto, clip, 0.5, 0.5, dadosDe(s.assunto).lado);
    const centro: [number, number] = perto ? [perto[1], perto[2]] : onde ? [onde.caixa[0] + onde.caixa[2] / 2, onde.caixa[1] + onde.caixa[3] / 2] : [0.5, 0.5];
    const caixa = perto ? ([centro[0] - cl / 2, centro[1] - ca / 2, cl, ca] as [number, number, number, number]) : (onde?.caixa ?? null);
    setBrilho("a_ver");
    try {
      const luz = await invoke<[number, number] | null>("imagem_reflexo", { bruto, ms: Math.round(ms), caixa: zonaDoReflexo(m.projecto, clip, caixa) });
      if (!luz) return setBrilho("sem");
      const camada = nascer("brilho", clip, d.imagem, desvioNoVideo(m.projecto, clip, centro, luz));
      setBrilho(null);
      // Preso ao que a IA viu, entra quando já se sabe o caminho: antes disso ficava no sítio errado.
      if (caminho || !onde) por(titulo, { ...camada, segue: Boolean(caminho) })(d);
      else s.pelaIa({ nome: titulo, f: () => (i) => ({ ...i, camadas: [...i.camadas, { ...camada, segue: true }] }) });
      moverCursorDoVisor(clip.posicao_ms + Math.min(850, duracaoDoClip(clip) / 3));
    } catch (e) {
      setBrilho(`Não consegui ver este plano: ${String(e)}`);
    }
  };
  // O objectivo do vídeo diz quais aparecem à frente; um que já esteja posto nunca se esconde.
  const sugestao = sugestaoDe(m.projecto);
  const aFrente = sugestao ? TIPOS.filter((t) => sugestao.efeitos.includes(t.id) || de(t.id).length > 0) : TIPOS;
  const resto = TIPOS.filter((t) => !aFrente.includes(t));
  const daUnha = s.assunto === "unha";
  const cartao = (t: (typeof TIPOS)[number]) => (
    <button key={t.id} type="button" aria-pressed={de(t.id).length > 0} onClick={() => carregar(t.id, t.nome)}>
      <b>{t.id === "brilho" && !daUnha ? "Brilho" : t.nome}</b>
      <span>{t.id === "zoom" && semBatidas ? "Aproxima devagar (com música, respira na batida)" : t.id === "nome" && !daUnha ? `Segue ${dadosDe(s.assunto).o}` : t.frase}</span>
    </button>
  );
  return (
    <section className="cartao im-cartao" aria-label="Efeitos deste plano">
      <div>
        <h2>Efeitos deste plano</h2>
        <p className="mut pequeno">{sugestao?.semEfeitos ?? "Carrega num efeito para o pôr ou tirar."}</p>
      </div>
      {aFrente.length > 0 && <div className="im-efeitos" role="group" aria-label="Efeitos">{aFrente.map(cartao)}</div>}
      {resto.length > 0 && (
        <details className="corte-definicoes">
          <summary>{aFrente.length > 0 ? "Outros efeitos" : "Pôr um efeito mesmo assim"}</summary>
          <div className="im-efeitos" role="group" aria-label="Outros efeitos">{resto.map(cartao)}</div>
        </details>
      )}
      {textos.map((c) => <TextoDoNome key={c.id} camada={c} d={d} />)}
      {brilho && (
        <p className={brilho === "a_ver" ? "pequeno" : "corte-aviso"} role="status">
          {brilho === "a_ver" ? "À procura de um reflexo neste plano…"
            : brilho === "sem" ? "Neste plano não há nenhum reflexo onde um brilho fique natural: sem luz por baixo, parecia colado. Experimenta noutro plano."
            : brilho}
        </p>
      )}
      {(presos || s.estado.tipo === "a_seguir") && <SeguirOAssunto m={m} clip={clip} c={d} s={s} />}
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
  return m.clip ? <Profissional key={m.clip.id} m={m} clip={planoVisto(m)!} /> : SEM_PLANOS;
}

function Profissional({ m, clip }: { m: NoMontar; clip: Clip }) {
  const d = useImagemDoClip(m);
  const s = useSeguir(m, clip, d.imagem);
  const nascer = useNascer(m);
  const { camadas } = d.imagem;
  const camada = useEscolhida(clip, camadas);
  const clips = clipsDeVideo(m.projecto);
  const juntar = (tipo: TipoDeEfeito) => {
    const c = nascer(tipo, clip, d.imagem);
    escolher(clip.id, c.id);
    por(nomeDoTipo(tipo), c)(d);
    if (prendeSe(tipo) && !d.imagem.seguir && s.estado.tipo === "parado" && s.proposta.assunto !== "cara") s.pelaIa();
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
              {nomeDoTipo(c.tipo)}{comTexto(c) && c.texto ? `: ${c.texto}` : ""}{c.ligada ? "" : " (escondida)"}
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

/** Por cima de tudo, ou só numa das camadas em que o plano foi separado. */
function OndeSeVe({ camada, d }: { camada: Camada; d: DoClip }) {
  const s = d.imagem.separacao;
  const ha = separado(s);
  const k = camada.mascara ?? null;
  const guardar = (oque: string, mascara: MascaraDoEfeito | null) => d.guardar(oque, trocar(camada.id, (c) => ({ ...c, mascara })));
  const n = nomes(s);
  if (!ha && !k) return null;
  return (
    <Seccao nome="Onde se vê" aberta={Boolean(k)}>
      {!ha && <p className="corte-aviso">O plano não está separado, por isso vê-se por cima de tudo. Separa a pessoa do fundo no separador Luz.</p>}
      <label className="im-escolha">
        <span>Vê-se</span>
        <select className="campo" value={k?.camada ?? ""} onChange={(e) => guardar("Onde se vê o efeito", e.target.value ? { inverter: false, suavizar: 0, ...k, camada: e.target.value as MascaraDoEfeito["camada"] } : null)}>
          <option value="">Por cima de tudo</option>
          <option value="fundo">{n.atras}</option>
          <option value="pessoa">Só em: {n.pessoa.toLowerCase()}</option>
          {(s?.frente || k?.camada === "frente") && <option value="frente">Só em quem está à frente</option>}
        </select>
      </label>
      {k && (
        <>
          <Interruptor ligado={k.inverter} titulo="Ao contrário" detalhe="Vê-se em tudo menos aí." onMudar={(sim) => guardar("Máscara ao contrário", { ...k, inverter: sim })} />
          <Cursor id="im-ef-suavizar" nome="Suavizar o bordo" valor={k.suavizar} min={0} max={100}
            aoVer={(v) => d.ver(trocar(camada.id, (c) => ({ ...c, mascara: { ...k, suavizar: v } })))} aoLargar={(v) => guardar("Suavizar o bordo", { ...k, suavizar: v })} />
        </>
      )}
    </Seccao>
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
  const solta = camada.tipo === "brilho" || comTexto(camada);
  const propriedades = camada.tipo === "zoom" ? PROPRIEDADES.filter((p) => p.id !== "opacidade") : PROPRIEDADES;
  const arrastada = (dx: number, dy: number) => (c: Camada) => comValor(comValor(c, "x", t, valorEm(c, "x", t) + dx), "y", t, valorEm(c, "y", t) + dy);
  const curva = curvaActual(camada);
  const indice = d.imagem.camadas.indexOf(camada);
  const onde = useCallback(() => centroDaCamada(indice), [indice]);
  return (
    <>
      <div className="corte-linha">
        <Botao onClick={() => guardar((c) => ({ ...c, ligada: !c.ligada }), camada.ligada ? "Esconder camada" : "Mostrar camada")}>{camada.ligada ? "Esconder" : "Mostrar"}</Botao>
        <Botao variante="fantasma" onClick={() => tirar(`Tirar: ${nome.toLowerCase()}`, [camada.id])(d)}>Tirar camada</Botao>
      </div>
      {comTexto(camada) && <TextoDoNome camada={camada} d={d} />}
      {camada.tipo === "titulo" && (
        <label className="im-escolha">
          <span>Cor da letra</span>
          <input type="color" value={camada.cor ?? "#FFFFFF"} onChange={(e) => guardar((c) => ({ ...c, cor: e.target.value }), "Cor do título")} />
        </label>
      )}
      {solta && camada.ligada && (
        <PegaNoVisor onde={onde} destino={destino} nome={nome} aoVer={(dx, dy) => ver(arrastada(dx, dy))}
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
      {camada.tipo !== "zoom" && <OndeSeVe camada={camada} d={d} />}
      <Seccao nome="Curva do movimento">
        <Escolher rotulo="Curva" itens={CURVAS} valor={CURVAS.find((x) => JSON.stringify(x.curva) === JSON.stringify(curva))?.id ?? null}
          escolher={(id) => guardar((c) => comCurva(c, CURVAS.find((x) => x.id === id)!.curva), "Curva do movimento")} />
        <EditorDaCurva curva={curva ?? [0.33, 0.33, 0.67, 0.67]} aoVer={(b) => ver((c) => comCurva(c, b))} aoLargar={(b) => guardar((c) => comCurva(c, b), "Curva do movimento")} />
      </Seccao>
      <Seccao nome={camada.tipo === "zoom" ? "Ligar à música" : "Seguir e misturar"}>
        {solta && (
          <>
            <Interruptor ligado={camada.segue} onMudar={(sim) => guardar((c) => ({ ...c, segue: sim }), "Seguir o assunto")} titulo="Seguir o assunto" />
            {camada.segue && <SeguirOAssunto m={m} clip={clip} c={d} s={s} />}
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
        <Cursor id="im-ef-pulsar" nome="Pulsar com a batida" valor={camada.pulsar} min={0} max={40} unidade="%"
          aoVer={(v) => ver((c) => ({ ...c, pulsar: v }))} aoLargar={(v) => guardar((c) => ({ ...c, pulsar: v }), "Pulsar com a batida")} />
        {batidasNaLinha(m.projecto).length === 0 && <p className="mut pequeno">Ainda não há batidas contadas: escolhe uma música no Som para isto pulsar.</p>}
        {solta && <Interruptor ligado={camada.desfoque} onMudar={(sim) => guardar((c) => ({ ...c, desfoque: sim }), "Desfoque de movimento")} titulo="Desfoque de movimento" />}
      </Seccao>
    </>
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
  return <Pistas key={m.clip.id} m={m} clip={planoVisto(m)!} camadas={camadas} />;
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

