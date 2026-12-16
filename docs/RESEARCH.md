# Research Notes — ShortcutForge

Owner: A.R.J.

## Pattern reused

ShortcutForge follows the established FORGE Linux pattern from the earlier Ubuntu apps (SystemForge, MonitorForge, PackageForge, PrivacyForge, BackupForge, NetworkForge): Electron shell, pure `core.js` parsers and validators with no I/O, a separate engine layer for system access, sandboxed renderer with context isolation and no Node integration, narrow validated IPC, hamburger navigation with reduced-motion support, in-app guide mirroring `GUIDE.md`, AppImage and Debian packages only, proprietary A.R.J license, and Pro/sponsor as architecture placeholder only. Structure was reused; content is specific to desktop shortcuts.

## Domain rules applied

- Desktop entries follow the freedesktop Desktop Entry Specification shape: `[Desktop Entry]` section, `Type=Application`, `Name`, `Exec`, `Icon`, `Categories` (semicolon-terminated list of registered category names), `Keywords`, `Terminal`, `Path` (working directory), `TryExec`, `StartupNotify`, `NoDisplay`, and `Hidden`. `Hidden=true` is the specification's "treat as deleted" flag; `NoDisplay=true` hides the entry from menus while keeping it installed. Both are the correct, reversible disable mechanisms, so ShortcutForge exposes exactly those instead of inventing its own state.
- User entries live in `~/.local/share/applications` (XDG data home) and `~/Desktop`. Entries with the same file name in the user folder shadow system entries, which is why managing only the user folders is both sufficient and safe: `/usr/share/applications` never needs to be touched and is never edited.
- `Exec` is not a shell command line. The specification tokenizes it with double-quote grouping and `%`-field codes (`%f`, `%F`, `%u`, `%U`, `%i`, `%c`, `%k`, and deprecated codes). Anything that only a shell understands — `;`, `|`, `&`, `$()`, backticks, redirection, globbing, `~` expansion, `sh -c`, env assignments — is either meaningless or dangerous in a file other software launches later, so ShortcutForge rejects it at write time with a plain explanation. Existing files with such values are reported as invalid/broken, never silently rewritten.
- Desktop-folder shortcuts need the executable bit (and, on some desktops, an explicit "Allow Launching" trust action by the user). ShortcutForge creates Desktop files executable and documents the trust step instead of trying to bypass it.
- Category names are validated against the registered main and additional categories (plus `X-` vendor extensions), so a typo does not silently produce a shortcut that appears in no menu.

## Security decisions

- Scope is a hard allowlist of two folders under the user's home, plus ShortcutForge's own backup folder. Entry ids are `<location>:<filename>.desktop` with no slash allowed, so no IPC payload can name a system file, a parent directory, or another user's files.
- Symbolic links are never followed for reading or writing, and writes refuse any symlinked path component between home and the target folder. A linked shortcut is listed with its target so the user understands why it is read-only here.
- Every write requires a preview and an explicit confirmation flag checked in the main process. Create uses write-temp-then-`link()`, which fails rather than overwriting if the target exists or appears mid-write. Edits and toggles back up the previous body (owner-only permissions, timestamped) and then replace atomically via rename, preserving the original file mode.
- Editing preserves comments, unknown keys, localized keys, and Desktop Action sections by rewriting only changed keys inside `[Desktop Entry]`; duplicate occurrences of a changed key are collapsed so no stale value can win in another desktop environment.
- Broken-target detection checks existence and the executable bit only (absolute path, or PATH lookup for bare command names). Nothing is ever launched, in the app or in tests, and no child process is spawned at all — the strongest form of the no-zombie rule.
- Renderer CSP is `connect-src 'none'`; the app is fully offline. Export is generated in the main process from a fresh scan, never from renderer-supplied content.
- File size (256 KB) and per-folder entry count (2,000) caps bound parsing work; oversized or non-regular files are listed with a warning and are not editable.

## Rust decision

Measured and deferred; see `docs/RUST_ASSESSMENT.md`. At realistic shortcut counts, helper process spawn costs more than the entire JavaScript parse.
