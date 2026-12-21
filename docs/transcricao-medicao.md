# Transcrição com tempos — whisper.cpp local × ElevenLabs Scribe (medido a 21/12/2026)

## O teste
- **Áudio:** 40 gravações de pessoas reais em **português de Portugal** do conjunto público
  [PolyAI/MINDS-14](https://huggingface.co/datasets/PolyAI/minds14) `pt-PT` (CC BY 4.0), **12 min 05 s** no total.
  Nenhum dado da empresa. São chamadas telefónicas (8 kHz): mais difícil do que um microfone de lapela, por isso
  os números absolutos são piores do que serão com os brutos do Davi; o que conta é a comparação.
- **Erro (WER):** palavras erradas ÷ palavras da transcrição de referência, sem maiúsculas nem pontuação.
  ⚠️ As referências do MINDS-14 também têm erros, por isso nenhum motor chega a 0.
- **Máquina:** a da sessão (Linux, 4 CPUs virtuais, sem placa gráfica). O PC do Diogo pode ser mais rápido.
- Scripts: `scripts/medir-transcricao/` (o mesmo sorteio de 40 clips, semente 21).

## Números
| Motor | Tempo para 12 min | Velocidade | WER | Tempos por palavra | Falsos começos («de ter um-- de ter») | Custo |
|---|---|---|---|---|---|---|
| whisper.cpp **small** (local) | 480 s | 1,5× tempo real | **34,9 %** | imprecisos (1.ª palavra a «durar» 2,2 s) | **apaga-os** | 0 € (466 MB no disco) |
| whisper.cpp **medium** (local) | 802 s | 0,9× tempo real | **28,8 %** | imprecisos | apaga-os | 0 € (1,5 GB) |
| **ElevenLabs Scribe v1** (pago) | 24 s | ~30× tempo real | **27,5 %** | certos (ao centésimo) | **guarda-os** | por minuto de áudio (ver abaixo) |

Exemplo (referência «eu gostaria de ter de ter uma conta conjunta»):
- whisper small: «Não gostaria de ter uma conta conjunta» — perdeu a repetição.
- whisper medium: «Eu gostaria de ter uma conta conjunta» — perdeu a repetição.
- Scribe: «Gostaria de ter um-- de ter uma conta conjunta» — a tentativa falhada fica, com tempos.

## O que isto quer dizer para o primeiro corte
- As **pausas** saem do som (`silencedetect`), não dos tempos das palavras — funcionam com qualquer motor.
- Os **takes repetidos** precisam de ver a repetição: o whisper limpa-a, o Scribe mantém-na.
- Custo do Scribe: ⚠️ preço por confirmar no plano do ElevenLabs do Diogo (não verificado). Volume medido na
  memória: ~10 reels/mês.
