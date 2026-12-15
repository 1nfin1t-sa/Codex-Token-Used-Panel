param([switch]$ConfirmRollback)
if(!$ConfirmRollback){throw 'Confirm V1 rollback with -ConfirmRollback.'}
& (Join-Path $PSScriptRoot 'Uninstall.ps1') -ConfirmRemoval -Rollback
& (Join-Path $PSScriptRoot 'Start.ps1')
