# ShortcutForge 1.0.2 — Release Notes

Release date: December 18, 2026
Owner and author: A.R.J

Scrollability fix: the navigation drawer now scrolls vertically
(`overflow-y: auto`), so all drawer items and the drawer footer stay
reachable in short windows and at larger font sizes. Found in the
December 18, 2026 scrollability audit. No other behaviour changes.

Testing: the automated test suite passed 31/31 (npm test). Real Ubuntu desktop and real hardware
verification of this build remain untested; do not treat the automated
results as real-device proof.

Assets: `ShortcutForge-1.0.2-linux-x86_64.AppImage`, `ShortcutForge-1.0.2-linux-amd64.deb`, and `SHA256SUMS`. Builds are
**unsigned**; verify the checksums before running. Existing settings
and user data are preserved.

---

# ShortcutForge 1.0.1 — Release Notes

Release date: December 17, 2026

Permanent-test audit: shortcut create/edit/toggle now run one at a time in the main process, and the per-folder cap reports truncation.
Owner and author: A.R.J

Back/close law update: closing the window now asks Stay/Exit first (Stay is the default), with stronger wording naming anything unsaved or still running (unsaved shortcut editor changes). Cleanup runs only after Exit is confirmed, so no zombie or orphaned processes are left behind. Internal navigation stays immediate unless unsaved data or a running operation would be affected.

Assets: `ShortcutForge-1.0.1-linux-x86_64.AppImage`, `ShortcutForge-1.0.1-linux-amd64.deb`, and `SHA256SUMS`. Builds are **unsigned**; verify the checksums before running. Existing settings and user data are preserved.

Hardening from the similar-bugs audit: shortcut writes re-check for symlinked folders immediately before the atomic link/rename and are verified by full read-back; report export refuses system folders and is verified by full read-back.
Export now also refuses a symlinked report file pointing into a system folder.
---

# ShortcutForge 1.0.0 — Release Notes

Owner: A.R.J · Brand: FORGE · Platform: Ubuntu/Linux (x64), native installable packages only.

## Downloads
- `ShortcutForge-1.0.0-linux-x86_64.AppImage` — `chmod +x` and run.
- `ShortcutForge-1.0.0-linux-amd64.deb` — `sudo apt install ./ShortcutForge-1.0.0-linux-amd64.deb`.
- Verify with `sha256sum -c SHA256SUMS.txt`.

## Included
- List user `.desktop` shortcuts in `~/.local/share/applications` and `~/Desktop` with name, Exec, icon, categories, keywords, folder, and status; search plus folder/status/category filters; detail panel.
- Create shortcuts with validated name, comment, Exec, TryExec, icon, categories, keywords, working directory, terminal/startup options, folder, and file name.
- Strict Exec sanitization (no shell metacharacters, substitution, redirection, globs, single quotes, `~`, shell `-c`, env wrappers, or sudo/pkexec) and icon path checks (theme name or existing absolute image).
- Preview + confirm before every write: exact file for creates, key diff for edits and Hidden/NoDisplay toggles. Cancel writes nothing. Creating never overwrites. Edits preserve comments, unknown keys, and Desktop Action sections.
- Enable/disable via Hidden and NoDisplay, with a timestamped backup in `~/.local/share/shortcutforge/backups` before every change.
- Duplicate detection (same name and Exec) with acknowledgement before another copy is created; same-Exec groups; broken Exec target detection by existence only.
- Export the shortcut list as text or JSON from a fresh scan.
- System shortcuts never edited; symbolic links listed but never followed or written through; symlinked folders refused for writing.
- Hamburger navigation with Back and Close, keyboard access, visible focus, reduced-motion support, full in-app guide and `GUIDE.md`.
- Sandboxed renderer, context isolation, no Node integration, narrow validated IPC, no shell, no child processes, CSP `connect-src 'none'`, fully offline, no telemetry, settings stored locally, single instance, nothing left running on close.
- Rust assessed and deferred on measured evidence (see `docs/RUST_ASSESSMENT.md`); the JavaScript path is the shipped path.

## Honest limitations
- Packages are unsigned; verify the SHA-256 checksums.
- Only the two user folders are managed. System shortcuts, other users' shortcuts, autostart entries, and `.desktop` files in subfolders are out of scope for this release.
- ShortcutForge does not delete shortcuts; hide them with NoDisplay or Hidden, or remove the file yourself. Backups are restored manually.
- Theme icon names are accepted as written; whether the icon exists depends on your icon theme. Only absolute icon paths are existence-checked.
- Exec validation is intentionally strict: shortcuts that need a shell, environment variables, or privilege escalation cannot be created here, by design. Existing files with such Exec values are flagged as broken/invalid but are not rewritten unless you edit them.
- A Desktop shortcut may still need "Allow Launching" from the desktop right-click menu, depending on your desktop environment.
- Pro/sponsor is architecture placeholder only: no checkout, no wallet address.

## License
Proprietary A.R.J License (see `LICENSE`). Not MIT.
