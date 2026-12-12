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
    [ordered]@{
      paginas = $d.ComputeStatistics(2); parrafos = $d.Paragraphs.Count; tablas = $d.Tables.Count
      notas = $d.Footnotes.Count; notasFinales = $d.Endnotes.Count; comentarios = $d.Comments.Count
      revisiones = $d.Revisions.Count; vinculos = $d.Hyperlinks.Count; campos = $d.Fields.Count
      indices = $d.TablesOfContents.Count; marcadores = $d.Bookmarks.Count; formas = $d.Shapes.Count
      imagenesEnLinea = $d.InlineShapes.Count; controles = $d.ContentControls.Count; secciones = $d.Sections.Count
      listas = ($lists.Keys | Sort-Object | ForEach-Object { "$_=$($lists[$_])" }) -join ' '
    }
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
