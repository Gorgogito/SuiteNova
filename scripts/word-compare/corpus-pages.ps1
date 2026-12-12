# Makes six documents in Word, long enough to have several pages, to compare the pagination of Nova Writer with Word's.
# Usage: pwsh scripts/word-compare/corpus-pages.ps1 -Dir <folder>    (needs Word installed; texts are ASCII on purpose)
param([Parameter(Mandatory)][string]$Dir)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $Dir | Out-Null
$Dir = (Resolve-Path $Dir).Path
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
$lorem = 'Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua ut enim ad minim veniam quis nostrud exercitation ullamco laboris nisi.'

function Add-Text($doc, [string]$text, $style) {
  $r = $doc.Content; $r.InsertParagraphAfter()
  $p = $doc.Paragraphs.Last
  $p.Range.Text = $text
  if ($null -ne $style) { $p.Range.Style = [int]$style }
  return $p
}
function Save-Doc($doc, $name) { $doc.SaveAs2((Join-Path $Dir $name), 12); "$name $($doc.ComputeStatistics(2)) paginas"; $doc.Close($false) }

try {
  # 1. plain text with the defaults of a new document
  $d = $word.Documents.Add()
  1..90 | ForEach-Object { $null = Add-Text $d "$_. $lorem" $null }
  Save-Doc $d '1-texto.docx'
  # 2. headings and lists (built-in styles by number, whatever the language of Word)
  $d = $word.Documents.Add()
  1..12 | ForEach-Object {
    $null = Add-Text $d "Capitulo $_" -2
    $null = Add-Text $d $lorem -1
    $null = Add-Text $d "Apartado $_.1" -3
    1..4 | ForEach-Object { $p = Add-Text $d "Punto $_ de la lista con algo de texto" -1; $p.Range.ListFormat.ApplyBulletDefault() }
    $null = Add-Text $d $lorem -1
  }
  Save-Doc $d '2-titulos-listas.docx'
  # 3. tables
  $d = $word.Documents.Add()
  1..14 | ForEach-Object {
    $null = Add-Text $d "Tabla $_. $lorem" $null
    $p = Add-Text $d '' $null
    $t = $d.Tables.Add($p.Range, 6, 3)
    $t.Borders.Enable = $true
    foreach ($row in 1..6) { foreach ($col in 1..3) { $t.Cell($row, $col).Range.Text = "Fila $row columna $col" } }
  }
  Save-Doc $d '3-tablas.docx'
  # 4. other fonts and sizes
  $d = $word.Documents.Add()
  $fonts = 'Times New Roman', 'Arial', 'Cambria', 'Verdana', 'Georgia', 'Segoe UI'
  1..72 | ForEach-Object { $p = Add-Text $d "$_. $lorem" $null; $p.Range.Font.Name = $fonts[$_ % 6]; $p.Range.Font.Size = 9 + ($_ % 5) }
  Save-Doc $d '4-fuentes.docx'
  # 5. footnotes
  $d = $word.Documents.Add()
  1..60 | ForEach-Object {
    $p = Add-Text $d "$_. $lorem" $null
    if ($_ % 3 -eq 0) { $r = $p.Range; $r.MoveEnd(1, -1) | Out-Null; $r.Collapse(0); $null = $d.Footnotes.Add($r, [Type]::Missing, "Nota al pie numero $_ con su texto.") }
  }
  Save-Doc $d '5-notas.docx'
  # 6. sections and columns
  $d = $word.Documents.Add()
  1..30 | ForEach-Object { $null = Add-Text $d "$_. $lorem" $null }
  $r = $d.Content; $r.Collapse(0); $r.InsertBreak(2)
  $d.Sections.Item(2).PageSetup.TextColumns.SetCount(2)
  1..50 | ForEach-Object { $null = Add-Text $d "$_. $lorem" $null }
  Save-Doc $d '6-columnas.docx'
} finally { $word.Quit() }
