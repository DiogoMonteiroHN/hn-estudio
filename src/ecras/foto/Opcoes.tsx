// O que se regula na ferramenta, por cima da imagem. As opções de cada uma vêm descritas no catálogo; aqui juntam-se os
// botões do que está a meio (recortar, transformar) e os do que se faz com o que a ferramenta deixou.
import { useEffect, useState, type ReactNode } from "react";
import { useLingua } from "../../lingua/lingua";
import { Botao } from "../base/componentes";
import type { CorDaMarca } from "../capa/marca";
import { nomeDaBiblioteca, pintura, useLivros, type Livros } from "./biblioteca";
import { Barra, BotaoIc, EscolherCor } from "./campos";
import { CATALOGO, type Opcao, type Valor } from "./catalogo";
import { encontrar, malhaDe, quadroDe, type ModoDeTransformar } from "./geometria";
import { Ic } from "./icones";
import { aplicar, cancelar, haPorAplicar, mudarMesa, mudarTransformacao, mudarValor, proporcaoDe, useMesa, valoresDe } from "./mesa";
import { molduraDoRecorte } from "./medidas";
import { letraAutomatica, sairDaMascara } from "./passos";
import type { Documento, Passo } from "./tipos";
import { fazer } from "./trabalho";
import type { ComandosDaTela } from "./Tela";

const ALINHAR_CAMADAS = [
  ["al_esquerda", "layer.align.leftEdges", "f.ac.al.esquerda"], ["al_centro_h", "layer.align.horizontalCenters", "f.ac.al.centro_h"], ["al_direita", "layer.align.rightEdges", "f.ac.al.direita"],
  ["al_cima", "layer.align.topEdges", "f.ac.al.cima"], ["al_centro_v", "layer.align.verticalCenters", "f.ac.al.centro_v"], ["al_baixo", "layer.align.bottomEdges", "f.ac.al.baixo"],
  ["di_horizontal", "layer.distribute.horizontally", "f.ac.di.horizontal"], ["di_vertical", "layer.distribute.vertically", "f.ac.di.vertical"],
] as const;

/** Um menu que abre debaixo do botão dele e, perto da borda, chega-se para dentro em vez de sair do ecrã. */
const caberNoEcra = (e: HTMLElement | null) => {
  if (!e) return;
  e.style.marginLeft = "";
  const fora = e.getBoundingClientRect().right - (document.documentElement.clientWidth - 12);
  if (fora > 0) e.style.marginLeft = `${-fora}px`;
};

export function Opcoes({ doc, fontes, daMarca, comandos }: { doc: Documento; fontes: string[]; daMarca: CorDaMarca[]; comandos: { current: ComandosDaTela | null } }) {
  const { t } = useLingua();
  const mesa = useMesa();
  const livros = useLivros();
  const [mais, setMais] = useState(false);
  const { ferramenta: f } = mesa;
  const def = CATALOGO[f];
  const v = valoresDe(f);
  const activa = encontrar(doc.camadas, doc.activa);
  useEffect(() => setMais(false), [f]);

  const mudar = (o: Opcao, x: Valor) => {
    mudarValor(o.k, x);
    if (o.k === "proporcao" && f === "recortar") mudarMesa({ recorte: { caixa: molduraDoRecorte(doc.largura, doc.altura, proporcaoDe(x)), angulo: 0 } });
    if (o.k === "simetria") void fazer(x ? { id: "paint.setSymmetry", params: { mode: x } } : { id: "paint.symmetryDisable" });
    if (o.k === "angulo") mudarMesa({ angulo: Number(x) });
    // O pincel escolhido traz o tamanho e a dureza dele.
    if (o.t === "biblioteca" && o.que === "pinceis") {
      const p = livros.pinceis.flatMap((g) => g.itens).find((i) => i.nome === x);
      if (p) { mudarValor("tamanho", Math.round(p.tamanho)); if ("dureza" in v) mudarValor("dureza", Math.round(p.dureza * 100)); }
      mudarMesa({ dinamica: { ...mesa.dinamica, [f]: {} } });
    }
  };
  const valorDe = (o: Opcao): Valor => (o.k === "simetria" ? doc.simetria?.mode ?? "" : o.k === "angulo" ? mesa.angulo : o.k === "tamanhoLetra" ? v[o.k] || letraAutomatica(doc) : v[o.k]);
  const campo = (o: Opcao): ReactNode => {
    if (o.quando && !o.quando(v)) return null;
    const x = valorDe(o);
    if (o.t === "barra") return <Barra key={o.k} id={o.k} nome={t(o.nome)} valor={Number(x)} min={o.min} max={o.max} passo={o.passo} base={o.base} unidade={o.un ?? ""} curva={o.max >= 500} onMudar={(n) => mudar(o, n)} />;
    if (o.t === "sim") return <label key={o.k} className="foto-visto" data-opcao={o.k}><input type="checkbox" checked={!!x} onChange={(e) => mudar(o, e.target.checked)} />{t(o.nome)}</label>;
    if (o.t === "biblioteca") return <Biblioteca key={o.k} o={o} livros={livros} valor={x as string | null} cores={mesa} mudar={(n) => mudar(o, n)} />;
    const itens = o.k === "letra" ? fontes.map((n): [string, null] => [n, null]) : o.itens;
    const nomeDe = ([id, chave]: [string, Parameters<typeof t>[0] | null]) => (chave ? t(chave) : o.k === "lado" ? `${id} × ${id}` : id);
    if (o.segmentos && !o.mais) return <div key={o.k} className="segmentos" role="group" aria-label={t(o.nome)} data-opcao={o.k}>{itens.map((i) => <button key={i[0]} type="button" data-valor={i[0]} aria-pressed={x === i[0]} onClick={() => mudar(o, i[0])}>{nomeDe(i)}</button>)}</div>;
    return <label key={o.k} className="foto-lista-op"><span>{t(o.nome)}</span><select data-opcao={o.k} value={String(x)} onChange={(e) => mudar(o, e.target.value)}>{itens.map((i) => <option key={i[0]} value={i[0]}>{nomeDe(i)}</option>)}</select></label>;
  };
  const visiveis = def.opcoes.filter((o) => !o.quando || o.quando(v));
  const escondidas = visiveis.filter((o) => o.mais);
  const comDinamica = def.opcoes.some((o) => o.t === "biblioteca" && o.que === "pinceis");

  const passo = (chave: Parameters<typeof t>[0], ...p: Passo[]) => <Botao key={chave} onClick={() => void fazer(...p)}>{t(chave)}</Botao>;
  const fim = (
    <>
      <Botao variante="principal" onClick={() => void aplicar()}>{t(mesa.recorte || mesa.perspectiva ? "f.fer.recortar" : "f.aplicar")}</Botao>
      <Botao onClick={() => void cancelar()}>{t("f.cancelar")}</Botao>
    </>
  );

  const x = mesa.transformar;
  if (x) {
    const modos: [ModoDeTransformar | "malha", Parameters<typeof t>[0]][] = [["livre", "f.tr.livre"], ["inclinar", "f.tr.inclinar"], ["distorcer", "f.tr.distorcer"], ["perspectiva", "f.tr.perspectiva"], ...(x.que === "camada" ? [["malha", "f.tr.deformar"] as [ "malha", "f.tr.deformar"]] : [])];
    return (
      <div className="foto-opcoes" role="toolbar" aria-label={t("f.tr.transformar")}>
        <b>{t("f.tr.transformar")}</b>
        <div className="segmentos">{modos.map(([m, nome]) => (
          <button key={m} type="button" data-valor={m} aria-pressed={m === "malha" ? !!x.malha : !x.malha && x.modo === m} onClick={() => {
            // Entre o quadro e a malha começa-se de novo: são duas contas diferentes sobre a mesma imagem.
            if (m === "malha") { if (!x.malha) mudarTransformacao({ malha: malhaDe(x.caixa), quadro: quadroDe(x.caixa) }); }
            else if (x.malha) mudarTransformacao({ malha: null, quadro: quadroDe(x.caixa), modo: m });
            else mudarMesa({ transformar: { ...x, modo: m } });
          }}>{t(nome)}</button>
        ))}</div>
        {fim}
      </div>
    );
  }
  const contorno = comandos.current?.caminho();
  return (
    <div className="foto-opcoes" role="toolbar" aria-label={t(def.nome)}>
      <b>{t(def.nome)}</b>
      {visiveis.filter((o) => !o.mais).map(campo)}
      {(escondidas.length > 0 || comDinamica) && (
        <div className="foto-mais-op">
          <BotaoIc n="ajustes" nome={t("f.mais_opcoes")} aria-expanded={mais} onClick={() => setMais(!mais)} />
          {mais && <><div className="foto-fora" onPointerDown={() => setMais(false)} /><div ref={caberNoEcra} className="foto-menu foto-menu-op" role="dialog" aria-label={t("f.mais_opcoes")} onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setMais(false))}>{escondidas.map(campo)}{comDinamica && <Dinamica />}</div></>}
        </div>
      )}
      {def.cor && !doc.alvoMascara && !doc.mascaraRapida && <EscolherCor nome={t("f.cor")} cor={mesa.frente} daMarca={daMarca} onMudar={(c) => mudarMesa({ frente: c.toUpperCase() })} />}
      {(doc.mascaraRapida || doc.alvoMascara) && (
        <>
          <span className="chip foto-na-mascara">{t(doc.mascaraRapida ? "f.na_mascara_rapida" : "f.na_mascara")}</span>
          <button type="button" className="botao botao-secundario" data-sair-da-mascara onClick={() => void fazer(sairDaMascara(doc))}>{t("f.sair_da_mascara")}</button>
        </>
      )}

      {f === "mover" && <><Botao disabled={!activa} onClick={() => void fazer({ id: "edit.transform.flipHorizontal" })}>{t("f.espelhar")}</Botao><Botao disabled={!activa} onClick={() => void fazer({ id: "edit.transform.rotate90Cw" })}>{t("f.rodar90")}</Botao></>}
      {f === "mover" && doc.seleccionadas.length > 1 && (
        <span className="foto-alinhar" role="group" aria-label={t("f.ac.alinhar")}>
          {ALINHAR_CAMADAS.map(([n, id, nome]) => <BotaoIc key={id} n={n} nome={t(nome)} disabled={id.includes("distribute") && doc.seleccionadas.length < 3} onClick={() => void fazer({ id })} />)}
        </span>
      )}
      {mesa.recorte && (
        <>
          <Botao aria-pressed={mesa.endireitar} onClick={() => mudarMesa({ endireitar: !mesa.endireitar })}>{t("f.endireitar")}</Botao>
          <span className="mut foto-medida-viva">{mesa.recorte.caixa[2]} × {mesa.recorte.caixa[3]}{mesa.recorte.angulo ? `, ${mesa.recorte.angulo}°` : ""}</span>
        </>
      )}
      {haPorAplicar() && fim}
      {(def.grupo === "varinha") && passo("f.sel.assunto", { id: "select.subject" })}
      {def.selecciona && doc.seleccao && <>{passo("f.sel.inverter", { id: "select.inverse" })}{activa && passo("f.sel.copiar", { id: "layer.new.layerViaCopy" })}{passo("f.sel.tirar", { id: "select.deselect" })}</>}
      {(def.grupo === "caneta" || def.grupo === "caminho") && doc.caminhoDeTrabalho && (
        <>
          {passo("f.cam.seleccao", { id: "path.toSelection", params: { name: "work" } })}
          {passo("f.cam.forma", { id: "path.toShape", params: { name: "work", fill: mesa.frente } }, { id: "layer.setProps", params: { name: t("f.fer.forma") } })}
          {passo("f.cam.apagar", { id: "path.delete", params: { name: "work" } })}
        </>
      )}
      {f === "regua" && doc.regua && (
        <>
          <span className="chip">{t("f.regua.valores", { l: Math.hypot(doc.regua.end[0] - doc.regua.start[0], doc.regua.end[1] - doc.regua.start[1]).toFixed(1), g: ((-Math.atan2(doc.regua.end[1] - doc.regua.start[1], doc.regua.end[0] - doc.regua.start[0]) * 180) / Math.PI).toFixed(1) })}</span>
          {activa && passo("f.regua.endireitar", { id: "image.analysis.straightenLayer", params: { crop: false } })}
          {passo("f.limpar", { id: "image.analysis.rulerTool", params: { clear: true } })}
        </>
      )}
      {f === "contagem" && doc.contagem.length > 0 && <><span className="chip">{t("f.contagem.n", { n: doc.contagem.length })}</span>{passo("f.limpar", { id: "count.clear", params: { group: "all" } })}</>}
      {f === "amostrador" && passo("f.limpar", { id: "view.colorSamplers.clear" })}
      {(mesa.endireitar || (def.dica && !contorno)) && <span className="mut foto-dica">{t(mesa.endireitar ? "f.endireitar.como" : def.dica!)}</span>}
    </div>
  );
}

/** Escolher de uma biblioteca: um botão com o que está escolhido, e a lista por grupos. */
function Biblioteca({ o, livros, valor, cores, mudar }: { o: Extract<Opcao, { t: "biblioteca" }>; livros: Livros; valor: string | null; cores: { frente: string; fundo: string }; mudar: (nome: string | null) => void }) {
  const { t } = useLingua();
  const [aberta, setAberta] = useState(false);
  if (o.que !== "degrades") {
    return (
      <label className="foto-lista-op"><span>{t(o.nome)}</span>
        <select data-opcao={o.k} value={valor ?? ""} onChange={(e) => mudar(e.target.value || null)}>
          {o.base === null && <option value="">{t("f.op.sim_simples")}</option>}
          {livros[o.que].map((g) => <optgroup key={g.grupo} label={nomeDaBiblioteca(g.grupo)}>{g.itens.map((i) => <option key={i.nome} value={i.nome}>{nomeDaBiblioteca(i.nome)}</option>)}</optgroup>)}
        </select>
      </label>
    );
  }
  const simples = { name: "", stops: [[0, "foreground"], [1, "background"]] as [number, string][], transparency: [] };
  const escolhido = livros.degrades.flatMap((g) => g.itens).find((d) => d.name === valor) ?? simples;
  return (
    <div className="foto-mais-op">
      <button type="button" className="foto-degrade" data-opcao={o.k} title={t(o.nome)} aria-label={t(o.nome)} aria-expanded={aberta} style={{ backgroundImage: pintura(escolhido, cores.frente, cores.fundo) }} onClick={() => setAberta(!aberta)} />
      {aberta && (
        <>
          <div className="foto-fora" onPointerDown={() => setAberta(false)} />
          <div ref={caberNoEcra} className="foto-menu foto-menu-op foto-degrades" role="dialog" aria-label={t(o.nome)} onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setAberta(false))}>
            {livros.degrades.map((g) => (
              <section key={g.grupo}><h3>{nomeDaBiblioteca(g.grupo)}</h3><div>
                {g.itens.map((d) => <button key={d.name} type="button" className="foto-degrade" title={nomeDaBiblioteca(d.name)} aria-label={nomeDaBiblioteca(d.name)} aria-pressed={valor === d.name} data-valor={d.name} style={{ backgroundImage: pintura(d, cores.frente, cores.fundo) }} onClick={() => { mudar(d.name === "Foreground to Background" ? null : d.name); setAberta(false); }} />)}
              </div></section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

type Ramo = Record<string, unknown>;
/** O que varia de marca para marca ao longo do traço. Só vai para o motor o que se mexeu: o resto é o do pincel escolhido. */
function Dinamica() {
  const { t } = useLingua();
  const mesa = useMesa();
  const d = (mesa.dinamica[mesa.ferramenta] ?? {}) as Ramo;
  const ler = (c: string[]): unknown => c.reduce<unknown>((o, k) => (o as Ramo | undefined)?.[k], d);
  const por = (c: string[], v: unknown) => {
    const novo = structuredClone(d);
    let o = novo;
    c.forEach((k, i) => (i === c.length - 1 ? (o[k] = v) : (o = (o[k] ??= {}) as Ramo)));
    // As que vivem num grupo só contam com o grupo ligado.
    if (c.length > 1 && c[0] !== "smoothing") (novo[c[0]] as Ramo).enabled = true;
    mudarMesa({ dinamica: { ...mesa.dinamica, [mesa.ferramenta]: novo } });
  };
  const barra = (nome: Parameters<typeof t>[0], c: string[], max: number, base: number, un = "%", vezes = 100, min = 0) => <Barra key={nome} nome={t(nome)} valor={Math.round(Number(ler(c) ?? base / vezes) * vezes)} min={min} max={max} base={base} unidade={un} onMudar={(v) => por(c, v / vezes)} />;
  const sim = (nome: Parameters<typeof t>[0], c: string[]) => <label key={nome} className="foto-visto"><input type="checkbox" checked={!!ler(c)} onChange={(e) => por(c, e.target.checked)} />{t(nome)}</label>;
  return (
    <section className="foto-dinamica">
      <div className="foto-linha"><h3 className="cresce">{t("f.din.titulo")}</h3><Botao onClick={() => mudarMesa({ dinamica: { ...mesa.dinamica, [mesa.ferramenta]: {} } })}>{t("f.din.repor")}</Botao></div>
      {barra("f.din.espaco", ["spacing"], 1000, 10, "%", 100, 1)}
      {barra("f.op.angulo", ["angle"], 180, 0, "°", 1, -180)}
      {barra("f.din.redondeza", ["roundness"], 100, 100, "%", 100, 1)}
      {barra("f.din.tamanho", ["shapeDynamics", "size", "jitter"], 100, 0)}
      {barra("f.din.angulo", ["shapeDynamics", "angle", "jitter"], 100, 0)}
      {barra("f.din.dispersao", ["scattering", "scatter", "jitter"], 1000, 0)}
      {barra("f.din.quantos", ["scattering", "count"], 16, 1, "", 1, 1)}
      {barra("f.din.matiz", ["colorDynamics", "hueJitter"], 100, 0)}
      {barra("f.din.brilho", ["colorDynamics", "brightnessJitter"], 100, 0)}
      {barra("f.din.opacidade", ["transfer", "opacity", "jitter"], 100, 0)}
      {sim("f.din.molhado", ["wetEdges"])}
      {sim("f.din.acumular", ["buildUp"])}
      {sim("f.din.ruido", ["noise"])}
    </section>
  );
}
