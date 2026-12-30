// O que uma ferramenta pede ao ecrã: a janela dos valores (um clique com o rectângulo pergunta a medida certa), o painel que
// a regula, ou uma frase. Os nomes e o que cada pedido traz estão em crates/tools do motor.
import type { Chave } from "../../lingua/textos";
import { TODAS, type Campo, type Entrada } from "./comandos";
import { motor } from "./motor";
import type { Estado } from "./trabalho";
import { emPt } from "./vista";

const FRASES: [RegExp, Chave][] = [
  [/^Pins go on/, "vt.s.fora_da_malha"], [/brush keeps its own size/, "vt.s.pincel_certo"], [/^Shape Builder: select/, "vt.s.escolher_caminhos"], [/no region under/, "vt.s.sem_regiao"],
  [/too many segments/, "vt.s.falhas_demais"], [/^No pen pressure/, "vt.s.sem_pressao"], [/PDF page is linked/, "vt.s.pdf_ligado"], [/^The tool stopped/, "vt.s.ferramenta_parou"],
  [/text cannot follow/, "vt.s.nao_acompanha"], [/^Fit Text to Path: select/, "vt.s.escolher_texto"], [/^Objects on Path: select/, "vt.s.escolher_objectos"],
  [/^Objects on Path: click|^Click a path to/, "vt.s.clica_no_caminho"], [/fill with the selected shapes/, "vt.s.clica_num_objecto"], [/^Mesh line sliding|^A mesh line/, "vt.s.malha"],
];
export const fraseDoRecado = (r: string): Chave | null => FRASES.find(([e]) => e.test(r))?.[1] ?? null;

type P = Record<string, any>;
const mm = (id: string, nome: Chave, valor: number, min = 0): Campo => ({ id, nome, tipo: "mm", valor, min });
const n = (id: string, nome: Chave, valor: number, min: number, max: number, tipo: "numero" | "graus" | "pct" = "numero"): Campo => ({ id, nome, tipo, valor, min, max });
const sn = (id: string, nome: Chave, valor = false): Campo => ({ id, nome, tipo: "sim_nao", valor });
const [L, A] = [emPt(40), emPt(30)];
const medidas = [mm("width", "vt.x.largura", L), mm("height", "vt.x.altura", A)];
/** Com Alt o clique é o centro da forma; sem Alt é o canto. */
const deCanto = (p: P, w: number, h: number) => (p.alt ? { x: p.x - w / 2, y: p.y - h / 2 } : { x: p.x, y: p.y });

/** A janela para o que a ferramenta pediu, com os valores que lá estão. Nula: não é coisa de janela. */
export async function janelaDoMotor(nome: string, p: P, estado: Estado): Promise<Entrada | null> {
  const op: P = (estado.ferramenta === nome && estado.opcoes) || {};
  const forma = (id: string, campos: Campo[], monta: (v: P) => P): Entrada => ({ nome: "vt.j.tamanho", id, campos, monta });
  switch (nome) {
    case "rotate": case "reflect": case "scale": case "shear": {
      const e = TODAS.find((x) => x.id === `object.${nome}`)!;
      return { ...e, precisa: 0, p: { origin: p.origin } };
    }
    case "rectangle": case "ellipse":
      return forma(`shape.${nome}`, medidas, (v) => ({ ...deCanto(p, v.width, v.height), width: v.width, height: v.height }));
    case "roundedRectangle":
      return forma("addon.shapes.rectangle", [...medidas, mm("radius", "vt.x.raio", op.cornerRadius ?? 12)], (v) => ({ ...deCanto(p, v.width, v.height), ...v }));
    case "polygon":
      return forma("shape.polygon", [mm("radius", "vt.j.raio", emPt(20)), n("sides", "vt.j.lados", op.sides ?? 6, 3, 1000)], (v) => ({ cx: p.x, cy: p.y, ...v }));
    case "star":
      return forma("shape.star", [mm("radius1", "vt.j.raio_fora", emPt(20)), mm("radius2", "vt.j.raio_dentro", emPt(10)), n("points", "vt.j.pontas", op.points ?? 5, 3, 1000)], (v) => ({ cx: p.x, cy: p.y, ...v }));
    case "spiral":
      return forma("shape.spiral", [mm("radius", "vt.j.raio", emPt(20)), n("decay", "vt.o.decay", op.decay ?? 80, 5, 150, "pct"), n("segments", "vt.o.segments", op.segments ?? 10, 1, 1000), sn("clockwise", "vt.o.clockwise", op.clockwise ?? true)], (v) => ({ cx: p.x, cy: p.y, ...v }));
    case "lineSegment":
      return forma("shape.line", [mm("l", "vt.j.comprimento", L), n("a", "vt.x.angulo", 0, -360, 360, "graus")], (v) => ({ x1: p.x, y1: p.y, x2: p.x + v.l * Math.cos((v.a * Math.PI) / 180), y2: p.y - v.l * Math.sin((v.a * Math.PI) / 180) }));
    case "arc":
      return forma("shape.arc", [mm("lx", "vt.o.lengthX", L), mm("ly", "vt.o.lengthY", A), n("slope", "vt.o.slope", op.slope ?? 50, -100, 100), sn("closed", "vt.o.closed", op.closed)], (v) => ({ x1: p.x, y1: p.y, x2: p.x + v.lx, y2: p.y - v.ly, slope: v.slope, closed: v.closed }));
    case "rectangularGrid":
      return forma("shape.rectangularGrid", [...medidas, n("rows", "vt.x.linhas", op.rows ?? 5, 0, 999), n("columns", "vt.x.colunas", op.columns ?? 5, 0, 999)], (v) => ({ ...deCanto(p, v.width, v.height), ...v }));
    case "polarGrid":
      return forma("shape.polarGrid", [...medidas, n("concentric", "vt.o.concentric", op.concentric ?? 5, 0, 999), n("radial", "vt.o.radial", op.radial ?? 5, 0, 999)], (v) => ({ ...deCanto(p, v.width, v.height), ...v }));
    case "flare":
      return forma("shape.flare", [mm("diameter", "vt.o.diameter", op.diameter ?? 100, 0.1), n("rays", "vt.j.raios", op.rays ?? 15, 0, 50), n("rings", "vt.j.aneis", op.rings ?? 10, 0, 50)], (v) => ({ cx: p.x, cy: p.y, ...v }));
    case "graph":
      return forma("graph.create", [mm("width", "vt.x.largura", emPt(70)), mm("height", "vt.x.altura", emPt(50))], (v) => ({ type: p.type ?? "column", x: p.x, y: p.y, ...v }));
    case "graphData": {
      const { csv } = await motor.fazer<{ csv: string }>("graph.setData", p.id ? { id: p.id } : {}).then((q) => q.resultado);
      return { nome: "vt.j.dados", id: "graph.setData", p: p.id ? { id: p.id } : {}, campos: [{ id: "csv", nome: "vt.j.dados_como", tipo: "tabela", valor: csv }] };
    }
    case "widthPoint": {
      // Sem índice é um ponto novo, da largura que o traço lá tem. Com vários escolhidos muda-se o primeiro.
      const index: number | undefined = p.index ?? p.indices?.[0];
      const no = await motor.ler<P>("document.node", { id: p.id });
      const traco = (no.appearance?.items as P[] | undefined)?.find((i) => i.kind === "stroke");
      const la = index === undefined ? null : (traco?.profile?.points as [number, number, number][] | undefined)?.[index];
      const lado = (i: 1 | 2) => ((la?.[i] ?? 1) * (traco?.width ?? 1)) / 2; // o perfil é à parte: 1 é a espessura do traço
      return { nome: "vt.j.largura_do_traco", id: "stroke.widthPoint.set", p: { id: p.id, t: la?.[0] ?? p.t ?? 0, ...(index === undefined ? {} : { index }), adjustAdjoining: !!p.adjustAdjoining }, campos: [mm("left", "vt.j.lado_um", lado(1)), mm("right", "vt.j.lado_outro", lado(2))] };
    }
    case "sliceOptions": {
      const v = await motor.fazer<P>("object.slice.options", {}).then((q) => q.resultado ?? {}, () => ({}) as P);
      return { nome: "vt.j.fatia", id: "object.slice.options", campos: [{ id: "name", nome: "vt.x.nome", tipo: "texto", valor: String(v.name ?? "") }, { id: "url", nome: "vt.j.ligacao", tipo: "texto", valor: String(v.url ?? "") }] };
    }
    case "artboardOptions":
      return { nome: "vt.x.prancheta", id: "artboard.setProps", p: { index: p.index }, campos: [{ id: "name", nome: "vt.x.nome", tipo: "texto", valor: String(p.name ?? "") }, mm("x", "vt.x.x", p.x, -Infinity), mm("y", "vt.x.y", p.y, -Infinity), mm("width", "vt.x.largura", p.width, 0.1), mm("height", "vt.x.altura", p.height, 0.1)] };
    case "blendOptions":
      return { ...TODAS.find((x) => x.id === "object.blend.options")!, precisa: 0 };
    case "corners":
      return { nome: "vt.x.cantos", id: "object.setLiveShape", p: { items: [{ id: p.id, corners: p.corners }], ...(p.recoverRoundedCorners ? { recoverRoundedCorners: true } : {}) }, campos: [mm("radius", "vt.j.raio", emPt(3)), { id: "kind", nome: "vt.x.forma", tipo: "escolha", valor: "round", de: ["round", "invertedRound", "chamfer"].map((v) => ({ valor: v, nome: `vt.v.${v}` as Chave })) }] };
    case "perspectivePlane":
      return { nome: "vt.j.plano", id: "perspective.plane.move", p: { plane: p.plane }, campos: [mm("by", "vt.x.distancia", 0, -Infinity)] };
    default:
      return null;
  }
}
