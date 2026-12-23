// Marca da peça para a capa: logo e cores vêm do Hub (Marketing → Marcas), nunca se copiam.
// A leitura é da F3 (ligação ao Hub), por dois comandos:
//   hub_marca({ codigo })          → MarcaDoHub   (marketing_marcas + marketing_marca_cores + logotipos)
//   hub_marca_ficheiro({ id })     → bytes do ficheiro (marketing_marca_ficheiros.drive_file_id)
// Enquanto não existirem, a capa usa o logo em texto e o rosa da marca Hit Nails.

import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { marca as marcaHN } from "../../tema/tokens";

export interface CorDaMarca {
  nome: string;
  grupo: string; // "principal" | "secundaria"
  hex: string;
}

export interface LogoDaMarca {
  id: string;
  nome: string;
  uso: string | null;
  formato: string; // PNG, SVG, JPG…
}

export interface MarcaDoHub {
  codigo: string;
  nome: string;
  sigla: string | null;
  cor_fundo: string | null;
  cor_letra: string | null;
  cores: CorDaMarca[];
  logotipos: LogoDaMarca[];
}

export type EstadoDaMarca =
  | { tipo: "sem_marca" }
  | { tipo: "a_ler" }
  | { tipo: "lida"; marca: MarcaDoHub }
  | { tipo: "indisponivel"; motivo: string };

const naApp = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Só os formatos que o canvas desenha. AI e PDF ficam de fora. */
export function logosDesenhaveis(m: MarcaDoHub): LogoDaMarca[] {
  return m.logotipos.filter((l) => ["PNG", "SVG", "JPG", "JPEG", "WEBP"].includes(l.formato.toUpperCase()));
}

/** Os que podem não ter fundo. Um PNG também o pode ter: só se sabe ao abri-lo. */
export const logosSemFundo = (m: MarcaDoHub): LogoDaMarca[] => logosDesenhaveis(m).filter((l) => !l.formato.toUpperCase().startsWith("JP"));

/** Cores para o destaque do título: principais primeiro, sem repetir, só hex válidos. */
export function coresDeDestaque(m: MarcaDoHub | null): CorDaMarca[] {
  const base: CorDaMarca = { nome: "Rosa Hit Nails", grupo: "principal", hex: marcaHN.rosa };
  if (!m) return [base];
  const vistas = new Set<string>();
  const cores = [...m.cores]
    .filter((c) => /^#[0-9a-f]{6}$/i.test(c.hex.trim()))
    .sort((a, b) => Number(a.grupo !== "principal") - Number(b.grupo !== "principal"))
    .filter((c) => {
      const k = c.hex.trim().toUpperCase();
      if (vistas.has(k)) return false;
      vistas.add(k);
      return true;
    })
    .map((c) => ({ ...c, hex: c.hex.trim().toUpperCase() }));
  return cores.length ? cores : [base];
}

export function useMarcaDaPeca(codigo: string | null | undefined): EstadoDaMarca {
  const [estado, setEstado] = useState<EstadoDaMarca>({ tipo: codigo ? "a_ler" : "sem_marca" });
  useEffect(() => {
    if (!codigo) {
      setEstado({ tipo: "sem_marca" });
      return;
    }
    if (!naApp()) {
      setEstado({ tipo: "indisponivel", motivo: "fora da aplicação" });
      return;
    }
    let vivo = true;
    setEstado({ tipo: "a_ler" });
    void lerMarca(codigo).then((e) => vivo && setEstado(e));
    return () => {
      vivo = false;
    };
  }, [codigo]);
  return estado;
}

/** O mesmo que `useMarcaDaPeca`, uma vez e fora de um componente. */
export const lerMarca = (codigo: string | null | undefined): Promise<EstadoDaMarca> =>
  !codigo
    ? Promise.resolve({ tipo: "sem_marca" })
    : invoke<MarcaDoHub>("hub_marca", { codigo }).then((marca) => ({ tipo: "lida" as const, marca }), (e) => ({ tipo: "indisponivel" as const, motivo: String(e) }));

/** Carrega o ficheiro do logo do Hub para uma imagem que o canvas desenha. */
export async function carregarLogo(logo: LogoDaMarca): Promise<HTMLImageElement> {
  const bytes = await invoke<ArrayBuffer | number[]>("hub_marca_ficheiro", { id: logo.id });
  const dados = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : new Uint8Array(bytes);
  const tipo =
    logo.formato.toUpperCase() === "SVG"
      ? "image/svg+xml"
      : logo.formato.toUpperCase().startsWith("JP")
        ? "image/jpeg"
        : `image/${logo.formato.toLowerCase()}`;
  const url = URL.createObjectURL(new Blob([dados], { type: tipo }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    // A imagem já está descodificada; o URL deixa de fazer falta.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

/** Luminância relativa (WCAG) de um #RRGGBB. */
export function luminancia(hex: string): number {
  const v = hex.replace("#", "");
  const canal = (i: number) => {
    const c = parseInt(v.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * canal(0) + 0.7152 * canal(2) + 0.0722 * canal(4);
}

export function contraste(a: string, b: string): number {
  const [l1, l2] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Letra branca ou escura sobre a cor de destaque — a que contrastar mais. */
export function letraSobre(fundo: string): string {
  return contraste(fundo, marcaHN.branco) >= contraste(fundo, marcaHN.tinta) ? marcaHN.branco : marcaHN.tinta;
}
