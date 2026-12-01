# AGENTS.md — Kerf

## What this project is

Kerf is a local-first Windows disk-space explorer built with **Rust + Tauri 2 +
vanilla TypeScript/Canvas**. It scans a drive or folder, classifies bytes into colored
categories, draws a recursive treemap, detects games/projects as smart groups, and lets the
user multi-select files with a live "space to free" total before moving them to the Recycle
Bin.

Key paths:

```
crates/kerf-core/     scanner, arena, categories, groups, treemap, snapshots, rules
crates/kerf-cli/      headless report / SVG / snapshot tool
src-tauri/            Tauri commands, state, settings, actions
src/                  TypeScript UI (Overview, Files, Folders, Map, Cleanup, Apps, Settings)
docs/                 PLAN, PLAN-V2, ARCHITECTURE, GROUPING, API, COMPARISON, VERIFICATION
scripts/              build, smoke, e2e, window capture
release/              portable build (ignored by git)
```

Read `docs/PLAN-V2.md` before starting work on v2. It is the source of truth for scope and
commit order.

## Commands

```powershell
# tests / static checks
cargo test --workspace
cargo fmt --all -- --check
cargo clippy --workspace --all-targets

# frontend
npm run build
npm run dev            # browser demo at http://localhost:1420/?demo=1

# release
.\scripts\build.ps1 -SkipInstall

# verification
.\scripts\smoke.ps1
.\scripts\e2e.ps1 -Release
```

The release executable is `target\release\kerf.exe`, copied to
`release\Kerf.exe` (or `Kerf-new.exe` when the old exe is locked by a running
instance).

## Non-negotiable rules

1. **Commit every completed feature, fix or improvement locally.**
   - One logical change per commit; do not mix unrelated refactors with features.
   - Use Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`, `refactor:`).
   - **Never push** unless the user explicitly asks.
   - Do not add `Co-Authored-By` or any AI attribution.
   - Before each commit: `cargo fmt`, `cargo clippy --workspace --all-targets`,
     `cargo test --workspace`, and `npm run build` when the UI changed.
2. **Safety before convenience.**
   - The scan root and volume roots are always protected.
   - Recycle Bin is the default deletion mode.
   - Permanent deletion requires an explicit mode selection, a typed confirmation phrase
     (`DELETE`), and the protected-path check. Never make it the default.
   - Reparse points/junctions are never followed by scans or recursive permanent deletes.
   - A failed delete reports the exact blocking path; partial batches keep per-item results.
3. **Keep the core UI-free.** `kerf-core` has no Tauri/egui/web dependencies. Win32 calls
   live in small `#[cfg(windows)]` modules with tests.
4. **Performance matters.** Scans must stay parallel and below-normal priority. Do not add
   per-file metadata syscalls on the hot path; use the Win32 find data. UI payloads stay
   bounded (12k treemap tiles).
5. **No network, telemetry or background services.** Everything is local. The single
   documented exception is the optional update check: one anonymous HTTPS request to the
   GitHub releases endpoint, at most once a day, off-switchable in Settings, never about the
   user's files. Do not add other outbound calls.
6. **Update documentation with behavior changes**: `docs/ARCHITECTURE.md`,
   `docs/VERIFICATION.md`, `README.md`, and the relevant plan. Add or refresh screenshots
   when the UI changes.
7. **Tests are part of the feature.** New parser/rule/action code needs unit tests; scan
   and action changes need synthetic-tree tests in `tempfile`.
8. **Language:** code, comments, docs and commit messages in English; the UI supports
   Spanish and English (Spanish first for the user). Do not put regional slang in UI copy.
9. **Do not rewrite the arena** or replace Tauri/egui without an explicit decision. The
   current architecture is tested; prefer incremental features.
10. **Keep the user's data safe.** Never write to the scanned volume outside an explicit
    user action; never delete the scan root; never auto-select cleanup suggestions.

## Current state

- v1.1: fast Win32 enumeration, Steam ACF names, snapshots/auto-restore, Choose folder,
  Recycle Bin cleanup.
- v2 complete: user rules, allocated size/hardlinks, protected paths/dry-run/log/permanent
  delete, Cleanup tab, Apps tab, Spanish/English UI, optional AI assistant, real disk health,
  update notification. 119 core + 54 backend tests.

## Useful conventions

- `NodeId` is a `u32`; the scan root is always `0`.
- Tauri command arguments are camelCase; DTOs are camelCase; category strings are lowercase.
- Snapshots live in `%LOCALAPPDATA%\Kerf\snapshots`; settings in
  `%APPDATA%\Kerf\settings.json`; rules will live in `%APPDATA%\Kerf\rules`.
- The frontend runs in demo mode when `window.__TAURI_INTERNALS__` is absent.
- E2E uses WebView2 remote debugging and a separate `WEBVIEW2_USER_DATA_FOLDER` so it can
  run while another instance is open.
