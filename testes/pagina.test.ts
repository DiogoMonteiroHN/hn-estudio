// A Página: o que o ecrã calcula sozinho. O motor verdadeiro tem os testes dele em motor-pagina/src/testes.rs.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { TEXTOS, type Chave } from "../src/lingua/textos.ts";
import { intervalo, MENUS, pode, type Contexto, type NoDoMenu } from "../src/ecras/pagina/comandos.ts";
import { fraseDoGrupo, fraseDoProblema, gruposDeProblemas, frasesDosLeves, nomeDe } from "../src/ecras/pagina/mensagens.ts";

const t = ((k: Chave, v?: Record<string, string | number>) => TEXTOS.pt[k].replace(/\{(\w+)\}/g, (_, n) => String(v?.[n] ?? ""))) as Parameters<typeof nomeDe>[0];

test("página: os avisos de licença seguem o Cargo.lock do motor", () => {
  const ler = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\r\n?/g, "\n");
  const lock = createHash("sha256").update(ler("motor-pagina/Cargo.lock")).digest("hex");
  assert.ok(ler("motor-pagina/LICENCAS.txt").includes(lock), "o Cargo.lock mudou: correr scripts/licencas-motor.mjs pagina");
  assert.doesNotMatch(ler("src/lingua/textos-pagina.ts"), /artcraft|designcraft/i);
});

test("página: de uma página a outra, por qualquer ordem", () => {
  assert.deepEqual(intervalo("4", "2"), [2, 3, 4]);
  assert.deepEqual(intervalo(1, 1), [1]);
});

test("página: cada entrada dos menus tem nome nas cinco línguas", () => {
  const nomes = (v: NoDoMenu[]): string[] => v.flatMap((n) => (n ? [n.nome, ...("dentro" in n ? nomes(n.dentro) : [])] : []));
  const todos = MENUS.flatMap((m) => [m.nome, ...nomes(m.dentro)]);
  assert.ok(todos.length > 80);
  for (const l of Object.keys(TEXTOS) as (keyof typeof TEXTOS)[]) assert.deepEqual(todos.filter((k) => !TEXTOS[l][k as Chave]), [], l);
});

test("página: só se desliga uma caixa que esteja ligada a outra", () => {
  const com = (ligadas?: number) => ({ estado: { quantos: 1, objecto: { ligadas } }, pagina: 0, folha: 0 }) as unknown as Contexto;
  assert.deepEqual([com(), com(1), com(2)].map((x) => pode("ligadas", x, false)), [false, false, true]);
});

test("página: um problema diz a página, e os leves dizem-se uma vez com as páginas todas", () => {
  const p = (pagina: string | null) => ({ codigo: "texto_cortado", detalhe: "Isto não cabe", quantas: 82, pagina }) as Parameters<typeof fraseDoProblema>[1];
  assert.match(fraseDoProblema(t, p("57")), /57/);
  const leves = frasesDosLeves(t, [p("2"), p("5"), p("2")]);
  assert.equal(leves.length, 1);
  assert.match(leves[0], /2, 5/);
});

test("página: muitas imagens em falta são um aviso com os nomes todos; o texto cortado vai caixa a caixa", () => {
  const p = (codigo: string, i: number) => ({ codigo, chave: `${codigo}${i}`, detalhe: `foto${i}.png`, quantas: 1, pagina: null, objecto: i, grave: true });
  const v = [p("texto_nao_cabe", 0), p("texto_nao_cabe", 1), ...[2, 3, 4, 5].map((i) => p("imagem_perdida", i))];
  const g = gruposDeProblemas(v);
  assert.deepEqual(g.map((x) => x.length), [1, 1, 4]);
  assert.equal(fraseDoGrupo(t, g[2]), "Faltam 4 imagens: foto2.png, foto3.png, foto4.png, foto5.png.");
  assert.deepEqual(gruposDeProblemas(v.slice(0, 4)).map((x) => x.length), [1, 1, 1, 1]);
});

test("página: os nomes de origem do motor dizem-se na nossa língua; os das pessoas ficam como estão", () => {
  assert.equal(nomeDe(t, "[Black]"), "Preto");
  assert.equal(nomeDe(t, "Título da capa"), "Título da capa");
});
