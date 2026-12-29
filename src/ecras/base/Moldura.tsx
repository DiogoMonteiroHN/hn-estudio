import type { ReactNode } from "react";
import { LINGUAS, escolherLingua, lerLingua, useLingua } from "../../lingua/lingua";
import { EstadoHub } from "./componentes";
import { ENSAIO } from "./ensaio";
import { Icone } from "./Icone";
import { BARRAS, MODULOS, ONDE } from "./modulos";
import { useNavegacao } from "./navegacao";

/**
 * A moldura comum aos módulos: em cima a marca, o Hub, a língua e o tema; à esquerda a barra do módulo, com «Voltar ao
 * Estúdio». A editar, a barra encolhe para ícones. O Início não tem barra.
 */
export function Moldura({ children }: { children: ReactNode }) {
  const nav = useNavegacao();
  const { lingua, t } = useLingua();
  const outro = nav.tema === "escuro" ? "claro" : "escuro";
  const { modulo, aEditar } = ONDE[nav.ecra];
  const deste = MODULOS.find((m) => m.id === modulo);

  return (
    <div className={`moldura ${deste ? (aEditar ? "a-editar" : "em-modulo") : "no-inicio"}`}>
      {deste && (
        <nav className="barra" aria-label={t("modulo", { nome: t(deste.nome) })}>
          {!aEditar && (
            <div className="barra-modulo">
              <Icone nome={deste.icone} tamanho={22} />
              {t(deste.nome)}
            </div>
          )}
          <button type="button" className="barra-item" onClick={() => nav.ir("inicio")} title={t("voltar")} aria-label={t("voltar")}>
            <Icone nome="estudio" />
            {aEditar ? t("estudio") : t("voltar")}
          </button>
          {modulo && BARRAS[modulo].length > 0 && <span className="barra-linha" />}
          {modulo && BARRAS[modulo].map(({ ecra, nome, icone }) => (
            <button
              key={ecra}
              type="button"
              className={`barra-item ${ecra === nav.ecra ? "activo" : ""}`}
              aria-current={ecra === nav.ecra ? "page" : undefined}
              onClick={() => nav.ir(ecra)}
              title={t(nome)}
            >
              <Icone nome={icone} />
              {t(nome)}
            </button>
          ))}
        </nav>
      )}
      <div className="topo">
        <span className="topo-marca" role="img" aria-label="Hit Nails" />
        <span className={deste && aEditar ? "topo-modulo" : "mut"}>{deste && aEditar ? t(deste.nome) : t("estudio")}</span>
        {ENSAIO && <span className="chip topo-ensaio" title={t("ensaio.sobre")}>{t("ensaio")}</span>}
        <span className="cresce" />
        <EstadoHub estado={nav.ligacaoHub} />
        <select className="botao botao-secundario topo-lingua" aria-label={t("lingua")} value={lingua} onChange={(e) => escolherLingua(lerLingua(e.target.value))}>
          {LINGUAS.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
        </select>
        <button type="button" className="botao botao-secundario topo-tema" onClick={() => nav.mudarTema(outro)}>
          <Icone nome={outro === "claro" ? "sol" : "lua"} tamanho={18} />
          {t(`tema.${outro}`)}
        </button>
        {modulo === "video" && (
          <button
            type="button"
            className={`botao topo-entregar ${nav.prontoParaEntregar ? "botao-principal" : "botao-secundario"}`}
            aria-current={nav.ecra === "entregar" ? "page" : undefined}
            onClick={() => nav.ir("entregar")}
          >
            <Icone nome="entregar" tamanho={18} />
            {t("entregar")}
          </button>
        )}
      </div>
      <main className="area">{children}</main>
    </div>
  );
}
