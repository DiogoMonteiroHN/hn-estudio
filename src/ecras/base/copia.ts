// O que cada módulo deixa na área de transferência quando se copiam objectos: o objecto fica no motor dele, e aqui só o nome.
// Leva à frente um sinal que não se vê e ninguém escreve: as palavras «HN Estúdio», copiadas de um texto, colam-se como texto.
export const COPIA = { foto: "\u2063HN Estúdio Foto", vetor: "\u2063HN Estúdio Vetor", pagina: "\u2063HN Estúdio Página" } as const;

/** O texto é a marca de outro módulo: não há nada para colar, e não se escreve o nome dele no trabalho. */
export const deOutroModulo = (texto: string, este: keyof typeof COPIA) => texto !== COPIA[este] && (Object.values(COPIA) as string[]).includes(texto);
