# Teste de compatibilidade com o ProDoctor instalado no Windows.
# Descobre se um programa externo consegue (1) ler o nome do paciente na tela e
# (2) escrever no campo da evolucao. Nao salva nada, nao usa a internet e nao grava
# no relatorio os textos do prontuario: so tipos de controle, tamanhos e sim/nao.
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
function FieldHas([IntPtr]$hwnd, [uint32]$targetPid, [string]$marker) {
  if ($hwnd -ne [IntPtr]::Zero -and [Win]::Text($hwnd).Contains($marker)) { return $true }
  $el = FocusedUia $targetPid
  if ($el) { $t = UiaText $el; if ($t -and $t.Contains($marker)) { return $true } }
  return $false
}

function Main {
  Write-Host '=== Teste do assistente eyenote com o ProDoctor ===' -ForegroundColor Cyan
  Write-Host ''
  Write-Host 'Use SOMENTE um paciente ficticio.' -ForegroundColor Red
  Write-Host 'Abra a evolucao dele no ProDoctor, pronta para digitar, e volte aqui.'
  Write-Host 'Este teste escreve duas linhas no campo. NAO SALVE a evolucao no final.'
  Write-Host ''
  if (-not (Ask 'O paciente aberto e ficticio e a evolucao esta pronta?')) { Write-Host 'Teste cancelado.'; return }
  $name = Simplify (Read-Host 'Nome do paciente ficticio, como aparece no ProDoctor')
  if ($name.Length -lt 5) { Write-Host 'Nome muito curto. Rode de novo com nome e sobrenome.'; return }

  $uia = $true
  try { Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes } catch { $uia = $false }
  Add-Type -AssemblyName System.Windows.Forms

  Countdown 'ETAPA 1 (so leitura): clique dentro do campo da evolucao e espere.'
  $top = [Win]::GetForegroundWindow()
  $targetPid = [Win]::Pid($top)
  $focus = [Win]::Focus($top)
  $focusClass = if ($focus -ne [IntPtr]::Zero) { [Win]::Class($focus) } else { '(nenhum)' }
  $proc = Get-Process -Id $targetPid
  $el = if ($uia) { FocusedUia $targetPid } else { $null }

  Write-Host ''
  Write-Host "Programa que estava na frente: $($proc.ProcessName)" -ForegroundColor Cyan
  if (-not (Ask 'Esse e o ProDoctor?')) { Write-Host 'Teste cancelado: a janela da frente nao era o ProDoctor. Rode de novo.'; return }

  Write-Host ''
  Write-Host 'Lendo a tela (pode levar ate 30 segundos)...'
  $path = $null; try { $path = $proc.MainModule.FileName } catch {}
  $version = ''; if ($path) { try { $version = (Get-Item -LiteralPath $path).VersionInfo.FileVersion } catch {} }
  Note "Data: $(Get-Date -Format 'dd/MM/yyyy HH:mm')"
  Note "Windows: $([Environment]::OSVersion.Version) / PowerShell: $($PSVersionTable.PSVersion)"
  Note "Programa: $($proc.ProcessName) versao $version"
  Note "Acesso ao processo (NAO pode indicar execucao como administrador): $(YesNo ([bool]$path))"
  Note "Classe da janela: $([Win]::Class($top))"
  Note "Classe do campo com o cursor: $focusClass"
  if ($el) {
    try {
      Note "Campo na automacao: $($el.Current.ControlType.ProgrammaticName) / $($el.Current.ClassName) / $($el.Current.FrameworkId)"
      Note "Padroes do campo: $(($el.GetSupportedPatterns() | ForEach-Object { $_.ProgrammaticName }) -join ', ')"
    } catch { Note 'Campo na automacao: erro ao ler' }
  } else { Note 'Campo na automacao: nao encontrado' }

  # Nome do paciente nas janelas e controles classicos
  $handles = [Win]::Windows($targetPid)
  $foundWin = New-Object Collections.Generic.List[string]
  $classes = @{}
  foreach ($h in $handles) {
    $c = [Win]::Class($h); $classes[$c] = 1 + [int]$classes[$c]
    if ((Simplify ([Win]::Text($h))).Contains($name)) { $foundWin.Add($c) }
  }
  Note "Nome do paciente em janelas/controles: $(YesNo ($foundWin.Count -gt 0)) $(($foundWin | Select-Object -Unique) -join ', ')"

  # Nome do paciente pela automacao, com limite de tempo e de itens
  $foundUia = New-Object Collections.Generic.List[string]; $count = 0
  if ($uia) {
    $walker = [Windows.Automation.TreeWalker]::ControlViewWalker
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $queue = New-Object Collections.Generic.Queue[object]
    $winCond = New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ProcessIdProperty, [int]$targetPid)
    try { foreach ($w in [Windows.Automation.AutomationElement]::RootElement.FindAll('Children', $winCond)) { $queue.Enqueue($w) } } catch {}
    while ($queue.Count -gt 0 -and $count -lt 5000 -and $clock.Elapsed.TotalSeconds -lt 25) {
      $e = $queue.Dequeue(); $count++
      try {
        if ((Simplify "$($e.Current.Name) $(UiaText $e)").Contains($name)) {
          $foundUia.Add("$($e.Current.ControlType.ProgrammaticName)/$($e.Current.ClassName)/$($e.Current.AutomationId)")
        }
        $k = $walker.GetFirstChild($e)
        while ($k) { $queue.Enqueue($k); $k = $walker.GetNextSibling($k) }
      } catch {}
    }
  }
  Note "Nome do paciente pela automacao: $(YesNo ($foundUia.Count -gt 0)) $(($foundUia | Select-Object -Unique -First 10) -join ', ')"
  Note "Itens de automacao examinados: $count (sobraram na fila: $(if ($queue) { $queue.Count } else { 0 }))"
  Note "Tipos de controle: $(($classes.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 40 | ForEach-Object { "$($_.Key) x$($_.Value)" }) -join '; ')"

  Write-Host ''
  if (-not (Ask 'ETAPA 2: posso escrever duas linhas de teste nesse campo?')) { Note 'Escrita: nao autorizada'; return }
  Countdown 'Clique de novo dentro do campo da evolucao, no FIM do texto, e nao mexa em nada.'

  $top2 = [Win]::GetForegroundWindow(); $focus2 = [Win]::Focus($top2)
  $class2 = if ($focus2 -ne [IntPtr]::Zero) { [Win]::Class($focus2) } else { '(nenhum)' }
  if ([Win]::Pid($top2) -ne $targetPid -or $class2 -ne $focusClass) {
    Note "Escrita: cancelada, o cursor nao estava no mesmo tipo de campo (agora: $class2)"; return
  }

  $id = Get-Random -Minimum 1000 -Maximum 9999
  $accents = -join [char[]](0xE7, 0xE3, 0xE9, 0xB0)
  $m1 = "TESTE EYENOTE COLAR $id"; $m2 = "TESTE EYENOTE DIGITAR $id"
  $old = $null; try { if ([Windows.Forms.Clipboard]::ContainsText()) { $old = [Windows.Forms.Clipboard]::GetText() } } catch {}
  try {
    [Windows.Forms.Clipboard]::SetText("`r`n$m1 $accents OD: -1,25`r`n")
    $sent1 = [Win]::CtrlV(); Start-Sleep -Milliseconds 1500
  } finally {
    try { if ($old) { [Windows.Forms.Clipboard]::SetText($old) } else { [Windows.Forms.Clipboard]::Clear() } } catch {}
  }
  $read1 = FieldHas $focus2 $targetPid $m1

  $sent2 = $false; $read2 = $false
  if ([Win]::GetForegroundWindow() -eq $top2 -and [Win]::Focus($top2) -eq $focus2) {
    $sent2 = [Win]::Type("$m2 $accents OE: +0,50"); Start-Sleep -Milliseconds 1500
    $read2 = FieldHas $focus2 $targetPid $m2
  }

  Write-Host ''
  Write-Host 'Pronto. Olhe o campo da evolucao no ProDoctor e responda aqui:' -ForegroundColor Yellow
  Note "COLAR: enviado $(YesNo $sent1), lido de volta $(YesNo $read1), visto na tela $(YesNo (Ask "Apareceu '$m1' ?"))"
  Note "DIGITAR: enviado $(YesNo $sent2), lido de volta $(YesNo $read2), visto na tela $(YesNo (Ask "Apareceu '$m2' ?"))"
  Note "Acentos e sinais corretos (c cedilha, a til, e agudo, grau): $(YesNo (Ask 'As linhas que apareceram tem os 4 caracteres especiais corretos?'))"
  Write-Host ''
  Write-Host 'Agora apague as linhas de teste ou feche a evolucao SEM SALVAR.' -ForegroundColor Red
}

try { Main } catch { Note "ERRO: $($_.Exception.Message) (linha $($_.InvocationInfo.ScriptLineNumber))" }

if ($report.Count -gt 0) {
  $file = Join-Path $PSScriptRoot 'resultado.txt'
  $report | Set-Content -LiteralPath $file -Encoding UTF8
  Write-Host ''
  Write-Host "Resultado salvo em: $file" -ForegroundColor Green
  Write-Host 'Confira o conteudo e envie esse texto na conversa.'
}
