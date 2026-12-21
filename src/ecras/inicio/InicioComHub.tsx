// F3 · O Início com a fila verdadeira do Hub. Sem sessão, pede para entrar com a conta do Hub.
// O ecrã é o da F4 (`base/Inicio`); aqui só se lhe passam os dados.
import { Inicio } from "../base/Inicio";
import { Cabecalho } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { useFilaDoHub, useSessaoDoHub } from "./hub";
import { Entrar, PecasNoHub } from "./LigacaoAoHub";
import { paraOInicio } from "./paraOInicio";
import "./hub.css";

export default function InicioComHub() {
  const nav = useNavegacao();
  const sessao = useSessaoDoHub();
  const fila = useFilaDoHub(!!sessao.quem);

  if (!sessao.quem) {
    return (
      <div className="ecra">
        <Cabecalho titulo="A tua fila de hoje" estadoHub={nav.ligacaoHub} />
        {sessao.aVerificar ? (
          <p className="mut">A ligar ao Hub…</p>
        ) : sessao.semRede ? (
          <p className="hub-erro" role="alert">{sessao.erro} A tentar outra vez de 30 em 30 s.</p>
        ) : (
          <Entrar onEntrar={sessao.entrar} erro={sessao.erro} />
        )}
      </div>
    );
  }

  const videos = fila.pecas.filter((p) => p.e_video);
  return (
    <div className="hub-inicio">
      <Inicio fila={videos.map(paraOInicio)} brutos={[]} exemplo={false} />
      <div className="ecra">
        <PecasNoHub quem={sessao.quem} fila={fila} sair={sessao.sair} />
      </div>
    </div>
  );
}
