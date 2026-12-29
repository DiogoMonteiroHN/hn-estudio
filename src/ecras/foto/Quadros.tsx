// O que se regula num ajuste de cor, igual na camada de ajuste e na janela do mesmo ajuste feito directamente na imagem.
import { useEffect, useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import type { Chave } from "../../lingua/textos";
import type { CorDaMarca } from "../capa/marca";
import { LUTS, type Ajuste } from "./ajustes";
import { Campos, type Valores } from "./campos-das-janelas";
import { Curvas } from "./Curvas";
import { motor } from "./motor";
import { esperarPrevia, fotoAgora, novoGesto, versaoDe } from "./trabalho";

const TABELA_MAX = 12 * 1024 * 1024;

export function Quadros({ ajuste, valores, daMarca, mudar, agora, nomeDoLut }: {
  ajuste: Ajuste; valores: Valores; daMarca: CorDaMarca[]; mudar: (v: Valores, chave: string, nome?: string) => void; agora?: () => Valores;
  /** O motor não diz que aspecto pronto está posto; numa camada, é o nome dela. */
  nomeDoLut?: string;
}) {
  const { t } = useLingua();
  const [qual, setQual] = useState(0);
  const [recado, setRecado] = useState<Chave | null>(null);
  if (ajuste.especial === "curvas") return <Curvas valores={valores} onMudar={mudar} />;
  if (ajuste.especial === "lut") {
    const posto = (valores.lut as string | undefined) ?? LUTS.find(([, n]) => t(n) === nomeDoLut)?.[0] ?? "";
    return (
      <>
        <label className="foto-campo"><span>{t("f.lut.aspecto")}</span>
          <select data-opcao="lut" value={valores.data ? "" : posto} onChange={(e) => mudar({ lut: e.target.value, data: undefined }, novoGesto("lut"), t(LUTS.find(([id]) => id === e.target.value)![1]))}>
            {(!posto || !!valores.data) && <option value="" disabled>{nomeDoLut ?? t("f.lut.de_ficheiro")}</option>}
            {LUTS.map(([id, n]) => <option key={id} value={id}>{t(n)}</option>)}
          </select>
        </label>
        <label className="botao botao-secundario foto-ficheiro">{t("f.lut.abrir")}
          <input type="file" accept=".cube" data-opcao="lut_ficheiro" onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            if (f.size > TABELA_MAX) return setRecado("f.lut.grande");
            setRecado(null);
            mudar({ data: await f.text(), lut: undefined }, novoGesto("lut"), f.name.replace(/\.cube$/i, ""));
          }} />
        </label>
        {recado && <p className="aviso-erro" role="alert">{t(recado)}</p>}
      </>
    );
  }
  const q = ajuste.quadros[Math.min(qual, ajuste.quadros.length - 1)];
  if (!q) return null;
  return (
    <>
      {ajuste.quadros.length > 1 && (ajuste.quadros.length <= 4
        ? <div className="segmentos">{ajuste.quadros.map((x, i) => <button key={i} type="button" data-quadro={i} aria-pressed={qual === i} onClick={() => setQual(i)}>{t(x.nome!)}</button>)}</div>
        : <label className="foto-campo"><span>{t("f.op.zona")}</span><select data-opcao="quadro" value={qual} onChange={(e) => setQual(Number(e.target.value))}>{ajuste.quadros.map((x, i) => <option key={i} value={i}>{t(x.nome!)}</option>)}</select></label>)}
      {ajuste.especial === "niveis" && <Histograma so={[3, 0, 1, 2][qual]} />}
      <Campos key={qual} campos={q.campos} valores={valores} daMarca={daMarca} mudar={mudar} agora={agora} />
    </>
  );
}

const CORES = ["#e0444f", "#1f9d61", "#3d6ff0", "currentColor"];
const NOMES: Chave[] = ["f.cn.vermelho", "f.cn.verde", "f.cn.azul", "f.hi.luz"];
/** Quantos píxeis há de cada tom. Sem `so`, as três cores e a luminosidade juntas, com a média e o desvio. */
export function Histograma({ so }: { so?: number }) {
  const { t } = useLingua();
  const [h, setH] = useState<number[][] | null>(null);
  const lida = useRef("");
  const doc = fotoAgora().doc;
  const versao = doc ? versaoDe(doc) : "";
  useEffect(() => {
    let vivo = true;
    // Conta a imagem inteira: só quando se pára de mexer.
    const r = setTimeout(() => void esperarPrevia().then(() => motor.histograma()).then((x) => { if (vivo) { lida.current = versao; setH(x); } }, () => undefined), lida.current ? 250 : 0);
    return () => { vivo = false; clearTimeout(r); };
  }, [versao]);
  const canais = so === undefined ? [0, 1, 2, 3] : [so];
  // Um fundo liso é uma coluna que achatava o resto: mede-se pela maior depois de tirar as pontas.
  const topo = h ? Math.max(1, ...canais.flatMap((c) => [...h[c]].sort((a, b) => b - a).slice(3, 4))) : 1;
  const linha = (c: number) => `M0 100${h![c].map((n, x) => `L${x} ${100 - Math.min(1, n / topo) * 98}`).join("")}L255 100Z`;
  const luz = h?.[3];
  const total = luz?.reduce((a, b) => a + b, 0) || 1;
  const media = luz ? luz.reduce((a, n, x) => a + n * x, 0) / total : 0;
  const desvio = luz ? Math.sqrt(luz.reduce((a, n, x) => a + n * (x - media) ** 2, 0) / total) : 0;
  return (
    <div className="foto-histograma" data-lido={h ? lida.current : undefined}>
      <svg viewBox="0 0 255 100" preserveAspectRatio="none" role="img" aria-label={t("f.hi.ver")}>
        {h && canais.map((c) => <path key={c} d={linha(c)} fill={CORES[c]} opacity={so === undefined ? (c === 3 ? 0.25 : 0.5) : 0.7} />)}
      </svg>
      {so === undefined && h && <p className="mut pequeno sem-espaco">{canais.slice(0, 3).map((c) => <span key={c}><i style={{ background: CORES[c] }} />{t(NOMES[c])} </span>)}<br />{t("f.hi.media", { m: media.toFixed(1), d: desvio.toFixed(1) })}</p>}
    </div>
  );
}
