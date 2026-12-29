# pwsh -File teste/nucleo.teste.ps1   (usa um Firestore de mentira se EYENOTE_FIRESTORE estiver definido)
. (Join-Path $PSScriptRoot '../nucleo.ps1')
$script:fail = 0
function Check($what, $got, $want) { if ("$got" -cne "$want") { $script:fail++; Write-Host "FALHOU $what`n  obtido:   $got`n  esperado: $want" } else { Write-Host "ok $what" } }
$d = [datetime]'2026-12-29'
Check 'nome' (ConvertTo-PlainName ' João  da Conceição, ') 'JOAO DA CONCEICAO'
Check 'nome na linha' (Test-NameInLine 'Paciente: JOÃO DA CONCEIÇÃO - 45 anos' 'João da Conceição') $true
Check 'nome parecido' (Test-NameInLine 'MARIO SOUZA' 'Maria Souza') $false
Check 'nome cortado' (Test-NameInLine 'ANA LIMA' 'Ana Lim') $false
Check 'nome de uma palavra' (Test-NameInLine 'MARIA' 'Maria') $false
Check 'nome vazio' (Test-NameInLine 'MARIA' '') $false
$p = @{ rightEye = @{ esf = '-1.25'; cil = '-0.75'; eixo = '180' }; leftEye = @{ esf = '1.00'; cil = '0.00'; eixo = '90' }; addition = @{ active = $true; value = '+2.00' } }
$r = Get-RefractionText $p $d
Check 'refração' $r.Text "Refração prescrita (29/12/2026):`nOD: -1,25 -0,75 x 180°`nOE: +1,00`nAdição +2,00 AO"
Check 'preenchida' $r.Filled $true
$r = Get-RefractionText @{ annotations = 'x' } $d
Check 'vazia' $r.Text "Refração prescrita (29/12/2026):`nOD: 0,00`nOE: 0,00"
Check 'vazia avisa' $r.Filled $false
$c = ConvertFrom-Shortcut 'Ctrl+Space'; Check 'atalho' "$($c.Ctrl)|$($c.Key)|$($c.Label)|$($c.Force)" 'True|Space|Ctrl+Espaço|Ctrl+Shift+Espaço'
$c = ConvertFrom-Shortcut 'F8'; Check 'atalho F8' "$($c.Ctrl)|$($c.Key)|$($c.Label)|$($c.Force)" 'False|F8|F8|Shift+F8'
$e = ''; try { ConvertFrom-Shortcut 'E' } catch { $e = 'recusado' }; Check 'atalho sem Ctrl' $e 'recusado'
if ($env:EYENOTE_FIRESTORE) {
  $fb = @{ projectId = 'p'; apiKey = 'k' }
  $s = Get-SelectedPatient $fb 'novo'; Check 'selecionado' "$($s.Id)|$($s.Name)" 'abc|José Ação'
  $s = Get-SelectedPatient $fb 'antigo'; Check 'campo antigo' "$($s.Id)|$($s.Name)" 'old|Ana Lima'
  Check 'ninguém' ($null -eq (Get-SelectedPatient $fb 'vazio')) $true
  Check 'não existe' ($null -eq (Get-FirestoreDoc $fb 'documents/nada')) $true
  Check 'do banco' (Get-RefractionText (Get-FirestoreDoc $fb 'documents/novo/patients/abc') $d).Text "Refração prescrita (29/12/2026):`nOD: -3,00 -1,50 x 5°`nOE: 0,00`nAdição +0,75 AO"
}
if ($script:fail) { exit 1 }
