# ShortcutForge

FORGE brand. Owner and author: A.R.J. Official GitHub: https://github.com/ARJ-CODEX — repository: https://github.com/ARJ-CODEX/shortcutforge

ShortcutForge is a native Ubuntu/Linux desktop shortcuts manager by A.R.J, published under the FORGE brand.

It lists your own `.desktop` shortcuts in `~/.local/share/applications` and `~/Desktop` (name, Exec, icon, categories, status); creates and edits them with strict validation; previews the exact file or a key diff and asks for confirmation before every write; enables and disables shortcuts through the standard Hidden and NoDisplay keys with a backup before each change; detects duplicates and broken Exec targets; and exports the list as text or JSON. System shortcuts in `/usr/share/applications` are never edited, symbolic links are never followed, and no program is ever launched.

## Install

Downloadable native packages only (no web/PWA release):

- **AppImage:** make executable (`chmod +x ShortcutForge-*.AppImage`) and run it.
- **Debian package:** `sudo apt install ./ShortcutForge-*.deb`

Verify downloads against `SHA256SUMS.txt` in the release folder: `sha256sum -c SHA256SUMS.txt`. Packages are unsigned; the checksums are the integrity check.

## Features

- Overview counts: total, per-folder, enabled, Hidden, NoDisplay, broken Exec, duplicates, symbolic links
- Shortcuts list with search and filters by folder, status, and category; detail panel per shortcut
- Create with name, generic name, comment, Exec, TryExec, icon, categories, keywords, working directory, terminal/startup options, folder, and file name
- Strict Exec sanitization: one program (command name or absolute path) plus plain arguments, double-quoted arguments, and standard field codes (`%f`, `%F`, `%u`, `%U`, `%i`, `%c`, `%k`). Shell metacharacters, substitution, redirection, globs, single quotes, `~`, shell interpreters with `-c`, env wrappers, and sudo/pkexec are rejected with an explanation
- Icon validation: theme icon name, or an absolute path to an existing `.png`/`.svg`/`.xpm`/`.jpg`/`.ico` image; relative paths rejected; missing icon files on existing shortcuts flagged
- Preview + confirm for every write, with the exact file content for creates and a key diff for edits/toggles; cancel writes nothing; creating never overwrites an existing file
- Edits preserve comments, unknown keys, and Desktop Action sections; folder and file name are fixed identity
- Hidden/NoDisplay enable-disable toggles with preview, confirm, and a timestamped backup in `~/.local/share/shortcutforge/backups` before every change
- Duplicate detection (same name and Exec) with acknowledgement required before creating another copy, plus same-Exec groups in Health
- Broken Exec detection: missing/non-executable absolute program, command not found in PATH, invalid Exec, or no Exec — checked by existence only, nothing is launched
- Symbolic-link shortcuts listed with their target, never followed, edited, or written through; writes into symlinked folders refused
- Export list as text or JSON, generated from a fresh scan
- Hamburger navigation with Back and Close, keyboard access, visible focus, reduced-motion support, readable type
- Fully offline, no telemetry, settings stored locally only, no orphaned timers or helper processes on close

## Safety model

ShortcutForge writes only inside `~/.local/share/applications`, `~/Desktop`, its own backup folder, and its settings file. Entry ids cannot contain a slash, so a renderer request can never name a system file. Writes are atomic (temporary file plus rename, or link for create so an existing file can never be overwritten), and edits keep a backup first. The renderer is sandboxed with context isolation, no Node integration, a narrow validated IPC bridge, and CSP `connect-src 'none'`. No child process is ever spawned and no shortcut target is ever launched, in the app or in its tests.

## Documentation

See `GUIDE.md` for the full user guide (also available inside the app), `docs/RUST_ASSESSMENT.md` for the measured Rust decision, `docs/LESSONS.md` for engineering lessons, and `RELEASE_NOTES.md` for release details.

## Pro and sponsorship

A Pro tier and sponsorship path are planned architecture only in this release. There is no checkout and no wallet address. Do not send payment to any address claiming to represent ShortcutForge unless A.R.J publishes it in the official repository.

## Contributors

Verified bug reporters may opt in to be credited by name and GitHub profile as development contributors (see `CONTRIBUTORS.md`). A.R.J remains the owner. No credit is added without verification and explicit consent.

## License

Proprietary A.R.J License. See `LICENSE`. Copyright (c) A.R.J. All rights reserved.

## Download

ShortcutForge 1.0.1 for Linux x86-64 (AppImage and `.deb`, unsigned) is published by
A.R.J at https://github.com/ARJ-CODEX/shortcutforge/releases — download the
`ShortcutForge-1.0.1-linux-x86_64.AppImage` or `ShortcutForge-1.0.1-linux-amd64.deb` asset
and verify it against the release `SHA256SUMS` file before running.

## Closing the app

Closing the ShortcutForge window always asks first: choose **Stay** to keep using
the app, or **Exit** to close it. Stay is the safe default. If unsaved data
or a running operation could be affected, the dialog says exactly what will
happen before you decide, and cleanup runs only after you confirm Exit, so
no helper processes or timers are left behind.
