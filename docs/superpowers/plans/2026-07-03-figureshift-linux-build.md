# Linux Build (.deb + .rpm) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship x64 Linux `.deb` and `.rpm` installers for FigureShift from CI, with working OS-keyring credential storage.

**Architecture:** The `MakerDeb`/`MakerRpm` makers are already registered in `forge.config.ts`; this plan (1) declares the `libsecret` keyring dependency on those packages, (2) adds a single x64 `ubuntu-latest` build leg to the release workflow that installs `rpm` tooling and runs `npm run make`, and (3) updates user-facing copy and docs to mention Linux. No application logic changes — `credentials.ts` already degrades gracefully when no keyring is available.

**Tech Stack:** Electron Forge 7.11 (maker-deb, maker-rpm), GitHub Actions, React/TypeScript renderer, Node 24.15.0.

## Global Constraints

- **Node version in CI:** `24.15.0` exactly (24.16.0 has an extract-zip regression that breaks packaging). Copy verbatim into any new matrix leg.
- **Platform scope:** x64 Linux only. arm64 is explicitly deferred — do NOT add an arm runner.
- **Package formats:** `.deb` and `.rpm` only. No AppImage.
- **Keyring dependency policy:** hard dependency (`Depends`/`Requires`), per approved decision. Debian package name is `libsecret-1-0`; RPM (Fedora) package name is `libsecret`.
- **Dependency merge behavior (verified):** both makers call `mergeUserSpecified`, so a user-supplied `depends`/`requires` array is merged (unique union) into the maker's defaults — it extends, never replaces. `libsecret` is not in the defaults.
- **User-facing copy audience:** non-technical / older collectors. Keep credential-store wording plain.
- **Changelog rule (CLAUDE.md):** a completed user-visible change gets one user-facing entry in `CHANGELOG.md` `## [Unreleased]`.

---

### Task 1: Declare the libsecret keyring dependency on the Linux packages

**Files:**
- Modify: `forge.config.ts:84-85` (the `MakerRpm`/`MakerDeb` lines in the `makers` array)

**Interfaces:**
- Consumes: nothing.
- Produces: nothing consumed by later tasks (isolated config change).

- [ ] **Step 1: Edit the maker declarations**

In `forge.config.ts`, the `makers` array currently ends with:

```ts
    new MakerRpm({}),
    new MakerDeb({}),
```

Replace those two lines with:

```ts
    // Linux "remember me" uses Electron safeStorage -> Secret Service (GNOME
    // Keyring / KWallet) via libsecret. Declare it as a hard dependency so the
    // keyring backend is present. `depends`/`requires` are merged into the
    // maker defaults (unique union), not replacing them. Package names differ:
    // Debian = libsecret-1-0, Fedora/RPM = libsecret.
    new MakerRpm({ options: { requires: ['libsecret'] } }),
    new MakerDeb({ options: { depends: ['libsecret-1-0'] } }),
```

- [ ] **Step 2: Verify the config still type-checks and lints**

Run: `npm run lint`
Expected: PASS (no new errors on `forge.config.ts`).

- [ ] **Step 3: Verify the config still loads (parses without throwing)**

Run: `npx tsx -e "import('./forge.config.ts').then(m => console.log('makers:', m.default.makers.length))"`
Expected: prints `makers: 5` (no exception). If `tsx` is unavailable, instead run `npx tsc --noEmit -p tsconfig.json` and expect no errors on `forge.config.ts`.

- [ ] **Step 4: Commit**

```bash
git add forge.config.ts
git commit -m "feat: declare libsecret dependency on Linux (.deb/.rpm) packages

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 2: Add the x64 Linux build leg to the release workflow

**Files:**
- Modify: `.github/workflows/release.yml` (the `build` job `matrix.include` at lines 28-35, the steps at 37-50, and the release `body` at 64-73)

**Interfaces:**
- Consumes: Task 1's makers (the workflow's `npm run make` produces `.deb`/`.rpm` using them).
- Produces: a `figureshift-linux-x64` artifact containing `out/make/deb/x64/*.deb` and `out/make/rpm/x64/*.rpm`, attached to the release by the existing `release` job.

- [ ] **Step 1: Add the Linux matrix entry**

In `.github/workflows/release.yml`, the `build` job matrix currently reads:

```yaml
    strategy:
      fail-fast: false
      matrix:
        include:
          - os: macos-14 # Apple Silicon (arm64)
            artifact: figureshift-mac-arm64
          - os: macos-15-intel # Intel (x64) — last x86_64 Actions image, available until Aug 2027
            artifact: figureshift-mac-x64
          - os: windows-latest # x64
            artifact: figureshift-win-x64
```

Add one entry so it becomes:

```yaml
    strategy:
      fail-fast: false
      matrix:
        include:
          - os: macos-14 # Apple Silicon (arm64)
            artifact: figureshift-mac-arm64
          - os: macos-15-intel # Intel (x64) — last x86_64 Actions image, available until Aug 2027
            artifact: figureshift-mac-x64
          - os: windows-latest # x64
            artifact: figureshift-win-x64
          - os: ubuntu-latest # x64 Linux (.deb + .rpm)
            artifact: figureshift-linux-x64
```

- [ ] **Step 2: Install rpm tooling on the Linux runner before `npm run make`**

The `build` job steps currently read:

```yaml
      - run: npm ci
      # Each runner builds its native arch (no cross-compile), so sharp's native closure stays correct.
      - run: npm run make
```

Insert an rpm-install step between them, guarded to Linux (ubuntu-latest ships `dpkg`/`fakeroot` for `.deb` but not `rpmbuild`):

```yaml
      - run: npm ci
      # ubuntu-latest has dpkg/fakeroot (.deb) but not rpmbuild (.rpm).
      - if: runner.os == 'Linux'
        run: sudo apt-get update && sudo apt-get install -y rpm
      # Each runner builds its native arch (no cross-compile), so sharp's native closure stays correct.
      - run: npm run make
```

- [ ] **Step 3: Add a Linux section to the release body**

The release `body` currently ends with the Windows paragraph:

```yaml
            **Windows** — SmartScreen may warn on the installer; click **More info → Run anyway**.
```

Append a Linux paragraph directly after it (inside the same block scalar, same indentation):

```yaml
            **Windows** — SmartScreen may warn on the installer; click **More info → Run anyway**.

            **Linux** (x64) — install the **.deb** on Ubuntu/Debian by double-clicking it (Software Center) or with `sudo apt install ./figureshift_*.deb`; install the **.rpm** on Fedora/RHEL with `sudo dnf install ./figureshift-*.rpm`. (The package files are lowercase `figureshift`.)
```

- [ ] **Step 4: Verify the workflow YAML still parses**

Run: `node -e "const fs=require('fs'); require('yaml').parse(fs.readFileSync('.github/workflows/release.yml','utf8')); console.log('yaml ok')"`
Expected: prints `yaml ok` (the app already depends on the `yaml` package). A syntax error would throw here.

- [ ] **Step 5: Verify the Linux leg is present**

Run: `grep -n "ubuntu-latest\|figureshift-linux-x64\|install -y rpm" .github/workflows/release.yml`
Expected: matches for the new matrix `os`, the `artifact`, and the rpm-install step.

- [ ] **Step 6: Commit**

```bash
git add .github/workflows/release.yml
git commit -m "ci: build x64 Linux .deb and .rpm in the release workflow

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 3: Add Linux to the credential-store UI copy

**Files:**
- Modify: `src/App.tsx:163-165` (login hint)
- Modify: `src/renderer/Walkthrough.tsx:20-22` (onboarding "Sign in" step)

**Interfaces:**
- Consumes: nothing.
- Produces: nothing consumed by later tasks.

- [ ] **Step 1: Update the login-screen hint in `App.tsx`**

The hint currently reads:

```tsx
          <p className="hint">
            Your password is stored only on this computer, in its secure credential store (Keychain on
            macOS, Credential Manager on Windows) — never shared except to log in to the Typewriter
            Database.
          </p>
```

Replace it with (adds the Linux case):

```tsx
          <p className="hint">
            Your password is stored only on this computer, in its secure credential store (Keychain on
            macOS, Credential Manager on Windows, your system keyring on Linux) — never shared except to
            log in to the Typewriter Database.
          </p>
```

- [ ] **Step 2: Update the onboarding copy in `Walkthrough.tsx`**

The "Sign in" step body currently reads:

```tsx
        Your password is stored only on this computer, in its secure credential store (
        <strong>Keychain</strong> on macOS, <strong>Credential Manager</strong> on Windows). It is never
        sent anywhere except to log in to the Typewriter Database.
```

Replace it with (adds the Linux case):

```tsx
        Your password is stored only on this computer, in its secure credential store (
        <strong>Keychain</strong> on macOS, <strong>Credential Manager</strong> on Windows, your{' '}
        <strong>system keyring</strong> on Linux). It is never sent anywhere except to log in to the
        Typewriter Database.
```

- [ ] **Step 3: Verify lint and existing tests pass**

Run: `npm run lint && npm test`
Expected: PASS. No test asserts on this copy (only `src/main/twdbAuth.test.ts` exists), so tests stay green; lint confirms the JSX still type-checks.

- [ ] **Step 4: Verify the Linux mention is present in both files**

Run: `grep -rn "on Linux\|system keyring" src/App.tsx src/renderer/Walkthrough.tsx`
Expected: one match in each file.

- [ ] **Step 5: Commit**

```bash
git add src/App.tsx src/renderer/Walkthrough.tsx
git commit -m "feat: mention the Linux system keyring in credential-store copy

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 4: Update release.sh text and the changelog

**Files:**
- Modify: `release.sh:9` and `release.sh:150` (summary text that says "mac + windows")
- Modify: `CHANGELOG.md` (the `## [Unreleased]` section)

**Interfaces:**
- Consumes: nothing.
- Produces: nothing consumed by later tasks.

- [ ] **Step 1: Update the header comment in `release.sh`**

Line 9 currently reads:

```
release.sh — cut a FigureShift release (mac + windows installers via CI).
```

Change it to:

```
release.sh — cut a FigureShift release (mac + windows + linux installers via CI).
```

- [ ] **Step 2: Update the CI summary line in `release.sh`**

Line 150 currently reads:

```
  - CI is building mac (arm64 + x64) and windows installers (Actions: release)
```

Change it to:

```
  - CI is building mac (arm64 + x64), windows, and linux x64 installers (Actions: release)
```

- [ ] **Step 3: Add the changelog entry**

In `CHANGELOG.md`, the `## [Unreleased]` section currently reads:

```markdown
## [Unreleased]

- "Check for new photos" now confirms with "Up to date — no new photos." when nothing changed, so the button no longer feels unresponsive.
```

Add a new bullet under it:

```markdown
## [Unreleased]

- "Check for new photos" now confirms with "Up to date — no new photos." when nothing changed, so the button no longer feels unresponsive.
- Linux builds: install FigureShift on Ubuntu/Debian (`.deb`) or Fedora/RHEL (`.rpm`), x64. "Remember me" uses your system keyring where available.
```

- [ ] **Step 4: Verify the edits landed**

Run: `grep -n "linux" release.sh && grep -n "Linux builds" CHANGELOG.md`
Expected: matches on the two `release.sh` lines and the new changelog bullet.

- [ ] **Step 5: Commit**

```bash
git add release.sh CHANGELOG.md
git commit -m "docs: note Linux installers in release.sh and CHANGELOG

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

## Post-implementation verification (not a task — done by the release, on real Linux)

The `.deb`/`.rpm` only build on the Linux runner and cannot be produced on macOS. End-to-end proof is a CI run of the release workflow (a `vX.Y.Z` tag push, or a manual/branch trigger) producing `out/make/deb/x64/*.deb` and `out/make/rpm/x64/*.rpm` in the `figureshift-linux-x64` artifact. Ideal manual smoke test post-release: install the `.deb` on an Ubuntu desktop, log in with "remember me", restart, confirm auto-login (exercises the libsecret keyring path).

## Self-Review

- **Spec coverage:** CI matrix + rpm tooling → Task 2; libsecret dependency → Task 1; UI copy → Task 3; release notes → Task 2 (body) + Task 4 (release.sh) + Task 4 (CHANGELOG). arm64/AppImage correctly absent. All spec sections mapped.
- **Placeholder scan:** none — every edit shows exact before/after content.
- **Type/name consistency:** no cross-task interfaces; artifact name `figureshift-linux-x64` is consistent between the matrix entry and the description. Package names `libsecret-1-0` (deb) / `libsecret` (rpm) applied to the correct maker.
