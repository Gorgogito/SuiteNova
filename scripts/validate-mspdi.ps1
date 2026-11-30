# Validates Project XML files (MSPDI) against Microsoft's published schema. The schema is not part of this repository:
# download it from https://schemas.microsoft.com/project/2007/mspdi_pj12.xsd
#
# The published schema is the one of Project 2007, and later versions add elements to the files they write. Give with
# -Reference one or more files saved by Microsoft Project itself: the elements they carry that the schema does not
# declare are taken out of every file before validating. Anything else the schema does not know is reported.
#
#   pwsh scripts/validate-mspdi.ps1 -Schema mspdi_pj12.xsd -Reference saved-by-project.xml file.xml ... [-Show 20]
[CmdletBinding(PositionalBinding = $false)]
param(
  [Parameter(Mandatory)][string]$Schema,
  [string[]]$Reference = @(),
  [int]$Show = 20,
  [Parameter(Mandatory, ValueFromRemainingArguments)][string[]]$Files
)
$ErrorActionPreference = 'Stop'
$ns = 'http://schemas.microsoft.com/project'
$set = [System.Xml.Schema.XmlSchemaSet]::new()
$reader = [System.Xml.XmlReader]::Create((Resolve-Path $Schema).Path)
[void]$set.Add([NullString]::Value, $reader)
$set.Compile()
$reader.Close()
$target = @($set.Schemas())[0].TargetNamespace

# every path of elements the schema declares ("Project/Tasks/Task/UID")
$declared = [System.Collections.Generic.HashSet[string]]::new()
function Add-Declared($element, [string]$path) {
  [void]$declared.Add($path)
  $type = $element.ElementSchemaType
  if ($type -is [System.Xml.Schema.XmlSchemaComplexType]) { Add-Particle $type.ContentTypeParticle $path }
}
function Add-Particle($particle, [string]$path) {
  if ($particle -is [System.Xml.Schema.XmlSchemaElement]) { Add-Declared $particle "$path/$($particle.QualifiedName.Name)" }
  elseif ($particle -is [System.Xml.Schema.XmlSchemaGroupBase]) { foreach ($item in $particle.Items) { Add-Particle $item $path } }
}
foreach ($root in $set.GlobalElements.Values) { Add-Declared $root $root.QualifiedName.Name }

function Read-ProjectXml([string]$file) {
  $doc = [System.Xml.XmlDocument]::new()
  $doc.Load((Resolve-Path $file).Path)
  if ($doc.DocumentElement.NamespaceURI -ne $ns) { throw "$file is not a Project XML file ($($doc.DocumentElement.NamespaceURI))" }
  $doc
}
# the outermost elements the schema does not declare, with their path
function Find-Undeclared($node, [string]$path) {
  foreach ($child in $node.ChildNodes) {
    if ($child.NodeType -ne 'Element') { continue }
    $at = "$path/$($child.LocalName)"
    if ($declared.Contains($at)) { Find-Undeclared $child $at } else { [pscustomobject]@{ Path = $at; Node = $child } }
  }
}

$newer = [System.Collections.Generic.HashSet[string]]::new()
foreach ($file in $Reference) { foreach ($u in Find-Undeclared (Read-ProjectXml $file).DocumentElement 'Project') { [void]$newer.Add($u.Path) } }
if ($newer.Count) { Write-Output "Elements of later versions, from the reference: $(($newer | Sort-Object) -join ', ')" }

$bad = 0
foreach ($file in $Files) {
  $doc = Read-ProjectXml $file
  $removed = 0
  foreach ($u in @(Find-Undeclared $doc.DocumentElement 'Project')) {
    if ($newer.Contains($u.Path)) { [void]$u.Node.ParentNode.RemoveChild($u.Node); $removed++ }
  }
  # the 2007 schema names its own namespace; Project has always written the one without the year
  $text = $doc.OuterXml
  if ($target -ne $ns) { $text = $text.Replace("xmlns=`"$ns`"", "xmlns=`"$target`"") }
  $found = [System.Collections.Generic.List[string]]::new()
  $settings = [System.Xml.XmlReaderSettings]::new()
  $settings.ValidationType = [System.Xml.ValidationType]::Schema
  $settings.Schemas = $set
  $settings.ValidationFlags = [System.Xml.Schema.XmlSchemaValidationFlags]::ReportValidationWarnings
  $settings.add_ValidationEventHandler({ param($sender, $e) $found.Add("$($e.Severity) $($e.Message.Replace($target + ':', '').Replace(" in namespace '$target'", ''))") })
  $xml = [System.Xml.XmlReader]::Create([System.IO.StringReader]::new($text), $settings)
  while ($xml.Read()) { }
  $xml.Close()
  $note = if ($removed) { " ($removed elements of later versions left out)" } else { '' }
  if ($found.Count -eq 0) { Write-Output "$file : valid$note" }
  else {
    $bad++
    Write-Output "$file : $($found.Count) problems$note"
    # the same problem repeats in every task: show each one once, with how often
    $found | Group-Object | Sort-Object Count -Descending | Select-Object -First $Show | ForEach-Object { Write-Output "  [$($_.Count)x] $($_.Name)" }
  }
}
exit ([int]($bad -gt 0))
