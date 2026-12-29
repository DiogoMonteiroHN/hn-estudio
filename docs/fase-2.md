# Fase 2 — a IA faz, o Davi decide

Aprovada pelo Diogo a 22/12/2026. A maquete é a referência do ecrã; o endereço e a cópia estão na memória do repo
`bruno-88/claude` (`editor-de-video-proprio-plano-21dez2026.md`).

## Regras do produto
- Quatro sítios, hoje dentro dos módulos do Estúdio (`docs/funcoes.md`, no fim): **O meu trabalho** (era Hoje) **· Filmar · Montar · Entregar**. Em Montar: Plano, Luz, Cor, Som, Efeitos, Texto, Capa.
- Abre sempre em **Simples**; as ferramentas pesadas só aparecem em **Profissional**, por separador.
- **Tema claro** por omissão; o escuro é escolha do utilizador.
- A IA monta sozinha, mas **a palavra final é do Davi**: cada escolha diz o que viu, ouviu e fez, e desfaz-se ou
  tranca-se. O que ele mudou ou trancou, a IA não volta a mexer. Nada se entrega sem ele carregar em «Aprovo».
- Sem chave, sem rede ou com recusa da IA, o editor continua a funcionar à mão e di-lo numa frase.
- O que se vê no visor é o que sai no vídeo exportado.
- Avisar quando há imagem feita por IA (rótulo antes de publicar).

## Quem faz o quê
| Frente | Trata de | Ficheiros dela |
|---|---|---|
| **olhos** | ver os brutos, decisões, pedidos por palavras, conferir antes de desmontar, montar em lote, aprender, procurar, verificação final | `src-tauri/src/ia/`, `projecto/ia.rs`, `src/ecras/ia/` |
| **ecrã** | a moldura dos módulos e os sítios, com os ecrãs que já existem lá dentro | `src/App.tsx`, `src/ecras/base/`, `src/ecras/montar/`, `src/tema/` |
| **ritmo** | música primeiro, batidas, receitas, pasta vigiada (Envato e outros ficheiros), som profissional, aberturas e línguas | `src-tauri/src/ritmo/`, `projecto/ritmo.rs`, `src/ecras/ritmo/`, `corte/musica.rs`, `corte/som.rs` |
| **Envato** | procurar, ouvir, licenciar e gerar na Envato, e os efeitos e vozes por cima do vídeo | `src/ecras/envato/`, `hub/envato.rs`, `corte/sons.rs`, `docs/hub.md` |
| **imagem** | cor profissional e gráficos, luz, efeitos com camadas e keyframes, no visor e na exportação | `src-tauri/src/imagem/`, `projecto/imagem.rs`, `src/ecras/imagem/`, `corte/cor.rs` |

Ficheiros de todos (`corte/exportar.rs`, `Visor.tsx`, `lib.rs`, `projecto/modelo.rs`, `projecto.ts`, `e2e/testes.mjs`):
alterações pequenas, em commits só delas, depois de `git fetch` e de ler o que lá está.

## Onde se encontram
- `olhos` escreve `ia.planos` e `ia.decisoes`; `imagem` lê `foco` para seguir a unha; `ritmo` lê os planos e as batidas.
- `ecrã` dá um sítio a cada separador. Cada frente entrega um componente do separador dela, sem mexer na moldura.
- Os campos partilhados do projecto já existem (`docs/projecto.md`). Campo novo: `serde(default)`, nos dois lados e no
  documento, no mesmo commit.
- Campo que mude o vídeo final entra também na `assinatura` de `src/ecras/entregar/entrega.ts`; se não, o Davi pode
  entregar um vídeo antigo sem o editor avisar.

## Como se põe um componente no ecrã
Uma linha em `src/ecras/base/registo.tsx`; na moldura (`src/App.tsx`, `src/ecras/montar/`) não se mexe.

**Em Montar**, na lista `NO_MONTAR`:

```tsx
{ onde: "cor", modo: "profissional", Componente: CorProfissional }, // imagem
```

- `onde`: um separador (`plano`, `luz`, `cor`, `som`, `efeitos`, `texto`, `capa`), a coluna da IA (`ia-fez` é «O que a IA
  fez», `ia-pedir` é «Pedir mudanças») ou `linha-do-tempo` (por baixo dela: batidas, losangos dos efeitos).
- `modo` (só nos separadores): `simples`, `profissional` ou `ambos`. Vários no mesmo sítio aparecem pela ordem da lista.
- Na coluna da IA, `primeiro: "decidir"` (ou uma lista de passos) faz o cartão subir ao topo enquanto o passo seguinte for esse. O passo
  (`importar`, `analisar`, `decidir`, `ver`, ou `rever` se foi a IA a montar) sai de `src/ecras/montar/aSeguir.ts` e está escrito em cima, a rosa. Um cartão que já
  fez o que tinha a fazer encolhe para uma linha: a coluna mostra o que falta, não tudo o que há.
- Sem ninguém registado aparece um lugar vazio com uma frase; sai sozinho quando se regista o primeiro.
- O componente recebe `NoMontar` (`src/ecras/montar/contexto.tsx`): `projecto`, `caminho`, `alterar`, `edicao`, `clip` (o
  plano debaixo do cursor), `pecaId`, `vistaDaCor`. **Não abre nem grava o projecto: já está aberto, e é o mesmo em todos os
  separadores.** O que deve entrar no «Desfazer» muda-se com `edicao.editar("Nome", f)`; o resto com `alterar(f)`.
  O que ele repõe está em `src/ecras/corte/edicao.ts`: a linha do tempo, as correcções das legendas e as sugestões
  (`fatiaDe`) e, por área, a música, a receita, o estilo das legendas, o som e a imagem (`AREAS`). Área nova: uma linha em
  `AREAS`. Uma conta feita no Rust que devolve o projecto mudado: `edicao.transformar("Nome", f)`.
- Os planos mantêm o id quando se monta outra vez, por isso podem guardar-se coisas por `clip_id`.
- O visor já está ao meio: não se põe outro. Para o mover ou saber onde está, `src/ecras/corte/visorEventos.ts`. Para pôr
  outra coisa no lugar dele enquanto o separador está aberto (como a Capa), embrulha-se em `<NoPalco>`.
- A coluna tem entre 300 e 360 px. Os testes falham se alguma coisa sair para o lado.

**Em «O meu trabalho» (`hoje`), Filmar e Entregar**, na lista `NOS_SITIOS`: `{ onde: "hoje", Componente: MontarEmLote }`. No Entregar recebe
`projecto` e `caminho`; a peça escolhida lê-se de `useNavegacao()`.

**Ir para um sítio:** `useNavegacao().ir("montar/cor", peca)`. Os nomes antigos (`corte`, `audio`, `motion`…) ainda servem.
Um componente que rebente mostra um aviso no lugar dele e o resto do editor continua a funcionar.

**Cores e medidas:** as variáveis de `src/tema/tema.css` (claro e escuro), `Botao`, `Cartao` e `Interruptor` de
`src/ecras/base/componentes.tsx`, e a classe `segmentos` para escolher uma de duas ou três opções.
