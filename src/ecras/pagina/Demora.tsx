import { useEffect, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import { Botao } from "../base/componentes";
import { motor } from "./motor";
import { usePagina } from "./trabalho";

/** Quando o motor demora mais do que é razoável, há como o parar. */
export function Demora() {
  const { t } = useLingua();
  const { ocupado } = usePagina();
  const [muito, setMuito] = useState(0);
  useEffect(() => {
    setMuito(0);
    if (!ocupado) return;
    const r = [setTimeout(() => setMuito(1), 600), setTimeout(() => setMuito(2), 15_000)];
    return () => r.forEach(clearTimeout);
  }, [ocupado]);
  if (!muito) return null;
  return <div className="foto-demora" role="status"><span>{t(muito === 2 ? "f.demora" : "f.a_trabalhar")}</span>{muito === 2 && <Botao onClick={() => void motor.parar()}>{t("f.parar")}</Botao>}</div>;
}
