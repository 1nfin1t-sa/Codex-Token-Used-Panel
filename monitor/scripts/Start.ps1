. (Join-Path $PSScriptRoot 'Common.ps1')
$start=Start-Process -FilePath $launcher -ArgumentList '--start' -WindowStyle Hidden -WorkingDirectory $root -PassThru
if(!$start.WaitForExit(25000) -or $start.ExitCode -ne 0){throw 'Startup timed out or health verification failed.'}
Invoke-MonitorMaintenance 'status'
