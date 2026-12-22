// Na linha do tempo: onde o espectador crítico (Entregar, ecras/ia) parou. Discretas; saem quando se corrigem ou se dispensam.
import { duracao } from "../corte/api";
import type { Projecto } from "../corte/projecto";
import { moverCursorDoVisor } from "../corte/visorEventos";
import "./versoes.css";

export function MarcasDoEspectador({ projecto, total }: { projecto: Projecto; total: number }) {
  // O tempo é o do vídeo quando foi visto: um ponto que já não cabe no vídeo não tem onde ficar.
  const pontos = (projecto.ia.critica?.pontos ?? []).filter((x) => x.estado === "" && x.aos_ms < total);
  return (
    <>
      {pontos.map((x) => (
        <button
          key={x.id}
          type="button"
          className="versoes-marca"
          style={{ left: `${(x.aos_ms / total) * 100}%` }}
          aria-label={`Espectador crítico, aos ${duracao(x.aos_ms)}: ${x.o_que}`}
          title={`${x.o_que}\n${x.correccao}\n(Espectador crítico, aos ${duracao(x.aos_ms)} do vídeo que viu. Corrige-se em Entregar.)`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => moverCursorDoVisor(x.aos_ms)}
        />
      ))}
    </>
  );
}
