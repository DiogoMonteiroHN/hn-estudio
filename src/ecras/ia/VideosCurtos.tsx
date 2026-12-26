// Os vídeos curtos de uma gravação comprida: o cartão que os propõe, e a lista por ordem de força onde se escolhem os que se fazem.
import { useEffect, useState } from "react";
import { Botao } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { duracao, megabytes } from "../corte/api";
import { lerMotor } from "../corte/PrimeiroCorte";
import { projectoAbrir, type Curto, type Projecto } from "../corte/projecto";
import { useEsperaPelaAula } from "../camaras/procura";
import { mostrarTrecho } from "../corte/visorEventos";
import { abrirNoMontar } from "../montar/abrirProjecto";
import type { NoMontar } from "../montar/contexto";
import { iaCurtosConta, iaCurtosCusto, type ContaDosCurtos } from "./api";
import { aos, cabemHoje, daParaCurtos, escolhidosDeOrigem, oQueSeDiz, porGastar, porOuvir, RESERVA_DO_HUB, somar, type EstadoDoCurto } from "./curtos";
import { useDisponivel } from "./disponivel";
import { fazerCurtos, pararCurtos, procurarCurtos, useFazerCurtos } from "./fazerCurtos";
import { porMontar, useLote } from "./lote";
import { nomeDoEstado } from "./MontarEmLote";
import { dolares } from "./planos";
import "./ia.css";

/** Sobe quando se volta à janela: o espaço em disco e o que resta do dia podem ter mudado. */
function useVoltas(): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const voltou = () => setN((x) => x + 1);
    window.addEventListener("focus", voltou);
    return () => window.removeEventListener("focus", voltou);
  }, []);
  return n;
}
const SEM_CONTAS = "Não consegui fazer as contas. Tento outra vez quando voltares a esta janela.";

/** O que custa procurar; `null` enquanto não se sabe. */
function useCustoDeProcurar(projecto: Projecto, ligado: boolean): number | null | "falhou" {
  const [custo, setCusto] = useState<number | null | "falhou">(null);
  const voltas = useVoltas();
  const quando = [
    projecto.id, projecto.corte.transcricoes.length, projecto.ia.curtos?.length ?? 0, ligado,
    ...projecto.brutos.map((b) => b.id), ...(projecto.gravacoes ?? []).map((g) => `${g.id}${g.confirmada}${g.som}`),
  ].join();
  useEffect(() => setCusto(null), [quando]);
  useEffect(() => {
    if (!ligado) return;
    let vivo = true;
    // Ouvir neste computador não se paga.
    void iaCurtosCusto(projecto).then((c) => vivo && setCusto((lerMotor() === "scribe" ? c.ouvir : 0) + c.ler)).catch(() => vivo && setCusto((antes) => (typeof antes === "number" ? antes : "falhou")));
    return () => {
      vivo = false;
    };
  }, [quando, voltas]); // eslint-disable-line react-hooks/exhaustive-deps
  return custo;
}

/** O que falta para se poder procurar, numa frase; `null` = nada. */
function useImpedido(projecto: Projecto): string | null | undefined {
  const d = useDisponivel();
  const espera = useEsperaPelaAula(projecto);
  if (!d) return undefined;
  if (porOuvir(projecto) === 0) return d.ia;
  return d.ia ?? (lerMotor() === "scribe" ? d.ouvir : null) ?? espera;
}

/** O botão que procura, com o que custa ou o que falta para se poder. */
function Procurar({ projecto, caminho, texto, depois }: { projecto: Projecto; caminho: string; texto: string; depois?: () => void }) {
  const impedido = useImpedido(projecto);
  const custo = useCustoDeProcurar(projecto, impedido === null);
  return (
    <div className="corte-pilha-curta">
      <div>
        <Botao
          disabled={impedido !== null || typeof custo !== "number"}
          onClick={() => {
            void procurarCurtos(caminho, projecto.id);
            depois?.();
          }}
        >
          {texto}
        </Botao>
      </div>
      <span className="mut pequeno">
        {impedido ?? (custo === null ? "A fazer as contas…" : custo === "falhou" ? SEM_CONTAS : `Procurar custa cerca de ${dolares(custo)}. Ainda não se faz vídeo nenhum.`)}
      </span>
    </div>
  );
}

const Erros = ({ erros }: { erros: string[] }) => <>{erros.map((e) => <p key={e} className="corte-aviso" role="alert">{e}.</p>)}</>;

/** Na vista simples, por baixo do que se está a fazer: só aparece numa gravação que os possa dar. */
export function ProporCurtos({ projecto, caminho, ver }: NoMontar & { ver: () => void }) {
  const { agora, erros } = useFazerCurtos(projecto.id);
  const quantos = projecto.ia.curtos?.length ?? 0;
  const nota = projecto.ia.curtos_nota;
  if (!daParaCurtos(projecto) && quantos === 0 && !agora) return null;
  return (
    <section className="cartao corte-pilha" aria-label="Vídeos curtos desta gravação">
      <div className="corte-pilha-curta">
        <h2>Vídeos curtos desta gravação</h2>
        <span className="mut pequeno">
          {quantos > 0
            ? `${quantos === 1 ? "Há 1 proposto" : `Há ${quantos} propostos`}, com a razão de cada um.`
            : (nota ?? "A IA lê o que se diz e propõe os trechos que davam um bom vídeo sozinhos, para o Instagram e o TikTok. Escolhes os que queres.")}
        </span>
      </div>
      {agora || quantos > 0
        ? <div><Botao onClick={ver}>{quantos > 0 ? "Ver os vídeos curtos" : "Ver como vai"}</Botao></div>
        : <Procurar projecto={projecto} caminho={caminho} texto={nota ? "Procurar outra vez" : "Tirar vídeos curtos"} depois={ver} />}
      {agora && <span className="mut pequeno" role="status">{agora}…</span>}
      <Erros erros={erros} />
    </section>
  );
}

/** Como está o projecto de cada um que já se cortou. Um que não se consiga abrir conta como por cortar. */
function useEstados(curtos: Curto[], fila: string): Record<string, EstadoDoCurto> {
  const [estados, setEstados] = useState<Record<string, EstadoDoCurto>>({});
  const quando = curtos.map((x) => `${x.id}${x.caminho ?? ""}`).join() + fila;
  useEffect(() => {
    let vivo = true;
    void Promise.all(
      curtos.map(async (x): Promise<[string, EstadoDoCurto]> => {
        const p = x.caminho ? await projectoAbrir(x.caminho).catch(() => null) : null;
        return [x.id, p ? (porMontar(p) ? "por_fazer" : "feito") : "proposto"];
      }),
    ).then((v) => vivo && setEstados(Object.fromEntries(v)));
    return () => {
      vivo = false;
    };
  }, [quando]); // eslint-disable-line react-hooks/exhaustive-deps
  return estados;
}

/** O que custa e ocupa cada um, o espaço livre e o que resta do dia. Volta a ver-se ao voltar à janela e quando a fila anda. */
function useConta(projecto: Projecto, comIa: boolean, fila: string): ContaDosCurtos | null | "falhou" {
  const [conta, setConta] = useState<ContaDosCurtos | null | "falhou">(null);
  const voltas = useVoltas();
  const quais = [projecto.id, ...projecto.brutos.map((b) => b.id), ...(projecto.ia.curtos ?? []).map((x) => x.id)].join();
  useEffect(() => setConta(null), [quais]);
  useEffect(() => {
    if (!projecto.ia.curtos?.length) return;
    let vivo = true;
    void iaCurtosConta(projecto).then((c) => vivo && setConta(c)).catch(() => vivo && setConta((antes) => antes ?? "falhou"));
    return () => {
      vivo = false;
    };
  }, [quais, comIa, fila, voltas]); // eslint-disable-line react-hooks/exhaustive-deps
  return conta;
}

/** A lista, em vez do resto do painel. */
export function EscolherCurtos({ projecto, caminho, voltar }: NoMontar & { voltar: () => void }) {
  const { id } = projecto;
  const curtos = projecto.ia.curtos ?? [];
  const { agora, aCortar, erros, custou } = useFazerCurtos(id);
  const { fila, aParar } = useLote();
  const estadoDaFila = fila.map((x) => x.estado).join();
  // Porque não há IA para os fazer; `undefined` enquanto não se sabe. A transcrição não conta: já se ouviu.
  const semIa = useDisponivel()?.ia;
  const estados = useEstados(curtos, estadoDaFila);
  const conta = useConta(projecto, semIa === null, estadoDaFila);
  const contas = conta === "falhou" ? null : conta;
  const [postos, setPostos] = useState<string[] | null>(null);
  const naFila = (x: Curto) => (x.caminho ? fila.find((y) => y.caminho === x.caminho) : undefined);
  const deUm = (x: string) => contas?.curtos.find((y) => y.id === x);

  // Um que já se cortou tem os ficheiros dele: faz-se mesmo que a gravação tenha saído do projecto.
  const perdido = (x: Curto) => ((estados[x.id] ?? "proposto") === "proposto" ? (deUm(x.id)?.erro ?? null) : null);
  const livre = (x: Curto) => (estados[x.id] ?? "proposto") !== "feito" && !naFila(x)?.estado.startsWith("a_") && perdido(x) === null;
  const livres = curtos.filter(livre);
  const marcados = postos ?? escolhidosDeOrigem(livres, estados);
  const escolhidos = livres.filter((x) => marcados.includes(x.id)).map((x) => x.id);
  const soma = somar(contas?.curtos ?? [], curtos, escolhidos);
  const marcar = (x: string) => setPostos(escolhidos.includes(x) ? escolhidos.filter((y) => y !== x) : [...escolhidos, x]);
  // O que já está na fila ainda não se gastou, mas vai gastar-se antes destes.
  const resta = semIa === null && contas !== null && contas.resta_hoje !== null ? Math.max(0, contas.resta_hoje - porGastar(fila)) : null;
  const paraTodos = `${dolares(resta ?? 0)} para todos${porGastar(fila) > 0 ? ", já a contar com a fila" : ""}`;
  const hoje = cabemHoje(escolhidos.map((x) => deUm(x)?.dolares ?? 0), resta);
  const haEscolhidos = escolhidos.length > 0;
  const naoCabe = haEscolhidos && contas !== null && contas.livre !== null && soma.bytes + 1e9 > contas.livre;
  const aAndar = aCortar || curtos.some((x) => naFila(x)?.estado.startsWith("a_"));
  const aPararEstes = aParar || agora === "A parar" || curtos.some((x) => naFila(x)?.estado.startsWith("a_") && naFila(x)?.aParar);

  return (
    <>
      <div className="um-clique-titulo" role="status">
        <h2>{curtos.length > 0 ? "Escolhe os vídeos curtos" : agora ? "A procurar os vídeos curtos" : projecto.ia.curtos_nota ? "Não há vídeos curtos nesta gravação" : "Vídeos curtos desta gravação"}</h2>
        <p className="mut">
          {curtos.length > 0
            ? "Em cada procura, do mais forte para o mais fraco. É a opinião da IA sobre o que se diz, não uma previsão de quantas pessoas os vão ver."
            : agora && "Podes continuar noutra coisa: o trabalho não pára."}
        </p>
      </div>
      {agora && <p className="cartao" role="status">{agora}…</p>}
      <Erros erros={erros} />
      {!agora && projecto.ia.curtos_nota && <p className="mut pequeno">{projecto.ia.curtos_nota}</p>}
      {curtos.length > 0 && (
        <ol className="ia-planos ia-curtos" aria-label="Os vídeos curtos propostos">
          {curtos.map((x, k) => (
            <UmCurto
              key={x.id}
              n={k + 1}
              curto={x}
              haGravacao={projecto.brutos.some((b) => b.id === x.bruto_id)}
              dito={oQueSeDiz(projecto, x)}
              escolhido={escolhidos.includes(x.id)}
              marcar={livre(x) && !agora ? () => marcar(x.id) : null}
              estado={estados[x.id] === "feito" && !naFila(x)?.estado.startsWith("a_") ? "Pronto para veres" : naFila(x) ? nomeDoEstado(naFila(x)!) : null}
              nota={perdido(x) ? `Já não se pode fazer: ${perdido(x)}.` : (naFila(x)?.nota ?? "")}
              caminho={estados[x.id] === "feito" ? x.caminho! : null}
            />
          ))}
        </ol>
      )}
      {curtos.length > 0 && (
        <section className="cartao corte-pilha" aria-label="Fazer os escolhidos">
          <div className="corte-linha">
            <Botao
              variante="principal"
              grande
              disabled={!haEscolhidos || Boolean(agora) || aParar || naoCabe || contas === null || semIa === undefined || hoje === 0}
              onClick={() => {
                void fazerCurtos(caminho, id, curtos, escolhidos, (y) => deUm(y)?.dolares ?? 0, semIa === null);
                setPostos([]);
              }}
            >
              {!haEscolhidos ? "Fazer os vídeos" : escolhidos.length === 1 ? "Fazer 1 vídeo" : `Fazer ${escolhidos.length} vídeos`}
            </Botao>
            {aAndar && <Botao grande disabled={aPararEstes} onClick={() => pararCurtos(id, curtos)}>{aPararEstes ? "A parar…" : "Parar"}</Botao>}
          </div>
          <span className="mut pequeno">
            {conta === "falhou"
              ? SEM_CONTAS
              : !haEscolhidos
                ? "Escolhe pelo menos um."
                : contas === null || semIa === undefined
                  ? "A fazer as contas…"
                  : ["Cada um fica um vídeo ao alto, montado e acabado como os outros.", semIa === null && `Custa cerca de ${dolares(soma.dolares)}.`, soma.bytes > 0 && `Ocupa à volta de ${megabytes(soma.bytes)} neste computador.`].filter(Boolean).join(" ")}
          </span>
          {semIa && <p className="corte-aviso">{semIa} Sem a IA, só se tiram as pausas e as repetições.</p>}
          {hoje < escolhidos.length && resta !== null && (
            <p className="corte-aviso">
              {hoje === 0
                ? `Hoje já não chega para nenhum: restam ${paraTodos}, e o primeiro custa cerca de ${dolares(deUm(escolhidos[0])?.dolares ?? 0)}, com uma folga de ${dolares(RESERVA_DO_HUB)}. Ficam aqui para amanhã.`
                : `Hoje só restam ${paraTodos}: ${hoje === 1 ? "faz-se o primeiro" : `fazem-se os primeiros ${hoje}`}, e o resto fica para amanhã.`}
            </p>
          )}
          {naoCabe && <p className="corte-aviso">Não cabem: há {megabytes(contas?.livre ?? 0)} livres neste computador.</p>}
        </section>
      )}
      {!agora && daParaCurtos(projecto) && <Procurar projecto={projecto} caminho={caminho} texto={curtos.length > 0 ? "Procurar outros" : "Procurar outra vez"} />}
      <div><Botao onClick={voltar}>Voltar à gravação inteira</Botao></div>
      {custou !== null && <p className="mut pequeno">Procurar custou cerca de {dolares(custou)}.</p>}
      {curtos.length > 0 && <p className="mut pequeno">Ficam guardados só neste computador. Cada um tem o projecto dele, e a gravação fica como está.</p>}
    </>
  );
}

function UmCurto({ n, curto: x, haGravacao, dito, escolhido, marcar, estado, nota, caminho }: {
  n: number; curto: Curto; haGravacao: boolean; dito: string; escolhido: boolean; marcar: (() => void) | null; estado: string | null; nota: string; caminho: string | null;
}) {
  const nav = useNavegacao();
  return (
    <li className="ia-plano corte-pilha-curta ia-curto">
      <div className="corte-linha corte-entre">
        <label className="corte-linha ia-curto-nome">
          {(marcar || !estado) && <input type="checkbox" checked={escolhido} disabled={!marcar} onChange={() => marcar?.()} />}
          <b>{n}. {x.titulo}</b>
        </label>
        {estado && <span className={`chip ${caminho ? "chip-ok" : ""}`}>{estado}</span>}
      </div>
      <span className="pequeno">{x.porque}</span>
      {x.contra && <span className="mut pequeno">Menos bom: {x.contra}</span>}
      {nota && <span className="pequeno">{nota}</span>}
      <div className="corte-linha">
        {haGravacao && <Botao onClick={() => mostrarTrecho({ bruto_id: x.bruto_id, inicio_ms: x.inicio_ms, fim_ms: x.fim_ms, motivo: x.titulo, excerto: true })}>Ver</Botao>}
        {caminho && <Botao variante="principal" onClick={() => abrirNoMontar(nav, caminho)}>Abrir</Botao>}
        <span className="mut pequeno">{duracao(x.fim_ms - x.inicio_ms)} em bruto, aos {aos(x.inicio_ms)}</span>
      </div>
      {dito && (
        <details className="pequeno">
          <summary>Ler o que se diz</summary>
          <p className="mut">{dito}</p>
        </details>
      )}
    </li>
  );
}

/** Num vídeo curto: de onde saiu, e a maneira de lá voltar. */
export function DeOndeVem({ projecto }: NoMontar) {
  const nav = useNavegacao();
  const o = projecto.origem;
  if (!o) return null;
  return (
    <div className="corte-linha corte-entre">
      <span className="mut pequeno">Tirado de «{o.titulo || "uma gravação"}», aos {aos(o.inicio_ms)}.</span>
      {o.caminho && <Botao onClick={() => abrirNoMontar(nav, o.caminho)}>Voltar à gravação</Botao>}
    </div>
  );
}
