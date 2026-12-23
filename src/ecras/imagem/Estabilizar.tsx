// Imagem · Separador Plano: tirar o tremor de um plano filmado à mão. Um toque neste, ou em todos os que tremem.
import { Botao } from "../base/componentes";
import { clipsDeVideo } from "../corte/edicao";
import type { Clip } from "../corte/projecto";
import type { NoMontar } from "../montar/contexto";
import { cobreOPlano, medidaDe, nivelDe, NIVEIS, treme, type Nivel } from "./firme";
import { imagemDoClip } from "./doClip";
import { estabilizarPlano, estabilizarTodos, pararDeEstabilizar, useEstabilizar } from "./estabilizarPlanos";
import { planoVisto } from "./pecas";
import "./imagem.css";

export function Estabilizar(m: NoMontar) {
  return m.clip ? <DoPlano m={m} clip={m.clip} visto={planoVisto(m)!} /> : null;
}

function DoPlano({ m, clip, visto }: { m: NoMontar; clip: Clip; visto: Clip }) {
  const { projecto: p, caminho } = m;
  const t = useEstabilizar(p.id);
  const e = medidaDe(imagemDoClip(p, clip.id), visto);
  const nivel = nivelDe(e);
  const aMedir = t.clip_id !== null;
  const escolher = (n: Nivel | null) => void estabilizarPlano(p, caminho, clip, n);
  return (
    <section className="cartao im-cartao" aria-label="Estabilizar">
      <h2>Estabilizar</h2>
      <div className="im-visuais" role="group" aria-label="Estabilizar o plano">
        <button type="button" aria-pressed={!nivel} disabled={aMedir} onClick={() => nivel && escolher(null)}><b>Como foi filmado</b><span>Sem mexer</span></button>
        {NIVEIS.map((n) => (
          <button key={n.id} type="button" aria-pressed={nivel === n.id} disabled={aMedir} onClick={() => escolher(n.id)}><b>{n.nome}</b><span>{n.frase}</span></button>
        ))}
      </div>
      {t.total > 0 ? <p className="pequeno" role="status">A ver quais tremem: {t.feitos + 1} de {t.total}…</p>
        : t.clip_id === clip.id ? <p className="pequeno" role="status">A medir o tremor deste plano…</p>
        : t.clip_id ? <p className="pequeno" role="status">A medir o tremor de outro plano…</p>
        : null}
      {e && nivel && e.qualidade === "fraca" && <p className="corte-aviso">Neste plano mal se percebe o que é a câmara a mexer. Vê-o com atenção; se ficar estranho, volta a «Como foi filmado».</p>}
      {e && nivel && !cobreOPlano(e, visto) && <p className="corte-aviso">O plano cresceu e a parte nova ainda treme. Escolhe outra vez.</p>}
      {e && !nivel && e.qualidade === "boa" && !treme(e) && <p className="mut pequeno">Este plano quase não treme.</p>}
      <p className="mut pequeno">Para tirar o tremor, a imagem aproxima-se um pouco e perde um bocadinho das bordas. O que ficou desfocado por causa do tremor continua desfocado.</p>
      {clipsDeVideo(p).length > 1 && (
        <div className="corte-linha">
          {t.total > 0 ? <Botao disabled={t.aParar} onClick={() => pararDeEstabilizar(p.id)}>{t.aParar ? "A parar…" : "Parar"}</Botao>
            : <Botao disabled={aMedir} onClick={() => void estabilizarTodos(p, caminho, "davi").catch(() => undefined)}>Estabilizar todos os que tremem</Botao>}
        </div>
      )}
      {t.nota && (t.nota_de === null || t.nota_de === clip.id) && <p className={t.nota_de ? "corte-aviso" : "pequeno"} role="status">{t.nota}</p>}
    </section>
  );
}
