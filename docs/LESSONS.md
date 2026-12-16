# Lessons — ShortcutForge

Owner: A.R.J. Mistakes found while building and testing, with their fixes, recorded so they are not repeated.

## 1. Section insertion index shifted after key removals

The first `applyDesktopChanges` inserted new keys at the input line number where the `[Desktop Entry]` section ended. When earlier keys were removed in the same edit, the output array was shorter than the input, so new keys (for example `Hidden=true`) landed inside the following `[Desktop Action …]` section instead — silently writing the flag where no desktop environment would read it. A manual check with removals plus insertions plus a following section caught it; the simple toggle-only case had passed. Fix: record the insertion point in output-array coordinates while building the output, and collapse duplicate occurrences of changed keys. Lesson: when transforming line-based files, never mix input and output indices; test the combination of removal + insertion + following section, not each operation alone.

## 2. Hardlink copy fallback nested `node_modules` inside itself

Seeding dependencies with `cp -al ../backupforge/node_modules ./node_modules || cp -a …` failed on ownership preservation, and the fallback `cp -a` then copied into the partially created destination, producing `node_modules/node_modules` (744 MB apparent size). Fix: remove the nested copy and verify the Electron and electron-builder binaries directly. Lesson: a fallback copy must check whether the destination already exists; `cp -a src dst` nests when `dst` exists. Prefer one copy method and verify the result instead of chaining fallbacks.

## 3. A test expectation confused program-plus-argument with a bad program

The hostile-Exec table initially expected `my app` to be rejected. It is a valid desktop entry: program `my` with argument `app`. The validator was right and the test was wrong. Lesson: hostile-input tables must be checked against the format's grammar, not intuition; a space separates tokens, it is not part of a program name. Program names with spaces require an absolute path or quoting of the whole path token, which the validator handles separately.

## 4. Icon centre marker notched the tile beneath it

The first icon draft drew a black centre dot to guarantee an opaque centre pixel for mask checks. The contact sheet showed it as a notch bitten out of the gold app tile. The centre was already an opaque gold tile, so the dot was removed and the icon checks still passed at every mask and size. Lesson: inspect the contact sheet visually even when programmatic checks pass; a check-driven decoration can be a visual defect.

## 5. Strict Exec validation is a product decision, not just a filter

Rejecting `env` wrappers, shell `-c`, `~`, and sudo/pkexec means some real-world shortcuts cannot be created in ShortcutForge. That is deliberate: the file will be launched later by other software, so writing only directly-launchable, shell-free Exec values keeps the user's menus safe, and existing files with such values are flagged rather than rewritten. The guide and release notes state the limit plainly with the workaround (name the program directly, use absolute paths). Lesson: when a validator rejects legitimate-looking input, document the reason and the alternative in the guide and release notes, not only in the error message.

## 6. Debian packaging needs a disk-backed TMPDIR in this environment

Carried over from NetworkForge: `/tmp` here is a 512 MB tmpfs, and fpm staging a ~300 MB unpacked Electron app plus its archive does not fit reliably, especially under parallel builds. ShortcutForge builds with `TMPDIR` pointing at a workspace directory on disk from the start. Lesson: apply recorded environment lessons proactively instead of rediscovering them per app.

## 7. Reused `const` names across `executeJavaScript` calls hang the UI smoke

The first UI-smoke run appeared to hang for over 13 minutes under heavy parallel-build load. The real cause was in the test, not the app: successive `executeJavaScript` calls share the renderer's global lexical scope, so declaring `const s` in two separate evaluated scripts throws "already declared" on the second one. The unhandled rejection left Electron open with no output (the pipe through `tail` also hid progress). Fix: unique variable names per evaluated script (the template already did this with `s`/`s2`), plus a smoke-level watchdog timeout, an unhandled-rejection handler that exits non-zero, a per-evaluation timeout, and running the smoke without a buffering pipe. Lesson: a hanging GUI test needs its own timeout and unbuffered output before it can distinguish app bugs, test bugs, and machine load.

## 8. AppImage extract-and-run also needs a disk-backed TMPDIR here

The first packaged AppImage smoke exited 127 with no window: `--appimage-extract-and-run` unpacks ~300 MB into `TMPDIR`, which defaults to the 512 MB tmpfs `/tmp` shared with parallel builds. Re-running with `TMPDIR` on disk passed all packaged checks. This is the same root cause as the Debian packaging lesson (section 6) appearing at runtime instead of build time. Lesson: in this environment, every AppImage extract-and-run test and every fpm build gets a workspace `TMPDIR` by default.
