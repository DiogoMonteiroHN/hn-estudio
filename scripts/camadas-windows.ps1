# Camadas · Descarrega o que corre os modelos (ONNX Runtime com DirectML, da Microsoft) para o instalador Windows.
# Corre no GitHub Actions antes do `tauri build`. Não entra no git. Vai para a pasta `camadas\` da instalação e só o processo da
# análise o abre (src-tauri/src/camadas/). Versões fixas e conferidas; os modelos descarregam-se na primeira vez, no editor.
$ErrorActionPreference = 'Stop'
$tmp = Join-Path $env:RUNNER_TEMP 'camadas'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$destino = Join-Path $PSScriptRoot '../src-tauri/binaries/camadas'
New-Item -ItemType Directory -Force -Path $destino | Out-Null
function Trazer($pacote, $versao, $sha256, $ficheiros) {
  $zip = Join-Path $tmp "$pacote.zip"
  Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/$pacote/$versao/$pacote.$versao.nupkg" -OutFile $zip -MaximumRetryCount 4 -RetryIntervalSec 5
  $veio = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
  if ($veio -ne $sha256) { throw "$pacote $versao veio diferente do esperado: $veio" }
  $pasta = Join-Path $tmp $pacote
  Expand-Archive -Path $zip -DestinationPath $pasta -Force
  foreach ($f in $ficheiros.GetEnumerator()) { Copy-Item (Join-Path $pasta $f.Key) (Join-Path $destino $f.Value) -Force }
}
Trazer 'microsoft.ml.onnxruntime.directml' '1.24.4' '57e9f11b73437bef7a309496135d4c1f96b1a8e9ddba60013fa27bfc1d788681' @{
  'runtimes/win-x64/native/onnxruntime.dll' = 'onnxruntime.dll'
  'LICENSE' = 'onnxruntime-LICENSE.txt'
  'ThirdPartyNotices.txt' = 'onnxruntime-ThirdPartyNotices.txt'
}
Trazer 'microsoft.ai.directml' '1.15.4' '4e7cb7ddce8cf837a7a75dc029209b520ca0101470fcdf275c1f49736a3615b9' @{
  'bin/x64-win/DirectML.dll' = 'DirectML.dll'
  'LICENSE.txt' = 'DirectML-LICENSE.txt'
}
Get-ChildItem $destino | ForEach-Object { Write-Host " - $($_.Name) $($_.Length)" }
