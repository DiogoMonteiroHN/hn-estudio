// Separador Plano, só em vídeos longos: ir para um capítulo, procurar no que se diz e cortar pelo texto.
import { useEffect, useMemo, useRef, useState } from "react";
import { Botao } from "../base/componentes";
import { duracao } from "../corte/api";
import { clipsDeVideo } from "../corte/edicao";
import type { Projecto } from "../corte/projecto";
import { cursorDoVisor, moverCursorDoVisor, useCursorDoVisor } from "../corte/visorEventos";
import type { NoMontar } from "../montar/contexto";
import { cortarFala, ditas, duracaoDoVideo, eLongo, marcarCapitulo, mudarCapitulo, procurar, seccaoEm, seccoes, tirarCapitulo, type Dita, type Seccao } from "./aula";
import "./aula.css";

const MAIS = 12;

export function NestaAula(m: NoMontar) {
  return eLongo(m.projecto) ? <Aula {...m} /> : null;
}

function Aula({ projecto, edicao }: NoMontar) {
  const { linha_do_tempo, corte, legendas, ia } = projecto;
  const palavras = useMemo(() => ditas(projecto), [linha_do_tempo, corte.transcricoes, legendas.textos]); // eslint-disable-line react-hooks/exhaustive-deps
  const partes = useMemo(() => seccoes(projecto), [linha_do_tempo, ia.capitulos]); // eslint-disable-line react-hooks/exhaustive-deps
  const actual = useSeccaoActual(projecto.id, partes);
  const [erro, setErro] = useState<string | null>(null);
  const editar = (nome: string, f: (p: Projecto) => Projecto) => {
    setErro(null);
    edicao.editar(nome, f).catch((e) => setErro(`Não ficou feito: ${String(e)}`));
  };
  return (
    <section className="cartao corte-pilha" aria-label="Nesta aula">
      <div className="corte-linha corte-entre">
        <h2>Nesta aula</h2>
        <span className="mut pequeno">{duracao(duracaoDoVideo(clipsDeVideo(projecto)))}</span>
      </div>
      <Procura palavras={palavras} />
      <Capitulos partes={partes} actual={actual} editar={editar} palavras={palavras} />
      <Texto projectoId={projecto.id} palavras={palavras} parte={partes[actual]} editar={editar} />
      {erro && <p className="corte-erro" role="alert">{erro}</p>}
    </section>
  );
}

/** Em que secção está o cursor. Só redesenha quando muda de secção. */
function useSeccaoActual(projectoId: string, partes: Seccao[]): number {
  const [i, setI] = useState(0);
  const c = useCursorDoVisorDevagar(projectoId);
  const agora = c === null ? i : seccaoEm(partes, c);
  useEffect(() => setI(agora), [agora]);
  return Math.min(agora, partes.length - 1);
}

/** O cursor, ao segundo: chega para saber onde se vai sem redesenhar a cada imagem. */
function useCursorDoVisorDevagar(projectoId: string): number | null {
  const ler = () => {
    const c = cursorDoVisor();
    return c?.na_linha && c.projecto_id === projectoId ? Math.floor(c.t_ms / 1000) * 1000 + 999 : null;
  };
  const [t, setT] = useState(ler);
  useEffect(() => {
    const i = setInterval(() => setT(ler), 250);
    return () => clearInterval(i);
  }); // sem dependências: `ler` é sempre o de agora
  return t;
}

function Procura({ palavras }: { palavras: Dita[] }) {
  const [texto, setTexto] = useState("");
  const [quantos, setQuantos] = useState(MAIS);
  const r = useMemo(() => procurar(palavras, texto), [palavras, texto]);
  return (
    <div className="corte-pilha-curta">
      <div className="corte-campo">
        <input
          type="search"
          aria-label="Procurar no que se diz"
          placeholder="Procurar no que se diz"
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value);
            setQuantos(MAIS);
          }}
          onKeyDown={(e) => e.key === "Enter" && r.length > 0 && moverCursorDoVisor(r[0].aos_ms)}
        />
      </div>
      {texto.trim().length > 1 && (
        <span className="mut pequeno" role="status">{r.length === 0 ? "Ninguém diz isso neste vídeo." : r.length === 1 ? "Diz-se 1 vez" : `Diz-se ${r.length} vezes`}</span>
      )}
      {r.length > 0 && (
        <ul className="aula-lista">
          {r.slice(0, quantos).map((x) => (
            <li key={x.aos_ms}>
              <button type="button" className="aula-linha" onClick={() => moverCursorDoVisor(x.aos_ms)}>
                <span className="aula-hora">{duracao(x.aos_ms)}</span>
                <span>{x.antes && `…${x.antes} `}<strong>{x.achado}</strong>{x.depois && ` ${x.depois}…`}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {r.length > quantos && <div><Botao variante="fantasma" onClick={() => setQuantos(quantos + 30)}>Mostrar mais</Botao></div>}
    </div>
  );
}

function Capitulos({ partes, actual, editar, palavras }: { partes: Seccao[]; actual: number; editar: (nome: string, f: (p: Projecto) => Projecto) => void; palavras: Dita[] }) {
  const [aMudar, setAMudar] = useState<number | null>(null);
  const ha = partes[0]?.indice !== null;
  const marcar = () => {
    const c = cursorDoVisor();
    if (!c?.na_linha) return;
    // Um nome para começar: as primeiras palavras que se dizem a seguir.
    const fala = palavras.filter((w) => w.aos_ms >= c.t_ms - 200).slice(0, 5).map((w) => w.texto).join(" ").replace(/[.,;:!?]+$/, "");
    editar("Marcar capítulo", (p) => marcarCapitulo(p, c.t_ms, fala ? fala[0].toLocaleUpperCase("pt-PT") + fala.slice(1) : "Capítulo novo"));
  };
  return (
    <div className="corte-pilha-curta">
      <div className="corte-linha corte-entre">
        <h3 className="aula-titulo">{ha ? "Capítulos" : "Partes de 5 minutos"}</h3>
        <Botao onClick={marcar} title="Começa um capítulo onde está o cursor">Marcar capítulo aqui</Botao>
      </div>
      <ul className="aula-lista aula-capitulos">
        {partes.map((x, i) => (
          <li key={x.indice ?? `t${i}`} className="corte-linha">
            {aMudar !== null && aMudar === x.indice ? (
              <>
              <input
                className="campo corte-cresce"
                aria-label={`Nome do capítulo aos ${duracao(x.inicio_ms)}`}
                defaultValue={x.titulo}
                maxLength={80}
                autoFocus
                onBlur={(e) => {
                  if (e.currentTarget.closest("li")?.contains(e.relatedTarget)) return; // foi para o «Tirar»
                  const novo = e.currentTarget.value.trim();
                  setAMudar(null);
                  if (novo && novo !== x.titulo) editar("Mudar o nome do capítulo", (p) => mudarCapitulo(p, x.indice!, novo));
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") e.currentTarget.value = x.titulo;
                  if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
                }}
              />
              <Botao
                title="O vídeo fica igual: só sai a marca"
                onClick={() => {
                  setAMudar(null);
                  editar("Tirar o capítulo", (p) => tirarCapitulo(p, x.indice!));
                }}
              >
                Tirar
              </Botao>
              </>
            ) : (
              <button type="button" className="aula-linha corte-cresce" aria-current={i === actual ? "true" : undefined} onClick={() => moverCursorDoVisor(x.inicio_ms)}>
                <span className="aula-hora">{duracao(x.inicio_ms)}</span>
                <span>{x.titulo || `até ${duracao(x.fim_ms)}`}</span>
              </button>
            )}
            {x.indice !== null && i === actual && aMudar !== x.indice && (
              <Botao variante="fantasma" title="Mudar o nome ou tirar este capítulo" onClick={() => setAMudar(x.indice)}>Mudar</Botao>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** O que se diz na secção onde está o cursor. Escolhe-se um bocado com o rato e tira-se do vídeo. */
function Texto(props: { projectoId: string; palavras: Dita[]; parte: Seccao | undefined; editar: (nome: string, f: (p: Projecto) => Projecto) => void }) {
  const { projectoId, palavras, parte, editar } = props;
  const [aberto, setAberto] = useState(false);
  const [escolha, setEscolha] = useState<[number, number] | null>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const daqui = useMemo(() => (parte ? palavras.filter((w) => w.aos_ms >= parte.inicio_ms && w.aos_ms < parte.fim_ms) : []), [palavras, parte]);
  useEffect(() => setEscolha(null), [daqui]);
  useEffect(() => {
    if (aberto) caixa.current?.scrollIntoView({ block: "nearest" });
  }, [aberto]);

  const escolher = () => {
    const s = window.getSelection();
    const de = (n: Node | null) => (n instanceof Element ? n : n?.parentElement)?.closest<HTMLElement>("[data-i]")?.dataset.i;
    if (!s || s.isCollapsed || !caixa.current?.contains(s.anchorNode) || !caixa.current.contains(s.focusNode)) return setEscolha(null);
    const [a, b] = [de(s.anchorNode), de(s.focusNode)].map((x) => (x === undefined ? null : Number(x)));
    if (a === null || b === null) return;
    setEscolha([Math.min(a, b), Math.max(a, b)]);
  };
  const tirar = () => {
    if (!escolha) return;
    const [de, ate] = [daqui[escolha[0]], daqui[escolha[1]]];
    editar("Cortar pelo texto", (p) => cortarFala(p, de, ate, () => crypto.randomUUID()));
    window.getSelection()?.removeAllRanges();
    setEscolha(null);
    moverCursorDoVisor(Math.max(0, de.aos_ms - 1500)); // ouve-se logo como ficou a passagem
  };
  return (
    <details className="corte-definicoes" open={aberto} onToggle={(e) => setAberto(e.currentTarget.open)}>
      <summary>Cortar pelo texto</summary>
      {aberto && (
        <div className="corte-pilha-curta">
          <p className="mut pequeno">{daqui.length === 0 ? "Nesta parte ninguém fala." : "Passa o rato por cima do que queres tirar. Um clique numa palavra leva o vídeo até ela."}</p>
          <div className="aula-accoes">
            <Botao variante="principal" disabled={!escolha} onClick={tirar}>
              {escolha ? `Tirar ${escolha[1] - escolha[0] + 1 === 1 ? "1 palavra" : `${escolha[1] - escolha[0] + 1} palavras`}` : "Tirar do vídeo"}
            </Botao>
          </div>
          <div
            ref={caixa}
            className="aula-texto"
            onMouseUp={escolher}
            onKeyUp={escolher}
            onClick={(e) => {
              const i = (e.target as HTMLElement).dataset.i;
              if (i !== undefined && window.getSelection()?.isCollapsed) moverCursorDoVisor(daqui[Number(i)].aos_ms);
            }}
          >
            {daqui.map((w, i) => (
              <span key={w.aos_ms} data-i={i} className={escolha && i >= escolha[0] && i <= escolha[1] ? "escolhida" : undefined}>{w.texto} </span>
            ))}
          </div>
          <PalavraDeAgora projectoId={projectoId} palavras={daqui} caixa={caixa} />
        </div>
      )}
    </details>
  );
}

/** Acende a palavra que se está a ouvir, sem redesenhar o texto. */
function PalavraDeAgora({ projectoId, palavras, caixa }: { projectoId: string; palavras: Dita[]; caixa: React.RefObject<HTMLDivElement> }) {
  const c = useCursorDoVisor();
  const t = c?.na_linha && c.projecto_id === projectoId ? c.t_ms : null;
  const i = t === null ? -1 : palavras.filter((w) => w.aos_ms <= t).length - 1;
  useEffect(() => {
    const x = caixa.current?.querySelector(`[data-i="${i}"]`);
    x?.classList.add("agora");
    if (c?.a_tocar) x?.scrollIntoView({ block: "nearest" });
    return () => x?.classList.remove("agora");
  }, [i, palavras]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
