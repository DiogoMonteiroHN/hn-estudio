# Fase 2 — a IA faz, o Davi decide

Aprovada pelo Diogo a 22/12/2026. A maquete é a referência do ecrã; o endereço e a cópia estão na memória do repo
`bruno-88/claude` (`editor-de-video-proprio-plano-21dez2026.md`).

## Regras do produto
- Quatro sítios: **Hoje · Filmar · Montar · Entregar**. Em Montar: Plano, Luz, Cor, Som, Efeitos, Texto, Capa.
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
| **ecrã** | a moldura nova e os quatro sítios, com os ecrãs que já existem lá dentro | `src/App.tsx`, `src/ecras/base/`, `src/ecras/montar/`, `src/tema/` |
| **ritmo** | música primeiro, batidas, receitas, pasta do Artlist/Envato, som profissional, aberturas e línguas | `src-tauri/src/ritmo/`, `projecto/ritmo.rs`, `src/ecras/ritmo/`, `corte/musica.rs`, `corte/som.rs` |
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
