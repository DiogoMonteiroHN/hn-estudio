// O vídeo longo inteiro numa faixa por cima da linha do tempo: os capítulos, o bocado que se vê em baixo e o cursor.
// Com o teclado anda-se na régua do visor e na lista dos capítulos, que levam aos mesmos sítios.
import { useMemo, useRef, type PointerEvent } from "react";
import { duracao } from "../corte/api";
import type { Projecto } from "../corte/projecto";
import { moverCursorDoVisor, useCursorDoVisor } from "../corte/visorEventos";
import { seccoes } from "./aula";
import "./aula.css";

export function VistaGeral({ projecto, total, vista }: { projecto: Projecto; total: number; vista: { de: number; ate: number } }) {
  const faixa = useRef<HTMLDivElement>(null);
  const partes = useMemo(() => seccoes(projecto), [projecto.linha_do_tempo, projecto.ia.capitulos]); // eslint-disable-line react-hooks/exhaustive-deps
  const pct = (ms: number) => `${(ms / total) * 100}%`;
  const ir = (e: PointerEvent) => {
    const r = faixa.current?.getBoundingClientRect();
    if (r && r.width > 0) moverCursorDoVisor(Math.round(Math.max(0, Math.min(0.9999, (e.clientX - r.left) / r.width)) * total));
  };
  return (
    <div
      ref={faixa}
      className="aula-geral"
      role="img"
      aria-label={`O vídeo inteiro: ${duracao(total)}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        ir(e);
      }}
      onPointerMove={(e) => e.buttons === 1 && ir(e)}
    >
      {partes.map((x) => (
        <span key={x.inicio_ms} className="aula-parte" style={{ left: pct(x.inicio_ms), width: pct(x.fim_ms - x.inicio_ms) }} title={`${duracao(x.inicio_ms)}${x.titulo ? ` · ${x.titulo}` : ""}`}>
          {x.titulo || duracao(x.inicio_ms)}
        </span>
      ))}
      <span className="aula-janela" style={{ left: pct(vista.de), width: pct(vista.ate - vista.de) }} />
      <Agora projectoId={projecto.id} total={total} />
    </div>
  );
}

function Agora({ projectoId, total }: { projectoId: string; total: number }) {
  const c = useCursorDoVisor();
  if (!c?.na_linha || c.projecto_id !== projectoId) return null;
  return <span className="aula-agora" style={{ left: `${(Math.min(c.t_ms, total) / total) * 100}%` }} />;
}
