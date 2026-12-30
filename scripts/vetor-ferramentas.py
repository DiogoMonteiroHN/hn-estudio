"""Escreve src/ecras/vetor/ferramentas.gerado.ts: as ferramentas do motor do Vetor, pela ordem da barra dele, com o ícone,
o atalho e o nome nas cinco línguas.

    python3 -I scripts/vetor-ferramentas.py <pasta do motor na revisão de motor-vetor/Cargo.toml> [pasta com mais ícones]

Corre-se quando a revisão do motor muda. O motor traz português do Brasil; os nomes de Portugal estão aqui, e uma
ferramenta nova sem nome pára o guião.
"""
import json, re, sys
from pathlib import Path

raiz = Path(sys.argv[1])
mais = [Path(p) for p in sys.argv[2:]]
aqui = Path(__file__).resolve().parent.parent

PT = dict(l.split("|") for l in """
selection|Selecção
directSelection|Selecção directa
groupSelection|Selecção de grupo
sharedPoints|Pontos partilhados
selectByPath|Seleccionar por caminho
magicWand|Varinha mágica
lasso|Laço
enclosingLasso|Laço envolvente
polygonalLasso|Laço poligonal
pen|Caneta
addAnchor|Juntar ponto de âncora
deleteAnchor|Tirar ponto de âncora
anchorPoint|Ponto de âncora
quickPen|Caneta rápida
smartPen|Caneta inteligente
curvature|Curvatura
type|Texto
areaType|Texto em área
typeOnPath|Texto em caminho
verticalType|Texto vertical
verticalAreaType|Texto vertical em área
verticalTypeOnPath|Texto vertical em caminho
touchType|Retocar letras
lineSegment|Linha
arc|Arco
threePointArc|Arco por três pontos
spiral|Espiral
rectangularGrid|Grelha rectangular
polarGrid|Grelha polar
rectangle|Rectângulo
roundedRectangle|Rectângulo arredondado
ellipse|Elipse
polygon|Polígono
star|Estrela
flare|Brilho de lente
circle|Círculo por pontos
curvatureCircle|Círculo de curvatura
paintbrush|Pincel
blobBrush|Pincel de mancha
shaper|Desenhar formas à mão
pencil|Lápis
smooth|Suavizar
pathEraser|Borracha de caminho
join|Unir
eraser|Borracha
scissors|Tesoura
knife|Faca
trimAtCrossings|Aparar nos cruzamentos
mirrorCut|Espelhar e cortar
lineCut|Corte em linha
rectCut|Corte em rectângulo
rotate|Rodar
reflect|Reflectir
scale|Escalar
shear|Inclinar
reshape|Remodelar
width|Largura do traço
warp|Deformar
twirl|Remoinho
pucker|Encolher
bloat|Inchar
scallop|Recortes em concha
crystallize|Cristalizar
wrinkle|Enrugar
freeTransform|Transformação livre
puppetWarp|Marioneta
shapeBuilder|Construtor de formas
livePaintBucket|Balde de pintura dinâmica
fillArea|Preencher área
livePaintSelection|Selecção de pintura dinâmica
perspectiveGrid|Grelha de perspectiva
perspectiveSelection|Selecção em perspectiva
mesh|Malha
gradient|Gradiente
eyedropper|Conta-gotas
measure|Medir
blend|Mistura
objectsOnPath|Objectos no caminho
dimension|Cota
smartConnector|Ligação entre objectos
symbolSprayer|Pulverizar símbolos
symbolShifter|Deslocar símbolos
symbolScruncher|Juntar símbolos
symbolSizer|Tamanho dos símbolos
symbolSpinner|Rodar símbolos
symbolStainer|Tingir símbolos
symbolScreener|Transparência dos símbolos
symbolStyler|Estilo dos símbolos
columnGraph|Gráfico de colunas
stackedColumnGraph|Gráfico de colunas empilhadas
barGraph|Gráfico de barras
stackedBarGraph|Gráfico de barras empilhadas
lineGraph|Gráfico de linhas
areaGraph|Gráfico de área
scatterGraph|Gráfico de dispersão
pieGraph|Gráfico circular
radarGraph|Gráfico de radar
artboard|Prancheta
slice|Fatia
sliceSelection|Selecção de fatia
hand|Mão
rotateView|Rodar a vista
printTiling|Mosaico de impressão
zoom|Zoom
anchorEraserBrush|Apagar pontos de âncora
cornerTool|Cantos
extendPath|Prolongar caminho
measureInspect|Medir e inspeccionar
parallelOffset|Paralela
parametricShape|Forma paramétrica
sharedEdge|Juntar arestas partilhadas
slideAnchor|Deslizar ponto de âncora
tangentCircle|Círculo tangente
contour|Contornos sucessivos
box3d|Caixa 3D
""".strip().splitlines())

fontes = raiz / "crates/tools/src"
ids = {}
for f in [*fontes.glob("*.rs"), *(fontes / "addons").glob("*.rs")]:
    if m := re.search(r'pub const ID: &str = "(\w+)"', f.read_text()):
        ids[f.stem] = m[1]
UMA = re.compile(r't\((?:"(\w+)"|(?:crate::|addons::)*(\w+)::ID),\s*"([^"]+)",\s*(?:None|Some\("((?:[^"\\]|\\.)+)"\)),\s*"([^"]+)"\)|ToolInfo \{ id: (\w+)::ID, label: "([^"]+)", shortcut: None, icon: "([^"]+)" \}')
def ler(texto):
    v = []
    for a, b, nome, tecla, ic, c, nome2, ic2 in UMA.findall(texto):
        v.append((a or ids[b or c], nome or nome2, tecla.replace("\\\\", "\\") or None, ic or ic2))
    return v
cat = (fontes / "catalog.rs").read_text()
corpo = cat[cat.index("pub const TOOL_GROUPS"):cat.index("/// Every built-in tool")]
grupos = [g for g in (ler(p) for p in re.split(r"(?m)^    &\[", corpo)[1:]) if g]
extra = (fontes / "addons.rs").read_text()
vistos = {t[0] for g in grupos for t in g}
suplementares = [t for t in ler(extra) if t[0] not in vistos]
grupos.append(list(dict.fromkeys(suplementares)))

mapa = dict(re.findall(r'"([\w-]+)" => "([\w-]+)"', (lambda s: s[s.index("pub fn tool_icon(name"):])((raiz / "crates/ui-egui/src/icons.rs").read_text())))
def svg(nome):
    n = mapa.get(nome, nome)
    for pasta in [raiz / "assets/icons", *mais]:
        for v in (n, n.replace("_", "-")):
            if (f := pasta / f"{v}.svg").is_file():
                t = re.sub(r"<!--.*?-->|<\?xml.*?\?>", "", f.read_text(), flags=re.S)
                m = re.search(r"<svg([^>]*)>(.*)</svg>", t, re.S)
                assert not re.search(r"<script|\son\w+=|href", m[2]), f
                caixa = re.search(r'viewBox="([^"]+)"', m[1])[1]
                atr = " ".join(re.findall(r'(?:fill|stroke|stroke-width|stroke-linecap|stroke-linejoin)="[^"]*"', m[1]))
                # Um <style> dentro de um desenho vale para a página inteira; o que ele esconde é só a moldura.
                m2 = re.sub(r'<defs>.*?</defs>|<title>.*?</title>|<rect[^>]*class="cls-1"[^>]*/>', "", m[2], flags=re.S)
                if "fill" not in atr and "stroke" not in atr:
                    atr = 'fill="currentColor"'
                dentro = re.sub(r"\s*\n\s*", "", m2).strip()
                x, y, l, _ = map(float, caixa.split())
                passar = "" if caixa == "0 0 24 24" else f' transform="scale({24 / l:.5g}) translate({-x:g} {-y:g})"'
                return f"<g {atr}{passar}>{dentro}</g>"
    faltam.append(f"{nome} → {n}")
faltam = []

def lingua(l):
    d = {}
    for linha in (raiz / f"crates/ui-egui/src/i18n/{l}.tsv").read_text().splitlines():
        p = linha.split("\t")
        if len(p) == 3 and p[0] == "":
            d[p[1]] = p[2]
    return d
outras = {l: lingua(l) for l in ("fr", "it", "es")}
PREFIXO = re.compile(r"^(Herramienta de |Herramienta |Outil |Strumento )(l'|d')?")
# O que o motor não traz nestas línguas.
A_MAO = {
    ("fr", "parallelOffset"): "Décalage parallèle", ("it", "parallelOffset"): "Offset parallelo", ("es", "parallelOffset"): "Desplazamiento paralelo",
    ("fr", "selectByPath"): "Sélection par tracé", ("it", "selectByPath"): "Selezione con tracciato", ("es", "selectByPath"): "Selección por trazado",
    ("fr", "sharedPoints"): "Points partagés", ("it", "sharedPoints"): "Punti condivisi", ("es", "sharedPoints"): "Puntos compartidos",
    ("fr", "smartConnector"): "Connecteur entre objets", ("it", "smartConnector"): "Connettore tra oggetti", ("es", "smartConnector"): "Conector entre objetos",
}
em_falta = set()
def nomes(id, en):
    if id not in PT: sys.exit(f"falta o nome português de {id} ({en})")
    v = {"pt": PT[id], "en": re.sub(r" Tool$", "", en)}
    for l, d in outras.items():
        n = PREFIXO.sub("", d.get(en) or A_MAO.get((l, id)) or "")
        if not n: em_falta.add(f"{l} {id} ({en})")
        v[l] = n[:1].upper() + n[1:]
    return v

# Os outros textos do Vetor: scripts/vetor/textos.txt.
textos = {}
for l in (aqui / "scripts/vetor/textos.txt").read_text().splitlines():
    if not l or l[0] == "#": continue
    k, pt, en, *mais_linguas = l.split("|")
    v = mais_linguas or [next((d[c] for c in (en, en + "…", en.rstrip("…")) if d.get(c)), "") for d in outras.values()]
    v = [x if en.endswith("…") else x.rstrip("…. ") for x in v]
    if len(v) != 3 or not all(v): em_falta.add(f"{k} ({en}): {v}")
    if k in textos: sys.exit(f"{k} está duas vezes")
    textos[k] = [pt, en, *v]
saida = [[{"id": i, "atalho": k, "nome": nomes(i, n), "icone": svg(ic)} for i, n, k, ic in g] for g in grupos]
if em_falta: sys.exit("traduções em falta: " + "\n".join(sorted(em_falta)))
if faltam: sys.exit("ícones em falta: " + ", ".join(faltam))
rev = re.search(r'vectorcraft-tools.*rev = "(\w+)"', (aqui / "motor-vetor/Cargo.toml").read_text())[1]
linhas = ["// Gerado por scripts/vetor-ferramentas.py. Não se mexe à mão.", f"// Motor na revisão {rev}. Ícones MIT/Apache-2.0 e Lucide (ISC): ver motor-vetor/LICENCAS.txt.",
  'import type { Lingua } from "../../lingua/lingua";', "", "export interface FerramentaDoMotor { id: string; atalho: string | null; nome: Record<Lingua, string>; icone: string }", "",
  "export const GRUPOS: FerramentaDoMotor[][] = ["]
for g in saida:
    linhas += ["  ["] + [f"    {json.dumps(t, ensure_ascii=False)}," for t in g] + ["  ],"]
(aqui / "src/ecras/vetor/ferramentas.gerado.ts").write_text("\n".join(linhas + ["];", ""]))
(aqui / "src/lingua/vetor.gerado.ts").write_text("\n".join([
    "// Gerado por scripts/vetor-ferramentas.py a partir de scripts/vetor/textos.txt. Não se mexe à mão.",
    "// Pela ordem: português, inglês, francês, italiano, espanhol.",
    "export const VETOR = {", *(f'  "vt.{k}": {json.dumps(v, ensure_ascii=False)},' for k, v in textos.items()),
    "} as const satisfies Record<string, readonly [string, string, string, string, string]>;", ""]))
print(len(textos), "textos,", len(saida), "grupos,", sum(map(len, saida)), "ferramentas")
