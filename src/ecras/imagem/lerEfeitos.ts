// Imagem · Lê o que o Rust manda sobre os efeitos: o que se desenha em cada fotograma e as folhas. Formatos em
// `imagem/mod.rs` (`quadros_para_o_visor`, `folha_para_o_visor`).
import type { CamadasNoQuadro } from "../camadas/motor";
import type { Correccao } from "./firme";
import type { Desenho, Folha, LuzNoQuadro, Plana, Quadro } from "./motor";

export interface QuadrosDoClip {
  /** Chaves das folhas que este clip usa. */
  folhas: string[];
  quadros: Quadro[];
  /** Quantos dos primeiros são de antes do princípio do clip (numa passagem). */
  antes: number;
  /** Num plano estabilizado: a correcção de cada fotograma do bruto, e qual delas já vai em cada um dos `quadros`. */
  estavel: Correccao[];
  corrigido: number[];
}

export function lerQuadros(bytes: ArrayBuffer): QuadrosDoClip {
  const tamanho = new DataView(bytes).getUint32(0, true);
  const { folhas, imagens, antes, estavel = [], corrigido = [] } = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, tamanho))) as { folhas: string[]; imagens: number; antes: number; estavel?: Correccao[]; corrigido?: number[] };
  const v = new Float32Array(bytes, 4 + tamanho);
  let k = 0;
  const plana = () => Array.from(v.subarray(k, (k += 6))) as unknown as Plana;
  const lerCamadas = (): CamadasNoQuadro => {
    const ms = v[k++];
    const m = plana();
    const [quanto, desfocar, onde_esta, pouco, muito, quantas] = v.subarray(k, (k += 6));
    const luzes = Array.from({ length: quantas }, () => {
      const [camada, tipo, forca, r, g, b] = v.subarray(k, (k += 6));
      const mancha = plana();
      const [suavidade, dx, dy, relevo] = v.subarray(k, (k += 4));
      return { camada, tipo, forca, cor: [r, g, b] as [number, number, number], m: mancha, suavidade, para: [dx, dy] as [number, number], relevo };
    });
    const comFoco = v[k++] === 1;
    const [onde, abertura, na_pessoa, fino, medio, largo] = comFoco ? v.subarray(k, (k += 6)) : [0, 0, 0, 0, 0, 0];
    return { ms, m, quanto, desfocar, onde_esta, desvios: [pouco, muito], luzes, foco: comFoco ? { onde, abertura, na_pessoa, desvios: [fino, medio, largo] } : null };
  };
  const quadros = Array.from({ length: imagens }, (): Quadro => {
    const tem = v[k++] === 1;
    const base = plana();
    const posicoes = v[k++];
    const antesDoRasto = plana();
    const comLuz = v[k++] === 1;
    const m = plana();
    const [forca, escurecer, suavidade, r, g, b, ux, uy, visivel] = v.subarray(k, (k += 9));
    const luz: LuzNoQuadro | null = comLuz ? { m, forca, escurecer, suavidade, cor: [r, g, b], unha: [ux, uy], visivel } : null;
    const comCena = v[k++] === 1;
    const oval = plana();
    const [meiaLargura, meiaAltura, quantaCena, onde, acesa] = v.subarray(k, (k += 5));
    const separacao: CamadasNoQuadro | null = v[k++] === 1 ? lerCamadas() : null;
    const desenhos = Array.from({ length: v[k++] }, (): Desenho => {
      const [folha, opacidade, mistura, nivel, amostras, camada] = v.subarray(k, (k += 6));
      const [de, ate] = [plana(), plana()];
      const [em, inverter, suavizar] = v.subarray(k, (k += 3));
      return { folha: folhas[folha], opacidade, mistura, nivel, amostras, camada, de, ate, mascara: em < 0 ? null : { camada: em, inverter: inverter === 1, suavizar } };
    });
    return { base: tem ? base : null, rasto: posicoes > 0 ? { de: antesDoRasto, posicoes } : null, luz, cena: comCena ? { m: oval, caixa: [meiaLargura, meiaAltura], forca: quantaCena, onde, acesa } : null, separacao, desenhos };
  });
  if (k !== v.length) throw new Error("lista de efeitos incompleta");
  return { folhas, quadros, antes, estavel, corrigido };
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
