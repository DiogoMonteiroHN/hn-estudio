// Escreve em docs/funcoes.md a tabela do módulo Página a partir do que as provas disseram: nenhuma linha se escreve à mão.
//
//   node scripts/pagina-tabela.mjs Linux pasta/…/pagina.json …     node scripts/pagina-tabela.mjs Windows capturas/pagina/*.json
//
// Junta ao que lá está: uma função fica com «Linux, Windows» quando passou nos dois. Uma que falhe perde o que tinha.
import { readFileSync, writeFileSync } from "node:fs";

const [onde, ...ficheiros] = process.argv.slice(2);
if (!["Linux", "Windows"].includes(onde) || !ficheiros.length) throw new Error("diz onde se provou (Linux ou Windows) e os ficheiros");
const DOC = new URL("../docs/funcoes.md", import.meta.url);
const doc = readFileSync(DOC, "utf8");
const [antes, meio, depois] = doc.split(/<!-- \/?pagina:tabela -->\n/);
const linhas = new Map([...meio.matchAll(/^\| (.+) \| (.+) \|$/gm)].filter((m) => m[1] !== "Função").map((m) => [m[1], new Set(m[2].split(", "))]));
for (const x of ficheiros.flatMap((f) => JSON.parse(readFileSync(f, "utf8")))) {
  if (x.id.startsWith("reais") || x.id.endsWith("Começar um documento")) continue;
  const v = linhas.get(x.id) ?? new Set();
  if (x.ok) { v.delete("falhou"); v.add(onde); } else { v.delete(onde); if (!v.size) v.add("falhou"); }
  linhas.set(x.id, v);
}
const texto = [...linhas].sort(([a], [b]) => a.localeCompare(b, "pt")).map(([k, v]) => `| ${k} | ${[...v].sort().join(", ")} |\n`).join("");
writeFileSync(DOC, `${antes}<!-- pagina:tabela -->\n| Função | Prova |\n|---|---|\n${texto}<!-- /pagina:tabela -->\n${depois}`);
console.log(linhas.size, "funções");
