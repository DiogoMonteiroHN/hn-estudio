// A barra das ferramentas: um botão por grupo, com a última que se usou dele. O resto do grupo abre-se com o botão direito,
// com um toque demorado ou na seta do canto.
import { useEffect, useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import { GRUPOS, type FerramentaDoMotor } from "./ferramentas.gerado";
import { escolherFerramenta, useVetor } from "./trabalho";

/** As que não estão no ecrã, e porquê: ver docs/funcoes.md. */
export const FORA = new Set<string>([]);
export const NO_ECRA = GRUPOS.map((g) => g.filter((f) => !FORA.has(f.id))).filter((g) => g.length);
export const ferramenta = (id: string) => NO_ECRA.flat().find((f) => f.id === id);
/** «Shift+M» como o motor a escreve. */
export const porAtalho = (k: string) => NO_ECRA.flat().find((f) => f.atalho?.toUpperCase() === k.toUpperCase());

// Os ícones vêm do guião que os gera a partir do motor, na revisão fixa, e que recusa scripts e ligações.
export const Icone = ({ f, tamanho = 20 }: { f: FerramentaDoMotor; tamanho?: number }) => <svg viewBox="0 0 24 24" width={tamanho} height={tamanho} aria-hidden="true" dangerouslySetInnerHTML={{ __html: f.icone }} />;

export function Ferramentas() {
  const { t, lingua } = useLingua();
  const { ferramenta: activa } = useVetor();
  const [ultima, setUltima] = useState<Record<number, string>>({});
  const [aberto, setAberto] = useState<{ i: number; x: number; y: number } | null>(null);
  const relogio = useRef<ReturnType<typeof setTimeout> | null>(null);
  const demorou = useRef(false);
  const daActiva = NO_ECRA.findIndex((g) => g.some((f) => f.id === activa));
  useEffect(() => {
    if (daActiva >= 0) setUltima((u) => ({ ...u, [daActiva]: activa }));
  }, [activa, daActiva]);
  const nome = (f: FerramentaDoMotor) => f.nome[lingua] + (f.atalho ? ` (${f.atalho})` : "");
  const abrir = (i: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setAberto({ i, x: r.right + 4, y: Math.min(r.top, window.innerHeight - 40 * NO_ECRA[i].length - 16) });
  };
  const largar = () => {
    if (relogio.current) clearTimeout(relogio.current);
  };
  const escolher = (id: string) => {
    setAberto(null);
    void escolherFerramenta(id);
  };
  return (
    <div className="vetor-ferramentas" role="toolbar" aria-orientation="vertical" aria-label={t("f.ferramentas")}>
      {NO_ECRA.map((g, i) => {
        const f = g.find((x) => x.id === (i === daActiva ? activa : ultima[i])) ?? g[0];
        return (
          <div key={g[0].id} className="vetor-grupo">
            <button
              type="button" className="foto-ic" data-ferramenta={f.id} title={nome(f)} aria-label={nome(f)} aria-pressed={i === daActiva}
              onClick={() => (demorou.current ? (demorou.current = false) : escolher(f.id))}
              onContextMenu={(e) => { e.preventDefault(); if (g.length > 1) abrir(i, e.currentTarget); }}
              onPointerDown={(e) => {
                const el = e.currentTarget;
                demorou.current = false;
                if (g.length > 1 && e.button === 0) relogio.current = setTimeout(() => { demorou.current = true; abrir(i, el); }, 400);
              }}
              onPointerUp={largar} onPointerLeave={largar}
            >
              <Icone f={f} />
            </button>
            {g.length > 1 && <button type="button" className="vetor-seta" tabIndex={-1} title={t("vt.g.todas")} aria-label={`${t("vt.g.todas")}: ${f.nome[lingua]}`} onClick={(e) => abrir(i, e.currentTarget.parentElement!)} />}
          </div>
        );
      })}
      {aberto && (
        <>
          <div className="foto-fora" onPointerDown={() => setAberto(null)} />
          <div className="foto-menu vetor-menu" role="menu" style={{ left: aberto.x, top: Math.max(8, aberto.y) }} onKeyDown={(e) => e.key === "Escape" && setAberto(null)}>
            {NO_ECRA[aberto.i].map((f) => (
              <button key={f.id} type="button" role="menuitemradio" aria-checked={f.id === activa} data-ferramenta={f.id} onClick={() => escolher(f.id)}>
                <Icone f={f} tamanho={18} /><span className="cresce">{f.nome[lingua]}</span>{f.atalho && <kbd>{f.atalho}</kbd>}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
