// Frente «olhos»: juntar ao projecto o que a IA viu, o custo e as notas de cada plano.
import assert from "node:assert/strict";
import { test } from "node:test";
import { comPlanos, dolares, notas, passouDoDito, porJuntar } from "../src/ecras/ia/planos.ts";
import type { PlanoVisto, Projecto } from "../src/ecras/corte/projecto.ts";

const plano = (id: string, bruto_id: string, mais: Partial<PlanoVisto> = {}): PlanoVisto => ({
  id, bruto_id, inicio_ms: 0, fim_ms: 4000, descricao: id, etiquetas: [], desfocado: [], foco: null, marcas_de_outros: [],
  papel: "processo", assunto_desfocado: false, duvida: "", ...mais,
});
const projecto = (brutos: string[], planos: PlanoVisto[]) =>
  ({ brutos: brutos.map((id) => ({ id })), ia: { planos, decisoes: [] } }) as unknown as Projecto;
const estado = (bruto_id: string, planos: PlanoVisto[]) => ({ bruto_id, preparado: true, por_ver: 0, custo: 0, gasto: 0, planos });

test("os planos novos trocam os do mesmo bruto e os de brutos tirados saem", () => {
  const p = projecto(["a", "b"], [plano("a1", "a"), plano("b1", "b"), plano("z1", "tirado")]);
  const r = comPlanos(p, [estado("a", [plano("a2", "a"), plano("a3", "a")]), estado("tirado", [plano("z2", "tirado")])]);
  assert.deepEqual(r.ia.planos.map((x) => x.id), ["b1", "a2", "a3"]);
  // Um estado sem planos (por ver) não apaga o que já se sabia.
  assert.deepEqual(comPlanos(p, [estado("a", [])]).ia.planos.map((x) => x.id), ["a1", "b1"]);
});

test("só se junta o que o projecto ainda não tem", () => {
  const p = projecto(["a", "b"], [plano("a1", "a")]);
  const e = [estado("a", [plano("a1", "a")]), estado("b", [plano("b1", "b")])];
  assert.deepEqual(porJuntar(p, e).map((x) => x.bruto_id), ["b"]);
  assert.equal(porJuntar(comPlanos(p, e), e).length, 0);
});

test("dinheiro em português, e só se volta a perguntar quando a diferença conta", () => {
  assert.equal(dolares(1.254), "1,25 dólares");
  assert.equal(dolares(0.004), "menos de 1 cêntimo de dólar");
  assert.equal(passouDoDito(0.4, 0.45), false);
  assert.equal(passouDoDito(0.02, 0.05), false);
  assert.equal(passouDoDito(0.4, 0.7), true);
});

test("as notas dizem o que há a rever em cada plano", () => {
  assert.deepEqual(notas(plano("x", "a")), []);
  const n = notas(plano("x", "a", { assunto_desfocado: true, desfocado: [{ inicio_ms: 0, fim_ms: 1200 }], marcas_de_outros: ["Gelish"], duvida: "Não se vê a cor" }));
  assert.deepEqual(n.map((x) => x.tipo), ["aviso", "aviso", "pergunta", "info"]);
  assert.equal(n[1].texto, "1,2 s desfocados ou tremidos");
  assert.equal(notas(plano("x", "a", { desfocado: [{ inicio_ms: 0, fim_ms: 4000 }] }))[0].texto, "Desfocado ou tremido");
});
