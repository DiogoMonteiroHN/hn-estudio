// O limite da IA por dia gasta-se a meio: até à montagem, «Fazer o vídeo» pára e no dia seguinte continua. O motor e os outros ecrãs são de mentira.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { acabouODia, diaDeHoje, porTerParado } from "../src/ecras/ia/limite.ts";
import type { SeFalhar } from "../src/ecras/ia/montarPeca";

const DO_HUB = "Hoje já se gastou o limite da IA. Volta a haver amanhã.";

/** O que `montarPeca` chama fora dela, por ficheiro. */
const DE_FORA: Record<string, string[]> = {
  "corte/PrimeiroCorte": ["lerMotor", "ouvirOQueFalta"],
  "corte/edicaoDoProjecto": ["edicaoDe"],
  "corte/projecto": ["alterarProjecto", "esperarGravacao", "projectoAbrir", "projectoCaminhoPorOmissao", "projectoGravar"],
  "montar/ligados": ["procurarSozinho"],
  "camaras/procura": ["procurarAula", "RESPONDE_PRIMEIRO"],
  "ia/api": ["curtoCriar", "iaCurtos", "iaCurtosCusto", "iaEstado", "iaPerceber"],
  "ia/lote": ["montarLote", "pararSo", "quantasParagens"],
  "inicio/guardado": ["lembrarProjectoDaPeca"],
  "ia/acabarOVideo": ["acabarOVideo"],
  "ia/EscolhasDaIa": ["montarProjecto"],
  "ia/prepararMontagem": ["prepararMontagem"],
  "ia/VerBrutos": ["verTudo"],
};
registerHooks({
  resolve(quem, onde, seguinte) {
    if (!quem.startsWith(".") || /\.(ts|json)$/.test(quem)) return seguinte(quem, onde);
    const url = new URL(`${quem}.ts`, onde.parentURL).href;
    const nomes = DE_FORA[url.replace(/^.*\/ecras\//, "").replace(/\.ts$/, "")];
    if (nomes) return { shortCircuit: true, url: `data:text/javascript,${nomes.map((n) => `export const ${n} = (...x) => globalThis.maos.${n}(...x);`).join("")}` };
    return existsSync(fileURLToPath(url)) ? { shortCircuit: true, url } : seguinte(quem, onde);
  },
  load(url, onde, seguinte) {
    if (!url.endsWith(".json")) return seguinte(url, onde);
    return { shortCircuit: true, format: "module", source: `export default ${readFileSync(fileURLToPath(url), "utf8")}` };
  },
});
const ia = (f: string) => import(new URL(`../src/ecras/ia/${f}.ts`, import.meta.url).href);
const { montarPeca, FicouPorFazer } = await ia("montarPeca") as typeof import("../src/ecras/ia/montarPeca");
const { procurarCurtos } = await ia("fazerCurtos") as typeof import("../src/ecras/ia/fazerCurtos");

/** Uma peça nova com estes brutos. Num «?» o ficheiro não diz a cor. */
const peca = (...nomes: string[]) => ({
  id: "p", gravacoes: [], objectivo: { codigo: "falar", texto: "", por: "davi" },
  brutos: nomes.map((nome) => ({ id: nome, nome, media: { duracao_ms: 60_000, largura: 1920, audio: {}, cor: nome.endsWith("?") ? { curva: null, fonte: null } : { curva: "rec709", fonte: "imagem" } } })),
  peca: { titulo: "" }, corte: { transcricoes: [] as object[], sugestoes: [] }, ia: { planos: [], decisoes: [] as object[] }, motion: { abertura: {}, nome: {}, fecho: {}, pecas: [] },
  linha_do_tempo: { editada_a_mao: false, faixas: [] },
});

/** Faz o vídeo. `falha`: em que passo o Hub, ou a rede, disse que não, e com que frase; ao ouvir, falha o último bruto. */
async function fazer(seFalhar: SeFalhar, falha: Partial<Record<"ouvir" | "perceber" | "claude" | "ver" | "montar", string>>, p = peca("a", "b")) {
  const passos: string[] = [];
  const cai = (x: keyof typeof falha) => {
    passos.push(x);
    if (falha[x]) throw falha[x];
  };
  (globalThis as unknown as { maos: object }).maos = {
    esperarGravacao: async () => undefined,
    projectoAbrir: async () => p,
    alterarProjecto: async (_c: string, _i: string, f: (x: typeof p) => typeof p) => Object.assign(p, f(p)),
    edicaoDe: () => ({ mudarCorte: null }),
    procurarAula: async () => undefined,
    procurarSozinho: async () => null,
    ouvirOQueFalta: async (_p: object, _m: object, modo: "ouvir" | "claude") => {
      passos.push(modo);
      if (modo === "ouvir") p.corte.transcricoes = p.brutos.slice(0, falha.ouvir ? -1 : undefined).map((b) => ({ bruto_id: b.id, palavras: [{ texto: "olá", inicio_ms: 0, fim_ms: 300 }], claude: null }));
      return falha[modo] ? [["C0001.MP4", falha[modo]]] : [];
    },
    iaPerceber: async () => (cai("perceber"), { percebido: { titulo: "", objectivo: "falar", certeza: "alta", brutos: [] }, custou: 0 }),
    iaEstado: async () => [{ por_ver: 0 }],
    // Como o de verdade: a recusa chega nos avisos.
    verTudo: async () => (passos.push("ver"), { avisos: falha.ver ? [`C0001.MP4: ${falha.ver}`] : [], custou: null, confirmar: null }),
    prepararMontagem: async () => ({ projecto: p, feito: [], avisos: [] }),
    montarProjecto: async (_p: object, _m: object, comIa: boolean) => (comIa ? cai("montar") : passos.push("regras"), { avisos: [], custou: 0 }),
    acabarOVideo: async () => (passos.push("acabar"), { feito: [], avisos: [], custou: 0 }),
  };
  const r = await montarPeca("x", 0, true, { passo: () => undefined, custou: () => undefined, parou: () => false }, seFalhar)
    .then(({ notas }) => ({ erro: null, notas: notas.join(". ") }), (erro: unknown) => ({ erro, notas: "" }));
  return { passos: passos.join(" "), ...r };
}

const TUDO = "ouvir perceber claude ver montar acabar";
const ATE = { ouvir: "ouvir", perceber: "ouvir perceber", claude: "ouvir perceber claude", ver: "ouvir perceber claude ver", montar: "ouvir perceber claude ver montar" };

test("o limite do dia pára o vídeo no passo em que se gastou, no botão e na fila, e diz que amanhã continua", async () => {
  for (const [passo, ate] of Object.entries(ATE)) {
    for (const como of ["para", "fila"] as const) {
      const r = await fazer(como, { [passo]: DO_HUB });
      assert.equal(r.passos, ate, `${como}, ${passo}`);
      // `FicouPorFazer`: o ecrã propõe «Montar sem o que falta».
      assert.ok(r.erro instanceof FicouPorFazer, `${como}, ${passo}: ${r.erro}`);
      assert.match(r.erro.message, /^Hoje já se gastou o limite da IA, .*: parei a .*\. O que está feito fica feito, e amanhã continuas daí\.$/);
      assert.ok(acabouODia(r.erro.message), "o ecrã reconhece-o para dizer «Continuar»");
    }
  }
});

test("sem nada ouvido, pára mas não se propõe montar sem o que falta", async () => {
  for (const como of ["para", "fila"] as const) {
    const { erro } = await fazer(como, { ouvir: DO_HUB }, peca("a"));
    assert.ok(erro instanceof Error && !(erro instanceof FicouPorFazer) && /amanhã continuas daí/.test(erro.message), `${como}: ${erro}`);
  }
});

test("o que se decidiu da cor antes de parar diz-se quando o vídeo estiver feito", async () => {
  const p = peca("a", "b", "c?");
  assert.ok((await fazer("para", { claude: DO_HUB }, p)).erro);
  assert.match((await fazer("para", {}, p)).notas, /Não se vê se c\? foi filmado em log/);
  p.ia.decisoes.push({ area: "corte" });
  assert.equal((await fazer("para", {}, p)).notas, "", "já foi dito");
});

test("no dia seguinte, com o editor aberto, já não manda esperar por amanhã", () => {
  const [parou, rede] = ["Hoje já se gastou o limite da IA, que é de todos: parei a montar.", "sem rede"];
  assert.deepEqual(porTerParado(parou, diaDeHoje()), [parou, "Amanhã carrega em «Continuar»."]);
  assert.doesNotMatch(porTerParado(parou, "Fri Jan 01 2021").join(), /[Hh]oje|[Aa]manhã/);
  assert.equal(porTerParado(rede, "Fri Jan 01 2021")[0], rede);
});

test("quem pede para montar sem o que falta tem o vídeo, sem a IA se ela não montar", async () => {
  for (const passo of ["ouvir", "perceber", "claude", "ver"]) assert.equal((await fazer("segue", { [passo]: DO_HUB })).passos, TUDO, passo);
  const r = await fazer("segue", { montar: DO_HUB });
  assert.equal(r.passos, "ouvir perceber claude ver montar regras acabar");
  assert.match(r.notas, /montei só com as regras do corte/);
});

test("as outras falhas ficam como estavam", async () => {
  const semRede = "não consegui falar com a IA: sem rede";
  for (const como of ["para", "fila"] as const) for (const passo of ["perceber", "claude"]) assert.equal((await fazer(como, { [passo]: semRede })).passos, TUDO, `${como}, ${passo}`);
  assert.equal((await fazer("fila", { ouvir: semRede })).passos, TUDO);
  assert.equal((await fazer("para", { ouvir: semRede })).passos, "ouvir");
  assert.equal((await fazer("fila", { montar: "Nenhum plano se aproveita." })).erro, "Nenhum plano se aproveita.");
});

test("os vídeos curtos não se procuram com a gravação ouvida a meio", async () => {
  for (const [falha, procura] of [[DO_HUB, 0], ["sem rede", 1]] as const) {
    let vezes = 0;
    const p = { id: `p${procura}`, brutos: [{ id: "a", media: {} }, { id: "b", media: {} }], gravacoes: [], corte: { transcricoes: [{ bruto_id: "a" }] }, ia: {} };
    (globalThis as unknown as { maos: object }).maos = {
      alterarProjecto: async (_c: string, _i: string, f: (x: typeof p) => typeof p) => f(p),
      procurarAula: async () => undefined, lerMotor: () => "whisper", edicaoDe: () => ({}),
      ouvirOQueFalta: async () => [["C0002.MP4", falha]],
      iaCurtos: async () => (vezes++, { curtos: [], nota: "", custou: 0 }),
    };
    await procurarCurtos("x", p.id);
    assert.equal(vezes, procura, falha);
  }
});

test("a frase do limite é a mesma no ecrã e no motor", () => {
  const [ecra, motor] = ["../src/ecras/ia/limite.ts", "../src-tauri/src/ia/ligacao.rs"].map((f) => /RECUSA[A-Z_]*(?:: &str)? = "([^"]+)"/.exec(readFileSync(new URL(f, import.meta.url), "utf8"))?.[1]);
  assert.ok(ecra && ecra === motor, `${ecra} / ${motor}`);
  assert.ok(acabouODia(DO_HUB) && acabouODia(`C0001.MP4: ${DO_HUB} (li 1 de 3 partes)`));
  assert.ok(!acabouODia("O Hub não conseguiu confirmar o limite da IA. Tenta outra vez.") && !acabouODia(null));
});
