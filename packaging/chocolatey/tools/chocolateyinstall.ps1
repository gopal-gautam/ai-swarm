$ErrorActionPreference = 'Stop'

# url/checksum are rewritten by packaging/chocolatey/build.ps1 at pack time.
$packageArgs = @{
  packageName    = 'ai-swarm'
  fileType       = 'exe'
  url64bit       = '__URL__'
  checksum64     = '__SHA256__'
  checksumType64 = 'sha256'
  softwareName   = 'AI Swarm*'

  # The installer is an electron-builder NSIS build. It defaults to a per-user
  # install; Chocolatey runs elevated on behalf of the machine, so ask for the
  # machine-wide one explicitly or the app lands in the admin's profile.
  silentArgs     = '/S /allusers'
  validExitCodes = @(0)
}

Install-ChocolateyPackage @packageArgs
