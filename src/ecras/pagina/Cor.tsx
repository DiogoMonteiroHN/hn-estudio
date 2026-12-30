// Escolher uma cor. Na Página a cor é sempre uma amostra do documento: muda-se num sítio e muda em todo o lado, e a gráfica
// recebe-a com o nome certo.
import { useState } from "react";
import { useLingua } from "../../lingua/lingua";
import { paraErro } from "../../motores/erro";
import { Botao } from "../base/componentes";
import { Amostra } from "../vetor/Cor";
import { Numero } from "../vetor/Janelas";
import { fraseDoErro, nomeDe } from "./mensagens";
import { tentar } from "./trabalho";
import type { Estado } from "./tipos";

export const fundoDaAmostra = (e: Estado, nome: string) => (nome === "[None]" ? undefined : (e.amostras.find((a) => a.nome === nome)?.hex ?? undefined));

/** Uma amostra nova, em HEX (ecrã) ou em CMYK (gráfica), com o nome que se quiser. */
export function CorNova({ estado, hex: de, feita }: { estado: Estado; hex?: string; feita: (amostra: string) => void }) {
  const { t } = useLingua();
  const [cmyk, setCmyk] = useState(false);
  const [hex, setHex] = useState(de ?? "#000000");
  const [tintas, setTintas] = useState([0, 0, 0, 100]);
  const [nome, setNome] = useState("");
  const [directa, setDirecta] = useState(false);
  const [falhou, setFalhou] = useState<string | null>(null);
  const criar = async () => {
    setFalhou(null);
    if (!cmyk && !/^#[0-9a-f]{6}$/i.test(hex)) return setFalhou(t("pg.cor_escrita"));
    const ja = !cmyk && !nome.trim() && !directa && estado.amostras.find((a) => a.hex?.toLowerCase() === hex.toLowerCase() && !a.nome.startsWith("["));
    if (ja) return feita(ja.nome);
    const [c, m, y, k] = tintas;
    const r = await tentar<{ name: string }>("swatch.create", { color: cmyk ? { c, m, y, k } : hex, ...(nome.trim() && { name: nome.trim() }), ...(directa && { spot: true }) });
    if ("feito" in r) feita(r.feito.name);
    else setFalhou(fraseDoErro(t, paraErro(r.erro)));
  };
  return (
    <form className="pagina-cor-nova" onSubmit={(e) => { e.preventDefault(); void criar(); }}>
      <div className="segmentos" role="group" aria-label={t("vt.x.modelo")}>{[false, true].map((x) => <button key={String(x)} type="button" aria-pressed={cmyk === x} onClick={() => setCmyk(x)}>{x ? "CMYK" : "HEX"}</button>)}</div>
      {cmyk ? <div className="vetor-canais">{["C", "M", "Y", "K"].map((n, i) => <Numero key={n} nome={n} min={0} max={100} valor={tintas[i]} onMudar={(v) => setTintas(tintas.map((x, j) => (j === i ? v : x)))} />)}</div>
        : <div className="pagina-cor-linha"><Amostra nome={t("vt.p.cor")} hex={/^#[0-9a-f]{6}$/i.test(hex) ? hex : "#000000"} onMudar={setHex} /><input className="vetor-hex" aria-label="HEX" maxLength={7} value={hex} onChange={(e) => setHex(e.target.value)} /></div>}
      <label className="foto-campo"><span>{t("vt.x.nome")}</span><input className="vetor-hex" value={nome} placeholder={t("vt.x.auto")} onChange={(e) => setNome(e.target.value)} /></label>
      <label className="foto-visto"><input type="checkbox" checked={directa} onChange={(e) => setDirecta(e.target.checked)} />{t("vt.x.directa")}</label>
      {falhou && <p className="aviso-erro sem-espaco" role="alert">{falhou}</p>}
      <Botao type="submit">{t("vt.g.criar")}</Botao>
    </form>
  );
}

export function EscolherAmostra({ nome, valor, estado, onMudar }: { nome: string; valor: string; estado: Estado; onMudar: (amostra: string) => void }) {
  const { t } = useLingua();
  const [nova, setNova] = useState(false);
  const hex = fundoDaAmostra(estado, valor);
  return (
    <div className="pagina-cor" data-cor={nome}>
      <label className="foto-campo"><span>{nome}</span>
        <span className="pagina-cor-linha">
          <span className={`vetor-quadrado ${hex ? "" : "vetor-sem-cor"}`} style={{ background: hex }} />
          <select value={valor} onChange={(e) => onMudar(e.target.value)} aria-label={nome}>
            {estado.amostras.map((a) => <option key={a.nome} value={a.nome}>{nomeDe(t, a.nome)}</option>)}
            {!estado.amostras.some((a) => a.nome === valor) && <option value={valor}>{valor ? nomeDe(t, valor) : "—"}</option>}
          </select>
          <button type="button" className="foto-ic" aria-expanded={nova} title={t("pg.cor_nova")} aria-label={`${nome}: ${t("pg.cor_nova")}`} onClick={() => setNova(!nova)}>+</button>
        </span>
      </label>
      {nova && <CorNova estado={estado} hex={hex} feita={(a) => { setNova(false); onMudar(a); }} />}
    </div>
  );
}
