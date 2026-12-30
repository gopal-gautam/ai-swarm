<#
.SYNOPSIS
  Build the Chocolatey package for a published AI Swarm release.

.DESCRIPTION
  Stamps the version, download URL and SHA-256 of a GitHub release installer
  into a copy of the package, then runs `choco pack`. Nothing in the repository
  is modified - the stamped copy goes to -OutDir.

  The release workflow calls this after the GitHub release is published. To do
  it by hand:

      ./packaging/chocolatey/build.ps1 -Version 1.0.0 `
        -Url    https://github.com/gopal-gautam/ai-swarm/releases/download/v1.0.0/ai-swarm-1.0.0-x64-setup.exe `
        -Sha256 <hash from SHA256SUMS.txt>

  Then test it locally before pushing:

      choco install ai-swarm --source .\out --version 1.0.0 -y
      choco uninstall ai-swarm -y
      choco push .\out\ai-swarm.1.0.0.nupkg --source https://push.chocolatey.org/ --api-key <key>
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string] $Version,
  [Parameter(Mandatory)] [string] $Url,
  [Parameter(Mandatory)] [string] $Sha256,
  [string] $OutDir = (Join-Path $PSScriptRoot 'out')
)

$ErrorActionPreference = 'Stop'

if ($Version -notmatch '^\d+\.\d+\.\d+') { throw "Version '$Version' does not look like semver." }
if ($Url -notmatch '^https://')          { throw "Url must be https." }
if ($Sha256 -notmatch '^[0-9a-fA-F]{64}$') { throw "Sha256 '$Sha256' is not a 64-character hex digest." }

$staging = Join-Path $OutDir 'staging'
if (Test-Path $staging) { Remove-Item $staging -Recurse -Force }
New-Item -ItemType Directory -Path $staging -Force | Out-Null

Copy-Item (Join-Path $PSScriptRoot 'ai-swarm.nuspec') $staging
Copy-Item (Join-Path $PSScriptRoot 'tools') $staging -Recurse

$installer = Join-Path $staging 'tools/chocolateyinstall.ps1'
(Get-Content $installer -Raw).
  Replace('__URL__', $Url).
  Replace('__SHA256__', $Sha256.ToLower()) |
  Set-Content $installer -Encoding utf8

foreach ($placeholder in '__URL__', '__SHA256__') {
  if ((Get-Content $installer -Raw) -match [regex]::Escape($placeholder)) {
    throw "$placeholder was not substituted - the install script would fail at install time."
  }
}

Write-Host "Packing ai-swarm $Version"
Write-Host "  url      $Url"
Write-Host "  sha256   $($Sha256.ToLower())"

choco pack (Join-Path $staging 'ai-swarm.nuspec') --version $Version --out $OutDir
if ($LASTEXITCODE -ne 0) { throw "choco pack failed with exit code $LASTEXITCODE." }

Get-ChildItem $OutDir -Filter *.nupkg | ForEach-Object { Write-Host "Built $($_.FullName)" }
