# Batidas da música — medição (22/12/2026)

Contagem feita no computador por código nosso (`src-tauri/src/ritmo/batidas.rs`), sem biblioteca e sem rede.
Medida em músicas geradas nos testes, com a batida conhecida ao milésimo. **Não foi medida em músicas reais.**

| Música (gerada, 40 s) | Batidas por minuto | Contadas | Erro médio (ms) | Erro maior (ms) | Falhadas | A mais | Fortes certas |
|---|---|---|---|---|---|---|---|
| lenta | 72 | 72,00 | 0,9 | 1,4 | 0 | 0 | 100 % |
| média | 104 | 104,00 | 1,0 | 1,2 | 0 | 0 | 100 % |
| rápida | 150 | 150,00 | 0,4 | 0,5 | 0 | 0 | 100 % |
| prato forte no contratempo | 124 | 124,00 | 0,4 | 0,9 | 0 | 0 | 100 % |
| prato forte no contratempo | 140 | 140,00 | 0,2 | 0,4 | 0 | 0 | 100 % |
| baixo no contratempo | 122 | 122,00 | 0,7 | 0,7 | 0 | 0 | 100 % |
| acordes no contratempo | 78 | 78,00 | 0,6 | 0,7 | 0 | 0 | 100 % |
| acordes no contratempo | 96 | 96,00 | 0,2 | 0,4 | 0 | 0 | 100 % |
| valsa (compasso de 3) | 126 | 126,00 | 0,3 | 0,7 | 0 | 0 | 100 % |
| piano sem bateria | 90 | 90,00 | 3,3 | 4,0 | 0 | 0 | 100 % |
| andamento com casas decimais | 97,37 | 97,37 | 0,3 | 0,4 | 0 | 0 | 100 % |
| bombo fora do sítio | 92 | 92,00 | 0,8 | 1,4 | 0 | 0 | 100 % |
| com paragens de bateria | 110 | 110,01 | 0,6 | 1,5 | 0 | 0 | 100 % |
| pop | 118 | 118,00 | 0,9 | 1,1 | 0 | 0 | 100 % |
| banda ao vivo (andamento ondula) | 97–103 | 100,23 | 2,1 | 5,0 | 0 | 0 | 100 % |
| acelera | 90–110 | 100,23 | 2,2 | 4,7 | 0 | 0 | 100 % |
| tremida (cada toque foge até 12 ms) | 112 | 111,99 | 10,8 | 22,7 | 0 | 0 | 100 % |

- Em mp3, m4a e wav o tempo é o mesmo (pior erro 1 ms): o atraso que o formato acrescenta não conta.
- Silêncio, ruído, sílabas ao acaso e um acorde contínuo: diz que não há batida, não inventa.
- Uma imagem a 30 por segundo dura 33 ms: o erro na exportação passa a ser o arredondamento à imagem.

## O que falha
Varrimento de 168 músicas geradas (7 géneros × 24 andamentos, de 66 a 165 por minuto): em 136 conta o andamento certo.
Nas outras 32 conta o **dobro** (abaixo de ~75), a **metade** (acima de ~140–150) ou, numa valsa, um terço. Mesmo aí
nenhuma batida contada fica a mais de 10 ms de uma batida ou de meia batida verdadeira; numa dessas 32 (baixo no
contratempo a 75) as fortes caíram no contratempo. Dobro e metade são dúvidas também para um músico: por isso o ecrã tem
«Metade», «Dobro» e «A forte é aqui».

## Repetir
- `cargo test --lib ritmo -- --nocapture` escreve a tabela.
- `cargo test --release --lib varrimento -- --ignored --nocapture` faz o varrimento (correr ao mexer na contagem).
