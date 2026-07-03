# FigureShift — Linux build (.deb + .rpm) design

**Date:** 2026-07-03
**Status:** Approved, pending implementation plan

## Goal

Ship Linux installers for FigureShift alongside the existing macOS and Windows
builds. Target Ubuntu/Debian (`.deb`) and Fedora/RHEL (`.rpm`), x64 only.
Credential storage ("remember me") should work on a normal Linux desktop via the
OS keyring, and degrade gracefully where no keyring is available.

## Scope

**In scope**

- Add a single x64 Linux runner to the release CI matrix, producing `.deb` and
  `.rpm` and attaching them to the GitHub release.
- Declare the keyring dependency (`libsecret`) on the Linux packages so
  `safeStorage` has its Secret Service backend.
- Update credential-store UI copy to include Linux.
- Update release notes + `release.sh` help/summary text + CHANGELOG.

**Out of scope (future flips)**

- **arm64 Linux** — feasible now via a native `ubuntu-24.04-arm` runner (free for
  this public repo), but a niche desktop-arm audience and a permanent extra
  build leg. Deferred; it's a one-line matrix add whenever someone asks.
- **AppImage** — would need `@reforged/maker-appimage` and doesn't auto-pull
  libsecret. Not now.

## Background: current state

- `forge.config.ts` already registers `MakerDeb` and `MakerRpm` (with default
  options). `assets/icon.png` exists for the Linux icon.
- `credentials.ts` gates all persistence on `safeStorage.isEncryptionAvailable()`
  (`canRemember()`). If it returns false, `saveCredentials` no-ops and login
  still works — the graceful-degradation path already exists.
- `.github/workflows/release.yml` `build` matrix covers macOS (arm64 + x64) and
  Windows x64 only. This is the actual gap.

## How credential storage behaves on Linux

Electron's `safeStorage` on Linux uses the Secret Service API (GNOME Keyring /
KWallet) via the `libsecret` shared library:

- **Normal Ubuntu/GNOME desktop:** `gnome_libsecret` backend is available →
  `isEncryptionAvailable()` returns true → password is encrypted in the keyring.
  Requires the `libsecret-1-0` shared library present at runtime.
- **No keyring / headless / basic_text backend:** `isEncryptionAvailable()`
  returns false → `canRemember()` false → "remember me" silently no-ops, login
  still works. No code change needed for this path; it already works.

Declaring `libsecret` as a package dependency ensures the shared library is
present so the desktop case works reliably out of the box.

## Changes

### 1. CI matrix — `.github/workflows/release.yml`

Add to the `build` job matrix:

```yaml
- os: ubuntu-latest # x64 Linux
  artifact: figureshift-linux-x64
```

`ubuntu-latest` ships `dpkg` + `fakeroot` (for `.deb`) but **not** `rpmbuild`.
Add a step, guarded to the Linux runner, before `npm run make`:

```yaml
- if: runner.os == 'Linux'
  run: sudo apt-get update && sudo apt-get install -y rpm
```

sharp's native closure is rebuilt for linux-x64 by `npm ci` on this runner, so
`copyNativeDepClosure` copies the correct arch (same native-arch pattern the mac
runners use — no cross-compile). Node stays pinned at 24.15.0.

`npm run make` on this runner produces both `out/make/deb/x64/*.deb` and
`out/make/rpm/x64/*.rpm`; the existing `upload-artifact` glob (`out/make/**/*`)
picks them up.

### 2. Keyring dependency — `forge.config.ts`

Give the Linux makers explicit dependency declarations (packages differ by
distro; hard `Depends`/`Requires` per the approved decision):

```ts
new MakerRpm({ options: { requires: ['libsecret'] } }),
new MakerDeb({ options: { depends: ['libsecret-1-0'] } }),
```

Note: maker-deb applies a sensible default `depends` list (gtk, nss, etc.);
confirm during implementation whether passing `depends` replaces or extends the
defaults, and merge the defaults back in if it replaces them so the package
doesn't lose its baseline runtime deps.

### 3. Credential-store UI copy

`App.tsx` (~line 163) and `renderer/Walkthrough.tsx` (~line 20) hard-code
"Keychain on macOS, Credential Manager on Windows." Add the Linux case — phrase
it for non-technical users, e.g. "your system keyring on Linux." No logic change.

### 4. Release notes + docs

- `release.yml` release `body`: add a **Linux** section — install the `.deb` via
  the Software Center (double-click) or `sudo apt install ./figureshift_*.deb`;
  the `.rpm` via `sudo dnf install ./figureshift-*.rpm`. (The maker output files
  are lowercase `figureshift`, which matters on case-sensitive filesystems.)
- `release.sh`: update help/summary text that currently says "mac + windows"
  to include Linux.
- `CHANGELOG.md` `[Unreleased]`: one user-facing entry (Linux builds now
  available).

## Testing / verification

- `npm test` stays green — no logic changes to tested code.
- Real verification is the CI `build` job on the Linux runner producing
  `out/make/deb/x64/*.deb` and `out/make/rpm/x64/*.rpm` and the `release` job
  attaching them. This cannot be built locally on macOS; end-to-end validation
  happens on the Linux runner (a tag push, or a manual/branch run of the
  workflow).
- Ideally, one manual smoke test: install the `.deb` on an Ubuntu desktop, log
  in with "remember me", restart, confirm auto-login (keyring path), as a
  post-release check.
