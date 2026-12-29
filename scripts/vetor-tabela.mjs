// A tabela das ferramentas do Vetor em docs/funcoes.md, a partir do que o teste de Windows deixou escrito: ninguém a preenche à mão.
//   node scripts/vetor-tabela.mjs <pasta das capturas do Vetor> [vistas | vistas:ferramenta,ferramenta]
// «vistas» só se escreve depois de alguém ter olhado para as capturas; a seguir aos dois pontos vão as que não estão bem.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { GRUPOS } from "../src/ecras/vetor/ferramentas.gerado.ts";

const [pasta, vistas = ""] = process.argv.slice(2);
const [viram, mas = ""] = vistas.split(":");
if (!pasta) throw new Error("falta a pasta das capturas");
const ler = (n) => new Map(JSON.parse(readFileSync(path.join(pasta, `vetor-${n}.json`), "utf8")).map((x) => [x.id, x]));
const [provas, opcoes] = [ler("ferramentas"), ler("opcoes")];
const capturaMa = new Set(mas.split(",").filter(Boolean));
const sim = (x) => (x === true ? "passou" : x === false ? "falhou" : "não se aplica");
const conta = { passou: 0, falhou: 0, "não testado": 0 };
const linhas = GRUPOS.flat().map(({ id, nome }) => {
  const p = provas.get(id);
  const o = opcoes.get(id);
  const estado = !p ? "não testado" : p.ok && o?.ok && !capturaMa.has(id) ? "passou" : "falhou";
  conta[estado]++;
  const quais = o?.ok ? (o.motivo ? o.motivo.split("; ").map((x) => x.replace(/^[^=]*=/, "")).filter(Boolean).join(", ") || "passou" : "não tem") : o ? `falhou: ${o.motivo}` : "não testado";
  const seguro = (s) => s.replaceAll("|", "\\|").replaceAll("\n", " ");
  return `| ${nome.pt} | ${p ? sim(p.gesto) : "não testado"} | ${p?.variantes.map(seguro).join("; ") || "—"} | ${seguro(quais)} | ${p ? sim(p.desfazer) : "não testado"} | ${p ? sim(p.reabrir) : "não testado"} | ${!p ? "—" : capturaMa.has(id) ? "não está bem" : viram === "vistas" ? "vista" : "por ver"} | **${estado}**${p && !p.ok ? ` — ${seguro(p.motivo)}` : ""} |`;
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
