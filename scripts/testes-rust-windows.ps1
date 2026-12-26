# Corre os testes do Rust no GitHub Actions, optimizados como o instalador: um defeito do compilador pode só aparecer assim
# (foi o caso com o Rust 1.97.0, a 22/12/2026).
# Os vídeos de prova fazem-se com o libx264, que o ffmpeg do instalador não traz: aqui usa-se a versão completa (GPL) da
# mesma série. Fica só na pasta temporária da máquina e nunca entra no instalador.
$ErrorActionPreference = 'Stop'
$repo = 'BtbN/FFmpeg-Builds'
$binarios = Join-Path $PSScriptRoot '../src-tauri/binaries'
$nome = (Get-Content (Join-Path $binarios 'ffmpeg-VERSAO.txt') -Raw).Trim() -replace '-lgpl-', '-gpl-'
$etiqueta = (Get-Content (Join-Path $binarios 'ffmpeg-ETIQUETA.txt') -Raw).Trim()
$tmp = Join-Path $env:RUNNER_TEMP 'ffmpeg-testes'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
gh release download $etiqueta --repo $repo --pattern $nome --dir $tmp --clobber
if ($LASTEXITCODE -ne 0) { throw "não descarreguei $nome" }
Expand-Archive -Path (Join-Path $tmp $nome) -DestinationPath $tmp -Force
$pasta = Get-ChildItem -Path $tmp -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'bin/ffmpeg.exe') } | Select-Object -First 1
Set-Location (Join-Path $PSScriptRoot '../src-tauri')
# A mesma característica que o `tauri build` liga: sem ela, metade voltava a compilar-se.
cargo test --release --lib --features tauri/custom-protocol --no-run --message-format=json | ForEach-Object {
  $m = $_ | ConvertFrom-Json
  if ($m.reason -eq 'compiler-artifact' -and $m.profile.test -and $m.executable) { $programa = $m.executable }
  if ($m.reason -eq 'compiler-message') { Write-Host $m.message.rendered }
}
if ($LASTEXITCODE -ne 0 -or -not $programa) { throw 'os testes não compilaram' }
# Corre-se o programa e não o `cargo test`: esse põe `target/release` à frente no PATH, e lá está o ffmpeg do instalador.
$env:PATH = "$(Join-Path $pasta.FullName 'bin');$env:PATH"
Get-CimInstance Win32_Processor | Select-Object Name, NumberOfLogicalProcessors | Format-List
foreach ($k in 1..4) {
  & $programa partes_guardadas
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
