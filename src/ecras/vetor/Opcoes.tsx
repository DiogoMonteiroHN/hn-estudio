// O que se regula na ferramenta que está na mão. A lista vem do motor: o que ele diz que é sim ou não, número, ou uma de
// várias. O que é interno dele não se mostra.
import { useLingua } from "../../lingua/lingua";
import { PT, type Chave } from "../../lingua/textos";
import { ferramenta } from "./Ferramentas";
import { Numero } from "./Janelas";
import { nomeDaOpcao, Escolha } from "./Painel";
import { ESCOLHAS, ESCONDIDAS, MEDIDAS_EM_PT } from "./escolhas";
import { mudarOpcao, useVetor } from "./trabalho";

export function Opcoes() {
  const { t, lingua } = useLingua();
  const { ferramenta: id, estado } = useVetor();
  const f = ferramenta(id);
  // As opções são as da ferramenta de que o estado fala: a meio de uma troca ainda são as da outra.
  const op = estado?.ferramenta === id ? (estado.opcoes as Record<string, unknown> | null) : null;
  const linhas = Object.entries(op ?? {}).filter(([k, v]) => !ESCONDIDAS.has(k) && !ESCONDIDAS.has(`${id}.${k}`) && ["boolean", "number", "string"].includes(typeof v)).map(([k, v]) => {
    const nome = nomeDaOpcao(t, k);
    const por = (x: unknown) => void mudarOpcao({ [k]: x });
    if (typeof v === "boolean") return <label key={k} className="foto-visto" data-opcao={k}><input type="checkbox" checked={v} onChange={(e) => por(e.target.checked)} />{nome}</label>;
    if (typeof v === "number") return <span key={k} data-opcao={k}><Numero nome={nome} unidade={MEDIDAS_EM_PT.has(k) ? "pt" : ""} valor={v} onMudar={por} /></span>;
    const de = ESCOLHAS[`${id}.${k}`] ?? ESCOLHAS[k];
    return de ? <span key={k} data-opcao={k}><Escolha nome={nome} valor={String(v)} de={de.map((x) => [x, `vt.v.${x}` in PT ? t(`vt.v.${x}` as Chave) : x])} onMudar={por} /></span> : null;
  }).filter(Boolean);
  return (
    <div className="foto-opcoes" role="toolbar" aria-label={t("vt.p.opcoes")}>
      <b>{f?.nome[lingua]}</b>
      {linhas.length ? linhas : <span className="mut">{t("vt.g.sem_opcoes")}</span>}
    </div>
  );
}
