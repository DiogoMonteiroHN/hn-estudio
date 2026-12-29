import { CENTRO_4_5, PROIBIDAS, QUADRO, TERCO_DO_MEIO } from "./zonaSegura";

/**
 * Guia da zona segura por cima de um quadro 9:16 (posição absoluta, ocupa o pai inteiro).
 * Vermelho tracejado: onde não vai nada importante. Linhas finas: terço do meio (só no vídeo) e, se pedido, o centro 4:5.
 */
export function GuiaZonaSegura({ com4x5 = false, rosto = true }: { com4x5?: boolean; rosto?: boolean }) {
  const { largura: L, altura: A } = QUADRO;
  return (
    <svg
      className="guia-zona-segura"
      viewBox={`0 0 ${L} ${A}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
    >
      {PROIBIDAS.map((p) => (
        <rect
          key={p.id}
          x={p.rect.x}
          y={p.rect.y}
          width={p.rect.largura}
          height={p.rect.altura}
          fill="rgba(209,67,67,0.22)"
          stroke="rgba(255,255,255,0.9)"
          strokeWidth={4}
          strokeDasharray="18 12"
        />
      ))}
      {rosto && (
        <>
          <rect
            x={TERCO_DO_MEIO.x + 8}
            y={TERCO_DO_MEIO.y}
            width={TERCO_DO_MEIO.largura - 16}
            height={TERCO_DO_MEIO.altura}
            fill="none"
            stroke="rgba(255,255,255,0.7)"
            strokeWidth={3}
          />
          <text x={24} y={TERCO_DO_MEIO.y + 52} fill="#fff" fontSize={40} fontWeight={700} style={{ paintOrder: "stroke" }} stroke="rgba(0,0,0,0.6)" strokeWidth={6}>
            rosto e unha
          </text>
        </>
      )}
      {com4x5 && (
        <rect
          x={CENTRO_4_5.x + 4}
          y={CENTRO_4_5.y}
          width={CENTRO_4_5.largura - 8}
          height={CENTRO_4_5.altura}
          fill="none"
          stroke="#FBB3CB"
          strokeWidth={5}
        />
      )}
    </svg>
  );
}
