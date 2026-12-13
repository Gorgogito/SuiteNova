# Passes each .docx of a folder through Nova Writer (read and written again) and compares both in Word.
# Usage: pwsh scripts/word-compare/roundtrip.ps1 -Dir <folder with .docx>    (needs Word installed)
param([Parameter(Mandatory)][string]$Dir)
$ErrorActionPreference = 'Stop'
$Dir = (Resolve-Path $Dir).Path
$env:NOVA_ROUNDTRIP = $Dir
Push-Location (Join-Path $PSScriptRoot '../../packages/writer-core')
try { corepack pnpm exec vitest run src/word-roundtrip.test.ts | Out-Null; if ($LASTEXITCODE) { throw 'Nova could not read or write a document' } }
finally { Pop-Location; Remove-Item Env:NOVA_ROUNDTRIP }

function Get-Facts($word, $path) {
  $d = $word.Documents.Open($path, $false, $true)
  try {
    $lists = @{}
    foreach ($p in $d.Paragraphs) { $t = [int]$p.Range.ListFormat.ListType; if ($t) { $lists[$t] = 1 + $lists[$t] } }
    $facts = [ordered]@{
      paginas = $d.ComputeStatistics(2); parrafos = $d.Paragraphs.Count; tablas = $d.Tables.Count
      notas = $d.Footnotes.Count; notasFinales = $d.Endnotes.Count; comentarios = $d.Comments.Count
      revisiones = $d.Revisions.Count; vinculos = $d.Hyperlinks.Count; campos = $d.Fields.Count
      indices = $d.TablesOfContents.Count; marcadores = $d.Bookmarks.Count; formas = $d.Shapes.Count
      imagenesEnLinea = $d.InlineShapes.Count; controles = $d.ContentControls.Count; secciones = $d.Sections.Count
      listas = ($lists.Keys | Sort-Object | ForEach-Object { "$_=$($lists[$_])" }) -join ' '
    }
    # the number or bullet of every list paragraph, and its indents
    $i = 0
    foreach ($p in $d.Paragraphs) {
      $i++
      if ($p.Range.ListFormat.ListType) { $facts["item $i"] = '[{0}] nivel={1} izq={2} primera={3} estilo={4}' -f ([string]$p.Range.ListFormat.ListString -replace '[^ -~]', { 'u{0:X4}' -f [int][char]$_.Value }), $p.Range.ListFormat.ListLevelNumber, [math]::Round($p.LeftIndent, 0), [math]::Round($p.FirstLineIndent, 0), $p.Style.NameLocal }
    }
    # where every floating object is and how the text goes around it
    $i = 0
    foreach ($s in $d.Shapes) {
      $i++
      $facts["objeto $i"] = 'tipo={0} ajuste={1} izq={2} arr={3} ancho={4} alto={5} relH={6} relV={7} giro={8} lado={9}' -f $s.Type, $s.WrapFormat.Type, [math]::Round($s.Left, 0), [math]::Round($s.Top, 0), [math]::Round($s.Width, 0), [math]::Round($s.Height, 0), $s.RelativeHorizontalPosition, $s.RelativeVerticalPosition, [math]::Round($s.Rotation, 0), $s.WrapFormat.Side
      if ($s.Type -eq 13) { $c = $s.PictureFormat.Crop; $facts["objeto $i"] += ' recorte={0},{1}' -f [math]::Round($s.PictureFormat.CropLeft, 0), [math]::Round($s.PictureFormat.CropTop, 0) }
      if ($s.Type -in 1, 17) { $facts["objeto $i"] += ' relleno={0}/{1} linea={2}/{3}/{4} letra={5}' -f $s.Fill.Visible, $s.Fill.ForeColor.RGB, $s.Line.Visible, $s.Line.ForeColor.RGB, [math]::Round($s.Line.Weight, 2), $s.TextFrame.TextRange.Font.Color }
    }
    $facts
  } finally { $d.Close($false) }
}

$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
$bad = 0
try {
  foreach ($f in Get-ChildItem $Dir -Filter *.docx | Where-Object { $_.Name -notlike '*.rt.docx' -and $_.Name -notlike '~*' }) {
    "== $($f.Name)"
    try {
      $a = Get-Facts $word $f.FullName
      $b = Get-Facts $word ($f.FullName -replace '\.docx$', '.rt.docx')
    } catch { "  ERROR: $($_.Exception.Message)"; $bad++; continue }
    foreach ($k in $a.Keys) {
      if ("$($a[$k])" -ne "$($b[$k])") { "  $k : Word $($a[$k]) -> copia de Nova $($b[$k])"; $bad++ }
    }
  }
} finally { $word.Quit() }
"$bad diferencia(s)"
