// Hoje e Filmar: o que já existe, mais o que as outras frentes registarem (registo.tsx · NOS_SITIOS).
import Claquete from "../claquete/Claquete"; // F2
import InicioComHub from "../inicio/InicioComHub"; // F3
import { Lugar } from "./Lugar";

export function Hoje() {
  return (
    <>
      <InicioComHub />
      <Lugar onde="hoje" />
    </>
  );
}

/** Lista de planos e claquete QR. */
export function Filmar() {
  return (
    <div className="ecra">
      <Lugar onde="filmar" />
      <Claquete />
    </div>
  );
}
