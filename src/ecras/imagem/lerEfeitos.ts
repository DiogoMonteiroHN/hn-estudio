// Imagem · Lê o que o Rust manda sobre os efeitos: o que se desenha em cada fotograma e as folhas. Formatos em
// `imagem/mod.rs` (`quadros_para_o_visor`, `folha_para_o_visor`).
import type { Desenho, Folha, LuzNoQuadro, Plana, Quadro } from "./motor";

export interface QuadrosDoClip {
  /** Chaves das folhas que este clip usa. */
  folhas: string[];
  quadros: Quadro[];
  /** Quantos dos primeiros são de antes do princípio do clip (numa passagem). */
  antes: number;
}

export function lerQuadros(bytes: ArrayBuffer): QuadrosDoClip {
  const tamanho = new DataView(bytes).getUint32(0, true);
  const { folhas, imagens, antes } = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, tamanho))) as { folhas: string[]; imagens: number; antes: number };
  const v = new Float32Array(bytes, 4 + tamanho);
  let k = 0;
  const plana = () => Array.from(v.subarray(k, (k += 6))) as unknown as Plana;
  const quadros = Array.from({ length: imagens }, (): Quadro => {
    const tem = v[k++] === 1;
    const base = plana();
    const posicoes = v[k++];
    const antesDoRasto = plana();
    const comLuz = v[k++] === 1;
    const m = plana();
    const [forca, escurecer, suavidade, r, g, b, ux, uy, visivel] = v.subarray(k, (k += 9));
    const luz: LuzNoQuadro | null = comLuz ? { m, forca, escurecer, suavidade, cor: [r, g, b], unha: [ux, uy], visivel } : null;
    const desenhos = Array.from({ length: v[k++] }, (): Desenho => {
      const [folha, opacidade, mistura, nivel, amostras, camada] = v.subarray(k, (k += 6));
      return { folha: folhas[folha], opacidade, mistura, nivel, amostras, camada, de: plana(), ate: plana() };
    });
    return { base: tem ? base : null, rasto: posicoes > 0 ? { de: antesDoRasto, posicoes } : null, luz, desenhos };
  });
  if (k !== v.length) throw new Error("lista de efeitos incompleta");
  return { folhas, quadros, antes };
}

export function lerFolha(bytes: ArrayBuffer): Folha {
  const [largura, altura, quantos] = new Uint32Array(bytes, 0, 3);
  let k = 12;
  const niveis = Array.from({ length: quantos }, (_, n) => {
    const t = (largura >> n) * (altura >> n) * 4;
    return new Uint8Array(bytes, (k += t) - t, t);
  });
  if (k !== bytes.byteLength) throw new Error("folha incompleta");
  return { largura, altura, niveis };
}
