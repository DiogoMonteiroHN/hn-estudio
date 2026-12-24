// Tirar o plano que está por cima de quem fala: no separador Plano, e em «Pedir mudanças». O som não muda; volta a ver-se quem fala.
import type { Edicao } from "../corte/edicaoDoProjecto";
import { medirOsQueCresceram } from "../imagem/estabilizarPlanos";
import { iaPorCimaTirar } from "./api";
import { comPostos } from "./passagens";

export const tirarODeCima = (edicao: Edicao, clipId: string, nome = "Tirar o plano por cima") =>
  edicao.transformar(nome, async (p) => medirOsQueCresceram(p, comPostos(p, await iaPorCimaTirar(p, clipId))));
