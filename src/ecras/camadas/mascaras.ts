// Camadas · As máscaras no visor: pedem-se ao Rust aos poucos, descomprimem-se aqui e guardam-se as que estão à volta do que se
// vê. São os mesmos números que a exportação lê (`src-tauri/src/camadas/ficheiro.rs`).
import { invoke } from "@tauri-apps/api/core";
import type { Bruto } from "../corte/projecto";
import type { Mascaras } from "./motor";

/** O bruto e o trecho analisado: o que identifica o ficheiro. */
export interface Trecho {
  bruto: Bruto;
  de_ms: number;
  ate_ms: number;
}
interface Tempos {
  inicio_ms: number;
  fps: number;
  quantos: number;
}

/** Quantas se guardam (perto de 1 MB cada) e quantas se pedem de cada vez, à frente do que se vê. */
const GUARDADAS = 90;
const DE_CADA_VEZ = 12;
const A_FRENTE = 24;

export const chaveDoTrecho = (t: Trecho) => `${t.bruto.id}|${t.de_ms}|${t.ate_ms}`;

async function descomprimir(b: Uint8Array): Promise<Uint8Array> {
  const s = new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

/** O formato de `camadas_fotogramas` (`src-tauri/src/camadas/mod.rs`). */
export async function lerFotogramas(bytes: ArrayBuffer): Promise<Mascaras[]> {
  const v = new DataView(bytes);
  const [largura, altura, distLargura, distAltura] = [0, 4, 8, 12].map((i) => v.getUint32(i, true));
  const feitas: Promise<Mascaras>[] = [];
  for (let k = 16; k < bytes.byteLength; ) {
    const tamanhos = [k, k + 4, k + 8].map((i) => v.getUint32(i, true));
    k += 12;
    const [assunto, frente, distancia] = tamanhos.map((n) => new Uint8Array(bytes, (k += n) - n, n));
    feitas.push(
      Promise.all([descomprimir(assunto), descomprimir(distancia), frente.length > 0 ? descomprimir(frente) : null]).then(([a, d, f]) => {
        const n = distLargura * distAltura;
        if (a.length !== largura * altura || d.length !== 2 * n || (f && f.length !== n)) throw new Error("máscara incompleta");
        const dist = new Float32Array(n);
        for (let y = 0; y < distAltura; y++) {
          let s = 0;
          for (let i = y * distLargura; i < (y + 1) * distLargura; i++) dist[i] = ((s = (s + d[i] + (d[n + i] << 8)) & 0xffff) / 4095) * 1.5 - 0.25;
        }
        return { largura, altura, assunto: a, distLargura, distAltura, distancia: dist, frente: f };
      }),
    );
  }
  return Promise.all(feitas);
}

/** Que fotograma das máscaras se vê no instante `ms` do bruto (como `Ficheiro::qual`). */
export const qualEm = (t: Tempos, ms: number) => Math.max(0, Math.min(t.quantos - 1, Math.floor(((ms - t.inicio_ms) * t.fps) / 1000 + 0.01)));

export class GuardaDeMascaras {
  private readonly tempos = new Map<string, Tempos | "a_caminho" | "falhou">();
  private readonly prontas = new Map<string, Mascaras>();
  private readonly aCaminho = new Set<string>();

  /** A máscara deste instante, se já cá estiver. Pede o que falta à frente. */
  ver(t: Trecho, ms: number): Mascaras | null {
    const chave = chaveDoTrecho(t);
    const x = this.tempos.get(chave);
    const pedido = { bruto: t.bruto, deMs: t.de_ms, ateMs: t.ate_ms };
    if (!x) {
      this.tempos.set(chave, "a_caminho");
      invoke<Tempos>("camadas_tempos", pedido).then((r) => this.tempos.set(chave, r), () => this.tempos.set(chave, "falhou"));
    }
    if (!x || typeof x === "string") return null;
    const n = qualEm(x, ms);
    const pronta = this.prontas.get(`${chave}|${n}`) ?? null;
    if (pronta) {
      // A mais recente fica no fim: as primeiras são as que saem.
      this.prontas.delete(`${chave}|${n}`);
      this.prontas.set(`${chave}|${n}`, pronta);
    }
    const faltam: number[] = [];
    for (let i = n; i < Math.min(x.quantos, n + A_FRENTE) && faltam.length < DE_CADA_VEZ; i++) {
      const k = `${chave}|${i}`;
      if (!this.prontas.has(k) && !this.aCaminho.has(k)) faltam.push(i);
    }
    if (faltam.length > 0 && this.aCaminho.size < 2 * DE_CADA_VEZ && (!pronta || faltam.length === DE_CADA_VEZ || n + A_FRENTE >= x.quantos)) {
      const chaves = faltam.map((i) => `${chave}|${i}`);
      chaves.forEach((k) => this.aCaminho.add(k));
      invoke<ArrayBuffer>("camadas_fotogramas", { ...pedido, quais: faltam })
        .then(lerFotogramas)
        .then((v) => {
          v.forEach((m, i) => this.prontas.set(chaves[i], m));
          for (const k of this.prontas.keys()) {
            if (this.prontas.size <= GUARDADAS) break;
            this.prontas.delete(k);
          }
        })
        .catch(() => this.tempos.set(chave, "falhou"))
        .finally(() => chaves.forEach((k) => this.aCaminho.delete(k)));
    }
    return pronta;
  }

  /** Depois de se voltar a analisar um plano. */
  esquecer(t: Trecho) {
    const chave = chaveDoTrecho(t);
    this.tempos.delete(chave);
    for (const k of [...this.prontas.keys()]) if (k.startsWith(`${chave}|`)) this.prontas.delete(k);
  }
}

export const mascaras = new GuardaDeMascaras();
