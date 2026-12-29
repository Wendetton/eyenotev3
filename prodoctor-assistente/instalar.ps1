# Copia o assistente para a pasta do usuário, cria o atalho de inicialização e abre.
param([switch]$Remover)
$ErrorActionPreference = 'Stop'
$dest = Join-Path $env:LOCALAPPDATA 'EyenoteAssistente'
$link = Join-Path ([Environment]::GetFolderPath('Startup')) 'EyeNote no ProDoctor.lnk'

function Stop-Assistant {
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
    Where-Object { $_.CommandLine -and $_.CommandLine.Contains((Join-Path $dest 'assistente.ps1')) } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
}

try {
  Stop-Assistant
  if ($Remover) {
    if (Test-Path -LiteralPath $link) { Remove-Item -LiteralPath $link }
    if (Test-Path -LiteralPath $dest) { Start-Sleep -Seconds 1; Remove-Item -LiteralPath $dest -Recurse -Force }
    Write-Host 'Assistente removido.'; return
  }

  Write-Host '=== Assistente do EyeNote para o ProDoctor ===' -ForegroundColor Cyan
  $doctors = @{ '1' = @('Dr. Fernando', 'xqw91md52y'); '2' = @('Dr. Paulo', 'ztnz7qyvshe') }
  do { $n = (Read-Host "Quem atende neste computador? 1 = Dr. Fernando, 2 = Dr. Paulo").Trim() } until ($doctors.ContainsKey($n))

  [void](New-Item -ItemType Directory -Force -Path $dest)
  foreach ($f in 'assistente.ps1', 'nucleo.ps1', 'janelas.cs') { Copy-Item -LiteralPath (Join-Path $PSScriptRoot $f) -Destination $dest -Force }
  $cfgFile = Join-Path $dest 'config.json'
  $cfg = @{ siteUrl = 'https://eyenotev3.vercel.app'; tecla = 'Ctrl+Space' }
  if (Test-Path -LiteralPath $cfgFile) {
    $o = [IO.File]::ReadAllText($cfgFile) | ConvertFrom-Json
    if ($o.siteUrl) { $cfg.siteUrl = $o.siteUrl }
    if ($o.tecla -and $o.tecla -ne 'F9') { # F9 era o padrão antigo
      $cfg.tecla = $o.tecla }
  }
  $cfg.medico = $doctors[$n][0]; $cfg.docId = $doctors[$n][1]
  [IO.File]::WriteAllText($cfgFile, ($cfg | ConvertTo-Json))

  $s = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
  $s.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $s.Arguments = "-NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$(Join-Path $dest 'assistente.ps1')`""
  $s.WorkingDirectory = $dest; $s.WindowStyle = 7
  $s.Save()
  Invoke-Item -LiteralPath $link

  Write-Host ''
  Write-Host "Pronto. No ProDoctor, clique no campo da evolução e aperte $($cfg.tecla -replace 'Space', 'Espaço')." -ForegroundColor Green
  Write-Host 'O assistente abre sozinho quando o Windows liga. O ícone fica perto do relógio.'
} catch { Write-Host "ERRO: $($_.Exception.Message)" -ForegroundColor Red }
