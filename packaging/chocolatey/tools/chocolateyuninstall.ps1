$ErrorActionPreference = 'Stop'

$packageName = 'ai-swarm'
$softwareName = 'AI Swarm*'

[array]$keys = Get-UninstallRegistryKey -SoftwareName $softwareName

if ($keys.Count -eq 0) {
  Write-Warning "$packageName is not in the registry - nothing to uninstall."
  return
}

if ($keys.Count -gt 1) {
  Write-Warning "Found $($keys.Count) installs matching '$softwareName'; removing all of them."
}

foreach ($key in $keys) {
  Uninstall-ChocolateyPackage -PackageName $packageName `
    -FileType 'exe' `
    -SilentArgs '/S' `
    -ValidExitCodes @(0) `
    -File $key.UninstallString.Trim('"')
}
