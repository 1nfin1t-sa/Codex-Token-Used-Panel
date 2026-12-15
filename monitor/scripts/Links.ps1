param([ValidateSet('Check','Status','Install','Enable','Disable','Remove')][string]$Action='Status')
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'CodexUsageMonitor'))
$dest=Join-Path $root 'LocalTokenUsage.exe'
$startup=[Environment]::GetFolderPath('Startup')
$programs=[Environment]::GetFolderPath('Programs')
if($env:MONITOR_TEST_LINKS){
  $temp=[IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')+'\usage-test-'
  if(!$root.StartsWith($temp,[StringComparison]::OrdinalIgnoreCase)){throw 'Fixture path refused.'}
  $programs=Join-Path $env:LOCALAPPDATA 'TestPrograms'
  $startup=Join-Path $programs 'TestStartup'
}
$folder=Join-Path $programs 'Local Token Usage'
$login=Join-Path $startup 'CodexUsageMonitor.lnk'
$off=Join-Path $root 'data\startup-off'
$ps=Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$manage='Local Token Usage Manager.lnk'
$defs=[ordered]@{}
$defs[$login]=@($dest,'--login')
$defs[(Join-Path $folder 'Local Token Usage.lnk')]=@($dest,'--open')
$defs[(Join-Path $folder 'Local Token Usage (Codex).lnk')]=@($dest,'--codex')
$defs[(Join-Path $folder $manage)]=@($ps,('-NoProfile -WindowStyle Hidden -File "'+(Join-Path $root 'scripts\Manage.ps1')+'"'))
$w=New-Object -ComObject WScript.Shell
foreach($f in @($folder,$off,$startup)+@($defs.Keys)){
  if((Test-Path -LiteralPath $f) -and ((Get-Item -LiteralPath $f -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Linked location refused.'}
}
foreach($f in $defs.Keys){
  if(Test-Path -LiteralPath $f){
    $l=$w.CreateShortcut($f)
    if($l.TargetPath -ne $defs[$f][0] -or $l.Arguments -ne $defs[$f][1]){throw 'Changed or unrelated shortcut retained.'}
  }
}
if($Action -eq 'Check'){return}
if($Action -eq 'Status'){return [PSCustomObject]@{Login=(Test-Path -LiteralPath $login);Startup=$login;Programs=$folder}}
if($Action -eq 'Enable' -and (Test-Path -LiteralPath $off)){Remove-Item -LiteralPath $off}
if($Action -eq 'Disable'){[IO.File]::WriteAllText($off,'disabled')}
foreach($f in $defs.Keys){
  if(($Action -eq 'Disable' -or $Action -eq 'Enable') -and $f -ne $login){continue}
  if($Action -eq 'Remove' -or $Action -eq 'Disable'){
    if(Test-Path -LiteralPath $f){Remove-Item -LiteralPath $f}
    continue
  }
  if($f -eq $login -and (Test-Path -LiteralPath $off)){continue}
  if(!(Test-Path -LiteralPath $f)){
    [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($f))|Out-Null
    $l=$w.CreateShortcut($f)
    $l.TargetPath=$defs[$f][0];$l.Arguments=$defs[$f][1];$l.WorkingDirectory=$root
    $l.WindowStyle=7;$l.Description='Local Token Usage';$l.Save()
  }
}
if($Action -eq 'Remove' -and (Test-Path -LiteralPath $folder) -and ![IO.Directory]::GetFileSystemEntries($folder).Count){[IO.Directory]::Delete($folder,$false)}
