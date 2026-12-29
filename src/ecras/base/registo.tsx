// REGISTO DOS COMPONENTES — cada frente põe o seu aqui, numa linha, e não mexe na moldura (docs/fase-2.md).
//  • Em Montar: uma linha em NO_MONTAR. Vários no mesmo sítio aparecem pela ordem da lista.
//  • Em «O meu trabalho» (`hoje`), Filmar e Entregar: uma linha em NOS_SITIOS.
// Um sítio sem ninguém mostra um lugar vazio. Um componente que rebente fica sozinho: o resto do editor continua.
import type { ComponentType } from "react";
import { AnalisarBrutos, LegendasDoCorte, SugestoesDoCorte } from "../corte/PrimeiroCorte";
import { BrutosDoProjecto } from "../montar/Brutos";
import { CapaNoMontar } from "../capa/Capa";
import { CorSimples } from "../cor/Cor";
import { DesenharElementos, MotionNoTexto } from "../motion/Motion";
import { MusicaNoSom, SomDaVozNoSom } from "../audio/Audio";
import { CompararVersoes } from "../versoes/CompararVersoes";
import { NestaAula } from "../aula/NestaAula";
import { EstePlano } from "../montar/EstePlano";
import { MontarComIa } from "../montar/MontarComIa";
import { CortesComAMusica, ResumoDosCortes, SeguirAMusica } from "../ritmo/Batidas"; // ritmo
import { EstiloEMusica } from "../ritmo/EstiloEMusica"; // ritmo
import { ChegouDaPasta } from "../ritmo/PastaVigiada"; // ritmo
import { AberturasELinguas } from "../ritmo/AberturasELinguas"; // ritmo
import { GuardarReceita } from "../ritmo/GuardarReceita"; // ritmo
import { VideoTodo } from "../imagem/AcabamentoDoVideo";
import { CorProfissional, VisuaisProntos } from "../imagem/CorProfissional"; // imagem
import { ConferirAntesDeDesmontar } from "../ia/Conferir"; // olhos
import { MontarEmLote } from "../ia/MontarEmLote"; // olhos
import { VerificacaoFinal } from "../ia/VerificacaoFinal"; // olhos
import { EscolhasDaIa, PlanoVistoPelaIa } from "../ia/EscolhasDaIa"; // olhos
import { OQueAIaAprendeu } from "../ia/Aprendido"; // olhos
import { CorteComOSeguinte, OutroPlano } from "../ia/OutroPlano"; // olhos
import { ProcurarPlanos } from "../ia/Procurar"; // olhos
import { TresVersoes } from "../ia/TresVersoes"; // olhos
import { CamarasDaIa, PassagensDaIa, PorCimaDaIa } from "../ia/EntrePlanos"; // olhos
import { EspectadorCritico } from "../ia/Espectador"; // olhos
import { ObjectivoDoVideo } from "../ia/ObjectivoDoVideo"; // olhos
import { PedirMudancas } from "../ia/PedirMudancas"; // olhos
import { VerBrutos } from "../ia/VerBrutos"; // olhos
import { MusicaPormenores } from "../corte/Musica"; // ritmo
import { IdeiasDeTexto, SomParaOObjectivo } from "../ritmo/PorObjectivo"; // ritmo
import { SomDasTransicoes } from "../ritmo/SomDasTransicoes"; // ritmo
import { SomProfissional } from "../ritmo/SomProfissional"; // ritmo
import { EfeitosProfissional, EfeitosSimples, LinhaDosEfeitos } from "../imagem/Efeitos"; // imagem
import { LuzProfissional, LuzSimples } from "../imagem/Luz"; // imagem
import { CamadasProfissional, CamadasSimples } from "../camadas/Camadas"; // camadas
import { ContaDaEnvato } from "../envato/Conta"; // Envato
import { EnvatoNoPlano, EnvatoNoSom } from "../envato/Painel"; // Envato
import { EfeitosEVozes } from "../envato/Sons"; // Envato
import { CadenciaDoVideo } from "../corte/CadenciaDoVideo"; // imagem
import { Estabilizar } from "../imagem/Estabilizar"; // imagem
import { MovimentoProfissional, MovimentoSimples } from "../imagem/MovimentoDeCamara"; // imagem
import { QueParteSeVe } from "../imagem/QueParteSeVe"; // imagem
import { VelocidadeProfissional, VelocidadeSimples } from "../imagem/VelocidadeDoPlano"; // imagem
import { DesenharMarca, MarcaNoTexto } from "../motion/MarcaNoVideo";
import { DesenharPecas, DetalheNoPlano, PecasNoTexto } from "../motion/PecasEntrePartes"; // imagem
import { PassagemProfissional, PassagemSimples } from "../imagem/Passagens"; // imagem
import { CamarasDaAula, CorDaCamara, MesmaAula } from "../camaras/MesmaAula"; // ritmo
import type { NoMontar } from "../montar/contexto";
import type { Passo } from "../montar/aSeguir";
import type { Modo, Separador } from "./separadores";
import type { Projecto } from "../corte/projecto";

/** Os outros sítios do Montar: a coluna da IA e por baixo da linha do tempo (batidas, losangos dos efeitos). */
export type LugarDoMontar = "ia-fez" | "ia-pedir" | "linha-do-tempo";

export type RegistoNoMontar =
  | { onde: Separador; modo: Modo | "ambos"; Componente: ComponentType<NoMontar> }
  /** `primeiro`: sobe ao topo da coluna enquanto o passo seguinte do Davi for esse (ou um desses) (montar/aSeguir.ts). */
  | { onde: LugarDoMontar; modo?: undefined; primeiro?: Passo | Passo[]; grupo?: GrupoDaIa; Componente: ComponentType<NoMontar> };

/**
 * Na coluna da IA há um caminho só, e o resto fica recolhido até se abrir (montar/Montar.tsx):
 * `preparar` está à vista até haver montagem; `propostas` só existe depois dela; `passos` está sempre recolhido.
 */
export type GrupoDaIa = "preparar" | "propostas" | "passos";

export const NO_MONTAR: RegistoNoMontar[] = [
  { onde: "ia-fez", Componente: SeguirAMusica }, // ritmo: conta as batidas e acerta os cortes, sem mostrar nada
  { onde: "ia-fez", Componente: DesenharElementos }, // não mostra nada
  { onde: "ia-fez", Componente: ChegouDaPasta }, // ritmo: só aparece quando chega um ficheiro à pasta vigiada
  { onde: "ia-fez", primeiro: "responder", Componente: MesmaAula }, // ritmo: só quando há vídeos gravados ao mesmo tempo
  { onde: "ia-fez", grupo: "preparar", Componente: ObjectivoDoVideo }, // olhos
  { onde: "ia-fez", grupo: "preparar", Componente: EstiloEMusica }, // ritmo
  { onde: "ia-fez", Componente: MontarComIa }, // ouve, vê e monta de seguida
  { onde: "ia-fez", grupo: "passos", Componente: AnalisarBrutos },
  { onde: "ia-fez", grupo: "passos", Componente: VerBrutos }, // olhos
  { onde: "ia-fez", primeiro: ["responder", "decidir", "rever", "analisar"], Componente: EscolhasDaIa }, // olhos
  { onde: "ia-fez", grupo: "propostas", Componente: CamarasDaIa }, // olhos: só com várias câmaras
  { onde: "ia-fez", grupo: "propostas", Componente: PorCimaDaIa }, // olhos: só com planos por cima de quem fala
  { onde: "ia-fez", grupo: "propostas", Componente: PassagensDaIa }, // olhos: transições, movimentos e o que falta
  { onde: "ia-fez", grupo: "propostas", Componente: TresVersoes }, // olhos
  { onde: "ia-fez", Componente: CompararVersoes }, // o sítio de as comparar: só se vê quando se pede
  { onde: "ia-fez", primeiro: "decidir", grupo: "passos", Componente: SugestoesDoCorte },
  { onde: "ia-pedir", Componente: PedirMudancas }, // olhos
  { onde: "plano", modo: "simples", Componente: NestaAula }, // só em vídeos longos
  { onde: "plano", modo: "simples", Componente: EstePlano },
  { onde: "plano", modo: "simples", Componente: OutroPlano }, // olhos
  { onde: "plano", modo: "simples", Componente: PlanoVistoPelaIa }, // olhos
  { onde: "plano", modo: "simples", Componente: QueParteSeVe }, // imagem: só quando o bruto não tem a forma do vídeo
  { onde: "plano", modo: "simples", Componente: Estabilizar }, // imagem
  { onde: "plano", modo: "simples", Componente: MovimentoSimples }, // imagem
  { onde: "plano", modo: "simples", Componente: VelocidadeSimples }, // imagem
  { onde: "plano", modo: "simples", Componente: DetalheNoPlano }, // imagem
  { onde: "plano", modo: "profissional", Componente: CorteComOSeguinte }, // olhos
  { onde: "plano", modo: "profissional", Componente: MovimentoProfissional }, // imagem
  { onde: "plano", modo: "profissional", Componente: VelocidadeProfissional }, // imagem
  { onde: "plano", modo: "profissional", Componente: CadenciaDoVideo }, // imagem
  { onde: "plano", modo: "simples", Componente: ProcurarPlanos }, // olhos
  { onde: "plano", modo: "simples", Componente: EnvatoNoPlano }, // Envato: escondida
  { onde: "plano", modo: "simples", Componente: CamarasDaAula }, // ritmo
  { onde: "plano", modo: "simples", Componente: BrutosDoProjecto },
  { onde: "luz", modo: "simples", Componente: CamadasSimples }, // camadas
  { onde: "luz", modo: "simples", Componente: LuzSimples }, // imagem
  { onde: "luz", modo: "profissional", Componente: CamadasProfissional }, // camadas
  { onde: "luz", modo: "profissional", Componente: LuzProfissional }, // imagem
  { onde: "cor", modo: "simples", Componente: VisuaisProntos }, // imagem
  { onde: "cor", modo: "simples", Componente: CorSimples },
  { onde: "cor", modo: "simples", Componente: CorDaCamara }, // ritmo: só com várias câmaras
  { onde: "cor", modo: "simples", Componente: VideoTodo }, // imagem
  { onde: "cor", modo: "profissional", Componente: CorProfissional }, // imagem
  { onde: "efeitos", modo: "simples", Componente: PassagemSimples }, // imagem
  { onde: "efeitos", modo: "simples", Componente: EfeitosSimples }, // imagem
  { onde: "efeitos", modo: "profissional", Componente: PassagemProfissional }, // imagem
  { onde: "efeitos", modo: "profissional", Componente: EfeitosProfissional }, // imagem
  { onde: "linha-do-tempo", Componente: LinhaDosEfeitos }, // imagem
  { onde: "linha-do-tempo", Componente: DesenharPecas }, // imagem: não mostra nada
  { onde: "linha-do-tempo", Componente: DesenharMarca }, // não mostra nada
  { onde: "som", modo: "simples", Componente: SomParaOObjectivo }, // ritmo
  { onde: "som", modo: "simples", Componente: SomDaVozNoSom },
  { onde: "som", modo: "simples", Componente: MusicaNoSom },
  { onde: "som", modo: "simples", Componente: EfeitosEVozes }, // Envato: só aparece quando há algum
  { onde: "som", modo: "simples", Componente: EnvatoNoSom }, // Envato: escondida
  { onde: "som", modo: "simples", Componente: CortesComAMusica }, // ritmo
  { onde: "som", modo: "simples", Componente: SomDasTransicoes }, // ritmo
  { onde: "som", modo: "profissional", Componente: SomProfissional }, // ritmo
  { onde: "som", modo: "profissional", Componente: MusicaPormenores }, // ritmo
  { onde: "linha-do-tempo", Componente: ResumoDosCortes }, // ritmo
  { onde: "texto", modo: "simples", Componente: IdeiasDeTexto }, // ritmo
  { onde: "texto", modo: "simples", Componente: PecasNoTexto }, // imagem
  { onde: "texto", modo: "simples", Componente: MotionNoTexto },
  { onde: "texto", modo: "simples", Componente: MarcaNoTexto },
  { onde: "texto", modo: "simples", Componente: LegendasDoCorte },
  { onde: "capa", modo: "simples", Componente: CapaNoMontar },
];

/** `projecto` e `caminho` só existem no Entregar, com um projecto aberto. A peça escolhida lê-se de `useNavegacao()`. */
export interface NoSitio {
  projecto?: Projecto;
  caminho?: string;
}

/** `fim`: no Entregar, depois dos passos (o que se faz com o vídeo já entregue). Sem isso, fica antes deles. */
export const NOS_SITIOS: { onde: "hoje" | "filmar" | "entregar"; fim?: boolean; Componente: ComponentType<NoSitio> }[] = [
  { onde: "hoje", Componente: MontarEmLote }, // olhos
  { onde: "hoje", Componente: OQueAIaAprendeu }, // olhos
  { onde: "hoje", Componente: ContaDaEnvato }, // Envato: só para quem o Hub deixar
  { onde: "filmar", Componente: ConferirAntesDeDesmontar }, // olhos
  { onde: "entregar", Componente: VerificacaoFinal }, // olhos
  { onde: "entregar", Componente: EspectadorCritico }, // olhos
  { onde: "entregar", fim: true, Componente: AberturasELinguas }, // ritmo
  { onde: "entregar", fim: true, Componente: GuardarReceita }, // ritmo
];
