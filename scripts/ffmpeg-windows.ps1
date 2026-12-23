# F1 · Descarrega o ffmpeg/ffprobe LGPL (BtbN/FFmpeg-Builds) para o instalador Windows.
# Corre no GitHub Actions antes do `tauri build`. Os executáveis NÃO entram no git (repositório público, ~100 MB).
# O Tauri junta-os ao instalador como sidecar (`externalBin` em src-tauri/tauri.windows.conf.json).
# Licença: ver docs/licencas.md.
$ErrorActionPreference = 'Stop'
$repo = 'BtbN/FFmpeg-Builds'
# As publicações com data não mudam. A `latest` é refeita todos os dias e fica uns minutos sem ficheiros: a 23/12/2026
# apanhou-se esse momento e não houve instalador. Só serve se nenhuma com data servir.
$comData = gh release list --repo $repo --limit 10 --json tagName --jq '.[].tagName' | Where-Object { $_ -like 'autobuild-*' } | Sort-Object -Descending
# Só versões estáveis, build LGPL estática de 64 bits (ex.: ffmpeg-n9.1-55-g7b14643730-win64-lgpl-9.1.zip), e que tenham
# também a GPL, que os testes usam.
foreach ($etiqueta in @($comData) + 'latest') {
  $nomes = @(gh release view $etiqueta --repo $repo --json assets --jq '.assets[].name')
  $candidatos = @($nomes | Where-Object { $_ -match '^ffmpeg-n[0-9.]+-(.+-)?win64-lgpl-[0-9.]+\.zip$' -and $nomes -contains ($_ -replace '-lgpl-', '-gpl-') })
  if ($candidatos) { break }
}
if (-not $candidatos) { throw "Não encontrei nenhuma build win64 LGPL em $repo" }
$nome = $candidatos | Sort-Object { [version](($_ -replace '^ffmpeg-n([0-9.]+)-.*$', '$1') + '.0') } | Select-Object -Last 1
Write-Host "ffmpeg escolhido: $nome ($etiqueta)"
$tmp = Join-Path $env:RUNNER_TEMP 'ffmpeg'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
gh release download $etiqueta --repo $repo --pattern $nome --dir $tmp --clobber
if ($LASTEXITCODE -ne 0) { throw "não descarreguei $nome" }
Expand-Archive -Path (Join-Path $tmp $nome) -DestinationPath $tmp -Force
$pasta = Get-ChildItem -Path $tmp -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'bin/ffmpeg.exe') } | Select-Object -First 1
$destino = Join-Path $PSScriptRoot '../src-tauri/binaries'
New-Item -ItemType Directory -Force -Path $destino | Out-Null
$triplo = 'x86_64-pc-windows-msvc'
Copy-Item (Join-Path $pasta.FullName 'bin/ffmpeg.exe') (Join-Path $destino "ffmpeg-$triplo.exe") -Force
Copy-Item (Join-Path $pasta.FullName 'bin/ffprobe.exe') (Join-Path $destino "ffprobe-$triplo.exe") -Force
Copy-Item (Join-Path $pasta.FullName 'LICENSE.txt') (Join-Path $destino 'ffmpeg-LICENSE.txt') -Force
"$nome" | Out-File -Encoding utf8 (Join-Path $destino 'ffmpeg-VERSAO.txt')
"$etiqueta" | Out-File -Encoding utf8 (Join-Path $destino 'ffmpeg-ETIQUETA.txt') # para os testes irem buscar a mesma
& (Join-Path $destino "ffmpeg-$triplo.exe") -hide_banner -version | Select-Object -First 1
