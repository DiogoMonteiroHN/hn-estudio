// O separador «Camadas»: as camadas com os objectos dentro, as pranchetas e o histórico.
import { useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import { BotaoIc } from "../foto/campos";
import { Numero } from "./Janelas";
import { nomeVisivel, passoVisivel } from "./nomes";
import { Seccao } from "./Painel";
import { ajustarAoEcra, fazer, lerEstado, mudarVista, vetorAgora, type Estado } from "./trabalho";
import { ajustada, emMm, emPt } from "./vista";

interface No { id: number; name: string; kind: string; visible: boolean; locked: boolean; color?: string; children?: No[]; childCount?: number }
type Sitio = { id: number; place: "above" | "below" | "inside" };

export function Camadas({ estado }: { estado: Estado }) {
  const { t } = useLingua();
  const doc = estado.documento;
  const [abertas, setAbertas] = useState<Set<number>>(() => new Set((doc.layers as No[]).map((c) => c.id)));
  const [nome, setNome] = useState<{ id: number; v: string } | null>(null);
  const [alvo, setAlvo] = useState<Sitio | null>(null);
  const agora = useRef<Sitio | null>(null);
  const pega = useRef<{ id: number; y: number; mexeu: boolean } | null>(null);
  const escolhidos = new Set<number>(doc.selection);
  const camada = (id: number) => (doc.layers as No[]).some((c) => c.id === id);

  const porCima = (e: React.PointerEvent) => {
    const p = pega.current;
    if (!p || (!p.mexeu && Math.abs(e.clientY - p.y) < 6)) return;
    p.mexeu = true;
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-no]");
    const id = Number(el?.dataset.no);
    let novo: Sitio | null = null;
    if (el && id !== p.id) {
      const r = el.getBoundingClientRect();
      const y = (e.clientY - r.top) / r.height;
      novo = { id, place: el.dataset.dentro && y > 0.25 && y < 0.75 ? "inside" : y < 0.5 ? "above" : "below" };
    }
    agora.current = novo;
    setAlvo(novo);
  };
  const largar = () => {
    const [p, a] = [pega.current, agora.current];
    pega.current = agora.current = null;
    setAlvo(null);
    if (p?.mexeu && a) void fazer("layer.move", { ids: [p.id], target: a.id, place: a.place });
  };
  const propriedade = (c: No, p: Record<string, unknown>) => void fazer(c.kind === "Layer" || camada(c.id) ? "layer.setProps" : "object.setProps", { ids: [c.id], ...p });
  const escolher = (c: No, juntar: boolean) => {
    if (c.kind === "Layer") return void fazer("layer.setCurrent", { id: c.id });
    void fazer("select.set", { ids: juntar ? (escolhidos.has(c.id) ? [...escolhidos].filter((i) => i !== c.id) : [...escolhidos, c.id]) : [c.id] });
  };

  const linha = (c: No, nivel: number): JSX.Element => {
    const filhos = c.children ?? [];
    const tem = filhos.length > 0 || !!c.childCount;
    const aberta = abertas.has(c.id);
    return (
      <li key={c.id} role="none">
        <div
          role="treeitem" aria-selected={escolhidos.has(c.id) || doc.currentLayer === c.id} aria-expanded={tem ? aberta : undefined} tabIndex={0} data-no={c.id} data-dentro={c.children ? 1 : undefined}
          className={`vetor-no ${c.visible ? "" : "escondida"} ${alvo?.id === c.id ? `largar-${alvo.place === "inside" ? "into" : alvo.place}` : ""}`} style={{ paddingLeft: 2 + nivel * 12 }}
          title={doc.currentLayer === c.id ? t("vt.g.camada_actual") : undefined}
          onPointerDown={(e) => {
            if (e.button !== 0 || (e.target as Element).closest("button, input")) return;
            pega.current = { id: c.id, y: e.clientY, mexeu: false };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={porCima}
          onPointerUp={(e) => { const clique = pega.current && !pega.current.mexeu; largar(); if (clique) escolher(c, e.shiftKey || e.ctrlKey || e.metaKey); }}
          onPointerCancel={() => { pega.current = agora.current = null; setAlvo(null); }}
          onDoubleClick={() => setNome({ id: c.id, v: nomeVisivel(t, c.name) })}
          onKeyDown={(e) => { if (e.target === e.currentTarget) { if (e.key === "Enter") escolher(c, false); if (e.key === "F2") setNome({ id: c.id, v: nomeVisivel(t, c.name) }); } }}
        >
          <button type="button" className="vetor-abre" tabIndex={-1} style={{ visibility: tem ? "visible" : "hidden" }} aria-label={t(aberta ? "vt.x.fechar_grupo" : "vt.x.abrir_grupo")} onClick={() => setAbertas((s) => { const n = new Set(s); if (!n.delete(c.id)) n.add(c.id); return n; })}>{aberta ? "▾" : "▸"}</button>
          <BotaoIc n={c.visible ? "olho" : "olho_fechado"} nome={t(c.visible ? "f.esconder" : "f.mostrar", { nome: nomeVisivel(t, c.name) })} onClick={() => propriedade(c, { visible: !c.visible })} />
          <BotaoIc n="cadeado" nome={`${t("vt.x.trancar")}: ${nomeVisivel(t, c.name)}`} aria-pressed={c.locked} className={c.locked ? "" : "vetor-apagado"} onClick={() => propriedade(c, { locked: !c.locked })} />
          {c.color && <span className="vetor-cor-camada" style={{ background: c.color }} />}
          {nome?.id === c.id ? (
            <input autoFocus className="foto-nome cresce" aria-label={t("vt.x.nome")} value={nome.v} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setNome({ id: c.id, v: e.target.value })} onBlur={() => { if (nome.v.trim() && nome.v !== nomeVisivel(t, c.name)) propriedade(c, { name: nome.v.trim() }); setNome(null); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setNome(null); }} />
          ) : <span className="foto-camada-nome">{nomeVisivel(t, c.name)}</span>}
        </div>
        {aberta && tem && <ul role="group">{filhos.map((f) => linha(f, nivel + 1))}{(c.childCount ?? 0) > filhos.length && <li className="mut vetor-mais-nos">{t("vt.g.mais_objectos", { n: c.childCount! - filhos.length })}</li>}</ul>}
      </li>
    );
  };
  const actual = doc.currentLayer as number | null;
  const apagar = escolhidos.size ? () => void fazer("edit.clear") : () => void fazer("layer.delete", { ids: [actual] });
  return (
    <>
      <Seccao id="camadas" nome={t("vt.p.camadas")} accao={
        <span className="foto-linha">
          <BotaoIc n="mais" nome={t("vt.g.camada_nova")} onClick={() => void fazer("layer.new", { name: `${t("vt.g.camada_nova")} ${doc.layers.length + 1}` })} />
          <BotaoIc n="duplicar" nome={t("f.duplicar")} disabled={actual === null && !escolhidos.size} onClick={() => void (escolhidos.size ? fazer("edit.duplicate") : fazer("layer.duplicate", { ids: [actual] }))} />
          <BotaoIc n="lixo" nome={t("vt.x.apagar")} disabled={!escolhidos.size && (actual === null || doc.layers.length < 2)} onClick={apagar} />
        </span>
      }>
        <ul className="vetor-arvore" role="tree" aria-multiselectable="true" aria-label={t("vt.p.camadas")}>{(doc.layers as No[]).map((c) => linha(c, 0))}</ul>
      </Seccao>
      <Pranchetas estado={estado} />
      <Historico estado={estado} />
    </>
  );
}

function Pranchetas({ estado }: { estado: Estado }) {
  const { t } = useLingua();
  const [i, setI] = useState(0);
  const v = estado.documento.artboards as { name: string; x: number; y: number; width: number; height: number }[];
  const p = v[Math.min(i, v.length - 1)];
  const k = v.indexOf(p);
  if (!p) return null;
  const por = (x: Record<string, unknown>) => void fazer("artboard.setProps", { index: k, ...x });
  return (
    <Seccao id="pranchetas" nome={t("vt.p.pranchetas")} aberta={false} accao={
      <span className="foto-linha">
        <BotaoIc n="mais" nome={t("vt.x.novo")} onClick={() => void fazer("artboard.new", { side: "right", beside: k }).then(async (q) => { if (q) { setI(v.length); await lerEstado(); ajustarAoEcra(); } })} />
        <BotaoIc n="lixo" nome={t("vt.x.apagar")} disabled={v.length < 2} onClick={() => void fazer("artboard.delete", { index: k })} />
      </span>
    }>
      <ul className="vetor-lista">{v.map((a, j) => <li key={j}><button type="button" aria-pressed={j === k} onClick={() => { setI(j); mudarVista(ajustada(vetorAgora().vista, [a.x, a.y, a.x + a.width, a.y + a.height])); }}><span className="cresce">{nomeVisivel(t, a.name)}</span><span className="mut">{Math.round(emMm(a.width) * 10) / 10} × {Math.round(emMm(a.height) * 10) / 10} mm</span></button></li>)}</ul>
      <label className="foto-campo"><span>{t("vt.x.nome")}</span><input key={`${k}${p.name}`} className="vetor-escrito" defaultValue={nomeVisivel(t, p.name)} onBlur={(e) => e.target.value.trim() && e.target.value !== nomeVisivel(t, p.name) && por({ name: e.target.value.trim() })} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} /></label>
      <div className="vetor-dois">
        <Numero nome={t("vt.x.largura")} unidade="mm" min={1} valor={emMm(p.width)} onMudar={(n) => por({ width: emPt(n) })} />
        <Numero nome={t("vt.x.altura")} unidade="mm" min={1} valor={emMm(p.height)} onMudar={(n) => por({ height: emPt(n) })} />
        <Numero nome={t("vt.g.sangria")} unidade="mm" min={0} max={25} valor={emMm(Math.max(...estado.sangria))} onMudar={(n) => void fazer("document.setup", { bleed: emPt(n) })} />
      </div>
    </Seccao>
  );
}

/** Carregar num passo volta até lá, um «Desfazer» ou «Refazer» de cada vez. */
function Historico({ estado }: { estado: Estado }) {
  const { t, lingua } = useLingua();
  const [aIr, setAIr] = useState(false);
  const feitos = (estado.documento.history as string[]).slice(-30);
  const porRefazer = (estado.documento.redo as string[]).slice(0, 30);
  const ir = async (n: number) => {
    setAIr(true);
    for (let i = 0; i < Math.abs(n); i++) if (!(await fazer(n < 0 ? "edit.undo" : "edit.redo"))) break;
    setAIr(false);
  };
  return (
    <Seccao id="historico" nome={t("vt.p.historico")} aberta={false}>
      {feitos.length + porRefazer.length === 0 ? <p className="mut sem-espaco">{t("vt.g.sem_passos")}</p> : (
        <ol className="vetor-lista">
          {feitos.map((x, j) => <li key={`f${j}`}><button type="button" disabled={aIr} aria-pressed={j === feitos.length - 1} onClick={() => void ir(j - feitos.length + 1)}>{passoVisivel(t, lingua, x)}</button></li>)}
          {porRefazer.map((x, j) => <li key={`r${j}`}><button type="button" disabled={aIr} className="mut" onClick={() => void ir(j + 1)}>{passoVisivel(t, lingua, x)}</button></li>)}
        </ol>
      )}
    </Seccao>
  );
}
