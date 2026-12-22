# A placa gráfica e o trabalho pesado (F3, 22/12/2026)

O Diogo viu o `ffmpeg.exe` a 100 % do processador enquanto a IA fazia os cortes, com uma placa dedicada parada.

## Onde se ia o tempo (medido em Linux, 4 núcleos, sem placa, vídeos 4K artificiais de 6 s)
| | HEVC 4:2:0 10 bits | H.264 4:2:2 10 bits |
|---|---|---|
| Ler o vídeo: parte do processador gasto na cópia leve com S-Log3 | 86 % | 70 % |
| Ler o vídeo: parte do processador gasto ao exportar em Rec.709 | 86 % | 74 % |
| Ler o vídeo: parte do processador gasto ao exportar com S-Log3 | 55 % | 32 % |

Sem contar a gravação, que com placa não gasta processador. A procura de planos e os fotogramas lêem da cópia leve (720p), que pesa pouco. O som não chega a ler a imagem.

## O que se faz
- **Ler pela placa** (`corte/placa.rs`): na cópia leve, na cópia para o Drive e na exportação. `cuda` nas NVIDIA e `d3d11va` em todas.
  Os filtros ficam no processador. Uma vez por formato (codec, bits, medidas), experimenta-se um pedaço de cada modo: a placa só fica se
  poupar processador, não demorar muito mais e der **exactamente** os mesmos fotogramas (comparados bit a bit). Se falhar a meio de um
  trabalho, repete-se sem ela. Muitas placas não lêem o 4:2:2 de 10 bits da Sony: aí lê o processador.
- **Gravar pela placa dedicada primeiro**, mesmo que haja uma integrada. Um controlador da NVIDIA antigo é dito em palavras.
- **Uma tarefa pesada de cada vez** (`corte/pesado.rs`); a exportação passa à frente, as cópias para o Drive só correm sem mais nada.
  Todos os ffmpeg e o whisper correm abaixo da prioridade normal do Windows.
- **No topo do Montar** vê-se o que o computador está a fazer, ou «À espera da IA». Os fotogramas de cada grupo tiram-se enquanto a IA vê o anterior.
- **«Este computador»**, junto das definições da transcrição: o ensaio que mede tudo isto e se copia em texto. `HN_PLACA=0` desliga a leitura pela placa.

## O que fica de fora, e porquê
- **Transcrição local na placa:** o whisper.cpp para Windows que usamos é o de processador. Com Vulkan ou CUDA eram precisas DLL a mais no
  instalador (e, com Vulkan, compilá-lo nós). Não se fez: a transcrição normal é pelo Hub.
- **Filtros e motor da imagem na placa:** por decidir depois das medidas no computador do Diogo.

## 🔴 Só se prova num computador com placa
Se a placa lê os brutos da Sony, quanto se ganha, se a dedicada é a escolhida num portátil e a prioridade no Windows. O Actions não tem placa.
