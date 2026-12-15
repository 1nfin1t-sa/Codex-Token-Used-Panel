. (Join-Path $PSScriptRoot 'Common.ps1')
Invoke-MonitorMaintenance 'stop'
Invoke-MonitorMaintenance 'status'
