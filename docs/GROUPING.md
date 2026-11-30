# Smart folder grouping

A 40 GB game is thousands of files. A `node_modules` folder is 60,000 files. The map is
much more useful when those become **one element** with a name, a size and a single
selection target.

Disk Manager detects groups after every scan, and can re-detect them instantly when you
mark a custom folder.

## Game libraries

A directory is a game when it is a **direct child** of one of these library paths and is
at least 100 MB:

| Launcher | Library path (suffix, case-insensitive) |
| --- | --- |
| Steam | `\steamapps\common` |
| Epic Games | `\Epic Games` |
| GOG | `\GOG Games`, `\GOG Galaxy\Games` |
| EA / Origin | `\EA Games`, `\Origin Games` |
| Ubisoft | `\Ubisoft\Ubisoft Game Launcher\games` |
| Xbox | `\XboxGames` |
| Battle.net | `\Battle.net` |
| Riot | `\Riot Games` |
| Amazon Games | `\Amazon Games` |
| itch.io | `\itch\apps` |

Examples:

```
D:\SteamLibrary\steamapps\common\Cyberpunk 2077        → Steam
C:\Program Files\Epic Games\Alan Wake 2                → Epic
C:\Program Files (x86)\GOG Galaxy\Games\Disco Elysium  → GOG
C:\XboxGames\Forza Horizon 5                           → Xbox
```

For Steam, DiskManager also reads `steamapps\appmanifest_*.acf` and uses the manifest's
`name` when it matches the folder's `installdir`. That is why the UI shows
`R.E.P.O.`, `Half-Life 2: Episode Two` or `HELLDIVERS™ 2` instead of the raw folder
names. Missing or malformed manifests fall back to the folder name.

Files inside a game are categorized **Games** (orange) regardless of extension, so the
game reads as one block on the map and in the category strip.

## Development projects

A directory is a project when it is at least 200 MB and contains a recognizable layout:

| Marker | Rule |
| --- | --- |
| Rust | `Cargo.toml` + `target` or `.git` |
| Node | `package.json` + `node_modules` or `.git` |
| Unreal | `ProjectSettings` + `Content` |
| Unity | `Assets` + `ProjectSettings` + `Library` |
| Gradle | `build.gradle` or `build.gradle.kts` + `.gradle` |
| Maven | `pom.xml` + `target` |
| Python | `pyproject.toml` or `requirements.txt` + `venv`/`.venv` |
| Go | `go.mod` + `vendor` or `.git` |
| Repository | `.git` directory (size threshold still applies) |

Projects are labeled **Development** and are excluded from game detection. Their internal
files keep their real categories (a project video stays Video).

Projects under `C:\Windows`, `AppData`, `ProgramData`, `node_modules`, `.git` or `target`
are ignored to avoid noise.

## User group rules

`groups.toml` in `%APPDATA%\DiskManager\rules` lets you group any folder without
recompiling. Each rule matches a directory path (glob, case-insensitive, forward slashes)
and turns that directory into one group:

```toml
[[group]]
pattern = "D:/Games/MyModpack"
kind = "custom"
category = "games"
priority = 10
```

User rules are evaluated after exact custom groups and before launcher/project heuristics.
Later rules can be added for portable libraries, mod packs or unusual launchers. Invalid
patterns are ignored and reported in Settings.

## Custom groups

Any folder can be marked as a group:

1. Open **Folders** → **Mark a folder as a group**, or select a directory on the **Map**
   and use the details panel.
2. The absolute path is stored in `settings.json` under `customGroups`.
3. The tree is re-grouped immediately; no rescan is needed.

Custom groups have the highest priority. If you mark `D:\Games\MyModpack\mods`, that folder
becomes the group even if it lives inside a Steam game; the parent game is not also
grouped (overlaps are collapsed).

Remove a custom group in **Settings → Custom groups**.

## Nesting and overlap

Candidates are sorted by priority (custom → library → project), depth and path length.
A candidate that is an ancestor **or** descendant of an already accepted group is
discarded. The result is a flat set of non-overlapping groups.

Example:

```
D:\SteamLibrary\steamapps\common\Game        (accepted)
D:\SteamLibrary\steamapps\common\Game\Mods   (custom, accepted instead)
```

Only `Mods` is a group; the game is not duplicated.

## How grouping changes the map

- **Collapse groups** on: the group root is painted as one tile with the group's category
  color, name and total size. Its contents are not sent to the frontend.
- **Collapse groups** off: the group is expanded; its files appear normally, still
  colored Games/Development.
- The **Folders** view always lists groups, independent of the map toggle.
- Selecting a group selects the whole folder for deletion and accounting.

## Adding a new launcher rule

Edit `crates/disk-core/src/groups.rs`:

```rust
const RULES: &[(&str, GroupKind)] = &[
    ("\\steamapps\\common", GroupKind::Steam),
    // add: ("\\my launcher\\games", GroupKind::Custom) or a new GroupKind
];
```

Also add the path suffix to `category::is_game_library_path` so files inside the library
are colored Games. Add a test with a synthetic tree (see `groups::tests`).

## Limits

- Only direct children of a library are grouped; nested mod folders are not separate
  games unless marked custom.
- Empty or tiny games (< 100 MB) are not grouped.
- A folder named `Epic Games` on an unrelated drive will match; this is intentional
  (portable libraries) but can be avoided by not scanning that folder.
- Groups are identified by absolute path, so moving a game invalidates its custom entry
  until you re-add it.
