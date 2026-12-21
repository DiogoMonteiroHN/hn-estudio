# F1 · Descarrega o whisper.cpp (whisper-cli.exe + DLLs, licença MIT) para o instalador Windows.
# Corre no GitHub Actions antes do `tauri build`. Não entra no git. Vai para a pasta `whisper\` da instalação
# (as DLLs ficam ao lado do exe). Os modelos NÃO vão no instalador: descarregam-se na primeira vez.
$ErrorActionPreference = 'Stop'
$repo = 'ggml-org/whisper.cpp'
$nome = 'whisper-bin-x64.zip'
$tmp = Join-Path $env:RUNNER_TEMP 'whisper'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$tag = gh release view --repo $repo --json tagName --jq '.tagName'
Write-Host "whisper.cpp escolhido: $tag / $nome"
gh release download $tag --repo $repo --pattern $nome --dir $tmp --clobber
Expand-Archive -Path (Join-Path $tmp $nome) -DestinationPath $tmp -Force
$cli = Get-ChildItem -Path $tmp -Recurse -Filter 'whisper-cli.exe' | Select-Object -First 1
if (-not $cli) { throw "O zip $nome não traz whisper-cli.exe" }
$destino = Join-Path $PSScriptRoot '../src-tauri/binaries/whisper'
New-Item -ItemType Directory -Force -Path $destino | Out-Null
Copy-Item $cli.FullName $destino -Force
Get-ChildItem -Path $cli.DirectoryName -Filter '*.dll' | ForEach-Object { Copy-Item $_.FullName $destino -Force }
"$tag $nome" | Out-File -Encoding utf8 (Join-Path $destino 'whisper-VERSAO.txt')
Get-ChildItem $destino | ForEach-Object { Write-Host " - $($_.Name) $($_.Length)" }
& (Join-Path $destino 'whisper-cli.exe') --help | Select-Object -First 2
