import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { LigacaoHub } from "./tipos";

// Peças de ecrã reutilizáveis. Regra do aspecto: rosa só na acção principal
// (variante "principal"), tudo o resto neutro; cantos 6–8 px; sem sombras.

type VarianteBotao = "principal" | "secundario" | "fantasma";

export function Botao({
  variante = "secundario",
  grande,
  className,
  ...resto
}: ButtonHTMLAttributes<HTMLButtonElement> & { variante?: VarianteBotao; grande?: boolean }) {
  const classes = ["botao", `botao-${variante}`, grande ? "botao-grande" : "", className ?? ""];
  return <button type="button" className={classes.join(" ").trim()} {...resto} />;
}

export function Cartao({
  titulo,
  contagem,
  children,
  className,
  rotulo,
}: {
  titulo?: string;
  contagem?: ReactNode;
  children: ReactNode;
  className?: string;
  rotulo?: string;
}) {
  return (
    <section className={`cartao ${className ?? ""}`.trim()} aria-label={rotulo ?? titulo}>
      {titulo && (
        <div className="cartao-topo">
          <h2>{titulo}</h2>
          {contagem !== undefined && <span className="mut">{contagem}</span>}
        </div>
      )}
      {children}
    </section>
  );
}

const TEXTO_HUB: Record<LigacaoHub, string> = {
  por_ligar: "Hub por ligar",
  a_ligar: "A ligar ao Hub…",
  ligado: "Hub ligado",
  sem_rede: "Sem ligação ao Hub",
};

/** A ligação ao Hub aparece sempre no ecrã (regra do plano). */
export function EstadoHub({ estado }: { estado: LigacaoHub }) {
  return (
    <span className={`estado-hub estado-hub-${estado}`} role="status">
      <span className="ponto" />
      {TEXTO_HUB[estado]}
    </span>
  );
}

export function Cabecalho({
  sobre,
  titulo,
  children,
  estadoHub,
}: {
  sobre?: ReactNode;
  titulo: string;
  children?: ReactNode;
  estadoHub?: LigacaoHub;
}) {
  return (
    <header className="cabecalho">
      <div>
        {sobre && <div className="cabecalho-sobre">{sobre}</div>}
        <h1>{titulo}</h1>
      </div>
      {estadoHub && <EstadoHub estado={estadoHub} />}
      <div className="cabecalho-accoes">{children}</div>
    </header>
  );
}

/** Interruptor acessível (role=switch). */
export function Interruptor({
  ligado,
  onMudar,
  titulo,
  detalhe,
}: {
  ligado: boolean;
  onMudar: (v: boolean) => void;
  titulo: string;
  detalhe?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={ligado}
      className="interruptor"
      onClick={() => onMudar(!ligado)}
    >
      <span className="interruptor-texto">
        <span className="forte">{titulo}</span>
        {detalhe && <span className="mut pequeno">{detalhe}</span>}
      </span>
      <span className={`interruptor-trilho ${ligado ? "ligado" : ""}`}>
        <span className="interruptor-bola" />
      </span>
    </button>
  );
}

/** «hoje», «amanhã», «ontem» ou dd/mm, e a cor do aviso. */
export function textoPrazo(prazo: string, hoje = new Date()): { texto: string; tom: "erro" | "aviso" | "normal" } {
  if (!prazo) return { texto: "sem prazo", tom: "normal" };
  const [a, m, d] = prazo.split("-").map(Number);
  if (!a || !m || !d) return { texto: prazo, tom: "normal" };
  const alvo = Date.UTC(a, m - 1, d);
  const base = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  const dias = Math.round((alvo - base) / 86_400_000);
  if (dias < 0) return { texto: dias === -1 ? "ontem" : `há ${-dias} dias`, tom: "erro" };
  if (dias === 0) return { texto: "hoje", tom: "erro" };
  if (dias === 1) return { texto: "amanhã", tom: "aviso" };
  return { texto: `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`, tom: "normal" };
}

/** 0:05, 1:31 — tempo em segundos como aparece nas notas. */
export function textoTempo(segundos: number): string {
  const s = Math.max(0, Math.floor(segundos));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
