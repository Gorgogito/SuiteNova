# Extrae de una base de Access los formularios, informes, macros y módulos como texto (SaveAsText), con la automatización de Access.
# Parámetros por variables de entorno (la contraseña no va en la línea de comandos):
#   NOVA_ACCESS_DB  copia de la base que se abre (el original no se toca)
#   NOVA_ACCESS_OUT archivo donde se escribe el resultado (JSON, UTF-8)
#   NOVA_ACCESS_PID archivo donde se escribe el id del proceso de Access que se inició (para poder pararlo si se cuelga)
#   NOVA_ACCESS_PWD contraseña de la base (puede estar vacía)
$ErrorActionPreference = 'Stop'
$db = $env:NOVA_ACCESS_DB
$out = $env:NOVA_ACCESS_OUT
$pidFile = $env:NOVA_ACCESS_PID
$pwd0 = $env:NOVA_ACCESS_PWD
$tmp = Join-Path ([IO.Path]::GetDirectoryName($out)) 'objs'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null

$before = @(Get-Process MSACCESS -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
# SaveAsText escribe formularios, informes y macros en UTF-16, y los módulos en la página ANSI del sistema.
try { [Text.Encoding]::RegisterProvider([Text.CodePagesEncodingProvider]::Instance) } catch { }   # PowerShell 7; en el 5 las páginas de códigos ya están
function Read-AccessText([string]$file) {
  $bytes = [IO.File]::ReadAllBytes($file)
  if ($bytes.Length -ge 2 -and $bytes[0] -eq 0xFF -and $bytes[1] -eq 0xFE) { return [Text.Encoding]::Unicode.GetString($bytes, 2, $bytes.Length - 2) }
  if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) { return [Text.Encoding]::UTF8.GetString($bytes, 3, $bytes.Length - 3) }
  return [Text.Encoding]::GetEncoding([Globalization.CultureInfo]::CurrentCulture.TextInfo.ANSICodePage).GetString($bytes)
}
$result = [ordered]@{ forms = [ordered]@{}; reports = [ordered]@{}; macros = [ordered]@{}; modules = [ordered]@{}; errors = @() }
$app = $null
try {
  # La contraseña se comprueba antes con DAO, que falla con un error; Access, en cambio, abriría su cuadro de contraseña y esperaría.
  $dbe = New-Object -ComObject DAO.DBEngine.120
  try { $probe = $dbe.OpenDatabase($db, $false, $true, ';PWD=' + $pwd0); $probe.Close() } catch { throw 'La contraseña no es correcta (o el archivo no se puede abrir).' }
  $app = New-Object -ComObject Access.Application
  $mine = Get-Process MSACCESS -ErrorAction SilentlyContinue | Where-Object { $before -notcontains $_.Id } | Select-Object -First 1
  if ($mine) { [IO.File]::WriteAllText($pidFile, [string]$mine.Id) }
  try { $app.AutomationSecurity = 3 } catch { }   # msoAutomationSecurityForceDisable: ni macros ni AutoExec ni código al abrir
  try { $app.Visible = $false } catch { }
  try { $app.Echo($false) } catch { }
  if ($pwd0) { $app.OpenCurrentDatabase($db, $false, $pwd0) } else { $app.OpenCurrentDatabase($db, $false) }
  $kinds = @(
    @{ key = 'forms'; type = 2; list = $app.CurrentProject.AllForms },
    @{ key = 'reports'; type = 3; list = $app.CurrentProject.AllReports },
    @{ key = 'macros'; type = 4; list = $app.CurrentProject.AllMacros },
    @{ key = 'modules'; type = 5; list = $app.CurrentProject.AllModules }
  )
  foreach ($k in $kinds) {
    foreach ($o in $k.list) {
      $name = $o.Name
      if ($name -like '~*' -or $name -like 'MSys*') { continue }
      $file = Join-Path $tmp ([guid]::NewGuid().ToString() + '.txt')
      try {
        $app.SaveAsText($k.type, $name, $file)
        $result[$k.key][$name] = Read-AccessText $file
      } catch {
        $result.errors += ($k.key + '/' + $name + ': ' + $_.Exception.Message)
      }
    }
  }
} catch {
  $result.errors += ('open: ' + $_.Exception.Message)
} finally {
  if ($app) {
    try { $app.CloseCurrentDatabase() } catch { }
    try { $app.Quit(2) } catch { }
  }
}
[IO.File]::WriteAllText($out, ($result | ConvertTo-Json -Depth 5 -Compress), (New-Object Text.UTF8Encoding($false)))
