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

## Decisão do Diogo (21/12/2026): ElevenLabs Scribe + Claude
- **O Scribe faz o texto e os tempos** (padrão). O whisper.cpp fica no editor como alternativa sem rede, escolhida
  em «Definições da transcrição» no ecrã Corte.
- **O Claude (`claude-opus-5-5`, SDK oficial `anthropic` para Rust) lê só a transcrição**, nunca o áudio (a API do
  Claude não recebe som). Numa chamada por bruto, com saída estruturada: marca takes repetidos/falhados e propõe o
  que cortar (o Davi aceita ou recusa), corrige ortografia pt-PT e nomes de produtos **sem mexer nos tempos** (só
  devolve índices de palavras) e parte o texto em legendas curtas. Se recusar ou falhar, ficam as regras locais e o
  ecrã diz porquê. Usa o fallback do lado do servidor (`fallbacks: "default"`).
- **Chaves:** guardadas pelo Diogo no ecrã (Definições da transcrição) e gravadas no **Gestor de Credenciais do
  Windows** (serviço «HN Estúdio · Corte»). Nunca no código, nos testes, nos registos nem no ficheiro do projecto; o
  ecrã só sabe se existem. Sem chave do ElevenLabs, o editor diz que falta e oferece o whisper; sem chave da
  Anthropic, os takes vêm das regras locais.

## 🔒 Privacidade
- Com o Scribe, **o som da voz de cada bruto sai do computador para o ElevenLabs** (FLAC mono 16 kHz, só o som —
  o vídeo não sai). Com o whisper, nada sai do computador.
- Com o Claude, **o texto da transcrição vai para a Anthropic** (o som não).
- ⚠️ Não verifiquei as condições de retenção de dados de nenhum dos dois para a conta da empresa.

## 💶 Preço
- **Scribe: por verificar** no plano do ElevenLabs do Diogo (não consultei o preço; não está aqui inventado).
- **Claude Opus 5.5:** 4 $ por milhão de tokens de entrada e 20 $ por milhão de saída (tabela da Anthropic). Uma
  transcrição de 1 minuto são umas centenas de palavras; o custo por bruto está por medir com brutos reais.
