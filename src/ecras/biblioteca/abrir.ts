// Entrega a cópia ao módulo certo, pelas portas que cada um já tem.
import { ENSAIO } from "../base/ensaio";
import type { Navegacao } from "../base/navegacao";
import { destinoDoProjecto } from "../corte/destino";
import { esperarGravacao, projectoAAbrir, projectoAbrir, projectoCaminhoPorOmissao, projectoGravar, projectoNovo } from "../corte/projecto";
import { fraseDoErro as fraseDaFoto } from "../foto/mensagens";
import * as foto from "../foto/trabalho";
import { projectoDaPeca } from "../inicio/guardado";
import { abrirNoMontar, lerUltimo } from "../montar/abrirProjecto";
import { aImportar, importarBrutos } from "../montar/importacao";
import { fraseDoErro as fraseDoVetor } from "../vetor/mensagens";
import * as vetor from "../vetor/trabalho";
import type { Chave } from "../../lingua/textos";
import type { Destino } from "./api";

type T = (chave: Chave, valores?: Record<string, string | number>) => string;

/** O projecto de vídeo em que se está: o da peça escolhida ou, sem peça, o último que se abriu. */
export function projectoAberto(nav: Navegacao): string | null {
  return nav.peca ? (nav.peca.projecto ?? projectoDaPeca(nav.peca.id)) : lerUltimo();
}
export async function tituloDoProjecto(caminho: string): Promise<string> {
  await esperarGravacao(caminho);
  return (await projectoAbrir(caminho)).peca.titulo;
}

/** Saiu-se da Biblioteca antes de o vídeo abrir: não se fez nada, e a cópia fica à espera. */
export const SAIU = Symbol("saiu");

/** Devolve a frase do que correu mal, ou `null` se abriu. `aqui`: se ainda se está na Biblioteca; senão não se muda de ecrã. */
export async function levar(destino: Destino, caminho: string, titulo: string, nav: Navegacao, t: T, aqui: () => boolean): Promise<string | null | typeof SAIU> {
  if (destino.em === "video") return levarAoVideo(destino.projecto, caminho, titulo, nav, t, aqui);
  const [ver, frase, ecra] = destino.em === "foto" ? [foto.fotoAgora, fraseDaFoto, "fotoEditar"] as const : [vetor.vetorAgora, fraseDoVetor, "vetorEditar"] as const;
  if (destino.colocar !== null) {
    // Enquanto a cópia vinha pode ter-se aberto outro trabalho: nesse não se põe nada.
    if (ver().fase !== "aberto" || ver().caminho !== destino.colocar) return t("bl.abrir.fechado");
    if (destino.em === "foto") { foto.calarErro(); await foto.colocar(caminho); } else { vetor.calarErro(); await vetor.colocar(caminho); }
    const e = ver().erro;
    if (e) return frase(t, e);
  } else if (!(await (destino.em === "foto" ? foto.abrirFicheiro(caminho) : vetor.abrirFicheiro(caminho)))) {
    const e = ver().erro;
    return e ? frase(t, e) : t("bl.abrir.ocupado");
  }
  if (aqui()) nav.ir(ecra);
  return null;
}

async function levarAoVideo(projecto: string | null, copia: string, titulo: string, nav: Navegacao, t: T, aqui: () => boolean): Promise<string | null | typeof SAIU> {
  if (projecto === null) {
    const novo = await projectoNovo(titulo, destinoDoProjecto(null).destino);
    const caminho = await projectoCaminhoPorOmissao(novo.id);
    if (!aqui()) return SAIU;
    const p = await projectoGravar(caminho, novo);
    abrirNoMontar(nav, caminho);
    void importarBrutos(p, caminho, [copia]); // o andamento e o que falhar vêem-se no Montar
    return null;
  }
  const daPeca = nav.peca !== null && projectoAberto(nav) === projecto;
  const caminho = ENSAIO ? await projectoAAbrir(projecto) : projecto;
  await esperarGravacao(caminho);
  const p = await projectoAbrir(caminho);
  if (!aqui()) return SAIU;
  if (aImportar(p.id)) return t("bl.abrir.a_importar");
  if (daPeca) nav.ir("montar");
  else abrirNoMontar(nav, caminho);
  void importarBrutos(p, caminho, [copia]);
  return null;
}
