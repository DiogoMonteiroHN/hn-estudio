"""Escreve src/ecras/pagina/ferramentas.gerado.ts: as ferramentas da Página que vão no ecrã, com o ícone que o motor traz.

    python3 -I scripts/pagina-ferramentas.py <pasta do motor na revisão de motor-pagina/Cargo.toml>

Corre-se quando a revisão do motor muda. Os ícones são desenhos originais do motor (ASSETS.md dele), com a licença dele.
"""
import json, re, sys
from pathlib import Path

raiz = Path(sys.argv[1])
aqui = Path(__file__).resolve().parent.parent
# Um grupo por parágrafo: id | ícone | atalho | português | inglês | francês | italiano | espanhol. O que fica de fora, e porquê: docs/funcoes.md.
GRUPOS = r"""
selection|tool-selection|V|Selecção|Selection|Sélection|Selezione|Selección

directSelection|tool-direct|A|Selecção directa|Direct Selection|Sélection directe|Selezione diretta|Selección directa

type|tool-type|T|Texto|Type|Texte|Testo|Texto
typeOnPath|tool-type-path|Shift+T|Texto em caminho|Type on a Path|Texte curviligne|Testo su tracciato|Texto en trazado

line|tool-line|\|Linha|Line|Trait|Linea|Línea

pen|tool-pen|P|Caneta|Pen|Plume|Penna|Pluma
addAnchor|tool-pen-add|=|Juntar ponto de âncora|Add Anchor Point|Ajout de point d'ancrage|Aggiungi punto di ancoraggio|Añadir punto de ancla
deleteAnchor|tool-pen-delete|-|Tirar ponto de âncora|Delete Anchor Point|Suppression de point d'ancrage|Elimina punto di ancoraggio|Eliminar punto de ancla
convertDirection|tool-anchor|Shift+C|Converter ponto|Convert Direction Point|Conversion de point|Converti punto di direzione|Convertir punto de dirección

pencil|tool-pencil|N|Lápis|Pencil|Crayon|Matita|Lápiz
smooth|tool-smooth||Suavizar|Smooth|Arrondi|Arrotonda|Suavizar
erase|tool-erase||Borracha|Erase|Gomme|Cancella|Borrar

rectangleFrame|tool-rect-frame|F|Moldura rectangular|Rectangle Frame|Bloc rectangulaire|Cornice rettangolare|Marco rectangular
ellipseFrame|tool-ellipse-frame||Moldura elíptica|Ellipse Frame|Bloc elliptique|Cornice ellittica|Marco elíptico
polygonFrame|tool-polygon-frame||Moldura em polígono|Polygon Frame|Bloc polygonal|Cornice poligonale|Marco poligonal

rectangle|tool-rect|M|Rectângulo|Rectangle|Rectangle|Rettangolo|Rectángulo
ellipse|tool-ellipse|L|Elipse|Ellipse|Ellipse|Ellisse|Elipse
polygon|tool-polygon||Polígono|Polygon|Polygone|Poligono|Polígono

scissors|tool-scissors|C|Tesoura|Scissors|Ciseaux|Forbici|Tijeras

freeTransform|tool-free-transform|E|Transformação livre|Free Transform|Transformation manuelle|Trasformazione libera|Transformación libre
rotate|tool-rotate|R|Rodar|Rotate|Rotation|Ruota|Rotar
scale|tool-scale|S|Escalar|Scale|Mise à l'échelle|Scala|Escala
shear|tool-shear|O|Inclinar|Shear|Cisaillement|Inclina|Distorsión

gradientSwatch|tool-gradient|G|Gradiente|Gradient|Dégradé|Sfumatura|Degradado

eyedropper|tool-eyedropper|I|Conta-gotas|Eyedropper|Pipette|Contagocce|Cuentagotas
measure|tool-measure|K|Medir|Measure|Mesure|Misura|Medición

hand|tool-hand|H|Mão|Hand|Main|Mano|Mano
zoom|tool-zoom|Z|Zoom|Zoom|Zoom|Zoom|Zoom
""".strip()

# Uma ferramenta que o motor deixe de ter pára o guião.
do_motor = set(re.findall(r'"(\w+)"', "".join(f.read_text() for f in (raiz / "crates/tools/src").rglob("*.rs"))))
def icone(nome):
    t = (raiz / f"assets/icons/{nome}.svg").read_text()
    m = re.search(r'<svg[^>]*viewBox="0 0 16 16"[^>]*>(.*)</svg>', t, re.S)
    assert m and not re.search(r"<script|\son\w+=|href|<style", m[1]), nome
    return '<g fill="none" stroke="currentColor" stroke-width="1" stroke-miterlimit="10" transform="scale(1.5)">' + re.sub(r"\s*\n\s*", "", m[1]).strip() + "</g>"

linhas = []
for g in GRUPOS.split("\n\n"):
    linhas.append("  [")
    for l in g.splitlines():
        # O atalho da linha é uma barra ao contrário, por isso conta-se dos lados.
        id, ic, k, *nomes = l.split("|")
        assert id in do_motor and len(nomes) == 5, l
        linhas.append("    " + json.dumps({"id": id, "atalho": k or None, "nome": dict(zip(("pt", "en", "fr", "it", "es"), nomes)), "icone": icone(ic)}, ensure_ascii=False) + ",")
    linhas.append("  ],")
rev = re.search(r'designcraft-tools.*rev = "(\w+)"', (aqui / "motor-pagina/Cargo.toml").read_text())[1]
(aqui / "src/ecras/pagina/ferramentas.gerado.ts").write_text("\n".join([
    "// Gerado por scripts/pagina-ferramentas.py. Não se mexe à mão.", f"// Motor na revisão {rev}. Ícones MIT/Apache-2.0: ver motor-pagina/LICENCAS.txt.",
    'import type { FerramentaDoMotor } from "../vetor/ferramentas.gerado";', "", "export const GRUPOS: FerramentaDoMotor[][] = [", *linhas, "];", ""]))
print(sum(l.startswith("    ") for l in linhas), "ferramentas")
