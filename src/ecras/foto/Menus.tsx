// A barra de menus da Foto. Abre com o rato ou com o teclado (setas, Enter, Esc); passar para o lado com um aberto muda de menu.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as Tecla } from "react";
import { useLingua } from "../../lingua/lingua";
import { acesa, MENUS, type Accao, type Entrada } from "./accoes";
import { motor } from "./motor";
import { Ic } from "./icones";
import { situacao } from "./janelas";

const naApple = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);
const tecla = (x: string) => (naApple ? x.replace("Ctrl", "⌘").replace("Alt", "⌥").replace("Shift", "⇧").replace(/\+(?=.)/g, "") : x);

export function Menus({ fazer }: { fazer: (x: Accao) => void }) {
  const { t } = useLingua();
  const [aberto, setAberto] = useState<string | null>(null);
  const barra = useRef<HTMLDivElement>(null);
  const deOnde = (id: string) => barra.current?.querySelector<HTMLElement>(`[data-menu="${id}"]`);
  const ao = (sentido: 1 | -1) => {
    const i = MENUS.findIndex((m) => m.id === aberto);
    const m = MENUS[(i + sentido + MENUS.length) % MENUS.length];
    setAberto(m.id);
    deOnde(m.id)?.focus();
  };
  const fechar = () => { const b = aberto && deOnde(aberto); setAberto(null); if (b) b.blur(); };
  const m = MENUS.find((x) => x.id === aberto);
  const [recusados, setRecusados] = useState<ReadonlySet<string>>(new Set());
  const [aPerguntar, setAPerguntar] = useState(false);
  useEffect(() => {
    setRecusados(new Set());
    setAPerguntar(!!m);
    if (!m) return;
    let vivo = true;
    motor.apagados(comandosDe(m.itens)).then((r) => vivo && setRecusados(new Set(r)), () => undefined).finally(() => vivo && setAPerguntar(false));
    return () => { vivo = false; };
  }, [m]);
  const r = aberto ? deOnde(aberto)?.getBoundingClientRect() : null;
  return (
    <div className="foto-menus" role="menubar" aria-label={t("f.pn.menus")} aria-busy={aPerguntar} ref={barra}>
      {MENUS.map((x) => (
        <button
          key={x.id} type="button" role="menuitem" data-menu={x.id} aria-haspopup="menu" aria-expanded={aberto === x.id}
          onClick={() => setAberto(aberto === x.id ? null : x.id)} onPointerEnter={() => aberto && aberto !== x.id && setAberto(x.id)}
          onKeyDown={(e) => e.key === "ArrowDown" && !aberto && (e.preventDefault(), e.stopPropagation(), setAberto(x.id))}
        >{t(x.nome)}</button>
      ))}
      {m && r && (
        <>
          <div className="foto-fora foto-fora-menus" onPointerDown={fechar} />
          <Lista key={m.id} recusados={recusados} itens={m.itens} x={r.left} y={r.bottom + 4} fechar={fechar} lado={ao} escolher={(a) => { fechar(); fazer(a); }} />
        </>
      )}
    </div>
  );
}

const comandosDe = (itens: Entrada[]): string[] => itens.flatMap((e) => (e === null ? [] : "itens" in e ? comandosDe(e.itens) : [e.como ?? e.id]));

function Lista({ recusados, itens, x, y, borda, fechar, voltar, lado, escolher }: {
  recusados: ReadonlySet<string>; itens: Entrada[]; x: number; y: number; /** O lado esquerdo do menu de onde este sai, para abrir do outro lado se não couber. */ borda?: number;
  fechar: () => void; voltar?: () => void; lado: (s: 1 | -1) => void; escolher: (a: Accao) => void;
}) {
  const { t } = useLingua();
  const st = situacao();
  const el = useRef<HTMLDivElement>(null);
  const [sub, setSub] = useState<{ i: number; x: number; y: number; borda: number } | null>(null);
  const [sitio, setSitio] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const { width, height } = el.current!.getBoundingClientRect();
    const [l, a] = [document.documentElement.clientWidth, document.documentElement.clientHeight];
    setSitio({ left: x + width > l - 8 ? Math.max(8, (borda ?? l - 8) - width) : x, top: Math.max(8, Math.min(y, a - 8 - height)) });
  }, [x, y]);
  useEffect(() => { el.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus({ preventScroll: true }); }, []);
  const abrir = (i: number) => {
    const b = el.current!.querySelector(`[data-i="${i}"]`)!.getBoundingClientRect();
    const r = el.current!.getBoundingClientRect();
    setSub({ i, x: r.right - 4, y: b.top - 6, borda: r.left + 4 });
  };
  const teclado = (e: Tecla) => {
    const bs = [...el.current!.querySelectorAll<HTMLElement>(":scope > button:not(:disabled)")];
    const i = bs.indexOf(document.activeElement as HTMLElement);
    const vai = (n: number) => bs[(n + bs.length) % bs.length]?.focus();
    const doSub = document.activeElement?.getAttribute("aria-haspopup") === "menu";
    const f = {
      ArrowDown: () => vai(i + 1), ArrowUp: () => vai(i < 0 ? -1 : i - 1), Home: () => vai(0), End: () => vai(-1),
      ArrowRight: () => (doSub ? abrir(Number((document.activeElement as HTMLElement).dataset.i)) : lado(1)),
      ArrowLeft: () => (voltar ? voltar() : lado(-1)), Escape: () => (voltar ?? fechar)(), Tab: fechar,
    }[e.key];
    e.stopPropagation(); // com um menu aberto, as teclas são dele: nem os atalhos da imagem lhes tocam
    if (f) { e.preventDefault(); f(); }
  };
  const aberto = sub && (itens[sub.i] as { itens: Entrada[] } | undefined);
  return (
    <>
      <div ref={el} className="foto-menu foto-menu-acima" role="menu" style={sitio} onKeyDown={teclado}>
        {itens.map((e, i) => {
          if (e === null) return <hr key={i} />;
          if ("itens" in e) return <button key={i} type="button" role="menuitem" data-i={i} data-sub={e.nome} aria-haspopup="menu" aria-expanded={sub?.i === i} onPointerEnter={() => abrir(i)} onClick={() => abrir(i)}><i /><span>{t(e.nome)}</span><kbd>›</kbd></button>;
          const visto = e.ligada?.(st);
          return (
            <button key={i} type="button" role={e.ligada ? "menuitemcheckbox" : "menuitem"} aria-checked={e.ligada ? !!visto : undefined} data-accao={e.id} disabled={!acesa(e, st, recusados)} onPointerEnter={() => setSub(null)} onClick={() => escolher(e)}>
              <i>{visto && <Ic n="certo" tamanho={14} />}</i><span>{t(e.nome)}</span>{e.tecla && <kbd>{tecla(e.tecla)}</kbd>}
            </button>
          );
        })}
      </div>
      {aberto && <Lista key={sub.i} recusados={recusados} itens={aberto.itens} x={sub.x} y={sub.y} borda={sub.borda} fechar={fechar} voltar={() => { const b = el.current?.querySelector<HTMLElement>(`[data-i="${sub.i}"]`); setSub(null); b?.focus(); }} lado={lado} escolher={escolher} />}
    </>
  );
}
