. (Join-Path $PSScriptRoot 'Common.ps1')
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$form=New-Object Windows.Forms.Form
$form.Text='Local Token Usage Manager'
$form.Font=New-Object Drawing.Font('Segoe UI',10)
$form.StartPosition='CenterScreen'
$form.AutoSize=$true
$form.AutoSizeMode='GrowAndShrink'
$form.MaximizeBox=$false
$box=New-Object Windows.Forms.FlowLayoutPanel
$box.AutoSize=$true
$box.FlowDirection='TopDown'
$box.Padding=12
$form.Controls.Add($box)
$label=New-Object Windows.Forms.Label
$label.AutoSize=$true
$label.Margin=8
$box.Controls.Add($label)
function Update-MonitorStatus {
  $svc=Invoke-MonitorMaintenance 'status'|ConvertFrom-Json
  $links=& (Join-Path $PSScriptRoot 'Links.ps1') -Action Status
  $a=if($svc.ready){'Service ready'}elseif($svc.alive){'Indexing'}else{'Stopped'}
  $b=if($links.Login){'Login start on'}else{'Login start off'}
  $c=if($svc.enabled){'Plugin on'}else{'Plugin off'}
  $label.Text="$a   ·   $b   ·   $c"
}
foreach($pair in @('Refresh status|check','Start or resume service|start','Pause service|stop','Enable startup at sign-in|login','Disable startup at sign-in|off','Enable plugin|enable','Disable plugin|disable','Restore V1|rollback','Uninstall|remove')){
  $parts=$pair.Split('|')
  $button=New-Object Windows.Forms.Button
  $button.Width=352;$button.Height=38;$button.Text=$parts[0];$button.Tag=$parts[1]
  $button.Add_Click({
    $form.UseWaitCursor=$true
    try{
      switch($this.Tag){
        'start' {& (Join-Path $PSScriptRoot 'Start.ps1')|Out-Null}
        'stop' {& (Join-Path $PSScriptRoot 'Stop.ps1')|Out-Null}
        'login' {& (Join-Path $PSScriptRoot 'Links.ps1') -Action Enable}
        'off' {& (Join-Path $PSScriptRoot 'Links.ps1') -Action Disable}
        'enable' {Invoke-MonitorMaintenance 'enable'}
        'disable' {Invoke-MonitorMaintenance 'disable'}
        'rollback' {
          if([Windows.Forms.MessageBox]::Show('Restore V1 and its plugin settings? This keeps the current usage index and removes shortcuts and startup at sign-in.','Restore V1','YesNo','Question') -eq 'Yes'){
            & (Join-Path $PSScriptRoot 'Rollback.ps1') -ConfirmRollback
            $form.Close();return
          }
        }
        'remove' {
          if([Windows.Forms.MessageBox]::Show('Remove Local Token Usage, its plugin settings, cache, startup entry, index and recovery backup? Original Codex conversations and usage logs will be kept.','Uninstall','YesNo','Warning') -eq 'Yes'){
            & (Join-Path $PSScriptRoot 'Uninstall.ps1') -ConfirmRemoval
            $form.Close();return
          }
        }
      }
      Update-MonitorStatus
    }catch{[Windows.Forms.MessageBox]::Show('Could not complete this action. Check your installation. '+$_.Exception.Message,'Local Token Usage')|Out-Null}
    finally{$form.UseWaitCursor=$false}
  })
  $box.Controls.Add($button)
}
Update-MonitorStatus
[void]$form.ShowDialog()
$form.Dispose()
