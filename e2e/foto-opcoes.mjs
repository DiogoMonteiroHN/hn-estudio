// Todas as opções de todas as ferramentas da Foto, valor a valor, aceites pelo motor verdadeiro: cada lista percorre-se toda, cada
// visto liga e desliga, cada barra vai ao mínimo e ao máximo (o tamanho do pincel fica em 60, para caber na imagem). Apanha a opção que o ecrã mostra e o motor recusa. Não prova o gesto:
// isso é com foto-ferramentas.mjs. Corre-se com HN_FOTO (o motor) e HN_PASTA, como a bancada.
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { Motor } from "./foto-bancada.mjs";

const raiz = fileURLToPath(new URL("..", import.meta.url));
const saida = path.join(process.env.HN_PASTA, "passos.mjs");
await build({
  stdin: { resolveDir: path.join(raiz, "src/ecras/foto"), contents: 'export * from "./passos"; export * from "./catalogo"; export { encontrar } from "./geometria";' },
  bundle: true, format: "esm", platform: "node", outfile: saida, logLevel: "error", jsx: "automatic", define: { "import.meta.env": "{}" }, loader: { ".css": "empty", ".svg": "dataurl", ".png": "dataurl", ".woff2": "dataurl" },
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
});
const f = await import(pathToFileURL(saida).href);
const m = new Motor((process.env.HN_FOTO ?? "hn-foto").split(" "));
const pedir = async (p) => (await m.pedir(p))[0];
const fazer = (...passos) => pedir({ pedido: "fazer", passos });

await pedir({ pedido: "novo", largura: 160, altura: 120, cor: "#D0C0B0" });
await fazer({ id: "layer.new.layer", params: {} });
await fazer({ id: "paint.stroke", params: { points: [[30, 30], [120, 80]], size: 40, color: "#C2185B" } });
await fazer({ id: "paint.pencil", params: { points: [[80, 20], [80, 100]], size: 8, color: "#1E50C8" } });
const base = (await pedir({ pedido: "estado" })).estado.historico.agora;

const [de, ate, caixa] = [[30, 30], [100, 90], [30, 30, 70, 60]];
const linha = [[40, 40], [60, 55], [90, 60]];
/** Os passos que o gesto da ferramenta faria com estes valores. */
function passos(nome, def, doc, v, alt) {
  const c = { doc, activa: f.encontrar(doc.camadas, doc.activa), v, frente: "#00A060", fundo: "#FFFFFF", dinamica: {}, alt, zoom: 1, angulo: 0, clonagem: { origem: [40, 40] } };
  if (def.selecciona) return [f.passoDaSeleccao(nome, def.gesto === "traco" || def.gesto === "laco" || def.gesto === "poligonal" ? { pontos: linha } : def.gesto === "clique" ? { ponto: [60, 55] } : { caixa }, c, v.juntar ?? "replace")].filter(Boolean);
  if (nome === "gradiente") return f.passosDoDegrade({ de, ate }, c, null);
  if (def.grupo === "forma") return f.passosDaForma(nome, { de, ate, caixa }, c);
  if (def.grupo === "texto") return f.passosDoTexto(nome, { ponto: de }, c, null);
  if (def.gesto === "caneta" || def.gesto === "caneta_livre") return [f.passoDoCaminho({ subpaths: [{ closed: true, knots: linha.map((anchor) => ({ anchor, in: anchor, out: anchor, smooth: false })) }] }), ...f.passosDoCaminhoAcabado(c)];
  if (def.gesto === "traco") return f.passosDoTraco(nome, linha, c);
  if (def.gesto === "area") return f.passosDaArea(nome, caixa, c);
  if (def.gesto === "clique") return f.passosDoClique(nome, [60, 55], c);
  return null;
}
const valoresDe = (o) => (o.t === "sim" ? [true, false] : o.t === "barra" ? [o.min, o.k === "tamanho" ? 60 : o.max] : o.t === "lista" ? o.itens.map(([id]) => id) : []);
let [feitos, recusas, semGesto] = [0, [], []];
for (const [nome, def] of Object.entries(f.CATALOGO)) {
  const { estado: doc } = await pedir({ pedido: "ir_para", passo: base });
  const padrao = f.deBase(nome);
  const casos = [[{}, "de base", false], [{}, "com Alt", true], ...def.opcoes.flatMap((o) => valoresDe(o).map((x) => {
    // Uma opção que só aparece com outra escolhida experimenta-se com ela.
    const abre = def.opcoes.filter((p) => p.t === "lista" && p.k !== o.k).flatMap((p) => p.itens.map(([id]) => ({ [p.k]: id }))).find((y) => o.quando && !o.quando({ ...padrao }) && o.quando({ ...padrao, ...y }));
    return [{ ...abre, [o.k]: x, ...(/^contorno./.test(o.k) ? { contorno: 6 } : {}) }, `${o.k} = ${x}`, false];
  }))];
  if (passos(nome, def, doc, padrao, false) === null) { semGesto.push(nome); continue; }
  for (const [x, dito, alt] of casos) {
    await pedir({ pedido: "ir_para", passo: base }).catch(() => undefined);
    const lista = passos(nome, def, doc, { ...padrao, ...x }, alt);
    if (!lista.length) continue;
    feitos++;
    await fazer(...lista).catch((e) => recusas.push(`${nome}, ${dito}: ${e.codigo} ${e.detalhe}`));
  }
}
m.parar();
console.log(`${feitos} combinações pedidas ao motor, ${recusas.length} recusadas`);
for (const r of recusas) console.log(`  ${r}`);
console.log(`sem passos do motor para experimentar aqui (só ecrã, ou caminhos): ${semGesto.join(", ")}`);
process.exit(recusas.length ? 1 : 0);
