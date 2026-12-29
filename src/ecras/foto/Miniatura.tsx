// A miniatura de uma camada ou da máscara dela. Só se pede ao motor quando se pára de mexer: o gesto vem sempre primeiro.
import { useEffect, useRef } from "react";
import { motor } from "./motor";
import { emCurso, esperarPrevia } from "./trabalho";

const LADO = 64;
export function Miniatura({ camada, versao, mascara = false, apagada = false }: { camada: number; versao: string; mascara?: boolean; apagada?: boolean }) {
  const tela = useRef<HTMLCanvasElement>(null);
  const jaHa = useRef(false);
  useEffect(() => {
    let vivo = true;
    const pedir = async () => {
      while (vivo && emCurso()) await esperarPrevia();
      if (!vivo) return;
      const m = await motor.miniatura(camada, LADO, mascara).catch(() => null);
      const c = tela.current;
      if (!vivo || !m || !c) return;
      jaHa.current = true;
      Object.assign(c, { width: m.largura, height: m.altura });
      c.getContext("2d")?.putImageData(new ImageData(m.pixeis, m.largura, m.altura), 0, 0);
      c.dataset.versao = versao;
    };
    const r = setTimeout(() => void pedir(), jaHa.current ? 500 : 30);
    return () => { vivo = false; clearTimeout(r); };
  }, [camada, versao, mascara]);
  return <canvas ref={tela} className={`foto-mini ${apagada ? "apagada" : ""}`} width={1} height={1} aria-hidden="true" />;
}
