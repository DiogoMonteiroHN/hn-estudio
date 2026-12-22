// Imagem · Separador Luz: uma luz oval que segue a unha. Simples: ligar, força, escurecer o resto e quente/frio.
// Profissional: tamanho, forma, posição, cor e força ao longo do tempo. As contas são as de `imagem/luz.rs`, iguais no
// visor e no vídeo. O ensaio das camadas (unha, mão, fundo) e o porquê desta escolha estão em docs/luz-ensaio.md.
import { useMemo } from "react";
import { Botao, Interruptor } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { clipsDeVideo } from "../corte/edicao";
import type { Clip, Luz } from "../corte/projecto";
import { moverCursorDoVisor } from "../corte/visorEventos";
import type { NoMontar } from "../montar/contexto";
import { chaveEm, chavesDe, comValor, focoDaIa, trocarChave, valorEm } from "./camadas";
import { useMedidaDaUnha } from "./ImagemNoVisor";
import { comLuz, luzDaUnha, proposta, seguirDe } from "./valoresDaLuz";
import { Cursor, Losango, Seccao, useImagemDoClip, useTempoNoClip, type DoClip } from "./pecas";
import { SeguirAUnha, useSeguir, type Seguir } from "./Seguir";
import { centroDaLuz, MarcaDaLuz, PegaNoVisor } from "./SobreOVisor";
import { avisoDoVerniz, mudancaDoVerniz } from "./verniz";

const SEM_PLANOS = <div className="montar-vazio"><p>Primeiro o corte: a luz põe-se plano a plano, e ainda não há nenhum.</p></div>;

type Numero = "forca" | "escurecer" | "temperatura" | "tinta" | "tamanho" | "forma" | "angulo" | "suavidade" | "x" | "y";
interface DoCursor {
  id: Numero;
  nome: string;
  min: number;
  max: number;
  unidade?: string;
  neutro?: number;
}
const SIMPLES: DoCursor[] = [
  { id: "forca", nome: "Força", min: 0, max: 100 },
  { id: "escurecer", nome: "Escurecer o resto", min: 0, max: 100 },
  { id: "temperatura", nome: "Fria ou quente", min: -100, max: 100 },
];
const OVAL: DoCursor[] = [
  { id: "tamanho", nome: "Tamanho", min: 5, max: 150, unidade: "%", neutro: 30 },
  { id: "suavidade", nome: "Suavidade", min: 0, max: 100, neutro: 60 },
  { id: "forma", nome: "Altura da oval", min: 40, max: 250, unidade: "%", neutro: 120 },
  { id: "angulo", nome: "Ângulo", min: -90, max: 90, unidade: "°" },
];
const POSICAO: DoCursor[] = [
  { id: "x", nome: "Para os lados", min: -50, max: 50, unidade: "%" },
  { id: "y", nome: "Para cima e para baixo", min: -50, max: 50, unidade: "%" },
];
const COR: DoCursor[] = [
  { id: "temperatura", nome: "Fria ou quente", min: -100, max: 100 },
  { id: "tinta", nome: "Verde ou magenta", min: -100, max: 100 },
];

function useLuz(m: NoMontar, clip: Clip) {
  const d = useImagemDoClip(m);
  const s = useSeguir(m, clip);
  const { peca } = useNavegacao();
  const produto = /produto/i.test(peca?.tipo ?? "");
  const foco = useMemo(() => focoDaIa(m.projecto, clip), [m.projecto, clip]);
  const luz = luzDaUnha(d.imagem);
  const nova = () => proposta(m.projecto, clip, foco?.caixa ?? null, produto);
  const ligada = Boolean(luz?.ligada);
  return {
    d, s, luz, ligada, produto, temFoco: foco !== null,
    ligar: (sim: boolean) => {
      if (!sim) return luz && d.guardar("Apagar a luz da unha", comLuz({ ...luz, ligada: false }));
      const mais = { nome: "Luz na unha", f: comLuz(luz ? { ...luz, ligada: true } : nova()) };
      // Sem saber onde está a unha não se ilumina ao acaso: a IA diz, ou o Davi carrega nela. A luz acende-se a seguir.
      if (seguirDe(d.imagem, clip)) d.guardar(mais.nome, mais.f);
      else if (!s.pelaIa(mais)) s.apontar(mais);
    },
    /** Tudo como a IA pôs: a unha que ela viu e os valores dela. */
    voltar: () => {
      const mais = { nome: "Voltar à luz da IA", f: comLuz(nova()) };
      if (!s.pelaIa(mais)) d.guardar("Repor a luz", mais.f);
    },
  };
}

function Cursores({ quais, luz, d }: { quais: DoCursor[]; luz: Luz; d: DoClip }) {
  return quais.map((q) => (
    <Cursor key={q.id} id={`im-luz-${q.id}`} nome={q.nome} valor={luz[q.id]} min={q.min} max={q.max} unidade={q.unidade} neutro={q.neutro}
      aoVer={(v) => d.ver(comLuz({ ...luz, [q.id]: v }))} aoLargar={(v) => d.guardar(`Luz: ${q.nome.toLowerCase()}`, comLuz({ ...luz, [q.id]: v }))} />
  ));
}

/** Mede a unha no visor, com e sem a luz, e avisa se o verniz deixou de parecer o que é. */
function Verniz({ produto }: { produto: boolean }) {
  const medida = useMedidaDaUnha();
  if (!medida) return null;
  const aviso = avisoDoVerniz(mudancaDoVerniz(medida.antes, medida.depois), produto);
  return aviso ? <p className="corte-aviso" role="status">{aviso}</p> : <p className="mut pequeno">A cor do verniz mantém-se neste momento do vídeo.</p>;
}

function useDestino(m: NoMontar) {
  const { largura, altura } = m.projecto.destino;
  return useMemo<[number, number]>(() => [largura, altura], [largura, altura]);
}

/** Ligar, onde está a unha e o que o verniz diz: igual nos dois modos. */
function Base({ m, clip, x }: { m: NoMontar; clip: Clip; x: ReturnType<typeof useLuz> }) {
  const destino = useDestino(m);
  const ocupado = x.s.estado.tipo !== "parado";
  return (
    <>
      <Interruptor ligado={x.ligada} onMudar={x.ligar} titulo="Luz na unha"
        detalhe={x.ligada ? "Uma luz suave que vai atrás da unha." : x.temFoco ? "A IA já viu onde está a unha neste plano: é só ligar." : "Liga e carrega na unha, no vídeo."} />
      {(x.ligada || ocupado) && <SeguirAUnha m={m} clip={clip} c={x.d} s={x.s} luz />}
      {x.ligada && <MarcaDaLuz destino={destino} />}
    </>
  );
}

export function LuzSimples(m: NoMontar) {
  return m.clip ? <Simples key={m.clip.id} m={m} clip={m.clip} /> : SEM_PLANOS;
}

function Simples({ m, clip }: { m: NoMontar; clip: Clip }) {
  const x = useLuz(m, clip);
  return (
    <section className="cartao im-cartao" aria-label="Luz deste plano">
      <h2>Luz deste plano</h2>
      <Base m={m} clip={clip} x={x} />
      {x.ligada && x.luz && (
        <>
          <Cursores quais={SIMPLES} luz={x.luz} d={x.d} />
          <Verniz produto={x.produto} />
        </>
      )}
      <p className="mut pequeno">Para clarear ou escurecer o plano todo, usa a exposição, na Cor.</p>
      {x.d.nota && <p className="corte-aviso" role="status">{x.d.nota}</p>}
    </section>
  );
}

export function LuzProfissional(m: NoMontar) {
  return m.clip ? <Profissional key={m.clip.id} m={m} clip={m.clip} /> : SEM_PLANOS;
}

function Profissional({ m, clip }: { m: NoMontar; clip: Clip }) {
  const x = useLuz(m, clip);
  const { d, s, luz } = x;
  const clips = clipsDeVideo(m.projecto);
  return (
    <div className="im-coluna">
      <p className="mut pequeno">Plano {clips.findIndex((k) => k.id === clip.id) + 1} de {clips.length}.</p>
      <Base m={m} clip={clip} x={x} />
      {x.ligada && luz && <Ferramentas m={m} clip={clip} d={d} luz={luz} />}
      {x.ligada && <Verniz produto={x.produto} />}
      {luz && <Voltar x={x} s={s} />}
      {d.nota && <p className="corte-aviso" role="status">{d.nota}</p>}
    </div>
  );
}

function Voltar({ x, s }: { x: ReturnType<typeof useLuz>; s: Seguir }) {
  return (
    <div className="corte-linha">
      <Botao disabled={s.estado.tipo === "a_seguir"} onClick={x.voltar}>{x.temFoco ? "Voltar ao da IA" : "Repor a luz"}</Botao>
    </div>
  );
}

function Ferramentas({ m, clip, d, luz }: { m: NoMontar; clip: Clip; d: DoClip; luz: Luz }) {
  const t = useTempoNoClip(clip);
  const destino = useDestino(m);
  const imagem_ms = 1000 / (m.projecto.destino.fps || 30);
  const chaves = chavesDe(luz, "opacidade");
  const andar = (dx: number, dy: number): Luz => ({ ...luz, x: Math.max(-100, Math.min(100, luz.x + dx)), y: Math.max(-100, Math.min(100, luz.y + dy)) });
  return (
    <>
      <PegaNoVisor onde={centroDaLuz} destino={destino} nome="a luz" aoVer={(dx, dy) => d.ver(comLuz(andar(dx, dy)))}
        aoLargar={(dx, dy) => (dx || dy ? d.guardar("Mover a luz", comLuz(andar(dx, dy))) : d.parar())} />
      <Seccao nome="Força" aberta>
        <Cursores quais={SIMPLES.slice(0, 2)} luz={luz} d={d} />
        <div className="im-propriedade">
          <Losango camada={luz} p="opacidade" nome="Força ao longo do tempo" t={t} imagem_ms={imagem_ms} carregar={() => d.guardar("Keyframe: força da luz", comLuz(trocarChave(luz, "opacidade", t)))} />
          <Cursor id="im-luz-tempo" nome="Força ao longo do tempo" valor={Math.round(valorEm(luz, "opacidade", t))} min={0} max={100} unidade="%" neutro={100}
            aoVer={(v) => d.ver(comLuz(comValor(luz, "opacidade", t, v)))} aoLargar={(v) => d.guardar("Luz: força ao longo do tempo", comLuz(comValor(luz, "opacidade", t, v)))} />
        </div>
        {chaves.length > 1 && (
          <div className="im-instantes" role="group" aria-label="Keyframes da força">
            {chaves.map((k) => (
              <button key={k.tempo_ms} type="button" aria-current={k === chaveEm(luz, "opacidade", t, imagem_ms)} onClick={() => moverCursorDoVisor(clip.posicao_ms + k.tempo_ms)}>
                {(k.tempo_ms / 1000).toFixed(1).replace(".", ",")} s · {Math.round(k.valor)}%
              </button>
            ))}
          </div>
        )}
        <p className="mut pequeno">O losango guarda o valor neste instante. Com dois ou mais, a luz passa de um para o outro.</p>
      </Seccao>
      <Seccao nome="Oval" aberta><Cursores quais={OVAL} luz={luz} d={d} /></Seccao>
      <Seccao nome="Posição">
        <Cursores quais={POSICAO} luz={luz} d={d} />
        <p className="mut pequeno">Conta a partir da unha. Também podes arrastar no vídeo.</p>
      </Seccao>
      <Seccao nome="Cor da luz"><Cursores quais={COR} luz={luz} d={d} /></Seccao>
    </>
  );
}
