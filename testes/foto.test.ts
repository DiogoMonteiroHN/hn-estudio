// O módulo Foto: as contas (medidas, geometria, curvas, passos), o guardar sozinho e a entrega. O motor e o Hub são de faz de
// conta: nada sai daqui. O motor verdadeiro tem os testes dele em motor-foto/src/testes.rs.
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const raiz = fileURLToPath(new URL("..", import.meta.url));
const pasta = mkdtempSync(join(tmpdir(), "hn-foto-"));
const PECA = { id: "11111111-1111-4111-8111-111111111111", titulo: "Story inventado", marca: null, destinos: ["stories"] };

let f: any;
let pedidos: { comando: string; a: any }[] = [];
let respostas: Record<string, (a: any) => unknown> = {};
let doc: any;
let emTeste = false;
let endereco = "";
let aberturas = 0;
const pausa = (ms = 5) => new Promise((r) => setTimeout(r, ms));

const quantos = (comando: string) => pedidos.filter((p) => p.comando === comando).length;
const doMotor = (qual: string) => pedidos.filter((p) => p.comando === "foto_pedir" && p.a.pedido.pedido === qual).map((p) => p.a.pedido);
const camada = (id: number, m: any = {}) => ({ id, nome: `C${id}`, tipo: "pixeis", mascara: null, limites: [0, 0, 10, 10], ...m });

before(async () => {
  const saida = join(pasta, "foto.mjs");
  await build({
    stdin: {
      resolveDir: join(raiz, "src/ecras/foto"),
      contents: ["medidas", "geometria", "ajustes", "efeitos", "accoes", "janelas", "passos", "catalogo", "caminhos", "mensagens", "entregar", "trabalho", "Curvas", "Camadas"].map((m) => `export * from "./${m}";`).join("\n") + '\nexport * as mesa from "./mesa";\nexport { traduzir } from "../../lingua/lingua";',
    },
    bundle: true, format: "esm", platform: "node", outfile: saida, logLevel: "error", jsx: "automatic",
    define: { "import.meta.env": "{}" }, loader: { ".css": "empty", ".svg": "dataurl", ".png": "dataurl", ".woff2": "dataurl" },
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  });
  const guardado: Record<string, string> = {};
  (globalThis as any).localStorage = { getItem: (k: string) => guardado[k] ?? null, setItem: (k: string, v: string) => void (guardado[k] = v) };
  (globalThis as any).window = globalThis;
  (globalThis as any).__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  (globalThis as any).__TAURI_INTERNALS__ = {
    transformCallback: () => 1,
    unregisterCallback() {},
    async invoke(comando: string, a: any) {
      pedidos.push({ comando, a });
      if (comando === "teste_ganchos") return { importar: null, exportar: null, musica: null, foto: emTeste ? "/x" : null };
      if (respostas[comando]) return respostas[comando](a);
      if (comando === "foto_pedir") {
        const p = a.pedido;
        if (p.pedido === "novo") doc = { ...doc, largura: p.largura, altura: p.altura, revisao: 0, abertura: `d${++aberturas}` };
        if (p.pedido === "abrir") doc = { ...doc, revisao: 0, abertura: `d${++aberturas}` };
        if (p.pedido === "fazer") doc = { ...doc, revisao: doc.revisao + 1 };
        if (p.pedido === "exportar") return { caminho: p.caminho, bytes: 1, largura: p.largura, altura: p.altura, avisos: [] };
        return { estado: doc, dano: null, resultado: { avisos: [] } };
      }
      if (comando === "foto_criar") return { caminho: `/t/${a.titulo}.hnfoto`, mexido_ms: 1, dados: a.dados };
      if (comando === "foto_guardar") return { revisao: doc.revisao };
      if (comando === "foto_trabalhos") return [];
      if (comando === "foto_para_entregar") return `/t/Entregues/${a.titulo}.${a.extensao}`;
      return null;
    },
  };
  endereco = pathToFileURL(saida).href;
  f = await import(endereco);
});
after(() => rmSync(pasta, { recursive: true, force: true }));

const ficheiro = { fileId: "f1", fileName: "v.jpg", fileUrl: null, mimeType: "image/jpeg", size: 1 };
const subida = (m: any = {}) => ({ ficheiro, pasta: {}, passou_a_arte_da_peca: true, erro_ao_gravar: null, ...m });
let titulo = 0;
beforeEach(() => {
  pedidos = [];
  emTeste = false;
  doc = { largura: 1080, altura: 1920, modo: "rgb", bits: 8, activa: 1, seleccionadas: [1], seleccao: null, alvoMascara: false, camadas: [camada(1)], podeDesfazer: false, podeRefazer: false, ppp: 72, revisao: 0, abertura: `d${++aberturas}` };
  respostas = {
    hub_estado_da_peca: () => ({ peca_id: PECA.id, estado: "em_edicao" }),
    hub_subir_para_a_peca: () => subida(),
    hub_gravar_video: () => true,
    hub_entregar: () => ({ peca_id: PECA.id, estado: "para_aprovar" }),
  };
});
/** Um trabalho aberto, sempre novo: o módulo lembra-se do que ficou por gravar por peça. */
async function aberto(peca: any = { ...PECA, id: `p${++titulo}` }) {
  assert.ok(await f.comecar({ largura: 1080, altura: 1920, titulo: `T${titulo}`, peca }));
  await f.fazer({ id: "x" });
  await f.emDia();
  pedidos = [];
}

test("a peça começa na medida do destino: story em 9:16, imagem do Instagram em 4:5", () => {
  const m = (d: string[]) => [f.medidaDaPeca(d).largura, f.medidaDaPeca(d).altura];
  assert.deepEqual(m(["stories"]), [1080, 1920]);
  assert.deepEqual(m(["post"]), [1080, 1350]);
  assert.deepEqual(m(["tiktok"]), [1080, 1920]);
  assert.deepEqual(m([]), [1080, 1350]);
});

test("uma imagem para o site, email ou YouTube não tem forma obrigatória: entrega-se na dela", () => {
  const d = (tipo_codigo: string | null, destino: string | null, ...redes: string[]) => f.destinosDaImagem({ tipo_codigo, destino, redes });
  assert.deepEqual(d("stories", "redes_sociais"), ["stories"]);
  assert.deepEqual(d("post", "redes_sociais", "instagram", "facebook"), ["post"]);
  assert.deepEqual(d(null, "redes_sociais"), []);
  for (const livre of [d("banner", "website"), d(null, "email_marketing"), d(null, "redes_sociais", "youtube")]) {
    assert.deepEqual(f.medidaDaEntrega(1920, 1080, livre), { largura: 1920, altura: 1080 });
    assert.deepEqual(f.medidaDaEntrega(1234, 567, livre), { largura: 1234, altura: 567 });
  }
  assert.equal(f.medidaDaEntrega(1920, 1080, d("post", "redes_sociais", "instagram", "youtube")), null);
});

test("só se entrega na forma do destino, e sempre na medida dele", () => {
  assert.deepEqual(f.medidaDaEntrega(2160, 3840, ["stories"]), { largura: 1080, altura: 1920 });
  assert.equal(f.medidaDaEntrega(1080, 1350, ["stories"]), null);
  assert.deepEqual(f.medidaDaEntrega(3000, 3000, ["reels"]), { largura: 1080, altura: 1080 }, "um post também pode ser quadrado");
  assert.equal(f.medidaDaEntrega(1920, 1080, ["reels"]), null);
});

test("esticar segura o canto oposto e mantém a forma, a não ser que se peça livre", () => {
  const caixa = [100, 100, 200, 100];
  const m = f.esticar(caixa, "bd", [500, 300], false);
  assert.deepEqual(f.aplicar(m, [100, 100]), [100, 100]);
  assert.equal(m[0], m[3]);
  assert.deepEqual(f.aplicar(f.esticar(caixa, "bd", [500, 150], true), [300, 200]), [500, 150]);
  assert.ok(f.esticar(caixa, "bd", [-900, -900], false)[0] > 0, "nunca vira do avesso");
});

test("rodar deixa o centro parado e, com a tecla, anda de 15 em 15 graus", () => {
  const m = f.rodar([0, 0, 100, 100], [100, 50], [95, 90], true);
  assert.deepEqual(f.aplicar(m, [50, 50]).map(Math.round), [50, 50]);
  const graus = (Math.atan2(m[1], m[0]) * 180) / Math.PI;
  assert.ok(Math.abs(graus / 15 - Math.round(graus / 15)) < 1e-9 && graus > 0);
});

test("mover prende ao centro só quando está perto", () => {
  const alvos = f.alvosDe(1000, 1000, {});
  assert.deepEqual(f.mover([0, 0, 100, 100], 447, 30, alvos, 6), { dx: 450, dy: 30, x: [500], y: [] });
  assert.equal(f.mover([0, 0, 100, 100], 430, 30, alvos, 6).dx, 430);
  assert.deepEqual(f.mover([0, 0, 100, 100], 296, 30, f.alvosDe(1000, 1000, { guias: { v: [300], h: [] } }), 6).x, [300], "às guias também");
});

test("o recorte guarda a proporção e o canto oposto, direito ou rodado", () => {
  const oposto: Record<string, string> = { ce: "bd", cd: "be", be: "cd", bd: "ce" };
  for (const angulo of [0, 20]) {
    const antes = { caixa: [100, 100, 400, 500], angulo };
    const meio = (c: number[]) => [c[0] + c[2] / 2, c[1] + c[3] / 2];
    const no = (r: any, k: string) => f.girar(f.cantos(r.caixa)[k], meio(r.caixa), r.angulo);
    for (const pega of ["ce", "cd", "be", "bd"]) {
      const r = f.novoRecorte(antes, pega, no(antes, pega), f.girar([pega.endsWith("e") ? 50 : 700, pega.startsWith("c") ? 20 : 800], [300, 350], angulo), 0.8);
      assert.ok(Math.abs(r.caixa[2] / r.caixa[3] - 0.8) < 0.01, `${pega}: ${r.caixa}`);
      const [x, y] = [no(antes, oposto[pega]), no(r, oposto[pega])];
      assert.ok(Math.hypot(x[0] - y[0], x[1] - y[1]) < 2, `${pega} a ${angulo}°: ${x} passou a ${y}`);
    }
  }
  assert.deepEqual(f.novoRecorte({ caixa: [100, 100, 400, 500], angulo: 0 }, "dentro", [0, 0], [-30, 40], null).caixa, [70, 140, 400, 500]);
  assert.deepEqual(f.molduraDoRecorte(1600, 1200, 4 / 5), [320, 0, 960, 1200]);
});

test("os quadrados da tela tapam o que mudou, sem sair da imagem", () => {
  assert.deepEqual(f.quadrados([500, 0, 520, 10], 1, 1080, 1920), [[0, 0], [1, 0]]);
  assert.deepEqual(f.quadrados([-50, -50, 0, 0], 1, 1080, 1920), []);
  assert.equal(f.quadrados([0, 0, 1080, 1920], 2, 1080, 1920).length, 4);
});

test("uma camada dentro de um grupo escolhido não se mexe duas vezes", () => {
  const arvore = [camada(1, { tipo: "grupo", filhas: [camada(2), camada(3)] }), camada(4)];
  assert.deepEqual(f.raizes(arvore, [1, 2, 4]).map((c: any) => c.id), [1, 4]);
  assert.deepEqual(f.raizes(arvore, [3]).map((c: any) => c.id), [3]);
  assert.equal(f.vizinha(arvore, 3, -1).id, 2);
  assert.equal(f.vizinha(arvore, 2, -1), null, "não salta para fora do grupo");
});

test("os pontos de uma curva não se cruzam nem se amontoam", () => {
  const c = [[0, 0], [100, 100], [255, 255]];
  assert.deepEqual(f.mexerPonto(c, 1, 900, -40)[1], [253, 0]);
  assert.deepEqual(f.mexerPonto(c, 0, -10, 20)[0], [0, 20]);
  assert.equal(f.porPonto(c, 101, 50), null);
  assert.deepEqual(f.porPonto(c, 50, 60), { curva: [[0, 0], [50, 60], [100, 100], [255, 255]], i: 1 });
});

/** O que a mesa junta para cada gesto, com as opções de origem da ferramenta. */
const ctx = (ferramenta: string, d: any, activa: any, m: any = {}) => ({ doc: { mascaraRapida: false, ...d }, activa, v: { ...f.deBase(ferramenta), ...m.v }, frente: "#E60F7D", fundo: "#FFFFFF", dinamica: {}, alt: false, zoom: 1, angulo: 0, clonagem: { origem: [5, 5] }, ...m.c });

test("pintar por cima de um texto abre uma camada; na máscara o pincel mostra e a borracha esconde", () => {
  const passos = (ferramenta: string, d: any, c: any) => f.passosDoTraco(ferramenta, [[1, 1]], ctx(ferramenta, d, c));
  assert.deepEqual(passos("pincel", doc, camada(1)).map((p: any) => p.id), ["paint.stroke"]);
  assert.deepEqual(passos("pincel", doc, camada(1, { tipo: "texto" })).map((p: any) => p.id), ["layer.new.layer", "paint.stroke"]);
  const naMascara = { ...doc, alvoMascara: true };
  const mostra = passos("pincel", naMascara, camada(1, { tipo: "ajuste", mascara: true }))[0].params;
  const esconde = passos("borracha", naMascara, camada(1, { tipo: "ajuste", mascara: true }))[0].params;
  assert.deepEqual([mostra.target, mostra.color, esconde.target, esconde.color], ["mask", "#ffffff", "mask", "#000000"]);
  assert.equal(passos("clonar", doc, camada(1, { tipo: "texto" }))[1].params.sampleLayer, "currentAndBelow", "numa camada nova copia-se do que está por baixo");
  // O segundo traço já está na camada de retoque, que não tem nada para copiar.
  const comRetoque = { ...doc, camadas: [camada(2, { nome: "Retoque" }), camada(1, { tipo: "objecto" })] };
  assert.equal(passos("corrigir", comRetoque, camada(2))[0].params.sampleAllLayers, true);
  assert.equal(passos("corrigir", doc, camada(1))[0].params.sampleAllLayers, false, "na fotografia, que é o fundo, só ela");
});

test("os erros e os avisos do motor saem em frases nossas, e juntam-se por problema", () => {
  const t = (k: any, v: any) => f.traduzir("pt", k, v);
  assert.doesNotMatch(f.fraseDoErro(t, { codigo: "ficheiro_estragado", detalhe: "invalid signature" }), /signature/);
  assert.match(f.fraseDoErro(t, { codigo: "nunca_visto", detalhe: "boom" }), /boom/);
  const falta = (c: string) => ({ codigo: "fonte_em_falta", fonte: "Arial", camada: c, detalhe: "" });
  const frases = f.frasesDosAvisos(t, ["a", "b", "c", "d", "e", "f"].map(falta));
  assert.equal(frases.length, 1);
  assert.match(frases[0], /Arial/);
  assert.match(frases[0], /\+2/);
});

test("guarda o que ficou por guardar antes de abrir outra coisa, e se não conseguir não larga o que está aberto", async () => {
  await aberto();
  await f.fazer({ id: "y" });
  assert.ok(await f.comecar({ largura: 10, altura: 10, titulo: "outro" }));
  const ordem = pedidos.map((p) => (p.comando === "foto_pedir" ? p.a.pedido.pedido : p.comando));
  assert.ok(ordem.indexOf("foto_guardar") >= 0 && ordem.indexOf("foto_guardar") < ordem.indexOf("novo"), ordem.join());
  await f.fazer({ id: "z" });
  const antes = f.fotoAgora().caminho;
  respostas.foto_guardar = () => Promise.reject({ codigo: "disco_cheio", detalhe: "" });
  assert.equal(await f.comecar({ largura: 10, altura: 10, titulo: "mais outro" }), false);
  assert.equal(f.fotoAgora().fase, "aberto");
  assert.equal(f.fotoAgora().caminho, antes);
  delete respostas.foto_guardar;
  await f.emDia();
});

test("arrastar um botão faz sempre a última prévia, sem uma por cada movimento", async () => {
  await aberto();
  await Promise.all([1, 2, 3, 4, 5].map((n) => f.previa("luz#1", [{ id: "luz", params: { n } }])));
  const feitos = doMotor("fazer").map((p) => p.passos[0].params.n);
  assert.equal(feitos.at(-1), 5);
  assert.ok(feitos.length < 5, feitos.join());
  await f.emDia();
});

test("uma prévia por fazer não se perde quando começa outro gesto", async () => {
  await aberto();
  await Promise.all([f.previa("a", [{ id: "0" }]), f.previa("texto#1", [{ id: "20" }]), f.previa("texto#1", [{ id: "20%" }]), f.previa("opacidade#2", [{ id: "50" }])]);
  assert.deepEqual(doMotor("fazer").map((p) => p.passos[0].id), ["0", "20%", "50"]);
  await f.emDia();
});

test("os gestos e as prévias fazem-se pela ordem em que se pediram", async () => {
  await aberto();
  const a = f.previa("luz#1", [{ id: "A" }]);
  const z = f.desfazer();
  await Promise.all([a, z, f.previa("cor#2", [{ id: "B1" }]), f.previa("cor#2", [{ id: "B2" }])]);
  await f.emDia();
  const ordem = pedidos.filter((p) => p.comando === "foto_pedir").map((p) => p.a.pedido.passos?.[0].id ?? p.a.pedido.pedido);
  assert.deepEqual(ordem, ["A", "desfazer", "B2"]);
});

test("trocar de JPG para PNG depois de falhar a meio sobe o PNG", async () => {
  await aberto();
  respostas.hub_subir_para_a_peca = () => subida({ erro_ao_gravar: "a rede caiu" });
  await f.entregarFoto("jpg");
  respostas.hub_subir_para_a_peca = () => subida();
  await f.entregarFoto("png");
  assert.deepEqual([quantos("hub_subir_para_a_peca"), quantos("hub_gravar_video"), quantos("hub_entregar")], [2, 0, 1]);
});

test("um gesto ainda a meio acaba e grava-se antes de se abrir outra coisa", async () => {
  await aberto();
  respostas.foto_pedir = async ({ pedido: p }) => {
    if (p.pedido === "fazer") await pausa(30);
    doc = { ...doc, revisao: p.pedido === "novo" ? 0 : doc.revisao + (p.pedido === "fazer" ? 1 : 0) };
    return { estado: doc, dano: null, resultado: null };
  };
  void f.fazer({ id: "demorado" });
  assert.ok(await f.comecar({ largura: 10, altura: 10, titulo: "outro" }));
  const ordem = pedidos.map((p) => (p.comando === "foto_pedir" ? p.a.pedido.pedido : p.comando)).filter((x) => ["fazer", "foto_guardar", "novo"].includes(x));
  assert.deepEqual(ordem, ["fazer", "foto_guardar", "novo"]);
});

test("duas aberturas seguidas não se misturam: a segunda não entra", async () => {
  await aberto();
  await f.fazer({ id: "y" });
  const [a, b] = await Promise.all([f.comecar({ largura: 1080, altura: 1920, titulo: "A" }), f.comecar({ largura: 1080, altura: 1350, titulo: "B" })]);
  assert.deepEqual([a, b, f.fotoAgora().caminho, f.fotoAgora().doc.altura], [true, false, "/t/A.hnfoto", 1920]);
});

test("se o novo se leu e não se conseguiu criar, volta-se a abrir o de antes, do disco", async () => {
  await aberto();
  await f.fazer({ id: "y" });
  const antes = f.fotoAgora().caminho;
  respostas.foto_criar = () => Promise.reject({ codigo: "disco_cheio", detalhe: "" });
  assert.equal(await f.comecar({ largura: 10, altura: 10, titulo: "falhado" }), false);
  assert.equal(doMotor("abrir").at(-1).caminho, antes, "o motor já tinha o outro documento, com a mesma revisão");
  const agora = f.fotoAgora();
  assert.deepEqual([agora.fase, agora.caminho, agora.guardado, agora.doc.abertura, agora.erro.codigo], ["aberto", antes, "guardado", doc.abertura, "disco_cheio"]);
  delete respostas.foto_criar;
  assert.ok(await f.comecar({ largura: 10, altura: 10, titulo: "agora sim" }), "e continua a poder abrir-se outra coisa");
});

test("o texto novo tem o mesmo tamanho na imagem seja qual for a resolução do ficheiro", () => {
  const pixeis = (ppp: number) => (f.passosDoTexto("texto", { ponto: [0, 0] }, ctx("texto", { ...doc, ppp }, null))[0].params.size * ppp) / 72;
  assert.equal(Math.round(pixeis(300)), Math.round(pixeis(72)));
});

test("cada tecla vai à ferramenta certa, e com Shift passa à seguinte do grupo", () => {
  assert.equal(f.pelaTecla("b", false, "mover", {}), "pincel");
  assert.equal(f.pelaTecla("b", false, "mover", { pincel: "lapis" }), "lapis", "volta-se à última do grupo");
  assert.notEqual(f.pelaTecla("m", true, "sel_rect", {}), "sel_rect");
  assert.equal(f.pelaTecla("ç", false, "mover", {}), null);
  const f0 = f.BARRA.filter(Boolean).flatMap((g: string) => f.doGrupo(g));
  assert.deepEqual([...f0].sort(), Object.keys(f.CATALOGO).sort(), "todas as ferramentas estão na barra, uma vez");
});

test("voltar a abrir a peça que já está aberta traz o destino que ela tem agora no Hub", async () => {
  await aberto();
  assert.ok(await f.abrirPeca({ ...PECA, destinos: ["post"] }));
  assert.deepEqual(f.fotoAgora().dados.peca.destinos, ["post"]);
});

test("sem conseguir ler os trabalhos não se começa outro em branco para a mesma peça", async () => {
  respostas.foto_trabalhos = () => Promise.reject({ codigo: "sem_permissao", detalhe: "" });
  assert.equal(await f.abrirPeca({ ...PECA, id: "nova" }), false);
  assert.equal(quantos("foto_criar"), 0);
  assert.equal(f.fotoAgora().erro.codigo, "sem_permissao");
});

test("se reabrir depois de o motor cair falhar uma vez, continua a poder tentar-se", async () => {
  await aberto();
  const { caminho } = f.fotoAgora();
  f.telaFalhou({ codigo: "motor_parou", detalhe: "" });
  assert.equal(f.fotoAgora().fase, "caiu", "cair a desenhar também se diz");
  respostas.foto_pedir = () => Promise.reject({ codigo: "sem_permissao", detalhe: "" });
  assert.equal(await f.reabrir(), false);
  assert.deepEqual([f.fotoAgora().fase, f.fotoAgora().caminho], ["caiu", caminho]);
  delete respostas.foto_pedir;
  assert.ok(await f.reabrir());
});

test("a exportação da entrega diz que imagem é, e se entretanto mudou não sobe nada", async () => {
  await aberto();
  const { abertura, revisao } = f.fotoAgora().doc;
  await f.entregarFoto("jpg");
  assert.deepEqual([doMotor("exportar")[0].abertura, doMotor("exportar")[0].revisao], [abertura, revisao]);
  await aberto();
  respostas.foto_pedir = () => Promise.reject({ codigo: "mudou_entretanto", detalhe: "" });
  await f.entregarFoto("jpg");
  assert.equal(quantos("hub_subir_para_a_peca") + quantos("hub_entregar"), 0);
  f.calarEntrega();
});

test("reabrir o trabalho e chegar à mesma revisão não é a mesma imagem: sobe outra vez", async () => {
  await aberto();
  respostas.hub_entregar = () => Promise.reject(new Error("rede"));
  await f.entregarFoto("jpg");
  const { caminho, dados, doc: d } = f.fotoAgora();
  assert.equal(dados.entrega.paraAprovar, false);
  delete respostas.hub_entregar;
  assert.ok(await f.comecar({ largura: 10, altura: 10, titulo: "pelo meio" }));
  assert.ok(await f.abrirTrabalho({ caminho, dados, mexido_ms: 1 }));
  doc = { ...doc, largura: 1080, altura: 1920 };
  await f.fazer({ id: "preço novo" });
  assert.equal(f.fotoAgora().doc.revisao, d.revisao);
  await f.emDia();
  pedidos = [];
  await f.entregarFoto("jpg");
  assert.equal(quantos("hub_subir_para_a_peca"), 1);
});

test("entregar exporta na medida, sobe uma vez e pede a aprovação", async () => {
  await aberto();
  await f.entregarFoto("jpg");
  const [x] = doMotor("exportar");
  assert.deepEqual([x.largura, x.altura], [1080, 1920]);
  assert.equal(pedidos.find((p) => p.comando === "hub_subir_para_a_peca")?.a.tipo, "final");
  assert.equal(quantos("hub_entregar"), 1);
  assert.equal(f.fotoAgora().dados.entrega.paraAprovar, true);
});

test("se subiu e não ficou gravado na peça, repete-se só a gravação", async () => {
  await aberto();
  respostas.hub_subir_para_a_peca = () => subida({ erro_ao_gravar: "a rede caiu" });
  await f.entregarFoto("jpg");
  assert.equal(quantos("hub_entregar"), 0);
  await f.entregarFoto("jpg");
  assert.deepEqual([quantos("hub_subir_para_a_peca"), quantos("hub_gravar_video"), quantos("hub_entregar")], [1, 1, 1]);
});

test("se a imagem não passou a arte da peça, não se pede a aprovação do vídeo que lá estava", async () => {
  await aberto();
  respostas.hub_subir_para_a_peca = () => subida({ passou_a_arte_da_peca: false });
  await f.entregarFoto("jpg");
  assert.equal(quantos("hub_entregar"), 0);
});

test("uma peça aprovada, publicada ou cancelada recusa antes de subir", async () => {
  for (const estado of ["aprovado", "publicado", "cancelado", "rejeitado"]) {
    await aberto();
    respostas.hub_estado_da_peca = () => ({ peca_id: PECA.id, estado });
    await f.entregarFoto("jpg");
    assert.equal(quantos("hub_subir_para_a_peca"), 0, estado);
  }
});

test("nos testes automáticos nunca se entrega", async () => {
  emTeste = true;
  const outro = await import(`${endereco}?em-teste`); // os ganchos lêem-se uma vez: aqui, à parte dos outros testes
  assert.ok(await outro.comecar({ largura: 1080, altura: 1920, titulo: "T", peca: PECA }));
  await outro.entregarFoto("jpg");
  assert.equal(outro.fotoAgora().dados.entrega, null);
  assert.equal(quantos("hub_subir_para_a_peca") + quantos("hub_entregar"), 0);
});

test("a lista das licenças é a das dependências de agora", () => {
  const lock = createHash("sha256").update(readFileSync(join(raiz, "motor-foto/Cargo.lock"), "utf8").replace(/\r\n?/g, "\n")).digest("hex");
  assert.ok(readFileSync(join(raiz, "motor-foto/LICENCAS.txt"), "utf8").includes(lock), "o Cargo.lock mudou: correr scripts/licencas-motor.mjs foto");
});

test("o nome de quem fez o motor não aparece no ecrã", () => {
  assert.doesNotMatch(readFileSync(join(raiz, "src/lingua/textos.ts"), "utf8") + readFileSync(join(raiz, "src/lingua/textos-foto.ts"), "utf8"), /artcraft|photocraft/i);
});

test("o motor só aceita o que o ecrã usa, e o ecrã só pede o que ele aceita", async () => {
  const lista = readFileSync(join(raiz, "motor-foto/src/permitidos.rs"), "utf8");
  const da = (nome: string) => [...lista.split(`pub const ${nome}: &[&str] = &[`)[1].split("];")[0].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const aceites = [...da("PERMITIDOS"), ...da("CONSULTAS")];
  const pasta = join(raiz, "src/ecras/foto");
  // Os Modelos também mandam no motor da Foto, e só por este ficheiro.
  const codigo = readdirSync(pasta).filter((x) => /\.tsx?$/.test(x)).map((x) => readFileSync(join(pasta, x), "utf8")).join("\n") + readFileSync(join(raiz, "src/ecras/modelos/mesaDaFoto.ts"), "utf8");
  const menus = [...JSON.stringify(f.MENUS).matchAll(/"id":"([^"]+)"/g)].map((m) => m[1]);
  // O que o código monta aos bocados: cada efeito tem o comando com o nome dele.
  const efeitos = f.EFEITOS.map((e: { id: string }) => `layer.layerStyle.${e.id}`);
  const usado = (id: string) => menus.includes(id) || efeitos.includes(id) || codigo.includes(`"${id}"`);
  assert.deepEqual(aceites.filter((id) => !usado(id)), [], "o motor aceita o que ninguém usa");
  const doEcra = new Set([...JSON.stringify(f.MENUS).matchAll(/"id":"([^"]+)"[^{}]*?"doEcra":true/g)].map((m) => m[1]));
  const pedidosDoCodigo = [...codigo.matchAll(/\bid: "([a-z][A-Za-z]*\.[A-Za-z0-9.]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...new Set([...pedidosDoCodigo, ...efeitos, ...menus.filter((id) => id.includes(".") && !doEcra.has(id))])].filter((id) => !aceites.includes(id)), [], "o ecrã pede o que o motor recusa");
});
