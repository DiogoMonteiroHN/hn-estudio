// F1 · Corrigir à mão o texto das legendas. Só muda o que se escreve: cada palavra mantém o tempo em que foi dita.
import { useState } from "react";
import { Botao } from "../base/componentes";
import { duracao, type VerificacaoLegendas } from "./api";
import { corrigirLegenda, type Origem, type TextoCorrigido } from "./edicao";
import type { Edicao } from "./edicaoDoProjecto";
import type { Projecto } from "./projecto";
import { cursorDoVisor, moverCursorDoVisor } from "./visorEventos";

/** Uma aula tem milhares de legendas: mostram-se por páginas, a começar na que se está a ver. */
const POR_PAGINA = 100;

export function EditarLegendas({ projecto, verif, edicao }: { projecto: Projecto; verif: VerificacaoLegendas; edicao: Edicao }) {
  // As que ficaram escritas tal como se ouviram («Era para se ouvir») não são correcções.
  const corrigidas = projecto.legendas.textos.filter((t) => t.texto !== t.ouvido);
  const reposta = (t: TextoCorrigido): TextoCorrigido => ({ ...t, texto: t.ouvido });
  const [pagina, setPagina] = useState<number | null>(null);
  const mudar = (nome: string, f: (t: TextoCorrigido[]) => TextoCorrigido[]) =>
    void edicao.editar(nome, (p) => ({ ...p, legendas: { ...p.legendas, textos: f(p.legendas.textos) } }));

  let k = 0;
  const linhas = verif.blocos.map((b) => {
    const origens = verif.origens.slice(k, (k += b.palavras.length));
    return { b, origens };
  });
  const paginas = Math.max(1, Math.ceil(linhas.length / POR_PAGINA));
  const actual = Math.min(pagina ?? 0, paginas - 1);
  const abrir = () => {
    const t = cursorDoVisor()?.t_ms ?? 0;
    setPagina(Math.floor(Math.max(0, linhas.filter((x) => x.b.inicio_ms <= t).length - 1) / POR_PAGINA));
  };
  /** Entre a primeira e a última palavra da legenda (também apanha as que se apagaram pelo meio). */
  const daLegenda = (o: Origem[]) => (t: TextoCorrigido) =>
    o.some((x) => x.bruto_id === t.bruto_id && x.inicio_ms === t.inicio_ms) ||
    (o.length > 0 && t.bruto_id === o[0].bruto_id && t.bruto_id === o[o.length - 1].bruto_id && t.inicio_ms > o[0].inicio_ms && t.inicio_ms < o[o.length - 1].inicio_ms);

  return (
    <details className="corte-textos" onToggle={(e) => (e.currentTarget.open ? abrir() : setPagina(null))}>
      <summary>
        Corrigir o texto{corrigidas.length > 0 ? ` · ${corrigidas.length} palavra${corrigidas.length === 1 ? "" : "s"} corrigida${corrigidas.length === 1 ? "" : "s"} por ti` : ""}
      </summary>
      <div className="corte-pilha">
        <div className="corte-linha corte-entre">
          <span className="mut">Enter guarda, Esc deixa como estava. Os tempos das palavras não mudam.</span>
          {corrigidas.length > 0 && <Botao variante="fantasma" onClick={() => mudar("Repor o texto das legendas", (t) => t.map(reposta))}>Repor tudo como foi ouvido</Botao>}
        </div>
        {paginas > 1 && (
          <div className="corte-linha corte-entre">
            <Botao disabled={actual === 0} onClick={() => setPagina(actual - 1)}>Antes</Botao>
            <span className="mut pequeno">{duracao(linhas[actual * POR_PAGINA].b.inicio_ms)} a {duracao(linhas[Math.min(linhas.length, (actual + 1) * POR_PAGINA) - 1].b.fim_ms)}</span>
            <Botao disabled={actual === paginas - 1} onClick={() => setPagina(actual + 1)}>Depois</Botao>
          </div>
        )}
        <ul>
          {linhas.slice(actual * POR_PAGINA, (actual + 1) * POR_PAGINA).map(({ b, origens }) => {
            const minhas = corrigidas.some(daLegenda(origens));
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
                {minhas && <Botao variante="fantasma" onClick={() => mudar("Repor legenda", (t) => t.map((x) => (daLegenda(origens)(x) ? reposta(x) : x)))}>Repor</Botao>}
              </li>
            );
          })}
        </ul>
      </div>
    </details>
  );
}
