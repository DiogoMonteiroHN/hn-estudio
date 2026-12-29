// Os campos das janelas e do painel: cada ajuste, filtro, efeito ou comando diz o que tem para regular, e aqui desenha-se.
// `k` pode ser um caminho («reds.hue», «shadows.0»): os valores do motor vêm às vezes dentro de listas.
import { useEffect, useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import type { Chave } from "../../lingua/textos";
import type { CorDaMarca } from "../capa/marca";
import { nomeDaBiblioteca, pintura, useLivros } from "./biblioteca";
import { Barra, EscolherCor } from "./campos";
import { novoGesto } from "./trabalho";

export type Valores = Record<string, unknown>;
export type Paragem = [number, string];
export type Campo = { k: string; nome: Chave; quando?: (v: Valores) => boolean } & (
  | { t: "barra"; min: number; max: number; passo?: number; un?: string; base: number }
  /** `leva`: o que muda ao mesmo tempo, quando o visto troca o que os outros campos querem dizer. */
  | { t: "sim"; base: boolean; leva?: (sim: boolean) => Valores }
  /** O terceiro é um nome que não se traduz: o que a pessoa lhe deu. */
  | { t: "lista"; base: string; itens: [string, Chave | null, string?][] }
  | { t: "cor"; base: string }
  | { t: "texto"; base: string }
  | { t: "degrade"; base: Paragem[] }
  | { t: "padrao"; base: string }
  /** Nove sítios, para dizer de onde se cresce ou se corta. */
  | { t: "ancora"; base: string }
);

export const ler = (v: Valores, k: string): unknown => k.split(".").reduce<unknown>((o, p) => (o as Valores | undefined)?.[p], v);
/** O que muda, a partir da raiz: o motor troca a lista ou o conjunto inteiro, não uma parte dele. */
export function por(v: Valores, k: string, x: unknown): Valores {
  const [raiz, ...resto] = k.split(".");
  if (!resto.length) return { [raiz]: x };
  const novo = structuredClone(v[raiz] ?? (/^\d+$/.test(resto[0]) ? [] : {})) as Valores;
  let o = novo;
  resto.forEach((p, i) => (i === resto.length - 1 ? (o[p] = x) : (o = (o[p] ??= {}) as Valores)));
  return { [raiz]: novo };
}
export const valoresDosCampos = (campos: Campo[]): Valores => campos.reduce<Valores>((v, c) => ({ ...v, ...por(v, c.k, c.base) }), {});

/** `agora`: os valores já com o que se mexeu e ainda não voltou do motor; sem isto, mexer depressa em dois dos três tons de uma lista repunha o primeiro. */
export function Campos({ campos, valores, daMarca, mudar, agora = () => valores }: { campos: Campo[]; valores: Valores; daMarca: CorDaMarca[]; mudar: (v: Valores, chave: string) => void; agora?: () => Valores }) {
  const { t } = useLingua();
  const livros = useLivros();
  return (
    <>
      {campos.filter((c) => !c.quando || c.quando(valores)).map((c) => {
        const x = ler(valores, c.k) ?? c.base;
        const vai = (n: unknown, chave = novoGesto(c.k)) => mudar(por(agora(), c.k, n), chave);
        switch (c.t) {
          case "barra":
            return <Barra key={c.k} id={c.k} nome={t(c.nome)} valor={Number(x)} min={c.min} max={c.max} passo={c.passo} base={c.base} unidade={c.un ?? ""} curva={c.min >= 0 && c.max >= 500} onMudar={vai} />;
          case "sim":
            return <label key={c.k} className="foto-visto" data-opcao={c.k}><input type="checkbox" checked={!!x} onChange={(e) => mudar({ ...por(agora(), c.k, e.target.checked), ...c.leva?.(e.target.checked) }, novoGesto(c.k))} />{t(c.nome)}</label>;
          case "lista":
            return <label key={c.k} className="foto-campo"><span>{t(c.nome)}</span><select data-opcao={c.k} value={String(x)} onChange={(e) => vai(e.target.value)}>{c.itens.map(([id, nome, dado]) => <option key={id} value={id}>{nome ? t(nome) : dado ?? id}</option>)}</select></label>;
          case "cor":
            return <div key={c.k} data-opcao={c.k}><EscolherCor nome={t(c.nome)} cor={String(x)} daMarca={daMarca} onMudar={vai} /></div>;
          case "texto":
            return <label key={c.k} className="foto-campo"><span>{t(c.nome)}</span><input className="campo foto-hex" style={{ width: "auto" }} data-opcao={c.k} value={String(x)} maxLength={80} onChange={(e) => vai(e.target.value)} /></label>;
          case "padrao":
            return <label key={c.k} className="foto-campo"><span>{t(c.nome)}</span><select data-opcao={c.k} value={String(x)} onChange={(e) => vai(e.target.value)}>{livros.padroes.map((g) => <optgroup key={g.grupo} label={nomeDaBiblioteca(g.grupo)}>{g.itens.map((i) => <option key={i.nome} value={i.nome}>{nomeDaBiblioteca(i.nome)}</option>)}</optgroup>)}</select></label>;
          case "degrade":
            return <Degrade key={c.k} nome={t(c.nome)} paragens={x as Paragem[]} daMarca={daMarca} mudar={vai} />;
          case "ancora":
            return <Ancora key={c.k} nome={t(c.nome)} valor={String(x)} mudar={vai} />;
        }
      })}
    </>
  );
}

const SITIOS = ["topLeft", "top", "topRight", "left", "center", "right", "bottomLeft", "bottom", "bottomRight"];
function Ancora({ nome, valor, mudar }: { nome: string; valor: string; mudar: (v: string) => void }) {
  const { t } = useLingua();
  return (
    <div className="foto-campo"><span>{nome}</span>
      <div className="foto-ancoras" role="group" aria-label={nome}>
        {SITIOS.map((s) => <button key={s} type="button" data-valor={s} aria-label={t(`f.anc.${s}` as Chave)} title={t(`f.anc.${s}` as Chave)} aria-pressed={valor === s} onClick={() => mudar(s)} />)}
      </div>
    </div>
  );
}

const hex = (n: number) => Math.round(n).toString(16).padStart(2, "0").toUpperCase();
/** A cor do degradê num sítio, para a paragem nova nascer sem mudar nada. */
export function corEm(p: Paragem[], em: number): string {
  const depois = p.findIndex((x) => x[0] >= em);
  if (depois <= 0) return p[depois === 0 ? 0 : p.length - 1][1].slice(0, 7);
  const [a, b] = [p[depois - 1], p[depois]];
  const f = (em - a[0]) / (b[0] - a[0] || 1);
  return `#${[1, 3, 5].map((i) => hex(parseInt(a[1].slice(i, i + 2), 16) * (1 - f) + parseInt(b[1].slice(i, i + 2), 16) * f)).join("")}`;
}

/** As cores de um degradê: carregar na barra põe uma, arrastar mexe-a, duplo clique ou Delete tira-a. */
function Degrade({ nome, paragens, daMarca, mudar }: { nome: string; paragens: Paragem[]; daMarca: CorDaMarca[]; mudar: (p: Paragem[], chave: string) => void }) {
  const { t } = useLingua();
  const livros = useLivros();
  const [qual, setQual] = useState(0);
  const [vivas, setVivas] = useState<Paragem[] | null>(null);
  const barra = useRef<HTMLDivElement>(null);
  const preso = useRef<{ i: number; chave: string } | null>(null);
  const texto = JSON.stringify(paragens);
  useEffect(() => { if (!preso.current) setVivas(null); }, [texto]);
  const p = vivas ?? paragens;
  const i = Math.min(qual, p.length - 1);
  const vai = (n: Paragem[], chave: string) => { setVivas(n); mudar(n, chave); };
  const onde = (e: React.PointerEvent) => {
    const r = (barra.current as HTMLDivElement).getBoundingClientRect();
    return Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * 1000) / 1000;
  };
  const tirar = (n: number) => p.length > 2 && (setQual(0), vai(p.filter((_, j) => j !== n), novoGesto("degrade")));
  return (
    <div className="foto-degrade-editor" data-opcao="degrade">
      <span>{nome}</span>
      <div
        ref={barra} className="foto-degrade" title={t("f.deg.como")} style={{ backgroundImage: `linear-gradient(90deg, ${p.map(([x, c]) => `${c} ${x * 100}%`).join(", ")})` }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const em = onde(e);
          const chave = novoGesto("degrade");
          let n = p.findIndex((x) => Math.abs(x[0] - em) < 0.035);
          if (n < 0) {
            const novas = [...p, [em, corEm(p, em)] as Paragem].sort((a, b) => a[0] - b[0]);
            n = novas.findIndex((x) => x[0] === em);
            vai(novas, chave);
          }
          setQual(n);
          preso.current = { i: n, chave };
        }}
        onPointerMove={(e) => {
          const g = preso.current;
          if (!g) return;
          const [min, max] = [g.i ? p[g.i - 1][0] + 0.002 : 0, g.i < p.length - 1 ? p[g.i + 1][0] - 0.002 : 1];
          const em = Math.min(max, Math.max(min, onde(e)));
          if (em !== p[g.i][0]) vai(p.map((x, j) => (j === g.i ? [em, x[1]] : x)), g.chave);
        }}
        onPointerUp={() => (preso.current = null)} onPointerCancel={() => (preso.current = null)}
        onDoubleClick={() => void tirar(i)}
      >
        {p.map(([x], j) => <button key={j} type="button" className="foto-paragem" aria-label={`${nome} ${Math.round(x * 100)}%`} aria-pressed={i === j} style={{ left: `${x * 100}%`, background: p[j][1] }} onFocus={() => setQual(j)} onKeyDown={(e) => { if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); e.stopPropagation(); void tirar(j); } }} />)}
      </div>
      <EscolherCor nome={`${Math.round(p[i][0] * 100)}%`} cor={p[i][1]} daMarca={daMarca} onMudar={(c, k) => vai(p.map((x, j) => (j === i ? [x[0], c] : x)), k)} />
      <details><summary>{t("f.deg.prontos")}</summary>
        <div className="foto-degrades">{livros.degrades.map((g) => <section key={g.grupo}><div>{g.itens.filter((d) => d.stops.every((s) => s[1].startsWith("#"))).map((d) => <button key={d.name} type="button" className="foto-degrade" title={nomeDaBiblioteca(d.name)} aria-label={nomeDaBiblioteca(d.name)} style={{ backgroundImage: pintura(d, "#000000", "#FFFFFF") }} onClick={() => { setQual(0); vai(d.stops as Paragem[], novoGesto("degrade")); }} />)}</div></section>)}</div>
      </details>
    </div>
  );
}
