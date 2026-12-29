// A barra das ferramentas: um botão por grupo, com a última que se usou dele. Os outros do grupo abrem-se ficando a carregar,
// com o botão direito, ou na setinha. Em baixo, as duas cores e a máscara rápida.
import { useEffect, useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import type { CorDaMarca } from "../capa/marca";
import { BARRA, CATALOGO, doGrupo, type Ferramenta } from "./catalogo";
import { BotaoIc, EscolherCor } from "./campos";
import { Ic } from "./icones";
import { escolherFerramenta, mudarMesa, trocarCores, useMesa } from "./mesa";
import type { Documento } from "./tipos";
import { fazer } from "./trabalho";

export function BarraDeLado({ doc, daMarca }: { doc: Documento; daMarca: CorDaMarca[] }) {
  const { t } = useLingua();
  const mesa = useMesa();
  const [aberto, setAberto] = useState<{ grupo: string; x: number; y: number } | null>(null);
  const [cor, setCor] = useState<"frente" | "fundo" | null>(null);
  const barra = useRef<HTMLDivElement>(null);
  const demora = useRef<ReturnType<typeof setTimeout>>();
  const segurou = useRef(false);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    menu.current?.querySelector<HTMLElement>("[aria-checked=true]")?.focus();
  }, [aberto]);
  const nomeCom = (f: Ferramenta) => t(CATALOGO[f].nome) + (CATALOGO[f].tecla ? ` (${CATALOGO[f].tecla!.toUpperCase()})` : "");
  const abrir = (grupo: string, el: Element) => {
    const { right: x, top: y } = el.getBoundingClientRect();
    setAberto({ grupo, x: x + 6, y: Math.min(y, window.innerHeight - doGrupo(grupo).length * 34 - 24) });
  };
  const mover = (e: React.KeyboardEvent) => {
    const itens = [...(menu.current?.querySelectorAll<HTMLElement>("button") ?? [])];
    const i = itens.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") { e.stopPropagation(); setAberto(null); }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); itens[(i + (e.key === "ArrowDown" ? 1 : itens.length - 1)) % itens.length]?.focus(); }
  };
  return (
    <>
      <div ref={barra} className="foto-ferramentas" role="toolbar" aria-orientation="vertical" aria-label={t("f.ferramentas")}>
        {BARRA.map((grupo, i) => {
          if (!grupo) return <hr key={i} />;
          const todas = doGrupo(grupo);
          const f = mesa.ultimas[grupo] ?? todas[0];
          const varias = todas.length > 1;
          return (
            <div key={grupo} className="foto-grupo" data-grupo={grupo}>
              <BotaoIc
                n={f} nome={nomeCom(f)} aria-pressed={CATALOGO[mesa.ferramenta].grupo === grupo} aria-haspopup={varias ? "menu" : undefined} data-ferramenta={f}
                onPointerDown={(e) => {
                  segurou.current = false;
                  const el = e.currentTarget;
                  if (varias && e.button === 0) demora.current = setTimeout(() => { segurou.current = true; abrir(grupo, el); }, 350);
                }}
                onPointerUp={() => clearTimeout(demora.current)}
                onPointerLeave={() => clearTimeout(demora.current)}
                onContextMenu={(e) => { e.preventDefault(); if (varias) abrir(grupo, e.currentTarget); }}
                onClick={() => { if (!segurou.current) escolherFerramenta(f); }}
                onKeyDown={(e) => { if (e.key === "ArrowRight" && varias) { e.preventDefault(); abrir(grupo, e.currentTarget); } }}
              />
              {varias && <button type="button" className="foto-setinha" tabIndex={-1} aria-label={`${t("f.mais_ferramentas")}: ${t(CATALOGO[f].nome)}`} title={t("f.mais_ferramentas")} onClick={(e) => abrir(grupo, e.currentTarget.parentElement!)} />}
            </div>
          );
        })}
        <hr />
        <div className="foto-duas-cores">
          <button type="button" className="fundo" style={{ background: mesa.fundo }} title={t("f.op.cor_do_fundo")} aria-label={t("f.op.cor_do_fundo")} onClick={() => setCor(cor === "fundo" ? null : "fundo")} />
          <button type="button" className="frente" style={{ background: mesa.frente }} title={t("f.op.cor_da_frente")} aria-label={t("f.op.cor_da_frente")} onClick={() => setCor(cor === "frente" ? null : "frente")} />
        </div>
        <div className="foto-das-cores">
          <button type="button" title={t("f.trocar_cores")} aria-label={t("f.trocar_cores")} onClick={trocarCores}><Ic n="trocar" tamanho={13} /></button>
          <button type="button" className="preto-branco" title={t("f.repor_cores")} aria-label={t("f.repor_cores")} onClick={() => mudarMesa({ frente: "#000000", fundo: "#FFFFFF" })}><i /><i /></button>
        </div>
        <BotaoIc n="mascara" nome={t("f.mascara_rapida")} aria-pressed={doc.mascaraRapida} onClick={() => void fazer({ id: "select.editInQuickMaskMode", params: { on: !doc.mascaraRapida } })} />
      </div>
      {aberto && (
        <>
          <div className="foto-fora" onPointerDown={() => setAberto(null)} />
          <div ref={menu} className="foto-menu foto-menu-ferramentas" role="menu" style={{ left: aberto.x, top: Math.max(8, aberto.y) }} onKeyDown={mover}>
            {doGrupo(aberto.grupo).map((f) => (
              <button key={f} type="button" role="menuitemradio" aria-checked={mesa.ferramenta === f} data-ferramenta={f} onClick={() => { setAberto(null); escolherFerramenta(f); }}>
                <Ic n={f} /><span className="cresce">{t(CATALOGO[f].nome)}</span><kbd>{CATALOGO[f].tecla?.toUpperCase()}</kbd>
              </button>
            ))}
          </div>
        </>
      )}
      {cor && (
        <>
          <div className="foto-fora" onPointerDown={() => setCor(null)} />
          <div className="foto-menu foto-menu-cor" role="dialog" style={{ left: (barra.current?.getBoundingClientRect().right ?? 48) + 6 }} aria-label={t(cor === "frente" ? "f.op.cor_da_frente" : "f.op.cor_do_fundo")} onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setCor(null))}>
            <EscolherCor nome={t(cor === "frente" ? "f.op.cor_da_frente" : "f.op.cor_do_fundo")} cor={mesa[cor]} daMarca={daMarca} onMudar={(c) => mudarMesa({ [cor]: c.toUpperCase() })} />
          </div>
        </>
      )}
    </>
  );
}
