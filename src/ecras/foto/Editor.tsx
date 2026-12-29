// O ecrã de editar uma imagem: em cima o que se regula na ferramenta, à esquerda as ferramentas, ao meio a imagem, à direita
// a camada escolhida e a lista das camadas.
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLingua } from "../../lingua/lingua";
import type { Chave } from "../../lingua/textos";
import { Botao } from "../base/componentes";
import { useNavegacao } from "../base/navegacao";
import { coresDeDestaque, useMarcaDaPeca } from "../capa/marca";
import { useSessaoDoHub } from "../inicio/hub";
import { Barra, BotaoIc, EscolherCor } from "./campos";
import { Camadas, duplicar } from "./Camadas";
import { Avisos, EntregaFalhada, Entregar, Exportar } from "./Dialogos";
import { DE_TRACO, FERRAMENTAS, OPCOES, type Ferramenta, type FormaDaSeleccao, type Opcoes, type TipoDeForma } from "./ferramentas";
import { encontrar } from "./geometria";
import { Ic } from "./icones";
import { eStory, medidaDaPeca, molduraDoRecorte, semForma } from "./medidas";
import { fraseDoErro, frasesDosAvisos } from "./mensagens";
import { motor } from "./motor";
import { Painel } from "./Painel";
import { Tela, type ComandosDaTela } from "./Tela";
import type { Limites } from "./tipos";
import { calarAvisos, calarErro, colocar, colocarBytes, desfazer, fazer, guardarJa, novoGesto, previa, reabrir, refazer, useFoto } from "./trabalho";
import "./foto.css";

export const IMAGENS = ["jpg", "jpeg", "png", "webp", "psd", "psb"];
const SELECCOES: { id: FormaDaSeleccao; nome: Chave }[] = [
  { id: "rectangulo", nome: "f.sel.rectangulo" }, { id: "elipse", nome: "f.sel.elipse" }, { id: "laco", nome: "f.sel.laco" }, { id: "varinha", nome: "f.sel.varinha" },
];
const FORMAS: TipoDeForma[] = ["rect", "roundedRect", "ellipse", "line"];
const PROPORCOES: { valor: number | null; nome: string | null }[] = [
  { valor: null, nome: null }, { valor: 1080 / 1920, nome: "9:16" }, { valor: 1080 / 1350, nome: "4:5" }, { valor: 1, nome: "1:1" }, { valor: 1920 / 1080, nome: "16:9" },
];

export function Editor() {
  const { t } = useLingua();
  const nav = useNavegacao();
  const foto = useFoto();
  if (foto.fase === "aberto" && foto.doc && foto.dados) return <Aberto />;
  return (
    <div className="ecra foto-vazio">
      {foto.fase === "a_abrir" ? <p className="mut" role="status">{t("f.a_abrir")}</p> : (
        <>
          <p role={foto.erro ? "alert" : undefined}>{foto.erro ? fraseDoErro(t, foto.erro) : t("f.nada_aberto")}</p>
          <div className="foto-linha">
            {foto.caminho && <Botao variante="principal" onClick={() => void reabrir()}>{t("f.reabrir")}</Botao>}
            <Botao variante={foto.caminho ? "secundario" : "principal"} onClick={() => nav.ir("foto")}>{t("f.ir_ao_inicio")}</Botao>
          </div>
        </>
      )}
      {foto.aTrabalhar && <Demora />}
    </div>
  );
}

/** Quando o motor demora mais do que é razoável, há como o parar. */
function Demora() {
  const { t } = useLingua();
  const [muito, setMuito] = useState(false);
  useEffect(() => {
    const r = setTimeout(() => setMuito(true), 15_000);
    return () => clearTimeout(r);
  }, []);
  return <div className="foto-demora" role="status"><span>{t(muito ? "f.demora" : "f.a_trabalhar")}</span>{muito && <Botao onClick={() => void motor.parar()}>{t("f.parar")}</Botao>}</div>;
}

function Aberto() {
  const { t } = useLingua();
  const foto = useFoto();
  const doc = foto.doc!;
  const dados = foto.dados!;
  const [ferramenta, setFerramenta] = useState<Ferramenta>("mover");
  const [op, setOp] = useState<Opcoes>(OPCOES);
  const proporcao = useRef(op.proporcao);
  proporcao.current = op.proporcao;
  const mudarOp = useCallback((m: Partial<Opcoes>) => setOp((o) => ({ ...o, ...m })), []);
  const [zona, setZona] = useState(true);
  const [recorte, setRecorte] = useState<Limites | null>(null);
  const [janela, setJanela] = useState<"exportar" | "entregar" | null>(null);
  const [zoom, setZoom] = useState(1);
  const [fontes, setFontes] = useState<string[]>(["Montserrat"]);
  const [focoNoTexto, setFoco] = useState(0);
  const [dica, setDica] = useState<Chave | null>(null);
  const comandos = useRef<ComandosDaTela | null>(null);
  const activa = encontrar(doc.camadas, doc.activa);
  const story = eStory(doc.largura, doc.altura);
  const { quem } = useSessaoDoHub();
  const estadoDaMarca = useMarcaDaPeca(quem ? dados.peca?.marca : null);
  const marca = estadoDaMarca.tipo === "lida" ? estadoDaMarca.marca : null;
  const daMarca = useMemo(() => coresDeDestaque(marca).slice(0, 12), [marca]);
  const avisos = frasesDosAvisos(t, foto.avisos);

  useEffect(() => {
    motor.fontes().then(({ families }) => setFontes([...new Set(["Montserrat", ...families])]), () => undefined);
    return () => void guardarJa(); // sair do ecrã grava já
  }, []);
  useEffect(() => {
    if (!dica) return;
    const r = setTimeout(() => setDica(null), 5000);
    return () => clearTimeout(r);
  }, [dica]);

  const escolher = useCallback((f: Ferramenta, proporcao?: number | null) => {
    setFerramenta(f);
    setDica(null);
    if (f !== "recortar") return setRecorte(null);
    const p = proporcao !== undefined ? proporcao : op.proporcao;
    mudarOp({ proporcao: p });
    setRecorte(molduraDoRecorte(doc.largura, doc.altura, p));
  }, [doc.largura, doc.altura, op.proporcao, mudarOp]);
  // Desfazer ou refazer com o recorte aberto pode mudar a medida: a moldura é a da imagem de agora.
  useEffect(() => setRecorte((r) => r && molduraDoRecorte(doc.largura, doc.altura, proporcao.current)), [doc.largura, doc.altura]);
  const recortar = async () => {
    if (!recorte) return;
    const [x, y, width, height] = recorte;
    setFerramenta("mover");
    setRecorte(null);
    await fazer({ id: "image.crop", params: { x, y, width, height, deleteCroppedPixels: false } });
  };

  const porImagem = async () => {
    const c = await open({ multiple: true, filters: [{ name: t("f.imagens"), extensions: IMAGENS }] });
    for (const caminho of c ?? []) await colocar(caminho);
    setFerramenta("mover");
  };
  const porLogotipo = async (id: string, formato: string, nome: string) => {
    const b = await invoke<ArrayBuffer | number[]>("hub_marca_ficheiro", { id }).catch(() => null);
    if (!b) return setDica("f.logotipo.falhou");
    await colocarBytes(new Uint8Array(b as ArrayBuffer), formato.toLowerCase(), nome);
    setFerramenta("mover");
  };

  // Largar ficheiros em cima da janela, e colar uma imagem.
  const nomeDaColada = useRef("");
  nomeDaColada.current = t("f.camada.colada");
  useEffect(() => {
    let largar: (() => void) | undefined;
    let fora = false;
    getCurrentWebview().onDragDropEvent((ev) => {
      if (ev.payload.type !== "drop") return;
      const bons = ev.payload.paths.filter((p) => IMAGENS.includes(p.split(".").pop()?.toLowerCase() ?? ""));
      if (!bons.length) return setDica("f.erro.formato_desconhecido");
      void (async () => { for (const p of bons) await colocar(p); })();
    }).then((f) => (fora ? f() : (largar = f)), () => undefined);
    const colar = (e: ClipboardEvent) => {
      // Numa caixa de escrita cola-se o texto: o Excel e o PowerPoint copiam também uma imagem dele.
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea") || document.querySelector("dialog[open]")) return;
      const f = [...(e.clipboardData?.files ?? [])].find((x) => ["image/png", "image/jpeg", "image/webp"].includes(x.type));
      if (!f) return;
      e.preventDefault();
      void f.arrayBuffer().then((b) => colocarBytes(new Uint8Array(b), f.type.slice(6), nomeDaColada.current));
    };
    window.addEventListener("paste", colar);
    return () => {
      fora = true;
      largar?.();
      window.removeEventListener("paste", colar);
    };
  }, []);

  // Os atalhos. Uma referência, para não ligar e desligar a cada mudança.
  const setas = useRef<{ chave: string; dx: number; dy: number } | null>(null);
  const tecla = useRef<(e: KeyboardEvent) => void>(() => undefined);
  tecla.current = (e) => {
    if (janela || document.querySelector("dialog[open]") || (e.target as HTMLElement).closest?.("textarea, select, input:not([type=range]):not([type=checkbox])")) return;
    const k = e.key.toLowerCase();
    const fazerEste = (f: () => unknown) => {
      e.preventDefault();
      void f();
    };
    // Antes do Ctrl: num teclado português escrevem-se com AltGr, que o Windows dá como Ctrl e Alt juntos.
    if (k === "[" || k === "]") return fazerEste(() => mudarOp({ tamanho: k === "]" ? Math.min(1000, Math.max(op.tamanho + 1, Math.round(op.tamanho * 1.2))) : Math.max(1, Math.min(op.tamanho - 1, Math.round(op.tamanho / 1.2))) }));
    if (e.ctrlKey || e.metaKey) {
      if (k === "z") return fazerEste(e.shiftKey ? refazer : desfazer);
      if (k === "y") return fazerEste(refazer);
      if (k === "s") return fazerEste(e.shiftKey ? () => setJanela("exportar") : guardarJa);
      if (k === "a") return fazerEste(() => fazer({ id: "select.all" }));
      if (k === "d" && doc.seleccao) return fazerEste(() => fazer({ id: "select.deselect" }));
      if (k === "j" && activa) return fazerEste(() => (doc.seleccao ? fazer({ id: "layer.new.layerViaCopy" }) : duplicar(activa, t)));
      if (k === "+" || k === "=") return fazerEste(() => comandos.current?.aproximar(1.25));
      if (k === "-") return fazerEste(() => comandos.current?.aproximar(0.8));
      if (k === "0") return fazerEste(() => comandos.current?.ajustar());
      return;
    }
    if (e.altKey) return;
    if (k === "escape") return fazerEste(() => (recorte ? escolher("mover") : doc.seleccao && fazer({ id: "select.deselect" })));
    if (k === "enter" && recorte && !(e.target as HTMLElement).closest?.("button")) return fazerEste(recortar);
    if ((k === "delete" || k === "backspace") && activa) return fazerEste(() => fazer(doc.seleccao ? { id: "edit.clear" } : { id: "layer.delete" }));
    if (k.startsWith("arrow") && ferramenta === "mover" && activa && (e.target as HTMLElement).closest?.("input, [role=option]") === null) {
      const n = e.shiftKey ? 10 : 1;
      const [dx, dy] = { arrowleft: [-n, 0], arrowright: [n, 0], arrowup: [0, -n], arrowdown: [0, n] }[k] ?? [0, 0];
      // Com a tecla em baixo é um gesto só, que se desfaz de uma vez.
      const s = e.repeat && setas.current ? setas.current : { chave: novoGesto("setas"), dx: 0, dy: 0 };
      setas.current = { chave: s.chave, dx: s.dx + dx, dy: s.dy + dy };
      return fazerEste(() => previa(s.chave, [{ id: "layer.translate", params: { dx: s.dx + dx, dy: s.dy + dy } }]));
    }
    const f = FERRAMENTAS.find((x) => x.tecla === k);
    if (f && !e.repeat) fazerEste(() => escolher(f.id));
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => tecla.current(e);
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, []);

  const regular = (nome: Chave, id: "tamanho" | "dureza" | "opacidade" | "tolerancia", min: number, max: number, vezes = 1, unidade = "") => (
    <Barra nome={t(nome)} valor={Math.round(op[id] * vezes)} min={min} max={max} unidade={unidade} onMudar={(v) => mudarOp({ [id]: v / vezes })} />
  );
  const pede = dados.peca && !semForma(dados.peca.destinos) && medidaDaPeca(dados.peca.destinos);

  return (
    // Depois de carregar num botão com o rato, o teclado volta à imagem: senão o Espaço, que arrasta a vista, carregava-o outra vez.
    <div className="foto" onClick={(e) => e.detail > 0 && !(e.target as Element).closest("[role=dialog], [role=menu]") && (e.target as Element).closest("button")?.blur()}>
      <header className="foto-topo">
        <BotaoIc n="desfazer" nome={t("f.desfazer")} disabled={!doc.podeDesfazer} onClick={() => void desfazer()} />
        <BotaoIc n="refazer" nome={t("f.refazer")} disabled={!doc.podeRefazer} onClick={() => void refazer()} />
        <b className="foto-titulo" title={dados.titulo}>{dados.titulo}</b>
        <span className="chip foto-medida">{pede ? `${t(pede.nome)}, ` : ""}{doc.largura} × {doc.altura}</span>
        <span className={`foto-guardado ${foto.guardado}`} role="status">{t(`f.guardado.${foto.guardado}`)}</span>
        {foto.guardado === "falhou" && <Botao onClick={() => void guardarJa()}>{t("f.tentar")}</Botao>}
        <span className="cresce" />
        {story && <label className="foto-visto"><input type="checkbox" checked={zona} onChange={(e) => setZona(e.target.checked)} />{t("f.zona")}</label>}
        <div className="foto-zoom">
          <button type="button" className="foto-ic" aria-label={t("f.afastar")} title={t("f.afastar")} onClick={() => comandos.current?.aproximar(0.8)}>−</button>
          <button type="button" className="foto-ic foto-zoom-valor" title={t("f.ajustar_ao_ecra")} onClick={() => comandos.current?.ajustar()}>{Math.round(zoom * 100)}%</button>
          <button type="button" className="foto-ic" aria-label={t("f.aproximar")} title={t("f.aproximar")} onClick={() => comandos.current?.aproximar(1.25)}>+</button>
        </div>
        <Botao onClick={() => setJanela("exportar")}>{t("f.exportar")}</Botao>
        {dados.peca && <Botao variante="principal" disabled={!quem} title={quem ? undefined : t("f.ent.sem_hub")} onClick={() => setJanela("entregar")}>{t("f.entregar")}</Botao>}
      </header>

      <div className="foto-opcoes" role="toolbar" aria-label={t(FERRAMENTAS.find((f) => f.id === ferramenta)!.nome)}>
        <b>{t(FERRAMENTAS.find((f) => f.id === ferramenta)!.nome)}</b>
        {ferramenta === "mover" && (
          <>
            <label className="foto-visto"><input type="checkbox" checked={op.sozinho} onChange={(e) => mudarOp({ sozinho: e.target.checked })} />{t("f.sozinho")}</label>
            <Botao disabled={!activa} onClick={() => void fazer({ id: "edit.transform.flipHorizontal" })}>{t("f.espelhar")}</Botao>
            <Botao disabled={!activa} onClick={() => void fazer({ id: "edit.transform.rotate90Cw" })}>{t("f.rodar90")}</Botao>
          </>
        )}
        {ferramenta === "seleccionar" && (
          <>
            <div className="segmentos">{SELECCOES.map((s) => <button key={s.id} type="button" aria-pressed={op.seleccao === s.id} onClick={() => mudarOp({ seleccao: s.id })}>{t(s.nome)}</button>)}</div>
            {op.seleccao === "varinha" && regular("f.tolerancia", "tolerancia", 0, 128)}
            <Botao disabled={!doc.seleccao} onClick={() => void fazer({ id: "select.inverse" })}>{t("f.sel.inverter")}</Botao>
            <Botao disabled={!doc.seleccao} onClick={() => void fazer({ id: "select.modify.feather", params: { radius: 5 } })}>{t("f.sel.suavizar")}</Botao>
            <Botao disabled={!doc.seleccao || !activa} onClick={() => void fazer({ id: "layer.new.layerViaCopy" })}>{t("f.sel.copiar")}</Botao>
            <Botao disabled={!doc.seleccao} onClick={() => void fazer({ id: "select.deselect" })}>{t("f.sel.tirar")}</Botao>
          </>
        )}
        {ferramenta === "recortar" && recorte && (
          <>
            <div className="segmentos">{PROPORCOES.map((p) => <button key={String(p.valor)} type="button" aria-pressed={op.proporcao === p.valor} onClick={(e) => { e.currentTarget.blur(); escolher("recortar", p.valor); }}>{p.nome ?? t("f.livre")}</button>)}</div>
            <span className="mut">{recorte[2]} × {recorte[3]}</span>
            <Botao variante="principal" onClick={() => void recortar()}>{t("f.fer.recortar")}</Botao>
            <Botao onClick={() => escolher("mover")}>{t("f.cancelar")}</Botao>
          </>
        )}
        {(DE_TRACO.includes(ferramenta) || (ferramenta === "forma" && op.forma === "line")) && regular("f.tamanho", "tamanho", 1, 400, 1, " px")}
        {DE_TRACO.includes(ferramenta) && regular("f.dureza", "dureza", 0, 100, 100, "%")}
        {DE_TRACO.includes(ferramenta) && ferramenta !== "corrigir" && regular("f.opacidade", "opacidade", 1, 100, 100, "%")}
        {ferramenta === "forma" && <div className="segmentos">{FORMAS.map((f) => <button key={f} type="button" aria-pressed={op.forma === f} onClick={() => mudarOp({ forma: f })}>{t(`f.forma.${f as "rect"}`)}</button>)}</div>}
        {(["forma", "texto", "conta_gotas"].includes(ferramenta) || (ferramenta === "pincel" && !doc.alvoMascara)) && <EscolherCor nome={t("f.cor")} cor={op.cor} daMarca={daMarca} onMudar={(cor) => mudarOp({ cor })} />}
        {doc.alvoMascara && (ferramenta === "pincel" || ferramenta === "borracha") && <span className="chip foto-na-mascara">{t("f.na_mascara")}</span>}
        {ferramenta === "clonar" && <span className="mut">{t("f.clonar.como")}</span>}
      </div>

      <div className="foto-ferramentas" role="toolbar" aria-orientation="vertical" aria-label={t("f.ferramentas")}>
        {FERRAMENTAS.map((f) => <BotaoIc key={f.id} n={f.id} nome={`${t(f.nome)} (${f.tecla.toUpperCase()})`} aria-pressed={ferramenta === f.id} onClick={() => escolher(f.id)} />)}
      </div>

      <div className="foto-meio-ecra">
        <Tela
          doc={doc} ferramenta={ferramenta} op={op} mudarOp={mudarOp} zona={zona && story && !recorte} recorte={recorte} mudarRecorte={setRecorte}
          aoEscolherTexto={() => setFoco((n) => n + 1)} comandos={comandos} aoMudarZoom={setZoom} avisar={setDica}
        />
        <div className="foto-recados">
          {janela !== "entregar" && <EntregaFalhada />}
          {foto.erro && <div className="aviso-erro foto-recado" role="alert"><span className="cresce">{fraseDoErro(t, foto.erro)}</span><BotaoIc n="fechar" nome={t("f.fechar")} onClick={calarErro} /></div>}
          {dica && <div className="foto-recado" role="status">{t(dica)}</div>}
          {avisos.length > 0 && <div className="foto-recado foto-recado-avisos"><Avisos titulo={t("f.avisos.abrir")} frases={avisos} /><BotaoIc n="fechar" nome={t("f.fechar")} onClick={calarAvisos} /></div>}
        </div>
        {foto.aTrabalhar && <Demora />}
      </div>

      <aside className="foto-lado">
        {activa ? <Painel camada={activa} doc={doc} fontes={fontes} daMarca={daMarca} focoNoTexto={focoNoTexto} aoFocar={() => setFoco(0)} /> : <section className="foto-cartao foto-painel"><p className="mut sem-espaco"><Ic n="outra" /> {t("f.sem_camada")}</p></section>}
        <Camadas doc={doc} marca={marca} cor={op.cor} porImagem={() => void porImagem()} porLogotipo={(id, f, n) => void porLogotipo(id, f, n)} />
      </aside>

      {janela === "exportar" && <Exportar doc={doc} dados={dados} fechar={() => setJanela(null)} />}
      {janela === "entregar" && <Entregar doc={doc} dados={dados} fechar={() => setJanela(null)} recortar={(p) => { setJanela(null); escolher("recortar", p); }} />}
    </div>
  );
}
