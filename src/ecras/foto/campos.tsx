// As peças do painel da Foto: a barra que se arrasta, a cor (com as da marca) e o botão só com ícone.
import { useEffect, useRef, useState, type ButtonHTMLAttributes } from "react";
import { useLingua } from "../../lingua/lingua";
import type { CorDaMarca } from "../capa/marca";
import { Ic } from "./icones";
import { emCurso, esperarPrevia, novoGesto } from "./trabalho";

/** `onMudar` recebe também a chave do gesto: arrastar uma vez é um passo só no «Desfazer». */
export function Barra({ nome, valor, min, max, passo = 1, base, unidade = "", onMudar }: {
  nome: string; valor: number; min: number; max: number; passo?: number; base?: number; unidade?: string; onMudar: (v: number, chave: string) => void;
}) {
  const [vivo, setVivo] = useState<number | null>(null);
  const chave = useRef("");
  const vez = useRef(0);
  /** Enquanto se mexe vale o que está na barra: o `valor` que chega pode ainda ser o de uma prévia anterior. */
  const mudar = (n: number, k: string) => {
    const esta = ++vez.current;
    setVivo(n);
    onMudar(n, k);
    void esperarPrevia().then(() => vez.current === esta && setVivo(null));
  };
  const v = vivo ?? valor;
  const casas = passo < 0.1 ? 2 : passo < 1 ? 1 : 0;
  const comecar = () => (chave.current = novoGesto(nome));
  return (
    <label className="foto-barra">
      <span>{nome}</span>
      <output>{v.toFixed(casas)}{unidade}</output>
      <input
        type="range" min={min} max={max} step={passo} value={v} aria-label={nome}
        onPointerDown={comecar}
        // Toques seguidos, mais depressa do que o motor desenha, são um gesto só: senão ficavam todos em fila.
        onKeyDown={(e) => !e.repeat && !(chave.current && emCurso()) && comecar()}
        onChange={(e) => mudar(Number(e.target.value), chave.current || comecar())}
        onDoubleClick={() => base !== undefined && mudar(base, comecar())}
      />
    </label>
  );
}

export function EscolherCor({ nome, cor, daMarca, onMudar }: { nome: string; cor: string; daMarca: CorDaMarca[]; onMudar: (cor: string, chave: string) => void }) {
  const chave = useRef("");
  const [escrita, setEscrita] = useState<string | null>(null);
  const agora = cor.slice(0, 7).toUpperCase();
  const escrever = (v: string) => {
    const h = `#${v.replace(/^#/, "")}`;
    if (/^#[0-9a-f]{6}$/i.test(h) && h.toUpperCase() !== agora) onMudar(h.toUpperCase(), novoGesto("cor"));
    setEscrita(null);
  };
  return (
    <div className="foto-cor">
      <span className="foto-cor-nome">{nome}</span>
      <input type="color" aria-label={nome} value={agora.toLowerCase()} onFocus={() => (chave.current = novoGesto("cor"))} onChange={(e) => onMudar(e.target.value.toUpperCase(), chave.current)} />
      <input className="campo foto-hex" aria-label={`${nome} #`} value={escrita ?? agora} maxLength={7} onChange={(e) => setEscrita(e.target.value)} onBlur={(e) => escrever(e.target.value)} onKeyDown={(e) => e.key === "Enter" && escrever(e.currentTarget.value)} />
      <div className="foto-amostras">
        {[...daMarca, { nome: "#FFFFFF", hex: "#FFFFFF" }, { nome: "#17171C", hex: "#17171C" }].map((c) => (
          <button key={c.hex + c.nome} type="button" title={c.nome} aria-label={c.nome} aria-pressed={c.hex === agora} style={{ background: c.hex }} onClick={() => onMudar(c.hex, novoGesto("cor"))} />
        ))}
      </div>
    </div>
  );
}

export function BotaoIc({ n, nome, className = "", ...resto }: { n: Parameters<typeof Ic>[0]["n"]; nome: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`foto-ic ${className}`.trim()} title={nome} aria-label={nome} {...resto}><Ic n={n} /></button>;
}

/** Uma janela por cima, com Esc para fechar. */
export function Janela({ titulo, fechar, children }: { titulo: string; fechar: () => void; children: React.ReactNode }) {
  const { t } = useLingua();
  const d = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!d.current?.open) d.current?.showModal();
  }, []);
  return (
    <dialog ref={d} className="foto-dialogo" aria-label={titulo} onCancel={(e) => { e.preventDefault(); fechar(); }}>
      <header><h2>{titulo}</h2><BotaoIc n="fechar" nome={t("f.fechar")} onClick={fechar} /></header>
      {children}
    </dialog>
  );
}
