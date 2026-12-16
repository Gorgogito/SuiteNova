# Crea un archivo de Access (.accdb) con las tablas, datos, claves, índices, relaciones y consultas de una base de Nova Base, con DAO
# (el motor de Access; no hace falta abrir Access). Parámetros por variables de entorno:
#   NOVA_ACCESS_SPEC  archivo JSON (UTF-8) con { tables, relations, queries }
#   NOVA_ACCESS_DB    archivo .accdb que se crea (no debe existir)
#   NOVA_ACCESS_OUT   archivo donde se escribe el resultado (JSON, UTF-8): { tables, rows, relations, queries: [{name, ok, error}], errors }
$ErrorActionPreference = 'Stop'
$specFile = $env:NOVA_ACCESS_SPEC
$dbFile = $env:NOVA_ACCESS_DB
$outFile = $env:NOVA_ACCESS_OUT
$spec = [IO.File]::ReadAllText($specFile, [Text.Encoding]::UTF8) | ConvertFrom-Json
$result = [ordered]@{ tables = 0; rows = 0; relations = 0; queries = @(); errors = @() }
$ci = [Globalization.CultureInfo]::InvariantCulture
$types = @{ long = 4; counter = 4; double = 7; text = 10; memo = 12; yesno = 1; date = 8; currency = 5; binary = 11 }

function Set-Prop($obj, [string]$name, [int]$type, $value) {
  try { $obj.Properties.Item($name).Value = $value }
  catch { $p = $obj.CreateProperty($name, $type, $value); $obj.Properties.Append($p) }
}
# literal de SQL de Access de un valor
function Get-Literal($v, [string]$type) {
  if ($null -eq $v) { return 'Null' }
  switch ($type) {
    'date' { return '#' + ([datetime]::ParseExact([string]$v, 'yyyy-MM-dd HH:mm:ss', $ci)).ToString('MM/dd/yyyy HH:mm:ss', $ci) + '#' }
    'yesno' { if ([bool]$v) { return 'True' } else { return 'False' } }
    'long' { return ([int]$v).ToString($ci) }
    'counter' { return ([int]$v).ToString($ci) }
    'double' { return ([double]$v).ToString('R', $ci) }
    'currency' { return ([decimal]$v).ToString($ci) }
    default { return '"' + ([string]$v).Replace('"', '""') + '"' }
  }
}

$db = $null
try {
  $dbe = New-Object -ComObject DAO.DBEngine.120
  # 64 = dbVersion120 (.accdb)
  $db = $dbe.CreateDatabase($dbFile, ';LANGID=0x0C0A;CP=1252;COUNTRY=0', 64)
  foreach ($t in $spec.tables) {
    try {
      $td = $db.CreateTableDef($t.name)
      foreach ($c in $t.columns) {
        $ty = $types[[string]$c.type]
        $f = if ($c.type -eq 'text') { $td.CreateField($c.name, $ty, [int]$c.size) } else { $td.CreateField($c.name, $ty) }
        if ($c.type -eq 'counter') { $f.Attributes = 16 }                       # dbAutoIncrField
        elseif ($c.type -eq 'memo' -and $c.hyperlink) { $f.Attributes = 32768 } # dbHyperlinkField
        if ($c.required) { $f.Required = $true }
        if ($c.type -eq 'text' -or $c.type -eq 'memo') { $f.AllowZeroLength = $true }
        if ($c.def) { $f.DefaultValue = [string]$c.def }
        $td.Fields.Append($f)
      }
      $db.TableDefs.Append($td)
      foreach ($c in $t.columns) { if ($c.description) { Set-Prop $db.TableDefs.Item($t.name).Fields.Item($c.name) 'Description' 10 ([string]$c.description) } }
      if ($t.primaryKey.Count -gt 0) {
        $td2 = $db.TableDefs.Item($t.name)
        $ix = $td2.CreateIndex('PrimaryKey'); $ix.Primary = $true; $ix.Unique = $true
        foreach ($k in $t.primaryKey) { $ix.Fields.Append($ix.CreateField($k)) }
        $td2.Indexes.Append($ix)
      }
      foreach ($i in $t.indexes) {
        try {
          $td2 = $db.TableDefs.Item($t.name)
          $ix = $td2.CreateIndex($i.name); $ix.Unique = [bool]$i.unique
          foreach ($k in $i.columns) { $ix.Fields.Append($ix.CreateField($k)) }
          $td2.Indexes.Append($ix)
        } catch { $result.errors += ('índice ' + $i.name + ' de ' + $t.name + ': ' + $_.Exception.Message) }
      }
      $result.tables++
    } catch { $result.errors += ('tabla ' + $t.name + ': ' + $_.Exception.Message) }
  }
  # los datos: una instrucción INSERT por registro, en una transacción por tabla (los conjuntos de registros de DAO fallaban con conversiones
  # intermitentes al escribir texto, y no dejan escribir un campo Autonumeración). Los campos binarios no se pueden escribir con SQL.
  $ws = $dbe.Workspaces.Item(0)
  foreach ($t in $spec.tables) {
    if (-not $t.rows -or $t.rows.Count -eq 0) { continue }
    $kinds = @($t.columns | ForEach-Object { [string]$_.type })
    $idx = @(0..($kinds.Count - 1) | Where-Object { $kinds[$_] -ne 'binary' })
    if ($idx.Count -lt $kinds.Count) { $result.errors += ('datos de ' + $t.name + ': los campos binarios no se exportan.') }
    $cols = ($idx | ForEach-Object { '[' + $t.columns[$_].name + ']' }) -join ', '
    try {
      $ws.BeginTrans()
      $n = 0
      foreach ($r in $t.rows) {
        $vals = ($idx | ForEach-Object { Get-Literal $r[$_] $kinds[$_] }) -join ', '
        $db.Execute('INSERT INTO [' + $t.name + '] (' + $cols + ') VALUES (' + $vals + ')', 128)
        $n++
      }
      $ws.CommitTrans()
      $result.rows += $n
    } catch {
      try { $ws.Rollback() } catch { }
      $result.errors += ('datos de ' + $t.name + ': ' + $_.Exception.Message)
    }
  }
  foreach ($r in $spec.relations) {
    try {
      $rel = $db.CreateRelation($r.name, $r.parent, $r.child, 0)
      if ($r.cascadeUpdate) { $rel.Attributes = $rel.Attributes -bor 256 }
      if ($r.cascadeDelete) { $rel.Attributes = $rel.Attributes -bor 4096 }
      foreach ($c in $r.columns) { $f = $rel.CreateField($c.parent); $f.ForeignName = $c.child; $rel.Fields.Append($f) }
      $db.Relations.Append($rel)
      $result.relations++
    } catch { $result.errors += ('relación ' + $r.name + ': ' + $_.Exception.Message) }
  }
  foreach ($q in $spec.queries) {
    try { $qd = $db.CreateQueryDef($q.name, $q.sql); $result.queries += [ordered]@{ name = $q.name; ok = $true; error = '' } }
    catch { $result.queries += [ordered]@{ name = $q.name; ok = $false; error = $_.Exception.Message } }
  }
} catch {
  $result.errors += ('crear: ' + $_.Exception.Message)
} finally {
  if ($db) { try { $db.Close() } catch { } }
}
[IO.File]::WriteAllText($outFile, ($result | ConvertTo-Json -Depth 6 -Compress), (New-Object Text.UTF8Encoding($false)))
