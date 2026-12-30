// A linha por baixo dos menus: a letra, o corpo e o alinhamento de quem está num texto; senão, a página e o que está escolhido.
import { useLingua } from "../../lingua/lingua";
import { BotaoIc } from "../foto/campos";
import { Numero } from "../vetor/Janelas";
import { Escolha } from "../vetor/Painel";
import { ferramenta } from "./Ferramentas";
import { useLetras } from "./letras";
import { emMm } from "./vista";
import { nomeDe } from "./mensagens";
import { fazer, mudarDeMesa, usePagina } from "./trabalho";
import type { Estado } from "./tipos";

/** O estilo da letra nova mais parecido com o que lá estava: mudar de letra não tira o negrito a ninguém sem razão. */
export const estiloParecido = (estilos: string[], antes: string) => estilos.find((e) => e === antes) ?? estilos.find((e) => /^(regular|roman|book|normal)$/i.test(e)) ?? estilos[0];
export const mudarLetra = (attrs: Record<string, unknown>) => void fazer("type.char", { attrs });
export const mudarParagrafo = (attrs: Record<string, unknown>) => void fazer("type.para", { attrs });

export function EscolherLetra({ texto, nomes }: { texto: NonNullable<Estado["texto"]>; nomes: { familia: string; estilo: string } }) {
  const letras = useLetras();
  const { fontFamily, fontStyle } = texto.letra;
  const estilos = letras.find((l) => l.familia === fontFamily)?.estilos ?? [];
  return (
    <>
      <Escolha nome={nomes.familia} valor={fontFamily} de={letras.map((l) => [l.familia, l.familia])} onMudar={(f) => mudarLetra({ fontFamily: f, fontStyle: estiloParecido(letras.find((l) => l.familia === f)!.estilos, fontStyle) })} />
      <Escolha nome={nomes.estilo} valor={fontStyle} de={estilos.map((e) => [e, e])} onMudar={(e) => mudarLetra({ fontStyle: e })} />
    </>
  );
}
export const ALINHAMENTOS = [["left", "vt.x.esquerda", "M4 6h16M4 10h10M4 14h16M4 18h9"], ["center", "vt.x.centro", "M4 6h16M7 10h10M4 14h16M8 18h8"], ["right", "vt.x.direita", "M4 6h16M10 10h10M4 14h16M11 18h9"], ["leftJustified", "vt.just.justifyLeft", "M4 6h16M4 10h16M4 14h16M4 18h9"], ["fullyJustified", "vt.just.justifyAll", "M4 6h16M4 10h16M4 14h16M4 18h16"]] as const;
export function Alinhamento({ align }: { align: string }) {
  const { t } = useLingua();
  return (
    <div className="vetor-botoes" role="group" aria-label={t("pg.alinhar_texto")}>
      {ALINHAMENTOS.map(([id, nome, d]) => (
        <button key={id} type="button" className="foto-ic" data-alinhar={id} title={t(nome)} aria-label={t(nome)} aria-pressed={align === id} onClick={() => mudarParagrafo({ align: id })}>
          <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" aria-hidden="true"><path d={d} /></svg>
        </button>
      ))}
    </div>
  );
}

export function Opcoes({ pagina }: { pagina: string }) {
  const { t, lingua } = useLingua();
  const { ferramenta: id, estado } = usePagina();
  if (!estado) return null;
  const { texto, medida } = estado;
  const l = texto?.letra;
  const corpo = l ? (l.leading.kind === "auto" ? null : l.leading.value) : null;
  return (
    <div className="foto-opcoes" role="toolbar" aria-label={t("vt.p.opcoes")}>
      <b>{ferramenta(id)?.nome[lingua]}</b>
      {estado.aEditarMestras && <span className="pagina-na-mestra" role="status">{t("pg.na_mestra")} <button type="button" className="botao botao-secundario" onClick={() => void mudarDeMesa(false)}>{t("pg.sair_da_mestra")}</button></span>}
      {texto && l ? (
        <>
          <EscolherLetra texto={texto} nomes={{ familia: t("pg.letra"), estilo: t("vt.x.estilo") }} />
          <Numero nome={t("pg.corpo")} unidade="pt" min={0.1} max={1296} valor={l.size} onMudar={(size) => mudarLetra({ size })} />
          <Numero nome={t("vt.x.entrelinha")} unidade="pt" min={0} max={5000} valor={corpo} varios={t("vt.x.auto")} onMudar={(value) => mudarLetra({ leading: { kind: "points", value } })} />
          <Alinhamento align={texto.paragrafo.align} />
          {estado.objecto?.caixaDeTexto && <Numero nome={t("vt.x.colunas")} min={1} max={40} valor={estado.objecto.caixaDeTexto.columns} onMudar={(n) => void fazer("object.textFrameOptions", { columns: Math.round(n) })} />}
        </>
      ) : (
        <span className="mut">{estado.quantos === 0
          ? `${nomeDe(t, pagina)} · ${emMm(medida.pageWidth).toLocaleString(lingua, { maximumFractionDigits: 1 })} × ${emMm(medida.pageHeight).toLocaleString(lingua, { maximumFractionDigits: 1 })} mm`
          : t(estado.quantos === 1 ? "pg.um_escolhido" : "vt.g.varios", { n: estado.quantos })}</span>
      )}
      {estado.quantos > 0 && <BotaoIc n="lixo" nome={t("vt.edit.clear")} onClick={() => void fazer("edit.clear")} />}
    </div>
  );
}
