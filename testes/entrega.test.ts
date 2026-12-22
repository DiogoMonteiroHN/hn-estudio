// F4 · Subir e entregar: o que se recusa, o que não se repete, e o que nunca corre nos testes automáticos.
// O entrega.ts junta-se com o esbuild (vem com o vite) e o lado Rust é simulado: nada toca no Hub.
import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const PECA = "11111111-1111-4111-8111-111111111111";
const OUTRA = "22222222-2222-4222-8222-222222222222";
const pasta = mkdtempSync(join(tmpdir(), "hn-entrega-"));

let modulo: any;
let pedidos: { comando: string; a: any }[] = [];
let respostas: Record<string, (a: any) => unknown> = {};
let emTeste = false;
let avisar: (e: any) => void = () => undefined;
let n = 0;

const quantos = (comando: string) => pedidos.filter((p) => p.comando === comando).length;
/** O que subiu, por ordem: «final» é o vídeo, como versão nova. */
const subidos = () =>
  pedidos.flatMap((p) => (p.comando === "hub_subir_versao" ? ["final"] : p.comando === "hub_subir_para_a_peca" ? [p.a.tipo] : []));

function projecto(capa: string | null = null): any {
  return {
    id: `p${++n}`, revisao: 1, peca: { id_hub: PECA, titulo: "Peça inventada" },
    destino: { codigo: "reels", nome: "Reels", largura: 1080, altura: 1920 },
    brutos: [], linha_do_tempo: { faixas: [] }, corte: { transcricoes: [], sugestoes: [] },
    legendas: { estilo: {}, textos: [], blocos: [] }, motion: {}, capa: capa && { imagem: capa, titulo: null, tempo_ms: 0 },
  };
}
const ficheiro = { fileId: "f1", fileName: "v.mp4", fileUrl: "https://drive/x", mimeType: null, size: 1 };

before(async () => {
  const saida = join(pasta, "entrega.mjs");
  await build({
    entryPoints: [fileURLToPath(new URL("../src/ecras/entregar/entrega.ts", import.meta.url))],
    bundle: true, format: "esm", platform: "node", outfile: saida, logLevel: "error",
    define: { "import.meta.env": "{}" },
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  });
  const guardado: Record<string, string> = {};
  (globalThis as any).localStorage = { getItem: (k: string) => guardado[k] ?? null, setItem: (k: string, v: string) => void (guardado[k] = v) };
  (globalThis as any).window = globalThis;
  (globalThis as any).__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  (globalThis as any).__TAURI_INTERNALS__ = {
    // Só interessa quem ouve as subidas: o último a pedir.
    transformCallback: (f: (e: any) => void) => ((avisar = f), 1),
    unregisterCallback() {},
    async invoke(comando: string, a: any) {
      pedidos.push({ comando, a });
      if (comando === "teste_ganchos") return { importar: null, exportar: emTeste ? "/x" : null, musica: null };
      return respostas[comando]?.(a) ?? null;
    },
  };
  modulo = await import(pathToFileURL(saida).href);
});
after(() => rmSync(pasta, { recursive: true, force: true }));

beforeEach(() => {
  pedidos = [];
  respostas = {
    corte_verificar: () => [],
    corte_exportar: (a) => ({ ficheiro: "/v/final.mp4", aviso: null, duracao_ms: 1000, codificador: "x", volume_original_lufs: null, volume_alvo_lufs: -14, legendas: 0, projecto: a.projecto.id }),
    "plugin:dialog|save": () => "/v/final.mp4",
    hub_estado_da_peca: () => ({ peca_id: PECA, estado: "em_edicao" }),
    hub_subir_versao: () => ({ numero: 2, video: ficheiro, avisos: [], erro_ao_gravar: null }),
    hub_subir_para_a_peca: () => ({ ficheiro, pasta: {}, passou_a_arte_da_peca: false, erro_ao_gravar: null }),
    hub_gravar_video: () => true,
  };
});

async function exportado(capa: string | null = null) {
  const p = projecto(capa);
  await modulo.exportar(p);
  assert.ok(modulo.ultimaExportacao(p.id), "não exportou");
  pedidos = [];
  return p;
}

test("uma peça aprovada, publicada ou cancelada recusa antes de subir, com o estado lido na hora", async () => {
  for (const [estado, diz] of [["aprovado", "Retirar a aprovação"], ["publicado", "publicada"], ["cancelado", "cancelada"]]) {
    const p = await exportado();
    respostas.hub_estado_da_peca = () => ({ peca_id: PECA, estado });
    await modulo.subirEntrega(p, PECA);
    assert.equal(quantos("hub_estado_da_peca"), 1);
    assert.deepEqual(subidos(), []);
    assert.match(modulo.estadoDaEntrega(p.id).erroSubida, new RegExp(diz));
    await modulo.subirOutro(p.id, PECA, "/v/outro.mp4", "final");
    assert.deepEqual(subidos(), [], "«Subir outro ficheiro» também recusa");
  }
});

test("se a gravação na peça falhar, repete-se só a gravação", async () => {
  const p = await exportado("/c/capa-v1.png");
  respostas.hub_subir_versao = () => ({ numero: 2, video: ficheiro, avisos: [], erro_ao_gravar: "a rede caiu" });
  await modulo.subirEntrega(p, PECA);
  assert.deepEqual(subidos(), ["final"], "a capa espera pelo vídeo gravado");
  assert.match(modulo.estadoDaEntrega(p.id).erroSubida, /não ficou gravado na peça/);
  await modulo.subirEntrega(p, PECA);
  assert.deepEqual(subidos(), ["final", "capa"], "o vídeo não voltou a subir");
  assert.deepEqual(pedidos.find((x) => x.comando === "hub_gravar_video")?.a, { pecaId: PECA, ficheiro });
  const s = modulo.ultimaExportacao(p.id).subida;
  assert.ok(s.e_a_arte && !s.por_gravar);
});

test("o que subiu vale só para a peça onde subiu", async () => {
  const p = await exportado("/c/capa-v1.png");
  await modulo.subirEntrega(p, PECA);
  await modulo.subirEntrega(p, PECA);
  assert.deepEqual(subidos(), ["final", "capa"], "na mesma peça não se repete");
  await modulo.subirEntrega(p, OUTRA);
  assert.deepEqual(subidos(), ["final", "capa", "final", "capa"], "noutra peça sobe tudo");
  assert.equal(pedidos.filter((x) => x.comando === "hub_subir_para_a_peca").at(-1)?.a.pecaId, OUTRA);
});

test("o projecto não sobe solto para a pasta da peça", async () => {
  const p = await exportado();
  await modulo.subirEntrega(p, PECA);
  assert.deepEqual(subidos(), ["final"]);
});

test("o vídeo fica desactualizado se mudar uma legenda ou o Motion", () => {
  const p = projecto();
  const antes = modulo.assinatura(p);
  assert.equal(modulo.assinatura(structuredClone(p)), antes);
  assert.notEqual(modulo.assinatura({ ...p, legendas: { ...p.legendas, textos: [{ texto: "x" }] } }), antes);
  assert.notEqual(modulo.assinatura({ ...p, motion: { fecho: { ligado: true } } }), antes);
});

// O último: os ganchos lêem-se uma vez por arranque, por isso o módulo carrega-se outra vez.
test("com os ganchos de teste ligados nada escreve no Hub", async () => {
  emTeste = true;
  const m: any = await import(`${pathToFileURL(join(pasta, "entrega.mjs")).href}?teste`);
  const p = projecto("/c/capa-v1.png");
  await m.exportar(p);
  await m.subirEntrega(p, PECA);
  await m.subirOutro(p.id, PECA, "/v/x.mp4", "final");
  await assert.rejects(m.entregarParaAprovar(PECA), /não escrevem no Hub/);
  assert.deepEqual(pedidos.filter((x) => x.comando.startsWith("hub_") && x.comando !== "hub_guardar_exportacao"), []);
});

test("uma subida grande que cai fica a meio e continua; cancelada, esquece-se", async () => {
  const p = await exportado();
  // O lado Rust avisa do progresso e a seguir falha.
  const cai = (erro: string) => (a: any) => {
    avisar({ payload: { subida_id: a.subidaId, enviados: 40, total: 100, segundos_restantes: 720 } });
    const e = modulo.estadoDaEntrega(p.id);
    assert.deepEqual([e.subidaFraccao, e.subidaFalta, e.subidaId], [0.4, "faltam cerca de 12 min", a.subidaId]);
    if (erro === "Subida cancelada.") modulo.cancelarSubida(p.id);
    throw erro;
  };
  respostas.hub_subir_versao = cai("A subida parou a meio. Tenta outra vez: continua de onde ficou.");
  await modulo.subirEntrega(p, PECA);
  assert.equal(modulo.ultimaExportacao(p.id).a_meio, PECA);
  assert.match(modulo.estadoDaEntrega(p.id).erroSubida, /continua de onde ficou/);

  respostas.hub_subir_versao = cai("Subida cancelada.");
  await modulo.subirEntrega(p, PECA);
  assert.equal(quantos("hub_subida_cancelar"), 1);
  const e = modulo.estadoDaEntrega(p.id);
  assert.deepEqual([e.erroSubida, e.ultima.a_meio, e.subidaId, e.aCancelar], [null, null, null, false]);
  assert.match(e.notaSubida, /continua neste computador/);
});
