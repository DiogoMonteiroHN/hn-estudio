import type { ReactNode } from "react";
import { Icone, type NomeIcone } from "./Icone";
import { useNavegacao } from "./navegacao";

export interface ItemBarra {
  id: string;
  nome: string;
  icone: NomeIcone;
  /** Sem ecrã ainda: mostra «em breve». */
  emBreve: boolean;
}

/** Barra lateral com os espaços + área do ecrã. */
export function Moldura({
  itens,
  activo,
  children,
}: {
  itens: ItemBarra[];
  activo: string;
  children: ReactNode;
}) {
  const nav = useNavegacao();
  const escuro = nav.tema === "escuro";

  return (
    <div className="moldura">
      <nav className="barra" aria-label="Espaços de trabalho">
        <div className="barra-logo" aria-label="HN Estúdio">
          HN
        </div>
        {itens.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`barra-item ${item.id === activo ? "activo" : ""}`}
            aria-current={item.id === activo ? "page" : undefined}
            onClick={() => nav.ir(item.id, nav.peca)}
            title={item.emBreve ? `${item.nome} — em breve` : item.nome}
          >
            <Icone nome={item.icone} />
            {item.nome}
            {item.emBreve && <span className="barra-breve">em breve</span>}
          </button>
        ))}
        <button
          type="button"
          className="barra-tema"
          onClick={() => nav.mudarTema(escuro ? "claro" : "escuro")}
          aria-label={escuro ? "Mudar para o tema claro" : "Mudar para o tema escuro"}
          title={escuro ? "Tema claro" : "Tema escuro"}
        >
          <Icone nome={escuro ? "sol" : "lua"} />
        </button>
      </nav>
      <main className="area">{children}</main>
    </div>
  );
}
