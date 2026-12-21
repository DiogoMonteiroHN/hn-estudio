# Licenças de terceiros que vão no instalador

## FFmpeg (ffmpeg.exe e ffprobe.exe) — LGPL 2.1 ou posterior
- **O quê:** os executáveis `ffmpeg.exe` e `ffprobe.exe`, ao lado de `hn-estudio.exe` na pasta de instalação.
  O editor chama-os como programas separados (não estão ligados ao código do editor).
- **De onde:** builds automáticas **LGPL** de [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds)
  (`ffmpeg-n<versão>-latest-win64-lgpl-<versão>.zip`, a versão estável mais recente no dia da compilação),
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
