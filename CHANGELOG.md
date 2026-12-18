# Changelog — ShortcutForge

## 1.0.2 — December 18, 2026

- Scrollability fix: the navigation drawer now scrolls vertically (`overflow-y: auto`), so all drawer items and the drawer footer stay reachable in short windows and at larger font sizes. Found in the December 18, 2026 scrollability audit.
- Native Linux AppImage and `.deb` rebuilt, unsigned, with SHA256SUMS. Existing settings and user data are preserved.

## 1.0.1 — December 17, 2026

- Back/close law: closing the window now asks Stay/Exit first (Stay is the default), with stronger wording naming anything unsaved or still running (unsaved shortcut editor changes). Cleanup runs only after Exit is confirmed, leaving no zombie or orphaned processes.
- Permanent-test audit: shortcut create/edit/toggle now run one at a time in the main process, and the per-folder cap reports truncation.
- Internal navigation stays immediate unless unsaved data or a running operation would be affected.
- Guide updated in the app and in GUIDE.md. Native Linux AppImage and `.deb` rebuilt, unsigned, with SHA256SUMS.


Owner: A.R.J.

- Hardening from the similar-bugs audit: shortcut writes re-check for symlinked folders immediately before the atomic link/rename and are verified by full read-back; report export refuses system folders and is verified by full read-back.
- Export now also refuses a symlinked report file pointing into a system folder.

## 1.0.0

- First release. Desktop shortcuts manager for Ubuntu/Linux (FORGE brand).
- List user `.desktop` shortcuts in `~/.local/share/applications` and
  `~/Desktop` with name, Exec, icon, categories, and status.
- Create and edit shortcuts with strict Exec sanitization (no shell
  metacharacters, substitution, shell `-c`, env wrappers, or privilege
  tools), icon path checks, recognized categories, and filename validation.
- Preview the exact file (or a key diff for edits) and confirm before every
  write; cancel writes nothing; creating never overwrites.
- Enable/disable via Hidden and NoDisplay toggles with preview, confirm,
  and a timestamped backup before every change.
- Duplicate detection (same name and Exec), same-Exec groups, and broken
  Exec target detection without launching anything.
- Search and filters by folder, status, and category; export the list as
  text or JSON.
- System shortcuts are never edited; symbolic links are listed but never
  followed or written through.
- AppImage and Debian packages (unsigned; SHA-256 checksums provided).
