# Packaging

Manifests for the package managers AI Swarm ships through. Both directories work
the same way: templates with `__PLACEHOLDER__` markers, plus a `build.ps1` that
stamps in the version, download URL and SHA-256 of a **published** GitHub
release and writes the result to `out/` (which is gitignored - nothing in here
is modified in place).

```
chocolatey/
  ai-swarm.nuspec              package metadata
  tools/chocolateyinstall.ps1  downloads and silently installs the NSIS build
  tools/chocolateyuninstall.ps1
  build.ps1                    stamp + `choco pack`
winget/
  GopalGautam.AISwarm.yaml               version manifest
  GopalGautam.AISwarm.installer.yaml     installer manifest
  GopalGautam.AISwarm.locale.en-US.yaml  locale manifest
  build.ps1                              stamp the three files
```

The release workflow calls `chocolatey/build.ps1` itself and hands winget to
[winget-releaser](https://github.com/vedantmgoyal9/winget-releaser), so in normal
operation you never run these by hand. They exist for the first submission to
each registry, and for reproducing what CI did when something goes wrong.

See [RELEASING.md](../RELEASING.md) for the full procedure.

## Notes on the installer

The Windows build is electron-builder's NSIS **assisted** installer
(`oneClick: false`), and it is per-user by default so the common download path
does not need UAC.

That default is wrong for a machine-wide package manager: Chocolatey runs
elevated, so a per-user install would land in the administrator's profile rather
than the user's. `chocolateyinstall.ps1` therefore passes `/S /allusers` to force
the machine-wide install. The winget manifest declares `Scope: user` and plain
`/S`, matching the installer's own default.
