// Camadas · Pessoa e fundo tratados à parte, no separador Luz. Simples: separar, escolher um ambiente, desfocar o fundo e a força.
// Profissional: a luz de cada camada. As contas são as de `camadas/juntar.rs`, iguais no visor e no vídeo.
import { useEffect, useState } from "react";
import { Botao, Interruptor } from "../base/componentes";
import { imagemDoPlano } from "../camaras/camaras";
import { duracaoDoClip } from "../corte/edicao";
import type { Clip, LuzDaCamada, Separacao } from "../corte/projecto";
import { Cursor, Seccao, useImagemDoClip, type DoClip } from "../imagem/pecas";
import type { NoMontar } from "../montar/contexto";
import "./camadas.css";
import { cancelar, separacaoDe, separar, useADecorrer, useErro, useFalta, useModelos, verModelos } from "./separar";
import { nova } from "../imagem/camadas";
import { AMBIENTES, comAmbiente, comLuzDaCamada, comTituloPorTras, cresceu, nomes, propor, tituloPorTras } from "./valores";

const com = (s: Separacao) => (i: DoClip["imagem"]) => ({ ...i, separacao: s });
/** Perto do que se mediu sem placa gráfica: 10 s por cada segundo de vídeo (docs/camadas-ensaio.md). */
const demora = (clip: Clip) => {
  const s = (duracaoDoClip(clip) / 1000) * 10;
  return s < 50 ? "menos de um minuto" : `uns ${Math.max(1, Math.round(s / 60))} min`;
};

export function CamadasSimples(m: NoMontar) {
  return m.clip ? <Simples key={m.clip.id} m={m} clip={m.clip} /> : null;
}
export function CamadasProfissional(m: NoMontar) {
  return m.clip ? <Profissional key={m.clip.id} m={m} clip={m.clip} /> : null;
}

/** Separar, o andamento, o que correu mal: igual nos dois modos. Devolve a separação que se pode usar. */
function Pedir({ m, clip, s }: { m: NoMontar; clip: Clip; s: Separacao | null }) {
  const a = useADecorrer();
  const erro = useErro(clip.id);
  const modelos = useModelos();
  const falta = useFalta(m.projecto, clip, s);
  useEffect(verModelos, []);
  if (a?.clip_id === clip.id) {
    return (
      <div className="im-seguir" role="status">
        <progress max={1} value={a.fraccao} aria-label="Separar a pessoa do fundo" />
        <p className="pequeno">
          {a.passo === "descarregar" ? `A descarregar o que separa as camadas, só desta vez: ${Math.round(a.fraccao * 100)}%.` : `A separar a pessoa do fundo: ${Math.round(a.fraccao * 100)}%. Podes continuar a trabalhar.`}
        </p>
        <div className="corte-linha"><Botao onClick={cancelar}>Cancelar</Botao></div>
      </div>
    );
  }
  const cresceuMais = s && s.qualidade !== "ma" && cresceu(s, imagemDoPlano(m.projecto, clip));
  return (
    <>
      {erro && <p className="corte-erro cam-erro" role="alert">{erro}</p>}
      {s && <span className="cam-fim" data-qualidade={s.qualidade} hidden />}
      {s?.qualidade === "ma" && <p className="corte-aviso" role="status">{s.porque} Fica a luz que segue o assunto, aqui em baixo.</p>}
      {s?.qualidade === "fraca" && <p className="corte-aviso" role="status">{s.porque}</p>}
      {falta && <p className="corte-aviso">Este plano foi separado noutro computador, ou a cópia já saiu deste. Separa outra vez para o veres aqui; no vídeo faz-se sozinho.</p>}
      {!falta && cresceuMais && <p className="corte-aviso">O plano cresceu e falta separar a parte nova.</p>}
      {(!s || falta || cresceuMais) && (
        <>
          {!s && (
            <p className="mut pequeno">
              Dá luz só à pessoa, ou às mãos em cima de uma mesa, e desfoca só o que está atrás. Demora {demora(clip)} neste plano, uma vez, sem placa gráfica.
              {modelos && !modelos.prontos && ` Na primeira vez descarrega ${Math.round(modelos.falta / 1e6)} MB.`} O vídeo não sai deste computador.
            </p>
          )}
          <div className="corte-linha">
            <Botao variante="principal" disabled={Boolean(a)} onClick={() => void separar(m, clip)}>{!s ? "Separar a pessoa do fundo" : falta ? "Separar outra vez" : "Separar a parte nova"}</Botao>
          </div>
          {!s && (
            <details className="mut pequeno">
              <summary>Com que se faz</summary>
              PP-HumanSeg (OpenCV e PaddlePaddle), MODNet e Video Depth Anything Small, os três com licença Apache-2.0, e o ONNX Runtime da Microsoft (MIT).
            </details>
          )}
          {a && <p className="mut pequeno">Está outro plano a separar. Espera que acabe.</p>}
        </>
      )}
    </>
  );
}

function Ligar({ s, d }: { s: Separacao; d: DoClip }) {
  return <Interruptor ligado={s.ligada} titulo={`${nomes(s).titulo} à parte`} detalhe={s.ligada ? `Cada um tem a sua luz.${s.frente ? " Quem está à frente também." : ""}` : "O plano está como foi filmado."}
    onMudar={(sim) => d.guardar(sim ? "Ligar as camadas" : "Desligar as camadas", com({ ...s, ligada: sim }))} />;
}

function Gerais({ s, d }: { s: Separacao; d: DoClip }) {
  return (
    <>
      <Cursor id="cam-desfocar" nome={s.tipo === "mesa" ? "Desfocar a mesa" : "Desfocar o fundo"} valor={s.desfocar} min={0} max={100}
        aoVer={(v) => d.ver(com({ ...s, desfocar: v }))} aoLargar={(v) => d.guardar("Desfocar o fundo", com({ ...s, desfocar: v, por: "davi" }))} />
      <Cursor id="cam-forca" nome="Força da luz" valor={s.forca} min={0} max={100} neutro={80}
        aoVer={(v) => d.ver(com({ ...s, forca: v }))} aoLargar={(v) => d.guardar("Força das camadas", com({ ...s, forca: v, por: "davi" }))} />
    </>
  );
}

function Ambientes({ m, s, d }: { m: NoMontar; s: Separacao; d: DoClip }) {
  const proposta = propor(m.projecto.objectivo?.codigo);
  return (
    <>
      <div className="im-visuais" role="group" aria-label="Ambiente">
        {AMBIENTES.map((a) => (
          <button key={a.codigo} type="button" aria-pressed={s.ambiente === a.codigo} onClick={() => d.guardar(`Ambiente ${a.nome}`, com(comAmbiente(s, a.codigo, "davi")))}>
            <strong>{a.nome}</strong>
            <span>{a.frase}</span>
            {a.codigo === proposta.codigo && <em>Proposto</em>}
          </button>
        ))}
      </div>
      <p className="mut pequeno">{proposta.porque}</p>
    </>
  );
}

/** O título que passa por trás. Vazio, não há nenhum. */
function TextoPorTras({ s, d, clip }: { s: Separacao; d: DoClip; clip: Clip }) {
  const ha = tituloPorTras(d.imagem)?.texto ?? "";
  const [texto, setTexto] = useState(ha);
  useEffect(() => setTexto(ha), [ha]);
  const muda = (t: string) => (i: DoClip["imagem"]) => comTituloPorTras(i, t, () => nova("titulo", clip, { id: crypto.randomUUID(), segue: false, batidas: false, cor: null, separado: true }));
  const guardar = () => texto.trim() !== ha && d.guardar(`${nomes(s).atras}: texto`, muda(texto.trim()));
  return (
    <label className="im-texto">
      Texto {nomes(s).atras.toLowerCase()}
      <input className="campo cam-texto" maxLength={40} value={texto} placeholder="Por exemplo: NOVO" onBlur={guardar} onKeyDown={(e) => e.key === "Enter" && guardar()}
        onChange={(e) => {
          setTexto(e.target.value);
          d.ver(muda(e.target.value));
        }} />
      {ha && <span className="mut pequeno">O sítio, o tamanho e a cor mudam-se nos Efeitos, em Profissional.</span>}
    </label>
  );
}

function Simples({ m, clip }: { m: NoMontar; clip: Clip }) {
  const d = useImagemDoClip(m);
  const s = separacaoDe(m.projecto, clip);
  const serve = s && s.qualidade !== "ma";
  return (
    <section className="cartao im-cartao" aria-label="Pessoa e fundo">
      <h2>{nomes(s).titulo}</h2>
      {serve && <Ligar s={s} d={d} />}
      <Pedir m={m} clip={clip} s={s} />
      {serve && s.ligada && (
        <>
          <Ambientes m={m} s={s} d={d} />
          <Gerais s={s} d={d} />
          <TextoPorTras s={s} d={d} clip={clip} />
        </>
      )}
      {d.nota && <p className="corte-aviso" role="status">{d.nota}</p>}
    </section>
  );
}

const TIPOS_DE_LUZ: Record<string, string> = { principal: "luz", contraluz: "contraluz", cor: "cor" };
const nomeDaLuz = (s: Separacao, l: LuzDaCamada) => `${nomes(s)[l.camada] ?? l.camada}: ${TIPOS_DE_LUZ[l.tipo] ?? l.tipo}`;
type Numero = "forca" | "temperatura" | "tinta" | "tamanho" | "suavidade" | "x" | "y" | "angulo" | "relevo";
interface DoCursor {
  id: Numero;
  nome: string;
  min: number;
  max: number;
  unidade?: string;
}
const FORCA: DoCursor = { id: "forca", nome: "Força", min: -100, max: 100 };
const TOM: DoCursor[] = [
  { id: "temperatura", nome: "Fria ou quente", min: -100, max: 100 },
  { id: "tinta", nome: "Verde ou magenta", min: -100, max: 100 },
];
const DE_ONDE: DoCursor = { id: "angulo", nome: "De onde vem", min: 0, max: 360, unidade: "°" };
const MANCHA: DoCursor[] = [
  { id: "tamanho", nome: "Tamanho (0 = tudo)", min: 0, max: 300, unidade: "%" },
  { id: "suavidade", nome: "Suavidade", min: 0, max: 100 },
  { id: "x", nome: "Para os lados", min: -100, max: 100, unidade: "%" },
  { id: "y", nome: "Para cima e para baixo", min: -100, max: 100, unidade: "%" },
];
function cursoresDe(l: LuzDaCamada): DoCursor[] {
  if (l.tipo === "contraluz") return [{ ...FORCA, min: 0 }, DE_ONDE, ...TOM];
  if (l.tipo === "cor") return [{ ...FORCA, nome: "Quanta cor", min: 0 }, ...MANCHA];
  return l.camada !== "fundo" ? [FORCA, { id: "relevo", nome: "Seguir o relevo", min: 0, max: 100 }, DE_ONDE, ...TOM, ...MANCHA] : [FORCA, ...TOM, ...MANCHA];
}

function Profissional({ m, clip }: { m: NoMontar; clip: Clip }) {
  const d = useImagemDoClip(m);
  const s = separacaoDe(m.projecto, clip);
  const serve = s && s.qualidade !== "ma";
  const naPessoa = s?.luzes.some((l) => l.ligada && l.camada !== "fundo" && (l.temperatura !== 0 || l.tinta !== 0));
  return (
    <div className="im-coluna">
      {serve ? <Ligar s={s} d={d} /> : <h2 className="cam-titulo">Pessoa e fundo</h2>}
      <Pedir m={m} clip={clip} s={s} />
      {serve && s.ligada && (
        <>
          <Gerais s={s} d={d} />
          {naPessoa && <p className="corte-aviso">Há uma luz com cor fora do fundo: muda o tom da pele, do verniz ou do produto. Compara com o original.</p>}
          {s.luzes.map((l) => (
            <Seccao key={l.id} nome={nomeDaLuz(s, l)}>
              <Interruptor ligado={l.ligada} titulo="Ligada" onMudar={(sim) => d.guardar(`${nomeDaLuz(s, l)}: ${sim ? "ligar" : "desligar"}`, com(comLuzDaCamada(s, l.id, { ligada: sim })))} />
              {l.tipo === "cor" && (
                <label className="im-escolha">
                  <span>Cor</span>
                  <input type="color" value={/^#[0-9a-f]{6}$/i.test(l.cor) ? l.cor : "#E60F7D"} onChange={(e) => d.guardar("Cor do fundo", com(comLuzDaCamada(s, l.id, { cor: e.target.value })))} />
                </label>
              )}
              {cursoresDe(l).map((q) => (
                <Cursor key={q.id} id={`cam-${l.id}-${q.id}`} nome={q.nome} valor={l[q.id]} min={q.min} max={q.max} unidade={q.unidade}
                  aoVer={(v) => d.ver(com(comLuzDaCamada(s, l.id, { [q.id]: v })))}
                  aoLargar={(v) => d.guardar(`${nomeDaLuz(s, l)}: ${q.nome.toLowerCase()}`, com(comLuzDaCamada(s, l.id, { [q.id]: v })))} />
              ))}
            </Seccao>
          ))}
        </>
      )}
      {d.nota && <p className="corte-aviso" role="status">{d.nota}</p>}
    </div>
  );
}
