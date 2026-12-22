import type { ReactNode } from "react";
import { EstadoHub } from "./componentes";
import { Icone } from "./Icone";
import { useNavegacao, type Sitio } from "./navegacao";

const SITIOS: { id: Sitio; nome: string }[] = [
  { id: "hoje", nome: "Hoje" },
  { id: "filmar", nome: "Filmar" },
  { id: "montar", nome: "Montar" },
  { id: "entregar", nome: "Entregar" },
];

/** A moldura do editor: os quatro sítios à esquerda, a marca, o Hub e o tema em cima. */
export function Moldura({ sitio, children }: { sitio: Sitio; children: ReactNode }) {
  const nav = useNavegacao();
  const outro = nav.tema === "escuro" ? "claro" : "escuro";

  return (
    <div className="moldura">
      <nav className="barra" aria-label="HN Estúdio">
        {SITIOS.map(({ id, nome }) => (
          <button
            key={id}
            type="button"
            className={`barra-item ${id === sitio ? "activo" : ""}`}
            aria-current={id === sitio ? "page" : undefined}
            onClick={() => nav.ir(id, nav.peca)}
            title={nome}
          >
            <Icone nome={id} />
            {nome}
          </button>
        ))}
      </nav>
      <div className="topo">
        <span className="topo-marca" role="img" aria-label="Hit Nails" />
        <span className="mut">Estúdio</span>
        <span className="cresce" />
        <EstadoHub estado={nav.ligacaoHub} />
        <button type="button" className="botao botao-secundario topo-tema" onClick={() => nav.mudarTema(outro)}>
          <Icone nome={outro === "claro" ? "sol" : "lua"} tamanho={18} />
          Tema {outro}
        </button>
      </div>
      <main className="area">{children}</main>
    </div>
  );
}
