// O ecrã de paginar: menus e opções em cima, ferramentas e páginas à esquerda, a folha ao meio, e à direita o que se regula.
import { COPIA, deOutroModulo } from "../base/copia";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import { Botao } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import type { LogoDaMarca } from "../capa/marca";
import { testeGanchos } from "../corte/api";
import { BotaoIc } from "../foto/campos";
import { Avisos } from "../foto/Dialogos";
import { deAtalho, eDoCampo, leiturasDe, lerTeclado } from "../vetor/atalhos";
import { useMarcas } from "../vetor/doHub";
import { lerLogotipo } from "../vetor/Marca";
import { Camadas } from "./Camadas";
import { folhaDoMotor, INSERIR, INTERRUPTORES, MESTRAS, pode, PROCURAR, teclasDe, TODAS, type Contexto, type Entrada, type Interruptor } from "./comandos";
import { Demora } from "./Demora";
import { Ferramentas, porAtalho } from "./Ferramentas";
import { Exportar, Procurar, Valores } from "./Janelas";
import { Marca } from "./Marca";
import { fraseDoErro, frasesDosAvisos } from "./mensagens";
import { Menus } from "./Menus";
import { Opcoes } from "./Opcoes";
import { nomeDaFolha, Paginas } from "./Paginas";
import { Estilos, Painel } from "./Painel";
import { Reguas } from "./Reguas";
import { Tela } from "./Tela";
import { calarAvisos, calarErro, calarPedidos, carregarTecla, colocar, colocarBytes, desfazer, emDia, escolherFerramenta, escrever, estaAEscrever, estaAMeio, fazer, guardarJa, mostrarFolha, mudarDeMesa, mudarVista, paginaAgora, reabrir, refazer, tudoFeito, usePagina } from "./trabalho";
import type { Problema } from "./tipos";
import { ajustada, aoDocumento, aproximada, emPt, folhaAVista, naFolha, REAL } from "./vista";
import "../foto/foto.css";
import "../vetor/vetor.css";
import "./pagina.css";

/** O que se põe na página. */
export const POR = ["ai", "eps", "pdf", "svg", "png", "jpg", "jpeg", "webp", "tif", "tiff", "bmp", "gif", "psd"];

export function Editor() {
  const { t } = useLingua();
  const nav = useNavegacao();
  const v = usePagina();
  if (v.fase === "aberto" && v.estado && v.dados) return <Aberto />;
  return (
    <div className="ecra foto-vazio">
      {v.fase === "a_abrir" ? <><p className="mut" role="status">{t("f.a_abrir")}</p><Demora /></> : (
        <>
          <p role={v.erro ? "alert" : undefined}>{v.erro ? fraseDoErro(t, v.erro) : t("pg.nada_aberto")}</p>
          <div className="foto-linha">
            {v.caminho && <Botao variante="principal" onClick={() => void reabrir()}>{t("f.reabrir")}</Botao>}
            <Botao variante={v.caminho ? "secundario" : "principal"} onClick={() => nav.ir("pagina")}>{t("pg.escolher")}</Botao>
          </div>
        </>
      )}
    </div>
  );
}

const SEPARADORES = ["propriedades", "estilos", "camadas", "marca"] as const;
/** Os objectos que se copiam cá dentro ficam no motor. Isto fica na área de transferência do sistema, para se saber qual foi a última. */
const MARCA_DE_COPIA = COPIA.pagina;

function Aberto() {
  const { t } = useLingua();
  const nav = useNavegacao();
  const v = usePagina();
  const estado = v.estado!;
  const dados = v.dados!;
  const [separador, setSeparador] = useState<(typeof SEPARADORES)[number]>("propriedades");
  const [janela, setJanela] = useState<Entrada | "exportar" | null>(null);
  const [procurar, setProcurar] = useState(false);
  const [reguas, setReguas] = useState(() => localStorage.getItem("pagina.reguas") !== "0");
  const [dica, setDica] = useState<string | null>(null);
  const marcas = useMarcas();
  const avisos = frasesDosAvisos(t, v.avisos);
  const folha = folhaAVista(estado.folhas, v.vista);
  // A página em que se está: a do que está escolhido, se for desta folha; senão a primeira que se vê.
  const daFolha = estado.folhas[folha].paginas;
  const contexto: Contexto = { estado, folha, pagina: estado.aEditarMestras ? null : (daFolha.find((p) => p.indice === estado.lugar?.indice) ?? daFolha[0]).indice };
  const agora = useRef(contexto);
  agora.current = contexto;
  const serve = (e: Entrada) => pode(e.preciso, contexto, estaAEscrever()) && (e.id !== "edit.undo" || !!estado.desfazer) && (e.id !== "edit.redo" || !!estado.refazer);

  useEffect(() => { if (window.__hnTeste) Object.assign(window.__hnTeste, { pagina: paginaAgora, paginaFeito: tudoFeito, paginaFazer: fazer }); }, []);
  useEffect(() => () => void guardarJa(), []); // sair do ecrã grava já
  useEffect(lerTeclado, []);
  useEffect(() => {
    if (!dica) return;
    const r = setTimeout(() => setDica(null), 5000);
    return () => clearTimeout(r);
  }, [dica]);
  // O que o motor pede: a medida de uma moldura que se fez com um clique só, e para onde olhar.
  useEffect(() => {
    if (!v.pedidos.length) return;
    for (const p of v.pedidos) {
      if ("dialogo" in p && p.dialogo === "frameSize") {
        const { spread, shape, content, x, y } = p.p;
        setJanela({
          nome: "pg.medida", id: "frame.create",
          campos: () => [{ id: "l", nome: "vt.x.largura", tipo: "mm", valor: emPt(50), min: 1 }, { id: "a", nome: "vt.x.altura", tipo: "mm", valor: emPt(50), min: 1 }],
          monta: ({ l, a }) => ({ spread, shape, content, rect: [x, y, x + l, y + a] }),
        });
      } else if ("vista" in p && Array.isArray(p.vista.zoomAt)) {
        const [x, y] = p.vista.zoomAt as [number, number];
        mudarVista(aproximada(paginaAgora().vista, paginaAgora().vista.zoom * Number(p.vista.factor ?? 2), x, y));
      } else if ("vista" in p && p.vista.showSpread !== undefined) mostrarFolha(Number(p.vista.showSpread?.index ?? p.vista.showSpread) || 0);
    }
    calarPedidos();
  }, [v.pedidos]);

  const copiar = async (cortar: boolean) => {
    // Com letras marcadas, o texto também fica para os outros programas; com objectos, fica só a nossa marca.
    const r = await fazer<{ text?: string } | null>(cortar ? "edit.cut" : "edit.copy");
    if (r) await navigator.clipboard?.writeText(estaAEscrever() && r.resultado?.text ? r.resultado.text : MARCA_DE_COPIA).catch(() => undefined);
  };
  const correr = async (e: Entrada) => {
    if (e.id === "edit.paste") return void colarDoSistema(false);
    if (e.id === "edit.pasteWithoutFormatting") return void colarDoSistema(true);
    // Logo a seguir a um gesto, o que o painel sabe ainda é o de antes: antes de dizer que não, espera-se pelo que o motor diz.
    if (!pode(e.preciso, agora.current, estaAEscrever())) {
      await tudoFeito();
      await new Promise((ok) => setTimeout(ok));
    }
    if (!pode(e.preciso, agora.current, estaAEscrever())) return setDica(t(e.preciso === "cursor" || e.preciso === "texto" ? "pg.sem_cursor" : e.preciso === "tabela" ? "pg.sem_tabela" : e.preciso === "pagina" ? "pg.so_nas_paginas" : "vt.g.sem_seleccao"));
    if (e.id === "toc.generate" && !agora.current.estado.estilos.paragraph.some((n) => !n.startsWith("["))) return setDica(t("pg.sem_estilos"));
    if (e.campos) return setJanela(e);
    if (e.id === PROCURAR.id) return setProcurar(true);
    if (e.id === MESTRAS.id) return void mudarDeMesa(!agora.current.estado.aEditarMestras);
    if (e.id === "edit.undo") return void desfazer();
    if (e.id === "edit.redo") return void refazer();
    if (e.id === "edit.copy" || e.id === "edit.cut") return void copiar(e.id === "edit.cut");
    void fazer(e.id, e.monta?.({}, agora.current) ?? e.p);
  };
  const trocar = (i: Interruptor) => mudarVista({ ...paginaAgora().vista, [i]: !paginaAgora().vista[i] });
  const trocarReguas = () => setReguas((r) => { localStorage.setItem("pagina.reguas", r ? "0" : "1"); return !r; });
  const verComo = (modo: "previsao" | "sangria") => mudarVista({ ...paginaAgora().vista, modo: paginaAgora().vista.modo === modo ? "normal" : modo });
  const zoom = (z: number) => mudarVista(aproximada(paginaAgora().vista, z));
  const porFicheiro = async (trocar = false) => {
    const c = (await testeGanchos()).pagina_colocar;
    const v = c ? [c] : await open({ multiple: !trocar, filters: [{ name: t("pg.imagens"), extensions: POR }] });
    for (const x of typeof v === "string" ? [v] : v ?? []) await colocar(x, trocar);
  };
  const porLogotipo = async (l: LogoDaMarca) => {
    const b = await lerLogotipo(l).catch(() => null);
    if (!b) return setDica(t("f.logotipo.falhou"));
    await colocarBytes(b, l.formato.toLowerCase());
  };
  const verProblema = async (p: Problema) => {
    if (p.objecto === null) return;
    const naMestra = p.mestra ? paginaAgora().estado!.mestras.findIndex((m) => m.label === p.mestra) : -1;
    if (naMestra >= 0) await mudarDeMesa(true, p.mestra!, naMestra);
    else if (paginaAgora().estado!.aEditarMestras) await mudarDeMesa(false);
    await fazer("selection.set", { ids: [p.objecto] });
    await tudoFeito();
    const e = paginaAgora().estado;
    const i = p.mestra ? -1 : e?.folhas.findIndex((f) => f.paginas.some((x) => x.nome === p.pagina)) ?? -1;
    if (i >= 0) mostrarFolha(i);
  };

  const colar = (texto: string, imagem: Blob | null | undefined, html = "", simples = false) => {
    if (texto === MARCA_DE_COPIA) {
      const { vista, estado: e } = paginaAgora();
      return void fazer("edit.paste", { spread: folhaDoMotor(e!, folhaAVista(e!.folhas, vista)) });
    }
    if (deOutroModulo(texto, "pagina")) return setDica(t("pg.outro_modulo"));
    // O motor sabe se o texto é o que se copiou aqui, e nesse caso traz a formatação dele.
    if (estaAEscrever()) return void (texto && fazer(simples ? "edit.pasteWithoutFormatting" : "edit.paste", { text: texto.replace(/\r\n?/g, "\n"), ...(html && !simples && { html }) }));
    if (imagem) return void imagem.arrayBuffer().then((b) => colocarBytes(new Uint8Array(b), imagem.type.slice(6)));
    if (/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/.test(texto)) return void colocarBytes(new TextEncoder().encode(texto), "svg");
    if (!texto.trim()) return;
    // Texto de outro programa, sem cursor: uma caixa nova ao meio do que se está a ver.
    const { vista, estado: e } = paginaAgora();
    const f = e!.folhas[folhaAVista(e!.folhas, vista)];
    const [x, y] = naFolha(f, aoDocumento(vista, vista.largura / 2, vista.altura / 2));
    void fazer("frame.create", { spread: folhaDoMotor(e!, e!.folhas.indexOf(f)), content: "text", rect: [x - emPt(50), y - emPt(30), x + emPt(50), y + emPt(30)], text: texto.replace(/\r\n?/g, "\n") });
  };
  /** O «Colar» do menu. O Ctrl+V traz o que lá está; aqui tem de se pedir, e o Windows pode perguntar se deixa. */
  const colarDoSistema = async (simples: boolean) => {
    try {
      const itens = await navigator.clipboard.read();
      const de = async (tipo: string) => (await itens.find((i) => i.types.includes(tipo))?.getType(tipo)) ?? null;
      colar((await (await de("text/plain"))?.text()) ?? "", await de("image/png"), (await (await de("text/html"))?.text()) ?? "", simples);
    } catch {
      setDica(t("vt.g.colar_com_teclas"));
    }
  };
  const colarAgora = useRef(colar);
  colarAgora.current = colar;

  // Largar ficheiros em cima da janela, e colar.
  useEffect(() => {
    let largar: (() => void) | undefined;
    let fora = false;
    getCurrentWebview().onDragDropEvent((ev) => {
      if (ev.payload.type !== "drop") return;
      const bons = ev.payload.paths.filter((p) => POR.includes(p.split(".").pop()?.toLowerCase() ?? ""));
      if (!bons.length) return setDica(t("pg.erro.formato_desconhecido"));
      void (async () => { for (const p of bons) await colocar(p); })();
    }).then((f) => (fora ? f() : (largar = f)), () => undefined);
    const aoColar = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea:not(.vetor-escrita)") || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      const d = e.clipboardData;
      colarAgora.current(d?.getData("text/plain") ?? "", [...(d?.files ?? [])].find((x) => ["image/png", "image/jpeg", "image/webp"].includes(x.type)), d?.getData("text/html") ?? "");
    };
    window.addEventListener("paste", aoColar);
    return () => {
      fora = true;
      largar?.();
      window.removeEventListener("paste", aoColar);
    };
  }, [t]);

  // Os atalhos. Uma referência, para não ligar e desligar a cada mudança.
  const tecla = useRef<(e: KeyboardEvent) => void>(() => undefined);
  tecla.current = (e) => {
    if (janela || document.querySelector("dialog[open]") || eDoCampo(e)) return;
    const k = leiturasDe(e);
    const e_ = (...x: string[]) => x.some((y) => k.includes(y));
    const isto = (f: () => unknown) => { e.preventDefault(); void f(); };
    if (e.ctrlKey || e.metaKey) {
      if (e_("Ctrl+V")) return; // quem trata é o «paste», que sabe o que lá está
      if (e_("Ctrl+S")) return isto(guardarJa);
      if (e_("Ctrl+E")) return isto(() => setJanela("exportar"));
      if (e_("Ctrl+D")) return isto(porFicheiro);
      if (e_("Ctrl+R")) return isto(trocarReguas);
      if (e.key === "+" || e.key === "=") return isto(() => zoom(v.vista.zoom * 1.25));
      if (e.key === "-") return isto(() => zoom(v.vista.zoom * 0.8));
      if (e_("Ctrl+0")) return isto(() => mostrarFolha());
      if (e_("Ctrl+1")) return isto(() => zoom(REAL));
      const i = deAtalho(k, INTERRUPTORES, (x) => x.tecla);
      if (i) return isto(() => trocar(i.id));
      const entrada = deAtalho(k, TODAS, teclasDe);
      if (entrada) return isto(() => correr(entrada));
      return;
    }
    if (e_("PageDown", "PageUp") && !estaAMeio()) return isto(() => mostrarFolha(Math.min(estado.folhas.length - 1, Math.max(0, folha + (e.key === "PageDown" ? 1 : -1)))));
    if (estaAEscrever() || e.repeat) return;
    const f = porAtalho(k);
    const atalho = e_("W") ? () => verComo("previsao") : e_("Shift+W") ? () => verComo("sangria") : f ? () => escolherFerramenta(f.id) : null;
    // A meio de um gesto a letra pode ser para a ferramenta. Se ela não a quiser, é o atalho.
    if (estaAMeio() && /^[a-z0-9]$/i.test(e.key)) return isto(async () => { if (!(await carregarTecla(e.key, e.shiftKey ? "s" : "", true))?.resultado?.apanhada) void atalho?.(); });
    if (atalho) isto(atalho);
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => tecla.current(e);
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, []);

  const ficheiro = [
    { nome: "pg.documentos", fazer: () => nav.ir("pagina") } as const,
    { nome: "pg.colocar", tecla: "Ctrl+D", fazer: () => void porFicheiro() } as const,
    { nome: "pg.trocar_imagem", desligado: estado.quantos !== 1 || estado.objecto?.tipo !== "imagem", fazer: () => void porFicheiro(true) } as const, null,
    { nome: "vt.g.guardar", tecla: "Ctrl+S", fazer: () => void emDia() } as const,
    { nome: "vt.g.exportar", tecla: "Ctrl+E", fazer: () => setJanela("exportar") } as const,
  ];
  const ver = [
    { nome: "vt.ver.mais", tecla: "Ctrl++", fazer: () => zoom(v.vista.zoom * 1.25) } as const, { nome: "vt.ver.menos", tecla: "Ctrl+-", fazer: () => zoom(v.vista.zoom * 0.8) } as const,
    { nome: "vt.ver.ajustar", tecla: "Ctrl+0", fazer: () => mostrarFolha() } as const, { nome: "vt.ver.real", tecla: "Ctrl+1", fazer: () => zoom(REAL) } as const, null,
    { nome: "pg.v.previsao", tecla: "W", fazer: () => verComo("previsao") } as const, { nome: "pg.v.com_sangria", tecla: "Shift+W", fazer: () => verComo("sangria") } as const,
  ];
  const { caixa } = estado.folhas[folha];

  return (
    // Depois de carregar num botão com o rato, o teclado volta à página: senão o Espaço, que arrasta a vista, carregava-o outra vez.
    <div className="foto vetor pagina" onClick={(e) => e.detail > 0 && !(e.target as Element).closest("dialog, [role=menu]") && (e.target as Element).closest("button")?.blur()}>
      <header className="foto-topo">
        <BotaoIc n="desfazer" nome={t("f.desfazer")} disabled={!estado.desfazer} onClick={() => void desfazer()} />
        <BotaoIc n="refazer" nome={t("f.refazer")} disabled={!estado.refazer} onClick={() => void refazer()} />
        <Menus serve={serve} vista={v.vista} reguas={reguas} ficheiro={ficheiro} ver={ver} correr={correr} trocar={trocar} trocarReguas={trocarReguas} />
        <b className="foto-titulo" title={dados.titulo}>{dados.titulo}</b>
        <span className={`foto-guardado ${v.guardado}`} role="status">{t(`f.guardado.${v.guardado}`)}</span>
        {v.guardado === "falhou" && <Botao onClick={() => void guardarJa()}>{t("f.tentar")}</Botao>}
        <span className="cresce" />
        <div className="foto-zoom">
          <button type="button" className="foto-ic" aria-label={t("vt.ver.menos")} title={t("vt.ver.menos")} onClick={() => zoom(v.vista.zoom * 0.8)}>−</button>
          <button type="button" className="foto-ic foto-zoom-valor" title={t("vt.ver.ajustar")} onClick={() => mudarVista(ajustada(paginaAgora().vista, caixa))}>{Math.round((v.vista.zoom / REAL) * 100)}%</button>
          <button type="button" className="foto-ic" aria-label={t("vt.ver.mais")} title={t("vt.ver.mais")} onClick={() => zoom(v.vista.zoom * 1.25)}>+</button>
        </div>
        <Botao variante="principal" onClick={() => setJanela("exportar")}>{t("f.exportar")}</Botao>
      </header>
      <Opcoes pagina={estado.aEditarMestras ? "" : t("pg.pagina_de", { n: nomeDaFolha(estado.folhas[folha]), total: estado.paginas })} />
      <Ferramentas />
      <Paginas folha={folha} inserir={() => correr(INSERIR)} />
      <div className={`foto-meio-ecra vetor-meio ${reguas ? "com-reguas" : ""}`}>
        {reguas && <Reguas />}
        <Tela />
        <div className="foto-recados">
          {v.erro && <div className="aviso-erro foto-recado" role="alert"><span className="cresce">{fraseDoErro(t, v.erro)}</span><BotaoIc n="fechar" nome={t("f.fechar")} onClick={calarErro} /></div>}
          {dica && <div className="foto-recado" role="status">{dica}</div>}
          {avisos.length > 0 && <div className="foto-recado foto-recado-avisos"><Avisos titulo={t("f.avisos.abrir")} frases={avisos} /><BotaoIc n="fechar" nome={t("f.fechar")} onClick={calarAvisos} /></div>}
        </div>
        {procurar && <Procurar fechar={() => setProcurar(false)} />}
        <Demora />
      </div>
      <aside className="foto-lado vetor-lado">
        <div className="segmentos" role="tablist">{SEPARADORES.map((s) => <button key={s} type="button" role="tab" aria-selected={separador === s} aria-pressed={separador === s} data-separador={s} onClick={() => setSeparador(s)}>{t(s === "propriedades" || s === "estilos" ? `pg.p.${s}` : `vt.p.${s}`)}</button>)}</div>
        <div className="vetor-painel" role="tabpanel">
          {separador === "propriedades" && <Painel estado={estado} />}
          {separador === "estilos" && <Estilos estado={estado} />}
          {separador === "camadas" && <Camadas estado={estado} />}
          {separador === "marca" && <Marca estado={estado} marcas={marcas} porLogotipo={(l) => void porLogotipo(l)} />}
        </div>
      </aside>
      {janela === "exportar" ? <Exportar estado={estado} dados={dados} ir={(p) => void verProblema(p)} fechar={() => setJanela(null)} /> : janela && <Valores key={janela.id} entrada={janela} contexto={contexto} fechar={() => setJanela(null)} />}
    </div>
  );
}
