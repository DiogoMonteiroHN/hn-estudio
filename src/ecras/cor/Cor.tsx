// F1 · Ecrã Cor, versão simples: cinco ajustes por plano, por cima da conversão técnica. Sem ajuste a cor é a real.
// O que se vê no visor é a mesma conta da exportação (corDoClip.ts e corte/cor.rs).
import { useEffect, useRef, useState } from "react";
import { Botao, Cabecalho, Cartao } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { caminhoDoProjecto } from "../capa/projectoDaCapa";
import { duracao, nomeDaCurva } from "../corte/api";
import { CONTROLOS, COR_NEUTRA, eNeutra } from "../corte/corDoClip";
import { porPrevia, type VistaDaCor } from "../corte/corNoVisor";
import { clipEm, clipsDeVideo, comClips, duracaoDoClip } from "../corte/edicao";
import { useEdicao } from "../corte/edicaoDoProjecto";
import { esperarGravacao, projectoAbrir, useProjecto, type AjusteDeCor, type Clip, type Projecto } from "../corte/projecto";
import { Visor } from "../corte/Visor";
import { moverCursorDoVisor, useCursorDoVisor } from "../corte/visorEventos";
import "../corte/corte.css";
import "./cor.css";

type Aberto = { caminho: string; projecto: Projecto };

export default function Cor() {
  const nav = useNavegacao();
  const { peca } = nav;
  const [aberto, setAberto] = useState<Aberto | null>(null);
  const [aLer, setALer] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    const caminho = caminhoDoProjecto(peca);
    setAberto(null);
    setErro(null);
    setALer(Boolean(caminho));
    if (!caminho) return;
    esperarGravacao(caminho)
      .then(() => projectoAbrir(caminho))
      .then((projecto) => vivo && setAberto({ caminho, projecto }))
      .catch((e) => vivo && setErro(`O projecto não abriu: ${String(e)}`))
      .finally(() => vivo && setALer(false));
    return () => {
      vivo = false;
    };
  }, [peca]);

  const semPlanos = aberto && clipsDeVideo(aberto.projecto).length === 0;
  if (aberto && !semPlanos) return <Planos key={aberto.caminho} aberto={aberto} />;
  return (
    <div className="ecra cor">
      <Cabecalho sobre={peca ? `${peca.tipo} · ${peca.titulo}` : aberto?.projecto.peca.titulo} titulo="Cor" estadoHub={nav.ligacaoHub} />
      <Cartao>
        {erro ? (
          <p className="corte-erro" role="alert">{erro}</p>
        ) : (
          <p className="mut" role="status">
            {aLer
              ? "A abrir o projecto…"
              : semPlanos
                ? "Primeiro o corte: a cor ajusta-se plano a plano, e este projecto ainda não tem nenhum na linha do tempo."
                : peca
                  ? "Esta peça ainda não tem projecto. Começa no Corte: importa os brutos e decide os cortes."
                  : "Nenhum projecto aberto. Escolhe uma peça no Início, ou começa uma no Corte."}
          </p>
        )}
        {!aLer && <div><Botao variante="principal" onClick={() => nav.ir("corte")}>Ir para o Corte</Botao></div>}
      </Cartao>
    </div>
  );
}

const VISTAS: [VistaDaCor, string][] = [["depois", "Depois"], ["metade", "Antes | depois"], ["antes", "Antes"]];
const GAMAS: Record<string, string> = { "s-gamut3.cine": "S-Gamut3.Cine", "s-gamut3": "S-Gamut3" };

/** Como o valor se lê: «+0,30», «1,08», «105%». */
function lido(chave: keyof AjusteDeCor, v: number): string {
  if (chave === "saturacao") return `${Math.round(v * 100)}%`;
  if (chave === "contraste") return v.toFixed(2).replace(".", ",");
  const s = chave === "exposicao" ? Math.abs(v).toFixed(2).replace(".", ",") : String(Math.abs(v));
  return Number(v) === 0 ? "0" : `${v > 0 ? "+" : "−"}${s}`;
}

function Planos({ aberto }: { aberto: Aberto }) {
  const nav = useNavegacao();
  const p = useProjecto(aberto.caminho, aberto.projecto);
  const projecto = p.projecto ?? aberto.projecto;
  const { editar, andar, historico } = useEdicao(aberto.caminho, projecto.id);
  const [vista, setVista] = useState<VistaDaCor>("depois");
  const [clipId, setClipId] = useState<string | null>(null);
  const [nota, setNota] = useState<string | null>(null);

  const clips = clipsDeVideo(projecto);
  const clip = clips.find((c) => c.id === clipId) ?? clips[0];
  const bruto = projecto.brutos.find((b) => b.id === clip?.bruto_id);
  const guardada = clip?.cor ?? COR_NEUTRA;

  const mudar = (nome: string, f: (c: Clip) => AjusteDeCor | null) => {
    setNota(null);
    return editar(nome, (q) =>
      comClips(
        q,
        clipsDeVideo(q).map((c) => {
          const cor = f(c);
          return { ...c, cor: eNeutra(cor) ? null : cor };
        }),
        q.linha_do_tempo.editada_a_mao,
      ),
    ).catch((e) => setNota(`Não ficou feito: ${String(e)}`));
  };
  const neste = (nome: string, cor: AjusteDeCor | null) => mudar(nome, (c) => (c.id === clip.id ? cor : (c.cor ?? null)));
  const passo = (sentido: "desfazer" | "refazer") => {
    setNota(null);
    andar(sentido)
      .then((nome) => nome === null && setNota("O projecto mudou entretanto por outro lado, por isso já não dá para voltar atrás a partir daqui."))
      .catch((e) => setNota(String(e)));
  };

  if (!clip) return null;
  const ajustados = clips.filter((c) => !eNeutra(c.cor)).length;
  const curva = bruto?.media.cor.curva ?? null;
  const gama = bruto?.media.cor.gamut ?? null;
  const n = clips.indexOf(clip);

  return (
    <div className="ecra cor">
      <Cabecalho sobre={`${projecto.peca.titulo} · plano ${n + 1} de ${clips.length}`} titulo="Cor" estadoHub={nav.ligacaoHub}>
        <Botao onClick={() => passo("desfazer")} disabled={historico.feitos.length === 0}>Desfazer</Botao>
        <Botao onClick={() => passo("refazer")} disabled={historico.desfeitos.length === 0}>Refazer</Botao>
        <Botao
          variante="principal"
          disabled={clips.length < 2}
          title="Põe em todos os planos a cor deste"
          onClick={() => void mudar("Cor em todos os planos", () => clip.cor ?? null)}
        >
          Aplicar a todos os planos
        </Botao>
      </Cabecalho>
      <SeguirOCursor projecto={projecto} aoMudar={setClipId} />

      <div className="cor-planos" role="group" aria-label="Planos">
        {clips.map((c, i) => (
          <button
            key={c.id}
            type="button"
            className="cor-plano"
            aria-pressed={c.id === clip.id}
            onClick={() => {
              setClipId(c.id);
              moverCursorDoVisor(c.posicao_ms);
            }}
          >
            <span className="forte">{i + 1} · {projecto.brutos.find((b) => b.id === c.bruto_id)?.nome.replace(/\.[^.]+$/, "") ?? "?"}</span>
            <span className="mut pequeno">{duracao(duracaoDoClip(c))}{eNeutra(c.cor) ? "" : " · ajustado"}</span>
          </button>
        ))}
      </div>
      {nota && <p className="corte-aviso" role="status">{nota}</p>}

      <div className="cor-grelha">
        <div className="cor-visor corte">
          <div className="cor-vistas" role="group" aria-label="O que se vê">
            {VISTAS.map(([v, nome]) => (
              <button key={v} type="button" aria-pressed={vista === v} onClick={() => setVista(v)}>{nome}</button>
            ))}
          </div>
          <Visor projecto={projecto} alterar={p.alterar} pecaId={projecto.peca.id_hub} vistaDaCor={vista} />
        </div>
        <section className="cartao cor-painel" aria-label="Ajustes deste plano">
          <h2>Ajustes deste plano</h2>
          {CONTROLOS.map((c) => (
            <Cursor
              key={`${clip.id}-${c.chave}`}
              controlo={c}
              valor={guardada[c.chave]}
              aoVer={(v) => porPrevia({ clip_id: clip.id, cor: { ...guardada, [c.chave]: v } })}
              aoLargar={(v) => void neste(`Cor: ${c.nome.toLowerCase()}`, { ...guardada, [c.chave]: v }).finally(() => porPrevia(null))}
            />
          ))}
          <div className="corte-linha">
            <Botao disabled={eNeutra(clip.cor)} onClick={() => void neste("Repor a cor", null)}>Repor este plano</Botao>
            <Botao variante="fantasma" disabled={ajustados === 0} onClick={() => void mudar("Repor a cor de todos", () => null)}>Repor todos</Botao>
          </div>
          <dl className="cor-ficha">
            <dt>Ficheiro da câmara</dt>
            <dd>{nomeDaCurva(curva)}{curva === "s-log3" && gama ? ` · ${GAMAS[gama] ?? gama}` : ""}</dd>
            <dt>Saída</dt>
            <dd>Rec.709</dd>
          </dl>
          <p className="mut pequeno">Sem ajustes, a cor é a que a câmara gravou. Baixar a exposição não recupera um branco que já saiu queimado.</p>
        </section>
      </div>
    </div>
  );
}

/** Diz que plano está debaixo do cursor. À parte, porque a tocar o cursor muda a cada imagem. */
function SeguirOCursor({ projecto, aoMudar }: { projecto: Projecto; aoMudar: (id: string) => void }) {
  const c = useCursorDoVisor();
  const id = c?.na_linha && c.projecto_id === projecto.id ? clipEm(clipsDeVideo(projecto), c.t_ms)?.id : undefined;
  useEffect(() => {
    if (id) aoMudar(id);
  }, [id, aoMudar]);
  return null;
}

function Cursor(props: { controlo: (typeof CONTROLOS)[number]; valor: number; aoVer: (v: number) => void; aoLargar: (v: number) => void }) {
  const { controlo: c, valor } = props;
  const [aMexer, setAMexer] = useState<number | null>(null);
  const porGuardar = useRef<number | null>(null);
  const v = aMexer ?? valor;
  const largar = () => {
    const novo = porGuardar.current;
    porGuardar.current = null;
    setAMexer(null);
    if (novo !== null && novo !== valor) props.aoLargar(novo);
  };
  // Mudar de plano ou sair do ecrã a meio: a prévia não pode ficar presa ao visor.
  useEffect(() => () => porPrevia(null), []);
  return (
    <div className="cor-cursor">
      <div className="corte-linha corte-entre">
        <label htmlFor={`cor-${c.chave}`}>{c.nome}</label>
        <button type="button" className="mono" title="Repor este valor" disabled={v === COR_NEUTRA[c.chave]} onClick={() => props.aoLargar(COR_NEUTRA[c.chave])}>
          {lido(c.chave, v)}
        </button>
      </div>
      <input
        id={`cor-${c.chave}`}
        className={`cor-trilho ${c.chave}`}
        type="range"
        min={c.min}
        max={c.max}
        step={c.passo}
        value={v}
        aria-valuetext={lido(c.chave, v)}
        onChange={(e) => {
          const novo = Number(e.target.value);
          porGuardar.current = novo;
          setAMexer(novo);
          props.aoVer(novo);
        }}
        onPointerUp={largar}
        onKeyUp={largar}
        onBlur={largar}
      />
      <div className="corte-linha corte-entre mut pequeno"><span>{c.pontas[0]}</span><span>{c.pontas[1]}</span></div>
    </div>
  );
}
