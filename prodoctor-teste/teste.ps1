# Teste de compatibilidade com o ProDoctor instalado no Windows.
# Descobre se um programa externo consegue (1) ler o nome do paciente na tela e
# (2) escrever no campo da evolucao. Nao salva nada, nao usa a internet e nao grava
# no relatorio os textos do prontuario: so tipos de controle, tamanhos e sim/nao.
# O ProDoctor Cloud e feito com Chromium: a tela so fica legivel para outros programas
# depois que um leitor pede. Por isso o teste pede e espera; e tenta tambem reconhecer o
# nome pela imagem da janela (OCR do proprio Windows; a imagem e apagada em seguida).
# Mensagens sem acento de proposito: o PowerShell 5.1 le este arquivo como ANSI.

$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class Win {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)]
  public struct GUITHREADINFO {
    public int cbSize; public int flags;
    public IntPtr hwndActive, hwndFocus, hwndCapture, hwndMenuOwner, hwndMoveSize, hwndCaret;
    public RECT rcCaret;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct MOUSEINPUT { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)]
  public struct KEYBDINPUT { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)]
  public struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)]
  public struct INPUT { public uint type; public UNION u; }
  public delegate bool EnumProc(IntPtr h, IntPtr p);

  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint tid, ref GUITHREADINFO i);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, EnumProc f, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageTimeoutW")]
  static extern IntPtr SendText(IntPtr h, uint m, IntPtr w, StringBuilder l, uint f, uint t, out IntPtr r);
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] i, int size);

  public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }

  public static IntPtr Focus(IntPtr top) {
    uint pid; uint tid = GetWindowThreadProcessId(top, out pid);
    GUITHREADINFO g = new GUITHREADINFO(); g.cbSize = Marshal.SizeOf(typeof(GUITHREADINFO));
    return GetGUIThreadInfo(tid, ref g) ? g.hwndFocus : IntPtr.Zero;
  }
  public static string Class(IntPtr h) {
    StringBuilder s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString();
  }
  // WM_GETTEXT com limite de tempo, para nao travar se o programa nao responder.
  public static string Text(IntPtr h) {
    StringBuilder s = new StringBuilder(65536); IntPtr r;
    SendText(h, 0x000D, new IntPtr(65536), s, 2, 500, out r);
    return s.ToString();
  }
  // Janelas visiveis do processo e todos os controles dentro delas.
  public static IntPtr[] Windows(uint pid) {
    List<IntPtr> all = new List<IntPtr>();
    EnumProc child = delegate(IntPtr h, IntPtr p) { if (IsWindowVisible(h)) all.Add(h); return true; };
    EnumWindows(delegate(IntPtr h, IntPtr p) {
      if (IsWindowVisible(h) && Pid(h) == pid) { all.Add(h); EnumChildWindows(h, child, IntPtr.Zero); }
      return true;
    }, IntPtr.Zero);
    return all.ToArray();
  }

  static INPUT Key(ushort vk, ushort scan, uint flags) {
    INPUT i = new INPUT(); i.type = 1; i.u.ki.vk = vk; i.u.ki.scan = scan; i.u.ki.flags = flags; return i;
  }
  static bool Send(INPUT[] a) { return SendInput((uint)a.Length, a, Marshal.SizeOf(typeof(INPUT))) == a.Length; }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll", EntryPoint = "SendMessageTimeoutW")]
  static extern IntPtr SendRaw(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint t, out IntPtr r);
  public static int[] Rect(IntPtr h) { RECT r; GetWindowRect(h, out r); return new int[] { r.L, r.T, r.R - r.L, r.B - r.T }; }
  // WM_GETOBJECT com o identificador 1: e como o Chromium percebe que ha um leitor de tela.
  public static void AskAccessibility(IntPtr h) { IntPtr r; SendRaw(h, 0x003D, IntPtr.Zero, new IntPtr(1), 2, 1000, out r); }
  public static bool CtrlV() {
    return Send(new INPUT[] { Key(0x11, 0, 0), Key(0x56, 0, 0), Key(0x56, 0, 2), Key(0x11, 0, 2) });
  }
  public static bool Type(string t) {
    List<INPUT> a = new List<INPUT>();
    foreach (char c in t) { a.Add(Key(0, c, 4)); a.Add(Key(0, c, 6)); }
    return Send(a.ToArray());
  }
}
'@

function Simplify([string]$s) {
  $d = $s.Normalize([Text.NormalizationForm]::FormD)
  $sb = New-Object Text.StringBuilder
  foreach ($c in $d.ToCharArray()) {
    if ([Globalization.CharUnicodeInfo]::GetUnicodeCategory($c) -ne 'NonSpacingMark') { [void]$sb.Append($c) }
  }
  ($sb.ToString().ToUpperInvariant() -replace '\s+', ' ').Trim()
}

# So para carregar as funcoes acima em verificacoes automaticas.
if ($env:EYENOTE_TESTE_SO_CARREGAR) { return }

$report = New-Object Collections.Generic.List[string]
function Note([string]$s) { $report.Add($s); Write-Host "  $s" }
function YesNo([bool]$b) { if ($b) { 'SIM' } else { 'NAO' } }
function Ask([string]$q) { (Read-Host "$q (S/N)").Trim().ToUpper().StartsWith('S') }
function Countdown([string]$msg) {
  Write-Host ''
  Write-Host $msg -ForegroundColor Yellow
  for ($i = 8; $i -gt 0; $i--) { Write-Host "  $i..." ; Start-Sleep -Seconds 1 }
}

# Texto do elemento pela automacao do Windows, ou $null se ele nao expuser texto.
function UiaText($el) {
  $p = $null
  try { if ($el.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern, [ref]$p)) { return $p.Current.Value } } catch {}
  try { if ($el.TryGetCurrentPattern([Windows.Automation.TextPattern]::Pattern, [ref]$p)) { return $p.DocumentRange.GetText(100000) } } catch {}
  return $null
}
function FocusedUia([uint32]$targetPid) {
  try {
    $el = [Windows.Automation.AutomationElement]::FocusedElement
    if ($el -and $el.Current.ProcessId -eq $targetPid) { return $el }
  } catch {}
  return $null
}
# Percorre a tela pela automacao. Devolve quantos itens viu e onde o nome aparece.
function ScanUia($roots, [string]$name, [int]$seconds) {
  $walker = [Windows.Automation.TreeWalker]::ControlViewWalker
  $clock = [Diagnostics.Stopwatch]::StartNew()
  $queue = New-Object 'Collections.Generic.Queue[object]'
  $found = New-Object 'Collections.Generic.List[string]'
  $count = 0
  foreach ($x in $roots) { $queue.Enqueue($x) }
  while ($queue.Count -gt 0 -and $count -lt 8000 -and $clock.Elapsed.TotalSeconds -lt $seconds) {
    $e = $queue.Dequeue(); $count++
    try {
      if ((Simplify "$($e.Current.Name) $(UiaText $e)").Contains($name)) {
        $box = $e.Current.BoundingRectangle
        $where = if ($box.IsEmpty) { 'fora da tela' } else { "x$([int]$box.X) y$([int]$box.Y) l$([int]$box.Width) a$([int]$box.Height)" }
        $found.Add("$($e.Current.ControlType.ProgrammaticName -replace '^ControlType\.', '')/$($e.Current.ClassName)/$($e.Current.AutomationId) [$where]")
      }
      $k = $walker.GetFirstChild($e)
      while ($k) { $queue.Enqueue($k); $k = $walker.GetNextSibling($k) }
    } catch {}
  }
  return @{ Count = $count; Left = $queue.Count; Found = $found }
}

function Await($op, [Type]$type) {
  $m = [WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  } | Select-Object -First 1
  $task = $m.MakeGenericMethod($type).Invoke($null, @($op))
  if (-not $task.Wait(20000)) { throw 'tempo esgotado no OCR' }
  return $task.Result
}
function OcrLines([string]$file) {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  [void][Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
  [void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
  [void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if (-not $engine) { throw 'Windows sem idioma de OCR instalado' }
  $sf = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($file)) ([Windows.Storage.StorageFile])
  $stream = Await ($sf.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  try {
    $dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bmp = Await ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $res = Await ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
  } finally { try { ([IDisposable]$stream).Dispose() } catch {} }
  return @{ Lang = $engine.RecognizerLanguage.LanguageTag; Lines = $res.Lines }
}
# Fotografa a janela em tamanho normal e ampliado (letra pequena e mais facil ampliada).
function Capture([IntPtr]$h) {
  $r = [Win]::Rect($h); $files = @()
  $shot = New-Object Drawing.Bitmap($r[2], $r[3])
  $g = [Drawing.Graphics]::FromImage($shot)
  try {
    $g.CopyFromScreen($r[0], $r[1], 0, 0, $shot.Size)
    foreach ($k in 1, 2) {
      $f = Join-Path ([IO.Path]::GetTempPath()) "eyenote-teste-$([Guid]::NewGuid()).png"
      $files += $f
      $size = New-Object Drawing.Size(($r[2] * $k), ($r[3] * $k))
      $big = New-Object Drawing.Bitmap($shot, $size)
      try { $big.Save($f, [Drawing.Imaging.ImageFormat]::Png) } finally { $big.Dispose() }
    }
  } finally { $g.Dispose(); $shot.Dispose() }
  return $files
}

# Compara o trecho entre as marcas INICIO e FIM com o esperado, sem olhar o resto.
function Compare-Block([string]$text, [string]$id, [string]$expected) {
  $m = [regex]::Match($text, "(?s)INICIO $id(.*?)FIM $id")
  if (-not $m.Success) { return 'trecho nao encontrado' }
  $got = ($m.Groups[1].Value -replace "`r", '' -replace [string][char]0xA0, ' ' -replace "\n+", "`n").Trim()
  if ($got -ceq $expected) { return 'IDENTICO' }
  $shown = $got.Substring(0, [Math]::Min(300, $got.Length)) -replace "`n", ' | '
  $codes = ($got.ToCharArray() | Where-Object { [int]$_ -gt 126 } | Select-Object -First 20 | ForEach-Object { 'U+{0:X4}' -f [int]$_ }) -join ' '
  return "DIFERENTE: $shown  (especiais: $codes)"
}

function Main {
  Write-Host '=== Teste 2 do assistente eyenote com o ProDoctor ===' -ForegroundColor Cyan
  Write-Host ''
  Write-Host 'Use SOMENTE um paciente ficticio.' -ForegroundColor Red
  Write-Host 'Abra a evolucao dele, com o NOME DO PACIENTE VISIVEL na tela, e volte aqui.'
  Write-Host 'Este teste escreve um texto no campo. NAO SALVE a evolucao no final.'
  Write-Host ''
  if (-not (Ask 'O paciente aberto e ficticio e a evolucao esta pronta?')) { Write-Host 'Teste cancelado.'; return }
  $name = Simplify (Read-Host 'Nome do paciente ficticio, exatamente como aparece na tela')
  if ($name.Length -lt 5) { Write-Host 'Nome muito curto. Rode de novo com nome e sobrenome.'; return }

  [void][Win]::SetProcessDPIAware()
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase, System.Windows.Forms, System.Drawing

  Countdown 'ETAPA 1 (so leitura): clique dentro do campo da evolucao e espere.'
  $top = [Win]::GetForegroundWindow()
  $targetPid = [Win]::Pid($top)
  $proc = Get-Process -Id $targetPid
  $shots = @(); $shotError = $null
  if ($proc.ProcessName -like '*prodoctor*') { try { $shots = Capture $top } catch { $shotError = $_.Exception.Message } }

  try {
    Write-Host ''
    Write-Host "Programa que estava na frente: $($proc.ProcessName)" -ForegroundColor Cyan
    if ($proc.ProcessName -notlike '*prodoctor*') { Write-Host 'Nao era o ProDoctor. Rode de novo e clique nele durante a contagem.'; return }
    Write-Host 'Lendo a tela (pode levar ate 1 minuto)...'
    Note "Teste 2 - $(Get-Date -Format 'dd/MM/yyyy HH:mm')"
    $r = [Win]::Rect($top); Note "Janela: x$($r[0]) y$($r[1]) l$($r[2]) a$($r[3])"

    # Leitura 1: automacao do Windows, depois de pedir ao Chromium
    $pages = @([Win]::Windows($targetPid) | Where-Object { [Win]::Class($_) -eq 'Chrome_RenderWidgetHostHWND' })
    foreach ($h in $pages) { [Win]::AskAccessibility($h) }
    $roots = @($top) + $pages | ForEach-Object { try { [Windows.Automation.AutomationElement]::FromHandle($_) } catch {} }
    $scan = $null
    for ($try = 1; $try -le 4; $try++) {
      $scan = ScanUia $roots $name 12
      if ($scan.Count -gt 60) { break }
      Start-Sleep -Seconds 2
    }
    Note "Automacao: $($scan.Count) itens na tentativa $([Math]::Min($try, 4)), sobraram $($scan.Left)"
    Note "Nome pela automacao: $(YesNo ($scan.Found.Count -gt 0)) $(($scan.Found | Select-Object -Unique -First 12) -join '; ')"

    # Leitura 2: reconhecimento de texto na imagem
    if ($shotError) { Note "Imagem: erro ($shotError)" }
    $zoom = 0
    foreach ($f in $shots) {
      $zoom++
      try {
        $ocr = OcrLines $f
        $words = $name -split ' '; $best = 0; $hits = @()
        foreach ($line in $ocr.Lines) {
          $t = Simplify $line.Text
          $n = @($words | Where-Object { (" $t ").Contains(" $_ ") }).Count
          if ($n -gt $best) { $best = $n }
          if ($t.Contains($name)) { $b = $line.Words[0].BoundingRect; $hits += "x$([int]($b.X / $zoom)) y$([int]($b.Y / $zoom))" }
        }
        Note "Nome pela imagem (${zoom}x, $($ocr.Lang), $(@($ocr.Lines).Count) linhas): $(YesNo ($hits.Count -gt 0)) $($hits -join '; ') - melhor linha: $best de $($words.Count) palavras"
      } catch { Note "Imagem ${zoom}x: erro ($($_.Exception.Message))" }
    }
  } finally {
    # A imagem mostra o prontuario: garante que ela seja apagada mesmo se o OCR demorar a solta-la.
    foreach ($f in $shots) {
      for ($n = 0; $n -lt 10 -and (Test-Path -LiteralPath $f); $n++) {
        Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue
        if (Test-Path -LiteralPath $f) { [GC]::Collect(); [GC]::WaitForPendingFinalizers(); Start-Sleep -Milliseconds 300 }
      }
      if (Test-Path -LiteralPath $f) { Write-Host "ATENCAO: apague manualmente a imagem $f" -ForegroundColor Red }
    }
  }

  Write-Host ''
  if (-not (Ask 'ETAPA 2: posso escrever o texto de teste no campo da evolucao?')) { Note 'Escrita: nao autorizada'; return }
  Countdown 'Clique de novo dentro do campo da evolucao, no FIM do texto, e nao mexa em nada.'
  $top2 = [Win]::GetForegroundWindow()
  if ($top2 -ne $top) { Note 'Escrita: cancelada, o ProDoctor nao estava na frente'; return }
  $el = FocusedUia $targetPid
  if ($el) {
    try { Note "Campo com o cursor: $($el.Current.ControlType.ProgrammaticName) / $($el.Current.ClassName) / $(($el.GetSupportedPatterns() | ForEach-Object { $_.ProgrammaticName }) -join ', ')" } catch {}
  }

  $ced = [string][char]0xE7; $til = [string][char]0xE3; $deg = [string][char]0xB0
  $sample = "Refra$ced${til}o prescrita:`nOD: -1,25 -0,75 x 180$deg`nOE: +1,00 -0,50 x 5$deg`nAdi$ced${til}o +2,00 AO"
  $idA = Get-Random -Minimum 1000 -Maximum 4999; $idB = $idA + 5000
  $old = $null; try { if ([Windows.Forms.Clipboard]::ContainsText()) { $old = [Windows.Forms.Clipboard]::GetText() } } catch {}
  try {
    [Windows.Forms.Clipboard]::SetText(("`nINICIO $idA`n$sample`nFIM $idA`n" -replace "`n", "`r`n"))
    [void][Win]::CtrlV(); Start-Sleep -Milliseconds 1500
    # Digitado numa linha so: Enter poderia acionar algo na tela.
    $flat = $sample -replace "`n", ' '
    if ([Win]::GetForegroundWindow() -eq $top) { [void][Win]::Type("INICIO $idB $flat FIM $idB"); Start-Sleep -Milliseconds 1500 }

    $el = FocusedUia $targetPid; $t = if ($el) { UiaText $el } else { $null }
    if ($t) { Note "Lido direto do campo - COLADO: $(Compare-Block $t $idA $sample)" } else { Note 'Lido direto do campo: nao foi possivel' }

    Write-Host ''
    Write-Host 'No ProDoctor, selecione com o mouse TODO o texto de teste (do primeiro INICIO' -ForegroundColor Yellow
    Write-Host 'ate o ultimo FIM), aperte Ctrl+C e volte aqui.' -ForegroundColor Yellow
    try { [Windows.Forms.Clipboard]::Clear() } catch {}
    [void](Read-Host 'Depois de copiar, aperte Enter')
    $copy = ''; try { $copy = [Windows.Forms.Clipboard]::GetText() } catch {}
    Note "COLADO: $(Compare-Block $copy $idA $sample)"
    Note "DIGITADO: $(Compare-Block $copy $idB $flat)"
  } finally {
    try { if ($old) { [Windows.Forms.Clipboard]::SetText($old) } else { [Windows.Forms.Clipboard]::Clear() } } catch {}
  }
  Note "Quebras de linha mantidas no texto colado: $(YesNo (Ask 'O texto colado ficou em linhas separadas (OD numa linha, OE na outra)?'))"
  Write-Host ''
  Write-Host 'Agora apague o texto de teste ou feche a evolucao SEM SALVAR.' -ForegroundColor Red
}

try { Main } catch { Note "ERRO: $($_.Exception.Message) (linha $($_.InvocationInfo.ScriptLineNumber))" }

if ($report.Count -gt 0) {
  $file = Join-Path $PSScriptRoot 'resultado.txt'
  $report | Set-Content -LiteralPath $file -Encoding UTF8
  Write-Host ''
  Write-Host "Resultado salvo em: $file" -ForegroundColor Green
  Write-Host 'Confira o conteudo e envie esse texto na conversa.'
}
