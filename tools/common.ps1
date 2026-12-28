# Shared helpers for the data collectors. Works in Windows PowerShell 5.1 and PowerShell 7.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if ($PSVersionTable.PSVersion.Major -lt 6) { [Net.ServicePointManager]::SecurityProtocol = 'Tls12'; [Net.ServicePointManager]::DefaultConnectionLimit = 8 }
Add-Type -AssemblyName System.Net.Http
Add-Type -AssemblyName System.Web
$script:Http = New-Object System.Net.Http.HttpClient
$script:Http.Timeout = [TimeSpan]::FromSeconds(50)
$root = Split-Path $PSScriptRoot -Parent   # on GitHub the app sits at the top of the project, on the PC in app/
$script:DataDir = if (Test-Path (Join-Path $root 'app/data')) { Join-Path $root 'app/data' } else { Join-Path $root 'data' }
if (-not (Test-Path $script:DataDir)) { throw "No data folder at $script:DataDir" }

# Fetch many addresses, a few at a time, trying failed ones twice more. Returns a hashtable: url -> text, or $null when it failed.
function Get-Pages([string[]]$Urls, [int]$AtOnce = 5) {
  $all = Get-PagesOnce $Urls $AtOnce
  foreach ($wait in 10, 30) {
    $again = @($Urls | Where-Object { -not $all[$_] }); if (-not $again.Count) { break }
    Start-Sleep $wait; $more = Get-PagesOnce $again 3; foreach ($u in $again) { $all[$u] = $more[$u] }
  }
  $all
}
function Get-PagesOnce([string[]]$Urls, [int]$AtOnce) {
  $out = @{}
  for ($i = 0; $i -lt $Urls.Count; $i += $AtOnce) {
    $batch = @($Urls[$i..([math]::Min($i + $AtOnce, $Urls.Count) - 1)])
    $jobs = @($batch | ForEach-Object { @{ url = $_; task = $script:Http.GetByteArrayAsync($_) } })
    foreach ($j in $jobs) {
      try { $out[$j.url] = [Text.Encoding]::UTF8.GetString($j.task.GetAwaiter().GetResult()) }
      catch { $out[$j.url] = $null; Write-Warning "Failed: $($j.url) $($_.Exception.Message)" }
    }
  }
  $out
}

# HTML to readable text, keeping line breaks for lists and paragraphs.
function ConvertTo-PlainText([string]$Html) {
  $t = $Html -replace '(?s)<!--.*?-->', '' -replace '(?s)<(script|style)\b.*?</\1>', ''
  $t = $t -replace '\s+', ' ' -replace '(?i)<li[^>]*>', "`n- " -replace '(?i)<(br|/p|/div|/tr|/h\d|/ul|/ol|/table)[^>]*>', "`n" -replace '(?i)</t[dh]>', ' ' -replace '<[^>]+>', ''
  $t = [Web.HttpUtility]::HtmlDecode($t).Replace([string][char]0xA0, ' ')
  (($t -split "`n" | ForEach-Object { ($_ -replace '\s+', ' ').Trim() } | Where-Object { $_ }) -join "`n")
}

function Save-Text([string]$Name, [string]$Text) {
  $p = Join-Path $script:DataDir $Name
  [IO.File]::WriteAllText($p, $Text, (New-Object Text.UTF8Encoding $false))
  "saved $Name $([math]::Round($Text.Length/1kb)) KB"
}
