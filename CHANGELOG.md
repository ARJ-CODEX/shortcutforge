# Changelog — ShortcutForge

Owner: A.R.J.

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
