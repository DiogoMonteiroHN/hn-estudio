// A lista das camadas, a de cima primeiro. Arrasta-se com o ponteiro (o arrastar do navegador não anda enquanto a janela
// aceita ficheiros largados), e os botões fazem o mesmo para quem usa o teclado.
import { useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import type { Chave } from "../../lingua/textos";
import { logosDesenhaveis, type MarcaDoHub } from "../capa/marca";
import { BotaoIc } from "./campos";
import { AJUSTES, FILTROS, passosDoAjuste, passosDoFiltro } from "./ferramentas";
import { encontrar } from "./geometria";
import { Ic } from "./icones";
import type { Camada, Documento } from "./tipos";
import { fazer } from "./trabalho";

type Sitio = { id: number; onde: "above" | "below" | "into" };

/** A camada ao lado, no mesmo grupo. `sentido` −1 é para cima. */
export function vizinha(camadas: Camada[], id: number, sentido: -1 | 1): Camada | null {
  const i = camadas.findIndex((c) => c.id === id);
  if (i >= 0) return camadas[i + sentido] ?? null;
  for (const c of camadas) if (c.filhas && encontrar(c.filhas, id)) return vizinha(c.filhas, id, sentido);
  return null;
}

export function Camadas({ doc, marca, cor, porImagem, porLogotipo }: {
  doc: Documento; marca: MarcaDoHub | null; cor: string; porImagem: () => void; porLogotipo: (id: string, formato: string, nome: string) => void;
}) {
  const { t } = useLingua();
  const [menu, setMenu] = useState(false);
  const [alvo, setAlvo] = useState<Sitio | null>(null);
  const pega = useRef<{ id: number; y: number; mexeu: boolean } | null>(null);
  const alvoAgora = useRef<Sitio | null>(null);
  const activa = encontrar(doc.camadas, doc.activa);
  const logos = marca ? logosDesenhaveis(marca) : [];
  const andar = (s: -1 | 1) => {
    const v = activa && vizinha(doc.camadas, activa.id, s);
    if (v) void fazer({ id: "layer.moveTo", params: { layer: activa.id, target: v.id, position: s < 0 ? "above" : "below" } });
  };
  const item = (nome: string, f: () => void, chave = nome) => <button key={chave} type="button" role="menuitem" onClick={() => { setMenu(false); f(); }}>{nome}</button>;

  function porCima(e: React.PointerEvent) {
    const p = pega.current;
    if (!p || (!p.mexeu && Math.abs(e.clientY - p.y) < 6)) return;
    p.mexeu = true;
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-camada]");
    const id = Number(el?.dataset.camada);
    let novo: Sitio | null = null;
    if (el && id !== p.id && !encontrar(encontrar(doc.camadas, p.id)?.filhas ?? [], id)) {
      const r = el.getBoundingClientRect();
      const y = (e.clientY - r.top) / r.height;
      novo = { id, onde: el.dataset.grupo && y > 0.3 && y < 0.7 ? "into" : y < 0.5 ? "above" : "below" };
    }
    alvoAgora.current = novo;
    setAlvo(novo);
  }
  function largar() {
    const [p, a] = [pega.current, alvoAgora.current];
    pega.current = alvoAgora.current = null;
    setAlvo(null);
    if (p?.mexeu && a) void fazer({ id: "layer.moveTo", params: { layer: p.id, target: a.id, position: a.onde } });
  }

  const linha = (c: Camada, nivel: number): JSX.Element => (
    <li key={c.id} role="none">
      <div
        role="option" aria-selected={doc.seleccionadas.includes(c.id)} tabIndex={0} data-camada={c.id} data-grupo={c.filhas ? 1 : undefined}
        className={`foto-camada ${c.visivel ? "" : "escondida"} ${alvo?.id === c.id ? `largar-${alvo.onde}` : ""}`}
        style={{ paddingLeft: 6 + nivel * 16 + (c.recortada ? 14 : 0) }}
        onPointerDown={(e) => {
          if (e.button !== 0 || (e.target as Element).closest("button")) return;
          pega.current = { id: c.id, y: e.clientY, mexeu: false };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={porCima}
        onPointerUp={(e) => {
          const clique = pega.current && !pega.current.mexeu;
          largar();
          if (clique) void fazer({ id: "layer.select", params: { layer: c.id, mode: e.ctrlKey || e.metaKey ? "toggle" : e.shiftKey ? "range" : "replace" } });
        }}
        onPointerCancel={() => { pega.current = alvoAgora.current = null; setAlvo(null); }}
        onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && void fazer({ id: "layer.select", params: { layer: c.id } })}
      >
        <BotaoIc n={c.visivel ? "olho" : "olho_fechado"} nome={t(c.visivel ? "f.esconder" : "f.mostrar", { nome: c.nome })} onClick={() => void fazer({ id: "layer.setProps", params: { layer: c.id, visible: !c.visivel } })} />
        <span className="foto-camada-tipo" style={c.cor ? { background: c.cor } : undefined} title={t(`f.tipo.${c.tipo}`)}>{!c.cor && <Ic n={c.tipo} tamanho={16} />}</span>
        <span className="foto-camada-nome">{c.nome}</span>
        {c.mascara !== null && <span className={`foto-camada-mascara ${doc.alvoMascara && c.id === doc.activa ? "alvo" : ""}`} title={t("f.mascara")}><Ic n="mascara" tamanho={14} /></span>}
        {c.trancada && <Ic n="cadeado" tamanho={14} />}
      </div>
      {c.filhas && c.filhas.length > 0 && <ul role="group">{c.filhas.map((f) => linha(f, nivel + 1))}</ul>}
    </li>
  );

  return (
    <section className="foto-cartao foto-camadas" aria-label={t("f.camadas")}>
      <header>
        <h2>{t("f.camadas")}</h2>
        <button type="button" className="botao botao-secundario foto-mais" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><Ic n="mais" tamanho={16} />{t("f.acrescentar")}</button>
        {menu && (
          <>
            <div className="foto-fora" onPointerDown={() => setMenu(false)} />
            <div className="foto-menu" role="menu" onKeyDown={(e) => e.key === "Escape" && setMenu(false)}>
              {item(t("f.mais.imagem"), porImagem)}
              {item(t("f.mais.camada"), () => void fazer({ id: "layer.new.layer", params: { name: t("f.tipo.pixeis") } }))}
              {item(t("f.mais.cor"), () => void fazer({ id: "layer.newFillLayer.solidColor", params: { color: cor } }, { id: "layer.setProps", params: { name: t("f.tipo.cor") } }))}
              {item(t("f.mais.grupo"), () => void fazer({ id: "layer.new.group", params: { name: t("f.tipo.grupo") } }))}
              <hr />
              {AJUSTES.map((a) => item(t(a.nome), () => void fazer(...passosDoAjuste(a.tipo)), a.tipo))}
              {FILTROS.map((f) => item(t(f.nome), () => void fazer(...passosDoFiltro(f.comando)), f.comando))}
              {logos.length > 0 && <hr />}
              {logos.map((l) => item(t("f.mais.logotipo", { nome: l.nome }), () => porLogotipo(l.id, l.formato, l.nome), l.id))}
            </div>
          </>
        )}
      </header>
      <ul className="foto-lista" role="listbox" aria-multiselectable="true" aria-label={t("f.camadas")}>{doc.camadas.map((c) => linha(c, 0))}</ul>
      <footer>
        <BotaoIc n="subir" nome={t("f.subir")} disabled={!activa || !vizinha(doc.camadas, activa.id, -1)} onClick={() => andar(-1)} />
        <BotaoIc n="descer" nome={t("f.descer")} disabled={!activa || !vizinha(doc.camadas, activa.id, 1)} onClick={() => andar(1)} />
        <BotaoIc n="grupo" nome={t(activa?.tipo === "grupo" ? "f.desagrupar" : "f.agrupar")} disabled={!activa} onClick={() => void (activa?.tipo === "grupo" ? fazer({ id: "layer.ungroupLayers", params: { layer: activa.id } }) : fazer({ id: "layer.groupLayers", params: { name: t("f.tipo.grupo") } }))} />
        <BotaoIc n="duplicar" nome={t("f.duplicar")} disabled={!activa} onClick={() => activa && void duplicar(activa, t)} />
        <BotaoIc n="lixo" nome={t("f.apagar")} disabled={!activa} onClick={() => void fazer({ id: "layer.delete" })} />
      </footer>
    </section>
  );
}

export const duplicar = (c: Camada, t: (chave: Chave, v?: Record<string, string>) => string) => fazer({ id: "layer.duplicate", params: { layer: c.id, name: t("f.copia_de", { nome: c.nome }) } });
