// O projecto da peça escolhida: abre o deste computador, traz o do Hub ou começa um. Vinha do ecrã Corte (F1 e F3);
// a lógica do Hub é a mesma, só mudou de sítio.
import { useEffect, useRef, useState } from "react";
import { ficheirosExistem } from "../corte/api";
import { destinoDoProjecto } from "../corte/destino";
import { esperarGravacao, projectoAAbrir, projectoAbrir, projectoCaminhoPorOmissao, projectoNovo, useProjecto, type Projecto } from "../corte/projecto";
import { useNavegacao, type Navegacao } from "../base/navegacao";
import { ENSAIO } from "../base/ensaio";
import type { PecaNaFila } from "../base/tipos";
import {
  ABRIR_DO_HUB,
  AINDA_NAO_ABRE,
  enviarAoSair,
  ePecaDoHub,
  lembrarProjectoDaPeca,
  noHubDaPeca,
  projectoDaPeca,
  quando,
  trazerDoHub,
  verificarNoHub,
} from "../inicio/guardado"; // F3

const CHAVE_ULTIMO = "hn-estudio.corte.ultimo-projecto";

export function lerUltimo(): string | null {
  try {
    return localStorage.getItem(CHAVE_ULTIMO);
  } catch {
    return null;
  }
}
function guardarUltimo(caminho: string) {
  try {
    localStorage.setItem(CHAVE_ULTIMO, caminho);
  } catch {
    /* sem armazenamento: só não se lembra do último */
  }
}

const ABRIR = "hn:abrir-projecto";
/** Abre outro projecto no Montar, de qualquer sítio. Larga a peça que estava escolhida: com ela, «Exportar» ia buscar o projecto da peça. */
export function abrirNoMontar(nav: Navegacao, caminho: string) {
  guardarUltimo(caminho);
  nav.mudarAEditar(false);
  nav.ir("montar", null);
  window.dispatchEvent(new CustomEvent<string>(ABRIR, { detail: caminho }));
}

export function useProjectoDaPeca() {
  const [caminho, setCaminho] = useState<string | null>(null);
  const [inicial, setInicial] = useState<Projecto | null>(null);
  const { projecto, alterar, estado, gravarAgora } = useProjecto(caminho, inicial);
  const [erro, setErro] = useState<string | null>(null);
  /** O destino da peça não se reconheceu e o projecto ficou com o de omissão (o cabeçalho avisa). */
  const [avisoDestino, setAvisoDestino] = useState<string | null>(null);
  const nav = useNavegacao();

  /** Só vale o último pedido de abrir ou criar: um mais lento não pode trocar o projecto por baixo. */
  const pedido = useRef(0);
  const [aAbrir, setAAbrir] = useState(() => !!(nav.peca || lerUltimo())); // o efeito de entrada abre já a seguir

  const abrirCaminho = async (pedida: string) => {
    const vez = ++pedido.current;
    setAAbrir(true);
    setErro(null);
    try {
      const c = ENSAIO ? await projectoAAbrir(pedida) : pedida;
      // Uma gravação ainda a acabar (saiu-se do Montar e voltou-se logo) daria a versão antiga.
      await esperarGravacao(c);
      const p = await projectoAbrir(c);
      if (vez !== pedido.current) return; // entretanto pediu-se outro projecto
      setAvisoDestino(null);
      setCaminho(c);
      setInicial(p);
      guardarUltimo(c);
    } catch (e) {
      if (vez !== pedido.current) return;
      setErro(String(e));
      // O que está à vista continua a ser o último: «Exportar» vai buscá-lo por aí.
      if (caminho) guardarUltimo(caminho);
    } finally {
      if (vez === pedido.current) setAAbrir(false);
    }
  };

  const criar = async (titulo: string, peca?: PecaNaFila | null) => {
    const vez = ++pedido.current;
    setAAbrir(true);
    setErro(null);
    try {
      // O destino vem da peça (o 1.º dos destinos dela); sem peça, ou se não se reconhecer, fica o de omissão.
      const daPeca = peca?.destinos?.[0] ?? null;
      const { destino, reconhecido } = destinoDoProjecto(daPeca);
      const aviso =
        peca && !reconhecido
          ? daPeca
            ? `O destino da peça («${daPeca}») não está na tabela; ficou ${destino.nome}. Muda-o aqui se não for este.`
            : `A peça não diz para onde vai; ficou ${destino.nome}. Muda-o aqui se não for este.`
          : null;
      const novo = await projectoNovo(titulo || "Peça sem título", destino);
      const p = peca ? { ...novo, peca: { ...novo.peca, id_hub: peca.id, marca: peca.marca ?? null } } : novo;
      const c = await projectoCaminhoPorOmissao(p.id);
      if (vez !== pedido.current) return; // entretanto pediu-se outro projecto
      if (peca) lembrarProjectoDaPeca(peca.id, c);
      setAvisoDestino(aviso);
      setCaminho(c);
      setInicial(p);
      guardarUltimo(c);
    } catch (e) {
      if (vez === pedido.current) setErro(String(e));
    } finally {
      if (vez === pedido.current) setAAbrir(false);
    }
  };

  /** Não se sabe se a peça já tem projecto no Hub (sem rede ou sem sessão): pergunta-se antes de começar outro. */
  const [semSaber, setSemSaber] = useState<{ peca: PecaNaFila; titulo: string; motivo: string } | null>(null);

  /** O projecto de uma peça que não o tem neste computador: o que está no Hub ou, se não houver, um novo. */
  const procurarOuCriar = async (peca: PecaNaFila) => {
    const vez = ++pedido.current;
    setSemSaber(null);
    if (!ePecaDoHub(peca.id)) return criar(peca.titulo, peca);
    setAAbrir(true);
    setErro(null);
    try {
      const noHub = await noHubDaPeca(peca.id);
      if (vez !== pedido.current) return;
      if (!noHub) return await criar(peca.titulo, peca);
      if (!ABRIR_DO_HUB) {
        const quem = noHub.quem ? ` por ${noHub.quem}` : "";
        setSemSaber({
          peca,
          titulo: `Esta peça já tem um projecto, guardado no Hub a ${quando(noHub.em)}${quem}.`,
          motivo: `${AINDA_NAO_ABRE} Continua no computador onde foi gravado.`,
        });
        setAAbrir(false);
        return;
      }
      const t = await trazerDoHub(peca.id, noHub.ficheiro_id, null);
      if (vez === pedido.current) await abrirCaminho(t.caminho);
    } catch (e) {
      if (vez !== pedido.current) return;
      setSemSaber({ peca, titulo: "Não consegui ver se esta peça já tem um projecto guardado no Hub.", motivo: String(e) });
      setAAbrir(false);
    }
  };

  // Ao entrar no Montar: a peça escolhida na fila abre o projecto dela (o deste computador ou, se não houver, o que
  // está na pasta da peça no Hub); uma peça sem projecto começa um com o título e o id dela. Sem peça, reabre o último.
  // Abre-se sempre do disco: outro ecrã (Capa, F4) pode ter gravado entretanto.
  useEffect(() => {
    const peca = nav.peca;
    setSemSaber(null);
    if (peca) {
      const daqui = peca.projecto ?? projectoDaPeca(peca.id);
      const vez = ++pedido.current;
      const existe = daqui ? esperarGravacao(daqui).then(() => ficheirosExistem([daqui])) : Promise.resolve([false]);
      void existe
        .catch(() => [true]) // não se conseguiu ver: abrir diz porquê
        .then(([sim]) => {
          if (vez !== pedido.current) return;
          return daqui && sim ? abrirCaminho(daqui) : procurarOuCriar(peca);
        });
    } else {
      const u = lerUltimo();
      if (u) void abrirCaminho(u);
    }
  }, [nav.peca?.id, nav.peca?.projecto]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sem peça nem antes nem depois, a entrada de cima não dá pela mudança.
  const abrir = useRef(abrirCaminho);
  abrir.current = abrirCaminho;
  useEffect(() => {
    const ouvir = (e: Event) => void abrir.current((e as CustomEvent<string>).detail);
    window.addEventListener(ABRIR, ouvir);
    return () => window.removeEventListener(ABRIR, ouvir);
  }, []);

  // O projecto guarda-se sozinho na pasta da peça (F3): ao abrir vê-se se o do Hub é o mesmo; ao sair segue o que falta.
  // Pelo `inicial`, que muda no mesmo passo que o caminho (o `projecto` ainda é o anterior por um instante).
  const pecaDoProjecto = inicial?.peca.id_hub ?? null;
  const gravado = !!projecto && projecto.id === inicial?.id && projecto.revisao > 0;
  useEffect(() => {
    if (!caminho || !pecaDoProjecto || !gravado) return;
    void verificarNoHub(caminho, pecaDoProjecto);
    return () => enviarAoSair(caminho, pecaDoProjecto);
  }, [caminho, pecaDoProjecto, gravado, inicial]);

  // Um projecto novo grava logo, para ficar no disco desde o primeiro segundo.
  useEffect(() => {
    if (projecto && projecto.revisao === 0) alterar((p) => p);
  }, [projecto?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    // Ao trocar de projecto, o anterior ainda cá está por um instante: não se mostra com o caminho do novo.
    projecto: caminho && projecto?.id === inicial?.id ? projecto : null,
    caminho,
    alterar,
    estado,
    gravarAgora,
    erro,
    aAbrir,
    avisoDestino,
    esquecerAvisoDestino: () => setAvisoDestino(null),
    abrirCaminho,
    /** Mantém a ligação à peça escolhida na fila, se houver. */
    criar: (titulo: string) => criar(titulo, nav.peca),
    pecaDoProjecto,
    semSaber: semSaber && {
      ...semSaber,
      tentar: () => void procurarOuCriar(semSaber.peca),
      comecarNovo: () => {
        setSemSaber(null);
        void criar(semSaber.peca.titulo, semSaber.peca);
      },
    },
  };
}
