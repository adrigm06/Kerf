# Kerf v2 — implementation plan

Status: planned · started 2026-11-30 · every phase ends with a local commit

This plan covers the features worth porting from DiskMap plus the user-requested permanent
delete. It is intentionally incremental: each phase is independently testable, documented
and committed. No phase may leave the app in a broken state.

## Guiding decisions

- **Do not switch UI stacks.** Keep Tauri/HTML/Canvas; DiskMap's egui is a different product.
- **Do not rewrite the arena.** It is tested and fast enough; allocated sizes fit the
  current `size` field by choosing a measurement mode at scan time.
- **Recycle Bin remains the default.** Permanent delete is opt-in, typed-confirmation only.
- **Rules are optional.** Built-in behavior stays; TOML only overrides/adds.
- **Every feature has tests and a verification note.**

## Phase 1 — User rules & configuration

**Status:** complete (2026-11-30)

**Goal:** make categories, group rules, protected paths and cleanup rules editable without
recompiling.

Deliverables:

- `kerf-core::rules` with `Rules { categories, groups, protected, cleanup }`.
- Embedded default TOML files copied to `%APPDATA%\Kerf\rules\` on first run.
- Category overrides: extension map and path globs layered over the built-in classifier.
- Group rules: glob-matched directories become groups with a kind/category/priority.
- Protected paths list used by the action layer (Phase 3).
- Cleanup rules consumed by Phase 4.
- Settings UI: rules folder path, "Open rules folder", "Reload rules" (applies on next
  scan), and validation feedback.
- CLI: `--rules <dir>` override for testing.

Acceptance:

- Embedded defaults parse.
- User extension/path overrides change classification in a synthetic scan.
- A user group rule creates one group; nested/overlapping rules collapse deterministically.
- Protected paths are normalized and case-insensitive.
- Existing 39 core tests still pass; new rules tests pass.

Commit: `feat(core): add user-editable TOML rules`.

## Phase 2 — Real disk usage

**Status:** complete (2026-11-30)

**Goal:** measure allocated bytes, deduplicate hard links and treat cloud placeholders as
zero local bytes.

Deliverables:

- `ScanOptions` gains `measure: SizeMeasure::{Logical, Allocated}`, `dedupe_hardlinks`
  (default true), `compressed_threshold` (default 1 MiB).
- Win32 layer: cluster size, `GetCompressedFileSizeW`, file identity via
  `GetFileInformationByHandle`.
- Allocated mode: cluster rounding for small files; compressed size above threshold.
- Hard-link dedup for files ≥ 8 MiB; duplicate bytes count once.
- Cloud placeholders (`OFFLINE`/`RECALL_ON_DATA_ACCESS`) count as 0.
- Settings UI: "Size on disk (allocated)" switch and "Deduplicate hard links" switch,
  with a note that a rescan is required.
- CLI flags `--allocated` / `--no-dedupe`.
- Snapshot stores the measured sizes; the UI labels the mode.

Acceptance:

- Unit tests for rounding, compressed size (when available), hard-link dedup and cloud
  flags.
- A fixture with a 1-byte file reports 4096 allocated bytes in allocated mode.
- A hard-linked pair counts once.
- Logical mode remains byte-for-byte compatible with v1.1.

Commit: `feat(core): measure allocated size and deduplicate hard links`.

## Phase 3 — Safe actions, permanent delete, dry-run and log

**Status:** complete (2026-11-30)

**Goal:** make destructive actions explicit, auditable and recoverable by default.

Deliverables:

- `kerf-core::actions`:
  - `ProtectedPaths` (volume roots, system-critical names, user rules, scan root).
  - `DeleteMode::{Trash, Permanent}`.
  - `delete_paths(targets, mode, dry_run, protected)` with per-item results.
  - Permanent delete: clear read-only, never follow reparse points, report the exact
    blocking subpath, treat already-missing as success.
  - Append-only actions log in `%LOCALAPPDATA%\Kerf\actions.log`.
- Backend:
  - `delete_items(ids, mode, dry_run)`; protected checks before any filesystem call.
  - Settings: `dryRun`, `protectedPaths`.
  - `open_actions_log`, `add_protected_path`, `remove_protected_path` commands.
- UI:
  - Delete modal gets a mode selector: Recycle Bin (default) / Permanent.
  - Permanent requires typing `DELETE`; the confirm button stays disabled until exact.
  - Warning copy explains irreversibility and protected paths.
  - Settings card: dry-run switch, protected-path list, open actions log.
  - Selection bar and row delete open the same modal.
- Tests: protected paths, dry-run, permanent file/dir delete, read-only, junction safety,
  blocking path, already-gone.

Acceptance:

- Recycle Bin E2E still passes unchanged.
- Permanent delete of a fixture file works only after typing `DELETE`; cancel leaves it.
- A protected path is refused even in dry-run.
- Dry-run reports simulated bytes and touches nothing.
- Actions log receives one line per attempt.

Commit: `feat: add protected paths, dry-run and permanent delete`.

## Phase 4 — Cleanup suggestions

**Status:** complete (2026-11-30)

**Goal:** complete the reference "Limpieza" tab with conservative, reviewable suggestions.

Deliverables:

- `kerf-core::cleanup` driven by rules:
  - user/Windows temp, Windows Update cache, D3D/NVIDIA/AMD shader caches, Chrome/Edge
    caches, old installers in Downloads, stale `node_modules`, `target`, virtualenvs.
- `CleanupSuggestion { node, name, description, risk, requires_admin, bytes, path,
  category, modified }`.
- Backend `get_cleanup`; no auto-selection.
- UI Cleanup tab: summary (reclaimable, low-risk bytes, count), risk filters, rows with
  risk/admin badges, select buttons, selection bar.
- Deleting a suggestion uses the Phase 3 modal (Trash default, permanent opt-in).
- Tests for rule matching, age thresholds, installers, risk levels.

Acceptance:

- A fixture with an old `node_modules` and an old installer produces suggestions.
- Risk filters and counts are correct.
- Selecting a suggestion updates the live freed-space total.
- No suggestion is selected automatically.
- Real project scan shows `node_modules`/`target` suggestions.

Commit: `feat: add cleanup suggestions view`.

## Phase 5 — Apps tab

**Status:** complete (2026-11-30)

**Goal:** show installed applications and their real footprint.

Deliverables:

- `kerf-core::apps` reads the three Windows Uninstall registry keys (HKLM 64/32, HKCU).
- Fields: name, version, publisher, install location, uninstall string, install date,
  estimated size, matched tree node/real size, category.
- Backend `get_apps`, `uninstall_app(name, version)` with explicit confirmation.
- UI Apps tab: search, sort by size, cards/rows, publisher/version/date, "Open folder" and
  "Uninstall" actions.
- Uninstall is only allowed for a registry-provided command, shown in the confirmation.
- Tests: install-date formatting, registry read returns entries, command validation.

Acceptance:

- At least a few real apps are listed on the development machine.
- Sizes use the scanned tree when the install location is inside the scan.
- Uninstall requires confirmation and runs the exact registry command.
- Missing registry/permissions do not crash.

Commit: `feat: add installed apps view`.

## Phase 6 — Spanish/English UI

**Status:** complete (2026-11-30)

**Goal:** make the UI usable in Spanish without duplicating views.

Deliverables:

- `src/i18n.ts` with English source keys, a Spanish dictionary and `t(key, params)`.
- Spanish is the default for new installs; Settings has a language switch persisted in
  settings.
- All view copy, buttons, tooltips, empty states, modal warnings and toasts go through
  `t()`; Spanish text lives in the dictionary.
- Numbers/dates use the active locale where practical.
- Docs remain English; no duplicated view trees for the two languages.

Acceptance:

- Switching language re-renders all views without reload.
- No missing-key fallback visible in either language.
- Existing E2E works in English and verifies the Spanish switch without reload.
- Screenshots refreshed for both languages (Overview, Files, Folders, Map, Cleanup, Apps,
  Settings and the Spanish delete confirmation).

Commit: `feat(ui): add Spanish and English localization`.

## Phase 7 — Verification & release

**Status:** complete (2026-11-30)

- Run `cargo fmt`, `clippy --workspace --all-targets`, `cargo test --workspace`,
  `npm run build`.
- Run `scripts/smoke.ps1`, `scripts/e2e.ps1 -Release`, plus new E2E checks for permanent
  delete (typed confirmation), cleanup selection, apps read-only.
- Refresh `docs/VERIFICATION.md`, screenshots, release size and README.
- Build `release\Kerf.exe` (or `Kerf-new.exe` if locked).
- Commit: `docs: verify v2 release` (or split docs/verification).

## Phase 8 — Disk health (post-v2)

**Status:** complete (2026-11-30)

- `kerf-core::disk_health` parses NVMe SMART/Health logs and ATA SMART attributes.
- `disk_health_win` maps a scan root to its physical disk and reads identity, NVMe health
  and ATA SMART; `SMART_RCV_DRIVE_DATA_EX` avoids elevation on Windows 10 2004+.
- `get_disk_health` feeds a real status card in the Overview rail and a SMART attribute
  modal with Spanish/English copy.
- Unknown/denied/Storage Spaces devices are reported as `unknown`, never as `good`.
- Commit: `feat: add real disk health and SMART details`.

## Commit log expected

```
docs: add v2 plan and agent rules
feat(core): add user-editable TOML rules
feat(core): measure allocated size and deduplicate hard links
feat: add protected paths, dry-run and permanent delete
feat: add cleanup suggestions view
feat: add installed apps view
feat: add Spanish and English interface
docs: verify v2 release
```

## Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Permanent delete data loss | Typed `DELETE`, protected paths, dry-run, exact blocking path, tests |
| Hard-link/allocated miscount | Conservative threshold, tests, logical default remains |
| Rules break built-in behavior | Layer overrides on top of defaults; tests for both |
| Cleanup unsafe suggestions | Conservative rules, risk levels, no auto-select, Recycle Bin default |
| Registry uninstall command injection | Only execute strings read from the Uninstall key after showing them; explicit confirm |
| Localization misses strings | English-source-key dictionary + E2E language switch + grep check for hardcoded UI copy |
| Feature creep | One phase/commit at a time; no phase starts until the previous one is green |

## Non-goals (v2)

- MFT/USN scanner, duplicate finder, scheduled scans, multi-drive compare, installer bundle.
- Replacing Tauri or the arena.

## Post-v2: update notice (2026-12-01)

Kerf stays a portable executable, so it announces releases instead of installing them.

- `kerf_core::update` compares stable `MAJOR.MINOR.PATCH` tags; prerelease and unparsable
  tags never trigger a notice.
- One anonymous request to the GitHub releases endpoint, at most once per day, switchable
  off in Settings.
- The dialog links to the release page. The URL is a constant, never read from the response.
- No installer, no silent download and no file replacement: updating stays a manual step.

