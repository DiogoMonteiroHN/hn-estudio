# Camadas — pessoa e fundo tratados à parte

Pedido do Diogo, 22/12/2026. O ensaio e o porquê de cada modelo estão em `docs/camadas-ensaio.md`; aqui está o que se construiu.

## Estado
| Passo | O que é | Estado |
|---|---|---|
| 1 | Análise guardada por plano, aviso quando falha, desfocar o fundo, luz separada em Pessoa e Fundo | feito; por provar com brutos do Davi e com placa gráfica |
| 2 | Texto por trás da pessoa; mãos contra a mesa; o público de uma aula à parte | feito; por provar com brutos do Davi |
| 3 | Várias luzes por camada, máscaras entre camadas, foco com keyframes | feito; por provar com brutos do Davi |

## Como funciona
1. **Separar** (separador Luz). Na primeira vez descarrega os modelos (149 MB) e confere-os. A análise corre **noutro processo** do mesmo
   programa (`hn-estudio --camadas`), abaixo da prioridade normal e na fila das tarefas pesadas: se um controlador de placa gráfica rebentar,
   cai esse processo e não o editor.
2. **Placa gráfica:** só se houver uma dedicada. Cada modelo prova primeiro que dá os mesmos números na placa e no processador; senão, processador. Se o
   processo falhar com a placa, repete-se sem ela e não se volta a tentar até fechar o editor. `HN_PLACA=0` desliga.
3. **O que se guarda** (`camadas/ficheiro.rs`): por fotograma, a máscara da pessoa e a distância, comprimidas sem perdas, na cache deste computador
   (1,1 a 1,6 MB por segundo de vídeo; acima de 4 GB saem as mais antigas). No projecto fica só o que se escolheu. Se faltar ao exportar, refaz-se.
4. **Mãos e mesa** (`camadas/mesa.rs`): se não houver ninguém no plano, procura-se uma superfície plana na distância. O que está acima dela são as mãos e
   os objectos. Um objecto baixo passa devagar de uma camada para a outra, para não saltar quando a mão sai.
5. **Quem está à frente:** se as pessoas do plano estiverem em dois grupos bem separados pela distância, o mais perto é uma camada à parte. Um braço
   esticado para a câmara não conta como outra pessoa.
6. **Efeitos numa só camada** (`Camada.mascara`): por trás da pessoa, só nela, ou só em quem está à frente; ao contrário e com o bordo suave. O que passa
   por trás desenha-se no fundo sozinho, já iluminado e desfocado, e a pessoa põe-se por cima. Vale para os efeitos e para o «Título grande».
   A abertura, o nome e o fecho da marca, e as legendas, ficam sempre por cima.
7. **Foco** (`Separacao.foco`): cada ponto desfoca conforme a distância a que está do que se escolheu. Uma marca é «na pessoa», «no fundo» ou um ponto
   do vídeo; com duas ou mais, passa de uma para a outra. «Na pessoa» deixa-a **toda** nítida, do ombro à ponta da unha. Desligado, fica só o
   «Desfocar o fundo».
8. **Luzes:** até 8 por plano, as que se quiser em cada camada.
9. **Juntar** (`camadas/juntar.rs` e `src/ecras/camadas/motor.ts`): as mesmas contas na exportação e no visor, com os mesmos números. Entra depois da luz
   oval e antes dos efeitos.

## O aviso de falha
- **Má** (não se usa, fica a luz oval): ninguém no plano nem uma mesa com alguma coisa em cima, os dois modelos a verem coisas diferentes, ou o recorte a saltar.
- **Fraca** (usa-se, com aviso): treme um pouco, ou não há certeza de quem é a pessoa (uma aula com público).
- Se só falha um bocado do plano, as camadas apagam-se aí e voltam depois.

## Medido (4 núcleos a 2,1 GHz, sem placa, 22/12/2026)
| O quê | Resultado |
|---|---|
| Separar | 9,5 s por segundo de vídeo a 25 imagens por segundo |
| Coincide com a referência | cabelo solto 98,0 % |
| Imagem que troca de camada, mãos na mesa | 0,21 % e 0,15 % por fotograma, em dois planos de unhas |
| Separar mãos da mesa | uns 14 s por segundo de vídeo, com dois planos a correr ao mesmo tempo |
| Tremer no bordo, cabelo solto | 2,7 % (o ensaio dava 2,2 %; agora apanha fios soltos) |
| Visor contra exportação, na carta de cores | média 0,000 a 0,3 em 255, pior ponto 1 a 7 |
| Exportar 3 s com camadas, 1280×720 | 5,2 a 5,7 s |
| Exportar 2 s com foco, 1280×720 | 4,4 a 8,5 s, com outra tarefa ao lado |

**Auréola clara à volta da cabeça:** corrigida. A máscara encosta ao contorno pela cor da pessoa e do fundo ali ao lado (`encostar`, em
`camadas/analisar.rs`), e o fundo claro deixou de sobrar. A da mão com o frasco também saiu, pela mesma conta.


**O visor a tocar sem placa gráfica** (4 núcleos, Chromium, imagens por segundo só do desenho: falta ler o vídeo e as máscaras). O visor encolhe a
tela sozinho quando vai aos soluços; o desfoque encolhe com ela. Parado, e no vídeo, são sempre as contas inteiras.

| | Tela inteira | A metade | A um quarto |
|---|---|---|---|
| Sem camadas | 8 | 32 | 84 |
| Pessoa e fundo, 4 luzes | 4,5 | 15 | 42 |
| Só o fundo desfocado | 4 | 15 | 38 |
| Ambiente completo (4 luzes e desfoque) | 3,5 | 14 | 36 |
| 8 luzes e desfoque | 3,5 | 12 | 32 |
| Foco animado | 3 | 10 | 22 |
| Ambiente e texto por trás | 2 | 9 | 27 |

## Travas
- Nenhum ambiente põe cor na pessoa. A força multiplica os três canais pelo mesmo número. No Profissional, dar cor à luz da pessoa avisa sempre.
- A cor no fundo só entra no fundo.
- O foco nasce na pessoa ou nas mãos. Levá-lo para outro sítio avisa que a unha ou o produto podem ficar desfocados.
- Nas mãos, os ambientes dão metade da luz e nenhum contorno.

## Limites
- O desfoque é uma conta por cima da imagem: num ponto de luz não faz a bola que uma lente faz.
- Um plano até 3 minutos. Acima de 30 imagens por segundo analisa-se uma em cada duas.
- A tocar, o visor pode mostrar o bordo uma imagem atrasado enquanto as máscaras chegam; parado e no vídeo está certo.
- A base de um frasco pousado fica com a mesa: está à altura dela.
- Muito apertado, sem mesa à vista, não separa: fica a luz oval. Mão pousada em cheio e mesa com relevo estão por ensaiar.
- Quando se passa de um grupo para o outro (professor e público), o bordo entre eles é mais largo do que contra o fundo.

## 🔴 O que se acerta com os brutos do Davi
Os limites do aviso (`TROCA_*`, `ACORDO`, `SEM_ACORDO` em `analisar.rs`), que saíram de sete cenas; a altura a que alguma coisa já não é mesa (`EM_CIMA` em `mesa.rs`), que saiu de dois planos de unhas; a força dos três ambientes (`valores.ts`) em S-Log3
já convertido; e o tempo e a memória no computador dele, com e sem placa.

## Voltar a ensaiar
`src-tauri/src/camadas/ensaio.rs` corre a análise e a exportação num vídeo à escolha (o comando está no topo do ficheiro).
`node scripts/comparar-imagem/comparar.mjs` compara o visor com a exportação.
