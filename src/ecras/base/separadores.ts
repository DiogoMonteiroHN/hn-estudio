// Os separadores do Montar, pela ordem da maquete.
export type Separador = "plano" | "luz" | "cor" | "som" | "efeitos" | "texto" | "capa";
export type Modo = "simples" | "profissional";

export const SEPARADORES: { id: Separador; nome: string }[] = [
  { id: "plano", nome: "Plano" },
  { id: "luz", nome: "Luz" },
  { id: "cor", nome: "Cor" },
  { id: "som", nome: "Som" },
  { id: "efeitos", nome: "Efeitos" },
  { id: "texto", nome: "Texto" },
  { id: "capa", nome: "Capa" },
];
