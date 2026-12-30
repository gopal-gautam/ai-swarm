<#
.SYNOPSIS
  Stamp the winget manifest templates for a published AI Swarm release.

.DESCRIPTION
  Only needed for the *first* submission to microsoft/winget-pkgs. After that
  the release workflow's winget-releaser step generates each new version from
  the previous manifest automatically.

      ./packaging/winget/build.ps1 -Version 1.0.0 -Sha256 <hash from SHA256SUMS.txt>

  The three files land in -OutDir. Copy them into a fork of winget-pkgs under
  manifests/g/GopalGautam/AISwarm/<version>/, validate, then open the PR:

      winget validate --manifest <dir>
      winget install --manifest <dir>      # installs it for real; test, then uninstall
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string] $Version,
  [Parameter(Mandatory)] [string] $Sha256,
  [string] $ReleaseDate = (Get-Date -Format 'yyyy-MM-dd'),
  [string] $OutDir = (Join-Path $PSScriptRoot 'out')
)

$ErrorActionPreference = 'Stop'

if ($Version -notmatch '^\d+\.\d+\.\d+')   { throw "Version '$Version' does not look like semver." }
if ($Sha256 -notmatch '^[0-9a-fA-F]{64}$') { throw "Sha256 '$Sha256' is not a 64-character hex digest." }

$target = Join-Path $OutDir $Version
if (Test-Path $target) { Remove-Item $target -Recurse -Force }
New-Item -ItemType Directory -Path $target -Force | Out-Null

# winget wants the digest uppercase.
$hash = $Sha256.ToUpper()

Get-ChildItem $PSScriptRoot -Filter 'GopalGautam.AISwarm*.yaml' | ForEach-Object {
  $text = (Get-Content $_.FullName -Raw).
    Replace('__VERSION__', $Version).
    Replace('__SHA256__', $hash).
    Replace('__RELEASE_DATE__', $ReleaseDate) -replace '(?m)^# Template\..*\r?\n', ''

  foreach ($placeholder in '__VERSION__', '__SHA256__', '__RELEASE_DATE__') {
    if ($text -match [regex]::Escape($placeholder)) { throw "$placeholder survived in $($_.Name)." }
  }

  $out = Join-Path $target $_.Name
  Set-Content -Path $out -Value $text -Encoding utf8
  Write-Host "Wrote $out"
}

Write-Host ''
Write-Host "Validate with:  winget validate --manifest $target"
