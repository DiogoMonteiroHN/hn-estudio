import type { ReactNode } from "react";
import { Cabecalho, Cartao } from "./componentes";
import { useNavegacao } from "./navegacao";

/** Espaço que ainda não existe. `children` permite pôr atalhos para o que já há (ex.: Capa no Entregar). */
export function EmBreve({ nome, children }: { nome: string; children?: ReactNode }) {
  const nav = useNavegacao();
  return (
    <div className="ecra">
      <Cabecalho
        sobre={nav.peca ? `${nav.peca.tipo} · ${nav.peca.titulo}` : undefined}
        titulo={nome}
        estadoHub={nav.ligacaoHub}
      />
      <Cartao>
        <div className="em-breve">
          <span className="chip">em breve</span>
          <p className="mut">Este espaço ainda não está construído. Entra numa das próximas versões.</p>
          {children}
        </div>
      </Cartao>
    </div>
  );
}
