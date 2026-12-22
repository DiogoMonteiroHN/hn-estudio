// Na linha do tempo: onde o espectador crítico (Entregar, ecras/ia) parou. Discretas; saem quando se corrigem ou se dispensam.
import { duracao } from "../corte/api";
import type { Projecto } from "../corte/projecto";
import { moverCursorDoVisor } from "../corte/visorEventos";
import { ondeFicamOsPontos } from "./pontos";
import "./versoes.css";

export function MarcasDoEspectador({ projecto, total }: { projecto: Projecto; total: number }) {
  const pontos = ondeFicamOsPontos(projecto, total);
  return (
    <>
      {pontos.map((x) => (
        <button
          key={x.id}
          type="button"
          className="versoes-marca"
          style={{ left: `${(x.agora_ms / total) * 100}%` }}
          aria-label={`Espectador crítico, aos ${duracao(x.agora_ms)}: ${x.o_que}`}
          title={`${x.o_que}\n${x.correccao}\n(Espectador crítico, aos ${duracao(x.aos_ms)} do vídeo que viu. Corrige-se em Entregar.)`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => moverCursorDoVisor(x.agora_ms)}
        />
      ))}
    </>
  );
}
