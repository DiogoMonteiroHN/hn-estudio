// O separador «Aspecto»: o que se regula no que está escolhido, ou no que se vai desenhar a seguir.
import { useEffect, useState, type ReactNode } from "react";
import { useLingua } from "../../lingua/lingua";
import { PT, type Chave } from "../../lingua/textos";
import type { CorDaMarca } from "../capa/marca";
import { BotaoIc } from "../foto/campos";
import { Amostra, EscolherTinta, fundoDe, type Tinta } from "./Cor";
import { Numero } from "./Janelas";
import { nomeDoEfeito, TODOS_OS_EFEITOS } from "./comandos";
import { motor } from "./motor";
import { nomeVisivel } from "./nomes";
import { fazer, type Estado } from "./trabalho";
import { emMm, emPt } from "./vista";

const FUSOES = ["Normal", "Darken", "Multiply", "ColorBurn", "Lighten", "Screen", "ColorDodge", "Overlay", "SoftLight", "HardLight", "Difference", "Exclusion", "Hue", "Saturation", "Color", "Luminosity"];
/** O motor diz «Color Burn» num sítio e «ColorBurn» noutro. */
const fusao = (v: unknown) => String(v ?? "Normal").replace(/ /g, "");
const SETAS = ["Arrow", "ArrowOpen", "Triangle", "TriangleOpen", "Barbed", "Concave", "Chevron", "Circle", "CircleOpen", "Square", "SquareOpen", "Diamond", "Bar", "Star"];

/** Um cartão que se fecha, e fica como a pessoa o deixou. */
export function Seccao({ nome, id, aberta = true, children, accao }: { nome: string; id: string; aberta?: boolean; children: ReactNode; accao?: ReactNode }) {
  const chave = `vetor.painel.${id}`;
  const [sim, setSim] = useState(() => (localStorage.getItem(chave) ?? (aberta ? "1" : "0")) === "1");
  return (
    <section className="vetor-seccao" data-painel={id}>
      <header>
        <button type="button" aria-expanded={sim} onClick={() => { localStorage.setItem(chave, sim ? "0" : "1"); setSim(!sim); }}><span aria-hidden="true">{sim ? "▾" : "▸"}</span>{nome}</button>
        {sim && accao}
      </header>
      {sim && <div className="vetor-corpo">{children}</div>}
    </section>
  );
}

export function Escolha({ nome, valor, de, onMudar }: { nome: string; valor: string; de: [string, string][]; onMudar: (v: string) => void }) {
  return (
    <label className="foto-campo"><span>{nome}</span>
      <select value={valor} onChange={(e) => onMudar(e.target.value)}>{!de.some(([v]) => v === valor) && <option value={valor}>{valor}</option>}{de.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>
    </label>
  );
}

/** Desenhos pequenos para alinhar, distribuir e combinar: um caminho por botão. */
const D: Record<string, string> = {
  left: "M4 3v18M8 7h12v4H8zM8 14h7v4H8z", center: "M12 3v18M6 7h12v4H6zM8.5 14h7v4h-7z", right: "M20 3v18M4 7h12v4H4zM9 14h7v4H9z",
  top: "M3 4h18M7 8h4v12H7zM14 8h4v7h-4z", middle: "M3 12h18M7 6h4v12H7zM14 8.5h4v7h-4z", bottom: "M3 20h18M7 4h4v12H7zM14 9h4v7h-4z",
  dh: "M4 3v18M20 3v18M9.5 7h5v10h-5z", dv: "M3 4h18M3 20h18M7 9.5h10v5H7z", eh: "M3 6h4v12H3zM17 6h4v12h-4zM9 12h6", ev: "M6 3h12v4H6zM6 17h12v4H6zM12 9v6",
  unite: "M4 4h11v5h5v11H9v-5H4z", minusFront: "M4 4h11v5H9v6H4zM9 9h11v11H9z", intersect: "M4 4h11v11H4zM9 9h11v11H9zM9 11l4 4M9 14l1 1M12 9l3 3", exclude: "M4 4h11v5h5v11H9v-5H4zM9 9h6v6H9z",
  divide: "M4 4h11v11H4zM9 9h11v11H9z", trim: "M4 4h11v3H7v8H4zM9 9h11v11H9z", merge: "M4 4h16v16H4zM9 9h6v6H9z", crop: "M7 2v15h15M2 7h15v15", outline: "M4 4h11v11H4zM9 9h11v11H9z", minusBack: "M9 9h11v11H9zM4 4h11v2M4 4v11h2",
};
const Desenho = ({ id, nome, onClick, disabled, premido }: { id: string; nome: string; onClick: () => void; disabled?: boolean; premido?: boolean }) => (
  <button type="button" className="foto-ic" title={nome} aria-label={nome} aria-pressed={premido} data-accao={id} disabled={disabled} onClick={onClick}>
    <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={D[id]} /></svg>
  </button>
);

export function Painel({ estado, daMarca }: { estado: Estado; daMarca: CorDaMarca[] }) {
  const { t } = useLingua();
  const doc = estado.documento;
  const n = (doc.selection as number[]).length;
  const o = estado.alvo ?? estado.objecto;
  return (
    <>
      <p className="vetor-escolhido">{n === 0 ? t("vt.g.nada_escolhido") : n === 1 ? nomeVisivel(t, o?.nome ?? "") : t("vt.g.varios", { n })}</p>
      {n > 0 && <Transformar estado={estado} />}
      {o?.letra && <Letra estado={estado} o={o} />}
      <Aspecto estado={estado} daMarca={daMarca} o={o} />
      <Traco estado={estado} o={o} />
      {n > 0 && <Transparencia o={o} />}
      {n > 0 && <Efeitos estado={estado} />}
      {n > 0 && <Alinhar n={n} chave={doc.key} escolhidos={doc.selection} />}
      {n > 1 && <Formas />}
    </>
  );
}

function Transformar({ estado }: { estado: Estado }) {
  const { t } = useLingua();
  const [ref, setRef] = useState(0);
  const [juntas, setJuntas] = useState(true);
  const b = estado.documento.selectionBounds as { x: number; y: number; width: number; height: number } | null;
  if (!b) return null;
  // Na folha conta-se a partir do canto da prancheta em que o objecto está, como na régua.
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const pr = (estado.documento.artboards as typeof b[]).find((a) => a && cx >= a.x && cx <= a.x + a.width && cy >= a.y && cy <= a.y + a.height) ?? estado.documento.artboards[0] ?? { x: 0, y: 0 };
  const [fx, fy] = [(ref % 3) / 2, Math.floor(ref / 3) / 2];
  const por = (p: Record<string, number>, proportional = false) => void fazer("object.setBounds", { ...p, reference: ref, basis: "page", proportional });
  return (
    <Seccao id="transformar" nome={t("vt.p.transformar")}>
      <div className="vetor-transformar">
        <div className="vetor-ref" role="group" aria-label={t("vt.x.ref")}>{Array.from({ length: 9 }, (_, i) => <button key={i} type="button" aria-pressed={ref === i} aria-label={`${t("vt.x.ref")} ${i + 1}`} onClick={() => setRef(i)} />)}</div>
        <div className="vetor-dois">
          <Numero nome="X" unidade="mm" valor={emMm(b.x + b.width * fx - pr.x)} onMudar={(v) => por({ x: emPt(v) + pr.x })} />
          <Numero nome="Y" unidade="mm" valor={emMm(b.y + b.height * fy - pr.y)} onMudar={(v) => por({ y: emPt(v) + pr.y })} />
          <Numero nome={t("vt.x.largura")} unidade="mm" min={0} valor={emMm(b.width)} onMudar={(v) => por({ width: emPt(v) }, juntas)} />
          <Numero nome={t("vt.x.altura")} unidade="mm" min={0} valor={emMm(b.height)} onMudar={(v) => por({ height: emPt(v) }, juntas)} />
        </div>
      </div>
      <label className="foto-visto"><input type="checkbox" checked={juntas} onChange={(e) => setJuntas(e.target.checked)} />{t("vt.x.proporcoes")}</label>
    </Seccao>
  );
}

function Aspecto({ estado, daMarca, o }: { estado: Estado; daMarca: CorDaMarca[]; o: any }) {
  const { t } = useLingua();
  const { tintas } = estado;
  const itens = (o?.aspecto?.items ?? []) as { kind: "fill" | "stroke"; paint: Tinta; visible?: boolean; width?: number }[];
  const activo = estado.documento.paint.appearanceItem as number | null;
  const [traco, setTraco] = useState(!tintas.fillActive);
  useEffect(() => setTraco(!tintas.fillActive), [tintas.fillActive]);
  const frente = (s: boolean) => {
    setTraco(s);
    if (tintas.fillActive === s) void fazer("paint.toggleActive");
  };
  return (
    <Seccao id="aspecto" nome={t("vt.p.aspecto")}>
      <div className="vetor-duas-tintas" role="group">
        {[false, true].map((s) => {
          const tinta = (s ? tintas.stroke : tintas.fill) as Tinta;
          return <button key={String(s)} type="button" aria-pressed={traco === s} onClick={() => frente(s)}><span className={`vetor-quadrado ${tinta.type === "none" ? "vetor-sem-cor" : ""}`} style={{ background: fundoDe(tinta) }} />{t(s ? "vt.p.traco" : "vt.p.preenchimento")}</button>;
        })}
      </div>
      <EscolherTinta traco={traco} tinta={traco ? tintas.stroke : tintas.fill} varias={traco ? tintas.strokeMixed : tintas.fillMixed} daMarca={daMarca} />
      {itens.length > 0 && (
        <ul className="vetor-pilha">
          {/* A de cima da lista é a que fica por cima no desenho. */}
          {itens.map((it, i) => ({ it, i })).reverse().map(({ it, i }) => {
            const nome = t(it.kind === "stroke" ? "vt.p.traco" : "vt.p.preenchimento");
            return (
              <li key={i} aria-current={activo === i}>
                <BotaoIc n={it.visible === false ? "olho_fechado" : "olho"} nome={`${t("vt.x.mostrar")}: ${nome}`} aria-pressed={it.visible !== false} onClick={() => void fazer("appearance.setItem", { index: i, visible: it.visible === false })} />
                <button type="button" className="cresce" onClick={() => void fazer("appearance.setActiveItem", { index: activo === i ? null : i })}><span className={`vetor-quadrado ${it.paint.type === "none" ? "vetor-sem-cor" : ""}`} style={{ background: fundoDe(it.paint) }} />{nome}{it.kind === "stroke" && <span className="mut">{(it.width ?? 0).toLocaleString("pt-PT", { maximumFractionDigits: 2 })} pt</span>}</button>
                <BotaoIc n="subir" nome={`${t("f.subir")}: ${nome}`} disabled={i === itens.length - 1} onClick={() => void fazer("appearance.moveItem", { from: i, to: i + 1 })} />
                <BotaoIc n="descer" nome={`${t("f.descer")}: ${nome}`} disabled={i === 0} onClick={() => void fazer("appearance.moveItem", { from: i, to: i - 1 })} />
                <BotaoIc n="lixo" nome={`${t("vt.x.apagar")}: ${nome}`} onClick={() => void fazer("appearance.removeItem", { index: i })} />
              </li>
            );
          })}
        </ul>
      )}
      {o && <div className="foto-linha"><button type="button" className="botao botao-secundario" onClick={() => void fazer("appearance.addFill")}>{t("vt.x.juntar_preenchimento")}</button><button type="button" className="botao botao-secundario" onClick={() => void fazer("appearance.addStroke")}>{t("vt.x.juntar_traco")}</button></div>}
    </Seccao>
  );
}

function Traco({ estado, o }: { estado: Estado; o: any }) {
  const { t } = useLingua();
  const itens = (o?.aspecto?.items ?? []) as any[];
  const activo = estado.documento.paint.appearanceItem as number | null;
  const s = (activo !== null && itens[activo]?.kind === "stroke" ? itens[activo] : [...itens].reverse().find((i) => i.kind === "stroke")) ?? { width: estado.documento.paint.strokeWidth };
  const por = (p: Record<string, unknown>) => void fazer("stroke.set", p);
  const baixo = (v: unknown, d: string) => String(v ?? d).toLowerCase();
  const dash = (s.dash?.pattern ?? []) as number[];
  const seta = (v: any) => (typeof v === "string" ? v : v ? "custom" : "");
  const setas: [string, string][] = [["", t("vt.x.nenhuma")], ...SETAS.map((x): [string, string] => [x, t(`vt.seta.${x}` as Chave)])];
  return (
    <Seccao id="traco" nome={t("vt.p.traco")} aberta={false}>
      <div className="vetor-dois">
        <Numero nome={t("vt.x.espessura")} unidade="pt" min={0} max={1000} valor={s.width ?? 1} onMudar={(weight) => por({ weight })} />
        <Numero nome={t("vt.x.limite")} min={1} max={500} valor={s.miter_limit ?? 10} onMudar={(miterLimit) => por({ miterLimit })} />
      </div>
      <Escolha nome={t("vt.x.pontas")} valor={baixo(s.cap, "butt")} de={["butt", "round", "square"].map((v) => [v, t(`vt.cap.${v}` as Chave)])} onMudar={(cap) => por({ cap })} />
      <Escolha nome={t("vt.x.cantos")} valor={baixo(s.join, "miter")} de={["miter", "round", "bevel"].map((v) => [v, t(`vt.join.${v}` as Chave)])} onMudar={(join) => por({ join })} />
      <Escolha nome={t("vt.x.alinhar_traco")} valor={baixo(s.align, "center")} de={["center", "inside", "outside"].map((v) => [v, t(`vt.al.${v}` as Chave)])} onMudar={(align) => por({ align })} />
      <label className="foto-visto"><input type="checkbox" checked={dash.length > 0} onChange={(e) => por({ dash: e.target.checked ? [12, 6] : null })} />{t("vt.x.tracejado")}</label>
      {dash.length > 0 && (
        <>
          <div className="vetor-dois">{dash.map((v, i) => <Numero key={i} nome={t(i % 2 ? "vt.x.intervalo" : "vt.x.traco_um")} unidade="pt" min={0} valor={v} onMudar={(x) => por({ dash: dash.map((y, j) => (j === i ? x : y)) })} />)}</div>
          <label className="foto-visto"><input type="checkbox" checked={!!s.dash.align_corners} onChange={(e) => por({ alignDashes: e.target.checked })} />{t("vt.x.acertar_tracos")}</label>
        </>
      )}
      <Escolha nome={`${t("vt.x.setas")}: ${t("vt.x.inicio")}`} valor={seta(s.start_arrow)} de={setas} onMudar={(v) => por({ startArrow: v || null })} />
      <Escolha nome={`${t("vt.x.setas")}: ${t("vt.x.fim")}`} valor={seta(s.end_arrow)} de={setas} onMudar={(v) => por({ endArrow: v || null })} />
    </Seccao>
  );
}

function Transparencia({ o }: { o: any }) {
  const { t } = useLingua();
  return (
    <Seccao id="transparencia" nome={t("vt.p.transparencia")} aberta={false}>
      <Numero nome={t("vt.x.opacidade")} unidade="%" min={0} max={100} valor={(o?.opacidade ?? 1) * 100} onMudar={(opacity) => void fazer("transparency.set", { opacity })} />
      <Escolha nome={t("vt.x.fusao")} valor={fusao(o?.mistura)} de={FUSOES.map((v) => [v, t(`vt.f.${v}` as Chave)])} onMudar={(blend) => void fazer("transparency.set", { blend })} />
    </Seccao>
  );
}

function Alinhar({ n, chave, escolhidos }: { n: number; chave: number | null; escolhidos: number[] }) {
  const { t } = useLingua();
  const [a, setA] = useState("auto");
  const [espaco, setEspaco] = useState(5);
  // Sem objecto-chave o espaço que há reparte-se por igual; com ele, os outros afastam-se dele a esta distância.
  const certo = chave === null ? {} : { spacing: emPt(espaco) };
  // O objecto-chave perde-se ao escolher outra coisa: marca-se de novo antes de alinhar por ele.
  const alinhar = async (p: Record<string, string>) => {
    if (a === "key" && chave === null) await fazer("select.key", { id: escolhidos[0] });
    void fazer("object.align", { ...p, to: a === "key" && n < 2 ? "auto" : a });
  };
  return (
    <Seccao id="alinhar" nome={t("vt.p.alinhar")}>
      <Escolha nome={t("vt.x.alinhar_a")} valor={a === "key" && n < 2 ? "auto" : a} de={[["auto", t("vt.x.auto")], ["selection", t("vt.x.selecao")], ["artboard", t("vt.x.prancheta")], ...(n > 1 ? [["key", t("vt.x.objecto_chave")] as [string, string]] : [])]} onMudar={(v) => { setA(v); if (v === "key" && chave === null) void fazer("select.key", { id: escolhidos[0] }); }} />
      <div className="vetor-botoes">
        {(["left", "center", "right"] as const).map((k) => <Desenho key={k} id={k} nome={t(`vt.a.${k}`)} onClick={() => void alinhar({ horizontal: k })} />)}
        {(["top", "middle", "bottom"] as const).map((k) => <Desenho key={k} id={k} nome={t(`vt.a.${k}`)} onClick={() => void alinhar({ vertical: k === "middle" ? "center" : k })} />)}
      </div>
      <div className="vetor-botoes">
        <Desenho id="dh" nome={t("vt.d.horizontal")} disabled={n < 3} onClick={() => void fazer("object.distribute", { horizontal: "center" })} />
        <Desenho id="dv" nome={t("vt.d.vertical")} disabled={n < 3} onClick={() => void fazer("object.distribute", { vertical: "center" })} />
        <Desenho id="eh" nome={t("vt.e.horizontal")} disabled={n < 2} onClick={() => void fazer("object.distributeSpacing", { axis: "horizontal", ...certo })} />
        <Desenho id="ev" nome={t("vt.e.vertical")} disabled={n < 2} onClick={() => void fazer("object.distributeSpacing", { axis: "vertical", ...certo })} />
        {chave !== null && <Numero nome={t("vt.x.distancia")} unidade="mm" valor={espaco} onMudar={setEspaco} />}
      </div>
    </Seccao>
  );
}

function Formas() {
  const { t } = useLingua();
  return (
    <Seccao id="formas" nome={t("vt.p.formas")}>
      <div className="vetor-botoes">{(["unite", "minusFront", "intersect", "exclude", "divide", "trim", "merge", "crop", "outline", "minusBack"] as const).map((k) => <Desenho key={k} id={k} nome={t(`vt.pf.${k}`)} onClick={() => void fazer(`object.pathfinder.${k}`)} />)}</div>
    </Seccao>
  );
}

const JUSTIFICAR = ["left", "center", "right", "justifyLeft", "justifyAll"] as const;
function Letra({ estado, o }: { estado: Estado; o: any }) {
  const { t } = useLingua();
  const l = o.letra;
  const p = o.paragrafo;
  const [fontes, setFontes] = useState<string[]>([]);
  const [estilos, setEstilos] = useState<string[]>([]);
  const familia = l.font_family as string;
  useEffect(() => { motor.ler<{ families: string[] }>("text.fontList", {}).then((r) => setFontes(r.families), () => undefined); }, [estado.abertura]);
  useEffect(() => {
    let vivo = true;
    motor.ler<{ styles: string[] }>("text.fontList", { family: familia }).then((r) => vivo && setEstilos(r.styles), () => vivo && setEstilos([]));
    return () => { vivo = false; };
  }, [familia]);
  const letra = (x: Record<string, unknown>) => void fazer("text.setStyle", x);
  const forma = (x: Record<string, unknown>) => void fazer("text.setFormat", x);
  const visto = (nome: Chave, campo: string, comando: string) => <label className="foto-visto"><input type="checkbox" checked={!!l[campo]} onChange={(e) => forma({ [comando]: e.target.checked })} />{t(nome)}</label>;
  const justa = String(p?.justify ?? "Auto").replace(/^./, (c) => c.toLowerCase());
  return (
    <>
      <Seccao id="letra" nome={t("vt.p.letra")}>
        <Escolha nome={t("vt.x.tipo_de_letra")} valor={familia} de={fontes.map((f) => [f, f])} onMudar={(font) => letra({ font })} />
        <Escolha nome={t("vt.x.peso")} valor={l.font_style} de={estilos.map((f) => [f, f])} onMudar={(style) => letra({ style })} />
        <div className="vetor-dois">
          <Numero nome={t("vt.x.tamanho")} unidade="pt" min={0.1} max={1296} valor={l.size} onMudar={(size) => letra({ size })} />
          <Numero nome={t("vt.x.entrelinha")} unidade="pt" min={0} valor={l.leading ?? l.size * 1.2} onMudar={(leading) => letra({ leading })} />
          <Numero nome={t("vt.x.espaco_letras")} valor={l.tracking ?? 0} min={-1000} max={10000} onMudar={(tracking) => letra({ tracking })} />
          <Numero nome={t("vt.x.linha_base")} unidade="pt" valor={l.baseline_shift ?? 0} onMudar={(baselineShift) => forma({ baselineShift })} />
          <Numero nome={t("vt.x.escala_h")} unidade="%" min={1} max={10000} valor={l.h_scale ?? 100} onMudar={(hScale) => forma({ hScale })} />
          <Numero nome={t("vt.x.escala_v")} unidade="%" min={1} max={10000} valor={l.v_scale ?? 100} onMudar={(vScale) => forma({ vScale })} />
        </div>
        <div className="foto-linha">{visto("vt.x.sublinhado", "underline", "underline")}{visto("vt.x.riscado", "strikethrough", "strikethrough")}{visto("vt.x.maiusculas", "all_caps", "allCaps")}{visto("vt.x.versaletes", "small_caps", "smallCaps")}</div>
      </Seccao>
      <Seccao id="paragrafo" nome={t("vt.p.paragrafo")} aberta={false}>
        <Escolha nome={t("vt.p.alinhar")} valor={justa} de={[["auto", t("vt.x.auto")], ...JUSTIFICAR.map((j): [string, string] => [j, t(`vt.just.${j}`)])]} onMudar={(justify) => letra({ justify })} />
        <div className="vetor-dois">
          {([["recuo_e", "left_indent", "leftIndent"], ["recuo_d", "right_indent", "rightIndent"], ["recuo_1", "first_line_indent", "firstLineIndent"], ["antes", "space_before", "spaceBefore"], ["depois", "space_after", "spaceAfter"]] as const).map(([nome, campo, comando]) => <Numero key={campo} nome={t(`vt.x.${nome}`)} unidade="pt" valor={p?.[campo] ?? 0} onMudar={(v) => forma({ [comando]: v })} />)}
        </div>
      </Seccao>
    </>
  );
}

interface EfeitoDoMotor { id: string; label: string; menu: string[]; defaults: Record<string, unknown>; lengths: { always: string[]; absolute: string[] } }
/** «edgeWidth» tem nome nosso se o tivermos; senão vai como o motor lhe chama, com espaços. */
export const nomeDaOpcao = (t: (k: Chave) => string, k: string) => (`vt.o.${k}` in PT ? t(`vt.o.${k}` as Chave) : k.replace(/([A-Z])/g, " $1").toLowerCase());
/** O que se escolhe de uma lista nos efeitos que mostramos (`effect.list` do motor). */
/** Contas do motor, que não dizem nada a quem desenha. */
const SEM_NOME = new Set(["version", "seed", "darkness"]);
const DO_EFEITO: Record<string, string[]> = { points: ["smooth", "corner"], joins: ["miter", "round", "bevel"], source: ["edge", "center"], orientation: ["horizontal", "vertical"] };
let catalogo: Promise<EfeitoDoMotor[]> | null = null;
function Efeitos({ estado }: { estado: Estado }) {
  const { t } = useLingua();
  const [cat, setCat] = useState<EfeitoDoMotor[]>([]);
  useEffect(() => { (catalogo ??= motor.ler<{ catalog: EfeitoDoMotor[] }>("effect.list").then((r) => r.catalog)).then(setCat, () => { catalogo = null; }); }, []);
  const o = estado.alvo ?? estado.objecto;
  const postos = (o?.aspecto?.effects ?? []) as { id: string; params: Record<string, unknown>; visible?: boolean }[];
  const nome = (id: string) => { const k = nomeDoEfeito(id); return k ? t(k) : (cat.find((c) => c.id === id)?.label.replace("…", "") ?? id); };
  return (
    <Seccao id="efeitos" nome={t("vt.p.efeitos")} aberta={false}>
      <select value="" aria-label={t("vt.x.juntar_efeito")} className="vetor-juntar" onChange={(e) => void fazer("effect.apply", { effect: e.target.value })}>
        <option value="" disabled>{t("vt.x.juntar_efeito")}…</option>{TODOS_OS_EFEITOS.map((id) => <option key={id} value={id}>{nome(id)}</option>)}
      </select>
      {postos.map((ef, i) => {
        const d = cat.find((c) => c.id === ef.id);
        const v: Record<string, unknown> = { ...d?.defaults, ...ef.params };
        const comprimentos = [...(d?.lengths.always ?? []), ...(v.relative ? [] : (d?.lengths.absolute ?? []))];
        const por = (k: string, x: unknown) => void fazer("effect.setParams", { index: i, params: { [k]: x } });
        return (
          <fieldset key={i} className="vetor-efeito">
            <legend>{nome(ef.id)}<BotaoIc n="lixo" nome={`${t("vt.x.apagar")}: ${nome(ef.id)}`} onClick={() => void fazer("effect.remove", { index: i })} /></legend>
            {Object.entries(v).map(([k, x]) => {
              const rotulo = nomeDaOpcao(t, k);
              if (typeof x === "boolean") return <label key={k} className="foto-visto"><input type="checkbox" checked={x} onChange={(e) => por(k, e.target.checked)} />{rotulo}</label>;
              if (typeof x === "number") return SEM_NOME.has(k) ? null : comprimentos.includes(k) ? <Numero key={k} nome={rotulo} unidade="mm" valor={emMm(x)} onMudar={(n) => por(k, emPt(n))} /> : <Numero key={k} nome={rotulo} valor={x} onMudar={(n) => por(k, n)} />;
              if (typeof x === "string" && /^#[0-9a-f]{6}$/i.test(x)) return <div key={k} className="foto-campo"><span>{rotulo}</span><Amostra nome={rotulo} hex={x} onMudar={(c) => por(k, c)} /></div>;
              if (k === "mode") return <Escolha key={k} nome={t("vt.x.fusao")} valor={FUSOES.find((f) => f.toLowerCase() === String(x).toLowerCase()) ?? String(x)} de={FUSOES.map((f) => [f, t(`vt.f.${f}` as Chave)])} onMudar={(f) => por(k, f.replace(/^./, (c) => c.toLowerCase()))} />;
              const de = DO_EFEITO[k];
              return de ? <Escolha key={k} nome={rotulo} valor={String(x)} de={de.map((y) => [y, t(`vt.v.${y}` as Chave)])} onMudar={(y) => por(k, y)} /> : null;
            })}
          </fieldset>
        );
      })}
    </Seccao>
  );
}
