import type { Camada } from "./tipos";

/** O que está escrito nas camadas de texto que se vêem e não cabem na caixa. Uma camada escondida não sai na imagem. */
export const textosAMais = (camadas: Camada[]): string[] =>
  camadas.filter((c) => c.visivel).flatMap((c) => [...(c.texto?.naoCabe ? [c.texto.texto] : []), ...textosAMais(c.filhas ?? [])]);
