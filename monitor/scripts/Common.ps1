$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Split-Path $PSScriptRoot -Parent))
$expected=[IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'CodexUsageMonitor'))
if($root -ne $expected){throw 'Use the installed maintenance scripts.'}
foreach($f in '','scripts','data','node.exe','install.json','LocalTokenUsage.exe','scripts\maintenance.js'){
  if((Get-Item -LiteralPath (Join-Path $root $f) -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Linked path refused.'}
}
$install=Get-Content -LiteralPath (Join-Path $root 'install.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if($install.id -ne 'usage-local-v2.0.0' -or $install.root -ne $root){throw 'Unknown installation.'}
function Get-MonitorDigest([string]$File) {
  $s=[IO.File]::OpenRead($File)
  $algo=[Security.Cryptography.SHA256]::Create()
  try{return [BitConverter]::ToString($algo.ComputeHash($s)).Replace('-','')}finally{$algo.Dispose();$s.Dispose()}
}
$runtime=Join-Path $root 'node.exe'
$launcher=Join-Path $root 'LocalTokenUsage.exe'
foreach($f in 'node.exe','scripts\maintenance.js','LocalTokenUsage.exe'){
  if((Get-MonitorDigest (Join-Path $root $f)) -ne $install.files.$f){throw 'Component changed, operation declined.'}
}
function Invoke-MonitorMaintenance([string]$Operation){
  & $runtime (Join-Path $PSScriptRoot 'maintenance.js') $Operation
  if($LASTEXITCODE){throw "Operation failed ($Operation)"}
}
