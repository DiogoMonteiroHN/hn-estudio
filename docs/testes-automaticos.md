# Ganchos para os testes automáticos (F1 · Corte)

Só para os testes no Windows do GitHub (F4: tauri-driver + WebdriverIO). Lidos no arranque da aplicação; **se a
variável não existir, o editor abre as janelas do Windows como sempre**.

| Variável | Efeito |
|---|---|
| `HN_TESTE_IMPORTAR=<caminho de um vídeo>` | «Importar brutos» importa esse ficheiro sem abrir a janela de escolher. Vários separados por «\|»: cada clique importa o próximo que ainda não está no projecto. «Tirar» um bruto também deixa de perguntar |
| `HN_TESTE_EXPORTAR=<pasta>` | «Exportar» grava `<pasta>/<título da peça>.mp4` sem abrir a janela de gravar |
| `HN_TESTE_MUSICA=<ficheiro>` | «Escolher música» usa esse ficheiro sem abrir a janela de escolher. Dois separados por «\|»: o segundo é o do botão «Juntar do computador» do ecrã «Estilo e música» |
| `HN_TESTE_ENVATO=http://127.0.0.1:<porta>` | mostra os cartões da Envato e troca o Hub e a Envato por um servidor a fingir (`e2e/envato.mjs`). Só aceita este computador: por aqui não se chega à Envato verdadeira |
| `HN_TESTE_FOTO=<imagem>` | na Foto, «Abrir um ficheiro» usa essa imagem sem abrir a janela, e «Exportar» grava em `HN_TESTE_EXPORTAR` com o nome do trabalho. Com ela ligada, a Foto nunca entrega |
| `HN_HN_FOTO` | caminho do motor da Foto (por omissão: ao lado do `.exe`) |
| `HN_FFMPEG`, `HN_FFPROBE`, `HN_WHISPER_CLI` | caminho das ferramentas (por omissão: ao lado do `.exe`, depois o PATH) |

A análise precisa de uma transcrição: num teste sem chaves, escolher o whisper (Passo a passo e definições, Definições da transcrição) e ter o
modelo descarregado, ou testar só importar → exportar com a linha do tempo montada.
