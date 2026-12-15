param([Parameter(Mandatory=$true)][ValidateSet('Enable','Disable','Status')][string]$Action)
. (Join-Path $PSScriptRoot 'Common.ps1')
& (Join-Path $PSScriptRoot 'Links.ps1') -Action $Action
