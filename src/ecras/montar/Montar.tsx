// Montar abre simples: o vídeo e um passo de cada vez (UmClique.tsx). Com «Editar», as ferramentas todas: à esquerda a IA, ao meio o
// visor, à direita os separadores, em baixo a linha do tempo (maquete de 22/12/2026).
// O que aparece em cada sítio regista-se em base/registo.tsx.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Botao } from "../base/componentes";
import { Protegido } from "../base/Lugar";
import { useNavegacao } from "../base/navegacao";
import { NO_MONTAR, type GrupoDaIa, type LugarDoMontar, type RegistoNoMontar } from "../base/registo";
import { SEPARADORES, type Modo, type Separador } from "../base/separadores";
import { EscolherCamara } from "../camaras/EscolherCamara";
import { Capa } from "../capa/Capa";
import type { VistaDaCor } from "../corte/corNoVisor";
import { CopiasSemVisor } from "../corte/CopiasSemVisor";
import { clipEm, clipsDeVideo } from "../corte/edicao";
import { useEdicao } from "../corte/edicaoDoProjecto";
import { LinhaDoTempo } from "../corte/LinhaDoTempo";
import { useRecuperarAnalise } from "../corte/PrimeiroCorte";
import type { Projecto } from "../corte/projecto";
import { Visor } from "../corte/Visor";
import { mostrarTrecho, ouvirTrechos, useCursorDoVisor, type TrechoAVer } from "../corte/visorEventos";
import { EscolherProjecto } from "../inicio/NoHub"; // F3
import { useProjectoDaPeca } from "./abrirProjecto";
import { ContextoPalco, type NoMontar } from "./contexto";
import { useLigados, useProcurarSozinho } from "./ligados";
import { PerguntarAntes, SemProjecto } from "./SemProjecto";
import { Topo } from "./Topo";
import { useMontagem } from "./montagem";
import { jaMontado } from "./aSeguir";
import { UmClique } from "./UmClique";
import { useASeguir } from "./useASeguir";
import "../corte/corte.css";
import "./montar.css";

export default function Montar() {
  const nav = useNavegacao();
  const a = useProjectoDaPeca();

  if (a.semSaber) return <div className="ecra corte"><PerguntarAntes {...a.semSaber} /></div>;
  if (a.projecto && a.caminho) return <Aberto key={a.caminho} a={a} projecto={a.projecto} caminho={a.caminho} />;
  // Enquanto abre não se mostra «Começar uma peça»: um clique ali criava um projecto repetido.
  if (a.aAbrir || a.caminho) return <div className="ecra corte"><p className="mut" role="status">A abrir o projecto…</p></div>;
  if (nav.separador === "capa") {
    return (
      <div className="montar corte">
        <header className="montar-topo">
          <h1>Capa</h1>
          <span className="mut">Sem projecto aberto</span>
          <div className="montar-accoes"><Botao onClick={() => { nav.mudarSeparador("plano"); nav.mudarAEditar(false); }}>Começar uma peça</Botao></div>
        </header>
        <Corpo painel={<Capa />} />
      </div>
    );
  }
  return (
    <div className="ecra corte">
      <SemProjecto erro={a.erro} criar={a.criar} abrir={a.abrirCaminho} />
      <div><Botao variante="fantasma" onClick={() => nav.mudarSeparador("capa")}>Fazer só uma capa</Botao></div>
    </div>
  );
}

function Aberto({ a, projecto, caminho }: { a: ReturnType<typeof useProjectoDaPeca>; projecto: Projecto; caminho: string }) {
  const { alterar } = a;
  const nav = useNavegacao();
  const { separador, mudarSeparador, aEditar, mudarAEditar } = nav;
  const edicao = useEdicao(caminho, projecto.id);
  const [vistaDaCor, mudarVistaDaCor] = useState<VistaDaCor>("depois");
  const [clipId, setClipId] = useState<string | null>(null);
  /** Abre sempre em Simples; cada separador lembra-se do seu enquanto a peça estiver aberta. */
  const [profissionais, setProfissionais] = useState<Partial<Record<Separador, boolean>>>({});
  const modo: Modo = aEditar && profissionais[separador] ? "profissional" : "simples";
  useRecuperarAnalise({ projecto, caminho, edicao });
  useProcurarSozinho(projecto, caminho);
  const { vez } = useLigados(projecto.id);

  const clips = clipsDeVideo(projecto);
  const montar: NoMontar = {
    projecto,
    caminho,
    alterar,
    edicao,
    clip: clips.find((c) => c.id === clipId) ?? clips[0] ?? null,
    pecaId: projecto.peca.id_hub,
    vistaDaCor,
    mudarVistaDaCor,
  };

  return (
    <div className="montar corte">
      <SeguirOCursor projecto={projecto} aoMudar={setClipId} />
      <Topo
        projecto={projecto}
        estado={a.estado}
        caminho={caminho}
        alterar={alterar}
        edicao={edicao}
        reabrir={() => void a.abrirCaminho(caminho)}
        avisoDestino={a.avisoDestino}
        mudouDestino={a.esquecerAvisoDestino}
        aEditar={aEditar}
        mudarAEditar={mudarAEditar}
      />
      {/* Um que não abriu deixa este à vista: sem o dizer, o botão parecia não fazer nada. */}
      {a.erro && <p className="corte-erro" role="alert">Não abri o outro projecto: {a.erro}</p>}
      <EscolherProjecto caminho={caminho} pecaId={a.pecaDoProjecto} antes={a.gravarAgora} abrir={(c) => void a.abrirCaminho(c)} />
      <Corpo
        simples={!aEditar}
        semPalco={<CopiasSemVisor key={vez} projecto={projecto} />}
        ia={aEditar && <ColunaDaIa montar={montar} />}
        visor={
          <>
            {/* Apareceu o que faltava: o visor começa de novo, sem o que lá ficou por não ter encontrado. */}
            <Visor key={vez} projecto={projecto} vistaDaCor={vistaDaCor} profissional={modo === "profissional"} />
            {aEditar && <EscolherCamara projecto={projecto} edicao={edicao} />}
          </>
        }
        semVisor={projecto.brutos.length === 0 && "Importa os brutos, à direita, para os veres aqui."}
        aoPedirTrecho={() => mudarSeparador("plano")}
        painel={!aEditar ? <UmClique montar={montar} /> : (
          <>
            <Separadores
              rotulo="Partes do editor"
              itens={SEPARADORES}
              escolhido={separador}
              escolher={mudarSeparador}
              controla="montar-separador"
            />
            <div className="montar-separador" id="montar-separador" role="tabpanel" aria-labelledby={`montar-separador-${separador}`} key={separador}>
              <div className="segmentos" role="group" aria-label="Modo">
                {(["simples", "profissional"] as const).map((m) => (
                  <button key={m} type="button" aria-pressed={modo === m} onClick={() => setProfissionais((x) => ({ ...x, [separador]: m === "profissional" }))}>
                    {m === "simples" ? "Simples" : "Profissional"}
                  </button>
                ))}
              </div>
              <Registados onde={separador} modo={modo} montar={montar} />
            </div>
          </>
        )}
        baixo={aEditar && (
          <>
            {projecto.corte.transcricoes.length > 0 ? (
              <LinhaDoTempo projecto={projecto} edicao={edicao} profissional={modo === "profissional"} />
            ) : (
              <p className="mut montar-sem-linha">A linha do tempo aparece aqui depois do primeiro corte.</p>
            )}
            <Registados onde="linha-do-tempo" montar={montar} />
          </>
        )}
      />
    </div>
  );
}

/** A grelha: IA | visor | separadores, e a linha do tempo por baixo dos dois últimos. */
function Corpo(props: { simples?: boolean; ia?: ReactNode; visor?: ReactNode; semVisor?: ReactNode; semPalco?: ReactNode; painel: ReactNode; baixo?: ReactNode; aoPedirTrecho?: () => void }) {
  const [meio, setMeio] = useState<HTMLElement | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const palco = useMemo(() => ({ meio, ocupar: setOcupado }), [meio]);

  // «Ver» numa sugestão com a Capa no lugar do visor: volta-se ao visor e só depois se mostra o trecho.
  const porMostrar = useRef<TrechoAVer | null>(null);
  const { aoPedirTrecho } = props;
  const pedir = useRef(aoPedirTrecho);
  pedir.current = aoPedirTrecho;
  useEffect(() => {
    if (ocupado) {
      return ouvirTrechos((t) => {
        porMostrar.current = t;
        pedir.current?.();
      });
    }
    const t = porMostrar.current;
    porMostrar.current = null;
    if (t) mostrarTrecho(t); // o visor já está montado: os efeitos dele correm antes deste
  }, [ocupado]);

  return (
    <ContextoPalco.Provider value={palco}>
      <div className={"montar-corpo" + (props.simples ? " simples" : props.ia ? "" : " sem-ia") + (ocupado ? " ocupado" : "")}>
        {props.ia}
        <div className="montar-meio">
          {/* O sítio do `NoPalco`: tem de existir sempre, para haver onde o pôr. */}
          <div className="montar-palco" ref={setMeio} hidden={!ocupado} />
          {ocupado && props.semPalco}
          {!ocupado && (props.semVisor ? <p className="mut montar-sem-visor">{props.semVisor}</p> : props.visor)}
        </div>
        <section className="montar-painel" aria-label={props.simples ? "A seguir" : "Partes do editor"}>{props.painel}</section>
        {props.baixo && !ocupado && <div className="montar-baixo">{props.baixo}</div>}
      </div>
    </ContextoPalco.Provider>
  );
}

const ABAS_DA_IA = [
  { id: "ia-fez", nome: "O que a IA fez" },
  { id: "ia-pedir", nome: "Pedir mudanças" },
] as const;

function ColunaDaIa({ montar }: { montar: NoMontar }) {
  const [aba, setAba] = useState<(typeof ABAS_DA_IA)[number]["id"]>("ia-fez");
  // Passo novo: a coluna volta ao topo, onde está o botão de que ele fala. Decidir mais um corte não a mexe.
  const { chave } = useASeguir(montar.projecto);
  const coluna = useRef<HTMLElement>(null);
  useEffect(() => coluna.current?.querySelectorAll(".montar-lista").forEach((x) => x.scrollTo({ top: 0 })), [chave]);
  return (
    <section className="montar-ia" aria-label="IA" ref={coluna}>
      <Separadores rotulo="IA" itens={ABAS_DA_IA} escolhido={aba} escolher={setAba} controla="montar-ia" />
      {aba === "ia-fez" && <ASeguir projecto={montar.projecto} />}
      {/* Ficam os dois montados: não se perde o que se estava a escrever ao mudar de aba. */}
      {ABAS_DA_IA.map(({ id }) => (
        <div key={id} className="montar-lista" id={aba === id ? "montar-ia" : undefined} role="tabpanel" aria-labelledby={`montar-ia-${id}`} hidden={aba !== id}>
          <Registados onde={id} montar={montar} />
        </div>
      ))}
    </section>
  );
}

function ASeguir({ projecto }: { projecto: Projecto }) {
  const agora = useASeguir(projecto);
  const m = useMontagem(projecto.id);
  // Enquanto o botão grande trabalha, ou se parou a meio, o passo é esse.
  const { titulo, texto } = m.passo
    ? { titulo: "A IA está a montar", texto: "Podes continuar noutra coisa: o trabalho não pára." }
    : m.erro && agora.passo === "montar"
      ? { titulo: "Ficou a meio", texto: "Carrega em «Continuar»: começa de onde parou." }
      : agora;
  return (
    <div className="montar-a-seguir" role="status" aria-label="A seguir">
      <strong>{titulo}</strong>
      <span>{texto}</span>
    </div>
  );
}

/** Separadores acessíveis: um só no Tab, as setas mudam (e não chegam ao visor, que anda com elas). */
function Separadores<T extends string>(props: {
  rotulo: string;
  itens: readonly { id: T; nome: string }[];
  escolhido: T;
  escolher: (id: T) => void;
  controla: string;
}) {
  const { itens, escolhido, escolher, controla } = props;
  const lista = useRef<HTMLDivElement>(null);
  const tecla = (e: KeyboardEvent) => {
    const n = itens.length;
    const i = itens.findIndex((x) => x.id === escolhido);
    const novo = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key];
    if (novo === undefined) return;
    e.preventDefault();
    escolher(itens[novo].id);
    (lista.current?.children[novo] as HTMLElement | undefined)?.focus();
  };
  return (
    <div className="separadores" role="tablist" aria-label={props.rotulo} ref={lista} onKeyDown={tecla}>
      {itens.map((x) => (
        <button
          key={x.id}
          id={`${controla}-${x.id}`}
          type="button"
          role="tab"
          aria-selected={x.id === escolhido}
          aria-controls={x.id === escolhido ? controla : undefined}
          tabIndex={x.id === escolhido ? 0 : -1}
          onClick={() => escolher(x.id)}
        >
          {x.nome}
        </button>
      ))}
    </div>
  );
}

const GRUPOS: { id: GrupoDaIa; nome: string }[] = [
  { id: "propostas", nome: "Mais propostas da IA" },
  { id: "preparar", nome: "Objectivo e música" },
  { id: "passos", nome: "Passo a passo e definições" },
];

/** O que falta em cada sítio, dito ao Davi sem prometer datas. */
const VAZIO: Partial<Record<Separador | LugarDoMontar, string>> = {
  luz: "Aqui vais acertar a luz das unhas, das mãos e do fundo em separado. Ainda não está pronto.",
  efeitos: "Aqui vais pôr brilhos, zoom na batida e nomes presos à unha. Ainda não está pronto.",
  "ia-pedir": "Aqui vais escrever o que queres mudar e a IA faz. Ainda não está pronto.",
};
const VAZIO_PROFISSIONAL =
  "Por baixo do vídeo tens agora uma imagem de cada vez e as cópias para ver, e na linha do tempo os botões todos. As ferramentas profissionais deste separador ainda não estão prontas: o que já funciona está em Simples.";

function Registados({ onde, modo, montar }: { onde: Separador | LugarDoMontar; modo?: Modo; montar: NoMontar }) {
  const { passo } = useASeguir(montar.projecto);
  const agora = (x: RegistoNoMontar) => "primeiro" in x && [x.primeiro].flat().includes(passo);
  const doSitio = NO_MONTAR.filter((x) => x.onde === onde && (!x.modo || x.modo === "ambos" || x.modo === modo));
  // Na coluna da IA, o que não é preciso agora fica recolhido por grupos (base/registo.tsx).
  const porMontar = !jaMontado(montar.projecto) && passo !== "ver";
  const grupoDe = (x: RegistoNoMontar): GrupoDaIa | null => {
    const g = "grupo" in x ? x.grupo : undefined;
    return !g || agora(x) || (g === "preparar" && porMontar) ? null : g;
  };
  // As chaves não mudam com a ordem: um cartão que sobe não perde o que tinha aberto.
  const aqui = [...doSitio.filter(agora), ...doSitio.filter((x) => !agora(x) && !grupoDe(x))];
  const grupos = GRUPOS.map((g) => ({ ...g, dele: doSitio.filter((x) => grupoDe(x) === g.id) })).filter((g) => g.dele.length > 0 && !(g.id === "propostas" && porMontar));
  const cartao = ({ Componente }: RegistoNoMontar) => (
    <Protegido key={NO_MONTAR.findIndex((x) => x.Componente === Componente)}><Componente {...montar} /></Protegido>
  );
  if (aqui.length === 0) {
    const texto = modo === "profissional" ? VAZIO_PROFISSIONAL : VAZIO[onde];
    return texto ? <div className="montar-vazio"><p>{texto}</p></div> : null;
  }
  return (
    <>
      {aqui.map(cartao)}
      {grupos.map((g) => (
        <details key={g.id} className="montar-grupo" data-grupo={g.id}>
          <summary>{g.nome}</summary>
          <div className="montar-grupo-dentro">{g.dele.map(cartao)}</div>
        </details>
      ))}
    </>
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
