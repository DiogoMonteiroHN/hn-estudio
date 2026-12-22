// F1 · Corrigir à mão o texto das legendas. Só muda o que se escreve: cada palavra mantém o tempo em que foi dita.
import { Botao } from "../base/componentes";
import { duracao, type VerificacaoLegendas } from "./api";
import { corrigirLegenda, type Origem, type TextoCorrigido } from "./edicao";
import type { Edicao } from "./edicaoDoProjecto";
import type { Projecto } from "./projecto";
import { moverCursorDoVisor } from "./visorEventos";

export function EditarLegendas({ projecto, verif, edicao }: { projecto: Projecto; verif: VerificacaoLegendas; edicao: Edicao }) {
  const { textos } = projecto.legendas;
  const mudar = (nome: string, f: (t: TextoCorrigido[]) => TextoCorrigido[]) =>
    void edicao.editar(nome, (p) => ({ ...p, legendas: { ...p.legendas, textos: f(p.legendas.textos) } }));

  let k = 0;
  const linhas = verif.blocos.map((b) => {
    const origens = verif.origens.slice(k, (k += b.palavras.length));
    return { b, origens };
  });
  /** Entre a primeira e a última palavra da legenda (também apanha as que se apagaram pelo meio). */
  const daLegenda = (o: Origem[]) => (t: TextoCorrigido) =>
    o.some((x) => x.bruto_id === t.bruto_id && x.inicio_ms === t.inicio_ms) ||
    (o.length > 0 && t.bruto_id === o[0].bruto_id && t.bruto_id === o[o.length - 1].bruto_id && t.inicio_ms > o[0].inicio_ms && t.inicio_ms < o[o.length - 1].inicio_ms);

  return (
    <details className="corte-textos">
      <summary>
        Corrigir o texto{textos.length > 0 ? ` · ${textos.length} palavra${textos.length === 1 ? "" : "s"} corrigida${textos.length === 1 ? "" : "s"} por ti` : ""}
      </summary>
      <div className="corte-pilha">
        <div className="corte-linha corte-entre">
          <span className="mut">Enter guarda, Esc deixa como estava. Os tempos das palavras não mudam.</span>
          {textos.length > 0 && <Botao variante="fantasma" onClick={() => mudar("Repor o texto das legendas", () => [])}>Repor tudo como foi ouvido</Botao>}
        </div>
        <ul>
          {linhas.map(({ b, origens }) => {
            const minhas = textos.some(daLegenda(origens));
            const guardar = (campo: HTMLInputElement) => {
              if (campo.value.trim().replace(/\s+/g, " ") === b.texto) return;
              mudar("Corrigir legenda", (t) => corrigirLegenda(t, origens, b.palavras.map((w) => w.texto), campo.value));
            };
            return (
              <li key={`${b.inicio_ms}-${b.texto}`} className="corte-linha">
                <button type="button" className="corte-tempo mono" title="Ver no visor" onClick={() => moverCursorDoVisor(b.inicio_ms)}>
                  {duracao(b.inicio_ms)}
                </button>
                <input
                  defaultValue={b.texto}
                  aria-label={`Legenda aos ${duracao(b.inicio_ms)}`}
                  spellCheck
                  lang="pt-PT"
                  onBlur={(e) => guardar(e.currentTarget)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") e.currentTarget.value = b.texto;
                    if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
                  }}
                />
                {minhas && <Botao variante="fantasma" onClick={() => mudar("Repor legenda", (t) => t.filter((x) => !daLegenda(origens)(x)))}>Repor</Botao>}
              </li>
            );
          })}
        </ul>
      </div>
    </details>
  );
}
