# Camadas — pessoa e fundo tratados à parte

Pedido do Diogo, 22/12/2026. O ensaio e o porquê de cada modelo estão em `docs/camadas-ensaio.md`; aqui está o que se construiu.

## Estado
| Passo | O que é | Estado |
|---|---|---|
| 1 | Análise guardada por plano, aviso quando falha, desfocar o fundo, luz separada em Pessoa e Fundo | feito; por provar com brutos do Davi e com placa gráfica |
| 2 | Texto por trás da pessoa; mesa contra mãos | por fazer |
| 3 | Várias luzes por camada, máscaras entre camadas, foco com keyframes | por fazer |

## Como funciona
1. **Separar** (separador Luz). Na primeira vez descarrega os modelos (149 MB) e confere-os. A análise corre **noutro processo** do mesmo
   programa (`hn-estudio --camadas`), abaixo da prioridade normal e na fila das tarefas pesadas: se um controlador de placa gráfica rebentar,
   cai esse processo e não o editor.
2. **Placa gráfica:** só se houver uma dedicada. Cada modelo prova primeiro que dá os mesmos números na placa e no processador; senão, processador. Se o
   processo falhar com a placa, repete-se sem ela e não se volta a tentar até fechar o editor. `HN_PLACA=0` desliga.
3. **O que se guarda** (`camadas/ficheiro.rs`): por fotograma, a máscara da pessoa e a distância, comprimidas sem perdas, na cache deste computador
   (1,1 a 1,6 MB por segundo de vídeo; acima de 4 GB saem as mais antigas). No projecto fica só o que se escolheu. Se faltar ao exportar, refaz-se.
4. **Juntar** (`camadas/juntar.rs` e `src/ecras/camadas/motor.ts`): as mesmas contas na exportação e no visor, com os mesmos números. Entra depois da luz
   oval e antes dos efeitos.

## O aviso de falha
- **Má** (não se usa, fica a luz oval): ninguém no plano, os dois modelos a verem coisas diferentes, ou o recorte a saltar.
- **Fraca** (usa-se, com aviso): treme um pouco, ou não há certeza de quem é a pessoa (uma aula com público).
- Se só falha um bocado do plano, as camadas apagam-se aí e voltam depois.

## Medido (4 núcleos a 2,1 GHz, sem placa, 22/12/2026)
| O quê | Resultado |
|---|---|
| Separar | 9,5 s por segundo de vídeo a 25 imagens por segundo |
| Coincide com a referência | cabelo solto 98,0 % |
| Tremer no bordo, cabelo solto | 2,7 % (o ensaio dava 2,2 %; agora apanha fios soltos) |
| Visor contra exportação, na carta de cores | média 0,002 a 0,3 em 255, pior ponto 1 a 7 |
| Exportar 3 s com camadas, 1280×720 | 5,2 a 5,7 s |

**Auréola clara à volta da cabeça:** corrigida. A máscara encosta ao contorno pela cor da pessoa e do fundo ali ao lado (`encostar`, em
`camadas/analisar.rs`), e o fundo claro deixou de sobrar. A da mão com o frasco é do passo 2.

## Travas
- Nenhum ambiente põe cor na pessoa. A força multiplica os três canais pelo mesmo número. No Profissional, dar cor à luz da pessoa avisa sempre.
- A cor no fundo só entra no fundo.

## Limites
- Um plano até 3 minutos. Acima de 30 imagens por segundo analisa-se uma em cada duas.
- A tocar, o visor pode mostrar o bordo uma imagem atrasado enquanto as máscaras chegam; parado e no vídeo está certo.
- Numa aula, o público conta como pessoa até ao passo 2.

## 🔴 O que se acerta com os brutos do Davi
Os limites do aviso (`TROCA_*`, `ACORDO`, `SEM_ACORDO` em `analisar.rs`), que saíram de sete cenas; a força dos três ambientes (`valores.ts`) em S-Log3
já convertido; e o tempo e a memória no computador dele, com e sem placa.

## Voltar a ensaiar
`src-tauri/src/camadas/ensaio.rs` corre a análise e a exportação num vídeo à escolha (o comando está no topo do ficheiro).
`node scripts/comparar-imagem/comparar.mjs` compara o visor com a exportação.
