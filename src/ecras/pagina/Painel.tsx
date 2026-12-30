// O separador «Propriedades»: o que se regula no que está escolhido.
import { useState } from "react";
import { useLingua } from "../../lingua/lingua";
import type { Chave } from "../../lingua/textos";
import { BotaoIc } from "../foto/campos";
import { Numero } from "../vetor/Janelas";
import { Escolha, Seccao } from "../vetor/Painel";
import { EscolherAmostra } from "./Cor";
import { ENCAIXES } from "./comandos";
import { Alinhamento, EscolherLetra, mudarLetra, mudarParagrafo } from "./Opcoes";
import { nomeDe } from "./mensagens";
import { fazer } from "./trabalho";
import type { Estado, Objecto } from "./tipos";
import { emMm, emPt } from "./vista";

/** Num campo estreito, a milésima de milímetro só servia para cortar o número. */
const centesimas = (mm: number) => Math.round(mm * 100) / 100;

const lista = (t: (k: Chave) => string, prefixo: string, v: readonly string[]): [string, string][] => v.map((x) => [x, t(`${prefixo}.${x}` as Chave)]);

/** Desenhos pequenos para alinhar e distribuir: um caminho por botão. */
const D: Record<string, string> = {
  left: "M4 3v18M8 7h12v4H8zM8 14h7v4H8z", hcenter: "M12 3v18M6 7h12v4H6zM8.5 14h7v4h-7z", right: "M20 3v18M4 7h12v4H4zM9 14h7v4H9z",
  top: "M3 4h18M7 8h4v12H7zM14 8h4v7h-4z", vcenter: "M3 12h18M7 6h4v12H7zM14 8.5h4v7h-4z", bottom: "M3 20h18M7 4h4v12H7zM14 9h4v7h-4z",
  dh: "M4 3v18M20 3v18M9.5 7h5v10h-5z", dv: "M3 4h18M3 20h18M7 9.5h10v5H7z",
  fillProportionally: "M4 6h16v12H4zM1 9h3M20 15h3M4 18l6-7 4 4 2-2 4 5", fitProportionally: "M4 4h16v16H4zM4 8h16v8H4z", fitContentToFrame: "M4 4h16v16H4zM8 8l-3-3M16 8l3-3M8 16l-3 3M16 16l3 3", centerContent: "M4 4h16v16H4zM12 8v8M8 12h8", fitFrameToContent: "M8 8h8v8H8zM4 4l3 3M20 4l-3 3M4 20l3-3M20 20l-3-3",
};
const Desenho = ({ id, nome, onClick, disabled }: { id: string; nome: string; onClick: () => void; disabled?: boolean }) => (
  <button type="button" className="foto-ic" title={nome} aria-label={nome} data-accao={id} disabled={disabled} onClick={onClick}>
    <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={D[id]} /></svg>
  </button>
);

export function Painel({ estado }: { estado: Estado }) {
  const { t } = useLingua();
  const { objecto: o, texto, quantos } = estado;
  if (!quantos && !texto) return <p className="mut vetor-escolhido">{t("vt.g.nada_escolhido")}</p>;
  return (
    <>
      <p className="vetor-escolhido">{quantos > 1 ? t("vt.g.varios", { n: quantos }) : o ? o.nome || t(`pg.o.${o.tipo}` as Chave) : t("pg.o.texto")}</p>
      {quantos > 0 && <Posicao estado={estado} />}
      {texto && <Caracteres estado={estado} texto={texto} />}
      {texto && <Paragrafo texto={texto} />}
      {texto?.tabela && <Tabela estado={estado} />}
      {o?.caixaDeTexto && <CaixaDeTexto o={o} />}
      {o?.imagem && <Imagem o={o} />}
      {o && <Aspecto estado={estado} o={o} />}
      {o && <Efeitos estado={estado} o={o} />}
      {quantos > 0 && <Alinhar n={quantos} />}
    </>
  );
}

function Posicao({ estado }: { estado: Estado }) {
  const { t } = useLingua();
  const [ref, setRef] = useState(0);
  const [juntas, setJuntas] = useState(false);
  const l = estado.lugar;
  if (!l) return null;
  const [x0, y0, x1, y1] = l.caixa;
  const [larg, alt] = [x1 - x0, y1 - y0];
  const [fx, fy] = [(ref % 3) / 2, Math.floor(ref / 3) / 2];
  const por = (p: Record<string, number>) => void fazer("transform.set", { ...p, ref, content: false });
  // Contam-se a partir do canto da página, como a pessoa as mede na folha; o motor conta de onde a régua do documento tiver o zero. Os valores são da moldura, mesmo com a imagem escolhida lá dentro.
  return (
    <Seccao id="pg.posicao" nome={t("pg.p.posicao")}>
      <div className="vetor-transformar">
        <div className="vetor-ref" role="group" aria-label={t("vt.x.ref")}>{Array.from({ length: 9 }, (_, i) => <button key={i} type="button" aria-pressed={ref === i} aria-label={`${t("vt.x.ref")} ${i + 1}`} onClick={() => setRef(i)} />)}</div>
        <div className="vetor-dois">
          <Numero nome="X" unidade="mm" valor={centesimas(emMm(x0 + larg * fx - l.pagina[0]))} onMudar={(v) => por({ x: emPt(v) + l.pagina[0] - l.regua[0] })} />
          <Numero nome="Y" unidade="mm" valor={centesimas(emMm(y0 + alt * fy - l.pagina[1]))} onMudar={(v) => por({ y: emPt(v) + l.pagina[1] - l.regua[1] })} />
          <Numero nome={t("vt.x.largura")} unidade="mm" min={0.1} valor={centesimas(emMm(larg))} onMudar={(v) => por({ width: emPt(v), ...(juntas && larg > 0 && { height: (alt * emPt(v)) / larg }) })} />
          <Numero nome={t("vt.x.altura")} unidade="mm" min={0} valor={centesimas(emMm(alt))} onMudar={(v) => por({ height: emPt(v), ...(juntas && alt > 0 && { width: (larg * emPt(v)) / alt }) })} />
        </div>
      </div>
      <div className="vetor-dois"><Numero nome={t("vt.x.angulo")} unidade="°" min={-360} max={360} valor={Math.round(l.roda * 100) / 100 || 0} onMudar={(rotation) => por({ rotation })} /></div>
      <label className="foto-visto"><input type="checkbox" checked={juntas} onChange={(e) => setJuntas(e.target.checked)} />{t("vt.x.proporcoes")}</label>
    </Seccao>
  );
}

function Caracteres({ estado, texto }: { estado: Estado; texto: NonNullable<Estado["texto"]> }) {
  const { t } = useLingua();
  const l = texto.letra;
  const auto = l.leading.kind === "auto";
  const visto = (nome: Chave, v: boolean, por: (x: boolean) => void) => <label className="foto-visto"><input type="checkbox" checked={v} onChange={(e) => por(e.target.checked)} />{t(nome)}</label>;
  return (
    <Seccao id="pg.letra" nome={t("vt.p.letra")}>
      <EscolherLetra texto={texto} nomes={{ familia: t("pg.letra"), estilo: t("vt.x.estilo") }} />
      <div className="vetor-dois">
        <Numero nome={t("pg.corpo")} unidade="pt" min={0.1} max={1296} valor={l.size} onMudar={(size) => mudarLetra({ size })} />
        <Numero nome={t("vt.x.entrelinha")} unidade="pt" min={0} max={5000} valor={l.leading.kind === "points" ? l.leading.value : null} varios={t("vt.x.auto")} onMudar={(value) => mudarLetra({ leading: { kind: "points", value } })} />
        <Numero nome={t("vt.x.espaco_letras")} min={-1000} max={10000} valor={l.tracking} onMudar={(tracking) => mudarLetra({ tracking })} />
        <Numero nome={t("vt.x.linha_base")} unidade="pt" min={-5000} max={5000} valor={l.baselineShift} onMudar={(baselineShift) => mudarLetra({ baselineShift })} />
        <Numero nome={t("vt.x.escala_h")} unidade="%" min={1} max={1000} valor={l.hScale * 100} onMudar={(v) => mudarLetra({ hScale: v / 100 })} />
        <Numero nome={t("vt.x.escala_v")} unidade="%" min={1} max={1000} valor={l.vScale * 100} onMudar={(v) => mudarLetra({ vScale: v / 100 })} />
      </div>
      {visto("pg.entrelinha_auto", auto, (sim) => mudarLetra({ leading: sim ? { kind: "auto" } : { kind: "points", value: Math.round(l.size * 12) / 10 } }))}
      <EscolherAmostra nome={t("pg.cor_letra")} valor={l.fill} estado={estado} onMudar={(fill) => mudarLetra({ fill })} />
      <Escolha nome={t("vt.x.maiusculas")} valor={l.capitalization} de={lista(t, "pg.cx", ["normal", "allCaps", "smallCaps"])} onMudar={(capitalization) => mudarLetra({ capitalization })} />
      <Escolha nome={t("vt.x.posicao")} valor={l.position} de={lista(t, "pg.ps", ["normal", "superscript", "subscript"])} onMudar={(position) => mudarLetra({ position })} />
      <div className="foto-linha">{visto("vt.x.sublinhado", l.underline, (underline) => mudarLetra({ underline }))}{visto("vt.x.riscado", l.strikethrough, (strikethrough) => mudarLetra({ strikethrough }))}</div>
      <Escolha nome={t("lingua")} valor={l.language} de={[["Portuguese", "Português"], ["English: USA", "English"], ["French", "Français"], ["Italian", "Italiano"], ["Spanish", "Español"]]} onMudar={(language) => mudarLetra({ language })} />
    </Seccao>
  );
}

function Paragrafo({ texto }: { texto: NonNullable<Estado["texto"]> }) {
  const { t } = useLingua();
  const p = texto.paragrafo;
  const mm = (nome: Chave, k: "leftIndent" | "rightIndent" | "firstLineIndent" | "spaceBefore" | "spaceAfter", min = 0) => <Numero nome={t(nome)} unidade="mm" min={min} valor={emMm(p[k])} onMudar={(v) => mudarParagrafo({ [k]: emPt(v) })} />;
  return (
    <Seccao id="pg.paragrafo" nome={t("vt.p.paragrafo")}>
      <Alinhamento align={p.align} />
      <div className="vetor-dois">
        {mm("vt.x.antes", "spaceBefore")}{mm("vt.x.depois", "spaceAfter")}
        {mm("vt.x.recuo_e", "leftIndent")}{mm("vt.x.recuo_d", "rightIndent")}
        {mm("vt.x.recuo_1", "firstLineIndent", -500)}
        <Numero nome={t("pg.capitular")} min={0} max={25} valor={p.dropCapLines} onMudar={(n) => mudarParagrafo({ dropCapLines: Math.round(n), dropCapChars: n > 0 ? Math.max(1, p.dropCapChars) : 0 })} />
      </div>
      <Escolha nome={t("pg.lista")} valor={p.listType} de={lista(t, "pg.li", ["none", "bullets", "numbers"])} onMudar={(v) => void (v === "none" ? fazer(p.listType === "numbers" ? "list.numbers" : "list.bullets", { on: false }) : fazer(`list.${v}`, { on: true }))} />
      <label className="foto-visto"><input type="checkbox" checked={p.hyphenate} onChange={(e) => mudarParagrafo({ hyphenate: e.target.checked })} />{t("pg.partir")}</label>
    </Seccao>
  );
}

function CaixaDeTexto({ o }: { o: Objecto }) {
  const { t } = useLingua();
  const c = o.caixaDeTexto!;
  const por = (p: Record<string, unknown>) => void fazer("object.textFrameOptions", p);
  const lado = (nome: Chave, i: number) => <Numero nome={t(nome)} unidade="mm" min={0} valor={emMm(c.inset[i])} onMudar={(v) => por({ inset: c.inset.map((x, j) => (j === i ? emPt(v) : x)) })} />;
  return (
    <Seccao id="pg.caixa" nome={t("pg.p.caixa")}>
      <div className="vetor-dois">
        <Numero nome={t("vt.x.colunas")} min={1} max={40} valor={c.columns} onMudar={(n) => por({ columns: Math.round(n) })} />
        <Numero nome={t("pg.x.intervalo")} unidade="mm" min={0} valor={emMm(c.gutter)} onMudar={(v) => por({ gutter: emPt(v) })} />
      </div>
      <Escolha nome={t("pg.x.texto_na_caixa")} valor={c.verticalJustification} de={lista(t, "pg.vj", ["top", "center", "bottom", "justify"])} onMudar={(verticalJustification) => por({ verticalJustification })} />
      <Escolha nome={t("pg.x.crescer")} valor={c.autoSize} de={lista(t, "pg.as", ["off", "heightOnly", "widthOnly", "heightAndWidth"])} onMudar={(autoSize) => por({ autoSize })} />
      <p className="mut sem-espaco">{t("pg.x.folga")}</p>
      <div className="vetor-dois">{lado("pg.x.cima", 0)}{lado("pg.x.baixo", 2)}{lado("vt.v.left", 1)}{lado("vt.v.right", 3)}</div>
      {(o.ligadas ?? 1) > 1 && <div className="foto-linha"><span className="mut cresce">{t("pg.ligadas", { n: o.ligadas! })}</span><button type="button" className="botao botao-secundario" onClick={() => void fazer("text.unthread", { side: o.ultima ? "before" : "after" })}>{t("pg.desligar")}</button></div>}
    </Seccao>
  );
}

function Imagem({ o }: { o: Objecto }) {
  const { t } = useLingua();
  return (
    <Seccao id="pg.imagem" nome={t("pg.p.imagem")}>
      <div className="vetor-botoes">{ENCAIXES.map((k) => <Desenho key={k} id={k} nome={t(`pg.e.${k}`)} onClick={() => void fazer("object.fit", { mode: k })} />)}</div>
      <p className="mut sem-espaco">{t("pg.escala_imagem", { n: Math.round(Math.hypot(o.imagem!.xf[0], o.imagem!.xf[1]) * 100) })}</p>
    </Seccao>
  );
}

function Tabela({ estado }: { estado: Estado }) {
  const { t } = useLingua();
  const [folga, setFolga] = useState(emPt(1));
  const celula = estado.texto?.tabela;
  const b = (id: string, nome: Chave) => <button type="button" className="botao botao-secundario" data-accao={id} onClick={() => void fazer(id)}>{t(nome)}</button>;
  return (
    <Seccao id="pg.tabela" nome={t("pg.menu.tabela")}>
      <div className="pagina-botoes">{b("table.insertRowBelow", "pg.t.linha_abaixo")}{b("table.insertColumnRight", "pg.t.coluna_dir")}{b("table.deleteRow", "pg.t.tirar_linha")}{b("table.deleteColumn", "pg.t.tirar_coluna")}{b("table.merge", "pg.t.juntar")}{b("table.unmerge", "pg.t.separar")}</div>
      <EscolherAmostra nome={t("pg.t.fundo")} valor={celula?.fundo ?? "[None]"} estado={estado} onMudar={(fill) => void fazer("table.setCell", { fill })} />
      <EscolherAmostra nome={t("vt.p.traco")} valor={celula?.traco ?? "[None]"} estado={estado} onMudar={(color) => void fazer("table.setCell", { stroke: { color, ...(color !== "[None]" && { weight: 0.5 }) } })} />
      <div className="vetor-dois"><Numero nome={t("pg.x.folga")} unidade="mm" min={0} valor={emMm(folga)} onMudar={(v) => { setFolga(emPt(v)); void fazer("table.setCell", { insets: emPt(v) }); }} /></div>
      <Escolha nome={t("pg.x.texto_na_caixa")} valor="" de={[["", "—"], ...lista(t, "pg.vj", ["top", "center", "bottom"])]} onMudar={(vj) => vj && void fazer("table.setCell", { vj })} />
    </Seccao>
  );
}

function Aspecto({ estado, o }: { estado: Estado; o: Objecto }) {
  const { t } = useLingua();
  const { cheio, traco } = o;
  const canto = o.cantos.corners[0] ?? { shape: "none", size: 0 };
  const cantos = (p: Partial<typeof canto>) => void fazer("object.cornerOptions", { ...canto, ...p });
  return (
    <Seccao id="pg.aspecto" nome={t("vt.p.aspecto")}>
      <EscolherAmostra nome={t("vt.p.preenchimento")} valor={cheio.swatch} estado={estado} onMudar={(swatch) => void fazer("object.fill", { swatch })} />
      <EscolherAmostra nome={t("vt.p.traco")} valor={traco.swatch} estado={estado} onMudar={(swatch) => void fazer("object.stroke", { swatch })} />
      <div className="vetor-dois">
        <Numero nome={t("pg.x.intensidade")} unidade="%" min={0} max={100} valor={cheio.tint * 100} onMudar={(v) => void fazer("object.fill", { swatch: cheio.swatch, tint: v / 100 })} />
        <Numero nome={t("vt.x.espessura")} unidade="pt" min={0} max={1000} valor={traco.weight} onMudar={(weight) => void fazer("object.stroke", { weight })} />
      </div>
      <Escolha nome={t("vt.x.alinhar_traco")} valor={traco.align} de={lista(t, "vt.al", ["center", "inside", "outside"])} onMudar={(align) => void fazer("object.stroke", { align })} />
      <Escolha nome={t("pg.x.tipo_traco")} valor={traco.type.kind} de={lista(t, "pg.st", ["solid", "dashed", "dotted", "thinThin", "wavy"])} onMudar={(kind) => void fazer("object.stroke", { type: kind === "dashed" ? { kind, pattern: [12, 6] } : { kind } })} />
      <Escolha nome={t("vt.x.cantos")} valor={canto.shape} de={lista(t, "pg.ct", ["none", "rounded", "inverseRounded", "bevel", "inset", "fancy"])} onMudar={(shape) => cantos({ shape, size: canto.size || emPt(4) })} />
      {canto.shape !== "none" && <div className="vetor-dois"><Numero nome={t("vt.x.tamanho")} unidade="mm" min={0} valor={emMm(canto.size)} onMudar={(v) => cantos({ size: emPt(v) })} /></div>}
    </Seccao>
  );
}

function Efeitos({ estado, o }: { estado: Estado; o: Objecto }) {
  const { t } = useLingua();
  const { contorno, sombra } = o;
  const sombrear = (p: Record<string, unknown>) => void fazer("object.dropShadow", p);
  return (
    <Seccao id="pg.efeitos" nome={t("pg.p.efeitos")} aberta={false}>
      <div className="vetor-dois"><Numero nome={t("vt.x.opacidade")} unidade="%" min={0} max={100} valor={o.opacidade * 100} onMudar={(v) => void fazer("object.opacity", { opacity: v / 100 })} /></div>
      <Escolha nome={t("pg.x.contorno")} valor={contorno.mode} de={lista(t, "pg.wr", ["none", "boundingBox", "contour", "jumpObject", "jumpToNextColumn"])} onMudar={(mode) => void fazer("object.textWrap", { mode })} />
      {contorno.mode !== "none" && <div className="vetor-dois"><Numero nome={t("vt.x.distancia")} unidade="mm" min={-100} valor={emMm(contorno.offsets[0])} onMudar={(v) => void fazer("object.textWrap", { mode: contorno.mode, offset: emPt(v) })} /></div>}
      <label className="foto-visto"><input type="checkbox" checked={sombra.on} onChange={(e) => sombrear({ on: e.target.checked })} />{t("pg.x.sombra")}</label>
      {sombra.on && (
        <>
          <div className="vetor-dois">
            <Numero nome={t("vt.x.distancia")} unidade="mm" min={0} valor={emMm(sombra.distance)} onMudar={(v) => sombrear({ distance: emPt(v) })} />
            <Numero nome={t("vt.x.angulo")} unidade="°" min={-360} max={360} valor={sombra.angle} onMudar={(angle) => sombrear({ angle })} />
            <Numero nome={t("pg.x.desfoque")} unidade="mm" min={0} valor={emMm(sombra.size)} onMudar={(v) => sombrear({ size: emPt(v) })} />
            <Numero nome={t("vt.x.opacidade")} unidade="%" min={0} max={100} valor={sombra.opacity * 100} onMudar={(v) => sombrear({ opacity: v / 100 })} />
          </div>
          <EscolherAmostra nome={t("vt.p.cor")} valor={sombra.color} estado={estado} onMudar={(color) => sombrear({ color })} />
        </>
      )}
    </Seccao>
  );
}

function Alinhar({ n }: { n: number }) {
  const { t } = useLingua();
  const [a, setA] = useState("auto");
  const to = a === "auto" ? (n > 1 ? "selection" : "page") : a;
  const nomes = { left: "left", hcenter: "center", right: "right", top: "top", vcenter: "middle", bottom: "bottom" } as const;
  return (
    <Seccao id="pg.alinhar" nome={t("vt.p.alinhar")}>
      <Escolha nome={t("vt.x.alinhar_a")} valor={a} de={[["auto", t("vt.x.auto")], ["selection", t("vt.x.selecao")], ["margins", t("pg.x.margens")], ["page", t("pg.x.pagina")], ["spread", t("pg.x.folha")]]} onMudar={setA} />
      <div className="vetor-botoes">
        {(Object.keys(nomes) as (keyof typeof nomes)[]).map((edge) => <Desenho key={edge} id={edge} nome={t(`vt.a.${nomes[edge]}`)} onClick={() => void fazer("object.align", { edge, to })} />)}
        <Desenho id="dh" nome={t("vt.e.horizontal")} disabled={n < 3} onClick={() => void fazer("object.distribute", { axis: "horizontal", by: "spacing" })} />
        <Desenho id="dv" nome={t("vt.e.vertical")} disabled={n < 3} onClick={() => void fazer("object.distribute", { axis: "vertical", by: "spacing" })} />
      </div>
    </Seccao>
  );
}

const TIPOS = ["paragraph", "character", "object"] as const;
/** O separador «Estilos»: aplica-se com um clique; o que se mudou à mão pode passar para o estilo, e muda em todo o documento. */
export function Estilos({ estado }: { estado: Estado }) {
  const { t } = useLingua();
  const [aMudar, setAMudar] = useState<{ tipo: string; nome: string } | null>(null);
  const actual = { paragraph: estado.texto?.estilo, character: estado.texto?.estiloLetra, object: estado.objecto?.estilo };
  return (
    <>
      {TIPOS.map((tipo) => {
        const serve = tipo === "object" ? estado.quantos > 0 : !!estado.texto;
        const novo = () => void fazer(`style.${tipo}.create`, { name: nomeLivre(estado.estilos[tipo], t(`pg.es.novo_${tipo}`)), fromSelection: true });
        return (
          <Seccao key={tipo} id={`pg.estilos.${tipo}`} nome={t(`pg.es.${tipo}`)} accao={<BotaoIc n="mais" nome={t("pg.es.novo")} disabled={!serve} onClick={novo} />}>
            <ul className="vetor-lista pagina-estilos" data-estilos={tipo}>
              {estado.estilos[tipo].map((nome) => (
                <li key={nome}>
                  {aMudar?.tipo === tipo && aMudar.nome === nome ? (
                    <input autoFocus className="vetor-hex" defaultValue={nome} aria-label={t("vt.x.nome")} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.currentTarget.value = nome; e.currentTarget.blur(); } }}
                      onBlur={(e) => { const rename = e.currentTarget.value.trim(); setAMudar(null); if (rename && rename !== nome) void fazer(`style.${tipo}.edit`, { name: nome, rename }); }} />
                  ) : (
                    <button type="button" aria-pressed={serve && actual[tipo] === nome} disabled={!serve} onClick={(e) => void fazer(`style.${tipo}.apply`, { name: nome, ...(e.altKey && tipo === "paragraph" && { clearOverrides: true }) })}><span className="cresce">{nomeDe(t, nome)}</span></button>
                  )}
                  {!nome.startsWith("[") && <>
                    <BotaoIc n="lapis" nome={`${t("pg.es.nome")}: ${nome}`} onClick={() => setAMudar({ tipo, nome })} />
                    <BotaoIc n="lixo" nome={`${t("vt.x.apagar")}: ${nome}`} onClick={() => void fazer(`style.${tipo}.delete`, { name: nome })} />
                  </>}
                </li>
              ))}
            </ul>
            {tipo === "paragraph" && serve && (
              <div className="pagina-botoes">
                <button type="button" className="botao botao-secundario" title={t("pg.es.redefinir_sobre")} onClick={() => void fazer("style.paragraph.redefine")}>{t("pg.es.redefinir")}</button>
                <button type="button" className="botao botao-secundario" onClick={() => void fazer("style.paragraph.apply", { name: actual.paragraph, clearOverrides: true })}>{t("pg.es.limpar")}</button>
              </div>
            )}
          </Seccao>
        );
      })}
    </>
  );
}
export function nomeLivre(ja: string[], base: string): string {
  let n = 1;
  while (ja.includes(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}
