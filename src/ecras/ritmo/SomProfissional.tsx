// Ritmo · Som, em Profissional: equalizador de 4 bandas, compressor, «s», eco e descida da música, por pista.
// Os filtros são do ffmpeg (src-tauri/src/corte/som.rs) e o ficheiro tratado é o mesmo no visor e na exportação.
import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Botao, Cartao } from "../base/componentes";
import { Regua } from "../corte/Musica";
import type { Musica, Pista, Projecto } from "../corte/projecto";
import type { NoMontar } from "../montar/contexto";
import { useRascunho } from "./rascunho";
import { BANDAS, ganhoEm, GANHO_MAXIMO, hzDe, neutra, PISTA_NEUTRA, xDe } from "./som";
import "./ritmo.css";

type Nome = "voz" | "musica";
const PISTAS: { id: Nome; nome: string }[] = [
  { id: "voz", nome: "Voz" },
  { id: "musica", nome: "Música" },
];

const dbs = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${String(Math.abs(v)).replace(".", ",")} dB`;
const pct = (v: number) => (v === 0 ? "desligado" : `${v}%`);

export function SomProfissional({ projecto, edicao, alterar }: NoMontar) {
  const [nome, setNome] = useState<Nome>("voz");
  const musica = projecto.linha_do_tempo.faixas.find((f) => f.musica)?.musica ?? null;
  const guardada = projecto.som[nome] ?? PISTA_NEUTRA;
  const { valor: pista, mudar } = useRascunho(nome, guardada, (n, p) => {
    void edicao.editar(`Som: ${n === "voz" ? "voz" : "música"}`, (x: Projecto) => ({ ...x, som: { ...x.som, [n]: p } })).catch(() => undefined);
  });
  const naMusica = (muda: Partial<Musica>) =>
    alterar((p) => ({ ...p, linha_do_tempo: { ...p.linha_do_tempo, faixas: p.linha_do_tempo.faixas.map((f) => (f.musica ? { ...f, musica: { ...f.musica, ...muda } } : f)) } }));
  const naBanda = (i: number, g: number) => mudar({ ...pista, eq: pista.eq.map((x, k) => (k === i ? g : x)) as Pista["eq"] });

  return (
    <Cartao titulo="Som profissional">
      <div className="corte-pilha">
        <div className="segmentos" role="group" aria-label="Pista">
          {PISTAS.map((p) => (
            <button key={p.id} type="button" aria-pressed={nome === p.id} onClick={() => setNome(p.id)}>
              {p.nome}{neutra(projecto.som[p.id]) ? "" : " ·"}
            </button>
          ))}
        </div>
        {nome === "musica" && !musica && <p className="mut">A peça ainda não tem música. O que mexeres aqui fica para quando tiver.</p>}

        <span className="forte">Equalizador</span>
        <Curva eq={pista.eq} mudar={naBanda} />
        {BANDAS.map((b, i) => (
          <Regua key={b.hz} rotulo={b.nome} valor={pista.eq[i]} min={-GANHO_MAXIMO} max={GANHO_MAXIMO} passo={0.5} texto={dbs} onMudar={(g) => naBanda(i, g)} />
        ))}

        <span className="forte">Dinâmica</span>
        <Regua rotulo="Compressor" valor={pista.comp} min={0} max={100} passo={5} texto={pct} onMudar={(comp) => mudar({ ...pista, comp })} />
        {nome === "voz" && <Regua rotulo="Suavizar os «s»" valor={pista.ess} min={0} max={100} passo={5} texto={pct} onMudar={(ess) => mudar({ ...pista, ess })} />}
        <Regua rotulo="Eco de sala" valor={pista.eco} min={0} max={100} passo={5} texto={pct} onMudar={(eco) => mudar({ ...pista, eco })} />

        {nome === "musica" && musica && (
          <>
            <span className="forte">Mistura</span>
            <Regua
              rotulo="Descer quando se fala"
              valor={musica.baixar_db}
              min={6}
              max={20}
              passo={1}
              texto={(v) => `cerca de ${v} dB`}
              onMudar={(baixar_db) => naMusica({ baixar_db })}
            />
            <Regua
              rotulo="Subir quando ninguém fala"
              valor={musica.subir_db}
              min={0}
              max={12}
              passo={1}
              texto={(v) => (v === 0 ? "não sobe" : `até ${v} dB`)}
              onMudar={(subir_db) => naMusica({ subir_db })}
            />
          </>
        )}
        <div className="corte-linha corte-entre">
          <span className="mut">Ouve-se no visor uns segundos depois de mexeres.</span>
          <Botao disabled={neutra(pista)} onClick={() => mudar(PISTA_NEUTRA)}>Tirar tudo</Botao>
        </div>
      </div>
    </Cartao>
  );
}

const [L, A] = [300, 130];
const y = (g: number) => A / 2 - (g / (GANHO_MAXIMO + 3)) * (A / 2);

/** A curva que o som leva. Os quatro pontos arrastam-se; no teclado, as setas para cima e para baixo. */
function Curva({ eq, mudar }: { eq: Pista["eq"]; mudar: (i: number, g: number) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const linha = useMemo(() => Array.from({ length: 91 }, (_, k) => `${k ? "L" : "M"}${((k / 90) * L).toFixed(1)} ${y(ganhoEm(eq, hzDe(k / 90))).toFixed(1)}`).join(""), [eq]);
  const certo = (g: number) => Math.max(-GANHO_MAXIMO, Math.min(GANHO_MAXIMO, Math.round(g * 2) / 2));
  const arrastar = (e: PointerEvent<SVGCircleElement>, i: number) => {
    const r = svg.current?.getBoundingClientRect();
    if (!r || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const py = ((e.clientY - r.top) / r.height) * A;
    mudar(i, certo(((A / 2 - py) / (A / 2)) * (GANHO_MAXIMO + 3)));
  };
  const tecla = (e: KeyboardEvent, i: number) => {
    const passo = { ArrowUp: 0.5, ArrowDown: -0.5 }[e.key];
    if (!passo) return;
    e.preventDefault();
    mudar(i, certo(eq[i] + passo));
  };
  return (
    <svg ref={svg} className="ritmo-eq" viewBox={`0 0 ${L} ${A}`} role="group" aria-label="Curva do equalizador">
      {[-12, -6, 0, 6, 12].map((g) => <line key={g} x1="0" x2={L} y1={y(g)} y2={y(g)} className={g === 0 ? "zero" : ""} />)}
      {[100, 1000, 10_000].map((hz) => <text key={hz} x={xDe(hz) * L} y={A - 4} textAnchor="middle">{hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`}</text>)}
      <path d={linha} />
      {BANDAS.map((b, i) => (
        <circle
          key={b.hz}
          cx={xDe(b.hz) * L}
          cy={y(eq[i])}
          r="7"
          tabIndex={0}
          role="slider"
          aria-label={b.nome}
          aria-valuemin={-GANHO_MAXIMO}
          aria-valuemax={GANHO_MAXIMO}
          aria-valuenow={eq[i]}
          aria-valuetext={dbs(eq[i])}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => arrastar(e, i)}
          onKeyDown={(e) => tecla(e, i)}
        />
      ))}
    </svg>
  );
}
