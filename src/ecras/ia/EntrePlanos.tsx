// «O que a IA fez»: que câmara se vê, o que se vê por cima de quem fala, onde há uma transição e o que falta entre dois planos. O que se
// paga é só a pedido, com o custo antes.
import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { Botao } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { duracao } from "../corte/api";
import { clipsDeVideo } from "../corte/edicao";
import type { Decisao, Projecto } from "../corte/projecto";
import { moverCursorDoVisor } from "../corte/visorEventos";
import { temCamaras } from "../camaras/toque"; // ritmo
import { pedirAmbiente, useEnvatoAVista } from "../envato/pedido"; // Envato
import { medirOsQueCresceram } from "../imagem/estabilizarPlanos"; // imagem
import { nomeDaPassagem } from "../imagem/transicoes"; // imagem
import type { NoMontar } from "../montar/contexto";
import { enquadrar } from "./acabarOsPlanos";
import { iaCamaras, iaCamarasCusto, iaCamarasDesfazer, iaPassagens, iaPassagensCusto, iaPorCima, iaPorCimaDesfazer, type Postos, type ProgressoDaIa } from "./api";
import { trancar } from "./decisoes";
import { useDisponivel } from "./disponivel";
import { antesDe, clipDaEscolha, comEscolhas, comoEsta, comPostos, porAcertar, porFalta, semFalta, trocarEnquadramento, trocarNoPlano, trocarPassagem } from "./passagens";
import { fichaDe } from "./fichas";
import { dolares } from "./planos";
import "./ia.css";

/** Fora do componente: um pedido já pago continua ao mudar de separador ou de peça. */
const aPedir = new Set<string>();

/** Pedir uma destas escolhas à IA: o custo antes, o pedido, e o que ela mudou num só passo do «Desfazer». */
function usePedido(m: NoMontar, que: "passagens" | "camaras", ha: boolean) {
  const { projecto, edicao } = m;
  const chave = `${que} ${projecto.id}`;
  const temIa = useDisponivel()?.ia === null;
  const [custo, setCusto] = useState<number | null>(null);
  const [dito, setDito] = useState<{ mau: boolean; texto: string } | null>(null);
  const [andamento, setAndamento] = useState("");
  const [, redesenhar] = useState(0);
  const correr = aPedir.has(chave);
  const muda = [projecto.objectivo.codigo, projecto.ia.planos.length, projecto.ia.decisoes.length, ...clipsDeVideo(projecto).map((c) => `${c.id}${c.entrada_ms}${c.camara ?? ""}`)].join();
  useEffect(() => {
    if (!ha || !temIa) return;
    let vivo = true;
    // Espera que as mexidas parem: numa aula a conta lê o texto todo.
    const t = setTimeout(() => void (que === "camaras" ? iaCamarasCusto : iaPassagensCusto)(projecto).then((c) => vivo && setCusto(c)).catch(() => undefined), 600);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [ha, temIa, que, projecto.id, muda]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!correr) return;
    const parar = listen<ProgressoDaIa>("ia-progresso", (e) => e.payload.bruto_id === projecto.id && setAndamento(e.payload.texto));
    return () => void parar.then((f) => f());
  }, [correr, projecto.id]);

  const pedir = async () => {
    setDito(null);
    setAndamento("");
    aPedir.add(chave);
    redesenhar((n) => n + 1);
    try {
      const r = que === "camaras" ? await iaCamaras(projecto) : await iaPassagens(projecto);
      const pago = r.custou > 0 ? ` Custou ${dolares(r.custou)}.` : "";
      const novo = r.projecto;
      let serviu = true;
      if (novo) {
        await edicao.editar(que === "camaras" ? "Escolher as câmaras" : "Escolher transições e movimentos", (p) => {
          const q = comEscolhas(p, projecto, novo);
          serviu = q !== null;
          return q ?? p;
        });
      }
      const fez = "trocas" in r ? r.trocas : r.transicoes + r.movimentos + r.faltas;
      setDito({
        mau: !serviu,
        texto: !serviu
          ? `Mudaste o vídeo enquanto a IA escolhia, e ficou o que fizeste.${pago} Pede outra vez se quiseres.`
          : fez > 0
            ? pago.trim()
            : que === "camaras"
              ? `A câmara que se vê já é a certa em todo o vídeo.${pago}`
              : `${fichaDe(projecto.objectivo.codigo).passagens.quais.length === 0 ? "Não falta nada." : projecto.imagem.transicoes.length > 0 ? "Não fazia falta mais nada." : "Não fazia falta nada: fica corte seco e a câmara quieta."}${pago}`,
      });
    } catch (e) {
      setDito({ mau: true, texto: `Não escolhi: ${(e instanceof Error ? e.message : String(e)).replace(/\.$/, "")}.` });
    } finally {
      aPedir.delete(chave);
      redesenhar((n) => n + 1);
    }
  };
  return { temIa, custo, dito, andamento, correr, pedir };
}

function Pedir({ x, nome, outraVez, espera }: { x: ReturnType<typeof usePedido>; nome: string; outraVez: boolean; espera: string }) {
  return (
    <>
      {x.correr ? (
        <p className="mut pequeno" role="status">{x.andamento || espera}</p>
      ) : x.temIa && (
        <div className="corte-pilha-curta">
          <div><Botao disabled={!x.custo} onClick={() => void x.pedir()}>{outraVez ? "Escolher outra vez" : nome}</Botao></div>
          {x.custo !== null && x.custo > 0 && (
            <span className="mut pequeno">Custa cerca de {dolares(x.custo)}.{outraVez ? " O que desfizeste, trancaste ou mudaste fica como está." : ""}</span>
          )}
        </div>
      )}
      {x.dito?.texto && <p className={x.dito.mau ? "corte-aviso" : "mut pequeno"} role={x.dito.mau ? "alert" : "status"}>{x.dito.texto}</p>}
    </>
  );
}

function Linha(props: { d: Decisao; titulo: string; marca?: string; fora: boolean; aos_ms?: number; children: React.ReactNode }) {
  const { d, aos_ms } = props;
  return (
    <li className="ia-plano">
      <details className={`ia-escolha${props.fora ? " desfeita" : ""}`}>
        <summary>
          <span>{props.titulo}</span>
          {props.marca && <span className="corte-tipo">{props.marca}</span>}
        </summary>
        <dl className="montar-ficha">
          {d.viu && <><dt>Viu</dt><dd>{d.viu}</dd></>}
          {d.ouviu && <><dt>Ouviu</dt><dd>{d.ouviu}</dd></>}
          <dt>Porquê</dt>
          <dd>{d.fez}</dd>
        </dl>
        <div className="corte-linha">
          {props.children}
          {aos_ms !== undefined && <Botao onClick={() => moverCursorDoVisor(aos_ms)}>Ver</Botao>}
        </div>
      </details>
    </li>
  );
}

/** Onde calha no vídeo o começo do que esta escolha de câmara mudou. */
function ondeCalha(p: Projecto, d: Decisao): number | undefined {
  const t = d.trocas?.[0];
  const c = t && clipsDeVideo(p).find((x) => x.bruto_id === t.bruto_id && x.entrada_ms < t.fim_ms && x.saida_ms > t.inicio_ms);
  return c && c.posicao_ms + Math.max(0, t.inicio_ms - c.entrada_ms) / c.velocidade;
}

export function CamarasDaIa(m: NoMontar) {
  const { projecto, edicao } = m;
  const ha = temCamaras(projecto) && clipsDeVideo(projecto).length > 0;
  const x = usePedido(m, "camaras", ha);
  const [erro, setErro] = useState<string | null>(null);
  const escolhas = projecto.ia.decisoes.filter((d) => d.area === "camara" && ondeCalha(projecto, d) !== undefined);
  if (!ha || (!x.temIa && escolhas.length === 0)) return null;
  const fazer = (f: Promise<void>) => {
    setErro(null);
    f.catch((e) => setErro(`Não ficou feito: ${String(e)}`));
  };
  return (
    <section className="cartao corte-pilha" aria-label="As câmaras escolhidas pela IA">
      <div className="corte-pilha-curta">
        <h2>Que câmara se vê</h2>
        <span className="mut pequeno">A cara quando se explica, as mãos ou o quadro quando se mostra. O som não muda. As teclas 1, 2 e 3 trocam à mão, e o que escolheres fica.</span>
      </div>
      {escolhas.length > 0 && (
        <details className="corte-definicoes" open={escolhas.length <= 6}>
          <summary>{escolhas.length === 1 ? "1 troca de câmara" : `${escolhas.length} trocas de câmara`}</summary>
          <ul className="ia-planos">
            {escolhas.map((d) => {
              const fora = d.estado === "desfeita";
              return (
                <Linha key={d.id} d={d} titulo={d.titulo} fora={fora} marca={fora ? "Desfeito" : d.trancada ? "Trancado" : undefined} aos_ms={ondeCalha(projecto, d)}>
                  <Botao onClick={() => fazer(edicao.transformar(fora ? `Voltar a: ${d.titulo}` : `Desfazer: ${d.titulo}`, (p) => iaCamarasDesfazer(p, d.id)))}>{fora ? "Voltar a pôr" : "Desfazer"}</Botao>
                  {!fora && <Trancar d={d} m={m} />}
                </Linha>
              );
            })}
          </ul>
        </details>
      )}
      <Pedir x={x} nome="Escolher as câmaras com a IA" outraVez={escolhas.length > 0} espera="A IA está a escolher as câmaras. Demora menos de um minuto." />
      {erro && <p className="corte-aviso" role="alert">{erro}</p>}
    </section>
  );
}

/** Onde calha no vídeo a fala por cima da qual este plano vai; `undefined` se saiu. */
function ondeEntra(p: Projecto, d: Decisao): number | undefined {
  const x = d.por_cima;
  const c = x && (clipsDeVideo(p).find((k) => d.clip_ids.includes(k.id)) ?? clipsDeVideo(p).find((k) => k.bruto_id === x.bruto_id && k.entrada_ms < x.fim_ms && k.saida_ms > x.inicio_ms));
  return c && c.posicao_ms + Math.max(0, x.inicio_ms - c.entrada_ms) / c.velocidade;
}

export function PorCimaDaIa(m: NoMontar) {
  const { projecto, edicao } = m;
  const [erro, setErro] = useState<string | null>(null);
  const [aFazer, setAFazer] = useState(false);
  const escolhas = projecto.ia.decisoes.filter((d) => d.area === "por_cima" && ondeEntra(projecto, d) !== undefined).sort((a, b) => ondeEntra(projecto, a)! - ondeEntra(projecto, b)!);
  if (escolhas.length === 0) return null;
  const porPor = escolhas.some((d) => d.estado === "proposta");
  const fazer = async (nome: string, f: (p: Projecto) => Promise<Postos>) => {
    setErro(null);
    setAFazer(true);
    let avisos: string[] = [];
    try {
      await edicao.transformar(nome, async (p) => {
        const x = await f(p);
        avisos = x.avisos;
        return medirOsQueCresceram(p, comPostos(p, x));
      });
      if (avisos.length > 0) setErro(avisos.join(" "));
    } catch (e) {
      setErro(`Não ficou feito: ${String(e)}`);
    } finally {
      setAFazer(false);
    }
  };
  return (
    <section className="cartao corte-pilha" aria-label="Os planos por cima de quem fala">
      <div className="corte-pilha-curta">
        <h2>Por cima de quem fala</h2>
        <span className="mut pequeno">Ouve-se a pessoa e vê-se aquilo de que ela fala. O som não muda.</span>
      </div>
      <ul className="ia-planos">
        {escolhas.map((d) => {
          const [fora, feita] = [d.estado === "desfeita", d.estado === "feita"];
          return (
            <Linha key={d.id} d={d} titulo={`${d.titulo}, aos ${duracao(ondeEntra(projecto, d)!)}`} fora={fora} marca={fora ? "Desfeito" : !feita ? "Por pôr" : d.trancada ? "Trancado" : undefined} aos_ms={ondeEntra(projecto, d)}>
              {(fora || feita) && <Botao disabled={aFazer} onClick={() => void fazer(fora ? `Voltar a: ${d.titulo}` : `Desfazer: ${d.titulo}`, (p) => iaPorCimaDesfazer(p, d.id))}>{fora ? "Voltar a pôr" : "Desfazer"}</Botao>}
              {feita && <Trancar d={d} m={m} />}
            </Linha>
          );
        })}
      </ul>
      {porPor && <div className="corte-linha"><Botao disabled={aFazer} onClick={() => void fazer("Pôr planos por cima de quem fala", iaPorCima)}>Pôr os que faltam</Botao></div>}
      {erro && <p className="corte-aviso" role="alert">{erro}</p>}
    </section>
  );
}

function Trancar({ d, m }: { d: Decisao; m: NoMontar }) {
  return (
    <Botao aria-pressed={d.trancada} title="Uma escolha trancada não muda quando a IA escolher outra vez" onClick={() => void m.edicao.editar(d.trancada ? "Destrancar" : "Trancar", (p) => trancar(p, d.id))}>
      {d.trancada ? "Destrancar" : "Trancar"}
    </Botao>
  );
}

export function PassagensDaIa(m: NoMontar) {
  const { projecto, edicao } = m;
  const { ir } = useNavegacao();
  const envato = useEnvatoAVista();
  const [erro, setErro] = useState<string | null>(null);
  const usa = fichaDe(projecto.objectivo.codigo).passagens.quais.length > 0;
  const ha = clipsDeVideo(projecto).length > 1 && projecto.ia.planos.some((x) => x.papel !== "");
  const x = usePedido(m, "passagens", ha);
  const deCa = projecto.ia.decisoes.filter((d) => clipDaEscolha(projecto, d));
  const passagens = deCa.filter((d) => ["passagem", "movimento", "enquadramento", "velocidade"].includes(d.area)).sort((a, b) => clipDaEscolha(projecto, a)!.posicao_ms - clipDaEscolha(projecto, b)!.posicao_ms);
  // Um ambiente gerado só se propõe quando essa parte do editor estiver ligada.
  const faltas = deCa.filter((d) => d.area === "falta" && d.estado === "proposta" && (d.falta?.que !== "gerado" || envato));
  if (!ha || (!x.temIa && passagens.length + faltas.length === 0)) return null;
  const fazer = (nome: string, f: (p: Projecto) => Projecto) => {
    setErro(null);
    edicao.editar(nome, f).catch((e) => setErro(`Não ficou feito: ${String(e)}`));
  };
  const trocarTodos = async (nome: string, id: string) => {
    setErro(null);
    let falta = false;
    try {
      await edicao.editar(nome, (p) => {
        const q = trocarEnquadramento(p, id);
        falta = porAcertar(q);
        return q;
      });
      if (falta) await enquadrar(projecto.id, m.caminho);
    } catch (e) {
      setErro(`Não ficou feito: ${String(e)}`);
    }
  };
  const onde = (d: Decisao) => clipDaEscolha(projecto, d)!.posicao_ms;
  return (
    <section className="cartao corte-pilha" aria-label="Transições e movimento">
      <div className="corte-pilha-curta">
        <h2>Transições e movimento</h2>
        <span className="mut pequeno">{usa ? "A regra é o corte seco e a câmara quieta. A IA só propõe uma transição, um movimento ou outra velocidade onde ajudam, e diz se falta algum plano." : "Neste género de vídeo é sempre corte seco. A IA só diz se a câmara deve aproximar-se nalgum plano, ou se falta algum."}</span>
      </div>

      {faltas.map((d) => (
        <div key={d.id} className="ia-pergunta" role="group" aria-label={d.titulo}>
          <span className="forte">{d.titulo}</span>
          <span className="mut pequeno">Aos {duracao(onde(d))}. {d.fez}</span>
          <div className="corte-linha">
            {d.falta!.que === "filmado" && <Botao onClick={() => fazer("Pôr o plano que faltava", (p) => porFalta(p, d.id, crypto.randomUUID()))}>Pôr no vídeo</Botao>}
            {d.falta!.que === "desenho" && <Botao onClick={() => { moverCursorDoVisor(onde(d)); ir("montar/texto"); }}>Ir para o Texto</Botao>}
            {d.falta!.que === "gerado" && (
              <Botao onClick={() => setErro(pedirAmbiente({ modo: "gerar", tipo: "video", texto: d.falta!.texto, depois_do_clip: antesDe(projecto, d.falta!.clip_id), porque: d.fez }, ir))}>Ver quanto custa gerar</Botao>
            )}
            <Botao onClick={() => fazer("Não pôr nada", (p) => semFalta(p, d.id))}>Não é preciso</Botao>
            <Botao onClick={() => moverCursorDoVisor(onde(d))}>Ver</Botao>
          </div>
        </div>
      ))}

      {passagens.length > 0 && (
        <ul className="ia-planos">
          {passagens.map((d) => {
            const como = comoEsta(projecto, d);
            const fora = como === "tirada" || como === "desfeita";
            const marca = { feita: d.trancada ? "Trancado" : undefined, mudada: "Mudado por ti", tirada: "Tirado por ti", desfeita: "Desfeito" }[como];
            const mexe = d.area !== "passagem";
            const todos = d.area === "enquadramento"; // vale para vários planos
            const nome = todos ? "o enquadramento" : d.area === "velocidade" ? "a velocidade" : mexe ? "o movimento" : "a passagem";
            const accao = como === "feita" ? `Desfazer ${nome}` : `Voltar a pôr ${nome}`;
            return (
              <Linha key={d.id} d={d} titulo={todos ? d.titulo : `${mexe ? d.titulo : nomeDaPassagem(d.passagem!.codigo)} aos ${duracao(onde(d))}`} marca={marca} fora={fora} aos_ms={mexe ? onde(d) : Math.max(0, onde(d) - 1000)}>
                <Botao onClick={() => (todos ? void trocarTodos(accao, d.id) : fazer(accao, (p) => (mexe ? trocarNoPlano : trocarPassagem)(p, d.id)))}>{como === "feita" ? "Desfazer" : como === "mudada" ? "Voltar à escolha da IA" : "Voltar a pôr"}</Botao>
                {!fora && !todos && <Botao title={mexe ? "Outra escolha, ou nenhuma" : "Outra transição, a duração e a direcção"} onClick={() => { moverCursorDoVisor(onde(d)); ir("montar/efeitos"); }}>Trocar</Botao>}
                {como === "feita" && <Trancar d={d} m={m} />}
              </Linha>
            );
          })}
        </ul>
      )}
      <Pedir x={x} nome={usa ? "Escolher transições e movimentos com a IA" : "Ver com a IA o que falta"} outraVez={passagens.some((d) => d.area !== "enquadramento") || faltas.length > 0} espera="A IA está a ver os cortes. Demora menos de um minuto." />
      {erro && <p className="corte-aviso" role="alert">{erro}</p>}
    </section>
  );
}
