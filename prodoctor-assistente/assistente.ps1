# Assistente do EyeNote para o ProDoctor (instalado no Windows).
# Ctrl+Espaço mostra a refração do paciente selecionado no EyeNote; de novo, cola na evolução.
# (O atalho muda em config.json. As teclas F1 a F12 controlam volume e brilho em muitos teclados.)
# Nunca salva a evolução. O registro (assistente.log) não guarda nome nem dado de paciente.

$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$logFile = Join-Path $here 'assistente.log'
function Write-Log([string]$s) {
  try {
    if ((Test-Path -LiteralPath $logFile) -and (Get-Item -LiteralPath $logFile).Length -gt 500KB) { Remove-Item -LiteralPath $logFile }
    Add-Content -LiteralPath $logFile -Value "$(Get-Date -Format 'dd/MM/yyyy HH:mm:ss') - $s" -Encoding UTF8
  } catch {}
}

# Falha na abertura (fora dos atalhos, que tratam os próprios erros): registra e sai.
trap { Write-Log "ERRO: $($_.Exception.Message) (linha $($_.InvocationInfo.ScriptLineNumber))"; exit 1 }

$mutex = New-Object Threading.Mutex($false, 'EyenoteAssistenteProDoctor')
try { if (-not $mutex.WaitOne(0)) { exit } } catch [Threading.AbandonedMutexException] {}

try {
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing, System.Runtime.WindowsRuntime
  Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $here 'janelas.cs'))) -ReferencedAssemblies System.Windows.Forms, System.Drawing
  . (Join-Path $here 'nucleo.ps1')
  [void][Win]::SetProcessDPIAware()
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $config = [IO.File]::ReadAllText((Join-Path $here 'config.json')) | ConvertFrom-Json
  $cut = ConvertFrom-Shortcut $config.tecla
  $key = [Windows.Forms.Keys]($cut.Key)
} catch { Write-Log "ERRO ao iniciar: $($_.Exception.Message)"; exit 1 }

# A configuração do Firebase vem do site; a cópia salva serve se o site estiver fora do ar.
$script:firebase = $null
function Get-Firebase {
  if ($script:firebase) { return $script:firebase }
  $cache = Join-Path $here 'firebase-config.json'
  try {
    $fb = Invoke-RestMethod -Uri "$($config.siteUrl)/api/print-agent-config" -TimeoutSec 8
    if (-not $fb.projectId) { throw 'resposta sem projectId' }
    [IO.File]::WriteAllText($cache, ($fb | ConvertTo-Json))
  } catch {
    if (-not (Test-Path -LiteralPath $cache)) { throw 'Sem conexão com o EyeNote. Confira a internet e tente de novo.' }
    $fb = [IO.File]::ReadAllText($cache) | ConvertFrom-Json
  }
  $script:firebase = $fb
  return $fb
}

# ---------- Leitura do nome na tela (OCR do próprio Windows; nada sai do computador) ----------
[void][Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
[void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$asTask = [WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
function Wait-WinRt($op, [Type]$type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  if (-not $task.Wait(15000)) { throw 'tempo esgotado na leitura da tela' }
  return $task.Result
}
# A imagem mostra o prontuário: não pode sobrar nenhuma em disco.
function Clear-Shots {
  for ($n = 0; $n -lt 10; $n++) {
    $left = @(Get-ChildItem -LiteralPath ([IO.Path]::GetTempPath()) -Filter 'eyenote-tela-*.png' -ErrorAction SilentlyContinue)
    if ($left.Count -eq 0) { return }
    $left | Remove-Item -Force -ErrorAction SilentlyContinue
    if ($n -gt 0) { [GC]::Collect(); [GC]::WaitForPendingFinalizers(); Start-Sleep -Milliseconds 100 }
  }
  Write-Log 'AVISO: não consegui apagar uma imagem temporária da tela.'
}
function Get-Shot([IntPtr]$h) {
  $r = [Win]::Bounds($h)
  $shot = New-Object Drawing.Bitmap($r.Width, $r.Height)
  $g = [Drawing.Graphics]::FromImage($shot)
  try { $g.CopyFromScreen($r.X, $r.Y, 0, 0, $shot.Size) } finally { $g.Dispose() }
  return $shot
}
# Devolve o retângulo da linha onde o nome completo aparece, ou $null.
function Find-Name($shot, [string]$name) {
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if (-not $engine) { throw 'Windows sem idioma de leitura de tela instalado' }
  foreach ($zoom in 1, 2) {
    $file = Join-Path ([IO.Path]::GetTempPath()) "eyenote-tela-$([Guid]::NewGuid()).png"
    $stream = $null
    try {
      $img = New-Object Drawing.Bitmap($shot, (New-Object Drawing.Size(($shot.Width * $zoom), ($shot.Height * $zoom))))
      try { $img.Save($file, [Drawing.Imaging.ImageFormat]::Png) } finally { $img.Dispose() }
      $sf = Wait-WinRt ([Windows.Storage.StorageFile]::GetFileFromPathAsync($file)) ([Windows.Storage.StorageFile])
      $stream = Wait-WinRt ($sf.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
      $dec = Wait-WinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
      $bmp = Wait-WinRt ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
      $res = Wait-WinRt ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
    } finally {
      if ($stream) { try { ([IDisposable]$stream).Dispose() } catch {} }
      $stream = $null; Clear-Shots
    }
    foreach ($line in $res.Lines) {
      if (-not (Test-NameInLine $line.Text $name)) { continue }
      $box = [Drawing.RectangleF]::Empty
      foreach ($w in $line.Words) {
        $b = $w.BoundingRect
        $x = New-Object Drawing.RectangleF(($b.X / $zoom), ($b.Y / $zoom), ($b.Width / $zoom), ($b.Height / $zoom))
        $box = if ($box.IsEmpty) { $x } else { [Drawing.RectangleF]::Union($box, $x) }
      }
      $box.Inflate(8, 6)
      $box.Intersect((New-Object Drawing.RectangleF(0, 0, $shot.Width, $shot.Height)))
      return [Drawing.Rectangle]::Truncate($box)
    }
  }
  return $null
}

# ---------- Painel ----------
$font = New-Object Drawing.Font('Segoe UI', 10)
$form = New-Object QuietForm
$form.FormBorderStyle = 'None'; $form.StartPosition = 'Manual'; $form.AutoSize = $true; $form.AutoSizeMode = 'GrowAndShrink'
$form.BackColor = [Drawing.Color]::White; $form.Font = $font; $form.Padding = New-Object Windows.Forms.Padding(0, 0, 0, 12)
$flow = New-Object Windows.Forms.FlowLayoutPanel
$flow.FlowDirection = 'TopDown'; $flow.WrapContents = $false; $flow.AutoSize = $true; $flow.AutoSizeMode = 'GrowAndShrink'
$form.Controls.Add($flow)
function New-Line([float]$size, [string]$style, [string]$family = 'Segoe UI') {
  $l = New-Object Windows.Forms.Label
  $l.AutoSize = $true; $l.UseMnemonic = $false
  $l.MinimumSize = New-Object Drawing.Size(480, 0); $l.MaximumSize = New-Object Drawing.Size(480, 0)
  $l.Padding = New-Object Windows.Forms.Padding(14, 6, 14, 4); $l.Margin = New-Object Windows.Forms.Padding(0)
  $l.Font = New-Object Drawing.Font($family, $size, [Drawing.FontStyle]$style)
  $flow.Controls.Add($l); return $l
}
$lblTitle = New-Line 11 'Bold'; $lblTitle.ForeColor = [Drawing.Color]::White
$lblName = New-Line 13 'Bold'
$lblCheck = New-Line 10 'Regular'
$pic = New-Object Windows.Forms.PictureBox
$pic.Size = New-Object Drawing.Size(452, 44); $pic.SizeMode = 'Zoom'; $pic.BorderStyle = 'FixedSingle'
$pic.Margin = New-Object Windows.Forms.Padding(14, 2, 14, 6); $flow.Controls.Add($pic)
$lblText = New-Line 12 'Regular' 'Consolas'; $lblText.BackColor = [Drawing.Color]::FromArgb(243, 244, 246)
$lblKeys = New-Line 10 'Bold'

$colors = @{ ok = [Drawing.Color]::FromArgb(21, 128, 61); alerta = [Drawing.Color]::FromArgb(185, 28, 28); info = [Drawing.Color]::FromArgb(55, 65, 81) }
$hideTimer = New-Object Windows.Forms.Timer
$script:pending = $null

function Hide-Panel {
  $hideTimer.Stop(); $form.Hide(); $script:pending = $null
  $hot.Remove(2); $hot.Remove(3)
  if ($pic.Image) { $pic.Image.Dispose(); $pic.Image = $null }
}
function Show-Panel([string]$color, [string]$title, [string]$name = '', [string]$check = '', $crop = $null, [string]$text = '', [string]$keys = '', [int]$seconds = 5) {
  $hideTimer.Stop()
  $lblTitle.BackColor = $colors[$color]; $lblTitle.Text = $title
  $lblCheck.ForeColor = $colors[$color]
  foreach ($p in @($lblName, $name), @($lblCheck, $check), @($lblText, $text), @($lblKeys, $keys)) { $p[0].Text = $p[1]; $p[0].Visible = [bool]$p[1] }
  if ($pic.Image) { $pic.Image.Dispose() }
  $pic.Image = $crop; $pic.Visible = [bool]$crop
  $form.PerformLayout()
  $area = [Windows.Forms.Screen]::FromHandle([Win]::GetForegroundWindow()).WorkingArea
  $form.Location = New-Object Drawing.Point(($area.Right - $form.Width - 24), ($area.Bottom - $form.Height - 24))
  $form.Show(); $form.Refresh()
  if ($seconds -gt 0) { $hideTimer.Interval = $seconds * 1000; $hideTimer.Start() }
}
function Test-ProDoctorInFront([IntPtr]$h) {
  try { return (Get-Process -Id ([Win]::Pid($h))).ProcessName -like '*prodoctor*' } catch { return $false }
}

# ---------- Atalho: buscar, conferir e mostrar ----------
function Start-Preview {
  Hide-Panel
  $top = [Win]::GetForegroundWindow()
  if (-not (Test-ProDoctorInFront $top)) {
    Show-Panel 'info' 'Abra a evolução no ProDoctor' -check "Clique no campo da evolução e aperte $($cut.Label) de novo."; return
  }
  Start-Sleep -Milliseconds 120 # deixa o painel anterior sumir antes da foto: ele mostra o nome
  $shot = Get-Shot $top
  try {
    Show-Panel 'info' 'Buscando no EyeNote...' -seconds 0
    $fb = Get-Firebase
    $sel = Get-SelectedPatient $fb $config.docId
    if (-not $sel) { Show-Panel 'info' 'Nenhum paciente selecionado no EyeNote' -check 'Selecione o paciente no EyeNote e tente de novo.'; return }
    $data = Get-FirestoreDoc $fb "documents/$($config.docId)/patients/$([Uri]::EscapeDataString($sel.Id))"
    if (-not $data) { Show-Panel 'info' 'Sem refração no EyeNote' -name $sel.Name -check 'Nada foi preenchido para este paciente.'; return }
    $ref = Get-RefractionText $data (Get-Date)

    $box = $null; $readError = $false
    try { $box = Find-Name $shot $sel.Name } catch { $readError = $true; Write-Log "Leitura da tela falhou: $($_.Exception.Message)" }
    $crop = if ($box) { $shot.Clone($box, $shot.PixelFormat) } else { $null }
    if ($box) { Write-Log "Nome conferido em x$($box.X) y$($box.Y) l$($box.Width) a$($box.Height), janela $($shot.Width)x$($shot.Height)" }
    else { Write-Log 'Nome não encontrado na tela.' }

    $problems = @()
    if ($readError) { $problems += 'Não consegui ler a tela do ProDoctor. Confira o paciente você mesmo.' }
    elseif (-not $box) { $problems += 'ATENÇÃO: não encontrei este nome na tela do ProDoctor. Pode ser outro paciente.' }
    if (-not $ref.Filled) { $problems += 'ATENÇÃO: o grau está todo zerado no EyeNote.' }

    if ($problems.Count) {
      Show-Panel 'alerta' 'Confira antes de inserir' $sel.Name ($problems -join "`n") $crop $ref.Text "$($cut.Force) insere mesmo assim   |   Esc cancela" 40
    } else {
      Show-Panel 'ok' 'Refração do EyeNote' $sel.Name 'Nome encontrado nesta parte da tela do ProDoctor. Confira:' $crop $ref.Text "$($cut.Label) insere onde está o cursor   |   Esc cancela" 40
    }
    $script:pending = @{ Top = $top; Id = $sel.Id; Name = $sel.Name; Text = $ref.Text; Matched = [bool]$box; Force = [bool]$problems.Count; Since = [DateTime]::UtcNow }
    [void]$hot.Add(2, $cut.Ctrl, $true, $key); [void]$hot.Add(3, $false, $false, [Windows.Forms.Keys]::Escape)
  } finally { $shot.Dispose() }
}

# ---------- Atalho de novo: conferir outra vez e colar ----------
function Invoke-Insert([bool]$force) {
  $p = $script:pending
  # Teclas apertadas enquanto o painel carregava não valem como confirmação.
  if (([DateTime]::UtcNow - $p.Since).TotalMilliseconds -lt 700) { return }
  if ($p.Force -and -not $force) { return }
  Hide-Panel
  if (-not [Win]::WaitKeysUp($key, 3000)) { Show-Panel 'alerta' 'Nada foi inserido' -check 'Solte as teclas e tente de novo.'; return }
  Start-Sleep -Milliseconds 150

  $why = $null
  if ([Win]::GetForegroundWindow() -ne $p.Top) { $why = 'O ProDoctor não estava na frente.' }
  if (-not $why) {
    $sel = Get-SelectedPatient (Get-Firebase) $config.docId
    if (-not $sel -or $sel.Id -ne $p.Id) { $why = 'O paciente selecionado no EyeNote mudou.' }
  }
  if (-not $why -and $p.Matched) {
    $shot = Get-Shot $p.Top
    try { if (-not (Find-Name $shot $p.Name)) { $why = 'O nome do paciente não está mais na tela do ProDoctor.' } } finally { $shot.Dispose() }
  }
  if (-not $why -and [Win]::GetForegroundWindow() -ne $p.Top) { $why = 'O ProDoctor não estava na frente.' }
  if ($why) { Write-Log 'Inserção cancelada pela segunda conferência.'; Show-Panel 'alerta' 'Nada foi inserido' -check "$why Aperte $($cut.Label) para começar de novo." -seconds 8; return }

  $old = $null; try { if ([Windows.Forms.Clipboard]::ContainsText()) { $old = [Windows.Forms.Clipboard]::GetText() } } catch {}
  try {
    [Windows.Forms.Clipboard]::SetText((($p.Text + "`n") -replace "`n", "`r`n"))
    $sent = [Win]::CtrlV()
    Start-Sleep -Milliseconds 1000 # o ProDoctor precisa ler antes de devolvermos o texto anterior
  } finally {
    try { if ($old) { [Windows.Forms.Clipboard]::SetText($old) } else { [Windows.Forms.Clipboard]::Clear() } } catch {}
  }
  if (-not $sent) { Write-Log 'O Windows recusou o envio das teclas.'; Show-Panel 'alerta' 'O Windows não deixou inserir' -check 'Tente de novo.'; return }
  Write-Log "Refração enviada$(if ($force) { ' (confirmação manual)' })."
  Show-Panel 'ok' 'Enviado para o ProDoctor' -check 'Confira o texto na evolução e salve.' -seconds 4
}

$hot = New-Object HotkeyWindow
$hot.add_Pressed({
  param($id)
  try {
    if ($id -eq 3) { Hide-Panel }
    elseif ($script:pending) { Invoke-Insert ($id -eq 2) }
    elseif ($id -eq 1) { Start-Preview }
  } catch {
    Write-Log "ERRO: $($_.Exception.Message) (linha $($_.InvocationInfo.ScriptLineNumber))"
    try { Hide-Panel; Show-Panel 'alerta' 'Nada foi confirmado' -check "$($_.Exception.Message)`nConfira a evolução antes de tentar de novo." -seconds 8 } catch {}
  }
})
$hideTimer.add_Tick({ try { Hide-Panel } catch {} })

$tray = New-Object Windows.Forms.NotifyIcon
$tray.Icon = [Drawing.SystemIcons]::Information; $tray.Text = "EyeNote no ProDoctor ($($cut.Label))"
$menu = New-Object Windows.Forms.ContextMenuStrip
[void]$menu.Items.Add("Médico: $($config.medico)"); $menu.Items[0].Enabled = $false
$menu.Items.Add('Sair').add_Click({ [Windows.Forms.Application]::Exit() })
$tray.ContextMenuStrip = $menu; $tray.Visible = $true

Clear-Shots
if ($hot.Add(1, $cut.Ctrl, $false, $key)) {
  Write-Log "Assistente pronto. Tecla: $($cut.Label)."
  $tray.ShowBalloonTip(4000, 'EyeNote no ProDoctor', "Pronto. Na evolução, aperte $($cut.Label).", 'Info')
} else {
  Write-Log "A tecla $($cut.Label) já está em uso por outro programa."
  $tray.ShowBalloonTip(10000, 'EyeNote no ProDoctor', "A tecla $($cut.Label) já está em uso por outro programa. Troque em config.json.", 'Warning')
}
try { [Windows.Forms.Application]::Run() } finally { $tray.Visible = $false; $tray.Dispose(); $hot.Remove(1); Hide-Panel }
