# Licenças de terceiros que vão no instalador

## FFmpeg (ffmpeg.exe e ffprobe.exe) — LGPL 2.1 ou posterior
- **O quê:** os executáveis `ffmpeg.exe` e `ffprobe.exe`, ao lado de `hn-estudio.exe` na pasta de instalação.
  O editor chama-os como programas separados (não estão ligados ao código do editor).
- **De onde:** builds automáticas **LGPL** de [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds)
  (`ffmpeg-n<versão>-…-win64-lgpl-<versão>.zip`, a versão estável da publicação com data mais recente),
  descarregadas no GitHub Actions por `scripts/ffmpeg-windows.ps1`. Não entram no git.
- **Que versão foi:** o instalador traz `licencas/ffmpeg-VERSAO.txt` com o nome exacto do zip, e o log da corrida
  «Instalador Windows» mostra-o no passo «ffmpeg LGPL para o instalador».
- **O que a LGPL pede e como se cumpre:**
  1. o texto da licença vai com o programa → `licencas/ffmpeg-LICENSE.txt` na pasta de instalação;
  2. dizer de onde vem o código-fonte → [ffmpeg.org](https://ffmpeg.org/download.html) (versão no `ffmpeg-VERSAO.txt`)
     e os scripts de compilação no BtbN/FFmpeg-Builds;
  3. o utilizador pode trocar a biblioteca por outra versão → pode: basta substituir os dois `.exe`.
- **Porque LGPL e não GPL:** a build GPL traz o codificador `libx264` (GPL), e distribuir um programa com GPL junto
  levanta a questão de o editor ter de seguir a GPL. A build LGPL **não traz o libx264**; para H.264 usa os
  codificadores do Windows e das placas gráficas (`h264_mf`, `h264_nvenc`, `h264_qsv`, `h264_amf`).
  ⚠️ A qualidade do `h264_mf` por comparação com o libx264 está por medir (peça 5, exportar).

## Outras
- Tauri, React e as bibliotecas Rust/npm: MIT ou Apache-2.0 (listadas no `Cargo.lock` e `package-lock.json`).

## whisper.cpp (whisper-cli.exe e DLLs) — MIT
- **O quê:** a transcrição local, na pasta `whisper\` da instalação (o exe com as DLLs ao lado).
- **De onde:** o `whisper-bin-x64.zip` da release mais recente de
  [ggml-org/whisper.cpp](https://github.com/ggml-org/whisper.cpp), descarregado no Actions por
  `scripts/whisper-windows.ps1`; versão em `whisper\whisper-VERSAO.txt`.
- **Modelos** (`ggml-small.bin` 466 MB, `ggml-medium.bin` 1,5 GB): MIT (pesos do Whisper da OpenAI, convertidos
  pelo projecto whisper.cpp), descarregados na primeira vez de `huggingface.co/ggerganov/whisper.cpp` para a pasta de
  dados da aplicação. Não vão no instalador.

## ONNX Runtime e DirectML (onnxruntime.dll e DirectML.dll) — MIT e licença da Microsoft
- **O quê:** o que corre os modelos das camadas, na pasta `camadas\` da instalação. Só o processo da análise os abre.
- **De onde:** pacotes NuGet da Microsoft `Microsoft.ML.OnnxRuntime.DirectML` 1.24.4 e `Microsoft.AI.DirectML` 1.15.4, conferidos por
  SHA-256 em `scripts/camadas-windows.ps1`. O instalador cresce perto de 13 MB (medido com xz, não com o instalador).
- **Licenças:** o ONNX Runtime é MIT. O DirectML tem licença própria, que deixa distribuí-lo dentro de uma aplicação para Windows (ponto 1a).
  Os dois textos vão ao lado das DLL.
- Crate `ort` 2.0.0-rc.15 (MIT ou Apache-2.0), que chama o ONNX Runtime a partir do Rust.

## Modelos das camadas — Apache-2.0
Não vão no instalador: o editor descarrega-os na primeira vez (149 MB), de uma versão fixa, e só os usa se o SHA-256 for o esperado
(`src-tauri/src/camadas/modelos.rs`). Nada do vídeo sai do computador.
- **PP-HumanSeg** (6 MB), PaddlePaddle, na conversão oficial do OpenCV Zoo: `huggingface.co/opencv/human_segmentation_pphumanseg`.
- **MODNet** (26 MB), Zhanghan Ke e outros: código e modelos em Apache-2.0 (`github.com/ZHKKKe/MODNet`). A conversão para ONNX é a do
  `huggingface.co/Xenova/modnet` (Apache-2.0).
- **Video Depth Anything Small** (117 MB), ByteDance: só o Small é Apache-2.0; o Base e o Large não se podem usar. Os autores não publicam ONNX:
  usa-se a conversão de `huggingface.co/looplj/video-depth-anything-small-onnx` (Apache-2.0). Comparada a 22/12/2026 com os pesos dos autores:
  339 dos 345 blocos de números são iguais; os outros 6 são de partes que a conversão não usa ou já traz calculadas.
- ⚠️ As licenças são as dos pesos. As condições dos conjuntos de imagens com que foram treinados não foram verificadas.

## Montserrat (letra das legendas queimadas) — SIL Open Font License 1.1
- `Montserrat_700Bold.ttf` e `Montserrat_800ExtraBold.ttf` (do pacote npm `@expo-google-fonts/montserrat` 0.4.2),
  em `src-tauri/recursos/legendas/` com o `OFL.txt`; vão para `legendas\` na instalação.

## SDK da Anthropic para Rust (`anthropic`) — MIT
- Crate oficial `anthropic` 0.3, para o Claude ler a transcrição.

## Contagem das batidas — código nosso
- Nenhuma biblioteca de terceiros: a transformada, o andamento e as batidas estão escritos em
  `src-tauri/src/ritmo/batidas.rs`. O seguimento das batidas usa o método publicado por D. Ellis («Beat Tracking by
  Dynamic Programming», 2007), sem código dele. O ficheiro da música lê-se com o ffmpeg que já vai no instalador.
- As músicas dos testes são geradas pelo próprio teste; nenhum som de terceiros entra no repositório.

## Envato e outros ficheiros descarregados — o que o editor faz e não faz
- O editor **não descarrega nem entra em sites** pela pasta vigiada. O Davi
  descarrega no navegador e o editor repara no que chegou à pasta que ele escolheu (`src-tauri/src/ritmo/vigia.rs`).
- Com a conta Envato ligada (`docs/hub.md`), o editor licencia e descarrega **um** ficheiro de cada vez, sempre com a
  confirmação da pessoa, e guarda o certificado ao lado.
- Guarda-se neste computador e no projecto só o caminho do ficheiro, a origem, a licença como o Davi a escreveu e se foi
  feito com IA. Nenhum ficheiro se copia para o repositório nem se apaga.
- O Artlist saiu do editor a 22/12/2026 (decisão do Diogo). O que já estava gravado com essa origem abre na mesma e
  continua a mostrar a origem e a licença. Se a licença for «Social», o Entregar avisa que não cobre anúncios pagos (página da
  licença, lida a 22/12/2026).

## fontdue (nome do produto nos efeitos) — MIT, Apache-2.0 ou Zlib, à escolha
- Crate `fontdue` 0.9 (com `ttf-parser`, MIT ou Apache-2.0): desenha as letras com a Montserrat que já vai no programa.
- Seguir a unha, o brilho e o pó são código e desenhos nossos: não há modelos nem imagens de terceiros.

## O motor da Foto (hn-foto.exe) — MIT ou Apache-2.0, com componentes de outras licenças abertas
- **O quê:** o programa que abre, compõe e grava as imagens, ao lado de `hn-estudio.exe`. O editor chama-o como programa
  separado. O código que o liga ao editor é nosso (`motor-foto/`); o motor é o de
  [storytold/photocraft](https://github.com/storytold/photocraft), na revisão
  `9040bae07064fc39ce2230576cbe862b9344cc25`, sem alterações. Código de terceiros, não auditado por nós: corre num processo
  à parte, sem as variáveis de ambiente do editor, e só aceita os pedidos da lista `PERMITIDOS` (`motor-foto/src/motor.rs`).
- **Os avisos:** `licencas\foto-LICENCAS.txt` na instalação (`motor-foto/LICENCAS.txt` no repositório): os 465 componentes
  que vão compilados no programa, com a licença, o endereço do código e o texto de cada uma. Faz-se com
  `scripts/licencas-motor.mjs`; um teste (`testes/foto.test.ts`) falha se o `Cargo.lock` mudar e a lista não.
  12 componentes não trazem ficheiro de licença: ficam com a que declaram e com o nome dos autores.
- **MPL-2.0:** só o `option-ext` 0.2.0, sem alterações. Pede que se diga onde está o código dele: está no ficheiro dos avisos.
- **CC BY-SA 4.0:** o motor traz lá dentro um dicionário alemão (german-pos-dict/Morphy), que a Foto não usa. Pode
  vender-se com o programa; a obrigação é manter o aviso e não mudar a licença **do dicionário**. ⚠️ Antes de vender, um
  jurista deve confirmar esta leitura, que é nossa.
- **Letras e dados que vão dentro do motor:** Inter e JetBrains Mono (OFL 1.1), as letras de substituição dos PDF
  (BSD-3-Clause), o dicionário inglês SCOWL e a rede de rostos libfacedetection (BSD-3-Clause). Os textos vão nos avisos.
- **Memória partilhada com o ecrã (Windows):** `webview2-com` (MIT) e `windows-core` (MIT ou Apache-2.0), chamados pelo editor. Já
  vinham com o Tauri, nas mesmas versões: não entrou nenhum componente novo.
- **O nome e os logótipos** de quem fez o motor são marcas deles e não estão na licença: não aparecem no ecrã (há um teste).

## O motor do Vetor (hn-vetor.exe) — MIT ou Apache-2.0, com componentes de outras licenças abertas
- **O quê:** o programa que desenha, abre e grava no módulo Vetor, ao lado de `hn-estudio.exe`. O editor chama-o como
  programa separado, sem as variáveis de ambiente do editor. O código que o liga é nosso (`motor-vetor/`, `motor-comum/`).
- **De onde:** `github.com/storytold/vectorcraft`, sempre a revisão `59c76c6d8c0726c620a4981b8473fdaa8f737a35`. É código de
  terceiros que não foi auditado: compila-se num trabalho do GitHub sem segredos nem a credencial do repositório.
- **Os avisos:** `licencas\vetor-LICENCAS.txt` na instalação (`motor-vetor/LICENCAS.txt` no repositório): 494 componentes,
  com letras, ícones e padrões de partir palavras. Gera-se com `scripts/licencas-motor.mjs vetor`; um teste falha se o
  `Cargo.lock` mudar e a lista não.
- **MPL-2.0:** um componente (`acadrust`), usado sem alterações; o endereço do código está na lista.
- O nome e os logótipos de quem fez o motor são marcas deles e não aparecem no produto.

## O motor da Página (hn-pagina.exe) — MIT ou Apache-2.0, com componentes de outras licenças abertas
- **O quê:** o programa que pagina, abre e grava no módulo Página, ao lado de `hn-estudio.exe`. O editor chama-o como programa separado,
  sem as variáveis de ambiente do editor. O código que o liga é nosso (`motor-pagina/`, `motor-comum/`).
- **De onde:** `github.com/storytold/designcraft`, sempre a revisão `a7202d5b8dcbb00ba294524d9f4d8f91fa8cbf8c`. É código de terceiros que não
  foi auditado: compila-se num trabalho do GitHub sem segredos nem a credencial do repositório.
- **Os avisos:** `licencas\pagina-LICENCAS.txt` na instalação (`motor-pagina/LICENCAS.txt` no repositório): 387 componentes, com letras,
  ícones, padrões de partir palavras e perfis de cor. Gera-se com `scripts/licencas-motor.mjs pagina`; um teste falha se o `Cargo.lock`
  mudar e a lista não.
- **MPL-2.0:** só o `option-ext` 0.2.0, usado sem alterações; o endereço do código está na lista.
- **Letra que vai com o módulo:** a Montserrat (OFL 1.1), com o texto da licença ao lado (`letras\OFL.txt`).
- O nome e os logótipos de quem fez o motor são marcas deles e não aparecem no produto.
