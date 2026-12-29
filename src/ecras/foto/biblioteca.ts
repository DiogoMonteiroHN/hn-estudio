// As bibliotecas que vêm com o motor (pincéis, padrões, degradês, formas): lêem-se dele uma vez, e os nomes dizem-se na
// língua do ecrã. Para o motor vai sempre o nome original.
import { useEffect, useState } from "react";
import { linguaAgora } from "../../lingua/lingua";
import { motor } from "./motor";
import type { Degrade } from "./passos";

export interface Livros {
  pinceis: { grupo: string; itens: { nome: string; tamanho: number; dureza: number }[] }[];
  padroes: { grupo: string; itens: { nome: string }[] }[];
  formas: { grupo: string; itens: { nome: string }[] }[];
  degrades: { grupo: string; itens: Degrade[] }[];
}
const NENHUM: Livros = { pinceis: [], padroes: [], formas: [], degrades: [] };
let lidos: Livros | null = null;
let aLer: Promise<Livros> | null = null;

async function ler(): Promise<Livros> {
  const [b, p, f, d] = await Promise.all([
    motor.consultar<{ presets: { name: string; group: string; occurrence: number; size: number; hardness: number }[] }>("brush.presets.list"),
    motor.consultar<{ groups: { name: string; patterns: { name: string }[] }[] }>("pattern.presets.list"),
    motor.consultar<{ groups: { name: string; shapes: { name: string }[] }[] }>("shape.presets.list"),
    motor.consultar<{ groups: { name: string; presets: Degrade[] }[] }>("gradient.presets.list"),
  ]);
  const grupos = [...new Set(b.presets.map((x) => x.group))];
  return {
    pinceis: grupos.map((grupo) => ({ grupo, itens: b.presets.filter((x) => x.group === grupo).map((x) => ({ nome: x.name, tamanho: x.size, dureza: x.hardness })) })),
    padroes: p.groups.map((g) => ({ grupo: g.name, itens: g.patterns.map((x) => ({ nome: x.name })) })),
    formas: f.groups.map((g) => ({ grupo: g.name, itens: g.shapes.map((x) => ({ nome: x.name })) })),
    degrades: d.groups.map((g) => ({ grupo: g.name, itens: g.presets })),
  };
}
export const livrosAgora = () => lidos;
export function useLivros(): Livros {
  const [l, setL] = useState(lidos);
  useEffect(() => {
    if (lidos) return;
    let vivo = true;
    (aLer ??= ler()).then((x) => { lidos = x; if (vivo) setL(x); }, () => { aLer = null; });
    return () => { vivo = false; };
  }, []);
  return l ?? NENHUM;
}
export const degradeDe = (nome: unknown): Degrade | null => (nome ? lidos?.degrades.flatMap((g) => g.itens).find((d) => d.name === nome) : null) ?? null;

/** O desenho de um degradê, para o mostrar. */
export function pintura(d: Degrade, frente: string, fundo: string): string {
  const cor = (c: string) => (c === "foreground" ? frente : c === "background" ? fundo : c);
  const opacidade = (t: number) => {
    const o = d.transparency;
    if (!o.length) return 100;
    const i = o.findIndex((x) => x[0] >= t);
    if (i <= 0) return o[i < 0 ? o.length - 1 : 0][1];
    const [a, b] = [o[i - 1], o[i]];
    return a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0] || 1);
  };
  return `linear-gradient(90deg, ${d.stops.map(([t, c]) => `color-mix(in srgb, ${cor(c)} ${opacidade(t)}%, transparent) ${t * 100}%`).join(", ")})`;
}

/** Os nomes: português, francês, italiano, espanhol. Em inglês fica o do motor. */
const NOMES: Record<string, [string, string, string, string]> = {
  "General Brushes": ["Gerais", "Généraux", "Generali", "Generales"],
  "Dry Media Brushes": ["Secos", "Techniques sèches", "Tecniche asciutte", "Medios secos"],
  "Wet Media Brushes": ["Molhados", "Techniques humides", "Tecniche umide", "Medios húmedos"],
  "Special Effects Brushes": ["Efeitos", "Effets spéciaux", "Effetti speciali", "Efectos especiales"],
  "Soft Round": ["Redondo suave", "Arrondi flou", "Tondo sfumato", "Redondo difuso"],
  "Hard Round": ["Redondo duro", "Arrondi net", "Tondo netto", "Redondo definido"],
  "Soft Round Pressure Size": ["Redondo suave, tamanho pela pressão", "Arrondi flou, taille par pression", "Tondo sfumato, dimensione a pressione", "Redondo difuso, tamaño por presión"],
  "Hard Round Pressure Size": ["Redondo duro, tamanho pela pressão", "Arrondi net, taille par pression", "Tondo netto, dimensione a pressione", "Redondo definido, tamaño por presión"],
  "Soft Round Pressure Opacity": ["Redondo suave, opacidade pela pressão", "Arrondi flou, opacité par pression", "Tondo sfumato, opacità a pressione", "Redondo difuso, opacidad por presión"],
  "Hard Round Pressure Opacity": ["Redondo duro, opacidade pela pressão", "Arrondi net, opacité par pression", "Tondo netto, opacità a pressione", "Redondo definido, opacidad por presión"],
  "Soft Round Pressure Opacity and Flow": ["Redondo suave, opacidade e fluxo pela pressão", "Arrondi flou, opacité et flux par pression", "Tondo sfumato, opacità e flusso a pressione", "Redondo difuso, opacidad y flujo por presión"],
  "Hard Round Pressure Opacity and Flow": ["Redondo duro, opacidade e fluxo pela pressão", "Arrondi net, opacité et flux par pression", "Tondo netto, opacità e flusso a pressione", "Redondo definido, opacidad y flujo por presión"],
  "Hard Round Fine": ["Redondo duro fino", "Arrondi net fin", "Tondo netto sottile", "Redondo definido fino"],
  "Soft Round Large": ["Redondo suave grande", "Grand arrondi flou", "Tondo sfumato grande", "Redondo difuso grande"],
  "Airbrush Soft": ["Aerógrafo suave", "Aérographe doux", "Aerografo morbido", "Aerógrafo suave"],
  "Airbrush Pressure Flow": ["Aerógrafo, fluxo pela pressão", "Aérographe, flux par pression", "Aerografo, flusso a pressione", "Aerógrafo, flujo por presión"],
  "Calligraphy Flat": ["Caligrafia", "Calligraphie", "Calligrafia", "Caligrafía"],
  "Hard Pencil": ["Lápis duro", "Crayon dur", "Matita dura", "Lápiz duro"],
  "Soft Pencil": ["Lápis macio", "Crayon tendre", "Matita morbida", "Lápiz blando"],
  "Chalk": ["Giz", "Craie", "Gesso", "Tiza"],
  "Charcoal": ["Carvão", "Fusain", "Carboncino", "Carboncillo"],
  "Pastel": ["Pastel", "Pastel", "Pastello", "Pastel"],
  "Wax Crayon": ["Lápis de cera", "Crayon à la cire", "Pastello a cera", "Cera"],
  "Dry Bristle": ["Cerdas secas", "Soies sèches", "Setole asciutte", "Cerdas secas"],
  "Rake": ["Ancinho", "Râteau", "Rastrello", "Rastrillo"],
  "Watercolor Wet Edges": ["Aguarela de bordos molhados", "Aquarelle à bords humides", "Acquerello a bordi bagnati", "Acuarela de bordes húmedos"],
  "Watercolor Wash": ["Aguada de aguarela", "Lavis d’aquarelle", "Velatura ad acquerello", "Aguada de acuarela"],
  "Watercolor Detail": ["Aguarela de detalhe", "Aquarelle de détail", "Acquerello di dettaglio", "Acuarela de detalle"],
  "Watercolor Salt": ["Aguarela com sal", "Aquarelle au sel", "Acquerello al sale", "Acuarela con sal"],
  "Ink Pen": ["Caneta de tinta", "Plume à encre", "Penna a inchiostro", "Pluma de tinta"],
  "Oil Bristle": ["Óleo de cerdas", "Huile à la soie", "Olio a setole", "Óleo de cerdas"],
  "Gouache Flat": ["Guache", "Gouache", "Guazzo", "Gouache"],
  "Ink Wash Sponge": ["Esponja de tinta", "Éponge à l’encre", "Spugna a inchiostro", "Esponja de tinta"],
  "Spatter": ["Salpicos", "Éclaboussures", "Schizzi", "Salpicaduras"],
  "Stipple": ["Pontilhado", "Pointillé", "Puntinato", "Punteado"],
  "Confetti": ["Confetes", "Confettis", "Coriandoli", "Confeti"],
  "Foliage": ["Folhagem", "Feuillage", "Fogliame", "Follaje"],
  "Grass": ["Relva", "Herbe", "Erba", "Hierba"],
  "Sparkle": ["Brilhos", "Scintillement", "Scintille", "Destellos"],
  "Sponge Texture": ["Textura de esponja", "Texture d’éponge", "Texture spugna", "Textura de esponja"],
  "Canvas Texture": ["Textura de tela", "Texture de toile", "Texture tela", "Textura de lienzo"],
  "Halftone Dots": ["Pontos de meio-tom", "Points de trame", "Punti mezzatinta", "Puntos de semitono"],
  "Dual Grain": ["Grão duplo", "Double grain", "Grana doppia", "Grano doble"],
  "Geometric": ["Geométricos", "Géométriques", "Geometrici", "Geométricos"],
  "Textures": ["Texturas", "Textures", "Texture", "Texturas"],
  "Checkerboard": ["Xadrez", "Damier", "Scacchiera", "Tablero de ajedrez"],
  "Diagonal Lines": ["Riscas diagonais", "Lignes diagonales", "Righe diagonali", "Líneas diagonales"],
  "Dots": ["Pontos", "Points", "Punti", "Puntos"],
  "Grid": ["Grelha", "Grille", "Griglia", "Cuadrícula"],
  "Bricks": ["Tijolos", "Briques", "Mattoni", "Ladrillos"],
  "Weave": ["Entrançado", "Tissage", "Intreccio", "Trenzado"],
  "Paper Noise": ["Papel", "Grain de papier", "Carta", "Papel"],
  "Symbols": ["Símbolos", "Symboles", "Simboli", "Símbolos"],
  "Arrows": ["Setas", "Flèches", "Frecce", "Flechas"],
  "Speech Bubbles": ["Balões", "Bulles", "Fumetti", "Bocadillos"],
  "Nature": ["Natureza", "Nature", "Natura", "Naturaleza"],
  "Animals": ["Animais", "Animaux", "Animali", "Animales"],
  "Heart": ["Coração", "Cœur", "Cuore", "Corazón"], "Star": ["Estrela", "Étoile", "Stella", "Estrella"],
  "Six-Point Star": ["Estrela de seis pontas", "Étoile à six branches", "Stella a sei punte", "Estrella de seis puntas"],
  "Burst": ["Explosão", "Éclat", "Esplosione", "Explosión"], "Check Mark": ["Visto", "Coche", "Segno di spunta", "Marca de verificación"],
  "Cross": ["Cruz", "Croix", "Croce", "Cruz"], "Plus": ["Mais", "Plus", "Più", "Más"], "Ring": ["Anel", "Anneau", "Anello", "Anillo"],
  "Lightning": ["Relâmpago", "Éclair", "Fulmine", "Rayo"], "Diamond": ["Losango", "Losange", "Rombo", "Rombo"],
  "Arrow Right": ["Seta para a direita", "Flèche droite", "Freccia destra", "Flecha derecha"], "Arrow Left": ["Seta para a esquerda", "Flèche gauche", "Freccia sinistra", "Flecha izquierda"],
  "Arrow Up": ["Seta para cima", "Flèche haut", "Freccia su", "Flecha arriba"], "Arrow Down": ["Seta para baixo", "Flèche bas", "Freccia giù", "Flecha abajo"],
  "Double Arrow": ["Seta dupla", "Double flèche", "Doppia freccia", "Flecha doble"], "Chevron": ["Divisa", "Chevron", "Chevron", "Galón"], "Curved Arrow": ["Seta curva", "Flèche courbe", "Freccia curva", "Flecha curva"],
  "Speech Bubble": ["Balão de fala", "Bulle", "Fumetto", "Bocadillo"], "Round Bubble": ["Balão redondo", "Bulle ronde", "Fumetto tondo", "Bocadillo redondo"],
  "Thought Bubble": ["Balão de pensamento", "Bulle de pensée", "Fumetto di pensiero", "Bocadillo de pensamiento"], "Shout Bubble": ["Balão de grito", "Bulle de cri", "Fumetto di grido", "Bocadillo de grito"],
  "Leaf": ["Folha", "Feuille", "Foglia", "Hoja"], "Sun": ["Sol", "Soleil", "Sole", "Sol"], "Crescent Moon": ["Lua", "Lune", "Luna", "Luna"], "Cloud": ["Nuvem", "Nuage", "Nuvola", "Nube"],
  "Raindrop": ["Gota", "Goutte", "Goccia", "Gota"], "Flower": ["Flor", "Fleur", "Fiore", "Flor"], "Tree": ["Árvore", "Arbre", "Albero", "Árbol"],
  "Fish": ["Peixe", "Poisson", "Pesce", "Pez"], "Cat": ["Gato", "Chat", "Gatto", "Gato"], "Bird": ["Pássaro", "Oiseau", "Uccello", "Pájaro"], "Butterfly": ["Borboleta", "Papillon", "Farfalla", "Mariposa"],
  "Paw Print": ["Pata", "Patte", "Zampa", "Huella"], "Rabbit": ["Coelho", "Lapin", "Coniglio", "Conejo"],
  "Basics": ["Básicos", "Base", "Base", "Básicos"], "Blues": ["Azuis", "Bleus", "Blu", "Azules"], "Purples": ["Roxos", "Violets", "Viola", "Púrpuras"], "Pinks": ["Rosas", "Roses", "Rosa", "Rosas"], "Reds": ["Vermelhos", "Rouges", "Rossi", "Rojos"],
  "Oranges": ["Laranjas", "Oranges", "Arancioni", "Naranjas"], "Greens": ["Verdes", "Verts", "Verdi", "Verdes"], "Grays": ["Cinzentos", "Gris", "Grigi", "Grises"], "Iridescent": ["Iridescentes", "Irisés", "Iridescenti", "Iridiscentes"], "Pastels": ["Pastel", "Pastels", "Pastello", "Pasteles"], "Neutrals": ["Neutros", "Neutres", "Neutri", "Neutros"],
  "Foreground to Background": ["Da frente para o fundo", "Premier à arrière-plan", "Da primo piano a sfondo", "De frontal a fondo"],
  "Foreground to Transparent": ["Da frente para transparente", "Premier plan à transparent", "Da primo piano a trasparente", "De frontal a transparente"],
  "Black, White": ["Preto e branco", "Noir, blanc", "Nero, bianco", "Negro, blanco"],
};
const DE_CORES: Record<string, string> = { Blue: "Blues", Purple: "Purples", Pink: "Pinks", Red: "Reds", Orange: "Oranges", Green: "Greens", Gray: "Grays" };
/** O nome para se ler; o que a pessoa ou um ficheiro trouxe fica como veio. */
export function nomeDaBiblioteca(nome: string): string {
  const i = ["pt", "fr", "it", "es"].indexOf(linguaAgora().lingua);
  if (i < 0) return nome.replace(/_0*/, " ");
  const serie = /^(\D+)_0*(\d+)$/.exec(nome);
  if (serie) return `${NOMES[DE_CORES[serie[1]] ?? serie[1]]?.[i] ?? serie[1]} ${serie[2]}`;
  return NOMES[nome]?.[i] ?? nome;
}
export const temNome = (nome: string) => nome in NOMES;
