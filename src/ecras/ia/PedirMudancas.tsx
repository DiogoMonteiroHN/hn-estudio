// «Pedir mudanças»: o Davi escreve o que quer, a IA muda e responde. Cada pedido é um só passo do «Desfazer».
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent } from "react";
import { Botao } from "../base/componentes";
import { clipsDeVideo, duracaoDoClip } from "../corte/edicao";
import type { Clip, Projecto } from "../corte/projecto";
import type { Edicao } from "../corte/edicaoDoProjecto";
import type { NoMontar } from "../montar/contexto";
import { iaPedir, iaPedirCusto, iaTirarPlano, type Troca } from "./api";
import { comPedido, pedidoSimples } from "./decisoes";
import { useDisponivel } from "./disponivel";
import { dolares } from "./planos";
import { tirarODeCima } from "./tirarDeCima";
import "./ia.css";

interface Fala extends Troca {
  /** Nome do passo no «Desfazer»; `null` = não mudou nada. */
  passo: string | null;
  aFazer?: boolean;
}
// Fora do componente: um pedido demora uns segundos e a conversa fica ao mudar de peça.
const conversas = new Map<string, Fala[]>();
const VAZIA: Fala[] = [];
const ouvintes = new Set<() => void>();
function porConversa(id: string, f: (v: Fala[]) => Fala[]) {
  conversas.set(id, f(conversas.get(id) ?? VAZIA));
  ouvintes.forEach((x) => x());
}
const acabar = (id: string, resposta: string, passo: string | null) =>
  porConversa(id, (v) => v.map((x, i) => (i === v.length - 1 ? { pedido: x.pedido, resposta, passo } : x)));

const IDEIAS = ["Mais curto", "Tira este plano", "Mais luz", "Começa pelo resultado"];

async function pedir(projecto: Projecto, edicao: Edicao, clip: Clip | null, pedido: string) {
  const { id } = projecto;
  const antes = (conversas.get(id) ?? VAZIA).filter((x) => !x.aFazer);
  porConversa(id, (v) => [...v, { pedido, resposta: "", passo: null, aFazer: true }]);
  const nome = `Pedido: ${pedido.length > 40 ? `${pedido.slice(0, 40)}…` : pedido}`;
  try {
    const simples = pedidoSimples(pedido);
    if (simples === "desfazer") {
      const o = await edicao.andar("desfazer");
      return acabar(id, o ? `Desfiz: ${o}.` : "Não há nada para desfazer.", null);
    }
    // O que ele tem à frente é o de cima: tirar o clip levava a fala que está por baixo.
    if (simples === "tirar" && clip?.por_cima) {
      await tirarODeCima(edicao, clip.id, nome);
      return acabar(id, "Tirei o plano que estava por cima. Volta a ver-se quem fala, e o som não mudou.", nome);
    }
    const r = simples === "tirar" && clip ? await iaTirarPlano(projecto, clip, pedido) : await iaPedir(projecto, pedido, clip, antes);
    if (!r.projecto) return acabar(id, r.resposta, null);
    const novo = r.projecto;
    let serviu = false;
    const avisos = await edicao.mudarCorte(nome, (p) => {
      const q = comPedido(p, projecto, novo);
      serviu = q !== null;
      return q ?? p;
    });
    acabar(id, serviu ? [r.resposta, ...avisos].join(" ") : "Mudaste o vídeo enquanto eu pensava, por isso não mexi em nada. Pede outra vez.", serviu ? nome : null);
  } catch (e) {
    acabar(id, String(e), null);
  }
}

export function PedirMudancas({ projecto, edicao, clip }: NoMontar) {
  const { id } = projecto;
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
    void pedir(projecto, edicao, clip, pedido);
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
              {x.passo && i === falas.length - 1 && x.passo === ultimo && (
                <div className="corte-linha">
                  <Botao onClick={() => void edicao.andar("desfazer").then((o) => o && acabar(id, `${x.resposta} (Desfeito.)`, null))}>Desfazer</Botao>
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
              ? `Por agora só percebo «tira este plano» e «desfaz». ${semIa}`
              : custo !== null && `Cada pedido custa cerca de ${dolares(custo)}.`}
          </span>
          <Botao type="submit" variante="principal" disabled={!texto.trim() || aFazer}>Pedir</Botao>
        </div>
      </form>
    </section>
  );
}
