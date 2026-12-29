# Regras do assistente que não dependem de janela nem do Windows (testadas em teste/nucleo.teste.ps1).

# "João  da Conceição," -> "JOAO DA CONCEICAO"
function ConvertTo-PlainName([string]$s) {
  $sb = New-Object Text.StringBuilder
  foreach ($c in $s.Normalize([Text.NormalizationForm]::FormD).ToCharArray()) {
    if ([Globalization.CharUnicodeInfo]::GetUnicodeCategory($c) -ne 'NonSpacingMark') { [void]$sb.Append($c) }
  }
  ($sb.ToString().ToUpperInvariant() -replace '[^A-Z0-9]+', ' ').Trim()
}

# O nome completo precisa aparecer inteiro na linha. Nome de uma palavra só não identifica
# ninguém, e nome parecido não serve: na dúvida, quem confirma é o médico.
function Test-NameInLine([string]$line, [string]$name) {
  $n = ConvertTo-PlainName $name
  if (($n -split ' ').Count -lt 2) { return $false }
  return " $(ConvertTo-PlainName $line) ".Contains(" $n ")
}

# Valor da API REST do Firestore -> valor simples
function ConvertFrom-FirestoreValue($v) {
  if ($null -eq $v) { return $null }
  $p = @($v.PSObject.Properties)[0]
  if (-not $p) { return $null }
  switch ($p.Name) {
    'nullValue' { return $null }
    'mapValue' {
      $h = @{}
      if ($p.Value.fields) { foreach ($f in $p.Value.fields.PSObject.Properties) { $h[$f.Name] = ConvertFrom-FirestoreValue $f.Value } }
      return $h
    }
    default { return $p.Value }
  }
}

function Get-FirestoreDoc($firebase, [string]$path) {
  $base = if ($env:EYENOTE_FIRESTORE) { $env:EYENOTE_FIRESTORE } else { 'https://firestore.googleapis.com' }
  $url = "$base/v1/projects/$($firebase.projectId)/databases/(default)/documents/$path`?key=$($firebase.apiKey)"
  try { $doc = Invoke-RestMethod -Uri $url -TimeoutSec 8 }
  catch {
    if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 404) { return $null }
    throw 'Sem conexão com o EyeNote. Confira a internet e tente de novo.'
  }
  $h = @{}
  if ($doc.fields) { foreach ($f in $doc.fields.PSObject.Properties) { $h[$f.Name] = ConvertFrom-FirestoreValue $f.Value } }
  return $h
}

# Paciente selecionado no EyeNote, pela mesma regra da página do médico (com o campo antigo
# de reserva). Devolve $null se não houver ninguém selecionado.
function Get-SelectedPatient($firebase, [string]$docId) {
  $d = Get-FirestoreDoc $firebase "documents/$docId"
  if (-not $d) { return $null }
  $id = $d['selectedPatientId_doctor']; $name = $d['selectedPatientName_doctor']
  if (-not $id -and (-not $d['selectedByProfile'] -or $d['selectedByProfile'] -eq 'doctor')) {
    $id = $d['selectedPatientId']; $name = $d['selectedPatientName']
  }
  if (-not $id) { return $null }
  return @{ Id = "$id"; Name = "$name" }
}

function ConvertTo-Number($v) {
  $n = 0.0
  $ok = [double]::TryParse(("$v" -replace ',', '.'), [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$n)
  if ($ok) { return $n } else { return 0.0 }
}
# "+1,25", "-0,75", "0,00"
function Format-Diopter($v) {
  $n = ConvertTo-Number $v
  $t = [Math]::Abs($n).ToString('0.00', [Globalization.CultureInfo]::InvariantCulture) -replace '\.', ','
  if ($n -gt 0) { return "+$t" } elseif ($n -lt 0) { return "-$t" } else { return $t }
}
function Format-Eye([string]$label, $eye) {
  $t = "${label}: $(Format-Diopter $eye.esf)"
  if ((ConvertTo-Number $eye.cil) -ne 0) { $t += " $(Format-Diopter $eye.cil) x $([int](ConvertTo-Number $eye.eixo))°" }
  return $t
}

# Texto da refração e se há algum grau preenchido (tudo zerado costuma ser esquecimento).
function Get-RefractionText($patient, [datetime]$date) {
  $od = $patient.rightEye; $oe = $patient.leftEye; $add = $patient.addition
  $lines = @("Refração prescrita ($($date.ToString('dd/MM/yyyy', [Globalization.CultureInfo]::InvariantCulture))):", (Format-Eye 'OD' $od), (Format-Eye 'OE' $oe))
  $hasAdd = $add -and $add.active -eq $true
  if ($hasAdd) { $lines += "Adição $(Format-Diopter ([Math]::Abs((ConvertTo-Number $add.value)))) AO" }
  $filled = $hasAdd
  foreach ($v in $od.esf, $od.cil, $oe.esf, $oe.cil) { if ((ConvertTo-Number $v) -ne 0) { $filled = $true } }
  return @{ Text = ($lines -join "`n"); Filled = [bool]$filled }
}

# "Ctrl+Space" ou "F8" -> tecla, se usa Ctrl, e como mostrar o atalho normal e o com Shift.
function ConvertFrom-Shortcut([string]$s) {
  $m = [regex]::Match($s.Trim(), '^(Ctrl\+)?([A-Za-z0-9]+)$', 'IgnoreCase')
  if (-not $m.Success) { throw "Tecla inválida em config.json: $s" }
  $ctrl = $m.Groups[1].Success; $key = $m.Groups[2].Value
  if (-not $ctrl -and $key -notmatch '^F([1-9]|1[0-2])$') { throw "Sem Ctrl, a tecla precisa ser de F1 a F12: $s" }
  $shown = if ($key -eq 'Space') { 'Espaço' } else { $key.ToUpperInvariant() }
  $c = if ($ctrl) { 'Ctrl+' } else { '' }
  return @{ Ctrl = $ctrl; Key = $key; Label = "$c$shown"; Force = "${c}Shift+$shown" }
}
