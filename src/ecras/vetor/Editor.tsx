// O ecrã de desenhar: menus e opções em cima, ferramentas à esquerda, a folha ao meio, e à direita o que se regula.
import { COPIA, deOutroModulo } from "../base/copia";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import { Botao } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { coresDeDestaque, type LogoDaMarca } from "../capa/marca";
import { testeGanchos } from "../corte/api";
import { BotaoIc } from "../foto/campos";
import { Avisos } from "../foto/Dialogos";
import { Camadas } from "./Camadas";
import { useMarcas } from "./doHub";
import { Ferramentas, porAtalho } from "./Ferramentas";
import { Exportar, Valores } from "./Janelas";
import { ABRE, lerLogotipo, Marca } from "./Marca";
import { Menus } from "./Menus";
import { Demora } from "./Demora";
import { deAtalho, eDoCampo, leiturasDe, lerTeclado } from "./atalhos";
import { INTERRUPTORES, teclasDe, TODAS, type Entrada, type Interruptor } from "./comandos";
import { fraseDoRecado, janelaDoMotor } from "./doMotor";
import { fraseDoErro, frasesDosAvisos } from "./mensagens";
import { Opcoes } from "./Opcoes";
import { Painel } from "./Painel";
import { Reguas } from "./Reguas";
import { Tela } from "./Tela";
import { ajustarAoEcra, carregarTecla, estaAMeio, calarAvisos, calarErro, calarPedidos, colocar, colocarBytes, desfazer, emDia, escolherFerramenta, escrever, estaAEscrever, fazer, guardarJa, letrasMarcadas, mudarVista, reabrir, refazer, useVetor, tudoFeito, vetorAgora } from "./trabalho";
import { aoDocumento, aproximada, rodada } from "./vista";
import "../foto/foto.css";
import "./vetor.css";

export function Editor() {
  const { t } = useLingua();
  const nav = useNavegacao();
  const v = useVetor();
  if (v.fase === "aberto" && v.estado && v.dados) return <Aberto />;
  return (
    <div className="ecra foto-vazio">
      {v.fase === "a_abrir" ? <><p className="mut" role="status">{t("f.a_abrir")}</p><Demora /></> : (
        <>
          <p role={v.erro ? "alert" : undefined}>{v.erro ? fraseDoErro(t, v.erro) : t("vt.g.nada_aberto")}</p>
          <div className="foto-linha">
            {v.caminho && <Botao variante="principal" onClick={() => void reabrir()}>{t("f.reabrir")}</Botao>}
            <Botao variante={v.caminho ? "secundario" : "principal"} onClick={() => nav.ir("vetor")}>{t("vt.g.escolher")}</Botao>
          </div>
        </>
      )}
    </div>
  );
}

const SEPARADORES = ["aspecto", "camadas", "marca"] as const;
/** O que se copia cá dentro fica no motor. Isto fica na área de transferência do sistema, para se saber qual foi a última. */
const MARCA_DE_COPIA = COPIA.vetor;

function Aberto() {
  const { t } = useLingua();
  const nav = useNavegacao();
  const v = useVetor();
  const estado = v.estado!;
  const dados = v.dados!;
  const [separador, setSeparador] = useState<(typeof SEPARADORES)[number]>("aspecto");
  const [janela, setJanela] = useState<Entrada | "exportar" | null>(null);
  const [reguas, setReguas] = useState(() => localStorage.getItem("vetor.reguas") !== "0");
  const [dica, setDica] = useState<string | null>(null);
  const marcas = useMarcas();
  const estadoDaMarca = marcas.marca;
  const daMarca = useMemo(() => coresDeDestaque(estadoDaMarca.tipo === "lida" ? estadoDaMarca.marca : null).slice(0, 12), [estadoDaMarca]);
  const escolhidos = estado.documento.selection.length as number;
  const avisos = frasesDosAvisos(t, v.avisos);

  useEffect(() => { if (window.__hnTeste) Object.assign(window.__hnTeste, { vetor: vetorAgora, vetorFeito: tudoFeito }); }, []);
  useEffect(() => () => void guardarJa(), []); // sair do ecrã grava já
  useEffect(lerTeclado, []);
  useEffect(() => {
    if (!dica) return;
    const r = setTimeout(() => setDica(null), 5000);
    return () => clearTimeout(r);
  }, [dica]);
  // O que o motor pede: um duplo clique na ferramenta de rodar, por exemplo, abre os valores dela.
  useEffect(() => {
    if (!v.pedidos.length) return;
    for (const p of v.pedidos) {
      if ("painel" in p) setSeparador("aspecto");
      else if ("recado" in p) {
        const k = fraseDoRecado(p.recado);
        if (p.recado) setDica(k ? t(k) : t("vt.g.nao_deu", { detalhe: p.recado }));
      } else if (p.dialogo === "missingFontEdit") {
        const { missing, style } = p.p as { missing: string[]; style: string[] };
        setDica(t("vt.g.letra_em_falta", { detalhe: [...missing, ...style].join(", ") }));
      } else {
        void janelaDoMotor(p.dialogo, (p.p ?? {}) as Record<string, any>, vetorAgora().estado!).catch(() => null).then((e) => {
          // Os dados de exemplo do gráfico trazem «Series 1».
          if (e) return setJanela({ ...e, campos: e.campos?.map((x) => (x.tipo === "tabela" ? { ...x, valor: x.valor.replace(/\bSeries (?=\d)/g, `${t("vt.l.serie")} `) } : x)) });
          setSeparador("aspecto");
          setDica(t("vt.g.no_painel"));
        });
      }
    }
    calarPedidos();
  }, [v.pedidos, t]);

  const correr = (e: Entrada) => {
    if (e.id === "edit.paste") return void colarDoSistema();
    // A escrever num texto, copiar e cortar são para as letras marcadas.
    if (estaAEscrever() && (e.id === "edit.copy" || e.id === "edit.cut")) return void letrasMarcadas(e.id === "edit.cut").then(async (x) => { if (x) await navigator.clipboard.writeText(x); }).catch(() => undefined);
    if (escolhidos < (e.precisa ?? 0)) return setDica(t("vt.g.sem_seleccao"));
    if (e.campos) return setJanela(e);
    if (e.id === "edit.undo") return void desfazer();
    if (e.id === "edit.redo") return void refazer();
    if (e.id === "edit.copy" || e.id === "edit.cut") void navigator.clipboard?.writeText(MARCA_DE_COPIA).catch(() => undefined);
    void fazer(e.id, e.p);
  };
  const trocar = (i: Interruptor) => mudarVista({ ...vetorAgora().vista, [i]: !vetorAgora().vista[i] });
  const trocarReguas = () => setReguas((r) => { localStorage.setItem("vetor.reguas", r ? "0" : "1"); return !r; });
  const zoom = (z: number) => mudarVista(aproximada(vetorAgora().vista, z));
  const porFicheiro = async () => {
    const pasta = await testeGanchos();
    const c = pasta.vetor_colocar ? [pasta.vetor_colocar] : await open({ multiple: true, filters: [{ name: t("vt.g.ficheiros"), extensions: ABRE }] });
    for (const x of c ?? []) await colocar(x);
  };
  const porLogotipo = async (l: LogoDaMarca) => {
    const b = await lerLogotipo(l).catch(() => null);
    if (!b) return setDica(t("f.logotipo.falhou"));
    await colocarBytes(b, l.formato.toLowerCase());
  };

  const colar = (texto: string, imagem: Blob | null | undefined) => {
    if (texto === MARCA_DE_COPIA) return void fazer("edit.paste");
    if (deOutroModulo(texto, "vetor")) return setDica(t("pg.outro_modulo"));
    if (estaAEscrever()) return void (texto && escrever(texto));
    if (imagem) return void imagem.arrayBuffer().then((b) => colocarBytes(new Uint8Array(b), imagem.type.slice(6)));
    if (/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/.test(texto)) return void colocarBytes(new TextEncoder().encode(texto), "svg");
    // Texto de outro programa: um texto novo, ao meio do que se está a ver.
    const { vista } = vetorAgora();
    const [x, y] = aoDocumento(vista, vista.largura / 2, vista.altura / 2);
    if (texto.trim()) void fazer("text.create", { x, y, text: texto.replace(/\r\n?/g, "\n") });
  };
  /** O «Colar» do menu. O Ctrl+V traz o que lá está; aqui tem de se pedir, e o Windows pode perguntar se deixa. */
  const colarDoSistema = async () => {
    try {
      const itens = await navigator.clipboard.read();
      const de = async (tipo: string) => (await itens.find((i) => i.types.includes(tipo))?.getType(tipo)) ?? null;
      colar((await (await de("text/plain"))?.text()) ?? "", await de("image/png"));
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
      const bons = ev.payload.paths.filter((p) => ABRE.includes(p.split(".").pop()?.toLowerCase() ?? ""));
      if (!bons.length) return setDica(t("vt.g.formato_desconhecido"));
      void (async () => { for (const p of bons) await colocar(p); })();
    }).then((f) => (fora ? f() : (largar = f)), () => undefined);
    const aoColar = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea:not(.vetor-escrita)") || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      colarAgora.current(e.clipboardData?.getData("text/plain") ?? "", [...(e.clipboardData?.files ?? [])].find((x) => ["image/png", "image/jpeg", "image/webp"].includes(x.type)));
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
      if (e_("Ctrl+Alt+E", "Ctrl+Shift+S")) return isto(() => setJanela("exportar"));
      if (e_("Ctrl+Shift+P")) return isto(porFicheiro);
      if (e_("Ctrl+R")) return isto(trocarReguas);
      if (e.key === "+" || e.key === "=") return isto(() => zoom(v.vista.zoom * 1.25));
      if (e.key === "-") return isto(() => zoom(v.vista.zoom * 0.8));
      if (e_("Ctrl+0")) return isto(ajustarAoEcra);
      if (e_("Ctrl+1")) return isto(() => zoom(96 / 72));
      const i = deAtalho(k, INTERRUPTORES, (x) => x.tecla);
      if (i) return isto(() => trocar(i.id));
      const entrada = deAtalho(k, TODAS, teclasDe);
      if (entrada) return isto(() => correr(entrada));
      return;
    }
    if (estaAEscrever() || e.repeat) return;
    const f = porAtalho(k);
    const atalho = e_("X", "Shift+X") ? () => fazer(e_("X") ? "paint.toggleActive" : "paint.swap")
      : e_("D") ? () => fazer("paint.default")
      : e_("/") ? () => fazer(estado.tintas.fillActive ? "paint.setFill" : "paint.setStroke", { none: true })
      : f ? () => escolherFerramenta(f.id) : null;
    // A meio de um gesto a letra pode ser para a ferramenta. Se ela não a quiser, é o atalho.
    if (estaAMeio() && /^[a-z0-9]$/i.test(e.key)) return isto(async () => { if (!(await carregarTecla(e.key, e.shiftKey ? "s" : "", true) as { resultado?: { apanhada?: boolean } } | null)?.resultado?.apanhada) void atalho?.(); });
    if (atalho) isto(atalho);
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => tecla.current(e);
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, []);

  const ficheiro = [
    { nome: "vt.g.ficheiros", fazer: () => nav.ir("vetor") } as const,
    { nome: "vt.g.colocar", tecla: "Ctrl+Shift+P", fazer: () => void porFicheiro() } as const, null,
    { nome: "vt.g.guardar", tecla: "Ctrl+S", fazer: () => void emDia() } as const,
    { nome: "vt.g.exportar", tecla: "Ctrl+Shift+S", fazer: () => setJanela("exportar") } as const,
  ];
  const ver = [
    { nome: "vt.ver.mais", tecla: "Ctrl++", fazer: () => zoom(v.vista.zoom * 1.25) } as const, { nome: "vt.ver.menos", tecla: "Ctrl+-", fazer: () => zoom(v.vista.zoom * 0.8) } as const,
    { nome: "vt.ver.ajustar", tecla: "Ctrl+0", fazer: ajustarAoEcra } as const, { nome: "vt.ver.real", tecla: "Ctrl+1", fazer: () => zoom(96 / 72) } as const,
    { nome: "vt.ver.repor_rotacao", fazer: () => mudarVista(rodada(vetorAgora().vista, 0)) } as const,
  ];

  return (
    // Depois de carregar num botão com o rato, o teclado volta ao desenho: senão o Espaço, que arrasta a vista, carregava-o outra vez.
    <div className="foto vetor" onClick={(e) => e.detail > 0 && !(e.target as Element).closest("dialog, [role=menu]") && (e.target as Element).closest("button")?.blur()}>
      <header className="foto-topo">
        <BotaoIc n="desfazer" nome={t("f.desfazer")} disabled={!estado.documento.history.length} onClick={() => void desfazer()} />
        <BotaoIc n="refazer" nome={t("f.refazer")} disabled={!estado.documento.redo.length} onClick={() => void refazer()} />
        <Menus escolhidos={escolhidos} vista={v.vista} guiasTrancadas={estado.guiasTrancadas} reguas={reguas} ficheiro={ficheiro} ver={ver} correr={correr} trocar={trocar} trocarReguas={trocarReguas} />
        <b className="foto-titulo" title={dados.titulo}>{dados.titulo}</b>
        <span className={`foto-guardado ${v.guardado}`} role="status">{t(`f.guardado.${v.guardado}`)}</span>
        {v.guardado === "falhou" && <Botao onClick={() => void guardarJa()}>{t("f.tentar")}</Botao>}
        <span className="cresce" />
        <div className="foto-zoom">
          <button type="button" className="foto-ic" aria-label={t("vt.ver.menos")} title={t("vt.ver.menos")} onClick={() => zoom(v.vista.zoom * 0.8)}>−</button>
          <button type="button" className="foto-ic foto-zoom-valor" title={t("vt.ver.ajustar")} onClick={ajustarAoEcra}>{Math.round((v.vista.zoom * 7200) / 96)}%</button>
          <button type="button" className="foto-ic" aria-label={t("vt.ver.mais")} title={t("vt.ver.mais")} onClick={() => zoom(v.vista.zoom * 1.25)}>+</button>
        </div>
        <Botao variante="principal" onClick={() => setJanela("exportar")}>{t("f.exportar")}</Botao>
      </header>
      <Opcoes />
      <Ferramentas />
      <div className={`foto-meio-ecra vetor-meio ${reguas ? "com-reguas" : ""}`}>
        {reguas && <Reguas />}
        <Tela />
        <div className="foto-recados">
          {v.erro && <div className="aviso-erro foto-recado" role="alert"><span className="cresce">{fraseDoErro(t, v.erro)}</span><BotaoIc n="fechar" nome={t("f.fechar")} onClick={calarErro} /></div>}
          {dica && <div className="foto-recado" role="status">{dica}</div>}
          {avisos.length > 0 && <div className="foto-recado foto-recado-avisos"><Avisos titulo={t("f.avisos.abrir")} frases={avisos} /><BotaoIc n="fechar" nome={t("f.fechar")} onClick={calarAvisos} /></div>}
        </div>
        <Demora />
      </div>
      <aside className="foto-lado vetor-lado">
        <div className="segmentos" role="tablist">{SEPARADORES.map((s) => <button key={s} type="button" role="tab" aria-selected={separador === s} aria-pressed={separador === s} onClick={() => setSeparador(s)}>{t(`vt.p.${s}`)}</button>)}</div>
        <div className="vetor-painel" role="tabpanel">
          {separador === "aspecto" && <Painel estado={estado} daMarca={daMarca} />}
          {separador === "camadas" && <Camadas estado={estado} />}
          {separador === "marca" && <Marca estado={estado} marcas={marcas} porLogotipo={(l) => void porLogotipo(l)} />}
        </div>
      </aside>
      {janela === "exportar" ? <Exportar estado={estado} dados={dados} fechar={() => setJanela(null)} /> : janela && <Valores key={janela.id} entrada={janela} fechar={() => setJanela(null)} />}
    </div>
  );
}
