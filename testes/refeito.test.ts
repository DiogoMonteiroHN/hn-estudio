import assert from "node:assert/strict";
import { test } from "node:test";
import { oQueSeRefez } from "../src/ecras/entregar/refeito.ts";

test("diz o que se refez, e cala-se quando foi quase tudo", () => {
  assert.match(oQueSeRefez({ partes: 7, refeitas: 0 })!, /já estava feito/);
  assert.match(oQueSeRefez({ partes: 7, refeitas: 2 })!, /Só refez o que mudou/);
  assert.equal(oQueSeRefez({ partes: 7, refeitas: 6 }), null);
  assert.equal(oQueSeRefez({ partes: 7, refeitas: 7 }), null);
  assert.equal(oQueSeRefez({}), null, "uma exportação de antes disto existir");
});
