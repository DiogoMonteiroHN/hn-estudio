// A lista das camadas, a de cima primeiro. Arrasta-se com o ponteiro (o arrastar do navegador não anda enquanto a janela
// aceita ficheiros largados), e os botões fazem o mesmo para quem usa o teclado.
import { useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import type { Chave } from "../../lingua/textos";
import { logosDesenhaveis, type MarcaDoHub } from "../capa/marca";
import { BotaoIc } from "./campos";
import { DE_AJUSTE, DE_FILTRO, DE_PREENCHIMENTO, EFEITOS_DA_CAMADA, passosDa, type Accao } from "./accoes";
import { filtroDe, nomeDoFiltro } from "./ajustes";
import { efeitoDoTipo } from "./efeitos";
import { abrirAccao, abrirFiltro, regulavel, situacao } from "./janelas";
import { Miniatura } from "./Miniatura";
import { encontrar, vizinha } from "./geometria";
import { Ic } from "./icones";
import type { Camada, Documento, Passo } from "./tipos";
import { fazer } from "./trabalho";

type Sitio = { id: number; onde: "above" | "below" | "into" };

export function Camadas({ doc, marca, porImagem, porLogotipo }: {
  doc: Documento; marca: MarcaDoHub | null; porImagem: () => void; porLogotipo: (id: string, formato: string, nome: string) => void;
}) {
  const { t } = useLingua();
  const [menu, setMenu] = useState(false);
  const [alvo, setAlvo] = useState<Sitio | null>(null);
  /** `parte`: carregou-se na miniatura da imagem ou na da máscara, e é aí que se passa a pintar. */
  const pega = useRef<{ id: number; y: number; mexeu: boolean; parte: "mask" | "composite" | null } | null>(null);
  const alvoAgora = useRef<Sitio | null>(null);
  const activa = encontrar(doc.camadas, doc.activa);
  const logos = marca ? logosDesenhaveis(marca) : [];
  const andar = (s: -1 | 1) => {
    const v = activa && vizinha(doc.camadas, activa.id, s);
    if (v) void fazer({ id: "layer.moveTo", params: { layer: activa.id, target: v.id, position: s < 0 ? "above" : "below" } });
  };
  const item = (nome: string, f: () => void, chave = nome) => <button key={chave} type="button" role="menuitem" onClick={() => { setMenu(false); f(); }}>{nome}</button>;

  const nova = (a: Accao) => item(t(a.nome), () => void fazer(...passosDa(a, {}, situacao())), a.id);
  // Um desfazer pode mexer em qualquer camada: aí pedem-se todas as miniaturas outra vez. Num gesto normal, só a da escolhida.
  const voltas = useRef({ agora: 0, quantos: 0, n: 0 });
  const h = doc.historico;
  if (h.agora !== voltas.current.agora || h.nomes.length !== voltas.current.quantos) voltas.current = { agora: h.agora, quantos: h.nomes.length, n: voltas.current.n + (h.nomes.length <= voltas.current.quantos ? 1 : 0) };
  const versao = (c: Camada) => `${doc.abertura}|${voltas.current.n}|${doc.seleccionadas.includes(c.id) ? doc.revisao : ""}|${JSON.stringify([c.limites, c.cor, c.forma, c.texto, c.filtros])}`;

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

  /** Um efeito ou um filtro da camada: liga-se, regula-se outra vez e tira-se. */
  const extra = (chave: string, nome: string, visivel: boolean, ligar: Passo[], editar: (() => void) | null, tirar: Passo) => (
    <li key={chave} data-extra={chave} className={visivel ? "" : "escondida"}>
      <BotaoIc n={visivel ? "olho" : "olho_fechado"} nome={t("f.fx.ligar", { nome })} onClick={() => void fazer(...ligar)} />
      <button type="button" className="foto-extra-nome" disabled={!editar} title={editar ? t("f.fx.editar", { nome }) : undefined} onClick={() => editar?.()}>{nome}</button>
      <BotaoIc n="fechar" nome={`${t("f.apagar")}: ${nome}`} onClick={() => void fazer(tirar)} />
    </li>
  );

  const linha = (c: Camada, nivel: number): JSX.Element => (
    <li key={c.id} role="none">
      <div
        role="option" aria-selected={doc.seleccionadas.includes(c.id)} tabIndex={0} data-camada={c.id} data-grupo={c.filhas ? 1 : undefined}
        className={`foto-camada ${c.visivel ? "" : "escondida"} ${alvo?.id === c.id ? `largar-${alvo.onde}` : ""}`}
        style={{ paddingLeft: 6 + nivel * 16 + (c.recortada ? 14 : 0) }}
        onPointerDown={(e) => {
          if (e.button !== 0 || (e.target as Element).closest("button")) return;
          const em = e.target as Element;
          pega.current = { id: c.id, y: e.clientY, mexeu: false, parte: c.mascara === null || doc.mascaraRapida ? null : em.closest(".foto-camada-mascara") ? "mask" : em.closest(".foto-camada-tipo") ? "composite" : null };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={porCima}
        onPointerUp={(e) => {
          const clique = pega.current && !pega.current.mexeu;
          const parte = pega.current?.parte;
          largar();
          if (clique) void fazer({ id: "layer.select", params: { layer: c.id, mode: e.ctrlKey || e.metaKey ? "toggle" : e.shiftKey ? "range" : "replace" } }, ...(parte && !e.ctrlKey && !e.metaKey && !e.shiftKey ? [{ id: "channel.target", params: { channel: parte } }] : []));
        }}
        onPointerCancel={() => { pega.current = alvoAgora.current = null; setAlvo(null); }}
        onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && void fazer({ id: "layer.select", params: { layer: c.id } })}
      >
        <BotaoIc n={c.visivel ? "olho" : "olho_fechado"} nome={t(c.visivel ? "f.esconder" : "f.mostrar", { nome: c.nome || t("f.tipo.texto") })} onClick={() => void fazer({ id: "layer.setProps", params: { layer: c.id, visible: !c.visivel } })} />
        <span className="foto-camada-tipo" style={c.tipo === "cor" && c.cor ? { background: c.cor } : undefined} title={t(`f.tipo.${c.tipo}`)}>
          {["pixeis", "objecto", "forma"].includes(c.tipo) || c.preenchimento ? <Miniatura camada={c.id} versao={versao(c)} /> : !(c.tipo === "cor" && c.cor) && <Ic n={c.tipo} tamanho={16} />}
        </span>
        <span className="foto-camada-nome">{c.nome || t("f.tipo.texto")}</span>
        {c.mascara !== null && <span className={`foto-camada-mascara ${doc.alvoMascara && c.id === doc.activa ? "alvo" : ""}`} title={t("f.mascara")}><Miniatura camada={c.id} mascara versao={`${versao(c)}|${c.mascara}`} apagada={!c.mascara} /></span>}
        {c.trancada && <Ic n="cadeado" tamanho={14} />}
      </div>
      {(c.efeitos || !!c.filtros?.length) && (
        <ul className="foto-extras" style={{ paddingLeft: 30 + nivel * 16 }}>
          {c.filtros?.map((f, i) => {
            const nome = t(nomeDoFiltro(f.command));
            return extra(`f${i}`, nome, f.visible, [{ id: "layer.smartFilter.setVisible", params: { layer: c.id, index: i, visible: !f.visible } }], (filtroDe(f.command)?.campos.length || regulavel(f.command)) ? () => void fazer({ id: "layer.select", params: { layer: c.id } }).then(() => abrirFiltro(c.id, i, f.command, f.params)) : null, { id: "layer.smartFilter.delete", params: { layer: c.id, index: i } });
          }).reverse()}
          {c.efeitos?.lista.map((e, i) => {
            const [tipo, dados] = Object.entries(e)[0];
            const def = efeitoDoTipo(tipo);
            const visivel = ((dados.common as { enabled?: boolean } | undefined)?.enabled ?? (dados.enabled as boolean | undefined) ?? true) && c.efeitos!.ligados;
            return extra(`e${i}`, def ? t(def.nome) : tipo, visivel, [
              // Num PSD os efeitos podem vir desligados todos juntos: ligar um é ligar também esse interruptor.
              ...(c.efeitos!.ligados ? [] : [{ id: "layer.setEffectsVisible", params: { layer: c.id, visible: true } }]),
              { id: "layer.setEffectsVisible", params: { layer: c.id, index: i, visible: !visivel } },
            ], def ? () => void fazer({ id: "layer.select", params: { layer: c.id } }).then(() => abrirEfeitos(def.id)) : null, { id: "layer.layerStyle.clear", params: { layer: c.id, effect: i } });
          })}
        </ul>
      )}
      {c.filhas && c.filhas.length > 0 && <ul role="group">{c.filhas.map((f) => linha(f, nivel + 1))}</ul>}
    </li>
  );

  return (
    <section className="foto-camadas" aria-label={t("f.camadas")}>
      <header>
        <button type="button" className="botao botao-secundario foto-mais" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><Ic n="mais" tamanho={16} />{t("f.acrescentar")}</button>
        {menu && (
          <>
            <div className="foto-fora" onPointerDown={() => setMenu(false)} />
            <div className="foto-menu" role="menu" onKeyDown={(e) => e.key === "Escape" && setMenu(false)}>
              {item(t("f.mais.imagem"), porImagem)}
              {item(t("f.mais.camada"), () => void fazer({ id: "layer.new.layer", params: { name: t("f.tipo.pixeis") } }))}
              {item(t("f.mais.grupo"), () => void fazer({ id: "layer.new.group", params: { name: t("f.tipo.grupo") } }))}
              {DE_PREENCHIMENTO.map(nova)}
              <hr />
              {DE_AJUSTE.map(nova)}
              <hr />
              {DE_FILTRO.map(nova)}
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
        <BotaoIc n="efeitos" nome={t("f.ac.efeitos").replace("…", "")} disabled={!activa || !EFEITOS_DA_CAMADA.pode!(situacao())} onClick={() => abrirAccao(EFEITOS_DA_CAMADA)} />
        <BotaoIc n="grupo" nome={t(activa?.tipo === "grupo" ? "f.desagrupar" : "f.agrupar")} disabled={!activa} onClick={() => void (activa?.tipo === "grupo" ? fazer({ id: "layer.ungroupLayers", params: { layer: activa.id } }) : fazer({ id: "layer.groupLayers", params: { name: t("f.tipo.grupo") } }))} />
        <BotaoIc n="duplicar" nome={t("f.duplicar")} disabled={!activa} onClick={() => activa && void duplicar(activa, t)} />
        <BotaoIc n="lixo" nome={t("f.apagar")} disabled={!activa} onClick={() => void fazer({ id: "layer.delete" })} />
      </footer>
    </section>
  );
}

/** A janela dos efeitos, já no que se escolheu. */
function abrirEfeitos(qual: string) {
  const st = situacao();
  abrirAccao(EFEITOS_DA_CAMADA, { ...EFEITOS_DA_CAMADA.parte!(st), abrir: qual });
}

export const duplicar = (c: Camada, t: (chave: Chave, v?: Record<string, string>) => string) => fazer({ id: "layer.duplicate", params: { layer: c.id, name: t("f.copia_de", { nome: c.nome || t("f.tipo.texto") }) } });
