// Põe em docs/funcoes.md o resultado do ensaio da Foto no Windows, uma linha por ferramenta, como a corrida o deu.
//   node scripts/tabela-da-foto.mjs <os ferramentas.json dos artefactos capturas-foto-1 a 4, separados por vírgulas> "<de que corrida é>" [capturas-vistas.txt]
// Pára se faltar algum ensaio, ou se algum vier duas vezes: uma tabela a que falta uma parte parecia completa.
// capturas-vistas.txt: os nomes das ferramentas cuja captura do Windows alguém viu, um por linha. O resto fica «por ver».
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { CASOS } from "../e2e/foto-ferramentas.mjs";
import { DOS_MENUS } from "../e2e/foto-menus.mjs";
import { DOS_PAINEIS } from "../e2e/foto-paineis.mjs";

const [ficheiros, corrida, vistas] = process.argv.slice(2);
if (!ficheiros || !corrida) throw new Error("falta o ferramentas.json ou o nome da corrida");
const juntar = `import { CATALOGO } from "./src/ecras/foto/catalogo"; import { MENUS } from "./src/ecras/foto/accoes"; import { traduzir } from "./src/lingua/lingua";
const t = (k) => traduzir("pt", k); const nomes = {};
for (const [f, d] of Object.entries(CATALOGO)) nomes[f] = t(d.nome);
const descer = (itens, de) => { for (const x of itens) { if (!x) continue; if (x.itens) descer(x.itens, de + " › " + t(x.nome)); else if (x.id) nomes["menu:" + x.id] = de + " › " + t(x.nome); } };
for (const m of MENUS) descer(m.itens, t(m.nome));
export { nomes };`;
const junto = "node_modules/.tabela-da-foto.mjs"; // dentro do projecto, para o React se encontrar
await build({ stdin: { contents: juntar, resolveDir: process.cwd(), loader: "ts" }, bundle: true, outfile: junto, format: "esm", platform: "node", packages: "external", loader: { ".css": "empty", ".svg": "text" }, logLevel: "error" });
const { nomes } = await import(pathToFileURL(junto).href).finally(() => rmSync(junto, { force: true }));
const PAINEIS = {
  opacidade: "Opacidade", enchimento: "Enchimento", mistura: "Mistura", trancas: "Trancar a posição", mascara: "Força e esbater da máscara", degrade: "Camada de degradê", forma: "Contorno da forma", caracter: "Carácter", paragrafo: "Parágrafo",
  camadas_ajuste: "Regular uma camada de ajuste", editar_efeito: "Regular um efeito outra vez", editar_filtro: "Regular um filtro outra vez", esconder_efeito: "Esconder um efeito", cores: "Cores guardadas", histograma: "Histograma",
  canais_esconder: "Canais: ver um a um", canais_guardar: "Canais: guardar a selecção", caminhos_guardar: "Caminhos: guardar e apagar", historico: "Histórico: saltar para um passo", alinhar: "Alinhar com a ferramenta Mover",
  teclas: "Atalhos dos menus", copiar_colar: "Copiar e colar", cortar_a_meio: "Cortar a meio de uma transformação", recorte_e_menu: "Abrir um menu com um recorte por aplicar", janela_por_decidir: "Janela aberta não se grava sozinha", copiar_depois_de_um_numero: "Copiar, cortar e colar depois de escrever um número", velocidade: "Arrastar numa imagem de 27 MP", arrastar_reduzida: "Arrastar com a imagem reduzida", ver_a_meio: "Aproximar com um recorte por aplicar",
};
const linhas = ficheiros.split(",").flatMap((f) => JSON.parse(readFileSync(f, "utf8")));
const ordem = Object.keys({ ...CASOS, ...DOS_MENUS, ...DOS_PAINEIS });
const vieram = linhas.map((l) => l.ferramenta);
const [faltam, aMais] = [ordem.filter((f) => !vieram.includes(f)), vieram.filter((f, i) => vieram.indexOf(f) !== i || !ordem.includes(f))];
if (faltam.length || aMais.length) throw new Error(`faltam ${faltam.length} ensaios (${faltam.slice(0, 5).join(", ")}); a mais ou repetidos ${aMais.length} (${aMais.slice(0, 5).join(", ")})`);
linhas.sort((a, b) => ordem.indexOf(a.ferramenta) - ordem.indexOf(b.ferramenta));
const seVista = new Set(vistas ? readFileSync(vistas, "utf8").split("\n").map((x) => x.trim()).filter(Boolean) : []);
const cel = (s) => String(s ?? "").replaceAll("|", "\\|").replaceAll("\n", " ");
const nome = (f) => nomes[f] ?? (f.startsWith("painel:") ? PAINEIS[f.slice(7)] : f === "menu:todos" ? "Todas as linhas dos menus abrem" : null) ?? f;
const grupos = [["Ferramentas da barra", (f) => !f.includes(":")], ["Menus", (f) => f.startsWith("menu:")], ["Painéis e teclas", (f) => f.startsWith("painel:")]];
const mal = linhas.filter((l) => l.falhas.length).length;
const vistasAqui = linhas.filter((l) => seVista.has(l.ferramenta)).length;
let s = `**De onde vem:** ${corrida}. ${linhas.length} linhas: ${linhas.length - mal} passaram, ${mal} falharam. Captura vista: ${vistasAqui}.\n`;
for (const [titulo, e] of grupos) {
  const l = linhas.filter((x) => e(x.ferramenta));
  if (!l.length) continue;
  s += `\n### ${titulo} (${l.length})\n\n| O quê | Gesto | Opções e teclas | Desfazer e refazer | Gravar e reabrir | Captura | O que falhou, ou se mediu |\n|---|---|---|---|---|---|---|\n`;
  for (const x of l) s += `| ${cel(nome(x.ferramenta))} | ${x.gesto} | ${x.opcoes} | ${x.desfazer} | ${x.gravar} | ${seVista.has(x.ferramenta) ? "vista" : "por ver"} | ${cel([x.nota, ...x.falhas].filter(Boolean).join("; "))} |\n`;
}
const doc = "docs/funcoes.md";
const [DE, ATE] = ["<!-- tabela-da-foto -->", "<!-- /tabela-da-foto -->"];
const d = readFileSync(doc, "utf8");
if (!d.includes(DE) || !d.includes(ATE)) throw new Error(`${doc} não tem as marcas ${DE} e ${ATE}`);
writeFileSync(doc, d.slice(0, d.indexOf(DE) + DE.length) + "\n" + s + d.slice(d.indexOf(ATE)));
console.log(`${linhas.length} linhas, ${mal} com falhas; sem nome próprio: ${linhas.map((x) => x.ferramenta).filter((f) => nome(f) === f).join(", ") || "nenhuma"}`);
