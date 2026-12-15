# Releasing Velair

How a version goes from `main` to users' machines, and what the repo owner must configure once.

## TL;DR

```
tag vX.Y.Z  ──►  release.yml  ──►  GitHub Release (dmg/zip/exe + latest*.yml)
                                        └──►  electron-updater in running apps picks it up
```

Manual release:

```bash
pnpm ci:local                              # same gates as CI, locally
node scripts/bump-version.mjs minor        # 0.1.x → 0.2.0 in both package.json + CHANGELOG.md
git commit -am "chore(release): v0.2.0"
git tag -a v0.2.0 -m "Velair v0.2.0"
git push origin main v0.2.0                # the tag push triggers release.yml
```

Engine (Chromium) releases are fully automated — see [Engine pipeline](#engine-pipeline-chromium-up-to-date-in--24-h).

## Workflows

| File                                 | Trigger                                         | What it does                                                                                                                          |
| ------------------------------------ | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `.github/workflows/ci.yml`           | PR, push to `main`, `workflow_dispatch`         | `quality` (lint, typecheck, format, coverage), `e2e` (Playwright on macOS and Windows), `build` matrix (mac arm64/x64, win x64)               |
| `.github/workflows/release.yml`      | tag `v*`, `workflow_dispatch` (`tag` input)     | verifies tag == package version, builds + signs on 3 runners, merges `latest-mac.yml`, publishes the GitHub Release                   |
| `.github/workflows/engine-watch.yml` | every 6 h, `workflow_dispatch`                 | newer Electron in the pinned major → branch + PR, CI, squash-merge, tag, release, all in one run; one issue when a step fails            |
| `.github/workflows/codeql.yml`       | PR, push to `main`, daily                       | CodeQL `javascript-typescript`, security-and-quality queries                                                                          |
| `.github/workflows/audit.yml`        | daily, `workflow_dispatch`                      | `pnpm audit` (high + critical) and a fetch of every protection list the app downloads; one `security` issue each                       |
| `renovate.json`                      | Renovate app                                    | pins ranges, automerges minor/patch once CI is green; does not touch `electron` (engine-watch owns it)                                |

Helper scripts (plain Node, no dependencies):

| Script                          | Purpose                                                                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `scripts/bump-version.mjs`      | `<patch\|minor\|major\|x.y.z> [--dry-run]` — updates root + `apps/desktop` `package.json`, promotes CHANGELOG "Unreleased" |
| `scripts/engine-check.mjs`      | `[--major] [--force x.y.z]` — pinned Electron vs the newest stable of its major (or of all), Chromium/Node versions        |
| `scripts/gh-run-wait.sh`        | `<workflow> <ref> <sha> [k=v…]` — dispatches a workflow, waits for that run, retries failed jobs once, exits with its result |
| `scripts/changelog-add.mjs`     | `<Section> <line>` — adds a line to the changelog's Unreleased section                                                    |
| `scripts/merge-latest-mac.mjs`  | merges the arm64 and x64 `latest-mac.yml` into one file (electron-updater needs both entries)                              |
| `scripts/check-update-feed.mjs` | `<assets-dir>` — every file the update feeds list exists once among the assets, with the same size and sha512              |
| `scripts/release-notes.mjs`     | prints the CHANGELOG section for a version (empty when absent → generated notes only)                                      |

## release.yml in detail

1. **verify** — the tag must equal `v` + `apps/desktop/package.json` version. Mismatch = hard fail, nothing is built.
2. **build** (matrix) — `pnpm build:bundle` then `pnpm exec electron-builder --publish never <target>` in `apps/desktop`:

   | Runner           | Target          | Output                                                   |
   | ---------------- | --------------- | -------------------------------------------------------- |
   | `macos-15`       | `--mac --arm64` | `Velair-X.Y.Z-arm64.dmg`, `Velair-X.Y.Z-arm64-mac.zip`, `latest-mac.yml` |
   | `macos-15-intel` | `--mac --x64`   | `Velair-X.Y.Z.dmg`, `Velair-X.Y.Z-mac.zip`, `latest-mac.yml`  |
   | `windows-2022`   | `--win --x64`   | `Velair-Setup-X.Y.Z.exe`, `latest.yml`                      |

   Each arch builds on its native runner so the `better-sqlite3` binary rebuilt in `postinstall` matches the packaged Electron.

3. **publish** — downloads the four artifact sets, merges the two `latest-mac.yml`, writes notes
   (CHANGELOG section + GitHub generated notes), creates the release as **draft**, uploads every
   asset, then flips it to published. electron-updater never sees a half-uploaded release.

Why not `electron-builder --publish always` from every runner: each would overwrite
`latest-mac.yml` with only its own arch, breaking auto-update for the other one.

Re-running the workflow on an existing tag is safe: assets are re-uploaded with `--clobber`.

### Signing & notarization secrets (all optional)

Without them the build is **unsigned** and still succeeds (`CSC_IDENTITY_AUTO_DISCOVERY=false`
is set automatically when `CSC_LINK` is empty). Unsigned builds are fine for testing; macOS
Gatekeeper and Windows SmartScreen will warn users.

| Secret                        | Platform | Content                                                                                     |
| ----------------------------- | -------- | ------------------------------------------------------------------------------------------- |
| `CSC_LINK`                    | macOS    | base64 of the Developer ID Application `.p12` (`base64 -i cert.p12 \| pbcopy`)               |
| `CSC_KEY_PASSWORD`            | macOS    | password of that `.p12`                                                                     |
| `APPLE_ID`                    | macOS    | Apple ID email used for notarization                                                        |
| `APPLE_APP_SPECIFIC_PASSWORD` | macOS    | app-specific password generated at appleid.apple.com                                        |
| `APPLE_TEAM_ID`               | macOS    | 10-character team id                                                                        |
| `WIN_CSC_LINK`                | Windows  | base64 of the code-signing `.pfx`                                                           |
| `WIN_CSC_KEY_PASSWORD`        | Windows  | password of that `.pfx`                                                                     |

Notarization (`-c.mac.notarize=true`) is only enabled when the certificate **and** the three
`APPLE_*` secrets are present. `electron-builder.yml` keeps `notarize: false` so local
`pnpm build` never tries to notarize.

### Repo settings for release.yml

- Nothing beyond `GITHUB_TOKEN` (the workflow requests `contents: write`).
- Settings ▸ Actions ▸ General ▸ Workflow permissions: **Read and write permissions** (or leave
  read-only — every workflow declares its own `permissions:` block, which is what counts).

## Engine pipeline (Chromium up to date in < 24 h)

```
engine-watch.yml (every 6 h), one job, GITHUB_TOKEN only
  0. finish what an earlier run left: engine bump merged but not tagged, or tagged but not released
  1. newest stable Electron of the pinned major > pin?
  2. branch engine/electron-<ver>: electron pin + lockfile, app patch version, changelog line
     PR "chore(engine): bump electron to <ver>" [label engine]; older engine PRs are closed
  3. approve the PR's own CI run and wait (failed jobs retried once)
  4. squash-merge, tag vX.Y.Z on the merge commit
  5. dispatch release.yml (from main, with the tag as input) and wait
  6. the release must be published and carry latest.yml + latest-mac.yml
  any step red → issue "Engine pipeline failed" (one issue, closed by the next success)
```

Why CI is the PR's own run: a PR opened with `GITHUB_TOKEN` has its workflows parked "awaiting
approval", and checks from a run dispatched on the same commit do not count for the required
status checks (the PR shows "Expected — Waiting for status to be reported"). The job approves the
parked runs through the API and waits for them.

Why one job that dispatches and waits: a branch, a merge or a tag made with `GITHUB_TOKEN` does
not start other workflows. The first version chained three workflows on events (PR → auto-merge →
push → tag → release); the merges happened, the release workflow never started, and nothing said
so. `workflow_dispatch` is the one event `GITHUB_TOKEN` can raise, and waiting for the run keeps
success and failure in one place. No personal access token to create, scope or renew.

A scheduled run does not retry a bump whose CI failed until `main` moves or a newer Electron
ships; `gh workflow run engine-watch.yml` always retries.

### Electron majors

The pipeline follows the **pinned major**: 44.x fixes keep shipping while 45 exists. A newer major
opens one issue, "Electron N is available (major upgrade)", and waits for someone to read
[the breaking changes](https://www.electronjs.org/docs/latest/breaking-changes). Then:

```bash
gh workflow run engine-watch.yml -f allow_major=true   # same pipeline: CI, merge, tag, release
```

Electron supports its three newest majors; when the pinned one falls out, the issue title says so.

### Required repo settings (owner checklist)

1. **Branch protection on `main`**: require the status checks **`quality`**, **`e2e (macos-15)`**,
   **`e2e (windows-2022)`**, **`build (mac-arm64)`**, **`build (mac-x64)`**, **`build (win-x64)`**
   (names as reported by ci.yml; they change when a runner label changes). Do not include
   administrators, so the owner can still push to `main`. Without required checks nothing stops
   a red PR from merging: that is how untested engine bumps reached `main`.
2. **Settings ▸ General ▸ Pull Requests**: **Allow squash merging** and **Allow auto-merge**
   (Renovate uses it).
3. **Settings ▸ Actions ▸ General**: "Allow GitHub Actions to create and approve pull requests" ON.
4. **Labels**: `engine` and `security` are created on the fly by the workflows if missing.
5. **Code scanning**: Settings ▸ Code security ▸ Code scanning ▸ leave **Default setup OFF**
   (codeql.yml is the advanced setup; both at once errors).
6. **Renovate**: install the Renovate GitHub App on the repo. Do not add `dependabot.yml`.

Workflow permissions used: `contents: write`, `pull-requests: write`, `issues: write`,
`actions: write` (engine-watch), `contents: write` (release), `issues: write` (audit),
`security-events: write` (codeql).

### Simulate an engine bump

```bash
node scripts/engine-check.mjs                   # current/target/latest/chromium/node/update/…
node scripts/engine-check.mjs --major           # what allow_major would target
node scripts/bump-version.mjs patch --dry-run   # prints next version, writes nothing

# The full path, for real: branch, PR, CI, merge, tag, release.
gh workflow run engine-watch.yml -f force_version=<a published x.y.z>
```

## Testing auto-update (v0.1.0 → v0.1.1)

electron-updater reads `latest*.yml` from the **latest published** GitHub Release of
`JoSanson/velair` (`publish.provider: github` in `electron-builder.yml`).

1. Release **v0.1.0** (tag + release.yml, or `gh workflow run release.yml -f tag=v0.1.0`).
2. Install v0.1.0 from the release assets on a test machine and launch it once. The log
   (`~/Library/Logs/Velair/main.log` on macOS, `%APPDATA%\Velair\logs` on Windows) should show `Checking for update` with no update found.
3. Bump and release **v0.1.1**:

   ```bash
   node scripts/bump-version.mjs patch
   git commit -am "chore(release): v0.1.1" && git tag -a v0.1.1 -m "Velair v0.1.1" && git push origin main v0.1.1
   ```

4. Relaunch v0.1.0 (or wait for the 6 h check): it downloads v0.1.1 silently, shows the release
   notes UI, and installs on quit. Verify `Velair ▸ About` reads 0.1.1 after restart.
5. On macOS, auto-update **requires a signed app** (Squirrel.Mac refuses unsigned updates).
   Unsigned test builds can verify the *check* and *download* steps only; the install step
   needs the `CSC_*` secrets. Windows NSIS updates unsigned.

### Local proof without GitHub

`node apps/desktop/scripts/prove-update.mjs` packages the current tree twice (as v0.1.0 and v0.1.1),
serves the v0.1.1 directory (`latest*.yml` + installer) from a local HTTP server as a *generic*
electron-updater feed, launches the v0.1.0 app with `VELAIR_UPDATE_URL` pointing at it, and records
the updater state machine (`checking → available → downloading → downloaded`) into
`UPDATE-PROOF.md`. Add `--install` to call `quitAndInstall()` at the end (works on Windows;
macOS needs a signed build). `--skip-build` reuses `apps/desktop/release/update-proof/{a,b}`.

Pre-releases: tag `v0.2.0-beta.1` publishes a release whose `latest*.yml` is picked up by
clients with `allowPrerelease` only.

## `pnpm ci:local`

```bash
pnpm ci:local   # lint → typecheck → format:check → coverage → build → e2e → perf
```

Runs exactly the gates CI enforces, on the current OS (one electron-builder target). Velair ships
for macOS and Windows only (D038).
