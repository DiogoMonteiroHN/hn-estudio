# F1 · Descarrega o ffmpeg/ffprobe LGPL (BtbN/FFmpeg-Builds) para o instalador Windows.
# Corre no GitHub Actions antes do `tauri build`. Os executáveis NÃO entram no git (repositório público, ~100 MB).
# O Tauri junta-os ao instalador como sidecar (`externalBin` em src-tauri/tauri.windows.conf.json).
# Licença: ver docs/licencas.md.
$ErrorActionPreference = 'Stop'
$repo = 'BtbN/FFmpeg-Builds'
$nomes = gh release view latest --repo $repo --json assets --jq '.assets[].name'
# Só a versão estável mais recente, build LGPL estática de 64 bits (ex.: ffmpeg-n7.1-latest-win64-lgpl-7.1.zip).
$candidatos = $nomes | Where-Object { $_ -match '^ffmpeg-n[0-9.]+-latest-win64-lgpl-[0-9.]+\.zip$' }
if (-not $candidatos) { throw "Não encontrei nenhuma build win64 LGPL em $repo" }
$nome = $candidatos | Sort-Object { [version](($_ -replace '^ffmpeg-n([0-9.]+)-.*$', '$1') + '.0') } | Select-Object -Last 1
Write-Host "ffmpeg escolhido: $nome"
$tmp = Join-Path $env:RUNNER_TEMP 'ffmpeg'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
gh release download latest --repo $repo --pattern $nome --dir $tmp --clobber
Expand-Archive -Path (Join-Path $tmp $nome) -DestinationPath $tmp -Force
$pasta = Get-ChildItem -Path $tmp -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'bin/ffmpeg.exe') } | Select-Object -First 1
$destino = Join-Path $PSScriptRoot '../src-tauri/binaries'
New-Item -ItemType Directory -Force -Path $destino | Out-Null
$triplo = 'x86_64-pc-windows-msvc'
Copy-Item (Join-Path $pasta.FullName 'bin/ffmpeg.exe') (Join-Path $destino "ffmpeg-$triplo.exe") -Force
Copy-Item (Join-Path $pasta.FullName 'bin/ffprobe.exe') (Join-Path $destino "ffprobe-$triplo.exe") -Force
Copy-Item (Join-Path $pasta.FullName 'LICENSE.txt') (Join-Path $destino 'ffmpeg-LICENSE.txt') -Force
"$nome" | Out-File -Encoding utf8 (Join-Path $destino 'ffmpeg-VERSAO.txt')
& (Join-Path $destino "ffmpeg-$triplo.exe") -hide_banner -version | Select-Object -First 1
