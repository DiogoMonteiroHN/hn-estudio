// O que se regula na camada escolhida: opacidade, mistura e máscara em todas; e o que é próprio de cada tipo.
import { useEffect, useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import { encontrar } from "./geometria";
import { PINTAR_NA_MASCARA } from "./passos";
import { Botao } from "../base/componentes";
import type { CorDaMarca } from "../capa/marca";
import { Barra, BotaoIc, EscolherCor } from "./campos";
import { MISTURAS } from "./catalogo";
import type { Chave } from "../../lingua/textos";
import { ajusteDe, filtroDe, valoresDoAjuste } from "./ajustes";
import { Campos, valoresDosCampos, type Campo, type Valores } from "./campos-das-janelas";
import { Quadros } from "./Quadros";
import type { Camada, Documento, TextoDaCamada } from "./tipos";
import { motor } from "./motor";
import { emCurso, esperarPrevia, fazer, fotoAgora, novoGesto, previa } from "./trabalho";

const TRANCAS = [["transparency", "transparencia", "f.tk.transparencia"], ["pixels", "pixeis", "f.tk.pixeis"], ["position", "posicao", "f.tk.posicao"], ["all", "tudo", "f.tk.tudo"]] as const;
const ESTILOS_DO_DEGRADE: [string, Chave][] = [["linear", "f.op.deg.linear"], ["radial", "f.op.deg.radial"], ["angle", "f.op.deg.angular"], ["reflected", "f.op.deg.reflectido"], ["diamond", "f.op.deg.losango"]];
const DO_DEGRADE: Campo[] = [
  { t: "degrade", k: "stops", nome: "f.op.degrade", base: [[0, "#000000"], [1, "#FFFFFF"]] }, { t: "lista", k: "style", nome: "f.op.estilo", base: "linear", itens: ESTILOS_DO_DEGRADE },
  { t: "barra", k: "angle", nome: "f.op.angulo", min: -180, max: 180, base: 90, un: "°" }, { t: "barra", k: "scale", nome: "f.op.escala", min: 10, max: 300, base: 100, un: "%" }, { t: "sim", k: "reverse", nome: "f.sel.inverter", base: false },
];
const DO_PADRAO: Campo[] = [{ t: "padrao", k: "pattern", nome: "f.op.padrao", base: "Dots" }, { t: "barra", k: "scale", nome: "f.op.escala", min: 1, max: 1000, base: 100, un: "%" }, { t: "barra", k: "angle", nome: "f.op.angulo", min: -180, max: 180, base: 0, un: "°" }];

/** Os valores já com o que se mexeu e ainda não voltou do motor: mexer em dois seguidos não repõe o primeiro. */
function useACaminho(layer: number, valores: Valores): [() => Valores, (v: Valores) => Valores] {
  const p = useRef<{ layer: number; v: Valores }>();
  const agora = () => (emCurso() && p.current?.layer === layer ? { ...valores, ...p.current.v } : valores);
  return [agora, (v) => {
    const tudo = { ...agora(), ...v };
    p.current = { layer, v: tudo };
    return tudo;
  }];
}

export function Painel({ camada: c, doc, fontes, daMarca, focoNoTexto, aoFocar }: { camada: Camada; doc: Documento; fontes: string[]; daMarca: CorDaMarca[]; focoNoTexto: number; aoFocar: () => void }) {
  const { t } = useLingua();
  const layer = c.id;
  const props = (m: Record<string, unknown>, chave?: string, todas = false) => {
    // A opacidade e a mistura valem para todas as escolhidas; o nome e o resto, só para esta.
    const p = [{ id: "layer.setProps", params: { ...(todas && doc.seleccionadas.length > 1 ? { layers: doc.seleccionadas } : { layer }), ...m } }];
    return chave ? previa(chave, p) : fazer(...p);
  };
  const misturas = c.tipo === "grupo" ? [{ id: "Pass Through", nome: "f.mis.atravessar" as const }, ...MISTURAS] : MISTURAS;
  const ajuste = ajusteDe(c.ajuste?.tipo);
  const filtro = filtroDe(c.filtro?.comando);
  const valores = c.ajuste ? { ...valoresDosCampos(ajuste?.quadros.flatMap((q) => q.campos) ?? []), ...valoresDoAjuste(c.ajuste.valores) } : c.filtro ? { ...valoresDosCampos(filtro?.campos ?? []), ...c.filtro.valores } : {};
  const [agora, juntar] = useACaminho(layer, valores);
  const mudarAjuste = (v: Valores, chave: string, name?: string) => {
    juntar(v);
    void previa(chave, [{ id: "layer.setAdjustment", params: { layer, ...v } }, ...(name ? [{ id: "layer.setProps", params: { layer, name } }] : [])]);
  };
  // O filtro, ao contrário do ajuste, volta aos valores do motor no que não se mandar: vão todos.
  const mudarFiltro = (v: Valores, chave: string) => void previa(chave, [{ id: "layer.setFilterLayer", params: { layer, params: juntar(v) } }]);

  return (
    <section className="foto-painel foto-painel-campos" aria-label={c.nome}>
      <Nome key={`nome${c.id}`} camada={c} mudar={(name) => void props({ name })} />
      {!c.fundo && (
        <div className="foto-linha foto-trancas" role="group" aria-label={t("f.trancada")}>
          {TRANCAS.map(([k, nosso, nome]) => <BotaoIc key={k} n={`tranca_${nosso}`} nome={t(nome)} aria-pressed={c.trancas[nosso]} onClick={() => void props({ locks: { [k]: !c.trancas[nosso] } })} />)}
          {c.trancada && !Object.values(c.trancas).some(Boolean) && <span className="mut">{t("f.trancada")}</span>}
        </div>
      )}

      {c.ajuste && (ajuste ? <Quadros key={`ajuste${c.id}`} ajuste={ajuste} valores={valores} daMarca={daMarca} mudar={mudarAjuste} agora={agora} nomeDoLut={c.nome} /> : <p className="mut sem-espaco">{t("f.ajuste_de_fora")}</p>)}
      {c.filtro && (filtro ? <Campos key={`filtro${c.id}`} campos={filtro.campos} valores={valores} daMarca={daMarca} mudar={mudarFiltro} agora={agora} /> : <p className="mut sem-espaco">{t("f.ajuste_de_fora")}</p>)}
      {c.texto && <Texto key={`texto${c.id}`} layer={layer} texto={c.texto} fontes={fontes} daMarca={daMarca} foco={focoNoTexto} aoFocar={aoFocar} />}
      {c.tipo === "cor" && c.cor && <EscolherCor nome={t("f.cor")} cor={c.cor} daMarca={daMarca} onMudar={(color, k) => void previa(k, [{ id: "layer.fill.solidColor.set", params: { layer, color } }])} />}
      {c.preenchimento?.tipo === "degrade" && <DegradeDaCamada key={`degrade${c.id}`} layer={layer} revisao={doc.revisao} daMarca={daMarca} />}
      {c.preenchimento?.tipo === "padrao" && <Campos campos={DO_PADRAO} valores={{ pattern: c.preenchimento.nome, scale: Math.round(c.preenchimento.escala * 100), angle: Math.round(c.preenchimento.angulo) }} daMarca={daMarca} mudar={(v, k) => void previa(k, [{ id: "layer.fill.pattern.set", params: { layer, ...v } }])} />}
      {c.tipo === "forma" && <Forma camada={c} daMarca={daMarca} />}

      <Barra id="opacidade" nome={t("f.opacidade")} valor={Math.round(c.opacidade * 100)} min={0} max={100} base={100} unidade="%" onMudar={(v, k) => void props({ opacity: v / 100 }, k, true)} />
      {!c.ajuste && c.tipo !== "grupo" && <Barra id="enchimento" nome={t("f.pr.enchimento")} valor={Math.round(c.enchimento * 100)} min={0} max={100} base={100} unidade="%" onMudar={(v, k) => void props({ fill: v / 100 }, k, true)} />}
      <label className="foto-campo">
        <span>{t("f.mistura")}</span>
        <select data-opcao="mistura" value={c.mistura} onChange={(e) => void props({ blend: e.target.value }, undefined, true)}>
          {misturas.map((m) => <option key={m.id} value={m.id}>{t(m.nome)}</option>)}
          {!misturas.some((m) => m.id === c.mistura) && <option value={c.mistura}>{c.mistura}</option>}
        </select>
      </label>
      {!c.fundo && <label className="foto-visto"><input type="checkbox" checked={c.recortada} onChange={() => void fazer({ id: c.recortada ? "layer.releaseClippingMask" : "layer.createClippingMask", params: { layer } })} />{t("f.recortada")}</label>}

      {!c.fundo && (
        <div className="foto-linha foto-mascara">
          <span className="cresce">{t("f.mascara")}</span>
          {c.mascara === null ? (
            <Botao onClick={() => void fazer({ id: doc.seleccao ? "layer.layerMask.revealSelection" : "layer.layerMask.revealAll", params: { layer } }, PINTAR_NA_MASCARA)}>{t(doc.seleccao ? "f.mascara.da_seleccao" : "f.mascara.criar")}</Botao>
          ) : (
            <>
              <Botao aria-pressed={doc.alvoMascara} title={t("f.mascara.pintar.sobre")} onClick={() => void fazer({ id: "channel.target", params: { channel: doc.alvoMascara ? "composite" : "mask" } })}>{t("f.mascara.pintar")}</Botao>
              <Botao onClick={() => void fazer({ id: "layer.layerMask.enabled", params: { layer, enabled: !c.mascara } })}>{t(c.mascara ? "f.mascara.desligar" : "f.mascara.ligar")}</Botao>
              <Botao onClick={() => void fazer({ id: "layer.layerMask.delete", params: { layer } })}>{t("f.apagar")}</Botao>
            </>
          )}
        </div>
      )}
      {c.mascara !== null && (
        <>
          <Barra id="mascara_densidade" nome={t("f.pr.ms.densidade")} valor={Math.round((c.mascaraDensidade ?? 1) * 100)} min={0} max={100} base={100} unidade="%" onMudar={(v, k) => void previa(k, [{ id: "layer.layerMask.edit", params: { layer, density: v } }])} />
          <Barra id="mascara_esbater" nome={t("f.op.esbater")} valor={Math.round(c.mascaraEsbater ?? 0)} min={0} max={1000} base={0} unidade=" px" curva onMudar={(v, k) => void previa(k, [{ id: "layer.layerMask.edit", params: { layer, feather: v } }])} />
          <label className="foto-visto"><input type="checkbox" data-opcao="mascara_presa" checked={!!c.mascaraPresa} onChange={(e) => void fazer({ id: "layer.layerMask.linked", params: { layer, linked: e.target.checked } })} />{t("f.pr.ms.presa")}</label>
        </>
      )}
    </section>
  );
}

/** As cores de um degradê não vêm no estado: num PSD são centenas. Pedem-se quando ele está escolhido. */
function DegradeDaCamada({ layer, revisao, daMarca }: { layer: number; revisao: number; daMarca: CorDaMarca[] }) {
  const [v, setV] = useState<Valores | null>(null);
  useEffect(() => {
    let vivo = true;
    // O estado chega antes de a fila do motor acabar. Se entretanto entrou outro gesto, a revisão dele volta a pedir.
    void esperarPrevia().then(() => (vivo && !emCurso() ? motor.consultar<Valores>("gradient.fill.get", { layer }) : null)).then((x) => x && vivo && setV({ ...x, stops: (x.stops as [number, string][]).map(([em, c]) => [em, c.slice(0, 7).toUpperCase()]) }), () => undefined);
    return () => { vivo = false; };
  }, [layer, revisao]);
  if (!v) return null;
  return <Campos campos={DO_DEGRADE} valores={v} daMarca={daMarca} mudar={(m, k) => { setV({ ...v, ...m }); void previa(k, [{ id: "gradient.fill.set", params: { layer, ...m, ...(m.stops ? { method: "classic", smoothness: 0 } : {}) } }]); }} />;
}

function Forma({ camada: c, daMarca }: { camada: Camada; daMarca: CorDaMarca[] }) {
  const { t } = useLingua();
  const f = c.forma;
  const mudar = (m: Record<string, unknown>, k?: string) => {
    const p = [{ id: "shape.edit", params: { layer: c.id, ...m } }];
    void (k ? previa(k, p) : fazer(...p));
  };
  return (
    <>
      <label className="foto-visto"><input type="checkbox" data-opcao="forma_cheia" checked={!f?.semCor} onChange={(e) => mudar({ fill: e.target.checked ? "#E60F7D" : null })} />{t("f.op.encher")}</label>
      {!f?.semCor && <EscolherCor nome={t("f.cor")} cor={c.cor ?? "#808080"} daMarca={daMarca} onMudar={(fill, k) => mudar({ fill }, k)} />}
      <label className="foto-visto"><input type="checkbox" data-opcao="forma_traco" checked={!!f?.traco} onChange={(e) => mudar({ stroke: e.target.checked ? { width: 4, color: "#17171C", align: "inside" } : null })} />{t("f.ef.stroke")}</label>
      {f?.traco && (
        <>
          <Barra id="traco_largura" nome={t("f.op.espessura")} valor={Math.round(f.traco.largura)} min={1} max={Math.max(100, Math.ceil(f.traco.largura))} unidade=" px" onMudar={(width, k) => mudar({ stroke: { width } }, k)} />
          <EscolherCor nome={t("f.cor")} cor={f.traco.cor ?? "#808080"} daMarca={daMarca} onMudar={(color, k) => mudar({ stroke: { color } }, k)} />
          <label className="foto-campo"><span>{t("f.ef.posicao")}</span><select data-opcao="traco_onde" value={f.traco.alinhar.toLowerCase()} onChange={(e) => mudar({ stroke: { align: e.target.value } })}>{([["inside", "f.op.dentro"], ["center", "f.op.ao_centro"], ["outside", "f.op.fora"]] as const).map(([id, n]) => <option key={id} value={id}>{t(n)}</option>)}</select></label>
        </>
      )}
    </>
  );
}

function Nome({ camada, mudar }: { camada: Camada; mudar: (nome: string) => void }) {
  const { t } = useLingua();
  const [v, setV] = useState(camada.nome);
  useEffect(() => setV(camada.nome), [camada.nome]);
  const gravar = () => (v.trim() && v !== camada.nome ? mudar(v.trim()) : setV(camada.nome));
  return <input className="foto-nome" aria-label={t("f.nome")} value={v} maxLength={120} onChange={(e) => setV(e.target.value)} onBlur={gravar} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />;
}

/** Aumenta a caixa para baixo até caber tudo, num passo só do histórico. */
async function crescerCaixa(layer: number) {
  const chave = novoGesto("caixa");
  for (let i = 0; i < 12; i++) {
    const x = encontrar(fotoAgora().doc?.camadas ?? [], layer)?.texto;
    const caixa = (x?.caixa as { Box?: { x: number; y: number; width: number; height: number } } | undefined)?.Box;
    if (!x?.naoCabe || !caixa) return;
    await previa(chave, [{ id: "type.edit", params: { layer, box: [caixa.x, caixa.y, caixa.width, caixa.height + Math.max(caixa.height * 0.25, x.tamanho * 1.2)], transform: x.matriz } }]);
    await esperarPrevia();
  }
}

const PESOS = [400, 500, 600, 700, 800, 900];
function Texto({ layer, texto: x, fontes, daMarca, foco, aoFocar }: { layer: number; texto: TextoDaCamada; fontes: string[]; daMarca: CorDaMarca[]; foco: number; aoFocar: () => void }) {
  const { t } = useLingua();
  const area = useRef<HTMLTextAreaElement>(null);
  const [escrito, setEscrito] = useState(x.texto);
  const chave = useRef("");
  useEffect(() => { if (document.activeElement !== area.current) setEscrito(x.texto); }, [x.texto]);
  useEffect(() => {
    if (!foco) return;
    area.current?.focus();
    area.current?.select();
    aoFocar(); // uma vez por pedido: escolher depois a camada na lista não pode roubar o teclado
  }, [foco]);
  const estilo = (m: Record<string, unknown>, k?: string) => {
    const p = [{ id: "type.setStyle", params: { layer, ...m } }];
    void (k ? previa(k, p) : fazer(...p));
  };
  const [pesos, setPesos] = useState<number[]>([]);
  useEffect(() => {
    let vivo = true;
    motor.pesos(x.familia).then((p) => vivo && setPesos(p.pesos), () => undefined);
    return () => { vivo = false; };
  }, [x.familia]);
  const familias = fontes.includes(x.familia) ? fontes : [x.familia, ...fontes];
  const entrelinha = Math.round(((x.entrelinha ?? x.tamanho * 1.2) / x.tamanho) * 100);
  return (
    <>
      <textarea
        ref={area} className="campo foto-texto" aria-label={t("f.fer.texto")} rows={3} value={escrito}
        onFocus={() => (chave.current = `texto#${layer}#${Date.now()}`)}
        onChange={(e) => {
          setEscrito(e.target.value);
          void previa(chave.current, [{ id: "type.edit", params: { layer, text: e.target.value } }]);
        }}
      />
      {x.naoCabe && <div className="foto-nao-cabe" role="status"><span>{t("f.texto.nao_cabe")}</span>{typeof x.caixa === "object" && x.caixa !== null && "Box" in x.caixa && !x.vertical && <Botao onClick={() => void crescerCaixa(layer)}>{t("f.texto.crescer")}</Botao>}</div>}
      <label className="foto-campo"><span>{t("f.letra")}</span>
        <select value={x.familia} onChange={(e) => estilo({ font: e.target.value })}>{familias.map((f) => <option key={f}>{f}</option>)}</select>
      </label>
      <label className="foto-campo"><span>{t("f.peso")}</span>
        <select value={x.peso ?? 400} onChange={(e) => estilo({ weight: Number(e.target.value) })}>
          {[...new Set([...pesos, x.peso ?? 400])].sort((a, b) => a - b).map((p) => <option key={p} value={p}>{PESOS.includes(p) ? t(`f.peso.${p}` as "f.peso.400") : p}</option>)}
        </select>
      </label>
      <Barra nome={t("f.tamanho")} valor={Math.round(x.tamanho)} min={8} max={Math.max(400, Math.ceil(x.tamanho))} unidade=" px" onMudar={(v, k) => estilo({ size: v / x.escala, ...(x.entrelinha !== null && { leading: (x.entrelinha * v) / x.tamanho / x.escala }) }, k)} />
      <Barra nome={t("f.entrelinha")} valor={entrelinha} min={70} max={250} base={120} unidade="%" onMudar={(v, k) => estilo({ leading: ((v / 100) * x.tamanho) / x.escala }, k)} />
      <Barra nome={t("f.espaco")} valor={x.espaco ?? 0} min={-100} max={500} base={0} onMudar={(v, k) => estilo({ tracking: v }, k)} />
      <div className="segmentos" role="group" aria-label={t("f.alinhar")}>
        {(["left", "center", "right", "justify"] as const).map((a) => <button key={a} type="button" data-valor={a} aria-pressed={x.alinhar === a} onClick={() => estilo({ align: a })}>{t(a === "justify" ? "f.pr.justificar" : `f.alinhar.${a}`)}</button>)}
      </div>
      <EscolherCor nome={t("f.cor")} cor={x.cor ?? "#17171C"} daMarca={daMarca} onMudar={(color, k) => estilo({ color }, k)} />
      <details><summary>{t("f.pr.caracter")}</summary>
        <div className="foto-painel-campos">
          {([["fauxBold", x.falsoNegrito, "f.pr.negrito"], ["fauxItalic", x.falsoItalico, "f.pr.italico"], ["underline", x.sublinhado, "f.pr.sublinhado"], ["strikethrough", x.riscado, "f.pr.riscado"]] as const).map(([k, ligado, nome]) => <label key={k} className="foto-visto"><input type="checkbox" data-opcao={k} checked={ligado} onChange={(e) => estilo({ [k]: e.target.checked })} />{t(nome)}</label>)}
          <label className="foto-visto"><input type="checkbox" data-opcao="caps" checked={x.maiusculas === "AllCaps"} onChange={(e) => estilo({ caps: e.target.checked ? "all" : "normal" })} />{t("f.pr.maiusculas")}</label>
          <label className="foto-visto"><input type="checkbox" data-opcao="smallcaps" checked={x.maiusculas === "SmallCaps"} onChange={(e) => estilo({ caps: e.target.checked ? "small" : "normal" })} />{t("f.pr.versaletes")}</label>
          <Barra id="subida" nome={t("f.pr.subida")} valor={Math.round(x.subida)} min={-200} max={200} base={0} unidade=" px" onMudar={(v, k) => estilo({ baselineShift: v / x.escala }, k)} />
          <Barra id="larguraDaLetra" nome={t("f.pr.largura")} valor={Math.round(x.larguraDaLetra * 100)} min={10} max={300} base={100} unidade="%" onMudar={(v, k) => estilo({ horizontalScale: v }, k)} />
          <Barra id="alturaDaLetra" nome={t("f.pr.altura")} valor={Math.round(x.alturaDaLetra * 100)} min={10} max={300} base={100} unidade="%" onMudar={(v, k) => estilo({ verticalScale: v }, k)} />
        </div>
      </details>
      <details><summary>{t("f.pr.paragrafo")}</summary>
        <div className="foto-painel-campos">
          {([["firstLineIndent", x.paragrafo.primeira, "f.pr.primeira"], ["startIndent", x.paragrafo.esquerda, "f.pr.margem_e"], ["endIndent", x.paragrafo.direita, "f.pr.margem_d"], ["spaceBefore", x.paragrafo.antes, "f.pr.antes"], ["spaceAfter", x.paragrafo.depois, "f.pr.depois"]] as const).map(([k, v, nome]) => <Barra key={k} id={k} nome={t(nome)} valor={Math.round(v)} min={0} max={400} base={0} unidade=" px" onMudar={(n, chave) => estilo({ [k]: n / x.escala }, chave)} />)}
          <label className="foto-visto"><input type="checkbox" data-opcao="hyphenate" checked={x.paragrafo.hifenizar} onChange={(e) => estilo({ hyphenate: e.target.checked })} />{t("f.pr.hifenizar")}</label>
        </div>
      </details>
    </>
  );
}
