// Zona segura do vídeo vertical (9:16, 1080×1920) — regras de formato da casa (Diogo, 21/12/2026).
// Onde as redes põem a interface por cima do vídeo, não vai nada importante:
//   - o quinto de baixo (legenda da publicação, nome da conta, música);
//   - a faixa da direita (gosto, comentar, partilhar, perfil);
//   - cerca de um sétimo no topo (nome da secção, câmara, fechar);
// o rosto e a unha ficam no terço do meio; se o vídeo também vai para 4:5, o importante cabe no
// rectângulo central de 1080×1350. Usado pelo guia no ecrã (Capa, Corte) e pela verificação antes de exportar.
// Valores em píxeis do quadro 1080×1920; para outras medidas usa-se `escalar`.

export const QUADRO = { largura: 1080, altura: 1920 } as const;

export interface Rect {
  x: number;
  y: number;
  largura: number;
  altura: number;
}

/** Faixas onde não vai nada importante. */
export const PROIBIDAS: { id: "baixo" | "direita" | "topo"; nome: string; rect: Rect }[] = [
  { id: "topo", nome: "no topo, por baixo do nome da secção", rect: { x: 0, y: 0, largura: 1080, altura: Math.round(1920 / 7) } },
  { id: "baixo", nome: "no quinto de baixo, por baixo da legenda da publicação", rect: { x: 0, y: 1920 - 1920 / 5, largura: 1080, altura: 1920 / 5 } },
  // Coluna dos botões: cerca de 11% da largura, do meio para baixo e até ao fim.
  { id: "direita", nome: "por baixo dos botões, à direita", rect: { x: 1080 - 120, y: 1920 * 0.45, largura: 120, altura: 1920 * 0.55 } },
];

/** Terço do meio: onde ficam o rosto e a unha. */
export const TERCO_DO_MEIO: Rect = { x: 0, y: 1920 / 3, largura: 1080, altura: 1920 / 3 };

/** Rectângulo central 4:5 (1080×1350): o que sobra quando o mesmo vídeo vai para o feed. */
export const CENTRO_4_5: Rect = { x: 0, y: (1920 - 1350) / 2, largura: 1080, altura: 1350 };

export function intersecta(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.largura && b.x < a.x + a.largura && a.y < b.y + b.altura && b.y < a.y + a.altura;
}

export function dentro(a: Rect, b: Rect): boolean {
  return a.x >= b.x && a.y >= b.y && a.x + a.largura <= b.x + b.largura && a.y + a.altura <= b.y + b.altura;
}

/** Passa um rectângulo de um quadro de outras medidas para 1080×1920. */
export function escalar(r: Rect, largura: number, altura: number): Rect {
  const ex = QUADRO.largura / largura;
  const ey = QUADRO.altura / altura;
  return { x: r.x * ex, y: r.y * ey, largura: r.largura * ex, altura: r.altura * ey };
}

/** «0:12» */
export function tempo(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export interface ElementoNoEcra {
  /** «a legenda», «o título»… */
  oQue: string;
  rect: Rect;
  /** Quando aparece (vídeo); sem tempo = capa ou imagem parada. */
  inicioMs?: number;
}

/**
 * Avisos para elementos que caem numa faixa proibida (e, se o vídeo também vai para 4:5,
 * fora do rectângulo central). Ex.: «aos 0:12 a legenda está por baixo dos botões, à direita».
 */
export function avisosDaZonaSegura(elementos: ElementoNoEcra[], tambem4x5 = false): string[] {
  const avisos: string[] = [];
  for (const e of elementos) {
    const quando = e.inicioMs !== undefined ? `aos ${tempo(e.inicioMs)} ` : "";
    for (const p of PROIBIDAS) {
      if (intersecta(e.rect, p.rect)) avisos.push(`${quando}${e.oQue} está ${p.nome}`.replace(/^./, (c) => c.toUpperCase()));
    }
    if (tambem4x5 && !dentro(e.rect, CENTRO_4_5)) {
      avisos.push(`${quando}${e.oQue} sai do centro 4:5 (1080×1350) e fica cortado no feed`.replace(/^./, (c) => c.toUpperCase()));
    }
  }
  return avisos;
}
