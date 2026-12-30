// O que cada módulo deixa na área de transferência quando se copiam objectos: o objecto fica no motor dele, e aqui só o nome.
export const COPIA = { foto: "HN Estúdio", vetor: "HN Estúdio Vetor", pagina: "HN Estúdio Página" } as const;

/** O texto é a marca de outro módulo: não há nada para colar, e não se escreve o nome dele no trabalho. */
export const deOutroModulo = (texto: string, este: keyof typeof COPIA) => texto !== COPIA[este] && (Object.values(COPIA) as string[]).includes(texto);
