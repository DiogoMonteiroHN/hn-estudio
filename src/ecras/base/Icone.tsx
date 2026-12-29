// Ícones da moldura, desenhados como na maquete (traço 1.8, 20 px).

export type NomeIcone =
  | "hoje" | "filmar" | "montar" | "entregar" | "sol" | "lua"
  | "estudio" | "foto" | "vetor" | "pagina" | "video" | "modelos" | "biblioteca" | "marcas" | "definicoes";

const CAMINHOS: Record<NomeIcone, JSX.Element> = {
  hoje: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M8 9h8M8 13h8M8 17h4" />
    </>
  ),
  filmar: (
    <>
      <rect x="3" y="7" width="12" height="11" rx="2" />
      <path d="m15 11 6-3v9l-6-3" />
    </>
  ),
  montar: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 14h18M9 14v5M15 14v5" />
    </>
  ),
  entregar: <path d="M4 12.5 9 18 20 6" />,
  sol: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  // Os módulos (maquetes de 29/12/2026).
  estudio: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />,
  foto: (
    <>
      <path d="M4 5h16v14H4zM4 16l5-5 4 4 3-2 4 4" />
      <circle cx="15.5" cy="9" r="1.5" />
    </>
  ),
  vetor: <path d="M5 19C5 9 19 15 19 5M3 17h4v4H3zM17 3h4v4h-4z" />,
  pagina: <path d="M3 5h9v14H3zM12 5h9v14h-9zM6 9h3M6 12h3M15 9h3M15 12h3" />,
  video: <path d="M4 5h16v14H4zM10 9l5 3-5 3z" />,
  modelos: <path d="M4 4h16v5H4zM4 13h7v7H4zM15 13h5v7h-5z" />,
  biblioteca: <path d="M3 6h7l2 3h9v10H3z" />,
  marcas: <path d="M4 4h7v16H4zM11 9l5-5 4 5-9 9M11 20h9v-6h-3" />,
  definicoes: (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  lua: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
};

export function Icone({ nome, tamanho = 20 }: { nome: NomeIcone; tamanho?: number }) {
  return (
    <svg
      width={tamanho}
      height={tamanho}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {CAMINHOS[nome]}
    </svg>
  );
}
