. (Join-Path $PSScriptRoot 'Common.ps1')
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$form=New-Object Windows.Forms.Form
$form.Text='Local Token Usage 管理'
$form.Font=New-Object Drawing.Font('Microsoft JhengHei UI',10)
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
  $a=if($svc.ready){'服務就緒'}elseif($svc.alive){'索引更新中'}else{'已停止'}
  $b=if($links.Login){'登入自啟已開'}else{'登入自啟已關'}
  $c=if($svc.enabled){'外掛已開'}else{'外掛已關'}
  $label.Text="$a   ·   $b   ·   $c"
}
foreach($pair in @('重新檢查|check','啟動或恢復服務|start','暫停服務|stop','啟用登入自動啟動|login','停用登入自動啟動|off','啟用外掛|enable','停用外掛|disable','回復 V1|rollback','解除安裝|remove')){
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
          if([Windows.Forms.MessageBox]::Show('回復本工具的 V1 版本及外掛設定，保留最新用量索引，移除登入自啟與捷徑？','回復 V1','YesNo','Question') -eq 'Yes'){
            & (Join-Path $PSScriptRoot 'Rollback.ps1') -ConfirmRollback
            $form.Close();return
          }
        }
        'remove' {
          if([Windows.Forms.MessageBox]::Show('移除本工具、外掛設定、快取、自啟動、索引與回復備份？原始 Codex 對話與用量檔會保留。','解除安裝','YesNo','Warning') -eq 'Yes'){
            & (Join-Path $PSScriptRoot 'Uninstall.ps1') -ConfirmRemoval
            $form.Close();return
          }
        }
      }
      Update-MonitorStatus
    }catch{[Windows.Forms.MessageBox]::Show('未能完成操作。為保護已變更的檔案，請檢查安裝狀態。'+$_.Exception.Message,'Local Token Usage')|Out-Null}
    finally{$form.UseWaitCursor=$false}
  })
  $box.Controls.Add($button)
}
Update-MonitorStatus
[void]$form.ShowDialog()
$form.Dispose()
