---
name: dsh-merge-upstream
description: Use when merging a new upstream DeepSeek Harness release (dsh-v* tag) into the ictrektech/v-harness VOS fork, covering fork-owned plugin version alignment and API adaptation, VOS feature preservation, third-party plugin policy, and post-merge verification.
---

# Merging an upstream DSH release into the VOS fork

The fork keeps VOS-only features (gateway, tenant jail, fork-owned plugin packages, preinstalled plugins) on top of upstream DeepSeek Harness. Every merge is a fork-local merge commit on `main` (for example `Merge DeepSeek Harness dsh-v0.3.0-rc.1`) followed by fixup commits. Do not push until the checks below pass unless the user says otherwise.

## 1. Prepare

- Fetch the upstream release tag (for example `dsh-v0.3.0-rc.1`) and read the new upstream version from `git show <tag>:package.json`.
- List the VOS commits since the previous upstream tag (`git log --oneline <previous-upstream-tag>..main`) so each fork feature is accounted for during conflict resolution.
- List the fork-owned plugin files before merging so you know what to check afterwards: `git diff --stat <upstream-tag>..HEAD -- packages gateway/agent-plugins apps/desktop/vos`.
- Keep the user's branch rules: no commits or pushes without instruction, and resolve on `main` or a branch as directed.
- For a large upstream jump, merge in stages on the designated integration branch using checkpoints on upstream `master`'s first-parent chain, and keep `main` untouched. Use real merge commits at each checkpoint so the next merge's merge-base advances. Upstream release tags can land on a release branch and only merge back into `master` near its tip, so an early checkpoint's merge-base with the fork can predate the previous upstream tag; expect duplicate-change conflicts on the first stage and strict ancestor merges afterwards. The `0.4.0-alpha.1` merge used three checkpoint merges: the plugin-manager/client refactor checkpoint, the `AgentFactory.start` refactor checkpoint, and the `0.4.0-alpha.1` release merge.
- At intermediate checkpoints, resolve root and package version conflicts in favor of the fork version even when upstream's intermediate version is lower, then perform one full version alignment at the final checkpoint. Keep `ictrek.app/VERSION` unchanged until release. For a branch-only desktop test build before release, set `ictrek.app/VERSION` to `<new-root-version>.vos.NN` on that branch only (the `.vos.NN` sequence restarts at `.vos.01` after an upstream version change), and remove that test version commit before merging to `main`.

## 2. Merge and preserve fork features

- Merge the upstream tag with a merge commit and resolve conflicts feature by feature instead of accepting either side wholesale.
- Keep fork-owned `.github/workflows/*`; upstream workflow deletions stay deleted, so do not resurrect upstream workflows.
- Preserve the VOS surfaces below; the list comes from the `dsh-v0.3.0-rc.1` merge and its fixups:
  - `gateway/`, `bin/vh-jail`, and the tenant-mask bwrap profile. The mask lives in `dsh-util-bwrap` after the resplit; `sandbox-local` keeps Landlock and Seatbelt.
  - Client features: region picker, form intent (keep the VOS `form` intent alongside upstream `remember` labels), scheduler and OCR cards, v-scheduler voice, inline marks, and ViviHarness/ViviAgent brand copy and locale dictionaries.
  - Fork-owned packages and wiring: `packages/host/vh-capabilities`, `packages/client/ui-knowledge`, `ui-mcphub`, `ui-services`, `ui-tool-cards`, `ui-voffice`, `ui-vos-container`, `packages/skill/skill-image-studio`, `skill-photocraft`, `skill-reimbursement`, `gateway/agent-plugins/openmotion`, `gateway/agent-plugins/vh-agent-plugins`, and the fork's changes inside upstream packages such as `packages/mcp/mcp-client`.
  - Desktop and session compatibility patches: model-catalog types, endpoints and the `./surface` export, desktop-files remotes, `mcp-client` session-expired handling, the skill exclusion file, html anchors, personal templates, and patched `pi-*` pins.
- Follow the upstream client package resplit: imports and `LocaleNamespaceMap` augmentations use the `/client` subpath of `dsh-client-ui-primitives` and its `slots`/`dockkit` entries. Update every fork client package, not only the upstream ones.
- When upstream renames, moves, or removes a symbol or file, port the fork behavior onto the new API instead of keeping the old file; adopt the upstream equivalent when one exists.
- Do not edit `vendor/` directly; follow `vendor/README.md` for vendored updates and re-apply the logged local modifications.
- When upstream removes packages that the fork only carried through version alignment, accept the deletion (including git rename conflicts that leave a stale `package.json` behind). When upstream replaces a fork-pinned dependency patch (for example `pi-ai`), restore the fork's patch file and align `patchedDependencies` and `minimumReleaseAgeExclude` in `pnpm-workspace.yaml` with the pinned version before regenerating `pnpm-lock.yaml`.
- Regenerate derived artifacts after conflict resolution: `pnpm run gen-client-catalog`, `pnpm run gen-config-catalog`, and `tsx scripts/verify-translation-pairing.ts --write <pairs...>` for every conflicted `README.i18n.yaml`.

## 3. Fork-owned plugins (our own code — always check)

Our plugins are the fork-only packages under `packages/` (the list in section 2) plus the fork's edits to upstream packages and the `gateway/agent-plugins/*` bundles. Upstream API changes break them even though their version numbers always match through `workspace:*` peers; version mismatches and compile errors are both our responsibility.

### Version alignment

- The root `package.json` version is the upstream dsh version. Every `packages/*/*/package.json` and `apps/*/package.json` must carry the same version; `node scripts/verify-version-sync.ts .` checks this as the first step of `scripts/pre-merge-check.ts`. Bump every fork package to the new root version; the `0.3.0-rc.1` merge aligned nine packages with a dedicated fixup commit, and `skill-reimbursement` joined afterwards at the new version.
- `gateway/agent-plugins/vh-agent-plugins/package.json` pins the staged fork packages in its `dependencies`. Align those pins with the workspace versions too; `verify-version-sync` does not inspect this file, and it silently kept `0.2.1-rc.2` pins after the `0.3.0-rc.1` merge.
- `gateway/agent-plugins/vh-agent-plugins/cordis.patch.yml` mounts each staged plugin and `scripts/stage-agent-plugins.ts` validates the carrier against the staged plugin list; keep both in sync when adding or removing a fork plugin.
- `ictrek.app/VERSION` must keep the form `<root-version>.vos.NN`. Update it with `ictrek.app/scripts/update_version.sh` when preparing a release, not as part of the merge.
- `gateway/plugins.mjs` stamps staged packages by file count, bytes, and package version; a version change forces the first tenant boot to recopy, which is expected.

### API and behavior changes

- After merging, compile the fork packages first: `pnpm exec tsx scripts/pre-merge-check.ts` runs host contracts and client compilation, and `pnpm run build` catches the rest. Fix imports, moved files, removed exports, changed service methods, and locale augmentations in fork packages until clean.
- Check fork code that touches upstream internals, especially `mcp-client` session-expired handling, `ui-chat` contracts, `session-controller` types and `./surface`, `sandbox`/`bwrap` tenant masks, `agent-loop` extension points, and client primitive slots. When upstream changes one of these, port the fork code to the new API and re-run its tests.
- Check fork package peer and dev dependency lists against upstream package renames or splits; a peer that upstream deleted or renamed breaks the fork package at build or load time even when versions match.
- Check `gateway/agent-plugins/openmotion` and `vh-agent-plugins` patch rows against upstream config schema changes; `verify-cordis-config` and `pre-merge-check` catch some of these, but confirm the mounted rows still resolve.
- Keep `packages/boot/plugin-manager`'s bundled-plugin update fix working: bundle order across updates, reload, and `bundle-in-use` handling must not regress, and its `package-reload` tests must pass.
- Run focused tests for the fork packages touched by the merge, plus any snapshots or expected outputs they own (`pnpm run test:snapshot`, `pnpm run test:expected`); fix fixtures instead of normalizers.

## 4. Third-party plugins

- Third-party plugins are not maintained by this fork: users update them from the plugin manager or market UI, which lists newer versions with their compatibility against the running dsh version (`listVersions`) and updates to the version the user picks. Do not hand-bump `gateway/agent-plugins/registry-plugins.json` on every merge just to track plugin releases. When the user asks to bring preinstalled plugins to their latest versions, query npm for every entry in `registry-plugins.json`, check each candidate's `engines.dsh` or `@deepseek-ai/dsh-*` peers against the new runtime with prereleases included, update the registry plus version mentions in `ictrek.app/src/README.en.md` and `README.zh-CN.md`, and update the matching expectation in `apps/desktop/tests/vos-resources-policy.spec.ts`.
- `registry-plugins.json` is only the image's preinstalled default set for new tenant profiles. Leave it alone unless a pinned plugin is incompatible with the new runtime and blocks startup or the market UI from opening, unless the user explicitly requests a version refresh; `packages/boot/app-boot/src/plugin-compatibility.ts` evaluates `engines.dsh` (or `@deepseek-ai/dsh-*` peers) and preflight denies incompatible rows as `incompatible-version`. In that case bump only the blocking entry or record the incompatibility for the user. The `0.4.0-alpha.1` merge refreshed seven entries (including `dshmarket`, `dsh-mcp-connector`, `dsh-context`, `dsh-image-gen`, `dsh-mnemon`, `@michengai/dsh-skills-manager`, and `@liustack/modsearch`); `dsh-media-desk@2.7.2` was already latest but still declares `engines.dsh` `<0.3.0`, so it remains recorded as awaiting an upstream update.
- Use an exact-version exemption (`dsh plugin allow-version`) only when no compatible release exists and the user explicitly accepts the risk.

## 5. Verify before claiming the merge done

- `node scripts/verify-version-sync.ts .`
- `pnpm install` (refresh the lockfile when upstream dependencies changed), then `pnpm exec tsx scripts/pre-merge-check.ts` (versions, install, upgrade guides, host contracts, client compile).
- `pnpm run build` (or `build:artifacts` then `build:check`) and fix every compile error in fork packages.
- Regenerate derived docs and catalogs invalidated by the merge and run `pnpm run test:docs`; the `0.3.0-rc.1` merge regenerated api-catalog, module-graph, translation hashes, and snapshot expectations.
- Run focused tests for the changed VOS surfaces and fork packages and any snapshots or expected outputs the merge touched; fix fixtures instead of normalizers. A full `pnpm run test` covers both `thread-safe` and `process-bound` projects and takes far longer than the focused set; when running it locally under load, set `DSH_COVERAGE_TEST_TIMEOUT_MS=90000` so slow process and pnpm tests do not fail at Vitest's 5-second default.
- Inspect `git diff <upstream-tag>..HEAD --stat` and confirm every fork feature and fork package change is still present, then update any README that states the DSH runtime version.

## Common failures

- Accepting an upstream deletion removes fork packages or wiring; re-add them on the new upstream location.
- The client subpath resplit breaks every fork client package until imports and locale augmentations are converted.
- The version-sync gate fails on fork packages left at the previous dsh version, while the carrier manifest drift passes the gate silently.
- Upstream API changes compile fine until fork packages are built; a fork package with a stale peer or removed import fails only when the host or client build reaches it.
- An incompatible pinned plugin in `registry-plugins.json` is denied at preflight for new tenants until the user updates it or grants an exemption; if that plugin is the market itself, users cannot reach the update UI.
- Upstream async UI state changes expose test races: wait for the button to leave its busy/disabled state after an optimistic value update, and wait for viewer status (`ready`) rather than only the first derived capability before asserting. Sidebar fallback brand snapshots use `ViviHarness`, not `v-harness`.
