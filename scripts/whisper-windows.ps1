# F1 · Descarrega o whisper.cpp (whisper-cli.exe + DLLs, licença MIT) para o instalador Windows.
# Corre no GitHub Actions antes do `tauri build`. Não entra no git. Vai para a pasta `whisper\` da instalação
# (as DLLs ficam ao lado do exe). Os modelos NÃO vão no instalador: descarregam-se na primeira vez.
$ErrorActionPreference = 'Stop'
$repo = 'ggml-org/whisper.cpp'
$tmp = Join-Path $env:RUNNER_TEMP 'whisper'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
# A release mais recente pode ainda não ter os binários (a v1.9.6 saiu sem ficheiros): procura-se, das 15 mais
# recentes, a primeira que tenha o zip de CPU para Windows x64 (sem CUDA/BLAS/Vulkan, que pedem drivers ou DLLs extra).
$releases = gh api "repos/$repo/releases?per_page=15" | ConvertFrom-Json
$tag = $null; $nome = $null
foreach ($r in $releases) {
  $nomes = @($r.assets | ForEach-Object { $_.name })
  $nome = @('whisper-bin-x64.zip', 'whisper-cpu-bin-x64.zip') | Where-Object { $nomes -contains $_ } | Select-Object -First 1
  if (-not $nome) {
    $nome = $nomes | Where-Object { $_ -match 'bin-x64\.zip$' -and $_ -notmatch 'cublas|cuda|blas|vulkan|openvino|arm|win32' } | Select-Object -First 1
  }
  if ($nome) { $tag = $r.tag_name; break }
  Write-Host "Release $($r.tag_name) sem zip para Windows x64 ($($nomes.Count) ficheiros); a ver a anterior"
}
if (-not $nome) { throw "Não encontrei um zip do whisper-cli para Windows x64 nas últimas releases de $repo" }
Write-Host "whisper.cpp escolhido: $tag / $nome"
gh release download $tag --repo $repo --pattern $nome --dir $tmp --clobber
if (-not (Test-Path (Join-Path $tmp $nome))) { throw "A descarga de $nome falhou" }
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
