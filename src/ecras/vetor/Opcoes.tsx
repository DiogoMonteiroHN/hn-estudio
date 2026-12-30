// O que se regula na ferramenta que está na mão. A lista vem do motor: o que ele diz que é sim ou não, número, ou uma de
// várias. O que é interno dele não se mostra.
import { useEffect, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import { PT, type Chave } from "../../lingua/textos";
import { ferramenta } from "./Ferramentas";
import { Numero } from "./Janelas";
import { nomeDaOpcao, Escolha } from "./Painel";
import { Amostra } from "./Cor";
import { emMilimetros, emPercentagem, mostrar, SO_NO_ESCOLHIDO, valoresDe } from "./escolhas";
import { corDeTingir, mudarOpcao, useVetor } from "./trabalho";
import { emMm, emPt } from "./vista";

/** Nestas a cor é a do contorno que se acende ao passar, não a que se pinta. */
const REALCE = new Set(["livePaintBucket", "livePaintSelection"]);

export function Opcoes() {
  const { t, lingua } = useLingua();
  const { ferramenta: id, estado } = useVetor();
  const [tinge, setTinge] = useState("#000000");
  const base = JSON.stringify(estado?.tintas.fill);
  useEffect(() => { if (id === "symbolStainer") void corDeTingir().then(setTinge); }, [id, base]);
  const f = ferramenta(id);
  // As opções são as da ferramenta de que o estado fala: a meio de uma troca ainda são as da outra.
  const op = estado?.ferramenta === id ? (estado.opcoes as Record<string, unknown> | null) : null;
  const linhas = Object.entries(op ?? {}).filter(([k, v]) => mostrar(id, k) && ["boolean", "number", "string"].includes(typeof v)).map(([k, v]) => {
    const nome = nomeDaOpcao(t, k === "color" && REALCE.has(id) ? "highlightColor" : k);
    const por = (x: unknown) => void mudarOpcao({ [k]: x });
    if (typeof v === "boolean") return <label key={k} className="foto-visto" data-opcao={k}><input type="checkbox" checked={v} onChange={(e) => por(e.target.checked)} />{nome}</label>;
    if (typeof v === "number") {
      const mm = emMilimetros(id, k);
      if (emPercentagem(id, k)) return <span key={k} data-opcao={k}><Numero nome={nome} unidade="%" min={0} max={100} valor={v * 100} onMudar={(n) => por(n / 100)} /></span>;
      return <span key={k} data-opcao={k}><Numero nome={nome} unidade={mm ? "mm" : ""} valor={mm ? emMm(v) : v} onMudar={(n) => por(mm ? emPt(n) : n)} /></span>;
    }
    if (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v)) return <span key={k} className="vetor-numero" data-opcao={k}><span>{nome}</span><Amostra nome={nome} hex={v} onMudar={por} /></span>;
    const de = valoresDe(id, k);
    return de ? <span key={k} data-opcao={k}><Escolha nome={nome} valor={String(v)} de={de.map((x) => [x, `vt.v.${x}` in PT ? t(`vt.v.${x}` as Chave) : x])} onMudar={por} /></span> : null;
  }).filter(Boolean);
  if (id === "symbolStainer") linhas.unshift(<span key="cor" className="vetor-numero" data-opcao="cor"><span>{t("vt.p.cor")}</span><Amostra nome={t("vt.p.cor")} hex={tinge} onMudar={(c) => void corDeTingir(c).then(setTinge)} /></span>);
  const falta = SO_NO_ESCOLHIDO.has(id) && estado?.documento.selection.length === 0;
  return (
    <div className="foto-opcoes" role="toolbar" aria-label={t("vt.p.opcoes")}>
      <b>{f?.nome[lingua]}</b>
      {falta && <span className="mut" role="status">{t("vt.g.escolhe_primeiro")}</span>}
      {linhas.length ? linhas : !falta && <span className="mut">{t("vt.g.sem_opcoes")}</span>}
    </div>
  );
}
