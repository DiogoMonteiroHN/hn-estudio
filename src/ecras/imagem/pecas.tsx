// Imagem · Peças dos ecrãs desta frente: cursor, secção que abre e fecha, e o que liga um plano ao projecto e ao visor.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { clipsDeVideo, duracaoDoClip } from "../corte/edicao";
import type { Clip, ImagemDoClip, Propriedade } from "../corte/projecto";
import { imagemDoPlano } from "../camaras/camaras";
import { useCursorDoVisor } from "../corte/visorEventos";
import type { NoMontar } from "../montar/contexto";
import { chaveEm, chavesDe, type ComChaves } from "./camadas";
import { comImagem, imagemDoClip, vazia } from "./doClip";
import { porPreviaDaImagem } from "./ImagemNoVisor";
import "./imagem.css";

/** O plano escolhido como se VÊ: com várias câmaras, a apontar para o ficheiro da imagem e não para o do som. */
export const planoVisto = ({ projecto, clip }: NoMontar): Clip | null => clip && imagemDoPlano(projecto, clip);

/** Ver enquanto se mexe, guardar ao largar. Uma mudança guardada entra no «Desfazer». */
export function useImagemDoClip({ projecto, edicao, clip }: NoMontar) {
  const [nota, setNota] = useState<string | null>(null);
  const id = clip?.id ?? "";
  const actual = imagemDoClip(projecto, id) ?? vazia(id);
  const isolar = useRef(false);

  const ver = useCallback(
    (f: (i: ImagemDoClip) => ImagemDoClip) => porPreviaDaImagem({ clip_id: id, imagem: f(actual), isolar: isolar.current }),
    [id, actual],
  );
  const parar = useCallback(() => porPreviaDaImagem(null), []);
  const editar = useCallback(
    (nome: string, ids: string[], f: (i: ImagemDoClip) => ImagemDoClip) => {
      setNota(null);
      return edicao
        .editar(nome, (p) => ids.reduce((q, x) => comImagem(q, x, f), p))
        .catch((e) => setNota(`Não ficou feito: ${String(e)}`))
        .finally(() => porPreviaDaImagem(null));
    },
    [edicao],
  );
  const guardar = useCallback((nome: string, f: (i: ImagemDoClip) => ImagemDoClip) => void editar(nome, [id], f), [editar, id]);
  const emTodos = useCallback(
    (nome: string, f: (i: ImagemDoClip) => ImagemDoClip) => void editar(nome, clipsDeVideo(projecto).map((c) => c.id), f),
    [editar, projecto],
  );
  // Mudar de plano ou de separador a meio: a prévia não pode ficar presa ao visor.
  useEffect(() => () => porPreviaDaImagem(null), [id]);
  return { imagem: actual, ver, parar, guardar, emTodos, nota, isolar };
}
export type DoClip = ReturnType<typeof useImagemDoClip>;

export function Seccao({ nome, aberta, children }: { nome: string; aberta?: boolean; children: ReactNode }) {
  const [abre, setAbre] = useState(Boolean(aberta));
  return (
    <details className="im-seccao" open={abre} onToggle={(e) => setAbre(e.currentTarget.open)}>
      <summary>{nome}</summary>
      {abre && <div>{children}</div>}
    </details>
  );
}

const comSinal = (v: number, unidade: string, sinal: boolean) => `${sinal && v > 0 ? "+" : ""}${String(v).replace("-", "−").replace(".", ",")}${unidade}`;

export function Cursor(props: {
  nome: string;
  valor: number;
  min: number;
  max: number;
  passo?: number;
  unidade?: string;
  neutro?: number;
  /** Para os testes acharem o cursor. */
  id?: string;
  parado?: boolean;
  aoVer: (v: number) => void;
  aoLargar: (v: number) => void;
}) {
  const { nome, valor, min, max, passo = 1, unidade = "", neutro = 0 } = props;
  const [aMexer, setAMexer] = useState<number | null>(null);
  const porGuardar = useRef<number | null>(null);
  const seu = useId();
  const id = props.id ?? seu;
  const v = aMexer ?? valor;
  const largar = () => {
    const novo = porGuardar.current;
    porGuardar.current = null;
    setAMexer(null);
    if (novo !== null) props.aoLargar(novo);
  };
  return (
    <div className="im-cursor">
      <label htmlFor={id}>{nome}</label>
      <button type="button" className="mono" title="Repor este valor" aria-label={`Repor ${nome.toLowerCase()}`} disabled={v === neutro || props.parado} onClick={() => props.aoLargar(neutro)}>
        {comSinal(v, unidade, min < 0)}
      </button>
      <input
        id={id}
        className="cor-trilho"
        type="range"
        min={min}
        max={max}
        step={passo}
        value={v}
        disabled={props.parado}
        aria-valuetext={comSinal(v, unidade, min < 0)}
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
    </div>
  );
}

export function Escolher<T extends string>({ rotulo, itens, valor, escolher }: { rotulo: string; itens: readonly { id: T; nome: string }[]; valor: string | null; escolher: (id: T) => void }) {
  return (
    <div className="segmentos" role="group" aria-label={rotulo}>
      {itens.map((x) => (
        <button key={x.id} type="button" aria-pressed={valor === x.id} onClick={() => escolher(x.id)}>{x.nome}</button>
      ))}
    </div>
  );
}

/** O instante do cursor dentro deste plano (ms). A tocar, muda dez vezes por segundo: chega para ler. */
export function useTempoNoClip(clip: Clip): number {
  const c = useCursorDoVisor();
  const dentro = Math.max(0, Math.min(duracaoDoClip(clip), (c?.na_linha ? c.t_ms : 0) - clip.posicao_ms));
  return c?.a_tocar ? Math.round(dentro / 100) * 100 : dentro;
}

/** Põe ou tira um keyframe neste instante. */
export function Losango({ camada, p, nome, t, imagem_ms, carregar }: { camada: ComChaves; p: Propriedade; nome: string; t: number; imagem_ms: number; carregar: () => void }) {
  const aqui = Boolean(chaveEm(camada, p, t, imagem_ms));
  const texto = `${aqui ? "Tirar" : "Pôr"} keyframe em ${nome.toLowerCase()}`;
  return (
    <button type="button" className="im-losango" data-aqui={aqui} data-tem={chavesDe(camada, p).length > 0} aria-label={texto} title={texto} onClick={carregar}>
      <i />
    </button>
  );
}
