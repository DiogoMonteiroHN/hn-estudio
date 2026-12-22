// F1 · Primeiro corte: analisar os brutos, sugestões para aceitar/recusar, linha do tempo e exportar.
// Regra do plano: o agente sugere; nada é cortado sem o Davi aceitar.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { listen } from "@tauri-apps/api/event";
import { save } from "@tauri-apps/plugin-dialog";
import { Botao } from "../base/componentes";
import { mostrarTrecho } from "./visorEventos";
import { useNavegacao } from "../base/navegacao";
import { avisosDaZonaSegura, type ElementoNoEcra } from "../base/zonaSegura";
import { avisoDeDuracao } from "../base/destinos";
import { alterarProjecto, type EstiloLegendas, type LinhaDoTempo, type Projecto, type Sugestao } from "./projecto";
import {
  chaveApagar,
  chaveGuardar,
  chavesEstado,
  corteAnalisar,
  corteExportar,
  corteExportarCancelar,
  EXPORTACAO_CANCELADA,
  corteLegendasVerificar,
  corteMontar,
  corteRecuperar,
  corteVerificar,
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
  type Relatorio,
  type VerificacaoLegendas,
  testeGanchos,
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

type MudarCorte = (f: (c: Projecto["corte"], p: Projecto) => Projecto["corte"]) => Promise<void>;

/** Troca só a faixa de vídeo: a música e as outras faixas podem ter mudado enquanto o corte se montava. */
function comVideoDe(actual: LinhaDoTempo, montada: LinhaDoTempo): LinhaDoTempo {
  const video = montada.faixas.find((f) => f.tipo === "video");
  const i = actual.faixas.findIndex((f) => f.tipo === "video");
  if (!video || i < 0) return montada;
  return { ...actual, faixas: actual.faixas.map((f, j) => (j === i ? { ...f, clips: video.clips } : f)) };
}

/**
 * Junta o resultado da análise ao projecto como ele está AGORA: o que se decidiu durante a análise mantém-se, e o que
 * é de brutos entretanto tirados fica de fora.
 */
function juntarAnalise(c: Projecto["corte"], p: Projecto, r: Analise): Projecto["corte"] {
  const existe = (id: string) => p.brutos.some((b) => b.id === id);
  const decididas = c.sugestoes.filter((s) => s.estado !== "pendente");
  // O mesmo trecho, ou quase (≥ 80% em comum) — a mesma régua de `sugerir` no Rust.
  const jaDecidida = (n: Sugestao) =>
    decididas.some(
      (s) =>
        s.bruto_id === n.bruto_id &&
        s.tipo === n.tipo &&
        Math.min(s.fim_ms, n.fim_ms) - Math.max(s.inicio_ms, n.inicio_ms) >=
          0.8 * (Math.max(s.fim_ms, n.fim_ms) - Math.min(s.inicio_ms, n.inicio_ms)),
    );
  return {
    ...c,
    transcricoes: [
      ...r.transcricoes.filter((t) => existe(t.bruto_id)),
      ...c.transcricoes.filter((t) => !r.transcricoes.some((x) => x.bruto_id === t.bruto_id)),
    ],
    // As pendentes vêm da análise; as decididas são as do projecto (também as que se desfizeram entretanto).
    sugestoes: [
      ...decididas,
      ...r.sugestoes.filter((s) => existe(s.bruto_id) && !jaDecidida(s)).map((s) => ({ ...s, estado: "pendente" as const })),
    ],
  };
}

// Montagens da linha do tempo pedidas por projecto. Fora do componente: a análise pode acabar já com outro ecrã aberto.
const montagens = new Map<string, number>();

/** Estado da análise de cada projecto. Fora do componente: a análise continua quando se sai do Corte ou se troca de peça. */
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

export function PrimeiroCorte({ projecto, caminho, alterar }: { projecto: Projecto; caminho: string; alterar: Alterar }) {
  const id = projecto.id;
  // Muda o corte e remonta a linha do tempo. Se entretanto houver outra mudança, a montagem atrasada deita-se fora.
  // Vai pelo ficheiro do projecto: se este ecrã já não o tiver aberto, a mudança grava-se à mesma no projecto certo.
  const mudarCorte = useCallback<MudarCorte>(
    async (f) => {
      const minha = (montagens.get(id) ?? 0) + 1;
      montagens.set(id, minha);
      const novo = await alterarProjecto(caminho, id, (p) => ({ ...p, corte: f(p.corte, p) }));
      if (!novo) throw new Error("O ficheiro do projecto já é de outra peça; esta mudança não ficou gravada.");
      const montada = await corteMontar(novo);
      if (minha !== montagens.get(id)) return;
      await alterarProjecto(caminho, id, (p) => ({ ...p, linha_do_tempo: comVideoDe(p.linha_do_tempo, montada) }));
    },
    [caminho, id],
  );
  // O editor fechou-se a meio de uma análise? O que já se tinha transcrito (e pago) volta ao projecto.
  useEffect(() => {
    if (analises.get(id)?.aAnalisar) return;
    corteRecuperar(caminho, projecto)
      .then(async (r) => {
        if (!r || analises.get(id)?.aAnalisar) return;
        await mudarCorte((c, p) => juntarAnalise(c, p, r));
        mudarAnalise(id, { avisos: r.avisos });
      })
      .catch((e) => console.warn("Transcrições guardadas:", e));
  }, [caminho, id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <Analisar projecto={projecto} mudarCorte={mudarCorte} />
      {projecto.corte.sugestoes.length > 0 && <Sugestoes projecto={projecto} mudarCorte={mudarCorte} />}
      {projecto.corte.transcricoes.length > 0 && <Linha projecto={projecto} />}
      {projecto.corte.transcricoes.length > 0 && <Legendas projecto={projecto} alterar={alterar} />}
      {projecto.corte.transcricoes.length > 0 && <Exportar projecto={projecto} />}
    </>
  );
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

function Analisar({ projecto, mudarCorte }: { projecto: Projecto; mudarCorte: MudarCorte }) {
  const [modelos, setModelos] = useState<EstadoModelo[] | null>(null);
  const [aDescarregar, setADescarregar] = useState(false);
  const { aAnalisar, erro, erros, avisos } = useAnalise(projecto.id);
  const setErro = (e: string | null) => mudarAnalise(projecto.id, { erro: e });
  const [descarga] = useProgresso<{ bytes: number; total: number }>("modelo-progresso");
  const [progresso, setProgresso] = useProgresso("corte-progresso");
  const [motor, setMotor] = useState<Motor>(lerMotor);
  const [chaves, setChaves] = useState<Record<Servico, boolean> | null>(null);
  const [confirmar, setConfirmar] = useState(false);

  const actualizar = () => modelosEstado().then(setModelos).catch((e) => setErro(String(e)));
  const actualizarChaves = () => chavesEstado().then(setChaves).catch(() => setChaves(null));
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

  const semClaude = projecto.corte.transcricoes.filter((t) => !t.claude && t.palavras.length > 0).length;
  const motorPronto = motor === "scribe" ? Boolean(chaves?.elevenlabs) : Boolean(modelo?.presente);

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
      mudarAnalise(id, { erros: r.erros, avisos: r.avisos });
      await mudarCorte((c, p) => juntarAnalise(c, p, r));
    } catch (e) {
      mudarAnalise(id, { erro: String(e) });
    } finally {
      mudarAnalise(id, { aAnalisar: false });
      setProgresso(null);
    }
  };

  return (
    <section className="cartao corte-pilha">
      <div className="corte-linha corte-entre">
        <div>
          <h2>Primeiro corte automático</h2>
          <div className="mut">
            Transcreve os brutos, encontra pausas e takes repetidos (o Claude lê o texto) e sugere cortes. Tu aceitas ou recusas cada um.
          </div>
        </div>
        {motor === "scribe" && chaves && !chaves.elevenlabs ? (
          <span className="mut">Falta a chave do ElevenLabs (definições abaixo) — ou escolhe o whisper</span>
        ) : motor === "whisper" && modelo && !modelo.presente ? (
          <Botao variante="principal" onClick={descarregar} disabled={aDescarregar}>
            {aDescarregar ? "A descarregar…" : `Descarregar o modelo de voz (${megabytes(modelo.tamanho)})`}
          </Botao>
        ) : (
          <Botao variante="principal" onClick={() => analisar()} disabled={aAnalisar || porAnalisar.length === 0 || !modelo}>
            {aAnalisar
              ? "A analisar…"
              : porAnalisar.length === 0
                ? projecto.brutos.length === 0 ? "Importa brutos primeiro" : "Tudo analisado"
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
      {!aAnalisar && projecto.corte.transcricoes.length > 0 && (
        <div className="corte-linha">
          {semClaude > 0 && chaves?.anthropic && (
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
          </span>
          <div className="corte-linha">
            <Botao onClick={() => analisar("de_novo")}>Sim, analisar de novo</Botao>
            <Botao variante="fantasma" onClick={() => setConfirmar(false)}>Deixar como está</Botao>
          </div>
        </div>
      )}
      {erro && <p className="corte-erro">{erro}</p>}
      {avisos.map((a) => (
        <p key={a} className="corte-aviso">{a}</p>
      ))}
      <Definicoes motor={motor} mudarMotor={mudarMotor} chaves={chaves} actualizar={actualizarChaves} />
      {erros.length > 0 && (
        <div className="corte-erro">
          {erros.map(([n, e]) => (
            <div key={n}><strong>{n}</strong>: {e}</div>
          ))}
        </div>
      )}
    </section>
  );
}

function intervalo(s: Sugestao) {
  return `${duracao(s.inicio_ms)}–${duracao(s.fim_ms)}`;
}

function Sugestoes({ projecto, mudarCorte }: { projecto: Projecto; mudarCorte: MudarCorte }) {
  const [verDecididas, setVerDecididas] = useState(false);
  const nomes = useMemo(() => Object.fromEntries(projecto.brutos.map((b) => [b.id, b.nome])), [projecto.brutos]);
  const pendentes = projecto.corte.sugestoes.filter((s) => s.estado === "pendente");
  const decididas = projecto.corte.sugestoes.filter((s) => s.estado !== "pendente");
  const poupado = projecto.corte.sugestoes
    .filter((s) => s.estado === "aceite")
    .reduce((t, s) => t + (s.fim_ms - s.inicio_ms), 0);

  const [erro, setErro] = useState<string | null>(null);
  const decidir = async (ids: string[], estado: Sugestao["estado"]) => {
    setErro(null);
    try {
      await mudarCorte((c) => ({ ...c, sugestoes: c.sugestoes.map((s) => (ids.includes(s.id) ? { ...s, estado } : s)) }));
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
      {lista.length === 0 && <p className="mut">{verDecididas ? "Nada decidido ainda." : "Tudo decidido."}</p>}
      <ul className="corte-sugestoes">
        {lista.map((s) => (
          <li key={s.id} className={"corte-sugestao " + s.estado}>
            <span className={"corte-tipo " + s.tipo}>{s.tipo === "pausa" ? "Pausa" : "Take repetido"}</span>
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

const CORES_CLIPS = ["#E60F7D", "#7C5CFA", "#1F9D8B", "#F29131", "#2F7DE1", "#B0487F"];

function Linha({ projecto }: { projecto: Projecto }) {
  const v1 = projecto.linha_do_tempo.faixas.find((f) => f.tipo === "video");
  const clips = v1?.clips ?? [];
  const total = clips.reduce((t, c) => Math.max(t, c.posicao_ms + (c.saida_ms - c.entrada_ms) / c.velocidade), 0);
  const indice = Object.fromEntries(projecto.brutos.map((b, i) => [b.id, i]));
  const brutos = projecto.brutos.filter((b) => clips.some((c) => c.bruto_id === b.id));
  const original = brutos.reduce((t, b) => t + b.media.duracao_ms, 0);
  return (
    <section className="cartao corte-pilha">
      <div className="corte-linha corte-entre">
        <div>
          <h2>Linha do tempo</h2>
          <div className="mut">
            {duracao(total)} de {duracao(original)} filmados · {clips.length} pedaço{clips.length === 1 ? "" : "s"}
          </div>
        </div>
      </div>
      <div className="corte-ltd" aria-label="Linha do tempo">
        {clips.map((c) => {
          const dur = (c.saida_ms - c.entrada_ms) / c.velocidade;
          const cor = CORES_CLIPS[(indice[c.bruto_id] ?? 0) % CORES_CLIPS.length];
          return (
            <div
              key={c.id}
              className="corte-clip"
              style={{ width: `${(dur / Math.max(total, 1)) * 100}%`, background: cor }}
              title={`${projecto.brutos[indice[c.bruto_id]]?.nome} · ${duracao(c.entrada_ms)}–${duracao(c.saida_ms)}`}
            />
          );
        })}
      </div>
      <div className="corte-linha">
        {brutos.map((b) => (
          <span key={b.id} className="corte-legenda-cor">
            <span style={{ background: CORES_CLIPS[(indice[b.id] ?? 0) % CORES_CLIPS.length] }} />
            {b.nome}
          </span>
        ))}
      </div>
    </section>
  );
}

function Legendas({ projecto, alterar }: { projecto: Projecto; alterar: Alterar }) {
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
  }, [pendentes, projecto.linha_do_tempo, projecto.legendas.estilo, projecto.corte.transcricoes]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="cartao corte-pilha">
      <div>
        <h2>Legendas</h2>
        <div className="mut">
          Queimadas no vídeo, 2 a 4 palavras de cada vez, a aparecer com a fala. Fazem-se do corte decidido e
          refazem-se sozinhas se o corte mudar.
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
              Verificado palavra a palavra: {verif.blocos.length} legendas, tudo o que foi transcrito está legendado e nada
              foi acrescentado.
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
        </div>
      ) : null}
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
    </section>
  );
}

/**
 * Onde cada legenda fica no quadro 1080×1920 (estimativa: largura pelo nº de letras em maiúsculas carregadas,
 * limitada às margens de 12%; base a `margem_fundo_pct` do fundo — igual ao ficheiro ASS da exportação).
 */
function retangulosDasLegendas(blocos: Projecto["legendas"]["blocos"], p: Projecto): ElementoNoEcra[] {
  const e = p.legendas.estilo;
  const ex = 1080 / Math.max(p.destino.largura, 1);
  const ey = 1920 / Math.max(p.destino.altura, 1);
  const larguraUtil = p.destino.largura * (1 - 2 * 0.12);
  return blocos.map((b) => {
    const larguraTexto = b.texto.length * e.tamanho_px * 0.62;
    const linhas = Math.max(1, Math.ceil(larguraTexto / larguraUtil));
    const largura = Math.min(larguraTexto, larguraUtil);
    const altura = linhas * e.tamanho_px * 1.25;
    const base = p.destino.altura * (1 - e.margem_fundo_pct / 100);
    return {
      oQue: "a legenda",
      inicioMs: b.inicio_ms,
      rect: { x: ((p.destino.largura - largura) / 2) * ex, y: (base - altura) * ey, largura: largura * ex, altura: altura * ey },
    };
  });
}

function Exportar({ projecto }: { projecto: Projecto }) {
  const [aExportar, setAExportar] = useState(false);
  const [progresso, setProgresso] = useProgresso("corte-progresso");
  const [relatorio, setRelatorio] = useState<Relatorio | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [avisos, setAvisos] = useState<string[]>([]);
  const nav = useNavegacao();
  const d = projecto.destino;

  const exportar = async () => {
    setErro(null);
    setAvisos([]);
    try {
      const problemas = await corteVerificar(projecto);
      if (problemas.length) {
        setErro(problemas.join(" "));
        return;
      }
      // Avisos que não impedem (F4): legendas nas zonas das redes e duração do destino.
      const v = await corteLegendasVerificar(projecto);
      const vaiTambemParaOFeed = (nav.peca?.destinos ?? []).some((x) => /feed|4x5|4:5/i.test(x));
      const duracaoMs = projecto.linha_do_tempo.faixas
        .filter((f) => f.tipo === "video")
        .flatMap((f) => f.clips)
        .reduce((t, c) => Math.max(t, c.posicao_ms + (c.saida_ms - c.entrada_ms) / c.velocidade), 0);
      const lista = [
        ...avisosDaZonaSegura(retangulosDasLegendas(v.blocos, projecto), vaiTambemParaOFeed),
        avisoDeDuracao(d.codigo, duracaoMs / 1000),
      ].filter((x): x is string => Boolean(x));
      setAvisos([...new Set(lista)].slice(0, 8));
    } catch (e) {
      setErro(String(e));
      return;
    }
    const nome = (projecto.peca.titulo || "peca").replace(/[\\/:*?"<>|]+/g, " ").trim();
    const pasta = (await testeGanchos()).exportar; // só nos testes automáticos
    const saida = pasta
      ? `${pasta.replace(/[\\/]+$/, "")}/${nome}.mp4`
      : await save({ defaultPath: `${nome} · ${d.nome}.mp4`, filters: [{ name: "Vídeo MP4", extensions: ["mp4"] }] });
    if (!saida) return;
    setErro(null);
    setRelatorio(null);
    setAExportar(true);
    setProgresso(null);
    try {
      setRelatorio(await corteExportar(projecto, saida));
    } catch (e) {
      if (String(e) === EXPORTACAO_CANCELADA) setAvisos(["Exportação cancelada: não ficou nenhum ficheiro a meio."]);
      else setErro(String(e));
    } finally {
      setAExportar(false);
    }
  };

  return (
    <section className="cartao corte-pilha">
      <div className="corte-linha corte-entre">
        <div>
          <h2>Exportar</h2>
          <div className="mut">
            {d.largura}×{d.altura} · {d.codec_video.toUpperCase()} · {String(d.volume_lufs).replace("-", "−")} LUFS · S-Log3 passa a Rec.709 ·
            render neste computador
          </div>
        </div>
        <div className="corte-linha">
          {aExportar && <Botao onClick={() => void corteExportarCancelar()}>Cancelar</Botao>}
          <Botao variante="principal" onClick={exportar} disabled={aExportar}>
            {aExportar ? "A exportar…" : "Exportar"}
          </Botao>
        </div>
      </div>
      {aExportar && (
        <div className="corte-pilha-curta">
          <Barra fraccao={progresso?.etapa === "exportar" ? progresso.fraccao : null} />
          <span className="mut">{progresso?.texto ?? "A preparar"}</span>
        </div>
      )}
      {erro && <p className="corte-erro">{erro}</p>}
      {avisos.map((a) => (
        <p key={a} className="corte-aviso">{a}</p>
      ))}
      {relatorio?.aviso && <p className="corte-aviso">{relatorio.aviso}</p>}
      {relatorio && (
        <p className="corte-ok">
          Feito: {relatorio.ficheiro} · {duracao(relatorio.duracao_ms)} · {relatorio.legendas} legendas · volume{" "}
          {relatorio.volume_original_lufs != null ? `${relatorio.volume_original_lufs.toFixed(1).replace(".", ",").replace("-", "−")} → ` : ""}
          {String(relatorio.volume_alvo_lufs).replace("-", "−")} LUFS · {relatorio.codificador}
        </p>
      )}
    </section>
  );
}
