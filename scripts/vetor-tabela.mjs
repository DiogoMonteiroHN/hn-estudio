// A tabela das ferramentas do Vetor em docs/funcoes.md, a partir do que o teste de Windows deixou escrito: ninguém a preenche à mão.
//   node scripts/vetor-tabela.mjs <pasta das capturas do Vetor> [ficheiro com as capturas que alguém abriu e estão bem, uma ferramenta por linha]
// Uma captura que ninguém abriu fica «não vista», e a ferramenta não conta como passada.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { GRUPOS } from "../src/ecras/vetor/ferramentas.gerado.ts";

const [pasta, lista] = process.argv.slice(2);
if (!pasta) throw new Error("falta a pasta das capturas");
const ler = (n) => new Map(JSON.parse(readFileSync(path.join(pasta, `vetor-${n}.json`), "utf8")).map((x) => [x.id, x]));
const [provas, opcoes] = [ler("ferramentas"), ler("opcoes")];
const vistas = new Set(lista ? readFileSync(lista, "utf8").split(/\s+/).filter(Boolean) : []);
const ids = new Set(GRUPOS.flat().map((f) => f.id));
for (const v of vistas) if (!ids.has(v)) throw new Error(`«${v}» não é uma ferramenta`);
const sim = (x) => (x === true ? "passou" : x === false ? "falhou" : "não se aplica");
const conta = { passou: 0, falhou: 0, "não testado": 0 };
const linhas = GRUPOS.flat().map(({ id, nome }) => {
  const p = provas.get(id);
  const o = opcoes.get(id);
  const estado = !p || !o ? "não testado" : !p.ok || !o.ok ? "falhou" : vistas.has(id) ? "passou" : "não testado";
  conta[estado]++;
  const quais = o?.ok ? (o.motivo ? o.motivo.split("; ").map((x) => x.replace(/^[^=]*=/, "")).filter(Boolean).join(", ") || "passou" : "não tem") : o ? `falhou: ${o.motivo}` : "não testado";
  const seguro = (s) => s.replaceAll("|", "\\|").replaceAll("\n", " ");
  return `| ${nome.pt} | ${p ? sim(p.gesto) : "não testado"} | ${p?.variantes.map(seguro).join("; ") || "—"} | ${seguro(quais)} | ${p ? sim(p.desfazer) : "não testado"} | ${p ? sim(p.reabrir) : "não testado"} | ${vistas.has(id) ? "vista" : "não vista"} | **${estado}**${p && !p.ok ? ` — ${seguro(p.motivo)}` : ""} |`;
});
const tabela = `Total: ${linhas.length} ferramentas na barra; ${conta.passou} passaram, ${conta.falhou} falharam, ${conta["não testado"]} não testadas.

| Ferramenta | Gesto com o rato | Teclas auxiliares e outros gestos | Opções mexidas | Desfazer e refazer | Gravar e reabrir igual | Captura | Resultado |
|---|---|---|---|---|---|---|---|
${linhas.join("\n")}`;
const onde = new URL("../docs/funcoes.md", import.meta.url);
const d = readFileSync(onde, "utf8");
const [a, b] = ["<!-- vetor:tabela -->", "<!-- /vetor:tabela -->"];
if (!d.includes(a) || !d.includes(b)) throw new Error("faltam as marcas da tabela em docs/funcoes.md");
writeFileSync(onde, d.slice(0, d.indexOf(a) + a.length) + "\n" + tabela + "\n" + d.slice(d.indexOf(b)));
console.log(tabela.split("\n")[0]);
