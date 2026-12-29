// O caminho simples: um botão que ouve, vê e monta de seguida, com o custo e o tempo à vista. Os passos soltos estão em «Passo a passo».
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Botao } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { calados } from "../camaras/camaras";
import { useEsperaPelaAula } from "../camaras/procura";
import { lerMotor } from "../corte/PrimeiroCorte";
import { iaCustoTotal, type CustoTotal } from "../ia/api";
import { useDisponivel } from "../ia/disponivel";
import { fichaDe } from "../ia/fichas";
import { diaDeHoje, porTerParado } from "../ia/limite";
import { useLote } from "../ia/lote";
import type { PassoDaMontagem } from "../ia/montarPeca";
import { dolares } from "../ia/planos";
import type { NoMontar } from "./contexto";
import { aMeio, jaMontado, oQueMudaAConta } from "./aSeguir";
import { montar, pararMontagem, useMontagem } from "./montagem";
import { useASeguir } from "./useASeguir";
import { LONGO_MS } from "../aula/aula";
import { lerRitmo, minutosDeMontar } from "./tempoDeMontar";

const PASSOS: { id: PassoDaMontagem; nome: string }[] = [
  { id: "a_ouvir", nome: "Ouvir o que se diz" },
  { id: "a_ver", nome: "Ver os vídeos" },
  { id: "a_montar", nome: "Escolher os planos e montar" },
  { id: "a_acabar", nome: "Acabar: planos firmes, cor, transições e texto" },
];
/** Nos objectivos em que a IA vê o vídeo no fim, o último passo é esse (`ia/verECorrigir.ts`). */
const passosDe = (codigo: string) => (fichaDe(codigo).ver_no_fim ? PASSOS.map((x) => (x.id === "a_acabar" ? { ...x, nome: "Acabar, ver o vídeo inteiro e corrigir" } : x)) : PASSOS);
const CONTA: [Exclude<keyof CustoTotal, "total" | "resta_hoje" | "por_rever" | "se_vir_no_fim" | "ja_guardado">, string][] = [["ouvir", "Ouvir"], ["perceber", "Perceber para que é o vídeo"], ["ler", "Ler o que se diz"], ["ver", "Ver os vídeos"], ["montar", "Montar e acabar"], ["ver_no_fim", "Ver o vídeo acabado"], ["rever", "Ver outra vez os que já se viram"]];

export function MontarComIa({ projecto, caminho }: NoMontar) {
  const { id, brutos } = projecto;
  const nav = useNavegacao();
  const m = useMontagem(id);
  const noLote = useLote().fila.find((x) => x.caminho === caminho && x.estado.startsWith("a_"));
  const disponivel = useDisponivel();
  const temIa = disponivel?.ia === null;
  const feito = jaMontado(projecto);
  const { passo } = useASeguir(projecto);
  const esperaPelaAula = useEsperaPelaAula(projecto);

  const motor = lerMotor();
  const soImagem = calados(projecto);
  const porOuvir = brutos.filter((b) => !soImagem.has(b.id) && !projecto.corte.transcricoes.some((t) => t.bruto_id === b.id));
  const semOuvir = porOuvir.length > 0 && motor === "scribe" ? (disponivel?.ouvir ?? null) : null;

  // De um dia para o outro com o editor aberto: ao voltar à janela, a conta e o que se diz do limite são os de hoje.
  const [, verODia] = useState(diaDeHoje);
  useEffect(() => {
    const ver = () => verODia(diaDeHoje());
    window.addEventListener("focus", ver);
    return () => window.removeEventListener("focus", ver);
  }, []);

  // A conta do que falta.
  const [conta, setC] = useState<CustoTotal | null>(null);
  // Ver outra vez o que se viu antes das regras de agora: só se se pedir.
  const [rever, setRever] = useState(false);
  const c = conta && (rever ? { ...conta, total: conta.total + conta.rever } : { ...conta, rever: 0 });
  const quando = [diaDeHoje(), motor, oQueMudaAConta(projecto)].join();
  const contar = temIa && !feito && brutos.length > 0 && !m.passo;
  useEffect(() => {
    if (!contar) return;
    let vivo = true;
    setC(null);
    void iaCustoTotal(projecto, motor).then((x) => vivo && setC(x)).catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [id, contar, quando]); // eslint-disable-line react-hooks/exhaustive-deps

  if (feito && !m.passo && !noLote) {
    if (m.notas.length === 0) return null;
    return <section className="cartao corte-pilha" aria-label="Fazer o vídeo">{m.notas.map((n) => <p key={n} className="corte-aviso">{n}</p>)}</section>;
  }
  if (m.passo || noLote) return <Andamento passos={passosDe(projecto.objectivo.codigo)} passo={m.passo ?? noLote!.estado} texto={m.texto} aParar={m.aParar} parar={m.passo ? () => pararMontagem(id) : null} />;

  const videoMs = brutos.reduce((s, b) => s + b.media.duracao_ms, 0);
  // Só assim o que demorar serve de medida para os seguintes.
  const inteira = porOuvir.length === brutos.length && c?.ja_guardado === false;
  const comecar = (semOResto = false) =>
    void montar({ id, caminho, dito: (c?.ver ?? 0) + (c?.montar ?? 0) + (c?.rever ?? 0), comIa: temIa, semOResto, videoMs, inteira, rever: rever && c !== null && c.rever > 0 });
  const comecado = m.erro !== null || aMeio(projecto);
  const naoChega = c !== null && c.resta_hoje !== null && c.total > c.resta_hoje;
  const pronto = !esperaPelaAula && brutos.length > 0 && disponivel !== null && !semOuvir && (!temIa || c !== null);

  return (
    <section className="cartao corte-pilha montar-com-ia" aria-label="Fazer o vídeo">
      {m.erro && (
        <div className="corte-aviso corte-pilha-curta" role="alert">
          {porTerParado(m.erro, m.dia).map((t) => <span key={t}>{t}</span>)}
        </div>
      )}
      <Botao variante={passo === "ver" ? "secundario" : "principal"} grande disabled={!pronto} onClick={() => comecar()}>
        {m.erro ? "Continuar" : disponivel && !temIa ? "Fazer o vídeo sem a IA" : comecado ? "Continuar" : "Fazer o vídeo"}
      </Botao>
      {m.erro && m.semOResto && <Botao disabled={!pronto} onClick={() => comecar(true)}>Montar sem o que falta</Botao>}
      {brutos.length === 0 ? (
        <span className="mut pequeno">Ouve, vê, monta e acaba o vídeo todo. Primeiro importa o que filmaste.</span>
      ) : esperaPelaAula ? (
        <span className="mut pequeno">{esperaPelaAula}</span>
      ) : semOuvir ? (
        <>
          <span className="pequeno">{semOuvir}</span>
          <Botao onClick={() => nav.ir("hoje")}>Ir para «O meu trabalho»</Botao>
        </>
      ) : disponivel === null ? (
        <span className="mut pequeno">A ver se a IA está pronta…</span>
      ) : !temIa ? (
        <span className="mut pequeno">{disponivel.ia} Sem a IA, tira as pausas e as repetições.</span>
      ) : c === null ? (
        <span className="mut pequeno">A fazer as contas…</span>
      ) : (
        <>
          <span className="mut pequeno">
            {comecado ? "O que falta custa" : "Ouve, vê, monta e acaba o vídeo todo. Custa"} cerca de {dolares(c.total)}{comecado || !inteira ? "." : ` e demora à volta de ${minutosDeMontar(videoMs, lerRitmo(), fichaDe(projecto.objectivo.codigo).ver_no_fim)} min.`}
          </span>
          {c.se_vir_no_fim > 0 && projecto.objectivo.codigo !== "aula" && <span className="mut pequeno">Se não for uma aula, a IA vê-o também depois de acabado: mais cerca de {dolares(c.se_vir_no_fim)}.</span>}
          {conta !== null && conta.por_rever > 0 && (
            <label className="montar-rever pequeno">
              <input type="checkbox" checked={rever} onChange={(e) => setRever(e.target.checked)} />
              <span>{conta.por_rever === 1 ? "1 vídeo foi visto" : `${conta.por_rever} vídeos foram vistos`} antes das regras de agora para «{fichaDe(projecto.objectivo.codigo).nome}». Ver outra vez, por mais {dolares(conta.rever)}</span>
            </label>
          )}
          {naoChega && <p className="corte-aviso">Hoje só restam {dolares(c.resta_hoje ?? 0)} para todos: pode parar a meio. Amanhã continuas daí.</p>}
          <details className="corte-definicoes" open={videoMs >= LONGO_MS}>
            <summary>Ver a conta</summary>
            <ul className="ia-planos">
              {CONTA.filter(([k]) => c[k] > 0).map(([k, nome]) => (
                <li key={k} className="ia-plano ia-linha"><span>{nome}</span><span className="mut ia-quando">{dolares(c[k])}</span></li>
              ))}
            </ul>
            <p className="mut pequeno">É uma estimativa. O som vai para o ElevenLabs; o texto e uns fotogramas de cada plano vão para a Anthropic. Neste computador, ouvir, ver e ler o mesmo vídeo não se paga outra vez noutra peça com o mesmo objectivo; perceber e montar, sim.</p>
          </details>
        </>
      )}
    </section>
  );
}

/** Outra montagem do mesmo material: só se paga montar e acabar. O que se trancou, desfez ou respondeu fica. */
export function FazerOutraVez({ projecto, caminho }: NoMontar) {
  const { id, brutos } = projecto;
  const disponivel = useDisponivel();
  const temIa = disponivel?.ia === null;
  const aMao = projecto.linha_do_tempo.editada_a_mao;
  const [c, setC] = useState<CustoTotal | null>(null);
  useEffect(() => {
    if (!temIa || aMao) return;
    let vivo = true;
    void iaCustoTotal(projecto, lerMotor()).then((x) => vivo && setC(x)).catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [id, temIa, aMao, oQueMudaAConta(projecto)]); // eslint-disable-line react-hooks/exhaustive-deps
  if (aMao) return <p className="mut pequeno">Já mexeste nos cortes à mão, por isso a IA não os refaz. Em «Editar», «Voltar ao corte automático» deixa-a fazer outra vez.</p>;
  const videoMs = brutos.reduce((s, b) => s + b.media.duracao_ms, 0);
  return (
    <div className="corte-pilha-curta">
      <div>
        <Botao variante="fantasma" disabled={disponivel === null || (temIa && c === null)}
          onClick={() => void montar({ id, caminho, dito: (c?.ver ?? 0) + (c?.montar ?? 0), comIa: temIa, semOResto: false, videoMs, inteira: false })}>
          Fazer outra vez
        </Botao>
      </div>
      <span className="mut pequeno">{c && `Custa cerca de ${dolares(c.total)}. `}O que trancaste, desfizeste ou respondeste fica como está.</span>
    </div>
  );
}

/** Em que passo vai. O andamento de cada um chega pelos mesmos avisos dos cartões soltos. */
function Andamento({ passos, passo, texto, aParar, parar }: { passos: typeof PASSOS; passo: string; texto: string | null; aParar: boolean; parar: (() => void) | null }) {
  const [a, setA] = useState<{ texto: string; fraccao: number | null } | null>(null);
  useEffect(() => {
    setA(null);
    const evento = passo === "a_ouvir" ? "corte-progresso" : "ia-progresso";
    const largar = listen<{ texto: string; fraccao: number | null }>(evento, (e) => setA(e.payload));
    return () => void largar.then((f) => f());
  }, [passo]);
  const n = passos.findIndex((x) => x.id === passo);
  return (
    <section className="cartao corte-pilha montar-com-ia" aria-label="Fazer o vídeo">
      {n < 0 && <h2>À espera da vez, em «O meu trabalho»</h2>}
      <ol className="montar-passos">
        {passos.map((x, i) => (
          <li key={x.id} className={i < n ? "feito" : i === n ? "agora" : ""} aria-current={i === n ? "step" : undefined}>
            <span className="montar-passo-n" aria-hidden="true">{i < n ? "✓" : i + 1}</span>
            <span>{x.nome}{i < n && <span className="so-leitor">: feito</span>}</span>
          </li>
        ))}
      </ol>
      {n >= 0 && (
        <div className="corte-pilha-curta" role="status">
          <div className="corte-barra"><div className={a?.fraccao == null ? "indeterminada" : ""} style={{ width: a?.fraccao == null ? "30%" : `${Math.round(a.fraccao * 100)}%` }} /></div>
          <span className="mut pequeno">{aParar ? "Pára no fim deste passo…" : `${(texto ?? a?.texto ?? "A começar").replace(/\.$/, "")}.`}</span>
        </div>
      )}
      {parar && <div><Botao disabled={aParar} onClick={parar}>Parar</Botao></div>}
    </section>
  );
}
