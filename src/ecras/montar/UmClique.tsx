// A vista em que o Montar abre: o vídeo e, ao lado, uma coisa de cada vez. Importar, «Fazer o vídeo», e o vídeo pronto.
// «Editar» abre as ferramentas todas (Montar.tsx). As partes são as mesmas dos dois lados: aqui só se escolhe quais se mostram agora.
import { useState } from "react";
import { Botao } from "../base/componentes";
import { Protegido } from "../base/Lugar";
import { useNavegacao } from "../base/navegacao";
import { MesmaAula } from "../camaras/MesmaAula";
import { duracao } from "../corte/api";
import { clipsDeVideo } from "../corte/edicao";
import { AnalisarBrutos, SugestoesDoCorte } from "../corte/PrimeiroCorte";
import { EscolhasDaIa } from "../ia/EscolhasDaIa";
import { fichaDe } from "../ia/fichas";
import { porTerParado } from "../ia/limite";
import { useLote } from "../ia/lote";
import { ObjectivoDoVideo } from "../ia/ObjectivoDoVideo";
import { PedirMudancas } from "../ia/PedirMudancas";
import { DeOndeVem, EscolherCurtos, ProporCurtos } from "../ia/VideosCurtos";
import { VistoNoFim } from "../ia/VistoNoFim";
import { juizo } from "../ia/visto";
import { calados, comConversaDeFundo, paraSeOuvir } from "../ia/voz";
import { DesenharMarca } from "../motion/MarcaNoVideo";
import { DesenharElementos } from "../motion/Motion";
import { DesenharPecas, PecasPostas } from "../motion/PecasEntrePartes";
import { SeguirAMusica } from "../ritmo/Batidas";
import { EstiloEMusica } from "../ritmo/EstiloEMusica";
import { ChegouDaPasta } from "../ritmo/PastaVigiada";
import { jaMontado } from "./aSeguir";
import { BrutosDoProjecto } from "./Brutos";
import type { NoMontar } from "./contexto";
import { FaltamVideos } from "./FaltamVideos";
import { FazerOutraVez, MontarComIa } from "./MontarComIa";
import { useMontagem } from "./montagem";
import { estaPronto, oQueDiz, oQueLeva } from "./pronto";
import { useASeguir } from "./useASeguir";

/** Trabalham sem mostrar nada (a pasta vigiada só quando chega um ficheiro): sem elas a música, os textos e o logótipo não se acertavam. */
const SEMPRE = [SeguirAMusica, DesenharPecas, DesenharMarca, DesenharElementos, ChegouDaPasta];

export function UmClique({ montar }: { montar: NoMontar }) {
  return (
    <div className="um-clique">
      {SEMPRE.map((C, i) => <Protegido key={i}><C {...montar} /></Protegido>)}
      <DeOndeVem {...montar} />
      <FaltamVideos projecto={montar.projecto} caminho={montar.caminho} comHub />
      <Protegido><Agora {...montar} /></Protegido>
    </div>
  );
}

/** O projecto em que se deixou aberta a lista dos curtos: abre-se um, e ao voltar à gravação está como estava. */
let listaDe: string | null = null;

function Agora(montar: NoMontar) {
  const { projecto: p, caminho } = montar;
  const { passo, titulo, texto } = useASeguir(p);
  const m = useMontagem(p.id);
  const naFila = useLote().fila.some((x) => x.caminho === caminho && x.estado.startsWith("a_"));
  const [aEscolher, setAEscolher] = useState(listaDe === p.id);
  const verCurtos = (sim: boolean) => {
    listaDe = sim ? p.id : null;
    setAEscolher(sim);
  };

  if (m.passo || naFila) {
    return (
      <>
        <Titulo titulo="A fazer o vídeo" texto="Podes continuar noutra coisa: o trabalho não pára." />
        <MontarComIa {...montar} />
      </>
    );
  }
  if (passo === "importar") {
    return (
      <>
        <Titulo titulo="Importa o que filmaste" texto="Do cartão, do disco externo ou da rede. O resto faz-se com um botão." />
        <BrutosDoProjecto {...montar} />
      </>
    );
  }
  if (aEscolher) return <EscolherCurtos {...montar} voltar={() => verCurtos(false)} />;
  if (estaPronto(p, passo)) return <Pronto {...montar} verCurtos={() => verCurtos(true)} />;
  if (jaMontado(p)) {
    return (
      <>
        <Titulo titulo={titulo} texto={passo === "analisar" ? "Ouve-o para o poderes usar no vídeo." : texto} />
        {passo === "responder" && <><MesmaAula {...montar} /><EscolhasDaIa {...montar} /></>}
        {passo === "decidir" && <SugestoesDoCorte {...montar} />}
        {passo === "analisar" && <AnalisarBrutos {...montar} />}
      </>
    );
  }
  return (
    <>
      <Titulo titulo={passo === "responder" ? titulo : "Está tudo a postos"} texto={passo === "responder" ? texto : "Escolhe a música, se levar, e carrega no botão."} />
      <MesmaAula {...montar} />
      <details className="um-clique-brutos">
        <summary>{p.brutos.length === 1 ? "1 vídeo importado" : `${p.brutos.length} vídeos importados`}, {duracao(p.brutos.reduce((s, b) => s + b.media.duracao_ms, 0))}. Juntar ou tirar</summary>
        <BrutosDoProjecto {...montar} />
      </details>
      <ObjectivoDoVideo {...montar} />
      <EstiloEMusica {...montar} />
      <MontarComIa {...montar} />
      <ProporCurtos {...montar} ver={() => verCurtos(true)} />
    </>
  );
}

const Titulo = ({ titulo, texto }: { titulo: string; texto: string }) => (
  <div className="um-clique-titulo" role="status">
    <h2>{titulo}</h2>
    <p className="mut">{texto}</p>
  </div>
);

/** O que se achou que era conversa de quem filma, com a maneira de a ter de volta. */
function ConversaDeFundo({ projecto: p, edicao }: NoMontar) {
  const n = comConversaDeFundo(p).length;
  if (n === 0) return null;
  const onde = n === 1 ? "num plano" : `em ${n} planos`;
  return (
    <div className="corte-linha">
      <span className="mut pequeno">{calados(p).length > 0 ? `Calei a conversa de quem filma ${onde}.` : `Não legendei a conversa de quem filma ${onde}.`}</span>
      <Botao onClick={() => void edicao.editar("Ouvir o que se diz", paraSeOuvir).catch(console.warn)}>Era para se ouvir</Botao>
    </div>
  );
}

function Pronto({ verCurtos, ...montar }: NoMontar & { verCurtos: () => void }) {
  const { projecto: p, edicao } = montar;
  const nav = useNavegacao();
  const { notas, erro, dia } = useMontagem(p.id);
  const leva = oQueLeva(p);
  const temFrases = (p.motion.pecas ?? []).some((x) => x.ligado);
  const vazio = clipsDeVideo(p).length === 0;
  const j = juizo(p, fichaDe(p.objectivo.codigo));
  return (
    <>
      <Titulo {...oQueDiz(p, j)} />
      {j && <VistoNoFim {...montar} juizo={j} mudarAEditar={nav.mudarAEditar} />}
      {erro && <p className="corte-aviso" role="alert">Não fiz outra vez: {porTerParado(erro, dia)[0]} O vídeo de antes ficou como estava.</p>}
      {notas.map((x) => <p key={x} className="corte-aviso">{x.replace(/\.$/, "")}.</p>)}
      {leva.length > 0 && <ul className="um-clique-leva" aria-label="O que o vídeo leva">{leva.map((x) => <li key={x}>{x}</li>)}</ul>}
      <ConversaDeFundo {...montar} />
      <div className="um-clique-botoes">
        {/* Com alguma coisa por decidir exporta-se na mesma, mas não é o que se propõe. */}
        <Botao variante={j && j.porDecidir.length > 0 ? undefined : "principal"} grande disabled={vazio} onClick={() => nav.ir("entregar")}>Exportar</Botao>
        <Botao grande onClick={() => nav.mudarAEditar(true)}>Editar</Botao>
      </div>
      {temFrases && (
        <section className="cartao corte-pilha" aria-label="Lê o que está escrito">
          <div className="corte-pilha-curta">
            <h2>Lê o que está escrito no vídeo</h2>
            <span className="mut pequeno">Foi a IA que escreveu, pelo que viu. Corrige aqui, ou tira.</span>
          </div>
          <PecasPostas projecto={p} editar={(nome, f) => edicao.editar(nome, f).catch(console.warn)} />
        </section>
      )}
      <section className="cartao corte-pilha" aria-label="Mudar alguma coisa">
        <h2>Queres mudar alguma coisa?</h2>
        <PedirMudancas {...montar} />
      </section>
      <ProporCurtos {...montar} ver={verCurtos} />
      <ObjectivoDoVideo {...montar} />
      <FazerOutraVez {...montar} />
    </>
  );
}
