// No Windows, `Luz.tsx` e `luz.ts` são o mesmo nome para o TypeScript e o instalador não compila; em Linux passa.
// Aconteceu duas vezes a 22/12/2026 (Conferir/conferir, Luz/luz): apanha-se aqui, antes do envio.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";

test("não há dois módulos cujo nome só mude nas maiúsculas", () => {
  const vistos = new Map<string, string>();
  const iguais: string[] = [];
  for (const f of readdirSync(new URL("../src", import.meta.url), { recursive: true }) as string[]) {
    if (!/\.tsx?$/.test(f)) continue;
    const chave = f.replace(/\.tsx?$/, "").toLowerCase();
    const outro = vistos.get(chave);
    if (outro) iguais.push(`${outro} e ${f}`);
    vistos.set(chave, f);
  }
  assert.deepEqual(iguais, []);
});
