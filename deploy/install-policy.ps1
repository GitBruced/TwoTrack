#Requires -RunAsAdministrator
<#
  Installs (or removes) the TwoTrack force-install policy for Chrome and/or Edge.

  The extension ID is read from the deployed update.xml, so this script can never
  drift from what the hosting actually serves — no ID hardcoded here. Removing is
  also ID-free: it deletes every forcelist entry pointing at the same update URL,
  including leftovers from a rotated signing key.

  Examples:
    .\install-policy.ps1                          # Chrome only, default base URL
    .\install-policy.ps1 -Browser Both            # Chrome + Edge
    .\install-policy.ps1 -Remove -Browser Both    # uninstall (browser drops it)
#>
param(
  [string]$BaseUrl = 'https://gitbruced.github.io/TwoTrack',
  [ValidateSet('Chrome', 'Edge', 'Both')][string]$Browser = 'Chrome',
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

$keys = @()
if ($Browser -in @('Chrome', 'Both')) { $keys += 'HKLM:\SOFTWARE\Policies\Google\Chrome\ExtensionInstallForcelist' }
if ($Browser -in @('Edge', 'Both')) { $keys += 'HKLM:\SOFTWARE\Policies\Microsoft\Edge\ExtensionInstallForcelist' }

# Every value that points at this update URL, whatever its registry name is.
function Get-OurValues($key) {
  if (-not (Test-Path $key)) { return @() }
  $props = Get-ItemProperty -Path $key
  @($props.PSObject.Properties |
    Where-Object { $_.Name -notlike 'PS*' -and "$($_.Value)" -like "*;$updateUrl" } |
    Select-Object -ExpandProperty Name)
}

if ($Remove) {
  foreach ($key in $keys) {
    $names = Get-OurValues $key
    foreach ($name in $names) {
      Remove-ItemProperty -Path $key -Name $name
      Write-Host "removed $name from $key"
    }
    if (-not $names) { Write-Host "nothing to remove in $key" }
  }
  Write-Host 'Restart the browser to complete the uninstall.'
  return
}

# Cache-busted so a fresh release is picked up immediately.
$xml = [xml](Invoke-WebRequest -UseBasicParsing "$updateUrl`?ts=$([DateTime]::UtcNow.Ticks)").Content
$node = $xml.SelectSingleNode("//*[local-name()='app']")
$appId = if ($node) { $node.GetAttribute('appid') } else { $null }
if (-not $appId) { throw "no <app appid='...'> in $updateUrl" }
Write-Host "extension id: $appId"

foreach ($key in $keys) {
  New-Item -Path $key -Force | Out-Null
  # Drop stale entries for this channel (e.g. an older ID after a key rotation).
  foreach ($name in (Get-OurValues $key)) {
    if ($name -ne $appId) { Remove-ItemProperty -Path $key -Name $name }
  }
  Set-ItemProperty -Path $key -Name $appId -Value "$appId;$updateUrl" -Type String
  Write-Host "force-installed $appId -> $key"
}

Write-Host "`nRestart the browser, then check chrome://policy or edge://policy."
Write-Host 'Uninstall: .\install-policy.ps1 -Remove -Browser Both'
