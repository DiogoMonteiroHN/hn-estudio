// F3 · Hoje: as peças de quem entrou, lidas do Hub. Sem sessão, pede para entrar com a conta do Hub.
import type { ReactNode } from "react";
import { Cabecalho } from "../base/componentes";
import { useFilaDoHub, useSessaoDoHub } from "./hub";
import { Entrar, PecasNoHub } from "./LigacaoAoHub";
import "./hub.css";

export default function InicioComHub({ children }: { children?: ReactNode }) {
  const sessao = useSessaoDoHub();
  const fila = useFilaDoHub(!!sessao.quem);

  return (
    <div className="ecra">
      <Cabecalho titulo="Hoje" />
      {sessao.quem ? (
        <PecasNoHub quem={sessao.quem} fila={fila} sair={sessao.sair}>{children}</PecasNoHub>
      ) : sessao.aVerificar ? (
        <p className="mut">A ligar ao Hub…</p>
      ) : sessao.semRede ? (
        <p className="hub-erro" role="alert">{sessao.erro} A tentar outra vez de 30 em 30 s.</p>
      ) : (
        <Entrar onEntrar={sessao.entrar} erro={sessao.erro} />
      )}
      {!sessao.quem && children}
    </div>
  );
}
