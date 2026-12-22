# Luz por camadas — ensaio de 22/12/2026

Pergunta: dá para separar unhas, mão, pincel e fundo num vídeo com movimento, num computador normal sem placa gráfica forte?
**Resposta curta: as quatro camadas sozinhas, não. Uma unha escolhida com um clique, sim, mas devagar.**

## O que se fez
Dois planos de 4 s com movimento e o pincel à frente (Janos Feher, CC BY 3.0, fora do git), a 540×960. Pontos postos à mão num
fotograma; o modelo leva a escolha para os outros. Processador de 4 núcleos a 2,1 GHz, sem placa, PyTorch sem optimizações.

| Modelo (licença) | O que se pediu | Resultado | Tempo por fotograma, 3 camadas |
|---|---|---|---|
| EdgeTAM (Apache-2.0) | unhas todas, mão, pincel | **Falhou:** apanhou o dedo com as unhas, partes do fundo com a mão, e desfez-se a meio | 2,3 s |
| SAM 2.1 tiny (Apache-2.0) | o mesmo, num plano | **Falhou:** melhor recorte, os mesmos erros | 7,8 s |
| EdgeTAM | uma unha de cada vez | **Aguentou** num plano (salto mediano de 1,3 a 1,8 % na área); no outro o recorte apanhou só a ponta da unha e variou 8,7 % | 1,9 a 2,1 s |
| EdgeTAM | o pincel sozinho | **Falhou** nos dois: ficou com o dedo ou com o fundo ao lado | (o mesmo) |

- **O que falha é a escolha, não o seguir:** o que fica bem escolhido no primeiro fotograma mantém-se; o mal escolhido também.
- **Tempo:** cerca de 0,65 s por camada e por fotograma. Um vídeo de 30 s com quatro camadas levaria perto de 40 minutos, ou uns
  13 a separar só uma imagem em cada três. Uma versão optimizada seria mais rápida: não foi medida.
- **Não ensaiado:** outros vídeos, brutos do Davi, os pontos postos pela IA, computadores com Windows.

## O que se propõe
1. **Luz que segue a unha**, sem modelo nenhum: uma luz oval e suave, presa ao caminho que `imagem/seguir.rs` já calcula (1 a 2 s por
   plano). Clareia a unha e a pele à volta, e pode escurecer o resto. Corre em qualquer computador, no visor e no vídeo.
2. **Luz geral** do plano, que já existe na Cor.
3. As quatro camadas ficam por fazer até haver um modelo que escolha sozinho as unhas e o pincel, ou uma placa gráfica no
   computador do Davi. O ecrã não promete o que não faz.
