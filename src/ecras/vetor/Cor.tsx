// Escolher uma cor, em HEX, RGB ou CMYK, uma amostra ou um gradiente. Vale para o preenchimento e para o traço.
import { useEffect, useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import type { CorDaMarca } from "../capa/marca";
import { Numero } from "./Janelas";
import { fazer } from "./trabalho";

/** Uma cor como o motor a guarda (de 0 a 1), com o `hex` com que a mostra. Se um valor CMYK passar de 1 ele lê todos em percentagem. */
export type CorDoMotor = ({ model: "rgb"; r: number; g: number; b: number } | { model: "cmyk"; c: number; m: number; y: number; k: number } | { model: "gray"; k: number } | { model: "lab"; l: number; a: number; b: number }) & { hex?: string };
export interface PontoDoGradiente { offset: number; color: CorDoMotor; opacity?: number; midpoint?: number }
export type Tinta = { type: "none" } | { type: "solid"; color: CorDoMotor; swatch?: string } | { type: "gradient"; gradient: { kind: string; stops: PontoDoGradiente[] }; angle?: number } | { type: "pattern" };
export type Modelo = "hex" | "rgb" | "cmyk";

export const hexDe = (t?: Tinta | null) => (t?.type === "solid" ? (t.color.hex ?? "#000000") : t?.type === "gradient" ? (t.gradient.stops[0]?.color.hex ?? "#000000") : null);
export const fundoDe = (t?: Tinta | null) =>
  t?.type === "solid" ? t.color.hex
    : t?.type === "gradient" ? `${/radial/i.test(t.gradient.kind) ? "radial-gradient(circle" : "linear-gradient(90deg"}, ${[...t.gradient.stops].sort((a, b) => a.offset - b.offset).map((s) => `${s.color.hex} ${s.offset * 100}%`).join(", ")})`
    : undefined;
const emRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const emHex = (v: number[]) => `#${v.map((n) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0")).join("")}`;

/** A janela de cores do sistema: só conta quando se larga, para ser um passo só no «Desfazer». */
export function Amostra({ nome, hex, onMudar }: { nome: string; hex: string; onMudar: (hex: string) => void }) {
  const campo = useRef<HTMLInputElement>(null);
  const agora = useRef(onMudar);
  agora.current = onMudar;
  useEffect(() => {
    const c = campo.current!;
    const f = () => agora.current(c.value);
    c.addEventListener("change", f);
    return () => c.removeEventListener("change", f);
  }, []);
  useEffect(() => {
    if (campo.current && document.activeElement !== campo.current) campo.current.value = hex;
  }, [hex]);
  return <input ref={campo} type="color" className="vetor-cor-livre" aria-label={nome} defaultValue={hex} />;
}

export function EscreverCor({ cor, onMudar }: { cor: CorDoMotor; onMudar: (c: unknown) => void }) {
  const { t } = useLingua();
  const [modelo, setModelo] = useState<Modelo>(cor.model === "cmyk" ? "cmyk" : "hex");
  const [escrito, setEscrito] = useState<string | null>(null);
  const hex = cor.hex ?? "#000000";
  const rgb = emRgb(hex);
  // Os valores CMYK de uma cor RGB são a conta do motor, não a nossa: pedem-se quando fazem falta.
  const [cmyk, setCmyk] = useState<number[] | null>(null);
  useEffect(() => {
    if (cor.model === "cmyk") return setCmyk([cor.c, cor.m, cor.y, cor.k].map((n) => n * 100));
    if (modelo !== "cmyk") return;
    let vivo = true;
    void import("./motor").then(({ motor }) => motor.ler<{ values: number[] }>("color.convert", { color: hex, to: "cmyk" })).then((r) => vivo && setCmyk(r.values.map((n) => n * 100)), () => undefined);
    return () => { vivo = false; };
  }, [cor, hex, modelo]);
  const escrever = () => {
    const h = `#${(escrito ?? "").trim().replace(/^#/, "")}`.toLowerCase();
    setEscrito(null);
    if (/^#[0-9a-f]{6}$/.test(h) && h !== hex.toLowerCase()) onMudar(h);
  };
  return (
    <div className="vetor-escrever-cor">
      <Amostra nome={t("vt.p.cor")} hex={hex} onMudar={onMudar} />
      <select value={modelo} aria-label={t("vt.x.modelo")} onChange={(e) => setModelo(e.target.value as Modelo)}><option value="hex">HEX</option><option value="rgb">RGB</option><option value="cmyk">CMYK</option></select>
      {modelo === "hex" && <input className="vetor-hex" aria-label="HEX" value={escrito ?? hex.toUpperCase()} maxLength={7} onChange={(e) => setEscrito(e.target.value)} onBlur={escrever} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />}
      {modelo === "rgb" && <div className="vetor-canais">{["R", "G", "B"].map((n, i) => <Numero key={n} nome={n} valor={rgb[i]} min={0} max={255} onMudar={(v) => onMudar(emHex(rgb.map((x, j) => (j === i ? v : x))))} />)}</div>}
      {modelo === "cmyk" && cmyk && (
        <div className="vetor-canais">
          {["C", "M", "Y", "K"].map((n, i) => (
            <Numero key={n} nome={n} valor={Math.round(cmyk[i] * 10) / 10} min={0} max={100} onMudar={(v) => {
              const [c, m, y, k] = cmyk.map((x, j) => (j === i ? v : x) / 100);
              onMudar({ model: "cmyk", c, m, y, k });
            }} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Uma tinta inteira: nenhuma, lisa ou gradiente. */
export function EscolherTinta({ traco, tinta, varias, daMarca }: { traco: boolean; tinta: Tinta; varias: boolean; daMarca: CorDaMarca[] }) {
  const { t } = useLingua();
  const comando = traco ? "paint.setStroke" : "paint.setFill";
  const [ponto, setPonto] = useState(0);
  const tipo = tinta.type === "gradient" ? tinta.gradient.kind.toLowerCase() : tinta.type;
  const mudar = (color: unknown) => void fazer(comando, { color });
  const editar = (p: Record<string, unknown>) => void fazer("paint.editGradient", { stroke: traco, ...p });
  const pontos = tinta.type === "gradient" ? tinta.gradient.stops : [];
  const i = Math.min(ponto, pontos.length - 1);
  const mandar = (v: (Omit<PontoDoGradiente, "color"> & { color: unknown })[]) => editar({ stops: v.map((s) => ({ offset: s.offset, color: s.color, opacity: s.opacity ?? 1, midpoint: s.midpoint ?? 0.5 })) });
  const escolher = (v: string) => {
    if (v === "none") return void fazer(comando, { none: true });
    if (v === "solid") return mudar(hexDe(tinta) ?? "#000000");
    const cor = hexDe(tinta) ?? "#000000";
    editar({ kind: v, ...(tinta.type !== "gradient" && { stops: [{ offset: 0, color: cor }, { offset: 1, color: "#ffffff" }] }) });
  };
  return (
    <div className="vetor-tinta">
      <label className="foto-campo">
        <span>{varias ? t("vt.g.varias_cores") : t(traco ? "vt.p.traco" : "vt.p.preenchimento")}</span>
        <select value={tipo} onChange={(e) => escolher(e.target.value)} data-tinta={traco ? "traco" : "preenchimento"}>
          <option value="none">{t("vt.x.nenhum")}</option><option value="solid">{t("vt.x.cor_lisa")}</option><option value="linear">{t("vt.x.linear")}</option><option value="radial">{t("vt.x.radial")}</option>
          {!["none", "solid", "linear", "radial"].includes(tipo) && <option value={tipo}>{tipo === "pattern" ? t("vt.sub.padrao") : t("vt.x.outro")}</option>}
        </select>
      </label>
      {tinta.type === "solid" && <EscreverCor cor={tinta.color} onMudar={mudar} />}
      {tinta.type === "gradient" && pontos.length > 0 && (
        <>
          <div className="vetor-gradiente" style={{ background: fundoDe({ ...tinta, gradient: { ...tinta.gradient, kind: "linear" } }) }}>
            {pontos.map((s, j) => <button key={j} type="button" aria-pressed={j === i} aria-label={`${t("vt.p.cor")} ${j + 1}`} style={{ left: `${s.offset * 100}%`, background: s.color.hex }} onClick={() => setPonto(j)} />)}
          </div>
          <EscreverCor cor={pontos[i].color} onMudar={(c) => mandar(pontos.map((s, j) => (j === i ? { ...s, color: c } : s)))} />
          <div className="vetor-dois">
            <Numero nome={t("vt.x.posicao")} unidade="%" valor={pontos[i].offset * 100} min={0} max={100} onMudar={(v) => mandar(pontos.map((s, j) => (j === i ? { ...s, offset: v / 100 } : s)))} />
            <Numero nome={t("vt.x.opacidade")} unidade="%" valor={(pontos[i].opacity ?? 1) * 100} min={0} max={100} onMudar={(v) => mandar(pontos.map((s, j) => (j === i ? { ...s, opacity: v / 100 } : s)))} />
            {tipo === "linear" && <Numero nome={t("vt.x.angulo")} unidade="°" valor={tinta.angle ?? 0} onMudar={(v) => editar({ angle: v })} />}
          </div>
          <div className="foto-linha">
            <button type="button" className="botao botao-secundario" onClick={() => {
              const a = pontos[i];
              const b = pontos[i + 1] ?? pontos[i - 1] ?? a;
              mandar([...pontos, { ...a, offset: (a.offset + b.offset) / 2 }].sort((x, y) => x.offset - y.offset));
            }}>{t("vt.x.juntar_cor")}</button>
            <button type="button" className="botao botao-secundario" disabled={pontos.length < 3} onClick={() => mandar(pontos.filter((_, j) => j !== i))}>{t("vt.x.tirar_cor")}</button>
            <button type="button" className="botao botao-secundario" onClick={() => mandar(pontos.map((s) => ({ ...s, offset: 1 - s.offset })).reverse())}>{t("vt.x.inverter_gradiente")}</button>
          </div>
        </>
      )}
      <div className="foto-amostras">
        <button type="button" className="vetor-sem-cor" title={t("vt.x.nenhum")} aria-label={t("vt.x.nenhum")} aria-pressed={tinta.type === "none"} onClick={() => escolher("none")} />
        {[...daMarca, { nome: "#FFFFFF", hex: "#FFFFFF" }, { nome: "#000000", hex: "#000000" }].map((c) => <button key={c.hex + c.nome} type="button" title={c.nome} aria-label={c.nome} aria-pressed={tinta.type === "solid" && tinta.color.hex?.toUpperCase() === c.hex} style={{ background: c.hex }} onClick={() => mudar(c.hex)} />)}
      </div>
    </div>
  );
}
