// F1 · Separador Cor, em Simples: cinco ajustes por plano, por cima da conversão técnica. Sem ajuste a cor é a real.
// O que se vê no visor é a mesma conta da exportação (corDoClip.ts e corte/cor.rs).
import { useEffect, useRef, useState } from "react";
import { Botao, Cartao } from "../base/componentes";
import { nomeDaCurva } from "../corte/api";
import { CONTROLOS, COR_NEUTRA, eNeutra } from "../corte/corDoClip";
import { porPrevia, type VistaDaCor } from "../corte/corNoVisor";
import { clipsDeVideo, comClips } from "../corte/edicao";
import type { AjusteDeCor, Clip, Projecto } from "../corte/projecto";
import { corDoPlano, imagemDoPlano } from "../camaras/camaras"; // várias câmaras
import { visualEmTodos } from "../imagem/doClip"; // imagem
import type { NoMontar } from "../montar/contexto";
import "./cor.css";

const VISTAS: [VistaDaCor, string][] = [["depois", "Depois"], ["metade", "Antes | depois"], ["antes", "Antes"]];
const GAMAS: Record<string, string> = { "s-gamut3.cine": "S-Gamut3.Cine", "s-gamut3": "S-Gamut3" };

/** Como o valor se lê: «+0,30», «1,08», «105%». */
function lido(chave: keyof AjusteDeCor, v: number): string {
  if (chave === "saturacao") return `${Math.round(v * 100)}%`;
  if (chave === "contraste") return v.toFixed(2).replace(".", ",");
  const s = chave === "exposicao" ? Math.abs(v).toFixed(2).replace(".", ",") : String(Math.abs(v));
  return Number(v) === 0 ? "0" : `${v > 0 ? "+" : "−"}${s}`;
}

export function CorSimples({ projecto, edicao, clip, vistaDaCor, mudarVistaDaCor }: NoMontar) {
  const [nota, setNota] = useState<string | null>(null);
  // Nos outros separadores vê-se sempre a cor que sai.
  useEffect(() => () => mudarVistaDaCor("depois"), [mudarVistaDaCor]);

  if (!clip) {
    return <Cartao titulo="Cor"><p className="mut">Primeiro o corte: a cor ajusta-se plano a plano, e ainda não há nenhum na linha do tempo.</p></Cartao>;
  }
  const clips = clipsDeVideo(projecto);
  const bruto = projecto.brutos.find((b) => b.id === imagemDoPlano(projecto, clip).bruto_id);
  const guardada = corDoPlano(projecto, clip) ?? COR_NEUTRA;

  /** `resto`: o que mais muda no mesmo passo do «Desfazer». */
  const mudar = (nome: string, f: (c: Clip) => AjusteDeCor | null, resto: (q: Projecto) => Projecto = (q) => q) => {
    setNota(null);
    return edicao.editar(nome, (q) =>
      comClips(
        resto(q),
        clipsDeVideo(q).map((c) => {
          const cor = f(c);
          // Numa câmara com cor própria, «sem ajuste» tem de se dizer: vazio quer dizer a cor da câmara.
          return { ...c, cor: eNeutra(cor) && !(cor && corDoPlano(q, { ...c, cor: null })) ? null : cor };
        }),
        q.linha_do_tempo.editada_a_mao,
      ),
    ).catch((e) => setNota(`Não ficou feito: ${String(e)}`));
  };
  const neste = (nome: string, cor: AjusteDeCor | null) => mudar(nome, (c) => (c.id === clip.id ? cor : (c.cor ?? null)));
  const ajustados = clips.filter((c) => !eNeutra(c.cor)).length;
  const curva = bruto?.media.cor.curva ?? null;
  const gama = bruto?.media.cor.gamut ?? null;

  return (
    <section className="cartao cor-painel" aria-label="Ajustes deste plano">
      <div>
        <h2>Ajustes deste plano</h2>
        <div className="mut pequeno">
          Plano {clips.findIndex((c) => c.id === clip.id) + 1} de {clips.length}
          {ajustados > 0 ? ` · ${ajustados} com a cor ajustada` : ""}. Escolhe outro na linha do tempo.
        </div>
      </div>
      <div className="cor-vistas" role="group" aria-label="O que se vê">
        {VISTAS.map(([v, nome]) => (
          <button key={v} type="button" aria-pressed={vistaDaCor === v} onClick={() => mudarVistaDaCor(v)}>{nome}</button>
        ))}
      </div>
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
        <Botao disabled={clips.length < 2} title="Põe em todos os planos o visual e os ajustes deste"
          onClick={() => void mudar("Cor em todos os planos", () => clip.cor ?? null, (q) => visualEmTodos(q, clip.id, clipsDeVideo(q).map((c) => c.id)))}>
          Aplicar a todos os planos
        </Botao>
        <Botao disabled={eNeutra(clip.cor)} onClick={() => void neste("Repor a cor", null)}>Repor este plano</Botao>
        <Botao variante="fantasma" disabled={ajustados === 0} onClick={() => void mudar("Repor a cor de todos", () => null)}>Repor todos</Botao>
      </div>
      {nota && <p className="corte-aviso" role="status">{nota}</p>}
      <details className="corte-definicoes">
      <summary>Ver mais</summary>
      <dl className="cor-ficha">
        <dt>Ficheiro da câmara</dt>
        <dd>{nomeDaCurva(curva)}{curva === "s-log3" && gama ? ` · ${GAMAS[gama] ?? gama}` : ""}</dd>
        <dt>Saída</dt>
        <dd>Rec.709</dd>
      </dl>
      <p className="mut pequeno">Sem ajustes, a cor é a que a câmara gravou. Baixar a exposição não recupera um branco que já saiu queimado.</p>
      </details>
    </section>
  );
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
