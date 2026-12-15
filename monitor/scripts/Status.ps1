. (Join-Path $PSScriptRoot 'Common.ps1')
Invoke-MonitorMaintenance 'status'
& (Join-Path $PSScriptRoot 'Links.ps1') -Action Status
