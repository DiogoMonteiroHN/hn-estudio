// F2 · A música da peça, na faixa de áudio «m1» da linha do tempo (projecto.ts · Musica): pô-la, mudá-la e tirá-la. Sem ecrã: usam-no o
// separador Som, a escolha da música, o clique que faz o vídeo e «Pedir mudanças».
import type { Faixa, Musica, Projecto } from "./projecto";

const ID_DA_FAIXA = "m1";
export const faixaDaMusica = (p: Projecto) => p.linha_do_tempo.faixas.find((f) => f.id === ID_DA_FAIXA);
const comFaixas = (p: Projecto, faixas: Faixa[]): Projecto => ({ ...p, linha_do_tempo: { ...p.linha_do_tempo, faixas } });

/** Põe a música na faixa m1 (cria-a se não existir), sem tocar nas outras faixas. */
export function porMusica(p: Projecto, musica: Musica): Projecto {
  const f = p.linha_do_tempo.faixas;
  return comFaixas(
    p,
    f.some((x) => x.id === ID_DA_FAIXA)
      ? f.map((x) => (x.id === ID_DA_FAIXA ? { ...x, musica } : x))
      : [...f, { id: ID_DA_FAIXA, tipo: "audio", nome: "Música", clips: [], mudo: false, musica }],
  );
}
export const semMusica = (p: Projecto): Projecto => comFaixas(p, p.linha_do_tempo.faixas.filter((f) => f.id !== ID_DA_FAIXA));
export const comMudo = (p: Projecto, mudo: boolean): Projecto => comFaixas(p, p.linha_do_tempo.faixas.map((f) => (f.id === ID_DA_FAIXA ? { ...f, mudo } : f)));

/** Outra música: a origem, a licença e onde ela começava eram da anterior (ecras/ritmo volta a preenchê-los). */
export const semOrigem = (p: Projecto): Projecto => ({ ...p, ritmo: { ...p.ritmo, origem: null, licenca: null, certificado: null, feito_com_ia: false, inicio_por: null } });

export const mudarMusica = (p: Projecto, m: Partial<Musica>): Projecto => {
  const atual = faixaDaMusica(p)?.musica;
  return atual ? porMusica(p, { ...atual, ...m }) : p;
};
