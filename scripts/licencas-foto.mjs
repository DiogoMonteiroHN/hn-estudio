// Escreve motor-foto/LICENCAS.txt: os avisos de tudo o que vai compilado dentro do hn-foto.
//
//   cd motor-foto
//   cargo metadata --format-version 1 --locked --filter-platform x86_64-pc-windows-msvc > /tmp/meta.json
//   node ../scripts/licencas-foto.mjs /tmp/meta.json
//
// Corre-se quando o motor-foto/Cargo.lock muda; testes/foto.test.ts reclama se ficar para trás.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = join(dirname(fileURLToPath(import.meta.url)), "../motor-foto");
const m = JSON.parse(readFileSync(process.argv[2], "utf8"));
const pacotes = new Map(m.packages.map((p) => [p.id, p]));
const nos = new Map(m.resolve.nodes.map((n) => [n.id, n]));

// Só o que entra no programa: as ferramentas de compilar e de testar ficam de fora.
const dentro = new Set();
const fila = [m.resolve.root];
while (fila.length) {
  const id = fila.pop();
  if (dentro.has(id)) continue;
  dentro.add(id);
  for (const d of nos.get(id).deps) if (d.dep_kinds.some((k) => k.kind === null)) fila.push(d.pkg);
}
dentro.delete(m.resolve.root);
const lista = [...dentro].map((id) => pacotes.get(id)).sort((a, b) => a.name.localeCompare(b.name, "en") || a.version.localeCompare(b.version, "en"));

const eAviso = (n) => /^(licen[cs]e|copying|unlicense|notice|copyright)/i.test(n);
const ler = (f) => readFileSync(f, "utf8").replace(/\r\n?/g, "\n").trim();
const avisosDe = (pasta) => readdirSync(pasta).filter(eAviso).map((n) => join(pasta, n)).flatMap((f) => (statSync(f).isDirectory() ? readdirSync(f).map((n) => join(f, n)) : [f])).filter((f) => statSync(f).isFile());

/** texto → quem o traz. Muitos componentes trazem o mesmo texto: escreve-se uma vez. */
const textos = new Map();
const juntar = (quem, f) => {
  const t = ler(f);
  if (t) textos.set(t, [...(textos.get(t) ?? []), quem]);
};
const semTexto = [];
let motor = null;
for (const p of lista) {
  const pasta = dirname(p.manifest_path);
  let ficheiros = avisosDe(pasta);
  // Os que vêm de um repositório com vários componentes trazem a licença na raiz dele.
  if (!ficheiros.length && p.source?.startsWith("git+")) {
    let acima = dirname(pasta);
    while (acima !== dirname(acima) && !(ficheiros = avisosDe(acima)).length) acima = dirname(acima);
  }
  if (p.name === "photocraft-text") motor = join(pasta, "../..");
  if (!ficheiros.length) semTexto.push(p);
  for (const f of ficheiros) juntar(`${p.name} ${p.version}`, f);
}
if (!motor) throw new Error("não encontrei o repositório do motor");
// O que vai dentro do motor e não é código: letras, dicionários, rede de rostos, letras dos PDF.
const hayro = dirname(pacotes.get([...dentro].find((id) => pacotes.get(id).name === "hayro-interpret")).manifest_path);
for (const [quem, f] of [
  ["Inter (letra)", join(motor, "assets/fonts/OFL-Inter.txt")],
  ["JetBrains Mono (letra)", join(motor, "assets/fonts/OFL-JetBrainsMono.txt")],
  ["SCOWL (dicionário inglês)", join(motor, "assets/dict/LICENSE-SCOWL.txt")],
  ["german-pos-dict / Morphy (dicionário alemão, CC BY-SA 4.0)", join(motor, "assets/dict/LICENSE-DE-MORPHY.txt")],
  ["libfacedetection (rede de rostos)", join(motor, "crates/algo/data/LICENSE-libfacedetection.txt")],
  ["Letras Foxit para PDF", join(hayro, "assets/LICENSE_FOXIT")],
  ["Perfil CMYK para PDF", join(hayro, "assets/CGATS_LICENSE.txt")],
]) juntar(quem, f);
for (const f of readdirSync(join(motor, "licenses"), { recursive: true })) if (statSync(join(motor, "licenses", f)).isFile()) juntar(`licenses/${f}`.replaceAll("\\", "/"), join(motor, "licenses", f));

const deOnde = (p) => (p.source?.startsWith("git+") ? p.source.slice(4).replace(/\?[^#]*/, "") : `https://crates.io/crates/${p.name}/${p.version}`);
const mpl = lista.filter((p) => /MPL/.test(p.license ?? ""));
const regua = "=".repeat(78);
const lock = createHash("sha256").update(readFileSync(join(aqui, "Cargo.lock"), "utf8").replace(/\r\n?/g, "\n")).digest("hex");
const saida = [
  "Third-party notices for hn-foto.exe, the image engine of HN Estúdio's Photo module.",
  "Avisos de terceiros do hn-foto.exe, o motor de imagem do módulo Foto do HN Estúdio.",
  "",
  `Cargo.lock sha256: ${lock}`,
  "",
  "Source code of every component: at the address next to its name, in that exact version.",
  "O código-fonte de cada componente está no endereço ao lado do nome, nessa versão exacta.",
  "",
  "MPL-2.0 (used unmodified; the source is at the address / usado sem alterações; o código está no endereço):",
  ...mpl.map((p) => `  ${p.name} ${p.version}  ${deOnde(p)}  (https://mozilla.org/MPL/2.0/)`),
  "",
  regua, `COMPONENTS (${lista.length})`, regua,
  ...lista.map((p) => `${p.name} ${p.version}  [${p.license ?? "ver o texto"}]  ${deOnde(p)}`),
  "",
  ...(semTexto.length ? ["These packages ship no licence file; the licence is the one they declare above. Authors as declared:", ...semTexto.map((p) => `  ${p.name} ${p.version}: ${p.authors.map((a) => a.replace(/ *<[^>]*>/, "")).join(", ") || p.repository || "—"}`), ""] : []),
  ...[...textos].flatMap(([t, quem]) => [regua, [...new Set(quem)].join(", "), regua, t, ""]),
].join("\n");
writeFileSync(join(aqui, "LICENCAS.txt"), saida.replace(/[ \t]+$/gm, "") + "\n");
console.log(lista.length, "componentes,", textos.size, "textos,", semTexto.length, "sem texto,", mpl.length, "MPL,", existsSync(join(aqui, "LICENCAS.txt")) && statSync(join(aqui, "LICENCAS.txt")).size, "bytes");
