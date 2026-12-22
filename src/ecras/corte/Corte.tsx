// F1 · Ecrã «Corte»: projecto da peça (grava sozinho) e brutos importados do computador.
// Primeiro corte (sugestões, linha do tempo, legendas, exportar) em PrimeiroCorte.tsx.
import { useEffect, useMemo, useRef, useState } from "react";
import { ask, open } from "@tauri-apps/plugin-dialog";
import {
  alterarProjecto,
  esperarGravacao,
  projectoAbrir,
  projectoCaminhoPorOmissao,
  projectoNovo,
  useProjecto,
  type Bruto,
  type EstadoGravacao,
  type Projecto,
} from "./projecto";
import {
  brutosImportar,
  duracao,
  EXTENSOES_VIDEO,
  ferramentasEstado,
  brutosFontes,
  ficheirosExistem,
  type FonteDoBruto,
  fps,
  nomeDaCurva,
  testeGanchos,
  type EstadoFerramentas,
} from "./api";
import { Botao } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import type { PecaNaFila } from "../base/tipos";
import { PrimeiroCorte } from "./PrimeiroCorte";
import { ExtrasDoCorte } from "./extras";
import {
  ABRIR_DO_HUB,
  AINDA_NAO_ABRE,
  enviarAoSair,
  ePecaDoHub,
  lembrarProjectoDaPeca,
  noHubDaPeca,
  projectoDaPeca,
  quando,
  trazerDoHub,
  verificarNoHub,
} from "../inicio/guardado"; // F3
import { EscolherProjecto, EstadoDoProjectoNoHub } from "../inicio/NoHub"; // F3
import { BrutosNoHub } from "../inicio/BrutosNoHub"; // F3
import { DESTINOS_ESCOLHIVEIS, destinoDoProjecto } from "./destino";
import "./corte.css";

const CHAVE_ULTIMO = "hn-estudio.corte.ultimo-projecto";

function lerUltimo(): string | null {
  try {
    return localStorage.getItem(CHAVE_ULTIMO);
  } catch {
    return null;
  }
}
function guardarUltimo(caminho: string) {
  try {
    localStorage.setItem(CHAVE_ULTIMO, caminho);
  } catch {
    /* sem armazenamento: só não se lembra do último */
  }
}

export default function Corte() {
  const [caminho, setCaminho] = useState<string | null>(null);
  const [inicial, setInicial] = useState<Projecto | null>(null);
  const { projecto, alterar, estado, gravarAgora } = useProjecto(caminho, inicial);
  const [erro, setErro] = useState<string | null>(null);
  /** O destino da peça não se reconheceu e o projecto ficou com o de omissão (o cabeçalho avisa). */
  const [avisoDestino, setAvisoDestino] = useState<string | null>(null);
  const nav = useNavegacao();

  /** Só vale o último pedido de abrir ou criar: um mais lento não pode trocar o projecto por baixo. */
  const pedido = useRef(0);
  const [aAbrir, setAAbrir] = useState(() => !!(nav.peca || lerUltimo())); // o efeito de entrada abre já a seguir

  const abrirCaminho = async (c: string) => {
    const vez = ++pedido.current;
    setAAbrir(true);
    setErro(null);
    try {
      // Uma gravação ainda a acabar (saiu-se do Corte e voltou-se logo) daria a versão antiga.
      await esperarGravacao(c);
      const p = await projectoAbrir(c);
      if (vez !== pedido.current) return; // entretanto pediu-se outro projecto
      setAvisoDestino(null);
      setCaminho(c);
      setInicial(p);
      guardarUltimo(c);
    } catch (e) {
      if (vez === pedido.current) setErro(String(e));
    } finally {
      if (vez === pedido.current) setAAbrir(false);
    }
  };

  const criar = async (titulo: string, peca?: PecaNaFila | null) => {
    const vez = ++pedido.current;
    setAAbrir(true);
    setErro(null);
    try {
      // O destino vem da peça (o 1.º dos destinos dela); sem peça, ou se não se reconhecer, fica o de omissão.
      const daPeca = peca?.destinos?.[0] ?? null;
      const { destino, reconhecido } = destinoDoProjecto(daPeca);
      const aviso =
        peca && !reconhecido
          ? daPeca
            ? `O destino da peça («${daPeca}») não está na tabela; ficou ${destino.nome}. Muda-o aqui se não for este.`
            : `A peça não diz para onde vai; ficou ${destino.nome}. Muda-o aqui se não for este.`
          : null;
      const novo = await projectoNovo(titulo || "Peça sem título", destino);
      const p = peca ? { ...novo, peca: { ...novo.peca, id_hub: peca.id, marca: peca.marca ?? null } } : novo;
      const c = await projectoCaminhoPorOmissao(p.id);
      if (vez !== pedido.current) return; // entretanto pediu-se outro projecto
      if (peca) lembrarProjectoDaPeca(peca.id, c);
      setAvisoDestino(aviso);
      setCaminho(c);
      setInicial(p);
      guardarUltimo(c);
    } catch (e) {
      if (vez === pedido.current) setErro(String(e));
    } finally {
      if (vez === pedido.current) setAAbrir(false);
    }
  };

  /** Não se sabe se a peça já tem projecto no Hub (sem rede ou sem sessão): pergunta-se antes de começar outro. */
  const [semSaber, setSemSaber] = useState<{ peca: PecaNaFila; titulo: string; motivo: string } | null>(null);

  /** O projecto de uma peça que não o tem neste computador: o que está no Hub ou, se não houver, um novo. */
  const procurarOuCriar = async (peca: PecaNaFila) => {
    const vez = ++pedido.current;
    setSemSaber(null);
    if (!ePecaDoHub(peca.id)) return criar(peca.titulo, peca);
    setAAbrir(true);
    setErro(null);
    try {
      const noHub = await noHubDaPeca(peca.id);
      if (vez !== pedido.current) return;
      if (!noHub) return await criar(peca.titulo, peca);
      if (!ABRIR_DO_HUB) {
        const quem = noHub.quem ? ` por ${noHub.quem}` : "";
        setSemSaber({
          peca,
          titulo: `Esta peça já tem um projecto, guardado no Hub a ${quando(noHub.em)}${quem}.`,
          motivo: `${AINDA_NAO_ABRE} Continua no computador onde foi gravado.`,
        });
        setAAbrir(false);
        return;
      }
      const t = await trazerDoHub(peca.id, noHub.ficheiro_id, null);
      if (vez === pedido.current) await abrirCaminho(t.caminho);
    } catch (e) {
      if (vez !== pedido.current) return;
      setSemSaber({ peca, titulo: "Não consegui ver se esta peça já tem um projecto guardado no Hub.", motivo: String(e) });
      setAAbrir(false);
    }
  };

  // Ao entrar no Corte: a peça escolhida na fila abre o projecto dela (o deste computador ou, se não houver, o que
  // está na pasta da peça no Hub); uma peça sem projecto começa um com o título e o id dela. Sem peça, reabre o último.
  // Abre-se sempre do disco: outro ecrã (Capa, F4) pode ter gravado entretanto.
  useEffect(() => {
    const peca = nav.peca;
    setSemSaber(null);
    if (peca) {
      const daqui = peca.projecto ?? projectoDaPeca(peca.id);
      const vez = ++pedido.current;
      const existe = daqui ? esperarGravacao(daqui).then(() => ficheirosExistem([daqui])) : Promise.resolve([false]);
      void existe
        .catch(() => [true]) // não se conseguiu ver: abrir diz porquê
        .then(([sim]) => {
          if (vez !== pedido.current) return;
          return daqui && sim ? abrirCaminho(daqui) : procurarOuCriar(peca);
        });
    } else {
      const u = lerUltimo();
      if (u) void abrirCaminho(u);
    }
  }, [nav.peca?.id, nav.peca?.projecto]); // eslint-disable-line react-hooks/exhaustive-deps

  // O projecto guarda-se sozinho na pasta da peça (F3): ao abrir vê-se se o do Hub é o mesmo; ao sair segue o que falta.
  // Pelo `inicial`, que muda no mesmo passo que o caminho (o `projecto` ainda é o anterior por um instante).
  const pecaDoProjecto = inicial?.peca.id_hub ?? null;
  const gravado = !!projecto && projecto.id === inicial?.id && projecto.revisao > 0;
  useEffect(() => {
    if (!caminho || !pecaDoProjecto || !gravado) return;
    void verificarNoHub(caminho, pecaDoProjecto);
    return () => enviarAoSair(caminho, pecaDoProjecto);
  }, [caminho, pecaDoProjecto, gravado, inicial]);

  // Um projecto novo grava logo, para ficar no disco desde o primeiro segundo.
  useEffect(() => {
    if (projecto && projecto.revisao === 0) alterar((p) => p);
  }, [projecto?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (semSaber) {
    const { peca, titulo, motivo } = semSaber;
    return (
      <div className="ecra corte">
        <section className="cartao corte-pilha" role="alert">
          <h2>{peca.titulo}</h2>
          <p>{titulo} {motivo}</p>
          <div className="corte-linha">
            <Botao variante="principal" onClick={() => void procurarOuCriar(peca)}>Tentar outra vez</Botao>
            <Botao
              onClick={() => {
                setSemSaber(null);
                void criar(peca.titulo, peca);
              }}
            >
              Começar um novo
            </Botao>
          </div>
          <p className="mut">Se começares um novo e já houver outro no Hub, o editor pergunta-te depois com qual ficas.</p>
        </section>
      </div>
    );
  }

  if (!projecto || !caminho) {
    // Enquanto abre não se mostra «Começar uma peça»: um clique ali criava um projecto repetido.
    if (aAbrir) return <div className="ecra corte"><p className="mut" role="status">A abrir o projecto…</p></div>;
    // Criar daqui mantém a ligação à peça escolhida na fila (se houver).
    return <SemProjecto erro={erro} criar={(t) => criar(t, nav.peca)} abrir={abrirCaminho} />;
  }

  return (
    <div className="ecra corte">
      <Cabecalho
        projecto={projecto}
        estado={estado}
        caminho={caminho}
        alterar={alterar}
        reabrir={() => abrirCaminho(caminho)}
        avisoDestino={avisoDestino}
        mudouDestino={() => setAvisoDestino(null)}
      />
      <EscolherProjecto
        caminho={caminho}
        pecaId={pecaDoProjecto}
        antes={gravarAgora}
        abrir={(c) => void abrirCaminho(c)}
      />
      <Brutos projecto={projecto} caminho={caminho} alterar={alterar} />
      <BrutosNoHub projecto={projecto} caminho={caminho} />
      <ExtrasDoCorte projecto={projecto} alterar={alterar} />
      <PrimeiroCorte projecto={projecto} caminho={caminho} alterar={alterar} />
      <Ferramentas />
    </div>
  );
}

function SemProjecto(props: { erro: string | null; criar: (t: string) => void; abrir: (c: string) => void }) {
  const [titulo, setTitulo] = useState("");
  const ultimo = lerUltimo();
  const escolher = async () => {
    const c = await open({ multiple: false, filters: [{ name: "Projecto do HN Estúdio", extensions: ["hnestudio"] }] });
    if (typeof c === "string") props.abrir(c);
  };
  return (
    <div className="ecra corte">
      <div>
        <div className="mut">Corte</div>
        <h1>Começar uma peça</h1>
      </div>
      <section className="cartao corte-pilha">
        <label className="corte-campo">
          <span>Título da peça</span>
          <input
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            placeholder="Ex.: Reel · o erro que estraga a unha"
            onKeyDown={(e) => e.key === "Enter" && props.criar(titulo)}
          />
        </label>
        <div className="corte-linha">
          <Botao variante="principal" onClick={() => props.criar(titulo)}>Novo projecto</Botao>
          <Botao onClick={escolher}>Abrir projecto…</Botao>
          {ultimo && (
            <Botao onClick={() => props.abrir(ultimo)} title={ultimo}>Abrir o último</Botao>
          )}
        </div>
        <p className="mut">
          O projecto grava sozinho em Documentos › HN Estúdio › Projectos. Para trabalhar numa peça do Hub, escolhe-a na
          fila do Início: o Corte abre o projecto dela (ou começa um, ligado à peça).
        </p>
        {props.erro && <p className="corte-erro">{props.erro}</p>}
      </section>
    </div>
  );
}

function textoGravacao(estado: EstadoGravacao, agora: number): string {
  switch (estado.tipo) {
    case "a_gravar": return "A gravar…";
    case "por_gravar": return "Por gravar";
    case "erro": return "Não gravou";
    case "gravado": {
      const s = Math.max(0, Math.round((agora - estado.em.getTime()) / 1000));
      return s < 60 ? `Guardado há ${s} s` : `Guardado há ${Math.round(s / 60)} min`;
    }
  }
}

function Cabecalho(props: {
  projecto: Projecto;
  estado: EstadoGravacao;
  caminho: string;
  alterar: (f: (p: Projecto) => Projecto) => void;
  reabrir?: () => void;
  avisoDestino?: string | null;
  mudouDestino?: () => void;
}) {
  const { projecto: p, estado } = props;
  const [agora, setAgora] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const d = p.destino;
  return (
    <section className="cartao corte-cabecalho">
      <div className="corte-pilha-curta">
        <input
          className="corte-titulo"
          value={p.peca.titulo}
          onChange={(e) => {
            const titulo = e.target.value;
            props.alterar((x) => ({ ...x, peca: { ...x.peca, titulo } }));
          }}
          aria-label="Título da peça"
        />
        <div className="mut corte-linha">
          <select
              aria-label="Destino do vídeo"
              value={DESTINOS_ESCOLHIVEIS.some((x) => x.id === d.codigo) ? d.codigo : ""}
              onChange={(e) => {
                const { destino } = destinoDoProjecto(e.target.value);
                props.alterar((x) => ({ ...x, destino }));
                props.mudouDestino?.();
              }}
            >
              {!DESTINOS_ESCOLHIVEIS.some((x) => x.id === d.codigo) && <option value="">{d.nome}</option>}
              {DESTINOS_ESCOLHIVEIS.map((x) => (
                <option key={x.id} value={x.id}>{x.nome}</option>
              ))}
          </select>
          <span>
            {d.largura}×{d.altura} · {d.codec_video.toUpperCase()} · {String(d.volume_lufs).replace("-", "−")} LUFS
          </span>
        </div>
        {props.avisoDestino && <p className="corte-aviso">{props.avisoDestino}</p>}
      </div>
      <div className="corte-estado" title={estado.tipo === "erro" ? estado.mensagem : props.caminho}>
        <span className={"ponto" + (estado.tipo === "gravado" ? " ok" : estado.tipo === "erro" ? " erro" : "")} />
        {textoGravacao(estado, agora)}
      </div>
      <EstadoDoProjectoNoHub caminho={props.caminho} />
      {estado.tipo === "erro" && (
        <p className="corte-erro corte-largo">
          {estado.mensagem}
          {estado.mensagem.includes("mais recente") && props.reabrir && (
            <> <Botao onClick={props.reabrir}>Reabrir o do disco</Botao></>
          )}
        </p>
      )}
    </section>
  );
}

function Brutos(props: { projecto: Projecto; caminho: string; alterar: (f: (p: Projecto) => Projecto) => void }) {
  const { projecto, alterar } = props;
  const [aImportar, setAImportar] = useState(0);
  const [erros, setErros] = useState<{ caminho: string; erro: string }[]>([]);
  const [avisos, setAvisos] = useState<{ caminho: string; aviso: string }[]>([]);
  const [fontes, setFontes] = useState<Record<string, FonteDoBruto>>({}); // F2

  const caminhos = useMemo(() => projecto.brutos.map((b) => b.original.caminho), [projecto.brutos]);
  useEffect(() => {
    if (projecto.brutos.length === 0) return;
    let vivo = true;
    const ver = () =>
      void brutosFontes(projecto)
        .then((r) => vivo && setFontes(Object.fromEntries(r.map((f) => [f.bruto_id, f]))))
        .catch(() => undefined);
    ver();
    // Ligar ou desligar o disco faz-se fora do editor: ao voltar à janela, vê-se outra vez.
    window.addEventListener("focus", ver);
    return () => {
      vivo = false;
      window.removeEventListener("focus", ver);
    };
  }, [projecto.brutos, projecto.destino]); // eslint-disable-line react-hooks/exhaustive-deps

  const importar = async () => {
    const gancho = (await testeGanchos()).importar; // só nos testes automáticos
    // Vários vídeos separados por «|»: cada clique importa o próximo que ainda não está no projecto.
    const doGancho = gancho?.split("|").filter((c) => !caminhos.includes(c)).slice(0, 1);
    const escolha = doGancho ?? await open({ multiple: true, filters: [{ name: "Vídeo", extensions: EXTENSOES_VIDEO }] });
    if (!escolha) return;
    const lista = (Array.isArray(escolha) ? escolha : [escolha]).filter((c) => !caminhos.includes(c));
    if (lista.length === 0) return;
    setAImportar(lista.length);
    setErros([]);
    setAvisos([]);
    try {
      // Com o id da peça, a F2 avisa quando o QR da claquete é de outra peça (e não preenche a cena).
      const r = await brutosImportar(lista, projecto.peca.id_hub);
      setAvisos(r.flatMap((i) => (i.aviso ? [{ caminho: i.caminho, aviso: i.aviso }] : [])));
      const novos = r.flatMap((i) => (i.bruto ? [i.bruto] : []));
      setErros(r.flatMap((i) => (i.erro ? [{ caminho: i.caminho, erro: i.erro }] : [])));
      // Pelo ficheiro: se entretanto se saiu ou se trocou de peça, os brutos entram à mesma no projecto certo.
      if (novos.length) {
        await alterarProjecto(props.caminho, projecto.id, (p) => ({
          ...p,
          brutos: [...p.brutos, ...novos.filter((n) => !p.brutos.some((b) => b.id === n.id))],
        }));
      }
    } catch (e) {
      setErros([{ caminho: "", erro: String(e) }]);
    } finally {
      setAImportar(0);
    }
  };

  const mudarCurva = (id: string, curva: string) =>
    alterar((p) => ({
      ...p,
      brutos: p.brutos.map((b) =>
        b.id === id
          ? {
              ...b,
              media: {
                ...b.media,
                cor: {
                  curva: curva || null,
                  gamut: curva === "s-log3" ? "s-gamut3.cine" : curva === "rec709" ? "rec709" : null,
                  fonte: "manual",
                },
              },
            }
          : b,
      ),
    }));

  // Tirar do projecto um bruto importado por engano. Sai também das transcrições, sugestões e clips; as legendas
  // fazem-se de novo se ele estava na linha do tempo. O ficheiro original NUNCA se apaga (o editor só guarda o caminho).
  const tirar = async (b: Bruto) => {
    const naLinha = projecto.linha_do_tempo.faixas.some((f) => f.clips.some((c) => c.bruto_id === b.id));
    const emTeste = Boolean((await testeGanchos()).importar); // os testes não chegam à janela do Windows
    const ok = emTeste || await ask(
      `Tirar «${b.nome}» deste projecto?\n\nO ficheiro original fica onde está, não se apaga.` +
        (naLinha ? "\nSai também da linha do tempo, e as legendas terão de ser feitas de novo." : ""),
      { title: "Tirar bruto do projecto", kind: "warning", okLabel: "Tirar do projecto", cancelLabel: "Cancelar" },
    ).catch(() => window.confirm(`Tirar «${b.nome}» deste projecto? O ficheiro original não se apaga.`));
    if (!ok) return;
    alterar((p) => semBruto(p, b.id));
  };

  const emFalta = projecto.brutos.filter((b) => fontes[b.id]?.de === "nenhuma");
  const daCopia = projecto.brutos.filter((b) => fontes[b.id]?.de === "copia");
  const discos = [...new Set(emFalta.map((b) => b.original.disco).filter(Boolean))];

  return (
    <section className="cartao corte-pilha">
      <div className="corte-linha corte-entre">
        <div>
          <h2>Brutos</h2>
          <div className="mut">
            {projecto.brutos.length === 0
              ? "Ainda nenhum. Os originais ficam onde estão (disco externo); o editor só guarda o caminho."
              : `${projecto.brutos.length} importado${projecto.brutos.length === 1 ? "" : "s"}`}
          </div>
        </div>
        <Botao variante={projecto.brutos.length === 0 ? "principal" : "secundario"} onClick={importar} disabled={aImportar > 0}>
          {aImportar > 0 ? `A ler ${aImportar}…` : "Importar brutos"}
        </Botao>
      </div>

      {emFalta.length > 0 && (
        <p className="corte-aviso">
          {emFalta.length} bruto{emFalta.length === 1 ? "" : "s"} não está{emFalta.length === 1 ? "" : "ão"} acessível
          {emFalta.length === 1 ? "" : "is"}
          {discos.length > 0 ? ` — liga o disco ${discos.join(", ")}.` : " — o disco onde estavam não está ligado?"}
        </p>
      )}

      {daCopia.length > 0 && (
        <p className="corte-aviso" role="status">
          {daCopia.length === 1 ? "Um bruto está" : `${daCopia.length} brutos estão`} a usar a cópia comprimida, no visor e na
          exportação: {daCopia.some((b) => fontes[b.id].trocado)
            ? "no lugar do original está outro vídeo com o mesmo nome."
            : "o original não está acessível."}{" "}
          Quando ligares o disco{[...new Set(daCopia.map((b) => b.original.disco).filter(Boolean))].map((d) => ` ${d}`).join(",")}, o
          editor volta ao original sozinho.
          {daCopia.some((b) => fontes[b.id].curta) && " Para este destino, a cópia tem menos resolução do que devia."}
        </p>
      )}

      {projecto.brutos.length > 0 && (
        <ul className="corte-brutos">
          {projecto.brutos.map((b) => (
            <LinhaBruto key={b.id} b={b} emFalta={fontes[b.id]?.de === "nenhuma"} daCopia={fontes[b.id]?.de === "copia"} mudarCurva={mudarCurva} tirar={tirar} />
          ))}
        </ul>
      )}

      {avisos.length > 0 && (
        <div className="corte-aviso" role="status">
          {avisos.map((a, i) => (
            <div key={i}>
              <strong>{a.caminho.split(/[\\/]/).pop()}</strong>: {a.aviso}
            </div>
          ))}
        </div>
      )}

      {erros.length > 0 && (
        <div className="corte-erro">
          {erros.map((e, i) => (
            <div key={i}>
              <strong>{e.caminho.split(/[\\/]/).pop()}</strong>: {e.erro}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** O projecto sem o bruto `id`: sai dos brutos, das transcrições, das sugestões e dos clips. */
export function semBruto(p: Projecto, id: string): Projecto {
  const tinhaClips = p.linha_do_tempo.faixas.some((f) => f.clips.some((c) => c.bruto_id === id));
  return {
    ...p,
    brutos: p.brutos.filter((b) => b.id !== id),
    corte: {
      ...p.corte,
      transcricoes: p.corte.transcricoes.filter((t) => t.bruto_id !== id),
      sugestoes: p.corte.sugestoes.filter((s) => s.bruto_id !== id),
    },
    linha_do_tempo: {
      ...p.linha_do_tempo,
      faixas: p.linha_do_tempo.faixas.map((f) => ({ ...f, clips: f.clips.filter((c) => c.bruto_id !== id) })),
    },
    // As legendas são da linha do tempo decidida; sem os clips dele ficariam com frases que já não estão lá.
    legendas: tinhaClips ? { ...p.legendas, blocos: [] } : p.legendas,
  };
}

function LinhaBruto(props: {
  b: Bruto;
  emFalta: boolean;
  daCopia: boolean;
  mudarCurva: (id: string, curva: string) => void;
  tirar: (b: Bruto) => void;
}) {
  const { b } = props;
  const m = b.media;
  const detalhes = [
    m.largura && m.altura ? `${m.largura}×${m.altura}` : null,
    fps(b),
    m.bits ? `${m.bits} bits` : null,
    m.codec_video?.toUpperCase(),
    m.audio ? `som ${m.audio.canais === 1 ? "mono" : m.audio.canais === 2 ? "estéreo" : `${m.audio.canais} canais`}` : "sem som",
  ].filter(Boolean);
  const curva = m.cor.curva;
  const q = b.claquete;
  return (
    <li className={"corte-bruto" + (props.emFalta ? " em-falta" : "")}>
      <div className="corte-duracao mono">{duracao(m.duracao_ms)}</div>
      <div className="corte-pilha-curta corte-cresce">
        <div className="corte-nome">
          {b.nome}
          {q && (q.cena || q.take) && (
            <span className="mut"> · Cena {q.cena ?? "?"}{q.plano ? ` · plano ${q.plano}` : ""}{q.take ? ` · take ${q.take}` : ""} · QR</span>
          )}
        </div>
        <div className="mut">
          {detalhes.join(" · ")}
          {props.daCopia ? " · da cópia comprimida" : b.original.disco ? ` · disco ${b.original.disco}` : ""}
        </div>
      </div>
      <label className={"corte-chip" + (curva === "s-log3" ? " log" : curva ? "" : " aviso")} title={
        m.cor.fonte === "xml-sony" ? "Lido do XML da Sony ao lado do ficheiro"
          : m.cor.fonte === "xml-sony-embutido" ? "Lido do XML da Sony dentro do ficheiro"
          : m.cor.fonte === "ffprobe" ? "Lido das etiquetas do ficheiro"
          : m.cor.fonte === "manual" ? "Escolhido à mão" : "O ficheiro não diz: escolhe à mão"
      }>
        <select value={curva ?? ""} onChange={(e) => props.mudarCurva(b.id, e.target.value)} aria-label={`Curva de cor de ${b.nome}`}>
          <option value="">{nomeDaCurva(null)}</option>
          <option value="s-log3">S-Log3</option>
          <option value="rec709">Rec.709</option>
          <option value="hlg">HLG</option>
          {curva && !["s-log3", "rec709", "hlg"].includes(curva) && <option value={curva}>{nomeDaCurva(curva)}</option>}
        </select>
      </label>
      <Botao variante="fantasma" onClick={() => props.tirar(b)} aria-label={`Tirar ${b.nome} do projecto`} title="Tirar do projecto (o ficheiro original não se apaga)">
        Tirar
      </Botao>
    </li>
  );
}

function Ferramentas() {
  const [estado, setEstado] = useState<EstadoFerramentas | null>(null);
  useEffect(() => {
    ferramentasEstado().then(setEstado).catch(() => setEstado(null));
  }, []);
  if (!estado) return null;
  const linha = (nome: string, r: EstadoFerramentas["ffmpeg"]) =>
    "Ok" in r ? (
      <span className="corte-estado"><span className="ponto ok" />{nome} pronto <span className="mut">({r.Ok.split(" Copyright")[0]})</span></span>
    ) : (
      <span className="corte-estado"><span className="ponto erro" />{nome}: {r.Err}</span>
    );
  return (
    <div className="corte-linha corte-rodape">
      {linha("ffmpeg", estado.ffmpeg)}
      {linha("ffprobe", estado.ffprobe)}
    </div>
  );
}
