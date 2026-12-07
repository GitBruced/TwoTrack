#Requires -RunAsAdministrator
<#
  Two ways to get a self-hosted CRX into Chrome/Edge on Windows.

    -Mode Click (default)
      Writes ExtensionInstallSources + ExtensionInstallAllowlist; the user then
      installs by clicking the link on <BaseUrl>/install.html. Works on an
      unmanaged (personal) machine - verified on Edge 158, 2026-12.

    -Mode Force
      Writes ExtensionInstallForcelist: silent install + auto-update, but only on
      MANAGED devices (AD/Entra-joined, or Chrome enrolled in Chrome Enterprise
      Core). On a personal PC the browser marks the entry [BLOCKED].

  Either way the extension keeps itself updated through the update_url baked into
  the CRX manifest, so both modes end at the same update channel.

  Examples:
    .\install-policy.ps1 -Browser Edge                  # click-install on Edge
    .\install-policy.ps1 -Browser Both -Mode Force      # silent (managed only)
    .\install-policy.ps1 -Remove -Browser Both          # drop all of our entries
#>
param(
  [string]$BaseUrl = 'https://gitbruced.github.io/TwoTrack',
  [ValidateSet('Chrome', 'Edge', 'Both')][string]$Browser = 'Chrome',
  [ValidateSet('Click', 'Force')][string]$Mode = 'Click',
  [switch]$Remove
)

$ErrorActionPreference = 'Stop'
# PowerShell switches take a single dash: `--Browser Edge` binds "--Browser" to
# -BaseUrl and then dies with a confusing DNS error. Fail loudly instead.
if ($BaseUrl -notmatch '^https?://') {
  throw "-BaseUrl '$BaseUrl' is not a URL. Switches use one dash, e.g. -Browser Edge"
}
$base = $BaseUrl.TrimEnd('/')
$updateUrl = "$base/update.xml"

$sourcePattern = "$base/*"

$roots = @()
if ($Browser -in @('Chrome', 'Both')) { $roots += 'HKLM:\SOFTWARE\Policies\Google\Chrome' }
if ($Browser -in @('Edge', 'Both')) { $roots += 'HKLM:\SOFTWARE\Policies\Microsoft\Edge' }

function Get-Values($key) {
  if (-not (Test-Path $key)) { return @() }
  @((Get-ItemProperty -Path $key).PSObject.Properties |
    Where-Object { $_.Name -notlike 'PS*' } |
    ForEach-Object { [pscustomobject]@{ Name = $_.Name; Data = "$($_.Value)" } })
}

# List policies only honour numeric value names ("1", "2", ...); the lowest free
# index wins. A value named after the extension ID is ignored.
function Get-NextIndex($key) {
  $used = @(Get-Values $key | Where-Object { $_.Name -match '^\d+$' } | ForEach-Object { [int]$_.Name })
  $i = 1
  while ($used -contains $i) { $i++ }
  return "$i"
}

function Set-ListEntry($key, $value) {
  New-Item -Path $key -Force | Out-Null
  # numeric keys only; also drop an existing copy so re-runs stay idempotent
  foreach ($v in (Get-Values $key)) {
    if ($v.Name -notmatch '^\d+$' -or $v.Data -eq $value) {
      Remove-ItemProperty -Path $key -Name $v.Name
    }
  }
  $target = Get-NextIndex $key
  Set-ItemProperty -Path $key -Name $target -Value $value -Type String
  return $target
}

function Remove-ListEntry($key, [scriptblock]$match) {
  $removed = 0
  foreach ($v in (Get-Values $key)) {
    if (& $match $v.Data) {
      Remove-ItemProperty -Path $key -Name $v.Name
      $removed++
    }
  }
  return $removed
}

# Cache-busted so a fresh release is picked up immediately.
$xml = [xml](Invoke-WebRequest -UseBasicParsing "$updateUrl`?ts=$([DateTime]::UtcNow.Ticks)").Content
$node = $xml.SelectSingleNode("//*[local-name()='app']")
$appId = if ($node) { $node.GetAttribute('appid') } else { $null }
if (-not $appId) { throw "no <app appid='...'> in $updateUrl" }
Write-Host "extension id: $appId"

if ($Remove) {
  foreach ($root in $roots) {
    $f = Remove-ListEntry "$root\ExtensionInstallForcelist" { param($d) $d -like "*;$updateUrl" }
    $a = Remove-ListEntry "$root\ExtensionInstallAllowlist" { param($d) $d -eq $appId }
    $s = Remove-ListEntry "$root\ExtensionInstallSources" { param($d) $d -eq $sourcePattern }
    Write-Host "removed from $root : forcelist=$f allowlist=$a sources=$s"
  }
  Write-Host 'Restart the browser; a force-installed copy is removed automatically.'
  return
}

foreach ($root in $roots) {
  if ($Mode -eq 'Force') {
    # Managed devices only: [BLOCKED] everywhere else.
    Remove-ListEntry "$root\ExtensionInstallAllowlist" { param($d) $d -eq $appId } | Out-Null
    $slot = Set-ListEntry "$root\ExtensionInstallForcelist" "$appId;$updateUrl"
    Write-Host "force-install policy -> $root\ExtensionInstallForcelist (value $slot)"
  } else {
    $s1 = Set-ListEntry "$root\ExtensionInstallSources" $sourcePattern
    $s2 = Set-ListEntry "$root\ExtensionInstallAllowlist" $appId
    # A leftover forcelist entry only produces a [BLOCKED] error row on personal PCs.
    Remove-ListEntry "$root\ExtensionInstallForcelist" { param($d) $d -like "*;$updateUrl" } | Out-Null
    Write-Host "click-install policy -> $root (sources=$s1 allowlist=$s2)"
  }
}

Write-Host "`nRestart the browser, check chrome://policy or edge://policy, then install from:"
Write-Host "  $base/install.html"
