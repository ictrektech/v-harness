# ViviHarness desktop release handoff (evening of 2026-12-22)

English | [中文](2026-12-22-viviharness-desktop-release-handoff.zh.md)

**Read first**: `main` has pushed `v0.3.0-rc.1.vos.05`. Release run `51052206247` (workflow_dispatch on main) built all three desktop packages successfully and is signing/notarizing in `publish-desktop` (hosted macOS runner capacity was limited, so the first failed job was rerun); when complete it attaches GitHub Release `v0.3.0-rc.1.vos.05` and triggers App Store publication.

---

## 1. Fixes landed today (all merged to main)

| # | Symptom | Root cause | Fixed in | Verification |
|---|---|---|---|---|
| 1 | The Standards, Product skills, and API docs settings pages returned 404 (**every package was broken, from the first VOS desktop package**) | The plugin loader resolved bundle entries from the desktop profile's own node_modules; `@deepseek-ai/dsh-desktop-host` (which carries vos-sections/vos-voice) never entered the profile, so both Host plugins never loaded | `v0.3.0-rc.1.vos.05`: applyRelease copies the bundled Host package into the profile scope (`applyRelease` → `stageDesktopHostPackage`) | Reproduced on a real local Host: all three endpoints 404 before the fix, 200 after |
| 2 | Agent skills such as V-Office/V-Lens reported "not connected/currently unreachable" (Windows) | ① Windows has no unix socket, and `vh-capabilities` only bound a file path, always EACCES; ② skills used `existsSync` to probe named pipes, always false; ③ the contract's 0600 permission check always rejected on Windows (files always read 0666) | `v0.3.0-rc.1.vos.05`: capability gateway + contract + pipes; contract validation POSIX-only and skills dial the pipe directly; skill dotfiles included in the package | Verified pipe binding with Wine + Windows Node; contract tests accept win32 and reject linux |
| 3 | Capability forwarding returned 404 (wrong entry prefix per app) | Desktop mapping applied the `/app/<app-id>` rule; most apps actually live at `/api/<app-id>`, and the weknora app id is `com.ictrek.hybrag` | `v0.3.0-rc.1.vos.05`: mapping corrected from device measurements | Unauthenticated probe: 401 = route exists, 404 = wrong prefix |
| 4 | Model list returned 404 | The bridge layer duplicated `/v1` | `v0.3.0-rc.1.vos.05`: bridge-layer fix | Verified 11 models and chat 200 |
| 5 | Slow installer extraction + payload corruption risk | Plugin payload had 18,473 files (16 nested copies of zod = 9,536 files + tests/docs/type declarations) | `v0.3.0-rc.1.vos.05`: auto-trim after staging → 5,261 files (-72%) | Verified the trimmed plugin loads |
| 6 | Skills failed at startup with ERR_MODULE_NOT_FOUND | The packaged skills directory lost `.skill-guard.mjs` / `.capability-socket.mjs` (electron-builder `**/*` filter omits dotfiles) | `v0.3.0-rc.1.vos.05`: copy filter explicitly includes them + `verifyVosInstalledResources` gate | Unit test: validation fails when either is missing |
| 7 | mac x64 packaging failed (LibreOffice smoke conversion timeout/hang) | Native LibreOffice operations occasionally hung on the shared Intel runner (successful builds took only 34–50s for the same stage); raising the engine timeout to 300s was still insufficient, and the smoke client fetch timeouts (120s/240s) were shorter than the engine timeout, surfacing as undici `TimeoutError` | `v0.3.0-rc.1.vos.05`: each Office operation became an independent HTTP request with stage logs; client timeout 330s exceeds the 300s engine timeout; a whole-smoke timeout retries once with a fresh Host | Run `51052206247` mac x64 smoke passed all stages (`smoke-runtime.spec.ts` / `prepared-runtime-smoke.spec.ts` 9 passed) |
| 8 | Installed app failed at startup with ENOENT `dsh\node_modules\@deepseek-ai\dsh-desktop-host not found in ...app.asar` | **Not a missing asar package**: `stageDesktopHostPackage` used `fs.cpSync` to copy the whole Host package from the sealed `app.asar` tree, and Electron 44's ASAR layer does not proxy `cpSync`, always throwing this misleading ENOENT for directories inside asar (`existsSync`/`statSync`/`readdirSync`/`readFileSync` all work; confirmed with an asar fixture on Electron 44.22) | `v0.3.0-rc.1.vos.05`: replaced with recursive `statSync`+`readdirSync`+`readFileSync`/`writeFileSync` asar-compatible copying; asar per-package gate retained | Electron 44 reproduced the old failure and confirmed the new copy succeeds; unit test `project-manager.spec.ts` covers nested directories and overwriting old files |

## 2. Release pipeline status (ViviHarness / vos.05)

- VERSION = `0.3.0-rc.1.vos.05`; `main` includes #1–#8 and the smoke fixes; tag `vos-v-harness-v0.3.0-rc.1.vos.05` points to this release.
- Release run `51052206247` was `vos-release.yml` workflow_dispatch on main: release ✅, mac x64 ✅, mac arm64 ✅, win x64 ✅; `publish-desktop / source` ✅.
- At 21:07 CST on 2026-12-22 the first `publish-desktop / sign (arm64|x64)` was cancelled because no hosted macOS runner was acquired (annotation `The job was not acquired by Runner of type hosted even after multiple attempts`); `POST /actions/runs/51052206247/rerun-failed-jobs` was run to retry, and signing, publishing, and App Store publication are pending.
- A teammate added the paired release flow: `vos-release.yml` only stages the web package artifact; `vos-publish-desktop.yml` verifies the desktop and web packages and attaches both to the GitHub Release; App Store submission happens after desktop publication. Desktop builds now support workflow_call.
- Desktop build artifact upload now contains **only a single installer file** (no longer the 27k-file win-unpacked directory).

## 3. Release steps

```bash
# 1. Desktop packages (including all fixes)
gh workflow run vos-desktop.yml --ref main
# After the win x64 job finishes (~40 minutes), download the exe:
gh run download <run-id> -n v-harness-win-x64-<run号> -D win-x64

# 2. Web package + paired release (web package stages; desktop package optionally backfilled via build_run_id or latest)
gh workflow run vos-release.yml --ref main
# vos-publish-desktop then attaches both to GitHub Release v0.3.0-rc.1.vos.05 and submits to the App Store
```

**Installer verification checklist (once before and once after install)**:

1. `npx @electron/asar list resources/app.asar | grep "dsh-desktop-host/package.json"` must find the file (#8's gate runs during packaging; this is a manual cross-check);
2. `resources/vos/skills/` must contain `.skill-guard.mjs` and `.capability-socket.mjs`;
3. Launch the app → Standards, Product skills, and API docs load;
4. Connect to the VOS host (`https://10.144.144.232:1180`) and have the agent run `voffice me` and `ocr` (V-Lens) to verify the skills.

## 4. Capability mapping (desktop → real VOS platform entry points, all measured/probed)

| Capability | Desktop entry prefix | Notes |
|---|---|---|
| voffice | `/api/com.ictrek.v-office` | Verified by device hotfix |
| image-studio | `/api/com.ictrek.image-studio` | Probe 200 |
| weknora | `/api/com.ictrek.hybrag` | App id is hybrag (confirmed in web gateway code) |
| v-scheduler | `/api/com.ictrek.v-scheduler` | Inferred from the rule, **not verified while signed in** |
| album | `/app/com.ictrek.ai-album/api` | Probe was already correct |
| v-lens | `/app/com.ictrek.v-lens` | Probe was already correct |
| photocraft | `/app/com.ictrek.photocraft/storage` | Confirmed by probe |

Configuration lives in `CAPABILITY_APPS` in `apps/desktop/vos/vivi-vos-capabilities.mjs`. **App prefixes are not uniform; do not apply a single `/app/` or `/api/` rule.** The server-side agent should recheck each entry while signed in.

## 5. Windows technical notes (must-read for successors)

1. **Windows has no unix socket**: capability transport uses named pipes `\\.\pipe\v-harness-<capability>-<first 16 chars of DSH_HOME digest>` on Windows. The rule is implemented in two places and must stay identical:
   - Plugin side: `capabilitySocketPath` in `packages/host/vh-capabilities/src/contract.ts`;
   - Skill side: `skills/.capability-socket.mjs`.
2. **`existsSync` is always false for Windows named pipes**: skills must not use it to check pipe existence; on win32 dial directly (a failed connection reports the real error).
3. **Windows file mode is always 0666**: any "0600/no group permissions" check must add a `platform !== 'win32'` condition.
4. **asar is sealed**: missing files inside can only be fixed by reinstalling, not by hotfix; packaging already has an asar integrity gate (#8). Hotfixes may only touch `resources/vos/` and the profile directory (`~/.dsh/profiles/desktop`), **never app.asar**.
5. The plugin loader resolves bundle entries from **the profile's own node_modules**; the desktop package stages `@deepseek-ai/dsh-desktop-host` (applyRelease) and the capability-transport override package into the profile (`resources/vos/capability-transport` overrides `@deepseek-ai/dsh-host-vh-capabilities` at startup).
6. Environment injection: the main process only needs to set `process.env`, which propagates to the Host child process (`VH_GATEWAY_PORT`, `VH_PHOTOCRAFT_ENDPOINT`, and `VH_SCHEDULER_SOCKET` are injected this way).

## 6. Open items and risks

1. **#8 is confirmed and fixed**: the error text is Electron's fixed wording for an ASAR-layer stat failure inside `cpSync`, not evidence that asar lacks the package; after the fix, a new package is needed to verify startup (`stageDesktopHostPackage` no longer crashes and Host/VOS routes work). The asar per-package gate remains as a packaging safeguard.
2. **Two capability mappings were not verified while signed in**: recheck v-scheduler and weknora (hybrag) after signing in.
3. **Renaming the desktop package to ViviHarness changes the userData path**: `%APPDATA%\v-harness` → `%APPDATA%\ViviHarness`; existing user settings/host lists are not migrated automatically (add migration logic if they must be preserved).
4. **PR #11 (CitrusMail mailbox)**: a teammate's draft PR, conflict-free against main, but real mailbox send/receive is unverified; merging requires repackaging.
5. **Issue 2 (users report "custom plugins do not work")**: plugins depending on capability sockets should recover with #2/#8; if an independent plugin still fails, provide the exact plugin name/error for further investigation.
