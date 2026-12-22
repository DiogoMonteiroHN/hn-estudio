// Imagem · Separador Luz: uma luz oval que segue o assunto do plano (unha, cara, produto…). Simples: ligar, força, escurecer o resto e quente/frio.
// Profissional: tamanho, forma, posição, cor e força ao longo do tempo. As contas são as de `imagem/luz.rs`, iguais no
// visor e no vídeo. O ensaio das camadas (unha, mão, fundo) e o porquê desta escolha estão em docs/luz-ensaio.md.
import { useMemo } from "react";
import { Botao, Interruptor } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { clipsDeVideo } from "../corte/edicao";
import type { Clip, Luz } from "../corte/projecto";
import { moverCursorDoVisor } from "../corte/visorEventos";
import type { NoMontar } from "../montar/contexto";
import { dadosDe, type Assunto } from "./assunto";
import { chaveEm, chavesDe, comValor, trocarChave, valorEm } from "./camadas";
import { avisoDaCor, mudancaDeCor } from "./corDoAssunto";
import { useMedidaDaUnha } from "./ImagemNoVisor";
import { comLuz, luzDaUnha, proposta, seguirDe } from "./valoresDaLuz";
import { Cursor, Losango, Seccao, useImagemDoClip, useTempoNoClip, planoVisto, type DoClip } from "./pecas";
import { SeguirOAssunto, useSeguir, type Seguir } from "./Seguir";
import { centroDaLuz, MarcaDaLuz, PegaNoVisor } from "./SobreOVisor";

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
  const s = useSeguir(m, clip, d.imagem);
  const { peca } = useNavegacao();
  const rigor = m.projecto.objectivo?.codigo === "produto" || /produto/i.test(peca?.tipo ?? "");
  const luz = luzDaUnha(d.imagem);
  const nova = (a: Assunto, caixa: [number, number, number, number] | null) => proposta(m.projecto, clip, caixa, rigor, a);
  /** Mudar de assunto: a oval passa a ser a dele. */
  const acender = (a: Assunto) => ({ nome: `Luz ${dadosDe(a).no}`, f: (caixa: [number, number, number, number]) => comLuz(nova(a, caixa)) });
  return {
    d, s, luz, rigor, acender,
    ligada: Boolean(luz?.ligada),
    ligar: (sim: boolean) => {
      if (!sim) return luz && d.guardar("Apagar a luz", comLuz({ ...luz, ligada: false }));
      const nome = `Luz ${dadosDe(s.assunto).no}`;
      if (luz && seguirDe(d.imagem, clip)) return d.guardar(nome, comLuz({ ...luz, ligada: true }));
      // O caminho já existe, de um efeito preso.
      if (seguirDe(d.imagem, clip)) return d.guardar(nome, comLuz(nova(s.assunto, null)));
      // Sem saber onde está não se ilumina ao acaso: a IA diz, ou o Davi mostra. A luz acende-se a seguir.
      if (!s.pelaIa(acender(s.proposta.assunto))) s.apontar(s.assunto, acender(s.assunto));
    },
    /** Tudo como a IA pôs: o assunto que ela viu e os valores dela. */
    voltar: () => {
      if (!s.pelaIa({ ...acender(s.proposta.assunto), nome: "Voltar à luz da IA" })) d.guardar("Repor a luz", comLuz(nova(s.assunto, null)));
    },
  };
}

function Cursores({ quais, luz, d }: { quais: DoCursor[]; luz: Luz; d: DoClip }) {
  return quais.map((q) => (
    <Cursor key={q.id} id={`im-luz-${q.id}`} nome={q.nome} valor={luz[q.id]} min={q.min} max={q.max} unidade={q.unidade} neutro={q.neutro}
      aoVer={(v) => d.ver(comLuz({ ...luz, [q.id]: v }))} aoLargar={(v) => d.guardar(`Luz: ${q.nome.toLowerCase()}`, comLuz({ ...luz, [q.id]: v }))} />
  ));
}

/** Mede no visor, com e sem a luz, e avisa se o verniz, a pele ou o produto deixou de parecer o que é. */
function CorGuardada({ x }: { x: ReturnType<typeof useLuz> }) {
  const medida = useMedidaDaUnha();
  const a = dadosDe(x.s.assunto);
  const aviso = medida && avisoDaCor(mudancaDeCor(medida.antes, medida.depois), a.trava, x.rigor);
  // Com verniz no plano mas a seguir outra coisa, não se sabe onde ele está para o medir.
  const verniz = x.s.proposta.verniz && a.trava !== "verniz" && (x.luz?.temperatura !== 0 || x.luz?.tinta !== 0);
  return (
    <>
      {aviso && <p className={aviso.mal ? "corte-aviso" : "mut pequeno"} role={aviso.mal ? "status" : undefined}>{aviso.texto}</p>}
      {verniz && <p className="corte-aviso">Há verniz neste plano, e a cor da luz pode mudar-lhe o tom. Compara com o frasco.</p>}
    </>
  );
}

function useDestino(m: NoMontar) {
  const { largura, altura } = m.projecto.destino;
  return useMemo<[number, number]>(() => [largura, altura], [largura, altura]);
}

/** Ligar, o que se segue: igual nos dois modos. */
function Base({ m, clip, x }: { m: NoMontar; clip: Clip; x: ReturnType<typeof useLuz> }) {
  const destino = useDestino(m);
  const ocupado = x.s.estado.tipo !== "parado";
  const a = dadosDe(x.s.assunto);
  return (
    <>
      <Interruptor ligado={x.ligada} onMudar={x.ligar} titulo={`Luz ${a.no}`}
        detalhe={x.ligada ? "Uma luz suave que vai atrás." : x.s.proposta.onde ? "A IA já viu onde está: é só ligar." : "Liga e mostra no vídeo onde está."} />
      {(x.ligada || ocupado) && <SeguirOAssunto m={m} clip={clip} c={x.d} s={x.s} luz={x.acender} />}
      {x.ligada && <MarcaDaLuz destino={destino} />}
    </>
  );
}

export function LuzSimples(m: NoMontar) {
  return m.clip ? <Simples key={m.clip.id} m={m} clip={planoVisto(m)!} /> : SEM_PLANOS;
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
          <CorGuardada x={x} />
        </>
      )}
      <p className="mut pequeno">Para clarear ou escurecer o plano todo, usa a exposição, na Cor.</p>
      {x.d.nota && <p className="corte-aviso" role="status">{x.d.nota}</p>}
    </section>
  );
}

export function LuzProfissional(m: NoMontar) {
  return m.clip ? <Profissional key={m.clip.id} m={m} clip={planoVisto(m)!} /> : SEM_PLANOS;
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
      {x.ligada && <CorGuardada x={x} />}
      {luz && <Voltar x={x} s={s} />}
      {d.nota && <p className="corte-aviso" role="status">{d.nota}</p>}
    </div>
  );
}

function Voltar({ x, s }: { x: ReturnType<typeof useLuz>; s: Seguir }) {
  return (
    <div className="corte-linha">
      <Botao disabled={s.estado.tipo === "a_seguir"} onClick={x.voltar}>{x.s.proposta.onde ? "Voltar ao da IA" : "Repor a luz"}</Botao>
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
        <p className="mut pequeno">Conta a partir do que se segue. Também podes arrastar no vídeo.</p>
      </Seccao>
      <Seccao nome="Cor da luz"><Cursores quais={COR} luz={luz} d={d} /></Seccao>
    </>
  );
}
