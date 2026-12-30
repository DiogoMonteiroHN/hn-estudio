// A barra das ferramentas: um botão por grupo, com a última que se usou dele. O resto do grupo abre-se com o botão direito,
// com um toque demorado ou na seta do canto.
import { useEffect, useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import { deAtalho } from "../vetor/atalhos";
import type { FerramentaDoMotor } from "../vetor/ferramentas.gerado";
import { Icone } from "../vetor/Ferramentas";
import { GRUPOS } from "./ferramentas.gerado";
import { escolherFerramenta, usePagina } from "./trabalho";

export const ferramenta = (id: string) => GRUPOS.flat().find((f) => f.id === id);
export const porAtalho = (leituras: string[]) => deAtalho(leituras, GRUPOS.flat(), (f) => f.atalho);

export function Ferramentas() {
  const { t, lingua } = useLingua();
  const { ferramenta: activa } = usePagina();
  const [ultima, setUltima] = useState<Record<number, string>>({});
  const [aberto, setAberto] = useState<{ i: number; x: number; y: number } | null>(null);
  const relogio = useRef<ReturnType<typeof setTimeout> | null>(null);
  const demorou = useRef(false);
  const daActiva = GRUPOS.findIndex((g) => g.some((f) => f.id === activa));
  useEffect(() => {
    if (daActiva >= 0) setUltima((u) => ({ ...u, [daActiva]: activa }));
  }, [activa, daActiva]);
  const nome = (f: FerramentaDoMotor) => f.nome[lingua] + (f.atalho ? ` (${f.atalho})` : "");
  const abrir = (i: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setAberto({ i, x: r.right + 4, y: Math.min(r.top, window.innerHeight - 40 * GRUPOS[i].length - 16) });
  };
  const lista = useRef<HTMLDivElement>(null);
  const deOnde = useRef<HTMLElement | null>(null);
  // A lista recebe o teclado ao abrir, e devolve-o ao botão quando se fecha sem escolher.
  useEffect(() => {
    if (!aberto) return;
    deOnde.current = document.activeElement as HTMLElement | null;
    (lista.current?.querySelector<HTMLElement>("[aria-checked=true]") ?? lista.current?.querySelector("button"))?.focus();
  }, [aberto]);
  const naLista = (e: React.KeyboardEvent) => {
    const v = [...(lista.current?.querySelectorAll("button") ?? [])];
    const i = v.indexOf(document.activeElement as HTMLButtonElement);
    const para = { ArrowDown: (i + 1) % v.length, ArrowUp: (i - 1 + v.length) % v.length, Home: 0, End: v.length - 1 }[e.key];
    if (para !== undefined) v[para].focus();
    else if (e.key === "Escape" || e.key === "ArrowLeft" || e.key === "Tab") { setAberto(null); deOnde.current?.focus(); }
    else return;
    e.preventDefault();
    e.stopPropagation();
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
      {GRUPOS.map((g, i) => {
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
              aria-haspopup={g.length > 1 ? "menu" : undefined}
              onKeyDown={(e) => { if (e.key === "ArrowRight" && g.length > 1) { e.preventDefault(); e.stopPropagation(); abrir(i, e.currentTarget); } }}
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
          <div className="foto-menu vetor-menu" role="menu" style={{ left: aberto.x, top: Math.max(8, aberto.y) }} onKeyDown={naLista} ref={lista}>
            {GRUPOS[aberto.i].map((f) => (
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
