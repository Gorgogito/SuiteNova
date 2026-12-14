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
    # the look of the text and of every paragraph: only what is not the default
    $i = 0
    foreach ($p in $d.Paragraphs) {
      $i++
      $r = $p.Range
      $x = @()
      $k = 0
      foreach ($w in $r.Words) {
        if (++$k -gt 4 -or $w.Text -eq "`r") { break }   # the paragraph mark keeps no format of its own in Nova
        $f = $w.Font
        $v = @()
        foreach ($n in 'Shadow', 'Outline', 'Emboss', 'Engrave', 'Hidden', 'Kerning', 'Position', 'Spacing', 'Bold', 'Italic') { if ($f.$n) { $v += "$n=$($f.$n)" } }
        if ($f.Scaling -ne 100) { $v += "Scaling=$($f.Scaling)" }
        if ($f.Glow.Radius -gt 0) { $v += "Glow=$([math]::Round($f.Glow.Radius, 1))/$($f.Glow.Color.RGB)" }
        if ($f.Reflection.Type -gt 0) { $v += "Reflection=$($f.Reflection.Type)" }
        if ($f.Line.Visible -eq -1) { $v += "TextLine=$($f.Line.ForeColor.RGB)/$([math]::Round($f.Line.Weight, 1))" }
        if ($f.Borders.Item(1).LineStyle) { $v += "CharBorder=$($f.Borders.Item(1).LineStyle)" }
        $cs = [string]$w.CharacterStyle.NameLocal
        if ($cs -and $w.CharacterStyle.Type -eq 2 -and $w.CharacterStyle.NameLocal -notmatch 'Fuente de|Default Paragraph') { $v += "estilo=$cs" }
        if ($v) { $x += "w$k{$($v -join ' ')}" }
      }
      foreach ($side in -1, -2, -3, -4, -5) {
        try { $b = $p.Borders.Item($side); if ($b.LineStyle) { $x += "borde$side=$($b.LineStyle)/$($b.LineWidth)/$($b.Color)" } } catch {}
      }
      if ($x -match 'borde') { $x += "dist=$($p.Borders.DistanceFromLeft),$($p.Borders.DistanceFromTop)" }
      if ($p.Shading.BackgroundPatternColor -ne -16777216) { $x += "fondo=$($p.Shading.BackgroundPatternColor)" }
      if ($p.Shading.Texture) { $x += "trama=$($p.Shading.Texture)" }
      $tabs = @($p.TabStops | Where-Object { $_.CustomTab } | ForEach-Object { '{0}/{1}/{2}' -f $_.Position, $_.Alignment, $_.Leader })
      if ($tabs) { $x += "tabs=$($tabs -join ',')" }
      if ($p.DropCap.Position) { $x += "capitular=$($p.DropCap.Position)/$($p.DropCap.LinesToDrop)/$($p.DropCap.DistanceFromText)" }
      if ($x) { $facts["formato $i"] = "[$($p.Style.NameLocal)] " + ($x -join ' ') }
    }
    # every field as Word sees it, and every content control
    $i = 0
    foreach ($fl in $d.Fields) {
      $i++
      $code = ([string]$fl.Code.Text).Trim() -replace "\s+", " " -replace "^= ", "="
      $result = if ($code -like "FILENAME*") { "" } else { [string]$fl.Result.Text }
      $facts["campo $i"] = "$code => $result"
    }
    $i = 0
    foreach ($c in $d.ContentControls) {
      $i++
      $facts["control $i"] = "tipo={0} titulo={1} etiqueta={2} texto={3}" -f $c.Type, $c.Title, $c.Tag, ([string]$c.Range.Text -replace "`r", "/")
      if ($c.Type -eq 9) { $facts["control $i"] += " elementos=$($c.RepeatingSectionItems.Count)" }
    }
    # the fields of headers and footers
    $i = 0
    foreach ($sec in $d.Sections) {
      foreach ($hf in @($sec.Headers(1), $sec.Footers(1))) {
        foreach ($fl in $hf.Range.Fields) { $i++; $facts["campo de zona $i"] = "{0} => {1}" -f (([string]$fl.Code.Text).Trim() -replace "\s+", " "), [string]$fl.Result.Text }
      }
    }
    foreach ($v in $d.Variables) { $facts["variable $($v.Name)"] = $v.Value }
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
