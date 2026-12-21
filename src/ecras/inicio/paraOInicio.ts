// F3 · Passa a peça do Hub para o formato do Início da F4 (`src/ecras/base/tipos.ts`).
import type { EstadoPeca, PecaNaFila as PecaDoInicio } from "../base/tipos";
import type { EstadoNoEditor, PecaNaFila } from "./hub";

/**
 * O Hub não sabe se a peça já foi filmada; «por fazer» no Hub aparece como «Por filmar» até a
 * F2 (lista de planos) dizer mais. Aprovadas e publicadas não chegam à fila.
 */
const ESTADO: Record<EstadoNoEditor, EstadoPeca> = {
  por_fazer: "por_filmar",
  em_edicao: "em_edicao",
  para_aprovar: "para_aprovar",
  alteracoes_pedidas: "alteracoes_pedidas",
  aprovado: "aprovado",
  publicado: "aprovado",
  rejeitado: "por_filmar",
  cancelado: "por_filmar",
  desconhecido: "por_filmar",
};

/**
 * Códigos do Hub que querem dizer «anúncio Meta» (id `meta` em `base/destinos.ts`).
 * ⚠️ Medido a 21/12/2026: o Hub ainda não tem nenhum (marketing_destinos: redes_sociais, website,
 * email_marketing, fotografia, videos, impressos, branding, outros; redes: instagram, facebook, tiktok,
 * youtube, linkedin, pinterest). A conversão fica pronta para quando o Hub o tiver.
 */
const CODIGOS_DE_ANUNCIO_META = new Set(["meta", "anuncio_meta", "anuncio", "anuncios", "meta_ads", "trafego_pago"]);

/** O destino e as redes da peça no Hub → os destinos do ecrã «Para onde vai» (ids de base/destinos.ts). */
export function destinosDaPeca(p: Pick<PecaNaFila, "tipo_codigo" | "redes" | "destino">): string[] {
  const vertical = p.tipo_codigo === "stories" ? "stories" : "reels";
  const ids = p.redes.map((r) => {
    const c = r.toLowerCase();
    if (CODIGOS_DE_ANUNCIO_META.has(c)) return "meta";
    if (c === "tiktok") return "tiktok";
    if (c === "youtube") return "shorts";
    return vertical;
  });
  if (p.destino && CODIGOS_DE_ANUNCIO_META.has(p.destino.toLowerCase())) ids.push("meta");
  return [...new Set(ids)];
}

function primeiraLinha(t: string | null): string | null {
  const l = t?.split("\n").map((x) => x.trim()).find(Boolean);
  return l ? (l.length > 90 ? `${l.slice(0, 89)}…` : l) : null;
}

export function paraOInicio(p: PecaNaFila): PecaDoInicio {
  return {
    id: p.id,
    tipo: p.tipo ?? "Peça",
    titulo: p.titulo,
    estado: ESTADO[p.estado],
    prazo: p.prazo ?? "",
    resumo: primeiraLinha(p.roteiro) ?? primeiraLinha(p.briefing) ?? "sem roteiro no Hub",
    destinos: destinosDaPeca(p),
    notas: p.nota ? [{ texto: p.nota.replace(/^Ajuste pedido:\s*/, "") }] : [],
    faltaFilmar: [],
    marca: p.marca,
  };
}
