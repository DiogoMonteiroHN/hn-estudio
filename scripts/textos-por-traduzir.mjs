// Quantos textos do ecrã ainda não passaram para src/lingua/textos.ts. Uso: node scripts/textos-por-traduzir.mjs [--lista]
// Conta, em src/**/*.tsx: cada pedaço de texto escrito entre etiquetas, e cada texto (ou modelo com `${}`) dentro de `{…}` ou
// num atributo que se lê ou ouve (title, aria-label, placeholder, titulo, texto…). O mesmo texto em dois sítios conta duas vezes.
// Não vê os textos feitos em .ts nem os que o Rust devolve: por isso diz também quantas frases com espaço há nos .ts.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const LIDOS = /^(title|aria-label|placeholder|alt|titulo|texto|detalhe|rotulo|sobre|nome|contagem|semVisor)$/;
const MARCAS = /^(HN Estúdio|Hit Nails)$/; // não se traduzem
const temLetras = (s) => /\p{L}{2,}/u.test(s) && !MARCAS.test(s.trim());
const lista = process.argv.includes("--lista");
const porPasta = new Map();
let frasesEmTs = 0;

for (const f of readdirSync(raiz, { recursive: true }).map(String).filter((x) => /\.tsx?$/.test(x)).sort()) {
  if (f.startsWith("lingua")) continue;
  const fonte = ts.createSourceFile(f, readFileSync(path.join(raiz, f), "utf8"), ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const contar = (no, texto) => {
    const pasta = f.split(path.sep).slice(0, 2).join("/");
    porPasta.set(pasta, (porPasta.get(pasta) ?? 0) + 1);
    if (lista) console.log(`${f}:${fonte.getLineAndCharacterOfPosition(no.getStart()).line + 1}  ${texto.trim().replace(/\s+/g, " ").slice(0, 110)}`);
  };
  /** `visivel`: estamos num sítio cujo valor vai para o ecrã. */
  const andar = (no, visivel) => {
    if (ts.isImportDeclaration(no)) return;
    if (ts.isJsxText(no)) { if (temLetras(no.text)) contar(no, no.text); return; }
    if (ts.isJsxAttribute(no)) { if (no.initializer) andar(no.initializer, LIDOS.test(no.name.getText()) && no.parent.parent.tagName.getText() !== "Icone"); return; }
    if (ts.isStringLiteralLike(no) || ts.isTemplateExpression(no)) {
      const texto = ts.isTemplateExpression(no) ? [no.head.text, ...no.templateSpans.map((s) => s.literal.text)].join("…") : no.text;
      if (visivel && temLetras(texto)) contar(no, texto);
      else if (!f.endsWith("x") && /\p{L}+ \p{L}+/u.test(texto)) frasesEmTs++;
      if (ts.isTemplateExpression(no)) no.templateSpans.forEach((s) => andar(s.expression, visivel));
      return;
    }
    if (ts.isJsxExpression(no)) { if (no.expression) andar(no.expression, ts.isJsxAttribute(no.parent) ? visivel : true); return; }
    // Numa condição só interessam os dois resultados; numa chamada ou função, o que lá está não é forçosamente texto do ecrã.
    if (ts.isConditionalExpression(no)) { andar(no.condition, false); andar(no.whenTrue, visivel); andar(no.whenFalse, visivel); return; }
    if (ts.isBinaryExpression(no)) {
      const op = no.operatorToken.kind;
      const passa = op === ts.SyntaxKind.PlusToken || op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.BarBarToken;
      andar(no.left, visivel && passa);
      andar(no.right, visivel && (passa || op === ts.SyntaxKind.AmpersandAmpersandToken));
      return;
    }
    const mantem = ts.isParenthesizedExpression(no) || ts.isArrayLiteralExpression(no) || ts.isAsExpression(no) || ts.isNonNullExpression(no);
    ts.forEachChild(no, (x) => andar(x, visivel && mantem));
  };
  andar(fonte, false);
}
const total = [...porPasta.values()].reduce((a, b) => a + b, 0);
for (const [pasta, n] of [...porPasta].sort((a, b) => b[1] - a[1])) console.log(`${String(n).padStart(5)}  ${pasta}`);
console.log(`${String(total).padStart(5)}  textos por traduzir no ecrã (.tsx); mais ${frasesEmTs} frases em .ts, que nem sempre aparecem`);
