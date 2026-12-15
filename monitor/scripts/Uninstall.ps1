[CmdletBinding()]
param([switch]$ConfirmRemoval,[switch]$Rollback)
if(!$ConfirmRemoval){throw 'Removal deletes the monitor index. Confirm explicitly with -ConfirmRemoval or use Manage.'}
. (Join-Path $PSScriptRoot 'Common.ps1')
$action=if($Rollback){'rollback'}else{'remove'}
Invoke-MonitorMaintenance ('test-'+$action)
& (Join-Path $PSScriptRoot 'Links.ps1') -Action Remove
Invoke-MonitorMaintenance $action
if([IO.Path]::GetFullPath($runtime) -ne (Join-Path $expected 'node.exe')){throw 'Runtime path check failed.'}
if((Get-MonitorDigest $runtime) -ne $install.files.'node.exe'){throw 'Changed runtime retained.'}
Remove-Item -LiteralPath $runtime
if(!$Rollback -and $root -eq $expected -and ![IO.Directory]::GetFileSystemEntries($root).Count){[IO.Directory]::Delete($root,$false)}
