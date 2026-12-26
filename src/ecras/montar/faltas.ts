// O que se diz dos ficheiros que este computador não encontra. Só funções puras; quem procura é ligados.ts.
import type { Procura } from "../corte/api";
import type { Bruto, Projecto } from "../corte/projecto";

/** O que deu a última procura numa pasta que alguém escolheu. */
export interface NaPasta {
  ligados: number;
  parou: boolean;
}

const semExtensao = (nome: string) => nome.replace(/\.[^.]+$/, "");
const lista = (v: string[]) => v.join(", ").replace(/, ([^,]*)$/, " e $1");
/** Até quatro pelo nome; daí para cima, três e quantos mais. */
const nomes = (v: string[]) => (v.length > 4 ? `${v.slice(0, 3).join(", ")} e mais ${v.length - 3}` : lista(v));

/** As frases, por ordem, e se falta mesmo alguma coisa (`false` = está a usar-se a cópia comprimida, e pode-se continuar). */
export function oQueFalta(p: Projecto, x: Procura | null, pasta: NaPasta | null): { frases: string[]; falta: boolean } {
  if (!x) return { frases: [], falta: false };
  const com = (de: string) => p.brutos.filter((b) => x.fontes.some((f) => f.bruto_id === b.id && f.de === de));
  const fonte = (b: Bruto) => x.fontes.find((f) => f.bruto_id === b.id);
  const semNada = com("nenhuma");
  const trocados = semNada.filter((b) => fonte(b)?.trocado);
  const emFalta = semNada.filter((b) => !trocados.includes(b));
  const daCopia = com("copia");
  const sons = [
    ...p.linha_do_tempo.faixas.flatMap((f) => (f.musica ? [{ que: "a música", ...f.musica }] : [])),
    ...(p.sons ?? []).map((s) => ({ que: s.tipo === "voz" ? "a voz" : "o som", ...s })),
  ].filter((s, i, todos) => x.sons_em_falta.includes(s.caminho) && todos.findIndex((y) => y.caminho === s.caminho) === i);
  const nomesDe = (v: Bruto[]) => nomes(v.map((b) => semExtensao(b.nome)));
  const falta = semNada.length + sons.length > 0;

  const frases: string[] = [];
  const quantos = semNada.length + daCopia.length + sons.length;
  if (pasta && quantos > 0) {
    if (pasta.ligados > 0) frases.push(pasta.ligados === 1 ? "Encontrei um." : `Encontrei ${pasta.ligados}.`);
    if (pasta.parou) frases.push("Não deu tempo de ver a pasta toda: escolhe uma mais perto do que falta.");
    else if (pasta.ligados === 0 && x.em_duvida.length === 0) frases.push(quantos === 1 ? "Não está nessa pasta. Escolhe outra." : "Não estão nessa pasta. Escolhe outra.");
  }
  if (emFalta.length > 0) {
    const um = emFalta.length === 1;
    const discos = [...new Set(emFalta.map((b) => b.original.disco).filter(Boolean))] as string[];
    const ligar = discos.length > 0 ? `Liga ${discos.length === 1 ? "o disco" : "os discos"} ${lista(discos)}, ou diz-me` : "Diz-me";
    frases.push(`Não encontro ${um ? `o vídeo ${nomesDe(emFalta)}` : `${emFalta.length} vídeos: ${nomesDe(emFalta)}`}. ${ligar} em que pasta ${um ? "está" : "estão"}.`);
  }
  if (trocados.length > 0) {
    const um = trocados.length === 1;
    frases.push(`No sítio ${um ? "do vídeo" : "dos vídeos"} ${nomesDe(trocados)} ${um ? "está outro com o mesmo nome" : "estão outros com os mesmos nomes"}. Diz-me em que pasta ${um ? "está o certo" : "estão os certos"}.`);
  }
  if (sons.length > 0) frases.push(`Não encontro ${lista(sons.map((s) => `${s.que} «${semExtensao(s.nome)}»`))}.`);
  if (x.em_duvida.length > 0) {
    frases.push(`Há dois ficheiros parecidos com ${nomes(x.em_duvida.map(semExtensao))} e não sei qual é o certo. Escolhe a pasta onde está só esse.`);
  }
  if (daCopia.length > 0) {
    const trocado = daCopia.some((b) => fonte(b)?.trocado);
    frases.push(
      `${daCopia.length === 1 ? "Um vídeo está" : `${daCopia.length} vídeos estão`} a usar a cópia comprimida: ` +
        (trocado ? "no lugar do original está outro vídeo com o mesmo nome." : `não encontro ${daCopia.length === 1 ? "o original" : "os originais"}.`) +
        " Podes continuar." +
        (daCopia.some((b) => fonte(b)?.curta) ? " Para este destino, a cópia tem menos resolução do que devia." : ""),
    );
  }
  return { frases, falta };
}

/** Os que não deixam fazer o vídeo: sem o ficheiro, ainda faltava ouvi-los, ou nem cópia de ver têm. */
export const semRemedio = (p: Projecto, x: Procura, porOuvir: (b: Bruto) => boolean): string[] =>
  p.brutos.filter((b) => x.sem_nada.includes(b.id) || (porOuvir(b) && x.fontes.some((f) => f.bruto_id === b.id && f.de === "nenhuma"))).map((b) => b.nome);
