// Envato · Procurar no catálogo e gerar com IA, no sítio onde se trabalha: «Som» (música, efeitos, voz) e «Plano» (ambiente).
// Ouve-se com o vídeo a tocar antes de licenciar; nada gasta sem confirmar, e o que se gera só entra depois de visto.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { Botao, Cartao } from "../base/componentes";
import { brutosImportar, duracao } from "../corte/api";
import { clipsDeVideo } from "../corte/edicao";
import { porMusica } from "../corte/Musica";
import { alterarProjecto, type Musica } from "../corte/projecto";
import { cursorDoVisor } from "../corte/visorEventos";
import { comPlanoNoVideo } from "../ia/juntar";
import type { NoMontar } from "../montar/contexto";
import { avisarQueMudou } from "../ritmo/PastaVigiada";
import { compassoDe, musicaDe, semExtensao } from "../ritmo/ritmo";
import type { Contagem } from "../ritmo/api";
import {
  envatoAcompanhar, envatoAmostra, envatoCusto, envatoGerar, envatoGuardar, envatoLicenciar, envatoProcurar, envatoVer, eSom, falhaDe,
  type Amostra, type Custo, type Falha, type FicheiroDaEnvato, type Guardado, type ItemDaEnvato, type Uso,
} from "./api";
import { FaltaAConta } from "./Conta";
import { useConta, useEnvatoAVista, verConta } from "./ligacao";
import { comCorDeEcra, ondeCai, ondeToca, somSolto, trechoDeAmbiente, type Direitos } from "./entrar";
import { experimentar, useAExperimentar } from "./experimentar";
import { esquecerPedido, usePedidoDeAmbiente } from "./pedido";
import { pendente, porPendente, tirarPendente, usePendentes, type Pendente } from "./pendentes";
import { formatoDe, fraseDoCusto, fraseDoGasto, nuncaSeGera, porqueNaoSeGera, termosPara } from "./termos";
import "./envato.css";

const NOMES: Record<Uso, string> = { musica: "Música", efeito: "Efeito", voz: "Voz", video: "Vídeo", imagem: "Imagem" };
const EXEMPLO: Record<Uso, string> = {
  musica: "Ex.: piano calmo, natal, 30 segundos", efeito: "Ex.: sino suave", voz: "O que a voz diz, tal e qual", video: "Ex.: neve a cair num pinhal", imagem: "Ex.: fundo de luzes desfocadas",
};
const DE_QUANTO_EM_QUANTO_MS = 10_000;

type AConfirmar = { accao: "licenciar"; item: ItemDaEnvato } | { accao: "gerar"; uso: Uso; texto: string; custo: Custo | null };

/** Em Som. */
export const EnvatoNoSom = (p: NoMontar) => <SeAVista {...p} titulo="Procurar na Envato" usos={["musica", "efeito", "voz"]} />;
/** Em Plano: ambiente entre partes. */
export const EnvatoNoPlano = (p: NoMontar) => <SeAVista {...p} titulo="Ambiente da Envato" usos={["video", "imagem"]} />;

type Props = NoMontar & { titulo: string; usos: Uso[] };
function SeAVista(p: Props) {
  return useEnvatoAVista() ? <Painel {...p} /> : null;
}

function Painel({ projecto, caminho, edicao, clip, titulo, usos }: Props) {
  const { estado } = useConta();
  const pronta = Boolean(estado?.pode && estado.disponivel && estado.ligada);
  const [modo, setModo] = useState<"procurar" | "gerar">("procurar");
  const [uso, setUso] = useState<Uso>(usos[0]);
  const [texto, setTexto] = useState("");
  const [porque, setPorque] = useState<string | null>(null);
  const [itens, setItens] = useState<ItemDaEnvato[] | null>(null);
  const [aConfirmar, setAConfirmar] = useState<AConfirmar | null>(null);
  const [aFazer, setAFazer] = useState<string | null>(null);
  const [falha, setFalha] = useState<Falha | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  /** O que falhou e se pode repetir sem gastar. */
  const [repetir, setRepetir] = useState<(() => void) | null>(null);
  const meus = usePendentes().filter((x) => x.projecto_id === projecto.id && usos.includes(x.uso));
  const depoisDe = useRef<string | null>(null);
  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
      experimentar(null);
    };
  }, []);

  const fazer = async (nome: string, f: () => Promise<string | void>, outraVez?: () => void) => {
    setFalha(null);
    setAviso(null);
    setRepetir(null);
    setAFazer(nome);
    try {
      setAviso((await f()) || null);
    } catch (e) {
      const x = falhaDe(e);
      setFalha(x);
      if (outraVez && !["caducada", "por_ligar", "sem_creditos", "impedido"].includes(x.codigo ?? "")) setRepetir(() => outraVez);
      if (x.codigo === "caducada" || x.codigo === "por_ligar" || x.codigo === "sem_sessao") await verConta();
    }
    setAFazer(null);
  };

  // Um pedido da IA que monta: preenche, e o resto é com o Davi.
  const pedido = usePedidoDeAmbiente();
  useEffect(() => {
    if (!pedido || !usos.includes(pedido.tipo)) return;
    setModo(pedido.modo);
    setUso(pedido.tipo);
    setTexto(pedido.texto);
    setPorque(pedido.porque ?? null);
    setItens(null);
    setAConfirmar(null);
    depoisDe.current = pedido.depois_do_clip ?? null;
    esquecerPedido();
  }, [pedido, usos]);

  const mudarUso = (u: Uso) => {
    setUso(u);
    setItens(null);
    setAConfirmar(null);
    experimentar(null);
  };
  const mudarModo = (m: "procurar" | "gerar") => {
    setModo(m);
    setAConfirmar(null);
    setFalha(null);
    if (m === "procurar" && uso === "voz") mudarUso(usos[0]); // não há vozes no catálogo
  };

  // ── Pôr no vídeo ──

  const porNoVideo = async (u: Uso, g: Guardado, d: Direitos): Promise<string> => {
    const nome = semExtensao(g.nome);
    experimentar(null);
    if (u === "musica") {
      const nova = await invoke<Musica>("musica_ler", { caminho: g.caminho });
      await edicao.editar(`Música: ${nome}`, (p) => {
        const antes = musicaDe(p);
        // Trocar de música mantém os volumes que o Davi já afinou.
        const q = porMusica(p, antes ? { ...antes, caminho: nova.caminho, nome: nova.nome, duracao_ms: nova.duracao_ms, inicio_no_ficheiro_ms: 0 } : nova);
        return { ...q, ritmo: { ...q.ritmo, origem: "envato", inicio_por: null, ...d } };
      });
      return `«${nome}» é agora a música do vídeo. «Desfazer» volta à de antes.`;
    }
    const c = cursorDoVisor();
    const t = c?.projecto_id === projecto.id ? c.t_ms : null;
    if (eSom(u)) {
      if (!ondeCai(projecto, t, clip, g.duracao_ms)) throw new Error("Monta primeiro o vídeo: um efeito fica preso a um plano. Este já está guardado, podes pô-lo depois");
      const id = crypto.randomUUID();
      await edicao.editar(`${NOMES[u]}: ${nome}`, (p) => {
        const onde = ondeCai(p, t, clip, g.duracao_ms);
        return onde ? { ...p, sons: [...(p.sons ?? []), somSolto(id, u, g, onde, d)] } : p;
      });
      return `«${nome}» toca onde estava o cursor (no fim do vídeo, acaba com ele). O volume e o sítio mudam-se em «Efeitos e vozes».`;
    }
    const [i] = await brutosImportar([g.caminho], projecto.peca.id_hub);
    if (!i?.bruto) throw new Error(`O ficheiro está em ${g.caminho}, mas não o juntei à peça: ${i?.erro ?? "não se leu"}`);
    const lido = comCorDeEcra(i.bruto);
    const depois = await alterarProjecto(caminho, projecto.id, (p) => {
      const ja = p.brutos.find((b) => b.original.caminho === lido.original.caminho);
      const bruto = ja ?? lido;
      const fontes = (p.ritmo.fontes ?? []).filter((f) => f.bruto_id !== bruto.id);
      return { ...p, brutos: ja ? p.brutos : [...p.brutos, lido], ritmo: { ...p.ritmo, fontes: [...fontes, { bruto_id: bruto.id, origem: "envato", ...d }] } };
    });
    const bruto = depois?.brutos.find((b) => b.original.caminho === lido.original.caminho);
    if (!depois || !bruto) throw new Error("O projecto aberto já é outro. O ficheiro ficou guardado");
    if (clipsDeVideo(depois).length === 0) return `«${nome}» está nos brutos da peça. Entra quando o vídeo for montado.`;
    const aSeguir = depoisDe.current ?? clip?.id ?? null;
    depoisDe.current = null;
    await edicao.editar("Juntar ambiente", (p) => comPlanoNoVideo(p, bruto.id, trechoDeAmbiente(bruto.media.duracao_ms), aSeguir, crypto.randomUUID()));
    return `«${nome}» entrou a seguir ao plano onde estavas. «Desfazer» tira-o.`;
  };

  const direitos = (f: FicheiroDaEnvato, g: Guardado): Direitos => ({ licenca: f.licenca, certificado: g.certificado, feito_com_ia: f.feito_com_ia });

  /** Descarrega o que já se pagou. Do catálogo, entra logo (já se ouviu); feito com IA, espera que se veja. */
  const guardar = async (x: Pendente, f: FicheiroDaEnvato): Promise<string> => {
    porPendente({ ...x, incerto: false, ficheiro: f });
    const g = await envatoGuardar(f, x.uso);
    avisarQueMudou();
    const gasto = fraseDoGasto(f.creditos);
    const nota = g.aviso ? ` ${g.aviso}` : "";
    if (!g.serve) {
      tirarPendente(x.pedido);
      return `«${x.nome}» está licenciado.${gasto}${nota}`;
    }
    porPendente({ ...x, incerto: false, ficheiro: f, guardado: g });
    if (f.feito_com_ia || !montado.current) return `Já está.${gasto} Vê se serve antes de o pores no vídeo.${nota}`;
    const dito = await porNoVideo(x.uso, g, direitos(f, g));
    tirarPendente(x.pedido);
    return dito + gasto + nota;
  };

  const confirmar = (c: AConfirmar) => {
    setAConfirmar(null);
    experimentar(null);
    const x: Pendente = {
      pedido: crypto.randomUUID(), projecto_id: projecto.id, em: new Date().toISOString(),
      uso: c.accao === "gerar" ? c.uso : uso, nome: c.accao === "gerar" ? c.texto.slice(0, 80) : semExtensao(c.item.nome),
    };
    const peca = projecto.peca.id_hub;
    void fazer(c.accao === "gerar" ? "A gerar na Envato… pode levar uns minutos. Podes continuar a montar." : `A licenciar «${x.nome}»…`, async () => {
      if (c.accao === "licenciar") return guardar(x, await envatoLicenciar(x.pedido, c.item.id, projecto.peca.titulo, peca));
      porPendente(x);
      try {
        const r = await envatoGerar(x.pedido, c.uso, c.texto, peca, formatoDe(projecto.destino), c.custo?.creditos ?? null);
        if ("a_fazer" in r) return "A Envato está a fazê-lo. Aparece aqui quando estiver pronto.";
        return await guardar(x, r);
      } catch (e) {
        const f = falhaDe(e);
        // Já pago e por descarregar fica na lista; recusado sai; sem resposta fica como incerto, para se perguntar.
        if (f.codigo === "talvez_feito") porPendente({ ...x, incerto: true });
        else if (!pendente(x.pedido)?.ficheiro) {
          if (montado.current) tirarPendente(x.pedido);
          else porPendente({ ...x, erro: f.mensagem });
        }
        throw e;
      }
    });
  };

  // O que demora: pergunta-se de tempos a tempos, enquanto o separador estiver aberto.
  const perguntar = async (x: Pendente): Promise<FicheiroDaEnvato | null> => {
    const r = await envatoAcompanhar(x.pedido);
    if (!("a_fazer" in r)) return r; // `guardar` é que o põe na lista
    if (x.incerto) porPendente({ ...x, incerto: false });
    return null;
  };
  const aEsperar = meus.find((x) => !x.ficheiro && !x.incerto && !x.erro);
  const chaveDaEspera = pronta && aFazer === null ? aEsperar?.pedido : undefined;
  useEffect(() => {
    if (!aEsperar || !chaveDaEspera) return;
    let vivo = true;
    const ver = () =>
      void perguntar(aEsperar).then((f) => {
        if (f && vivo) void fazer("Está pronto. A descarregar…", () => guardar(aEsperar, f));
      }).catch((e) => {
        if (!vivo) return;
        const f = falhaDe(e);
        if (f.codigo === "sem_rede" || f.codigo === "sem_resposta") return; // tenta-se na volta seguinte
        setFalha(f);
        if (f.codigo === "caducada" || f.codigo === "por_ligar") void verConta();
        else tirarPendente(aEsperar.pedido);
      });
    ver();
    const i = setInterval(ver, DE_QUANTO_EM_QUANTO_MS);
    return () => {
      vivo = false;
      clearInterval(i);
    };
  }, [chaveDaEspera]); // eslint-disable-line react-hooks/exhaustive-deps

  const procurar = (q: string) => {
    setTexto(q);
    experimentar(null);
    const f = () => fazer("A procurar…", async () => {
      setItens(null);
      setItens(await envatoProcurar(q.trim(), uso));
    }, () => void f());
    void f();
  };
  const pedirCusto = () => {
    const [u, q] = [uso, texto.trim()];
    const que = nuncaSeGera(u, q);
    if (que) {
      setFalha({ codigo: null, mensagem: porqueNaoSeGera(que) });
      return;
    }
    void fazer("A ver quanto custa…", async () => {
      // A Envato pode não saber dizer o custo: confirma-se na mesma, a dizê-lo.
      const custo = await envatoCusto(u, q, formatoDe(projecto.destino)).catch((e) => {
        if (falhaDe(e).codigo) throw e;
        return null;
      });
      setAConfirmar({ accao: "gerar", uso: u, texto: q, custo });
    }, pedirCusto);
  };
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (modo === "gerar") pedirCusto();
    else procurar(texto);
  };

  const ocupado = aFazer !== null;
  const custo = aConfirmar?.accao === "gerar" ? fraseDoCusto(aConfirmar.custo) : null;
  return (
    <Cartao titulo={titulo} className="envato">
      <div className="corte-pilha">
        {!pronta && <FaltaAConta caducou={falha?.codigo === "caducada"} />}
        {pronta && (
          <>
            <div className="segmentos" role="group" aria-label="O que fazer na Envato">
              <button type="button" aria-pressed={modo === "procurar"} onClick={() => mudarModo("procurar")}>Procurar</button>
              <button type="button" aria-pressed={modo === "gerar"} onClick={() => mudarModo("gerar")}>Gerar com IA</button>
            </div>
            <div className="segmentos" role="group" aria-label="Tipo">
              {usos.filter((u) => modo === "gerar" || u !== "voz").map((u) => (
                <button key={u} type="button" aria-pressed={uso === u} onClick={() => mudarUso(u)}>{NOMES[u]}</button>
              ))}
            </div>
            {porque && <p className="mut">Proposto pela IA: {porque}</p>}
            <form className="corte-pilha" onSubmit={enviar}>
              <label className="corte-campo">
                <span>{modo === "gerar" ? (uso === "voz" ? "O que a voz diz" : "O que queres gerar") : "O que procuras"}</span>
                {modo === "gerar" ? (
                  <textarea className="envato-texto" rows={3} value={texto} maxLength={2000} placeholder={EXEMPLO[uso]} onChange={(e) => { setTexto(e.target.value); setAConfirmar(null); }} />
                ) : (
                  <input type="search" value={texto} maxLength={200} placeholder="Em inglês encontras mais" onChange={(e) => setTexto(e.target.value)} />
                )}
              </label>
              {modo === "procurar" && (
                <div className="envato-termos" role="group" aria-label="Para este vídeo">
                  {termosPara(projecto.objectivo.codigo, uso).map((x) => <Botao key={x.texto} disabled={ocupado} title={x.texto} onClick={() => procurar(x.texto)}>{x.nome}</Botao>)}
                </div>
              )}
              {modo === "gerar" && !eSom(uso) && <p className="mut pequeno">Só ambiente. Unhas, resultado, produto, cor e pessoas filmam-se sempre.</p>}
              {!aConfirmar && <div className="corte-linha"><Botao type="submit" variante="principal" disabled={ocupado || !texto.trim()}>{modo === "gerar" ? "Ver quanto custa" : "Procurar"}</Botao></div>}
            </form>
            {aConfirmar && (
              <div className="corte-aviso corte-pilha-curta" role="alertdialog" aria-label="Confirmar">
                <p>{custo ? custo.texto : aConfirmar.accao === "licenciar" && `Usar «${semExtensao(aConfirmar.item.nome)}» licencia-o na tua conta Envato para «${projecto.peca.titulo}».`}</p>
                <div className="corte-linha">
                  {custo?.chega !== false && (
                    <Botao variante="principal" disabled={ocupado} onClick={() => confirmar(aConfirmar)}>{aConfirmar.accao === "gerar" ? "Gerar" : "Licenciar e usar"}</Botao>
                  )}
                  <Botao variante="fantasma" onClick={() => setAConfirmar(null)}>Cancelar</Botao>
                </div>
              </div>
            )}
            {modo === "procurar" && itens?.length === 0 && <p className="mut" role="status">A Envato não encontrou nada com isso. Tenta menos palavras, ou em inglês.</p>}
            {modo === "procurar" && itens && itens.length > 0 && (
              <ul className="envato-itens">
                {itens.map((i) => (
                  <LinhaDoItem key={i.id} item={i} uso={uso} montar={{ projecto, clip }} ocupado={ocupado} usar={() => setAConfirmar({ accao: "licenciar", item: i })} falhou={(e) => setFalha(falhaDe(e))} />
                ))}
              </ul>
            )}
          </>
        )}
        {aFazer && <p className="mut" role="status">{aFazer}</p>}
        {aviso && <p role="status">{aviso}</p>}
        {falha && falha.codigo !== "caducada" && (
          <div className="corte-pilha-curta" role="alert">
            <p className="corte-erro">{falha.mensagem}{/[.!?]$/.test(falha.mensagem) ? "" : "."}</p>
            {falha.codigo === "sem_creditos" && <p className="mut">Procurar no catálogo continua a dar: não gasta créditos.</p>}
            {repetir && !ocupado && <div className="corte-linha"><Botao onClick={repetir}>Tentar outra vez</Botao></div>}
          </div>
        )}
        {meus.map((x) => (
          <Resultado
            key={x.pedido}
            x={x}
            montar={{ projecto, clip }}
            ocupado={ocupado}
            guardar={() => x.ficheiro && void fazer("A descarregar…", () => guardar(x, x.ficheiro!))}
            perguntar={() => void fazer("A perguntar à Envato…", async () => {
              const f = await perguntar(x);
              return f ? guardar(x, f) : "A Envato ainda o está a fazer.";
            })}
            usar={() => void fazer("A pôr no vídeo…", async () => {
              const dito = await porNoVideo(x.uso, x.guardado!, direitos(x.ficheiro!, x.guardado!));
              tirarPendente(x.pedido);
              return dito;
            })}
            largar={() => {
              experimentar(null);
              tirarPendente(x.pedido);
            }}
          />
        ))}
      </div>
    </Cartao>
  );
}

const batidas = (bpm: number | null, c: Contagem | null): string | null => {
  if (c) {
    if (!c.bpm || c.batidas_ms.length === 0) return "sem batida que se siga";
    return `${String(c.bpm).replace(".", ",")} batidas por minuto, uma forte a cada ${((compassoDe(c) * 60) / c.bpm).toFixed(1).replace(".", ",")} s`;
  }
  return bpm ? `${Math.round(bpm)} batidas por minuto` : null;
};

/** Ouve ou vê uma amostra: o som com o vídeo a tocar, se houver vídeo montado; senão, sozinho. */
function useAmostra(id: string, uso: Uso, { projecto, clip }: Pick<NoMontar, "projecto" | "clip">, buscar: () => Promise<Amostra>, falhou: (e: unknown) => void) {
  const [amostra, setAmostra] = useState<Amostra | null>(null);
  const [aBuscar, setABuscar] = useState(false);
  const [aVer, setAVer] = useState(false);
  const comVideo = useAExperimentar()?.id === id;
  const alternar = async () => {
    if (comVideo) return experimentar(null);
    if (aVer) return setAVer(false);
    setABuscar(true);
    try {
      const a = amostra ?? (await buscar());
      setAmostra(a);
      const c = cursorDoVisor();
      if (!a.musica || !c || c.projecto_id !== projecto.id) {
        experimentar(null);
        setAVer(true);
      } else if (uso === "musica") {
        const antes = musicaDe(projecto);
        const m = a.musica;
        experimentar({ id, projecto_id: projecto.id, desde_ms: 0, musica: antes ? { ...antes, caminho: m.caminho, nome: m.nome, duracao_ms: m.duracao_ms, inicio_no_ficheiro_ms: 0 } : m });
      } else {
        const onde = ondeCai(projecto, c.t_ms, clip, a.musica.duracao_ms);
        if (!onde) return setAVer(true);
        const som = somSolto(id, uso, a.musica, onde, { licenca: null, certificado: null, feito_com_ia: false });
        experimentar({ id, projecto_id: projecto.id, desde_ms: Math.max(0, (ondeToca(projecto, onde) ?? 0) - 1000), som });
      }
    } catch (e) {
      falhou(e);
    } finally {
      setABuscar(false);
    }
  };
  const nome = aBuscar ? "A preparar…" : comVideo || aVer ? (eSom(uso) ? "Parar" : "Fechar") : eSom(uso) ? (cursorDoVisor() ? "Ouvir com o vídeo" : "Ouvir") : "Ver";
  const url = aVer && amostra ? convertFileSrc(amostra.caminho) : null;
  const leitor = !url ? null : eSom(uso) ? <audio src={url} autoPlay onEnded={() => setAVer(false)} /> : <video className="envato-video" src={url} autoPlay muted loop playsInline />;
  return { amostra, alternar, nome, aBuscar, leitor };
}

function LinhaDoItem(props: { item: ItemDaEnvato; uso: Uso; montar: Pick<NoMontar, "projecto" | "clip">; ocupado: boolean; usar: () => void; falhou: (e: unknown) => void }) {
  const { item: i, uso, ocupado } = props;
  const a = useAmostra(i.id, uso, props.montar, () => envatoAmostra(i.previa!, uso), props.falhou);
  const nome = semExtensao(i.nome);
  const pormenores = [i.duracao_s !== null && duracao(i.duracao_s * 1000), uso === "musica" && batidas(i.bpm, a.amostra?.contagem ?? null), i.autor].filter(Boolean).join(" · ");
  return (
    <li className={"envato-item" + (i.impedido ? " impedido" : "")}>
      {i.miniatura && !eSom(uso) && <img src={i.miniatura} alt="" loading="lazy" />}
      <div className="corte-pilha-curta cresce">
        <span className="corte-nome" title={nome}>{nome}</span>
        {pormenores && <span className="mut pequeno">{pormenores}</span>}
        {i.impedido && <span className="mut pequeno">Não se pode usar: {i.impedido}</span>}
      </div>
      {a.leitor}
      <div className="corte-linha">
        {i.previa && !i.impedido ? (
          <Botao aria-label={`${a.nome}: ${nome}`} disabled={a.aBuscar} onClick={() => void a.alternar()}>{a.nome}</Botao>
        ) : (
          i.pagina && <Botao onClick={() => void envatoVer(i.pagina!).catch(props.falhou)}>Ver na Envato</Botao>
        )}
        {!i.impedido && <Botao aria-label={`Usar ${nome}`} disabled={ocupado} onClick={props.usar}>Usar</Botao>}
      </div>
    </li>
  );
}

/** Um pedido já feito: a fazer-se, por descarregar, ou à espera de se escolher. */
function Resultado(props: { x: Pendente; montar: Pick<NoMontar, "projecto" | "clip">; ocupado: boolean; guardar: () => void; perguntar: () => void; usar: () => void; largar: () => void }) {
  const { x, ocupado } = props;
  const g = x.guardado;
  const a = useAmostra(x.pedido, x.uso, props.montar, async () => {
    if (!g?.previa) throw new Error("Não consegui preparar este ficheiro para o veres. Está em " + (g?.caminho ?? ""));
    return { caminho: g.previa, musica: eSom(x.uso) ? await invoke<Musica>("musica_ler", { caminho: g.caminho }) : null, contagem: null };
  }, (e) => console.warn(falhaDe(e).mensagem));
  return (
    <div className="envato-resultado" role="group" aria-label={`Pedido: ${x.nome}`}>
      <div className="corte-pilha-curta">
        <span className="corte-nome" title={x.nome}>{x.nome}</span>
        <span className="mut pequeno">
          {[NOMES[x.uso], x.ficheiro?.feito_com_ia !== false && "feito com IA", g && duracao(g.duracao_ms)].filter(Boolean).join(" · ")}
        </span>
      </div>
      {x.erro && <p className="corte-erro">Não ficou feito: {x.erro}</p>}
      {!x.ficheiro && !x.incerto && !x.erro && (
        <>
          <p className="mut" role="status">A Envato está a fazê-lo. Leva uns minutos; podes continuar a montar ou fechar o editor.</p>
          <div className="corte-barra" role="progressbar" aria-label={`A fazer ${x.nome}`}><div className="indeterminada" style={{ width: "30%" }} /></div>
        </>
      )}
      {x.incerto && <p className="corte-aviso">A ligação caiu e não se sabe se isto ficou feito. Pergunta antes de o pedires outra vez, para não gastares duas vezes.</p>}
      {x.ficheiro && !g && <p className="mut">Já está pronto e pago. Falta descarregar.</p>}
      {a.leitor}
      <div className="corte-linha">
        {x.incerto && <Botao disabled={ocupado} onClick={props.perguntar}>Ver se ficou feito</Botao>}
        {x.ficheiro && !g && <Botao variante="principal" disabled={ocupado} onClick={props.guardar}>Descarregar</Botao>}
        {g?.previa && <Botao disabled={a.aBuscar} onClick={() => void a.alternar()}>{a.nome}</Botao>}
        {g && <Botao variante="principal" disabled={ocupado} onClick={props.usar}>Pôr no vídeo</Botao>}
        {(g || x.incerto || x.erro) && <Botao variante="fantasma" disabled={ocupado} title={g ? `O ficheiro fica em ${g.caminho}` : undefined} onClick={props.largar}>{g ? "Não usar" : "Esquecer"}</Botao>}
      </div>
    </div>
  );
}
