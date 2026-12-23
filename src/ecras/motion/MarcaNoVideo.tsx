// A marca pequena, do princípio ao fim do vídeo: o cartão no separador Texto e quem a desenha, que está sempre montado.
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { Interruptor } from "../base/componentes";
import { logosSemFundo } from "../capa/marca";
import { alterarProjecto, type MarcaPequena, type Projecto } from "../corte/projecto";
import { assinatura, estadoDaEntrega } from "../entregar/entrega";
import { fichaDe } from "../ia/fichas";
import type { NoMontar } from "../montar/contexto";
import { deveEstarLigada, mudarMarca, SEM_MARCA_PEQUENA } from "./marcaPequena";
import { desenharEGuardar, porDesenhar, useDaMarca, type DaMarca } from "./Motion";
import "./motion.css";

/** O que não se conseguiu fazer, por projecto: não se repete sem que alguma coisa mude. */
const erros = new Map<string, { chave: string; texto: string }>();
const ouvintes = new Set<() => void>();
const ouvir = (f: () => void) => {
  ouvintes.add(f);
  return () => void ouvintes.delete(f);
};
function mudarErro(id: string, e: { chave: string; texto: string } | null) {
  if (e) erros.set(id, e);
  else if (!erros.delete(id)) return;
  ouvintes.forEach((f) => f());
}

const objectivoPede = (p: Projecto) => fichaDe(p.objectivo.codigo).marca_fixa ?? false;
/** O que decide se o que se desenhou ainda serve. */
const estadoDela = (p: Projecto) => JSON.stringify([p.motion.marca?.por, p.motion.marca?.ligado, p.motion.marca?.logo_id]);

/** O que falta fazer-lhe: ligar, desligar ou desenhar. `null` = está como deve estar. */
function falta(p: Projecto, m: DaMarca): { ligar: boolean; desenho: string | null; chave: string } | null {
  const a = p.motion.marca;
  const ligar = deveEstarLigada(p, objectivoPede(p), m.estado.tipo === "lida");
  const desenho = ligar ? porDesenhar("marca", { ...SEM_MARCA_PEQUENA, ...a, ligado: true }, p, m) : null;
  if (!desenho && (ligar === (a?.ligado ?? false) || (ligar && !a?.imagem))) return null;
  // Um vídeo pronto não muda só por se abrir a peça.
  const { ultima } = estadoDaEntrega(p.id);
  if (ultima && ultima.assinatura === assinatura(p)) return null;
  return { ligar, desenho, chave: `${ligar} ${desenho} ${estadoDela(p)}` };
}

/** Faz o que falta. Devolve se a pôs no vídeo. Só se liga com a imagem já feita: por desenhar, não deixava exportar. */
export async function acertarMarca(p: Projecto, caminho: string, m: DaMarca): Promise<boolean> {
  const f = falta(p, m);
  if (!f) return false;
  const feito = f.desenho && (await desenharEGuardar("marca", { ...SEM_MARCA_PEQUENA, ...p.motion.marca, ligado: true }, p, m, caminho));
  const q = await alterarProjecto(caminho, p.id, (q) =>
    // Entretanto o Davi mexeu-lhe: faz-se outra vez a seguir, com o que ele quer.
    estadoDela(q) !== estadoDela(p) ? q : mudarMarca(q, { ligado: f.ligar, por: q.motion.marca?.por || "ia", ...(feito && { imagem: feito.imagem, desenho: f.desenho }) }));
  return f.ligar && !p.motion.marca?.ligado && (q?.motion.marca?.ligado ?? false);
}

export function DesenharMarca({ projecto, caminho }: NoMontar) {
  const m = useDaMarca(projecto);
  const chave = useMemo(() => falta(projecto, m)?.chave ?? null, [projecto, m]);
  const agora = useRef({ projecto, m });
  agora.current = { projecto, m };
  useEffect(() => {
    const { id } = agora.current.projecto;
    if (!chave || erros.get(id)?.chave === chave) return;
    const espera = setTimeout(() => {
      acertarMarca(agora.current.projecto, caminho, agora.current.m)
        .then(() => mudarErro(id, null))
        .catch((e) => mudarErro(id, { chave, texto: e instanceof Error ? e.message : String(e) }));
    }, 350);
    return () => clearTimeout(espera);
  }, [chave, caminho]);
  return null;
}

export function MarcaNoTexto({ projecto, alterar }: NoMontar) {
  const { estado } = useDaMarca(projecto);
  const erro = useSyncExternalStore(ouvir, () => erros.get(projecto.id) ?? null);
  const x = projecto.motion.marca;
  const ligada = x?.ligado ?? false;
  const mudar = (com: Partial<MarcaPequena>) => {
    mudarErro(projecto.id, null);
    alterar((p) => mudarMarca(p, { ...com, por: "davi" }));
  };
  const logos = estado.tipo === "lida" ? logosSemFundo(estado.marca) : [];
  const sozinha = objectivoPede(projecto) && x?.por !== "davi";
  return (
    <section className="cartao motion-elemento" aria-label="Marca pequena">
      <Interruptor ligado={ligada} onMudar={(ligado) => mudar({ ligado })} titulo="Marca pequena" detalhe="O logótipo em branco, em baixo à esquerda, durante o vídeo todo" />
      {ligada && sozinha && <p className="mut pequeno">Ligou-se sozinha por ser um vídeo de técnica.</p>}
      {estado.tipo === "sem_marca" && (ligada || sozinha) && (
        <p className="corte-aviso">{ligada ? "A peça não tem marca no Hub: sai «HIT NAILS» em letra." : "A peça não tem marca no Hub, por isso não se ligou sozinha."}</p>
      )}
      {estado.tipo === "indisponivel" && (ligada ? !x?.desenho : sozinha) && <p className="corte-aviso">A marca não se leu do Hub, e sem ela o logótipo não se desenha.</p>}
      {ligada && logos.length > 1 && (
        <label className="corte-campo">
          <span>Logo</span>
          <select className="motion-campo" value={x?.logo_id ?? ""} onChange={(e) => mudar({ logo_id: e.target.value || null, desenho: null })}>
            <option value="">O primeiro sem fundo</option>
            {logos.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
          </select>
        </label>
      )}
      {erro && <p className="corte-erro" role="alert">Não ficou pronto: {erro.texto}</p>}
    </section>
  );
}
