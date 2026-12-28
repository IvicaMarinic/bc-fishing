# Recreational limits, openings and closures from DFO's area pages.
. "$PSScriptRoot/common.ps1"
$base = 'https://www.pac.dfo-mpo.gc.ca/fm-gp/rec/tidal-maree/a-s{0}-eng.html'
$pagesWanted = @(1..21) + @(23..29) + 121   # DFO puts 22 with 21, and gives 121 its own page
$urls = $pagesWanted | ForEach-Object { $base -f $_ }
$pages = Get-Pages $urls 6
$areas = [ordered]@{}; $failed = @()

function Read-Table([string]$Html) {
  $rows = @(); $last = ''
  foreach ($tr in [regex]::Matches($Html, '(?s)<tr[^>]*>(.*?)</tr>')) {
    $cells = @([regex]::Matches($tr.Groups[1].Value, '(?s)<td[^>]*>(.*?)</td>') | ForEach-Object { ConvertTo-PlainText $_.Groups[1].Value })
    if ($cells.Count -lt 3) { continue }
    if ($cells[0]) { $last = $cells[0] } else { $cells[0] = $last }   # DFO leaves the species blank on repeat rows
    $rows += , $cells
  }
  , $rows
}

foreach ($n in $pagesWanted) {
  $u = $base -f $n; $h = $pages[$u]
  if (-not $h -or $h -notmatch 'id="s-regs"') { $failed += $n; continue }
  $h = $h -replace '(?s)<!--.*?-->', ''
  $title = ConvertTo-PlainText ([regex]::Match($h, '(?s)<h1[^>]*>(.*?)</h1>').Groups[1].Value)
  $sections = @()
  foreach ($s in [regex]::Matches($h, '(?s)<h2[^>]*>(.*?)</h2>(.*?)(?=<h2|\z)')) {
    $name = ConvertTo-PlainText $s.Groups[1].Value
    if ($name -notmatch '^(Salmon|Finfish|Bivalve|Crab|Other invert|Protected)') { continue }
    $sec = [ordered]@{ name = $name; limits = @(); restrictions = @(); places = [ordered]@{}; updated = '' }
    foreach ($p in [regex]::Matches($s.Groups[2].Value, '(?s)<h3[^>]*>(.*?)</h3>(.*?)(?=<h3|\z)')) {
      $k = ConvertTo-PlainText $p.Groups[1].Value; $body = $p.Groups[2].Value
      $d = [regex]::Match($body, 'Last updated:\s*([\d-]+)').Groups[1].Value
      if ($d -and $d -gt $sec.updated) { $sec.updated = $d }
      if ($k -match '^Species reg') { $sec.limits = Read-Table $body }
      elseif ($k -match '^Restrictions') { $sec.restrictions = Read-Table $body }
      elseif ($k -match '^Area desc') { foreach ($c in (Read-Table $body)) { if ($c[-1]) { $sec.places[$c[0]] = $c[-1] } } }
    }
    $sections += $sec
  }
  $areas["$n"] = [ordered]@{ title = $title; url = $u; sections = $sections }
}
if ($failed.Count) { throw "These area pages could not be read, keeping the old file: $($failed -join ',')" }
# a big drop means DFO changed its page layout, not its rules
function Measure-Rows($a) { $n = 0; foreach ($x in $a) { foreach ($s in $x.sections) { $n += @($s.limits).Count + @($s.restrictions).Count } }; $n }
$rows = Measure-Rows $areas.Values; $file = Join-Path $script:DataDir 'rules.json'
if (Test-Path $file) {
  $was = Measure-Rows ([IO.File]::ReadAllText($file) | ConvertFrom-Json).areas.PSObject.Properties.Value
  "$rows rule rows, was $was"
  if ($rows -lt $was * 0.6) { throw "Only $rows rule rows found, was $was, keeping the old file" }
}
$out = [ordered]@{ checked = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'); failed = $failed; areas = $areas }
Save-Text 'rules.json' ($out | ConvertTo-Json -Depth 12 -Compress)
"failed: $($failed -join ',')"
