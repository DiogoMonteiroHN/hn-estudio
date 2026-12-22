// Ícones da barra lateral, desenhados como na maquete (traço 1.8, 20 px).

export type NomeIcone = "hoje" | "filmar" | "montar" | "entregar" | "sol" | "lua";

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
