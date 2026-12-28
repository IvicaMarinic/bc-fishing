# Recreational fishery notices from DFO's Fishery Notice System for the last 13 months, tagged by area.
# Notices never change once sent, so only new ones are downloaded.
. "$PSScriptRoot/common.ps1"
$b = 'https://notices.dfo-mpo.gc.ca/fns-sap/index-eng.cfm'
$en = [Globalization.CultureInfo]::GetCultureInfo('en-CA'); $now = Get-Date; $since = $now.AddDays(-400)
$cats = [ordered]@{ '54' = 'Salmon'; '55' = 'Other fin fish'; '53' = 'Shellfish'; '52' = 'General' }
$file = Join-Path $script:DataDir 'notices.json'; $saved = @{}
if (Test-Path $file) { foreach ($n in ([IO.File]::ReadAllText($file) | ConvertFrom-Json).notices) { if ($n.text) { $saved["$($n.id)"] = $n } } }

# DFO lists 25 to a page, newest first
$found = [ordered]@{}
foreach ($y in $since.Year..$now.Year) { foreach ($c in $cats.Keys) {
  $page = { param($k) "${b}?Count=$k&pg=search_results&ID=all&Regions=&Fisheries=$c&Areas=&year=$y" }
  $u = & $page 1; $first = (Get-Pages @($u))[$u]
  $total = [regex]::Match(($first -replace '<[^>]+>', ' ' -replace '\s+', ' '), 'Results \d+ - \d+ of (\d+)')
  if (-not $total.Success) { throw "The $y $($cats[$c]) list could not be read, keeping the old file" }
  $total = [int]$total.Groups[1].Value; $htmls = @($first)
  if ($total -gt 25) { $more = @(for ($k = 26; $k -le $total; $k += 25) { & $page $k }); $got = Get-Pages $more 5; $htmls += @($more | ForEach-Object { $got[$_] }) }
  $seen = @{}
  foreach ($h in $htmls) { foreach ($r in [regex]::Matches("$h", '(?s)DOC_ID=(\d+)[^>]*>\s*(FN\s?\d+)\s*</a>\s*</td>\s*<td[^>]*>(.*?)</td>\s*<td[^>]*>(.*?)</td>')) {
    $id = $r.Groups[1].Value; $seen[$id] = 1; $day = [regex]::Match($r.Groups[4].Value, '\w+ \d{1,2}, \d{4}').Value
    if ([datetime]::Parse($day, $en) -lt $since) { continue }
    if ($found.Contains($id)) { $found[$id].cats += $cats[$c] } else { $found[$id] = @{ cats = @($cats[$c]); no = $r.Groups[2].Value -replace '\s'; day = $day; subject = (ConvertTo-PlainText $r.Groups[3].Value) -replace '^FN\s?\d+\s*[-:]?\s*' } }
  } }
  "$y $($cats[$c]): $($seen.Count) of $total listed"
  if ($seen.Count -lt $total - 2) { throw "Only $($seen.Count) of $total $y $($cats[$c]) notices were listed, keeping the old file" }
} }

# "Areas 13 to 17", "Subareas 14-1 to 14-5 and 14-7", "Areas 12, 13 and 28"
function Get-AreaTags([string]$Text) {
  $set = @{}
  foreach ($m in [regex]::Matches($Text, '(?i)\b(?:sub)?areas?\s+((?:\d{1,3}(?:-\d{1,2})?(?:\.[A-Z])?(?:\s*(?:,\s*and|,|and|to|through|&|-|or)\s*(?:(?:sub)?areas?\s+)?)?)+)')) {
    $s = $m.Groups[1].Value
    foreach ($r in [regex]::Matches($s, '(?<![\d-])(\d{1,3})(?![\d-])\s*(?:to|through)\s*(\d{1,3})(?![\d-])')) {
      $x = [int]$r.Groups[1].Value; $y = [int]$r.Groups[2].Value
      if ($x -lt $y -and $y -le 142) { foreach ($k in $x..$y) { $set[$k] = 1 } }
    }
    foreach ($r in [regex]::Matches($s, '(?<![\d-])(\d{1,3})(?:-\d{1,2})?')) { $set[[int]$r.Groups[1].Value] = 1 }
  }
  @($set.Keys | Where-Object { ($_ -ge 1 -and $_ -le 29) -or ($_ -ge 101 -and $_ -le 142) } | Sort-Object)
}

# The weekly toxin summaries are huge and each replaces the last, so only the newest three are kept
@($found.Keys | Where-Object { $found[$_].subject -match 'Marine Biotoxin.*Summary for all Areas' } | Sort-Object { [int]$_ } -Descending | Select-Object -Skip 3) | ForEach-Object { $found.Remove($_) }
$new = @($found.Keys | Where-Object { -not $saved[$_] })
$urls = @{}; foreach ($id in $found.Keys) { $urls[$id] = "${b}?pg=view_notice&DOC_ID=$id&ID=all" }
$pages = if ($new.Count) { Get-Pages @($new | ForEach-Object { $urls[$_] }) 6 } else { @{} }
$list = @(); $unread = @()
foreach ($id in $found.Keys) {
  $f = $found[$id]; $old = $saved[$id]
  if ($old) { $subj = $old.subject; $body = $old.text; $no = $old.no }
  else {
    $h = $pages[$urls[$id]]; $t = if ($h) { ConvertTo-PlainText $h } else { '' }
    $m = [regex]::Match($t, '(?s)Subject:\s*(.*?)\n(.*?)(?=\nDate modified|\nSecondary menu|\z)'); $no = $f.no
    if ($m.Success) { $subj = ($m.Groups[1].Value -replace '\s+', ' ').Trim() -replace '^FN\s?\d+\s*[-:]?\s*', ''; $body = $m.Groups[2].Value.Trim() }
    else { $unread += [int]$id; $subj = $f.subject; $body = '' }   # listed without its text, and tried again next time
  }
  $named = Get-AreaTags $subj          # areas in the subject line: what the notice is about
  $areas = Get-AreaTags "$subj`n$body"  # every area mentioned anywhere
  $wide = "$subj`n$body" -match '(?i)coast[- ]?wide|all (?:BC )?(?:tidal|management) (?:waters|areas)|all areas|throughout (?:the )?(?:BC|British Columbia|Pacific)|British Columbia tidal waters'
  $list += [ordered]@{ id = [int]$id; no = $no; subject = $subj; cats = @($f.cats); named = @($named); areas = @($areas); coastwide = [bool]$wide; issued = $f.day; url = $urls[$id]; text = $body }
}
$list = @($list | Sort-Object { $_.id } -Descending)
if ($unread.Count -gt 5 -and $unread.Count -gt $new.Count / 2) { throw "$($unread.Count) of $($new.Count) new notices could not be read, keeping the old file" }
if ($list.Count -lt 60) { throw "Only $($list.Count) notices found, keeping the old file" }
Save-Text 'notices.json' ([ordered]@{ checked = $now.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'); since = $since.ToString('yyyy-MM-dd'); unread = $unread; notices = $list } | ConvertTo-Json -Depth 6 -Compress)
"$($list.Count) notices, $($new.Count) downloaded, unread: $($unread.Count)"
$list | Select-Object -First 5 | ForEach-Object { "$($_.no) [$($_.issued)] $($_.subject)" }
