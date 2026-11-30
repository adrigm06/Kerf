# Kerf — Frontend

Premium, browser-runnable demo of the Kerf UI. Vanilla TypeScript + Vite, Canvas
treemap, plain CSS, and a typed API boundary that can switch to real Tauri commands.

## Run

```powershell
npm install
npm run dev
```

Open <http://localhost:1420>.

```powershell
npm run build   # tsc --noEmit && vite build
npm run preview
```

The app runs with **no network requests**: fonts are bundled from
`@fontsource-variable/inter`, previews are inline SVG/CSS art, and all icons are local SVG.

## Demo routes

| URL | What you get |
| --- | --- |
| `/?demo=1` | Seeded snapshot, Overview |
| `/?demo=1&view=overview` | Overview / largest files / category strip |
| `/?demo=1&view=files` | Searchable 500-cap file table |
| `/?demo=1&view=folders` | Smart-group cards |
| `/?demo=1&view=map` | Interactive Canvas treemap |
| `/?demo=1&view=settings` | Scan settings, custom groups, safety notes |
| `/` | Empty welcome state with drive cards and a working simulated scan |

Clicking **Scan** (or a drive card) runs a simulated 4-second scan and fills the app with the
demo snapshot. The status overlay polls at 250 ms, as the real integration will.

## What works

- Overview hero, disk usage card, proportional category strip, legend filtering, largest-file
  rows, hover row actions, selection details/preview panel, smart-group preview, and a
  **Choose folder** action beside **Scan again**.
- Global selection bar with live item count and freed bytes. Folder selections cover their
  descendants; the scan root is protected.
- Files: debounced search (250 ms), category filter, sort by size/name/modified, Ctrl/Cmd and
  Shift multi-select, keyboard row activation, empty results state.
- Folders: All/Games/Projects/Custom filters and counts, summary stats, group cards, open-map,
  select, reveal, mark/remove custom group.
- Cleanup: risk summary cards, risk filters, suggestion rows, select-low-risk, reveal/map
  actions, and the shared deletion modal.
- Apps: registry-backed installed apps with scan-matched sizes, search, publisher/version/
  install date, open-folder and a confirmation modal showing the exact uninstall command.
- Disk health: real NVMe/SATA SMART card in the Overview rail (status, life, temperature,
  hours, media errors) and a modal with the full attribute table.
- Language: Spanish by default with an English switch in Settings; the shell and the current
  view re-render immediately and the choice persists in the settings file.
- Map: HiDPI Canvas treemap, squarified deterministic layout, containers/labels, hover
  tooltips, click/Ctrl-click selection, double-click zoom, breadcrumbs, up/back, group
  collapse toggle, category dimming, details rail, keyboard traversal, SVG export, hidden
  bytes footer.
- Settings: worker slider + Auto, gentle scan, collapse-groups default, size-on-disk and
  hard-link switches, custom group list, local-only privacy and safety cards, **Rules card**
  with path, counts, validation errors, open-folder and reload actions, dry-run switch,
  protected-path list and actions-log button.
- Delete modal: Recycle Bin / permanent mode cards; permanent requires typing `DELETE`;
  dry-run banner and simulated totals.
- Scanning overlay, cancel, welcome drives, no-scan states, toast errors, delete confirmation
  modal, real focus handling and keyboard shortcuts (`Esc`, `F5`, `Del`, `Ctrl/Cmd+F`,
  map `Backspace`/`Alt+Up`/arrows/Enter/Space/`Ctrl+A`, `Ctrl+C`).
- Deep links via `?view=…`; browser back/forward.

## Mocked vs. wired

`src/api.ts` exports one typed function per command in `docs/API.md`. When
`window.__TAURI_INTERNALS__` is present it dynamically imports `@tauri-apps/api/core` and
invokes the real commands; otherwise it delegates to `src/mock.ts`. The Tauri import is lazy,
so the browser demo never pulls a failing runtime dependency.

Mocked in `src/mock.ts`:

- Coherent 233 GB tree with 170+ files and the reference file names.
- Aggregates, category stats, largest files, smart groups, node lookup.
- Deterministic nested squarified treemap with containers/labels/hidden counts.
- Simulated scan status/progress/cancel.
- Deletion that removes nodes, updates ancestors/categories/groups/free space, and returns
  `DeleteResult`.
- Settings persistence in `localStorage`; custom group add/remove.
- SVG map export.

## Integration status

The Tauri backend is wired and verified end-to-end (release build, UI scan, custom
group add/remove, selection, Recycle Bin deletion). See `docs/VERIFICATION.md` and
`docs/verification/e2e-release.txt`.

- `get_treemap` initial focus `0` is correct: the Rust scan root is always node `0`.
- The backend auto-saves a bincode+zstd snapshot after every scan and restores it on
  startup; the UI needs no extra command.
- `reveal_item` / `open_item` are implemented in Rust with Explorer; demo mode shows a
  "Demo mode" toast.
- Native image previews via `convertFileSrc` are scaffolded (`assetUrl`) but the UI uses
  deterministic SVG/CSS artwork; real decoded thumbnails are a future enhancement.
- Demo custom groups and game groups can live outside the scanned tree so the requested
  72 GB / 86 GB group sizes remain visible; the production tree places groups inside the
  scanned root.

## Visual/data deviations (documented)

- The reference headline is 233 GB while the reference category values sum to ~268 GB. The
  mock normalizes the category values proportionally so the treemap and hero are internally
  consistent: Video 98.3, Images 43.6, Development 28.4, App data 22.7, AI models 14.1,
  Applications 13.5, Other 5.5, Archives 3.6, Documents 3.3 GB.
- The C: drive in the demo is 603 GB total / 370 GB free / 233 GB used so the “370 GB free”
  pill, disk card and 233 GB scan agree. Other demo drives use the requested capacities.
- Hero subtitle uses 233 GB (not 261 GB) for the same consistency reason.
- Screenshots in `docs/screenshots/`: demo snapshots (`demo-overview.png`,
  `demo-files.png`, `demo-folders.png`, `demo-map.png`, `demo-settings.png`) at a
  1440×900 CSS viewport, plus real release-app captures (`welcome.png`, `overview.png`,
  `files-selection.png`, `delete-confirm.png`, `after-delete.png`, `folders.png`,
  `map.png`, `disk-health.png`, `settings.png`, `snapshot-overview.png`). Spanish captures (`es-overview.png`,
  `es-files.png`, `es-folders.png`, `es-map.png`, `es-cleanup.png`, `es-apps.png`,
  `disk-health-es.png`, `es-settings.png`, `delete-confirm-es.png`) document the localized
  UI. Chrome/WebView2
  reported a 1.33× device pixel ratio, so the PNG pixel dimensions are larger; the CSS
  layout is 1440×900.

## Component / file map

```
index.html
src/
  main.ts                 shell, routing, actions, scan/poll, selection, modals, shortcuts
  api.ts                  typed Tauri/mock boundary for every API command
  mock.ts                 demo tree, aggregates, layouts, simulated scan/delete/settings
  types.ts                frozen API contract types
  state.ts                app state + helpers
  i18n.ts                 English source keys + Spanish dictionary + locale helpers
  store.ts                selection store (root protection, folder/descendant dedupe)
  format.ts               bytes/counts/time/path formatting
  catalog.ts              category colors/labels, group kinds
  icons.ts                inline Lucide-style icons + logo marks
  components/
    art.ts                deterministic inline SVG photo/generic previews
    badges.ts             category/group badges
    details.ts            selected-item and empty details panels
  ui/
    modal.ts              accessible delete confirmation
    toast.ts              stacked notifications
    tooltip.ts            positioned DOM tooltip
  views/
    welcome.ts            welcome + drives + no-scan states
    overview.ts           hero, category strip, legend, largest files, smart preview
    files.ts              toolbar, table, results/empty/skeleton
    folders.ts            smart group filters, stats, cards
    map.ts                MapView: Canvas renderer, navigation, rail, export
    apps.ts               installed-apps list, search, uninstall confirmation
    settings.ts           settings forms/cards
  styles/
    tokens.css            tokens, reset, shell, buttons, tooltips, toasts, modal, scan
    overview.css          hero + category strip + largest rows + details
    files.css             table, toolbar, skeletons
    folders.css           smart group cards
    map.css               toolbar, canvas chrome, details rail
    settings.css          settings and info cards
    states.css            welcome, drives, no-scan states
```

## Keyboard

| Key | Action |
| --- | --- |
| `Esc` | Clear selection / close dialog / leave settings |
| `F5` | Rescan |
| `Del` | Move current selection to Recycle Bin |
| `Ctrl/Cmd+F` | Focus Files search |
| `Ctrl/Cmd+A` | Select up to 100 visible map tiles |
| `Ctrl/Cmd+C` | Copy the last selected path |
| Map arrows | Move focused tile |
| Map `Space` | Toggle selection |
| Map `Enter` | Open folder |
| Map `Backspace` / `Alt+Up` | Up one level |

## Build

Verified with Node 24 / npm 11:

```
> kerf@0.1.0 build
> tsc --noEmit && vite build

vite v6.4.6 building for production...
✓ 33 modules transformed.
dist/index.html                    0.95 kB │ gzip:  0.48 kB
dist/assets/index-*.css           67.52 kB │ gzip: 12.78 kB
dist/assets/index-*.js           141.95 kB │ gzip: 40.95 kB
✓ built in 472ms
```
