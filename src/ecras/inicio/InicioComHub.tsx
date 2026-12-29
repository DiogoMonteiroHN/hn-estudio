// F3 · «O meu trabalho» e Vídeo › Peças: as peças de quem entrou, lidas do Hub. Sem sessão, pede para entrar com a conta do Hub.
import type { ReactNode } from "react";
import { useLingua } from "../../lingua/lingua";
import { Cabecalho } from "../base/componentes";
import { useFilaDoHub, useSessaoDoHub } from "./hub";
import { Entrar, PecasNoHub } from "./LigacaoAoHub";
import "./hub.css";

export default function InicioComHub({ children, soVideos }: { children?: ReactNode; soVideos?: boolean }) {
  const { t } = useLingua();
  const sessao = useSessaoDoHub();
  const fila = useFilaDoHub(!!sessao.quem);

  return (
    <div className="ecra">
      <Cabecalho titulo={t(soVideos ? "v.pecas" : "m.trabalho")} />
      {sessao.quem ? (
        <PecasNoHub quem={sessao.quem} fila={fila} sair={sessao.sair} soVideos={soVideos}>{children}</PecasNoHub>
      ) : sessao.aVerificar ? (
        <p className="mut">{t("hub.a_ligar")}</p>
      ) : sessao.semRede ? (
        <p className="hub-erro" role="alert">{sessao.erro} {t("entrar.outra_vez")}</p>
      ) : (
        <Entrar onEntrar={sessao.entrar} erro={sessao.erro} />
      )}
      {!sessao.quem && children}
    </div>
  );
}
