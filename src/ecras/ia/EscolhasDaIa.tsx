// «O que a IA fez»: montar, e cada escolha com o que viu, ouviu e fez. Desfaz-se, tranca-se, e as perguntas respondem-se.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { predefinicao } from "../base/destinos";
import { Botao } from "../base/componentes";
import { duracao } from "../corte/api";
import { clipsDeVideo, duracaoDoClip } from "../corte/edicao";
import type { Edicao } from "../corte/edicaoDoProjecto";
import type { Decisao, Projecto } from "../corte/projecto";
import { mostrarTrecho } from "../corte/visorEventos";
import type { NoMontar } from "../montar/contexto";
import { AprenderComEsta } from "./Aprendido";
import { listen } from "@tauri-apps/api/event";
import { acabarOVideo } from "./acabarOVideo";
import { type ProgressoDaIa, iaEstado, iaMontar, iaMontarCusto } from "./api";
import { comMontagem, escolhasDoTrecho, responder, trancar, trocar } from "./decisoes";
import { useDisponivel } from "./disponivel";
import { fichaDe } from "./fichas";
import { capitulosNoVideo, faltaDizer } from "./objectivos";
import { dolares, porPagar, porVerNoProjecto } from "./planos";
import { verTudo } from "./VerBrutos";
import "./ia.css";

// Fora do componente: montar demora uns segundos e continua ao mudar de separador ou de peça.
interface Montar {
  aMontar: boolean;
  avisos: string[];
  custou: number | null;
  /** O que se está a acabar, já com os planos montados. */
  texto?: string;
}
const NADA: Montar = { aMontar: false, avisos: [], custou: null };
const estados = new Map<string, Montar>();
const ouvintes = new Set<() => void>();
function mudar(id: string, e: Montar) {
  estados.set(id, e);
  ouvintes.forEach((f) => f());
}

export function duracaoDoDestino(p: Projecto): [number, number] | null {
  const d = predefinicao(p.destino.codigo);
  return d?.duracaoMaxS == null ? null : [d.duracaoMinS ?? 5, d.duracaoMaxS];
}

/** Monta e junta ao projecto. Falha com uma frase para o ecrã. */
export async function montarProjecto(projecto: Projecto, mudarCorte: Edicao["mudarCorte"], comIa: boolean): Promise<{ avisos: string[]; custou: number }> {
  const { id } = projecto;
  if (estados.get(id)?.aMontar) throw new Error("a IA já está a montar esta peça");
  mudar(id, { ...NADA, aMontar: true });
  try {
    const r = await iaMontar(projecto, duracaoDoDestino(projecto), comIa);
    let serviu = false;
    const avisos = await mudarCorte(r.com_ia ? "Montar com a IA" : "Montar com as regras", (p) => {
      const novo = comMontagem(p, projecto, r);
      serviu = novo !== null;
      return novo ?? p;
    });
    const dizer = serviu ? [...r.avisos, ...avisos] : ["Mudaste os cortes enquanto a IA montava, e ficou o que decidiste. Monta outra vez se quiseres."];
    mudar(id, { aMontar: false, avisos: dizer, custou: r.custou > 0 ? r.custou : null });
    return { avisos: dizer, custou: r.custou };
  } catch (e) {
    mudar(id, { ...NADA, avisos: [String(e)] });
    throw e;
  }
}

export function EscolhasDaIa({ projecto, caminho, edicao }: NoMontar) {
  const { id } = projecto;
  const m = useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => void ouvintes.delete(f);
    },
    () => estados.get(id) ?? NADA,
  );
  const disponivel = useDisponivel();
  const temIa = disponivel === null ? null : disponivel.ia === null;
  const [custo, setCusto] = useState<number | null>(null);
  const [andamento, setAndamento] = useState(""); // uma aula monta-se por partes
  useEffect(() => {
    if (!m.aMontar) return;
    setAndamento("");
    const parar = listen<ProgressoDaIa>("ia-progresso", (e) => e.payload.bruto_id === id && setAndamento(e.payload.texto));
    return () => void parar.then((f) => f());
  }, [m.aMontar, id]);
  const [erro, setErro] = useState<string | null>(null);
  const actual = useRef(projecto);
  actual.current = projecto;

  const editada = projecto.linha_do_tempo.editada_a_mao;
  const ouvidos = projecto.corte.transcricoes.length;
  const vistos = projecto.ia.planos.length;
  useEffect(() => {
    if (ouvidos === 0 || m.aMontar) return;
    let vivo = true;
    void iaMontarCusto(actual.current).then((c) => vivo && setCusto(c)).catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [id, ouvidos, vistos, m.aMontar]);

  // Sem ver os vídeos, a IA só monta pelo que ouviu: propõe-se vê-los primeiro.
  const porVer = temIa ? porVerNoProjecto(projecto) : 0;
  const custoDeVer = useCustoDeVer(projecto, porVer);
  const decisoes = projecto.ia.decisoes.filter((d) => d.area === "corte");
  if (decisoes.length === 0) return null; // a primeira montagem é a do botão grande (montar/MontarComIa.tsx)
  const perguntas = decisoes.filter((d) => d.estado === "pergunta");
  const escolhas = decisoes.filter((d) => d.estado !== "pergunta");
  const fazer = (nome: string, f: (p: Projecto) => Projecto) => {
    setErro(null);
    edicao.mudarCorte(nome, f).then((a) => a.length > 0 && setErro(a.join(" "))).catch((e) => setErro(`Não ficou feito: ${String(e)}`));
  };
  const outraVez = async () => {
    const r = await montarProjecto(projecto, edicao.mudarCorte, temIa === true);
    mudar(id, { ...NADA, aMontar: true });
    const fim = await acabarOVideo({ id, caminho, comIa: temIa === true, primeira: false, dizer: (texto) => mudar(id, { ...NADA, aMontar: true, texto }) })
      .catch((e) => ({ avisos: [`Ficou montado, mas por acabar: ${String(e)}`], custou: 0 }));
    mudar(id, { aMontar: false, avisos: [...r.avisos, ...fim.avisos], custou: r.custou + fim.custou || null });
  };
  const falta = escolhas.length > 0 ? faltaDizer(projecto, fichaDe(projecto.objectivo.codigo)) : [];
  const total = clipsDeVideo(projecto).reduce((s, c) => s + duracaoDoClip(c), 0);

  return (
    <section className="cartao corte-pilha" aria-label="As escolhas da IA">
      <div className="corte-pilha-curta">
        <h2>As escolhas da IA</h2>
        <span className="mut pequeno">
          {`${escolhas.length === 1 ? "Fez 1 escolha" : `Fez ${escolhas.length} escolhas`} e o vídeo ficou com ${Math.round(total / 1000)} s.`}
        </span>
      </div>

      {perguntas.map((d) => (
        <div key={d.id} className="ia-pergunta" role="group" aria-label={d.titulo}>
          <span className="forte">{d.titulo}</span>
          {d.viu && <span className="mut pequeno">{d.viu}</span>}
          <div className="corte-linha">
            <Botao onClick={() => fazer("Tirar o plano", (p) => responder(p, d.id, true))}>Tirar</Botao>
            <Botao onClick={() => fazer("Deixar o plano", (p) => responder(p, d.id, false))}>Deixar ficar</Botao>
            <VerDecisao d={d} projecto={projecto} />
          </div>
        </div>
      ))}

      {falta.length > 0 && <p className="corte-aviso">Não encontrei {falta.join(", nem ")}, dito ou escrito no vídeo. Confirma antes de publicares.</p>}
      <Capitulos projecto={projecto} />
      {decisoes.length > 0 && <AprenderComEsta projecto={projecto} />}

      {m.aMontar && <p className="mut pequeno" role="status">{m.texto || andamento || "A IA está a montar e a ver de perto os planos que escolheu. Demora um ou dois minutos."}</p>}
      <details className="corte-definicoes">
        <summary>{escolhas.length === 0 ? "Montar outra vez" : `Ver ${escolhas.length === 1 ? "a escolha" : `as ${escolhas.length} escolhas`} e porquê`}</summary>
        <div className="corte-pilha">
          {escolhas.length > 0 && (
            <ul className="ia-planos">
              {escolhas.map((d) => (
                <Escolha key={d.id} d={d} projecto={projecto} editada={editada} fazer={fazer} trancar={() => void edicao.editar(d.trancada ? "Destrancar" : "Trancar", (p) => trancar(p, d.id))} />
              ))}
            </ul>
          )}
          {m.aMontar ? null : editada ? (
            <p className="mut pequeno">Já mexeste nos cortes à mão, e a IA não os refaz. «Voltar ao corte automático», em «Mais» na linha do tempo, deixa-a montar outra vez.</p>
          ) : (
            <div className="corte-pilha-curta">
              {porVer > 0 && (
                <>
                  <span className="pequeno">A IA ainda não viu {porVer === 1 ? "1 dos vídeos" : `${porVer} dos vídeos`}. Se montar agora, escolhe só pelo que ouviu.</span>
                  <div>
                    <Botao disabled={custoDeVer === null} title="Manda uns fotogramas de cada plano à Anthropic" onClick={() => custoDeVer !== null && void verTudo(projecto, caminho, custoDeVer)}>
                      Ver com a IA primeiro
                    </Botao>
                  </div>
                  {custoDeVer !== null && <span className="mut pequeno">Ver custa cerca de {dolares(custoDeVer)}.</span>}
                </>
              )}
              <div>
                <Botao disabled={temIa === null} onClick={() => void outraVez().catch(() => undefined)}>Montar outra vez</Botao>
              </div>
              <span className="mut pequeno">
                {temIa === false
                  ? "Sem a IA, tira as pausas, as repetições e o que não se aproveita. Não custa nada."
                  : `${custo === null ? "" : `Custa cerca de ${dolares(custo)}. `}O que desfizeste, trancaste ou respondeste fica como está.`}
              </span>
            </div>
          )}
        </div>
      </details>
      {m.custou !== null && <p className="mut pequeno" role="status">Custou {dolares(m.custou)}.</p>}
      {[...m.avisos, ...(erro ? [erro] : [])].map((a) => <p key={a} className="corte-aviso" role="alert">{a}</p>)}
    </section>
  );
}

/** Quanto custa ver o que falta; `null` enquanto não se sabe. */
function useCustoDeVer(projecto: Projecto, porVer: number): number | null {
  const [custo, setCusto] = useState<number | null>(null);
  useEffect(() => {
    if (porVer === 0) return;
    let vivo = true;
    void iaEstado(projecto).then((e) => vivo && setCusto(e.reduce((s, x) => s + porPagar(x), 0))).catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [projecto.id, porVer, projecto.ia.planos.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return custo;
}

/** Nas aulas: onde começa cada assunto, já no vídeo montado, para colar no YouTube. */
function Capitulos({ projecto }: { projecto: Projecto }) {
  const [copiado, setCopiado] = useState(false);
  const v = capitulosNoVideo(projecto);
  if (v.length === 0) return null;
  return (
    <details className="corte-definicoes">
      <summary>{v.length === 1 ? "1 capítulo" : `${v.length} capítulos`}</summary>
      <div className="corte-pilha">
        <ul className="ia-planos">
          {v.map((x) => <li key={`${x.aos_ms} ${x.titulo}`} className="ia-plano ia-linha"><span>{x.titulo}</span><span className="mut pequeno ia-quando">{duracao(x.aos_ms)}</span></li>)}
        </ul>
        <div><Botao onClick={() => void navigator.clipboard.writeText(v.map((x) => `${duracao(x.aos_ms)} ${x.titulo}`).join("\n")).then(() => setCopiado(true))}>{copiado ? "Copiado" : "Copiar para o YouTube"}</Botao></div>
      </div>
    </details>
  );
}

function Escolha(props: { d: Decisao; projecto: Projecto; editada: boolean; fazer: (nome: string, f: (p: Projecto) => Projecto) => void; trancar: () => void }) {
  const { d, projecto, fazer } = props;
  const desfeita = d.estado === "desfeita";
  // A ordem só se troca numa linha do tempo que a IA ainda monta.
  const parada = props.editada && (d.ordem.length > 0 || Boolean(d.abre));
  return (
    <li className="ia-plano">
      <details className={"ia-escolha" + (desfeita ? " desfeita" : "")}>
        <summary>
          <span>{d.titulo}</span>
          {desfeita ? <span className="corte-tipo">Desfeito</span> : d.trancada && !d.pedido && <span className="corte-tipo">Trancado</span>}
        </summary>
        <dl className="montar-ficha">
          {d.viu && <><dt>Viu</dt><dd>{d.viu}</dd></>}
          {d.ouviu && <><dt>Ouviu</dt><dd>{d.ouviu}</dd></>}
          <dt>Fez</dt>
          <dd>{d.fez}</dd>
        </dl>
        <div className="corte-linha">
          <Botao disabled={parada} title={parada ? "Já trocaste planos à mão: a ordem é a tua" : undefined} onClick={() => fazer(desfeita ? `Voltar a: ${d.titulo}` : `Desfazer: ${d.titulo}`, (p) => trocar(p, d.id))}>
            {desfeita ? "Voltar a pôr" : "Desfazer"}
          </Botao>
          {!desfeita && !d.pedido && <Botao aria-pressed={d.trancada} title="Uma escolha trancada não muda quando a IA montar outra vez" onClick={props.trancar}>{d.trancada ? "Destrancar" : "Trancar"}</Botao>}
          <VerDecisao d={d} projecto={projecto} />
        </div>
      </details>
    </li>
  );
}

/** Mostra no visor o trecho de que a escolha fala; com vários, cada clique passa ao seguinte. */
function VerDecisao({ d, projecto }: { d: Decisao; projecto: Projecto }) {
  const vez = useRef(0);
  const trechos = d.abre ? [d.abre.trecho] : d.ordem.length > 0 ? d.ordem.slice(0, 1) : projecto.corte.sugestoes.filter((s) => d.sugestao_ids.includes(s.id));
  if (trechos.length === 0) return null;
  return (
    <Botao
      onClick={() => {
        const t = trechos[vez.current++ % trechos.length];
        mostrarTrecho({ bruto_id: t.bruto_id, inicio_ms: t.inicio_ms, fim_ms: t.fim_ms, motivo: d.titulo });
      }}
    >
      {trechos.length > 1 ? `Ver (${trechos.length})` : "Ver"}
    </Botao>
  );
}

/** Separador Plano: o que a IA viu no plano debaixo do cursor e porque é que ele está assim. */
export function PlanoVistoPelaIa({ projecto, clip }: NoMontar) {
  if (!clip) return null;
  const comum = (x: { inicio_ms: number; fim_ms: number }) => Math.min(x.fim_ms, clip.saida_ms) - Math.max(x.inicio_ms, clip.entrada_ms);
  const ve = projecto.ia.planos.filter((x) => x.bruto_id === clip.bruto_id && comum(x) > 300).sort((a, b) => a.inicio_ms - b.inicio_ms);
  const porque = escolhasDoTrecho(projecto, clip);
  if (ve.length === 0 && porque.length === 0) return null;
  return (
    <section className="cartao" aria-label="O que a IA diz deste plano">
      <dl className="montar-ficha">
        {ve.length > 0 && <><dt>Vê</dt><dd>{ve.map((x) => x.descricao).join("; ")}</dd></>}
        {porque.length > 0 && <><dt>Fez</dt><dd>{porque.map((d) => d.titulo).join("; ")}</dd></>}
      </dl>
    </section>
  );
}
