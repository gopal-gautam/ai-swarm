# Releasing

For maintainers. Contributors do not need this file.

A release is cut by pushing a tag. Everything else - installers, GitHub release,
npm, winget, Chocolatey - happens in
[`.github/workflows/release.yml`](.github/workflows/release.yml).

## Cutting a release

1. Move everything under `## [Unreleased]` in `CHANGELOG.md` into a new
   `## [x.y.z] - YYYY-MM-DD` section, and add the two link definitions at the
   bottom of the file.
2. Bump `version` in `package.json`. **The tag and `package.json` must agree** -
   the workflow's first step fails the build if they do not.
3. Commit, tag, push:

   ```powershell
   npm run check
   git commit -am "Release 1.2.0"
   git tag v1.2.0
   git push origin main --tags
   ```

Prereleases work too: tag `v1.2.0-rc.1`. The GitHub release is marked as a
prerelease, npm gets the `next` dist-tag, and winget and Chocolatey are skipped
(neither handles semver prerelease tags well).

## What the workflow does

| Job | Result |
| --- | --- |
| `build` | `npm ci`, `npm run check`, `electron-builder` NSIS + portable, `SHA256SUMS.txt`, then a GitHub release with notes lifted from `CHANGELOG.md` |
| `npm` | `npm publish --provenance --access public` |
| `winget` | Opens a pull request against `microsoft/winget-pkgs` |
| `chocolatey` | Packs and pushes to `push.chocolatey.org` |

The three publishing jobs are each gated on their secret. **With no secrets
configured the release still succeeds** - it just produces the GitHub release
and logs a notice for each channel it skipped. That is the right state to be in
for the first tag.

The README and the release-notes footer in `release.yml` only mention GitHub
Releases. When a channel's first package is live, add its install command to both.

## One-time setup

Add these under *Settings > Secrets and variables > Actions*. Add them as you
are ready; each one switches its job on.

### `NPM_TOKEN`

An **automation** token from npmjs.com (*Access Tokens > Generate New Token >
Classic > Automation*). Automation tokens bypass 2FA, which a CI publish needs.

Publishing with `--provenance` requires the repository to be public and the job
to have `id-token: write`; both are already set.

### `WINGET_TOKEN`

1. Fork [`microsoft/winget-pkgs`](https://github.com/microsoft/winget-pkgs) to
   your account and keep the fork.
2. Create a classic PAT with the **`public_repo`** scope only.

The first version has to be submitted by hand, because
[winget-releaser](https://github.com/vedantmgoyal9/winget-releaser) works by
updating the previous manifest:

```powershell
# after the v1.0.0 release exists, using the hash from SHA256SUMS.txt
./packaging/winget/build.ps1 -Version 1.0.0 -Sha256 <hash>
winget validate --manifest ./packaging/winget/out/1.0.0
winget install --manifest ./packaging/winget/out/1.0.0   # install it for real, then uninstall
```

Copy those three files into your winget-pkgs fork under
`manifests/g/GopalGautam/AISwarm/1.0.0/` and open the pull request. Microsoft's
bot reviews it; expect a day or two. Every release after that is automatic.

### `CHOCO_API_KEY`

Register on [community.chocolatey.org](https://community.chocolatey.org), then
copy the API key from your account page.

The **first** package submission goes through human moderation and usually comes
back with comments; budget a week or two. Test it locally before pushing:

```powershell
./packaging/chocolatey/build.ps1 -Version 1.0.0 `
  -Url https://github.com/gopal-gautam/ai-swarm/releases/download/v1.0.0/ai-swarm-1.0.0-x64-setup.exe `
  -Sha256 <hash>
choco install ai-swarm --source ./packaging/chocolatey/out --version 1.0.0 -y
choco uninstall ai-swarm -y
```

## Two things in the build config that look wrong but are not

**`npmRebuild: false`.** electron-builder rebuilds native modules by default,
and that fails here: rebuilding `node-pty` from source needs the winpty
submodule (`GetCommitHash.bat` is not in the npm tarball) and a full MSVC
toolchain. It is also unnecessary - node-pty ships N-API prebuilds, which are
ABI-stable across Node and Electron, so the binary already in `node_modules`
is the one to ship. Turning the rebuild back on breaks the build immediately.

**`electron` is a peerDependency, not a dependency.** electron-builder refuses
to build when Electron sits in `dependencies`, but a global npm install needs
it present. npm 7+ installs peers automatically, which satisfies both. If you
move it, one of the two will break.

## Known rough edges

- **The binaries are not code-signed.** SmartScreen warns on first run, and it
  will keep warning until the download reputation builds up. A signing
  certificate is the only real fix; if you get one, add it as
  `CSC_LINK` / `CSC_KEY_PASSWORD` secrets and electron-builder picks it up with
  no config change.
- **No auto-updater.** There is no `electron-updater` wired in, so users update
  through whichever channel they installed from.
- **x64 only.** No arm64 target is built. Adding one is a one-line change to
  `build.win.target` plus a second entry in the winget installer manifest.
