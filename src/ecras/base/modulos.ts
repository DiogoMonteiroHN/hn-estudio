// Os módulos do Estúdio e em que módulo vive cada ecrã (maquetes de 29/12/2026). Módulo novo: uma linha em MODULOS, e os
// ecrãs dele em ONDE e em App.tsx.
import type { Chave } from "../../lingua/textos";
import type { NomeIcone } from "./Icone";

export type Modulo = "foto" | "vetor" | "pagina" | "video" | "filmar" | "trabalho" | "modelos" | "biblioteca" | "marcas" | "definicoes";
/** Os itens da barra de um módulo com mais de um ecrã. */
export interface ItemDaBarra {
  ecra: string;
  nome: Chave;
  icone: NomeIcone;
}

/** A grelha do Início, por ordem. Sem `abre` ainda não existe: mostra-se «Em breve», e não é um botão. */
export const MODULOS: { id: string; nome: Chave; icone: NomeIcone; abre?: string; cor: "marca" | "info" | "neutra" }[] = [
  { id: "foto", nome: "m.foto", icone: "foto", abre: "foto", cor: "marca" },
  { id: "vetor", nome: "m.vetor", icone: "vetor", abre: "vetor", cor: "marca" },
  { id: "pagina", nome: "m.pagina", icone: "pagina", abre: "pagina", cor: "marca" },
  { id: "video", nome: "m.video", icone: "video", abre: "pecas", cor: "marca" },
  { id: "filmar", nome: "m.filmar", icone: "filmar", abre: "filmar", cor: "marca" },
  { id: "trabalho", nome: "m.trabalho", icone: "hoje", abre: "hoje", cor: "info" },
  { id: "modelos", nome: "m.modelos", icone: "modelos", abre: "modelos", cor: "info" },
  { id: "biblioteca", nome: "m.biblioteca", icone: "biblioteca", abre: "biblioteca", cor: "info" },
  { id: "marcas", nome: "m.marcas", icone: "marcas", abre: "marcas", cor: "info" },
  { id: "definicoes", nome: "m.definicoes", icone: "definicoes", abre: "definicoes", cor: "neutra" },
];

export const BARRAS: Record<Modulo, ItemDaBarra[]> = {
  foto: [
    { ecra: "foto", nome: "v.pecas", icone: "hoje" },
    { ecra: "fotoEditar", nome: "f.editar", icone: "foto" },
  ],
  vetor: [
    { ecra: "vetor", nome: "vt.g.ficheiros", icone: "hoje" },
    { ecra: "vetorEditar", nome: "f.editar", icone: "vetor" },
  ],
  pagina: [
    { ecra: "pagina", nome: "v.pecas", icone: "hoje" },
    { ecra: "paginaEditar", nome: "f.editar", icone: "pagina" },
  ],
  video: [
    { ecra: "pecas", nome: "v.pecas", icone: "hoje" },
    { ecra: "montar", nome: "v.montar", icone: "montar" },
  ],
  filmar: [],
  trabalho: [],
  modelos: [
    { ecra: "modelos", nome: "m.modelos", icone: "modelos" },
    { ecra: "modelosMedidas", nome: "md.varias", icone: "estudio" },
  ],
  biblioteca: [],
  marcas: [],
  definicoes: [],
};

/** `aEditar`: a barra encolhe para ícones, para não tirar espaço ao trabalho. */
export const ONDE: Record<string, { modulo: Modulo | null; aEditar?: boolean }> = {
  inicio: { modulo: null },
  hoje: { modulo: "trabalho" },
  filmar: { modulo: "filmar" },
  definicoes: { modulo: "definicoes" },
  biblioteca: { modulo: "biblioteca" },
  marcas: { modulo: "marcas" },
  modelos: { modulo: "modelos" },
  modelosGuardar: { modulo: "modelos" },
  modelosMedidas: { modulo: "modelos" },
  pecas: { modulo: "video" },
  montar: { modulo: "video", aEditar: true },
  destino: { modulo: "video", aEditar: true },
  entregar: { modulo: "video", aEditar: true },
  foto: { modulo: "foto" },
  fotoEditar: { modulo: "foto", aEditar: true },
  vetor: { modulo: "vetor" },
  vetorEditar: { modulo: "vetor", aEditar: true },
  pagina: { modulo: "pagina" },
  paginaEditar: { modulo: "pagina", aEditar: true },
};

const POR_FAZER = ["por_fazer", "em_edicao", "alteracoes_pedidas"];
/** O que se abre na Foto: o que não é vídeo, e os stories, que no Hub têm o mesmo tipo sejam imagem ou vídeo. */
export const eDaFoto = (p: { e_video: boolean; tipo_codigo?: string | null }) => !p.e_video || p.tipo_codigo === "stories";

/** O número em cima dos módulos: as peças da fila do Hub em que falta fazer alguma coisa. */
export function porFazer(fila: { estado: string; e_video: boolean; tipo_codigo?: string | null }[]) {
  const todas = fila.filter((p) => POR_FAZER.includes(p.estado));
  return { trabalho: todas.length, video: todas.filter((p) => p.e_video).length, foto: todas.filter(eDaFoto).length };
}
