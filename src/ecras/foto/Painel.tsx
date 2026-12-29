// O que se regula na camada escolhida: opacidade, mistura e máscara em todas; e o que é próprio de cada tipo.
import { useEffect, useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import { Botao } from "../base/componentes";
import type { CorDaMarca } from "../capa/marca";
import { Barra, EscolherCor } from "./campos";
import { Curvas } from "./Curvas";
import { MISTURAS } from "./catalogo";
import { AJUSTES, BRILHO, FILTROS, type Botao as BotaoDoAjuste } from "./ferramentas";
import type { Camada, Documento, TextoDaCamada } from "./tipos";
import { motor } from "./motor";
import { emCurso, fazer, previa } from "./trabalho";

const numero = (v: unknown, base: number) => (typeof v === "number" ? v : base);

export function Painel({ camada: c, doc, fontes, daMarca, focoNoTexto, aoFocar }: { camada: Camada; doc: Documento; fontes: string[]; daMarca: CorDaMarca[]; focoNoTexto: number; aoFocar: () => void }) {
  const { t } = useLingua();
  const layer = c.id;
  const props = (m: Record<string, unknown>, chave?: string) => {
    const p = [{ id: "layer.setProps", params: { layer, ...m } }];
    return chave ? previa(chave, p) : fazer(...p);
  };
  const misturas = c.tipo === "grupo" ? [{ id: "Pass Through", nome: "f.mis.atravessar" as const }, ...MISTURAS] : MISTURAS;
  const botoes = (lista: BotaoDoAjuste[], valores: Record<string, unknown>, mudar: (v: Record<string, unknown>, chave: string) => void) => {
    // Só vai o valor que mudou: os outros podem ainda estar a caminho, e o motor mantém-nos.
    return lista.map((b) => <Barra key={b.id} nome={t(b.nome)} valor={numero(valores[b.id], b.base)} min={b.min} max={b.max} passo={b.passo} base={b.base} onMudar={(v, k) => mudar({ [b.id]: v }, k)} />);
  };
  const ajuste = c.ajuste;
  const mudarAjuste = (v: Record<string, unknown>, chave: string) => void previa(chave, [{ id: "layer.setAdjustment", params: { layer, ...v } }]);
  // O filtro, ao contrário do ajuste, volta aos valores do motor no que não se mandar: vão todos, com os que ainda estão a caminho.
  const aCaminho = useRef<{ camada: number; v: Record<string, unknown> }>();
  const mudarFiltro = (v: Record<string, unknown>, chave: string) => {
    const antes = emCurso() && aCaminho.current?.camada === layer ? aCaminho.current.v : { ...Object.fromEntries((filtro?.botoes ?? []).map((b) => [b.id, b.base])), ...c.filtro?.valores };
    aCaminho.current = { camada: layer, v: { ...antes, ...v } };
    void previa(chave, [{ id: "layer.setFilterLayer", params: { layer, params: aCaminho.current.v } }]);
  };
  const listaDoAjuste = ajuste?.tipo === "brightnessContrast" ? BRILHO : AJUSTES.find((a) => a.tipo === ajuste?.tipo)?.botoes;
  const filtro = c.filtro && FILTROS.find((f) => c.filtro?.comando.endsWith(f.comando));

  return (
    <section className="foto-cartao foto-painel" aria-label={c.nome}>
      <Nome key={`nome${c.id}`} camada={c} mudar={(name) => void props({ name })} />
      {c.trancada && <div className="foto-linha"><span className="mut cresce">{t("f.trancada")}</span><Botao onClick={() => void props({ locks: { transparency: false, pixels: false, position: false, all: false } })}>{t("f.destrancar")}</Botao></div>}

      {ajuste && (ajuste.tipo === "curves" ? <Curvas key={`curvas${c.id}`} valores={ajuste.valores} onMudar={mudarAjuste} /> : listaDoAjuste ? botoes(listaDoAjuste, ajuste.valores, mudarAjuste) : <p className="mut sem-espaco">{t("f.ajuste_de_fora")}</p>)}
      {c.filtro && (filtro ? botoes(filtro.botoes, c.filtro.valores, mudarFiltro) : <p className="mut sem-espaco">{t("f.ajuste_de_fora")}</p>)}
      {c.texto && <Texto key={`texto${c.id}`} layer={layer} texto={c.texto} fontes={fontes} daMarca={daMarca} foco={focoNoTexto} aoFocar={aoFocar} />}
      {c.tipo === "cor" && c.cor && <EscolherCor nome={t("f.cor")} cor={c.cor} daMarca={daMarca} onMudar={(color, k) => void previa(k, [{ id: "layer.fill.solidColor.set", params: { layer, color } }])} />}
      {c.tipo === "forma" && <EscolherCor nome={t("f.cor")} cor={c.cor ?? "#808080"} daMarca={daMarca} onMudar={(fill, k) => void previa(k, [{ id: "shape.edit", params: { layer, fill } }])} />}

      <Barra nome={t("f.opacidade")} valor={Math.round(c.opacidade * 100)} min={0} max={100} base={100} unidade="%" onMudar={(v, k) => void props({ opacity: v / 100 }, k)} />
      <label className="foto-campo">
        <span>{t("f.mistura")}</span>
        <select value={c.mistura} onChange={(e) => void props({ blend: e.target.value })}>
          {misturas.map((m) => <option key={m.id} value={m.id}>{t(m.nome)}</option>)}
          {!misturas.some((m) => m.id === c.mistura) && <option value={c.mistura}>{c.mistura}</option>}
        </select>
      </label>
      {!c.fundo && <label className="foto-visto"><input type="checkbox" checked={c.recortada} onChange={() => void fazer({ id: c.recortada ? "layer.releaseClippingMask" : "layer.createClippingMask", params: { layer } })} />{t("f.recortada")}</label>}

      <div className="foto-linha foto-mascara">
        <span className="cresce">{t("f.mascara")}</span>
        {c.mascara === null ? (
          <Botao onClick={() => void fazer({ id: doc.seleccao ? "layer.layerMask.revealSelection" : "layer.layerMask.revealAll", params: { layer } })}>{t(doc.seleccao ? "f.mascara.da_seleccao" : "f.mascara.criar")}</Botao>
        ) : (
          <>
            <Botao aria-pressed={doc.alvoMascara} title={t("f.mascara.pintar.sobre")} onClick={() => void fazer({ id: "channel.target", params: { channel: doc.alvoMascara ? "composite" : "mask" } })}>{t("f.mascara.pintar")}</Botao>
            <Botao onClick={() => void fazer({ id: "layer.layerMask.enabled", params: { layer, enabled: !c.mascara } })}>{t(c.mascara ? "f.mascara.desligar" : "f.mascara.ligar")}</Botao>
            <Botao onClick={() => void fazer({ id: "layer.layerMask.delete", params: { layer } })}>{t("f.apagar")}</Botao>
          </>
        )}
      </div>
    </section>
  );
}

function Nome({ camada, mudar }: { camada: Camada; mudar: (nome: string) => void }) {
  const { t } = useLingua();
  const [v, setV] = useState(camada.nome);
  useEffect(() => setV(camada.nome), [camada.nome]);
  const gravar = () => (v.trim() && v !== camada.nome ? mudar(v.trim()) : setV(camada.nome));
  return <input className="foto-nome" aria-label={t("f.nome")} value={v} maxLength={120} onChange={(e) => setV(e.target.value)} onBlur={gravar} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />;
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
        {(["left", "center", "right"] as const).map((a) => <button key={a} type="button" aria-pressed={x.alinhar === a} onClick={() => estilo({ align: a })}>{t(`f.alinhar.${a}`)}</button>)}
      </div>
      <EscolherCor nome={t("f.cor")} cor={x.cor ?? "#17171C"} daMarca={daMarca} onMudar={(color, k) => estilo({ color }, k)} />
    </>
  );
}
