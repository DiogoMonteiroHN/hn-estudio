// Os ícones da Foto, no traço dos da moldura (base/Icone.tsx).
import type { Ferramenta } from "./ferramentas";
import type { TipoDeCamada } from "./tipos";

type Nome = Ferramenta | TipoDeCamada | "desfazer" | "refazer" | "olho" | "olho_fechado" | "cadeado" | "mais" | "lixo" | "duplicar" | "subir" | "descer" | "mascara" | "fechar" | "aviso";
const CAMINHOS: Record<Nome, string> = {
  mover: "M6 3l12 9-6 1-3 6z",
  seleccionar: "M4 8V4h4M12 4h0M16 4h4v4M20 12v0M20 16v4h-4M12 20h0M8 20H4v-4M4 12v0",
  recortar: "M7 2v15h15M2 7h15v15",
  corrigir: "M7.5 16.5l9-9a3 3 0 0 0-4-4l-9 9a3 3 0 0 0 4 4zM8 8l4 4M15 15l5 5M20 15l-5 5",
  clonar: "M9 3h6v5l3 3v3H6v-3l3-3zM5 20h14M6 14v3h12v-3",
  pincel: "M20 4L10 14M10 14c-3 0-4 2-4 6 4 0 6-1 6-4z",
  borracha: "M4 15L14 5l6 6-9 9H8zM9 10l6 6M11 20h9",
  conta_gotas: "M14 6l4 4M12 8l-7 7v4h4l7-7M13 5l2-2a2.8 2.8 0 0 1 4 4l-2 2z",
  texto: "M5 7V5h14v2M12 5v14M9 19h6",
  forma: "M4 9a5 5 0 1 0 10 0a5 5 0 1 0-10 0M14 11h6v9h-9v-6",
  pixeis: "M4 5h16v14H4zM4 16l5-5 4 4 3-2 4 4",
  grupo: "M3 6h7l2 3h9v10H3z",
  ajuste: "M12 4a8 8 0 1 0 0 16zM12 4a8 8 0 0 1 0 16",
  filtro: "M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M18 6l-2.5 2.5M8.5 15.5L6 18",
  objecto: "M4 5h16v14H4zM14 19v-5h6",
  cor: "M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z",
  outra: "M4 5h16v14H4z",
  desfazer: "M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10h-4",
  refazer: "M16 5l4 4-4 4M20 9H10a5 5 0 0 0 0 10h4",
  olho: "M2 12c5-7 15-7 20 0-5 7-15 7-20 0zM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0",
  olho_fechado: "M2 12c5 7 15 7 20 0M5 16l-2 2M12 17.5V20M19 16l2 2",
  cadeado: "M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3",
  mais: "M12 5v14M5 12h14",
  lixo: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  duplicar: "M8 8h12v12H8zM4 16V4h12",
  subir: "M6 14l6-6 6 6",
  descer: "M6 10l6 6 6-6",
  mascara: "M4 5h16v14H4zM8 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0",
  fechar: "M6 6l12 12M18 6L6 18",
  aviso: "M12 4l9 16H3zM12 10v4M12 17v.1",
};
export function Ic({ n, tamanho = 18 }: { n: Nome; tamanho?: number }) {
  return (
    <svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={CAMINHOS[n]} />
    </svg>
  );
}
