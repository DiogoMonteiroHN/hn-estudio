// «Pedir mudanças»: o Davi escreve o que quer, a IA muda e responde. Cada pedido é um só passo do «Desfazer».
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent } from "react";
import { Botao } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { clipsDeVideo, duracaoDoClip } from "../corte/edicao";
import { abrirEscolha } from "../corte/Musica";
import { duracaoDoLugar, naoSeTroca } from "../corte/noMesmoSitio";
import { comEstiloDasLegendas, type Projecto } from "../corte/projecto";
import type { NoMontar } from "../montar/contexto";
import { dizerPorqueFicaram } from "../ritmo/Batidas";
import { lerMusica } from "../ritmo/contar";
import { semMusicaNenhuma, type Lida } from "../ritmo/musicaNova";
import { musicaDe } from "../ritmo/ritmo";
import { taparEAcertar, trocarEAcertar } from "./acertarPlano";
import { iaAlternativas, iaPedir, iaPedirCusto, iaTirarPlano, type Troca } from "./api";
import { comPedido, pedidoSimples } from "./decisoes";
import { useDisponivel } from "./disponivel";
import { aPartirDe, quantoSeTapa } from "./OutroPlano";
import { comOutras, semAsMexidas, trechoPara, type Pronta } from "./outras";
import { dolares } from "./planos";
import { tirarODeCima } from "./tirarDeCima";
import { seOuveFalar } from "./voz";
import "./ia.css";

interface Fala extends Troca {
  /** Nome do passo no «Desfazer»; `null` = não mudou nada. */
  passo: string | null;
  aFazer?: boolean;
  /** Isto escolhe-se a olhar ou a ouvir: a resposta leva um botão que lá vai. */
  abre?: "capa" | "musica";
}
type Feito = Pick<Fala, "resposta" | "passo" | "abre">;
const so = (resposta: string, abre?: Fala["abre"]): Feito => ({ resposta, passo: null, abre });
// Fora do componente: um pedido demora uns segundos e a conversa fica ao mudar de peça.
const conversas = new Map<string, Fala[]>();
const VAZIA: Fala[] = [];
const ouvintes = new Set<() => void>();
function porConversa(id: string, f: (v: Fala[]) => Fala[]) {
  conversas.set(id, f(conversas.get(id) ?? VAZIA));
  ouvintes.forEach((x) => x());
}
const acabar = (id: string, feito: Feito) =>
  porConversa(id, (v) => v.map((x, i) => (i === v.length - 1 ? { pedido: x.pedido, ...feito } : x)));

const IDEIAS = ["Mais curto", "Tira este plano", "Outra música", "Começa pelo resultado"];
const MUDASTE = "Mudaste o vídeo enquanto eu pensava, por isso não mexi em nada. Pede outra vez.";
const dito = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\.$/, "");

type Onde = Pick<NoMontar, "projecto" | "caminho" | "edicao" | "clip">;

async function pedir(m: Onde, pedido: string) {
  const { id } = m.projecto;
  const antes = (conversas.get(id) ?? VAZIA).filter((x) => !x.aFazer);
  porConversa(id, (v) => [...v, { pedido, resposta: "", passo: null, aFazer: true }]);
  const nome = `Pedido: ${pedido.length > 40 ? `${pedido.slice(0, 40)}…` : pedido}`;
  try {
    acabar(id, (await semPerguntar(m, pedido, nome)) ?? (await comAIa(m, pedido, nome, antes)));
  } catch (e) {
    acabar(id, so(String(e)));
  }
}

/** O que é tão claro que se faz sem a IA; `null` = é preciso perguntar-lhe. */
async function semPerguntar({ projecto, edicao, clip }: Onde, pedido: string, nome: string): Promise<Feito | null> {
  switch (pedidoSimples(pedido)) {
    case "desfazer": {
      const o = await edicao.andar("desfazer");
      return so(o ? `Desfiz: ${o}.` : "Não há nada para desfazer.");
    }
    case "tirar": {
      if (!clip) return null;
      // O que ele tem à frente é o de cima: tirar o clip levava a fala que está por baixo.
      if (clip.por_cima) {
        await tirarODeCima(edicao, clip.id, nome);
        return { resposta: "Tirei o plano que estava por cima. Volta a ver-se quem fala, e o som não mudou.", passo: nome };
      }
      const r = await iaTirarPlano(projecto, clip, pedido);
      return porNoVideo({ projecto, edicao }, nome, { ...r, outras: [] });
    }
    case "sem_musica":
      if (!musicaDe(projecto)) return so("Este vídeo não tem música.");
      await edicao.encaixar(nome, false, semMusicaNenhuma);
      return { resposta: "Tirei a música.", passo: nome };
    case "outra_musica":
      return so("Ouve as músicas que tens e escolhe a que quiseres. Se souberes o nome, escreve-o aqui.", "musica");
    case "sem_legendas":
    case "com_legendas": {
      const ligadas = pedidoSimples(pedido) === "com_legendas";
      if ((projecto.legendas.estilo.ligadas ?? true) === ligadas) return so(ligadas ? "As legendas já estão no vídeo." : "O vídeo já está sem legendas.");
      await edicao.editar(nome, (p) => comEstiloDasLegendas(p, { ligadas }));
      return { resposta: ligadas ? "Voltei a pôr as legendas." : "Tirei as legendas. A fala continua igual.", passo: nome };
    }
    case "capa":
      return so("A capa escolhe-se no separador Capa, com o vídeo já exportado.", "capa");
    default:
      return null;
  }
}

async function comAIa(m: Onde, pedido: string, nome: string, antes: Fala[]): Promise<Feito> {
  const r = await iaPedir(m.projecto, pedido, m.clip, antes);
  const troca = r.outras.find((x) => x.que === "trocar_plano");
  if (troca) {
    const t = await trocar(m, troca);
    return { ...t, resposta: `${t.resposta} ${r.faltou}`.trim() };
  }
  const abre = r.outras.some((x) => x.que === "capa") ? "capa" : undefined;
  const outras = r.outras.filter((x) => x.que !== "capa");
  if (!r.projecto && outras.length === 0) return so(r.resposta, abre);
  // Lê-se antes: uma música que não abre não pode levar o resto do pedido.
  const nova = outras.find((x) => x.que === "musica");
  let lida: Lida | null = null;
  let falhou = "";
  if (nova?.caminho) {
    lida = await lerMusica(nova.caminho).catch((e) => {
      falhou = `Só a música é que não ficou: ${dito(e)}.`;
      return null;
    });
  }
  const ficam = falhou ? outras.filter((x) => x.que !== "musica" && x.que !== "volume_da_musica") : outras;
  if (!r.projecto && ficam.length === 0) return so(`Não mudei nada. ${falhou}`, "musica");
  const feito = await porNoVideo(m, nome, { projecto: r.projecto, outras: ficam, resposta: [r.resposta, falhou].join(" ").trim() }, lida);
  return { ...feito, abre: falhou ? "musica" : abre };
}

/** Tudo o que se pediu, num só passo do «Desfazer». O que entretanto se mudou à mão fica como está. */
async function porNoVideo({ projecto, edicao }: Pick<Onde, "projecto" | "edicao">, nome: string, r: { projecto: Projecto | null; outras: Pronta[]; resposta: string }, lida: Lida | null = null): Promise<Feito> {
  let mexidas: string[] = [];
  let sobrou = 0;
  const resto = (p: Projecto) => {
    const x = semAsMexidas(p, projecto, r.outras);
    mexidas = x.mexidas;
    sobrou = x.ficam.length;
    return comOutras(p, x.ficam, lida);
  };
  const porque = () => (mexidas.length > 0 ? [`Mudaste-o enquanto eu pensava, e ficou como o deixaste: ${mexidas.join(", ")}.`] : []);
  if (r.projecto) {
    const novo = r.projecto;
    let serviu = false;
    const avisos = await edicao.mudarCorte(nome, (p) => {
      const q = comPedido(p, projecto, novo);
      serviu = q !== null;
      return q ? resto(q) : p;
    });
    return serviu ? { resposta: [r.resposta, ...porque(), ...avisos].join(" "), passo: nome } : so(MUDASTE);
  }
  if (r.outras.length === 0) return so(r.resposta);
  if (r.outras.some((x) => x.que === "musica")) {
    const e = await edicao.encaixar(nome, false, resto);
    if (lida && !mexidas.includes("a música")) dizerPorqueFicaram(projecto.id, lida.musica.caminho, e.ficaram);
  } else await edicao.editar(nome, resto);
  if (sobrou === 0) return so(MUDASTE);
  return { resposta: [r.resposta, ...porque()].join(" "), passo: nome };
}

/** Outro plano no lugar de um, como no separador «Plano»: o resto do vídeo não mexe, e a voz de quem fala fica. */
async function trocar(m: Onde, { clip_id, entra }: Extract<Pronta, { que: "trocar_plano" }>): Promise<Feito> {
  const { projecto } = m;
  const clip = clipsDeVideo(projecto).find((c) => c.id === clip_id);
  if (!clip) return so(MUDASTE);
  const porque = naoSeTroca(projecto, clip);
  if (porque) return so(`Não mudei nada. ${porque}`);
  const tapa = seOuveFalar(projecto, clip) ? quantoSeTapa(projecto) : null;
  const { planos, falta } = await iaAlternativas(projecto, clip.id, tapa);
  const lugar = duracaoDoLugar(projecto, clip.id);
  const escolhido = entra
    ? trechoPara(planos, entra, tapa ? [Math.min(tapa[0], lugar), Math.min(tapa[1], lugar)] : [lugar, lugar])
    : planos.length > 0 ? { trecho: planos[0].trecho, viu: planos[0].descricao } : null;
  if (!escolhido) return so(`Não mudei nada. ${entra ? "Esse plano é curto de mais para este sítio." : falta}`);
  const { trecho, viu } = escolhido;
  const avisos = await (tapa ? taparEAcertar(m, clip.id, aPartirDe(projecto, clip), trecho, viu, projecto) : trocarEAcertar(m, clip.id, trecho, projecto)).catch((e) => `Não mudei nada: ${dito(e)}.`);
  if (typeof avisos === "string") return so(avisos);
  if (!avisos) return so(MUDASTE);
  const entrou = viu ? `Entrou: ${viu.replace(/\.$/, "")}.` : "";
  const passo = tapa ? "Pôr outra imagem por cima da voz" : "Trocar o plano";
  return { resposta: [tapa ? "Pus outra imagem por cima da voz." : "Troquei o plano.", entrou, "Para veres outros, abre «Editar», separador «Plano».", ...avisos].filter(Boolean).join(" "), passo };
}

export function PedirMudancas({ projecto, caminho, edicao, clip }: NoMontar) {
  const { id } = projecto;
  const nav = useNavegacao();
  const falas = useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => void ouvintes.delete(f);
    },
    () => conversas.get(id) ?? VAZIA,
  );
  const [texto, setTexto] = useState("");
  const semIa = useDisponivel()?.ia ?? null;
  const [custo, setCusto] = useState<number | null>(null);
  const fim = useRef<HTMLLIElement>(null);
  const actual = useRef(projecto);
  actual.current = projecto;
  const clips = clipsDeVideo(projecto);
  const ha = clips.length > 0;
  const aFazer = falas.some((x) => x.aFazer);
  const total = Math.round(clips.reduce((s, c) => s + duracaoDoClip(c), 0) / 1000);
  /** Só o último passo do histórico se desfaz daqui; os outros estão no «Desfazer» lá em cima. */
  const ultimo = edicao.historico.feitos[edicao.historico.feitos.length - 1]?.nome;

  useEffect(() => {
    if (!ha || aFazer) return;
    let vivo = true;
    void iaPedirCusto(actual.current).then((c) => vivo && setCusto(c)).catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [id, ha, aFazer]);
  useEffect(() => {
    void fim.current?.scrollIntoView({ block: "nearest" }); // nos navegadores novos devolve uma promessa
  }, [falas]);

  if (!ha) return <p className="mut pequeno">Quando houver um vídeo montado, escreves aqui o que queres mudar.</p>;

  const enviar = (t: string) => {
    const pedido = t.trim();
    if (!pedido || aFazer) return;
    setTexto("");
    void pedir({ projecto, caminho, edicao, clip }, pedido);
  };
  const tecla = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    e.stopPropagation(); // o visor anda com as setas e com o espaço
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      enviar(texto);
    }
  };

  return (
    <section className="ia-conversa" aria-label="Pedir mudanças à IA">
      <ul aria-live="polite">
        {falas.map((x, i) => (
          <li key={i} ref={i === falas.length - 1 ? fim : undefined}>
            <p className="ia-pedido">{x.pedido}</p>
            <div className="ia-resposta">
              <p>{x.aFazer ? "A pensar…" : x.resposta}</p>
              {x.abre && i === falas.length - 1 && (
                <div className="corte-linha">
                  {x.abre === "capa" ? (
                    <Botao onClick={() => nav.ir("montar/capa")}>Abrir a capa</Botao>
                  ) : (
                    <Botao onClick={() => { nav.mudarAEditar(true); abrirEscolha(); }}>Ver as músicas</Botao>
                  )}
                </div>
              )}
              {x.passo && i === falas.length - 1 && x.passo === ultimo && (
                <div className="corte-linha">
                  <Botao onClick={() => void edicao.andar("desfazer").then((o) => o && acabar(id, so(`${x.resposta} (Desfeito.)`)))}>Desfazer</Botao>
                  <span className="mut pequeno">O vídeo tem agora {total} s.</span>
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
      {falas.length === 0 && (
        <div className="corte-linha">
          {IDEIAS.map((x) => <Botao key={x} disabled={semIa !== null && !pedidoSimples(x)} onClick={() => enviar(x)}>{x}</Botao>)}
        </div>
      )}
      <form
        className="corte-pilha-curta"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          enviar(texto);
        }}
      >
        <textarea
          rows={2}
          value={texto}
          maxLength={1000}
          placeholder="Escreve o que queres mudar"
          aria-label="O que queres mudar"
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={tecla}
        />
        <div className="corte-linha corte-entre">
          <span className="mut pequeno">
            {semIa !== null
              ? `Por agora só percebo «tira este plano», «tira a música», «tira as legendas», «muda a capa» e «desfaz». ${semIa}`
              : custo !== null && `Cada pedido custa cerca de ${dolares(custo)}.`}
          </span>
          <Botao type="submit" variante="principal" disabled={!texto.trim() || aFazer}>Pedir</Botao>
        </div>
      </form>
    </section>
  );
}
