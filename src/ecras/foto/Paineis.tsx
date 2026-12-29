// Os outros painéis do lado direito: cores guardadas, canais, caminhos e histórico.
import { useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import type { Chave } from "../../lingua/textos";
import { Botao } from "../base/componentes";
import type { CorDaMarca } from "../capa/marca";
import { ACCOES, nomeLivre } from "./accoes";
import { AJUSTES } from "./ajustes";
import { BotaoIc } from "./campos";
import { EFEITOS } from "./efeitos";
import { TODOS_OS_FILTROS } from "./filtros";
import { escolherFerramenta, mesaAgora, mudarMesa, useMesa } from "./mesa";
import { motor } from "./motor";
import type { Documento } from "./tipos";
import { andarPara, fazer } from "./trabalho";

// ── Cores ──
const ONDE = "hn.foto.cores";
const lidas = (): string[] => {
  try {
    const x = JSON.parse(localStorage.getItem(ONDE) ?? "[]");
    return Array.isArray(x) ? x.filter((c) => /^#[0-9A-F]{6}$/.test(c)) : [];
  } catch {
    return [];
  }
};
export function Amostras({ daMarca, comMarca }: { daMarca: CorDaMarca[]; comMarca: boolean }) {
  const { t } = useLingua();
  const { frente } = useMesa();
  const [minhas, setMinhas] = useState(lidas);
  const guardar = (c: string[]) => {
    setMinhas(c);
    try { localStorage.setItem(ONDE, JSON.stringify(c)); } catch { /* sem sítio para guardar, ficam até fechar */ }
  };
  const botao = (hex: string, nome: string) => (
    <button
      key={hex + nome} type="button" title={nome} aria-label={nome} aria-pressed={frente === hex} style={{ background: hex }} data-cor={hex}
      onClick={(e) => mudarMesa(e.altKey ? { fundo: hex } : { frente: hex })}
    />
  );
  return (
    <section className="foto-painel foto-painel-campos" aria-label={t("f.pn.amostras")}>
      <b>{t("f.am.marca")}</b>
      <div className="foto-amostras">{daMarca.map((c) => botao(c.hex.toUpperCase(), c.nome))}</div>
      {!comMarca && <p className="mut pequeno sem-espaco">{t("f.am.sem_marca")}</p>}
      <b>{t("f.am.minhas")}</b>
      <div className="foto-amostras">{minhas.map((c) => botao(c, c))}</div>
      <div className="foto-linha"><Botao disabled={minhas.includes(frente)} onClick={() => guardar([...minhas, frente].slice(-60))}>{t("f.am.guardar")}</Botao><Botao disabled={!minhas.includes(frente)} onClick={() => guardar(minhas.filter((x) => x !== frente))}>{t("f.apagar")}</Botao></div>
      <p className="mut pequeno sem-espaco">{t("f.am.como")}</p>
    </section>
  );
}

// ── Canais ──
const NATIVOS: Record<string, Chave> = { red: "f.cn.vermelho", green: "f.cn.verde", blue: "f.cn.azul" };
export function Canais({ doc }: { doc: Documento }) {
  const { t } = useLingua();
  const c = doc.canais;
  if (!c) return null;
  const alfas = c.alpha.filter((x) => x.name !== "Quick Mask");
  const linha = (canal: string | number, nome: string, visivel: boolean, alvo: boolean, mais?: React.ReactNode) => (
    <li key={canal}>
      <div className="foto-camada" role="option" aria-selected={alvo} data-canal={canal} tabIndex={0} onClick={(e) => !(e.target as Element).closest("button") && void fazer({ id: "channel.target", params: { channel: canal } })} onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && void fazer({ id: "channel.target", params: { channel: canal } })}>
        <BotaoIc n={visivel ? "olho" : "olho_fechado"} nome={t(visivel ? "f.esconder" : "f.mostrar", { nome })} onClick={() => void fazer({ id: "channel.setVisible", params: { channel: canal, visible: !visivel } })} />
        <span className="foto-camada-nome">{nome}</span>{mais}
      </div>
    </li>
  );
  const alvo = JSON.stringify(c.target ?? "");
  return (
    <section className="foto-camadas" aria-label={t("f.pn.canais")}>
      <ul className="foto-lista" role="listbox" aria-label={t("f.pn.canais")}>
        {linha("composite", t("f.cn.tudo"), c.compositeVisible, /composite/i.test(alvo))}
        {c.colors.map((x) => { const id = x.name.toLowerCase(); return linha(id, NATIVOS[id] ? t(NATIVOS[id]) : x.name, x.visible, c.target?.kind !== "alpha" && !/composite/i.test(alvo) && new RegExp(`"${x.name}"`, "i").test(alvo)); })}
        {alfas.map((x) => linha(x.index, x.name, x.visible, c.target?.kind === "alpha" && c.target.index === x.index, (
          <>
            <BotaoIc n="sel_rect" nome={t("f.cn.carregar")} onClick={() => void fazer({ id: "select.loadSelection", params: { channel: x.index } })} />
            <BotaoIc n="lixo" nome={`${t("f.apagar")}: ${x.name}`} onClick={() => void fazer({ id: "channel.delete", params: { channel: x.index } })} />
          </>
        )))}
      </ul>
      {!alfas.length && <p className="mut pequeno sem-espaco">{t("f.cn.nenhum")}</p>}
      <footer><Botao disabled={!doc.seleccao} onClick={() => void fazer({ id: "select.saveSelection", params: { name: nomeLivre(alfas.map((x) => x.name), (i) => `${t("f.ac.re.seleccao")} ${i}`) } })}>{t("f.cn.guardar")}</Botao></footer>
    </section>
  );
}

// ── Caminhos ──
export function Caminhos({ doc }: { doc: Documento }) {
  const { t } = useLingua();
  const [qual, setQual] = useState<string | null>(null);
  const todos = [...(doc.caminhoDeTrabalho ? ["work"] : []), ...doc.caminhos];
  const escolhido = qual && todos.includes(qual) ? qual : todos[0];
  const activa = doc.camadas.length > 0;
  const passo = (chave: Chave, id: string, params: Record<string, unknown> = {}, disabled = false) => <Botao disabled={!escolhido || disabled} onClick={() => void fazer({ id, params: { name: escolhido, ...params } })}>{t(chave)}</Botao>;
  const { frente } = mesaAgora();
  return (
    <section className="foto-camadas" aria-label={t("f.pn.caminhos")}>
      <ul className="foto-lista" role="listbox" aria-label={t("f.pn.caminhos")}>
        {todos.map((n) => (
          <li key={n}><div className="foto-camada" role="option" aria-selected={n === escolhido} data-caminho={n} tabIndex={0} onClick={() => setQual(n)} onKeyDown={(e) => e.key === "Enter" && setQual(n)}>
            <span className="foto-camada-tipo"><svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7}><path d="M4 19C6 8 18 16 20 5M2 17h4v4H2zM18 3h4v4h-4z" /></svg></span>
            <span className="foto-camada-nome">{n === "work" ? t("f.cm.trabalho") : n}</span>
            <BotaoIc n="lixo" nome={`${t("f.apagar")}: ${n === "work" ? t("f.cm.trabalho") : n}`} onClick={(e) => { e.stopPropagation(); void fazer({ id: "path.delete", params: { name: n } }); }} />
          </div></li>
        ))}
      </ul>
      {!todos.length && <p className="mut pequeno sem-espaco">{t("f.cm.nenhum")}</p>}
      {todos.length > 0 && (
        <footer className="foto-linha foto-accoes-do-caminho">
          {passo("f.cam.seleccao", "path.toSelection")}
          {passo("f.cam.forma", "path.toShape", { fill: frente })}
          {passo("f.cm.encher", "path.fill", { color: frente }, !activa)}
          {passo("f.cm.tracar", "path.stroke", { tool: "brush", color: frente, size: Math.max(1, Number(mesaAgora().valores.pincel?.tamanho ?? 8)) }, !activa)}
          {escolhido === "work" ? passo("f.cm.guardar", "path.rename", { to: nomeLivre(doc.caminhos, (n) => t("f.cm.nome", { n })) })
            : <Botao onClick={() => void motorMostrar(escolhido)}>{t("f.cm.usar")}</Botao>}
        </footer>
      )}
    </section>
  );
}
/** Um caminho guardado volta a ser o que está em curso, para se ver e mexer; o guardado fica como está. */
async function motorMostrar(name: string) {
  const r = await motor.consultar<{ path: unknown }>("path.info", { name }).catch(() => null);
  if (!r) return;
  await fazer({ id: "path.set", params: { path: r.path } });
  escolherFerramenta("sel_caminho");
}

// ── Histórico ──
const DAS_FERRAMENTAS: [RegExp, Chave][] = [
  [/^layer\.(translate|move$)/, "f.hs.mover"], [/^layer\.moveTo/, "f.hs.ordem"], [/^layer\.(setAdjustment|setFilterLayer|smartFilter|fill|resetAdjustment)|^gradient\.fill/, "f.hs.ajustar"], [/^layer\.(select|pickAt)/, "f.hs.escolher"],
  [/^layer\.(layerStyle|setEffectsVisible)/, "f.hs.efeito"], [/^layer\.(layerMask|vectorMask)/, "f.mascara"], [/^layer\.(place|smartObjects)|^file\.place/, "f.hs.colocar"], [/^layer\.delete/, "f.apagar"], [/^layer\.duplicate|layerViaCopy/, "f.duplicar"], [/^layer\.new\.artboard|^layer\.artboard/, "f.fer.prancheta"], [/^layer\./, "f.hs.camada"],
  [/^edit\.(transform|puppet|perspectiveWarp)/, "f.tr.transformar"], [/^edit\.clear/, "f.apagar"], [/^image\.(crop|perspectiveCrop)/, "f.fer.recortar"], [/^select\.|^path\.toSelection/, "f.hs.seleccionar"], [/^(path|shape)\./, "f.hs.caminho"], [/^type\./, "f.fer.texto"],
  [/^view\.\w*[gG]uide/, "f.hs.guia"], [/^(count|note|image\.analysis|view\.colorSamplers)/, "f.hs.medir"], [/^channel\./, "f.hs.canal"], [/^filter\./, "f.hs.filtro"], [/^paint\.gradient/, "f.fer.gradiente"], [/^paint\.(bucket|fill)/, "f.fer.balde"], [/^paint\.eras/, "f.fer.borracha"], [/^paint\.(clone|pattern)/, "f.fer.clonar"], [/^paint\.(spot|heal|patch|contentAwareMove|remove|redEye)/, "f.fer.corrigir"], [/^paint\.pencil/, "f.fer.lapis"], [/^paint\./, "f.fer.pincel"],
];
const NOMES = new Map<string, Chave>([
  ...ACCOES.map((x): [string, Chave] => [x.id, x.nome]), ...AJUSTES.map((x): [string, Chave] => [`layer.newAdjustmentLayer.${x.tipo}`, x.nome]), ...TODOS_OS_FILTROS.map((x): [string, Chave] => [x.comando, x.nome]), ...EFEITOS.map((x): [string, Chave] => [`layer.layerStyle.${x.id}`, x.nome]),
]);
export const nomeDoPasso = (id: string): Chave => NOMES.get(id) ?? DAS_FERRAMENTAS.find(([r]) => r.test(id))?.[1] ?? "f.hs.mudanca";
export function Historico({ doc }: { doc: Documento }) {
  const { t } = useLingua();
  const { nomes, agora } = doc.historico;
  const lista = useRef<HTMLUListElement>(null);
  const linha = (i: number, nome: string) => (
    <li key={i}><button type="button" data-passo={i} aria-current={i === agora ? "step" : undefined} className={`foto-passo ${i > agora ? "por-refazer" : ""}`} ref={(e) => { if (e && i === agora) e.scrollIntoView({ block: "nearest" }); }} onClick={() => i !== agora && void andarPara(i)}>{nome}</button></li>
  );
  return (
    <section className="foto-camadas" aria-label={t("f.pn.historico")}>
      <ul className="foto-lista" ref={lista}>{linha(0, t("f.hs.inicio"))}{nomes.map((n, i) => linha(i + 1, t(nomeDoPasso(n)).replace("…", "")))}</ul>
    </section>
  );
}
