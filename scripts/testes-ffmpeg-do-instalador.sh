#!/bin/bash
# F2 · Corre os testes do Rust com a versão do ffmpeg que vai no instalador (a estável mais recente da BtbN), em Linux.
# O ffmpeg do sistema costuma ser mais antigo e aceita opções que o do instalador já não aceita.
# Usa a compilação GPL porque os testes geram vídeos com o x264; nada disto entra no instalador nem no git.
set -euo pipefail
cd "$(dirname "$0")/.."
pasta="${HN_FFMPEG_TESTES:-${XDG_CACHE_HOME:-$HOME/.cache}/hn-ffmpeg-testes}"
if [ ! -x "$pasta/bin/ffmpeg" ]; then
  mkdir -p "$pasta"
  base=https://github.com/BtbN/FFmpeg-Builds/releases/download/latest
  nome=$(curl -fsSL "$base/checksums.sha256" | grep -oE 'ffmpeg-n[0-9.]+-latest-linux64-gpl-[0-9.]+\.tar\.xz' | sort -V | tail -1)
  curl -fsSL "$base/$nome" | tar xJ --strip-components=1 -C "$pasta"
fi
"$pasta/bin/ffmpeg" -version | head -1
cd src-tauri && PATH="$pasta/bin:$PATH" cargo test --lib "$@"
