// O meu trabalho, Peças do Vídeo e Filmar: o que já existe, mais o que as outras frentes registarem (registo.tsx · NOS_SITIOS).
import Claquete from "../claquete/Claquete"; // F2
import InicioComHub from "../inicio/InicioComHub"; // F3
import { Lugar } from "./Lugar";

/** «O meu trabalho»: as peças por prazo e, a seguir, o que está em «hoje» (montar em lote, o que a IA aprendeu). */
export function Hoje() {
  return (
    <InicioComHub>
      <Lugar onde="hoje" />
    </InicioComHub>
  );
}

/** Vídeo › Peças: a mesma fila, só com os vídeos. */
export function Pecas() {
  return <InicioComHub soVideos />;
}

/** Lista de planos e claquete QR; por cima o que está em «filmar» (conferir antes de desmontar). */
export function Filmar() {
  return (
    <div className="ecra">
      <Claquete>
        <Lugar onde="filmar" />
      </Claquete>
    </div>
  );
}
