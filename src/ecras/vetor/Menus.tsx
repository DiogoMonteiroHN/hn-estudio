// A linha dos menus. Os grupos dentro de um menu abrem-se no mesmo sítio, sem segundas janelas a fugir do rato.
import { useEffect, useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import type { Chave } from "../../lingua/textos";
import { DAS_GUIAS, INTERRUPTORES, MENUS, type Entrada, type Interruptor, type NoDoMenu } from "./comandos";
import type { Vista } from "./tipos";

export interface Accao { nome: Chave; tecla?: string; fazer: () => void }
interface Props { escolhidos: number; vista: Vista; guiasTrancadas: boolean; reguas: boolean; ficheiro: (Accao | null)[]; ver: (Accao | null)[]; correr: (e: Entrada) => void; trocar: (i: Interruptor) => void; trocarReguas: () => void }

export function Menus({ escolhidos, vista, guiasTrancadas, reguas, ficheiro, ver, correr, trocar, trocarReguas }: Props) {
  const { t } = useLingua();
  const [aberto, setAberto] = useState<string | null>(null);
  const [dentro, setDentro] = useState<string | null>(null);
  const linha = useRef<HTMLElement>(null);
  const abrir = (k: string | null) => { setAberto(k); setDentro(null); };
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => !linha.current?.contains(e.target as Node) && abrir(null);
    const tecla = (e: KeyboardEvent) => {
      const itens = [...(linha.current?.querySelectorAll<HTMLButtonElement>("[role=menu] button:not(:disabled)") ?? [])];
      const i = itens.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === "Escape") abrir(null);
      else if (e.key === "ArrowDown") itens[(i + 1) % itens.length]?.focus();
      else if (e.key === "ArrowUp") itens[(i <= 0 ? itens.length : i) - 1]?.focus();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("pointerdown", fora);
    window.addEventListener("keydown", tecla, true);
    return () => {
      window.removeEventListener("pointerdown", fora);
      window.removeEventListener("keydown", tecla, true);
    };
  }, [aberto]);

  const botao = (chave: string, nome: string, f: () => void, m: { tecla?: string; disabled?: boolean; visto?: boolean; id?: string } = {}) => (
    <button key={chave} type="button" role={m.visto === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={m.visto} data-comando={m.id} disabled={m.disabled} onClick={() => { abrir(null); f(); }}>
      <span className="vetor-visto">{m.visto ? "✓" : ""}</span><span className="cresce">{nome}</span>{m.tecla && <kbd>{m.tecla}</kbd>}
    </button>
  );
  const nos = (v: NoDoMenu[], prefixo: string) => v.map((n, i) => {
    const k = `${prefixo}.${i}`;
    if (!n) return <hr key={k} />;
    if ("dentro" in n) {
      const sim = dentro === k;
      return (
        <div key={k}>
          <button type="button" role="menuitem" aria-expanded={sim} onClick={() => setDentro(sim ? null : k)}><span className="vetor-visto" /><span className="cresce">{t(n.nome)}</span><span aria-hidden="true">{sim ? "▾" : "▸"}</span></button>
          {sim && <div className="vetor-dentro" role="group">{nos(n.dentro, k)}</div>}
        </div>
      );
    }
    return botao(k, t(n.nome), () => correr(n), { tecla: n.tecla, disabled: escolhidos < (n.precisa ?? 0), visto: n.id === "view.guides.lock" ? guiasTrancadas : undefined, id: n.id + (n.p ? `:${Object.values(n.p)[0]}` : "") });
  });
  const accoes = (v: (Accao | null)[], p: string) => v.map((a, i) => (a ? botao(`${p}${i}`, t(a.nome), a.fazer, { tecla: a.tecla, id: a.nome }) : <hr key={`${p}${i}`} />));
  const menu = (k: string, nome: Chave, conteudo: () => React.ReactNode) => (
    <div key={k} className="vetor-menu-topo">
      <button type="button" aria-haspopup="menu" aria-expanded={aberto === k} data-menu={k} onClick={() => abrir(aberto === k ? null : k)} onPointerEnter={() => aberto && aberto !== k && abrir(k)}>{t(nome)}</button>
      {aberto === k && <div className="foto-menu vetor-menu" role="menu" aria-label={t(nome)}>{conteudo()}</div>}
    </div>
  );
  return (
    <nav ref={linha} className="vetor-menus">
      {menu("ficheiro", "vt.menu.ficheiro", () => accoes(ficheiro, "f"))}
      {MENUS.map((m) => menu(m.nome.slice(8), m.nome, () => nos(m.dentro, m.nome)))}
      {menu("ver", "vt.menu.ver", () => (
        <>
          {accoes(ver, "v")}<hr />
          {INTERRUPTORES.map((i) => botao(i.id, t(i.nome), () => trocar(i.id), { tecla: i.tecla, visto: vista[i.id], id: `ver.${i.id}` }))}
          {botao("reguas", t("vt.ver.reguas"), trocarReguas, { tecla: "Ctrl+R", visto: reguas, id: "ver.reguas" })}<hr />
          {nos(DAS_GUIAS, "guias")}
        </>
      ))}
    </nav>
  );
}
