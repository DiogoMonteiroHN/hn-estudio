// F1 · Primeiro corte: analisar os brutos, sugestões para aceitar ou recusar, e legendas. O Montar põe cada um no seu sítio.
// Regra do plano: o agente sugere; nada é cortado sem o Davi aceitar.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { listen } from "@tauri-apps/api/event";
import { Botao, Cartao } from "../base/componentes";
import { mostrarTrecho } from "./visorEventos";
import { semEstesCortes } from "../ia/decisoes"; // olhos
import { perguntar, useDisponivel } from "../ia/disponivel"; // olhos
import { reencaixarTextos, type TextoCorrigido } from "./edicao";
import type { Edicao } from "./edicaoDoProjecto";
import { EditarLegendas } from "./EditarLegendas";
import { cortesPorDecidir } from "../montar/aSeguir";
import type { NoMontar } from "../montar/contexto";
import { type EstiloLegendas, type Projecto, type Sugestao } from "./projecto";
import {
  chaveApagar,
  chaveGuardar,
  chavesEstado,
  corteAnalisar,
  corteLegendasVerificar,
  corteRecuperar,
  duracao,
  megabytes,
  modeloDescarregar,
  modelosEstado,
  type Analise,
  type EstadoModelo,
  type ModoAnalise,
  type Motor,
  type NomeModelo,
  type Servico,
  type Progresso,
  type VerificacaoLegendas,
} from "./api";

type Alterar = (f: (p: Projecto) => Projecto) => void;

function useProgresso<T = Progresso>(evento: string) {
  const [p, setP] = useState<T | null>(null);
  useEffect(() => {
    const parar = listen<T>(evento, (e) => setP(e.payload));
    return () => {
      void parar.then((f) => f());
    };
  }, [evento]);
  return [p, setP] as const;
}

function Barra({ fraccao }: { fraccao: number | null }) {
  return (
    <div className="corte-barra" role="progressbar" aria-valuenow={fraccao == null ? undefined : Math.round(fraccao * 100)}>
      <div className={fraccao == null ? "indeterminada" : ""} style={{ width: fraccao == null ? "30%" : `${fraccao * 100}%` }} />
    </div>
  );
}

/**
 * Junta o resultado da análise ao projecto como ele está AGORA: o que se decidiu durante a análise mantém-se, e o que
 * é de brutos entretanto tirados fica de fora.
 */
function juntarAnalise(p: Projecto, r: Analise): { p: Projecto; perdidas: TextoCorrigido[] } {
  const c = p.corte;
  const existe = (id: string) => p.brutos.some((b) => b.id === id);
  // As perguntas da IA (planos por decidir) também ficam: a análise não as refaz.
  const decididas = c.sugestoes.filter((s) => s.estado !== "pendente" || s.tipo === "plano");
  // O mesmo trecho, ou quase (≥ 80% em comum) — a mesma régua de `sugerir` no Rust.
  const jaDecidida = (n: Sugestao) =>
    decididas.some(
      (s) =>
        s.bruto_id === n.bruto_id &&
        s.tipo === n.tipo &&
        Math.min(s.fim_ms, n.fim_ms) - Math.max(s.inicio_ms, n.inicio_ms) >=
          0.8 * (Math.max(s.fim_ms, n.fim_ms) - Math.min(s.inicio_ms, n.inicio_ms)),
    );
  const transcricoes = [
    ...r.transcricoes.filter((t) => existe(t.bruto_id)),
    ...c.transcricoes.filter((t) => !r.transcricoes.some((x) => x.bruto_id === t.bruto_id)),
  ];
  // As pendentes vêm da análise; as decididas são as do projecto (também as que se desfizeram entretanto).
  const sugestoes = [
    ...decididas,
    ...r.sugestoes.filter((s) => existe(s.bruto_id) && !jaDecidida(s)).map((s) => ({ ...s, estado: "pendente" as const })),
  ];
  // As legendas corrigidas à mão voltam a encaixar-se nas palavras; as que não encaixarem dizem-se ao Davi.
  const { textos, perdidas } = reencaixarTextos(p.legendas.textos, c.transcricoes, transcricoes);
  return { p: { ...p, corte: { ...c, transcricoes, sugestoes }, legendas: { ...p.legendas, textos } }, perdidas };
}

/** Estado da análise de cada projecto. Fora do componente: a análise continua quando se sai do Montar ou se troca de peça. */
interface EstadoDaAnalise {
  aAnalisar: boolean;
  erro: string | null;
  erros: [string, string][];
  avisos: string[];
}
const SEM_ANALISE: EstadoDaAnalise = { aAnalisar: false, erro: null, erros: [], avisos: [] };
const analises = new Map<string, EstadoDaAnalise>();
const ouvintes = new Set<() => void>();
function mudarAnalise(id: string, e: Partial<EstadoDaAnalise>) {
  analises.set(id, { ...(analises.get(id) ?? SEM_ANALISE), ...e });
  ouvintes.forEach((f) => f());
}
function useAnalise(id: string): EstadoDaAnalise {
  return useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => ouvintes.delete(f);
    },
    () => analises.get(id) ?? SEM_ANALISE,
  );
}

/** Junta uma análise ao projecto e mostra o que há a dizer sobre ela. */
async function receber(id: string, mudarCorte: Edicao["mudarCorte"], r: Analise) {
  let perdidas: TextoCorrigido[] = [];
  const avisos = await mudarCorte(null, (p) => {
    const j = juntarAnalise(p, r);
    perdidas = j.perdidas;
    return j.p;
  });
  if (perdidas.length > 0) {
    avisos.push(`Estas correcções tuas nas legendas já não encaixam no que se ouviu agora e saíram: ${perdidas.map((t) => `«${t.texto || `(apagado) ${t.ouvido}`}»`).join(", ")}.`);
  }
  mudarAnalise(id, { erros: r.erros, avisos: [...r.avisos, ...avisos] });
}
function useReceberAnalise({ projecto: { id }, edicao: { mudarCorte } }: Pick<NoMontar, "projecto" | "edicao">) {
  return useCallback((r: Analise) => receber(id, mudarCorte, r), [mudarCorte, id]);
}

/** Ouve os brutos que faltam sem ecrã nenhum aberto (montar em lote). Devolve os que não se conseguiram ouvir. */
export async function ouvirOQueFalta(projecto: Projecto, mudarCorte: Edicao["mudarCorte"]): Promise<[string, string][]> {
  const { id } = projecto;
  if (analises.get(id)?.aAnalisar) throw new Error("esta peça já está a ser analisada");
  mudarAnalise(id, { ...SEM_ANALISE, aAnalisar: true });
  try {
    const r = await corteAnalisar(projecto, lerMotor(), MODELO, "novos");
    await receber(id, mudarCorte, r);
    return r.erros;
  } finally {
    mudarAnalise(id, { aAnalisar: false });
  }
}

/** O editor fechou-se a meio de uma análise? O que já se tinha transcrito (e pago) volta ao projecto. */
export function useRecuperarAnalise({ projecto, caminho, edicao }: Pick<NoMontar, "projecto" | "caminho" | "edicao">) {
  const { id } = projecto;
  const receberAnalise = useReceberAnalise({ projecto, edicao });
  useEffect(() => {
    if (analises.get(id)?.aAnalisar) return;
    corteRecuperar(caminho, projecto)
      .then(async (r) => {
        if (!r || analises.get(id)?.aAnalisar) return;
        await receberAnalise(r);
      })
      .catch((e) => console.warn("Transcrições guardadas:", e));
  }, [caminho, id]); // eslint-disable-line react-hooks/exhaustive-deps
}

// ── Os três bocados que o Montar arruma (base/registo.tsx) ──
export function AnalisarBrutos({ projecto, edicao }: NoMontar) {
  return <Analisar projecto={projecto} receberAnalise={useReceberAnalise({ projecto, edicao })} />;
}
export function SugestoesDoCorte({ projecto, edicao }: NoMontar) {
  return projecto.corte.sugestoes.length > 0 ? <Sugestoes projecto={projecto} mudarCorte={edicao.mudarCorte} /> : null;
}
export function LegendasDoCorte({ projecto, alterar, edicao }: NoMontar) {
  if (projecto.corte.transcricoes.length > 0) return <Legendas projecto={projecto} alterar={alterar} edicao={edicao} />;
  return <Cartao titulo="Legendas"><p className="mut">Aparecem depois do primeiro corte, a partir do que se ouve nos brutos.</p></Cartao>;
}

const MODELO: NomeModelo = "small";
const CHAVE_MOTOR = "hn-estudio.corte.motor";

function lerMotor(): Motor {
  try {
    return localStorage.getItem(CHAVE_MOTOR) === "whisper" ? "whisper" : "scribe";
  } catch {
    return "scribe";
  }
}

/** Definições da transcrição: motor e chaves (guardadas no cofre do Windows; o ecrã nunca as lê de volta). */
function Definicoes(props: { motor: Motor; mudarMotor: (m: Motor) => void; chaves: Record<Servico, boolean> | null; actualizar: () => void }) {
  const [valores, setValores] = useState<Record<Servico, string>>({ elevenlabs: "", anthropic: "" });
  const [erro, setErro] = useState<string | null>(null);
  const guardar = async (s: Servico) => {
    setErro(null);
    try {
      await chaveGuardar(s, valores[s]);
      setValores((v) => ({ ...v, [s]: "" }));
      props.actualizar();
    } catch (e) {
      setErro(String(e));
    }
  };
  const apagar = async (s: Servico) => {
    setErro(null);
    try {
      await chaveApagar(s);
      props.actualizar();
    } catch (e) {
      setErro(String(e));
    }
  };
  const linha = (s: Servico, nome: string, para: string) => (
    <div className="corte-linha corte-chave" key={s}>
      <span className="corte-chave-nome">{nome}</span>
      <span className="mut">{para}</span>
      {props.chaves?.[s] ? (
        <>
          <span className="corte-estado"><span className="ponto ok" />Guardada no cofre do Windows</span>
          <Botao variante="fantasma" onClick={() => apagar(s)}>Apagar</Botao>
        </>
      ) : (
        <>
          <input
            type="password"
            autoComplete="off"
            placeholder="Cola aqui a chave"
            value={valores[s]}
            onChange={(e) => setValores((v) => ({ ...v, [s]: e.target.value }))}
            aria-label={`Chave ${nome}`}
          />
          <Botao onClick={() => guardar(s)} disabled={valores[s].trim().length < 10}>Guardar</Botao>
        </>
      )}
    </div>
  );
  return (
    <details className="corte-definicoes">
      <summary>Definições da transcrição</summary>
      <div className="corte-pilha">
        <div className="corte-linha">
          <label className="corte-caixa"><input type="radio" checked={props.motor === "scribe"} onChange={() => props.mudarMotor("scribe")} /> ElevenLabs Scribe (recomendado — o som da voz vai para o ElevenLabs)</label>
          <label className="corte-caixa"><input type="radio" checked={props.motor === "whisper"} onChange={() => props.mudarMotor("whisper")} /> whisper neste computador (sem rede, mais lento, apaga repetições)</label>
        </div>
        {linha("elevenlabs", "ElevenLabs", "transcrição com tempos")}
        {linha("anthropic", "Anthropic", "o Claude lê o texto: takes, ortografia, legendas")}
        {erro && <p className="corte-erro">{erro}</p>}
      </div>
    </details>
  );
}

function Analisar({ projecto, receberAnalise }: { projecto: Projecto; receberAnalise: (r: Analise) => Promise<void> }) {
  const [modelos, setModelos] = useState<EstadoModelo[] | null>(null);
  const [aDescarregar, setADescarregar] = useState(false);
  const { aAnalisar, erro, erros, avisos } = useAnalise(projecto.id);
  const setErro = (e: string | null) => mudarAnalise(projecto.id, { erro: e });
  const [descarga] = useProgresso<{ bytes: number; total: number }>("modelo-progresso");
  const [progresso, setProgresso] = useProgresso("corte-progresso");
  const [motor, setMotor] = useState<Motor>(lerMotor);
  const [chaves, setChaves] = useState<Record<Servico, boolean> | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const disponivel = useDisponivel(); // pelo Hub ou, em teste, com a chave local

  const actualizar = () => modelosEstado().then(setModelos).catch((e) => setErro(String(e)));
  const actualizarChaves = () => {
    perguntar();
    return chavesEstado().then(setChaves).catch(() => setChaves(null));
  };
  useEffect(() => {
    void actualizar();
    void actualizarChaves();
  }, []);
  const mudarMotor = (m: Motor) => {
    setMotor(m);
    try {
      localStorage.setItem(CHAVE_MOTOR, m);
    } catch {
      /* fica só nesta sessão */
    }
  };

  const modelo = modelos?.find((m) => m.modelo === MODELO);
  const porAnalisar = projecto.brutos.filter((b) => !projecto.corte.transcricoes.some((t) => t.bruto_id === b.id));

  const tudoFeito = projecto.brutos.length > 0 && porAnalisar.length === 0 && !aAnalisar;
  const semClaude = projecto.corte.transcricoes.filter((t) => !t.claude && t.palavras.length > 0).length;
  const motorPronto = motor === "scribe" ? disponivel?.ouvir === null : Boolean(modelo?.presente);

  const descarregar = async () => {
    setErro(null);
    setADescarregar(true);
    try {
      await modeloDescarregar(MODELO);
      await actualizar();
    } catch (e) {
      setErro(String(e));
    } finally {
      setADescarregar(false);
    }
  };

  const analisar = async (modo: ModoAnalise = "novos") => {
    const id = projecto.id;
    if (analises.get(id)?.aAnalisar) return; // já está a correr (e o Scribe cobra cada uma)
    setConfirmar(false);
    mudarAnalise(id, { ...SEM_ANALISE, aAnalisar: true });
    setProgresso({ etapa: "transcrever", texto: "A começar", fraccao: 0 });
    try {
      const r = await corteAnalisar(projecto, motor, MODELO, modo);
      await receberAnalise(r);
    } catch (e) {
      mudarAnalise(id, { erro: String(e) });
    } finally {
      mudarAnalise(id, { aAnalisar: false });
      setProgresso(null);
    }
  };

  const deNovo = (
    <>
      {!aAnalisar && projecto.corte.transcricoes.length > 0 && (
        <div className="corte-linha">
          {semClaude > 0 && disponivel?.ia === null && (
            <Botao onClick={() => analisar("claude")} title="O Claude lê as transcrições que já existem; não se volta a transcrever">
              Pedir ao Claude ({semClaude})
            </Botao>
          )}
          {motorPronto && !confirmar && <Botao variante="fantasma" onClick={() => setConfirmar(true)}>Analisar de novo…</Botao>}
        </div>
      )}
      {confirmar && !aAnalisar && (
        <div className="corte-aviso corte-pilha-curta">
          <span>
            Transcrever outra vez {projecto.brutos.length === 1 ? "o bruto" : `os ${projecto.brutos.length} brutos`}?
            {motor === "scribe" ? " O ElevenLabs volta a cobrar por isso." : ""} O que já decidiste mantém-se, e se algum falhar fica
            a análise que tinha.
            {projecto.linha_do_tempo.editada_a_mao ? " A linha do tempo que editaste à mão fica como está." : ""}
            {projecto.legendas.textos.length > 0
              ? " As legendas que corrigiste voltam a encaixar-se nas palavras; se alguma não encaixar, sai e eu digo-te qual."
              : ""}
          </span>
          <div className="corte-linha">
            <Botao onClick={() => analisar("de_novo")}>Sim, analisar de novo</Botao>
            <Botao variante="fantasma" onClick={() => setConfirmar(false)}>Deixar como está</Botao>
          </div>
        </div>
      )}
    </>
  );
  const resto = (
    <>
      {avisos.map((a) => (
        <Aviso key={a} texto={a} />
      ))}
      <Definicoes motor={motor} mudarMotor={mudarMotor} chaves={chaves} actualizar={actualizarChaves} />
    </>
  );
  const falhas = (
    <>
      {erro && <p className="corte-erro">{erro}</p>}
      {erros.length > 0 && (
        <div className="corte-erro">
          {erros.map(([n, e]) => (
            <div key={n}><strong>{n}</strong>: {e}</div>
          ))}
        </div>
      )}
    </>
  );

  // Já feito: uma linha só, e o que se pode repetir fica lá dentro.
  if (tudoFeito) {
    return (
      <section className="cartao corte-pilha">
        <details className="corte-feito">
          <summary>Primeiro corte automático <span className="chip chip-ok">Feito</span></summary>
          <div className="corte-pilha">
            {deNovo}
            {resto}
          </div>
        </details>
        {falhas}
      </section>
    );
  }

  return (
    <section className="cartao corte-pilha">
      <div className="corte-linha corte-entre">
        <div>
          <h2>Primeiro corte automático</h2>
          <div className="mut">
            A IA ouve os brutos, encontra pausas e frases repetidas e propõe cortes. Tu aceitas ou recusas cada um.
          </div>
        </div>
        {motor === "scribe" && disponivel?.ouvir ? (
          <span className="mut">{disponivel.ouvir} Ou escolhe o whisper, no mesmo sítio.</span>
        ) : motor === "whisper" && modelo && !modelo.presente ? (
          <Botao variante="principal" onClick={descarregar} disabled={aDescarregar}>
            {aDescarregar ? "A descarregar…" : `Descarregar o modelo de voz (${megabytes(modelo.tamanho)})`}
          </Botao>
        ) : (
          <Botao variante="principal" onClick={() => analisar()} disabled={aAnalisar || porAnalisar.length === 0 || !modelo}>
            {aAnalisar
              ? "A analisar…"
              : porAnalisar.length === 0
                ? "Importa brutos primeiro"
                : `Analisar ${porAnalisar.length} bruto${porAnalisar.length === 1 ? "" : "s"}`}
          </Botao>
        )}
      </div>
      {aDescarregar && descarga && (
        <div className="corte-pilha-curta">
          <Barra fraccao={descarga.bytes / descarga.total} />
          <span className="mut">{megabytes(descarga.bytes)} de {megabytes(descarga.total)} · só da primeira vez</span>
        </div>
      )}
      {aAnalisar && (
        <div className="corte-pilha-curta">
          <Barra fraccao={progresso?.fraccao ?? null} />
          <span className="mut">{progresso?.texto ?? "A análise continua"}</span>
        </div>
      )}
      {deNovo}
      {falhas}
      {resto}
    </section>
  );
}

/** O aviso de não haver chave vem do Rust com os nomes técnicos: aqui diz-se o que muda para quem edita. */
function Aviso({ texto }: { texto: string }) {
  if (!texto.startsWith("Sem chave da Anthropic")) return <p className="corte-aviso">{texto}</p>;
  return (
    <details className="corte-definicoes">
      <summary>A IA ouviu, mas não leu o texto</summary>
      <p className="mut">Vê com mais atenção as frases repetidas e a ortografia das legendas. {texto} A chave põe-se nas definições, em baixo.</p>
    </details>
  );
}

function intervalo(s: Sugestao) {
  return `${duracao(s.inicio_ms)}–${duracao(s.fim_ms)}`;
}

function Sugestoes({ projecto, mudarCorte }: { projecto: Projecto; mudarCorte: Edicao["mudarCorte"] }) {
  const [verDecididas, setVerDecididas] = useState(false);
  const nomes = useMemo(() => Object.fromEntries(projecto.brutos.map((b) => [b.id, b.nome])), [projecto.brutos]);
  const pendentes = cortesPorDecidir(projecto); // as perguntas da IA respondem-se no cartão dela
  const decididas = projecto.corte.sugestoes.filter((s) => s.estado !== "pendente");
  const poupado = projecto.corte.sugestoes
    .filter((s) => s.estado === "aceite")
    .reduce((t, s) => t + (s.fim_ms - s.inicio_ms), 0);

  const [erro, setErro] = useState<string | null>(null);
  const decidir = async (ids: string[], estado: Sugestao["estado"]) => {
    setErro(null);
    try {
      const nome = estado === "aceite" ? "Aceitar" : estado === "recusada" ? "Recusar" : "Voltar a decidir";
      const avisos = await mudarCorte(`${nome} ${ids.length === 1 ? "sugestão" : `${ids.length} sugestões`}`, (p) => ({
        ...p,
        corte: { ...p.corte, sugestoes: p.corte.sugestoes.map((s) => (ids.includes(s.id) ? { ...s, estado } : s)) },
        ia: semEstesCortes(p.ia, ids), // decidido aqui, já não é da IA: ela não o refaz
      }));
      if (avisos.length > 0) setErro(avisos.join(" "));
    } catch (e) {
      setErro(`A linha do tempo não se montou: ${String(e)}`);
    }
  };

  const pausas = pendentes.filter((s) => s.tipo === "pausa");
  const lista = verDecididas ? decididas : pendentes;

  return (
    <section className="cartao corte-pilha">
      <div className="corte-linha corte-entre">
        <div>
          <h2>Sugestões</h2>
          <div className="mut">
            {pendentes.length} por decidir · {decididas.length} decidida{decididas.length === 1 ? "" : "s"}
            {poupado > 0 ? ` · tira ${duracao(poupado)}` : ""}
          </div>
        </div>
        <div className="corte-linha">
          {decididas.length > 0 && (
            <Botao onClick={() => setVerDecididas(!verDecididas)}>{verDecididas ? "Ver por decidir" : "Ver decididas"}</Botao>
          )}
          {!verDecididas && pausas.length > 1 && (
            <Botao onClick={() => decidir(pausas.map((s) => s.id), "aceite")}>Aceitar as {pausas.length} pausas</Botao>
          )}
        </div>
      </div>
      {erro && <p className="corte-erro">{erro}</p>}
      {lista.length === 0 && verDecididas && <p className="mut">Nada decidido ainda.</p>}
      <ul className="corte-sugestoes">
        {lista.map((s) => (
          <li key={s.id} className={"corte-sugestao " + s.estado}>
            <span className={"corte-tipo " + s.tipo}>{s.tipo === "pausa" ? "Pausa" : s.tipo === "plano" ? "Plano" : "Frase repetida"}</span>
            <div className="corte-pilha-curta corte-cresce">
              <div className="corte-nome">{s.motivo}</div>
              <div className="mut mono">{nomes[s.bruto_id] ?? "?"} · {intervalo(s)}</div>
            </div>
            <Botao
              onClick={() => mostrarTrecho({ bruto_id: s.bruto_id, inicio_ms: s.inicio_ms, fim_ms: s.fim_ms, motivo: s.motivo })}
            >
              Ver
            </Botao>
            {s.estado === "pendente" ? (
              <div className="corte-linha">
                <Botao onClick={() => decidir([s.id], "aceite")}>Aceitar</Botao>
                <Botao onClick={() => decidir([s.id], "recusada")}>Agora não</Botao>
              </div>
            ) : (
              <div className="corte-linha">
                <span className="mut">{s.estado === "aceite" ? "Aceite" : "Recusada"}</span>
                <Botao variante="fantasma" onClick={() => decidir([s.id], "pendente")}>Desfazer</Botao>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Legendas({ projecto, alterar, edicao }: { projecto: Projecto; alterar: Alterar; edicao: Edicao }) {
  const e = projecto.legendas.estilo;
  const mudar = (parte: Partial<EstiloLegendas>) =>
    alterar((p) => ({ ...p, legendas: { ...p.legendas, estilo: { ...p.legendas.estilo, ...parte } } }));
  const pendentes = projecto.corte.sugestoes.filter((s) => s.estado === "pendente").length;
  const [verif, setVerif] = useState<VerificacaoLegendas | null>(null);
  // Refeitas sempre que o corte (linha do tempo) ou o estilo mudam — nunca ficam presas a um corte antigo.
  useEffect(() => {
    if (pendentes > 0) {
      setVerif(null);
      return;
    }
    corteLegendasVerificar(projecto).then(setVerif).catch(() => setVerif(null));
  }, [pendentes, projecto.linha_do_tempo, projecto.legendas.estilo, projecto.legendas.textos, projecto.corte.transcricoes]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="cartao corte-pilha">
      <div>
        <h2>Legendas</h2>
        <div className="mut">
          Aparecem com a fala e refazem-se sozinhas se o corte mudar.
        </div>
      </div>
      {pendentes > 0 ? (
        <p className="corte-aviso">
          Primeiro o corte: há {pendentes} sugest{pendentes === 1 ? "ão" : "ões"} por decidir. As legendas e a
          exportação esperam pelo corte decidido.
        </p>
      ) : verif ? (
        <div className="corte-pilha-curta">
          {verif.diferencas.length === 0 ? (
            <p className="corte-ok">
              Verificado palavra a palavra: {verif.blocos.length} legendas, sem faltar nem sobrar nada{projecto.legendas.textos.length > 0 ? ", tirando o que corrigiste à mão" : ""}.
            </p>
          ) : (
            <div className="corte-erro">
              {verif.diferencas.map((d) => (
                <div key={d}>{d}</div>
              ))}
            </div>
          )}
          {verif.alteracoes.length > 0 && (
            <details>
              <summary className="mut">O Claude corrigiu {verif.alteracoes.length} palavra{verif.alteracoes.length === 1 ? "" : "s"} do que foi ouvido — ver</summary>
              <ul className="corte-alteracoes">
                {verif.alteracoes.map(([nome, a]) => (
                  <li key={`${nome}-${a.inicio_ms}`} className="mono">
                    {nome} · {duracao(a.inicio_ms)} · «{a.antes}» → «{a.depois}»
                  </li>
                ))}
              </ul>
            </details>
          )}
          {verif.blocos.length > 0 && <EditarLegendas projecto={projecto} verif={verif} edicao={edicao} />}
        </div>
      ) : null}
      <div className="corte-amostra" style={{ fontFamily: e.letra }}>
        {["o", "erro", "que", "estraga"].slice(0, e.max_palavras).map((w, i) => (
          <span
            key={w}
            style={{
              color: i === 1 ? e.cor_destaque : e.cor,
              WebkitTextStroke: `2px ${e.cor_contorno}`,
              paintOrder: "stroke",
              fontSize: Math.round(e.tamanho_px / 2.4),
            }}
          >
            {e.maiusculas ? w.toUpperCase() : w}{" "}
          </span>
        ))}
      </div>
      <details className="corte-definicoes">
        <summary>Mudar o aspecto das legendas</summary>
        <div className="corte-linha corte-legendas-campos">
          <label className="corte-campo">
            <span>Letra</span>
            <input value={e.letra} onChange={(x) => mudar({ letra: x.target.value })} />
          </label>
          <label className="corte-campo">
            <span>Tamanho</span>
            <input type="number" min={24} max={160} value={e.tamanho_px} onChange={(x) => mudar({ tamanho_px: Number(x.target.value) || 64 })} />
          </label>
          <label className="corte-campo">
            <span>Cor</span>
            <input type="color" value={e.cor} onChange={(x) => mudar({ cor: x.target.value.toUpperCase() })} />
          </label>
          <label className="corte-campo">
            <span>Palavra dita</span>
            <input type="color" value={e.cor_destaque} onChange={(x) => mudar({ cor_destaque: x.target.value.toUpperCase() })} />
          </label>
          <label className="corte-campo">
            <span>Contorno</span>
            <input type="color" value={e.cor_contorno} onChange={(x) => mudar({ cor_contorno: x.target.value.toUpperCase() })} />
          </label>
          <label className="corte-campo">
            <span>Palavras por linha</span>
            <input type="number" min={1} max={8} value={e.max_palavras} onChange={(x) => mudar({ max_palavras: Number(x.target.value) || 4 })} />
          </label>
          <label className="corte-campo corte-caixa">
            <input type="checkbox" checked={e.maiusculas} onChange={(x) => mudar({ maiusculas: x.target.checked })} />
            <span>Maiúsculas</span>
          </label>
        </div>
      </details>
    </section>
  );
}
