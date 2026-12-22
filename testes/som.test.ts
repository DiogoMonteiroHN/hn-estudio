// Ritmo · a curva do equalizador que se vê é a que o ffmpeg faz. Os valores medidos vêm de
// `ffmpeg -af lowshelf…,volumedetect` com tons puros (22/12/2026, ffmpeg 6.1 e 9.1).
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { BANDAS, ganhoEm, hzDe, neutra, PISTA_NEUTRA, xDe } from "../src/ecras/ritmo/som.ts";

test("a curva passa pelo ganho de cada banda e fica direita sem ele", () => {
  assert.equal(ganhoEm([0, 0, 0, 0], 1000), 0);
  assert.ok(Math.abs(ganhoEm([0, 6, 0, 0], 350) - 6) < 0.01, "o sino tem o ganho todo no centro");
  assert.ok(Math.abs(ganhoEm([-8, 0, 0, 0], 30) + 8) < 0.5, "a prateleira dos graves segura até ao fundo");
  assert.ok(Math.abs(ganhoEm([-8, 0, 0, 0], 90) + 4) < 0.2, "e na frequência dela vai a meio");
  assert.ok(Math.abs(ganhoEm([0, 0, 0, 5], 18_000) - 5) < 0.5);
  assert.ok(Math.abs(ganhoEm([0, 0, 0, 5], 500)) < 0.1);
  for (const b of BANDAS) assert.ok(Math.abs(hzDe(xDe(b.hz)) - b.hz) < 0.01);
  assert.ok(neutra(PISTA_NEUTRA) && neutra(undefined) && !neutra({ ...PISTA_NEUTRA, eco: 5 }));
});

const ffmpeg = process.env.HN_FFMPEG ?? "ffmpeg";
const ha = spawnSync(ffmpeg, ["-version"]).status === 0;
test("é a curva do ffmpeg", { skip: !ha && "sem ffmpeg nesta máquina" }, () => {
  const eq: [number, number, number, number] = [-7, 4, -5.5, 6];
  const filtros = ["lowshelf", "equalizer", "equalizer", "highshelf"].map((t, i) => `${t}=f=${BANDAS[i].hz}:t=q:w=0.707:g=${eq[i]}`).join(",");
  const nivel = (hz: number, af: string) => {
    const r = spawnSync(ffmpeg, ["-hide_banner", "-nostats", "-f", "lavfi", "-i", `sine=f=${hz}:d=2:r=48000`, "-af", `aformat=sample_fmts=dblp,${af}atrim=start=0.5,volumedetect`, "-f", "null", "-"], { encoding: "utf8" });
    return Number(r.stderr.match(/mean_volume: (-?[\d.]+)/)?.[1]);
  };
  for (const hz of [50, 90, 200, 350, 900, 2500, 6000, 9000, 14_000]) {
    const medido = nivel(hz, `${filtros},`) - nivel(hz, "");
    assert.ok(Math.abs(medido - ganhoEm(eq, hz)) < 0.25, `${hz} Hz: o ffmpeg dá ${medido.toFixed(1)} dB e a curva ${ganhoEm(eq, hz).toFixed(2)}`);
  }
});
