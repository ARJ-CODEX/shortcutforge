'use strict';
/* ShortcutForge engine by A.R.J. Filesystem access for user shortcuts only.
   Scope is hard-limited to two folders under the user's home:
     ~/.local/share/applications   and   ~/Desktop
   System folders such as /usr/share/applications are never read for
   editing and never written. Symlinks are listed but never followed for
   reading or writing. Every write needs an explicit confirmation flag,
   is preceded by a backup (for edits), and lands atomically.
   No program is ever launched and no child process is spawned. */
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const core = require('./core');

function createEngine(options) {
  const opts = options || {};
  const homeDir = opts.homeDir;
  if (!homeDir || !path.isAbsolute(homeDir)) {
    throw new Error('ShortcutForge engine needs an absolute home directory.');
  }
  const pathEnv = typeof opts.pathEnv === 'string'
    ? opts.pathEnv : (process.env.PATH || '');
  const dirs = {
    apps: path.join(homeDir, '.local', 'share', 'applications'),
    desktop: path.join(homeDir, 'Desktop'),
  };
  const backupDir = path.join(homeDir, '.local', 'share', 'shortcutforge', 'backups');
  let mutating = false; // main-process single-active-job claim
  async function claim(fn) {
    if (mutating) return { ok: false, busy: true,
      error: 'Another shortcut change is in progress. Wait for it to finish, then confirm again.' };
    mutating = true;
    try { return await fn(); } finally { mutating = false; }
  }

  function displayPath(p) {
    if (p === homeDir) return '~';
    if (p.startsWith(homeDir + path.sep)) return '~' + p.slice(homeDir.length);
    return p;
  }

  /* Refuse to write through any symlinked component between home and the
     target folder. Returns an error string or null. Missing components are
     fine (they will be created as real folders). */
  async function symlinkComponentError(targetDir) {
    const rel = path.relative(path.resolve(homeDir), path.resolve(targetDir));
    if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
      return 'Refusing to write outside your home folder.';
    }
    let cur = homeDir;
    for (const part of rel.split(path.sep).filter(Boolean)) {
      cur = path.join(cur, part);
      try {
        const st = await fsp.lstat(cur);
        if (st.isSymbolicLink()) {
          return `Refusing to write through the symbolic link ${displayPath(cur)}. ` +
            'ShortcutForge only writes to real folders inside your home.';
        }
        if (!st.isDirectory()) return `${displayPath(cur)} exists and is not a folder.`;
      } catch (e) {
        if (e.code === 'ENOENT') return null; // deeper parts cannot exist yet
        throw e;
      }
    }
    return null;
  }

  async function ensureDir(dir, mode) {
    const err = await symlinkComponentError(dir);
    if (err) return err;
    await fsp.mkdir(dir, { recursive: true, mode });
    const after = await symlinkComponentError(dir);
    return after;
  }

  async function isExecutableFile(p) {
    try {
      const st = await fsp.stat(p);
      if (!st.isFile()) return false;
      await fsp.access(p, fs.constants.X_OK);
      return true;
    } catch { return false; }
  }

  /* Broken-Exec detection without launching anything: an absolute program
     must exist and be executable; a bare command name must be found
     executable in a PATH folder. Results are cached per list() call. */
  async function programExists(program, cache) {
    if (!program) return false;
    if (cache.has(program)) return cache.get(program);
    let found = false;
    if (program.startsWith('/')) {
      found = await isExecutableFile(program);
    } else if (!program.includes('/')) {
      for (const dir of pathEnv.split(':').slice(0, 64)) {
        if (!dir || !path.isAbsolute(dir)) continue;
        if (await isExecutableFile(path.join(dir, program))) { found = true; break; }
      }
    }
    cache.set(program, found);
    return found;
  }

  async function readEntry(location, filename) {
    const dir = dirs[location];
    const full = path.join(dir, filename);
    const base = {
      id: `${location}:${filename}`, location, filename,
      displayPath: displayPath(full),
      name: filename.replace(/\.desktop$/i, ''), genericName: '', comment: '',
      exec: '', execValid: false, execError: '', program: '', tryExec: '',
      icon: '', iconBroken: false, categories: [], keywords: [],
      workingDirectory: '', terminal: false, hidden: false, noDisplay: false,
      startupNotify: false, type: '', symlink: false, linkTarget: '',
      broken: false, brokenReason: '', duplicate: false, warnings: [],
      sizeBytes: 0, modifiedAt: null, editable: false,
    };
    let st;
    try { st = await fsp.lstat(full); }
    catch { return null; }
    base.sizeBytes = st.size;
    base.modifiedAt = st.mtime.toISOString();
    if (st.isSymbolicLink()) {
      base.symlink = true;
      try { base.linkTarget = (await fsp.readlink(full)).slice(0, 300); } catch {}
      base.warnings.push('Symbolic link: ShortcutForge lists it but never follows, edits, or writes through it.');
      return base;
    }
    if (!st.isFile()) {
      base.warnings.push('Not a regular file; skipped for editing.');
      return base;
    }
    if (st.size > core.MAX_FILE_BYTES) {
      base.warnings.push(`File is larger than ${core.MAX_FILE_BYTES / 1024} KB; not parsed or edited.`);
      return base;
    }
    let text;
    try { text = await fsp.readFile(full, 'utf8'); }
    catch (e) {
      base.warnings.push(`Could not read this file (${e.code || 'error'}).`);
      return base;
    }
    const parsed = core.parseDesktop(text);
    Object.assign(base, {
      name: parsed.name || base.name, genericName: parsed.genericName,
      comment: parsed.comment, exec: parsed.exec, execValid: parsed.execValid,
      execError: parsed.execError, program: parsed.program,
      tryExec: parsed.tryExec, icon: parsed.icon,
      categories: parsed.categories, keywords: parsed.keywords,
      workingDirectory: parsed.workingDirectory, terminal: parsed.terminal,
      hidden: parsed.hidden, noDisplay: parsed.noDisplay,
      startupNotify: parsed.startupNotify, type: parsed.type,
      warnings: parsed.warnings,
      editable: core.validateEntryId(base.id) !== null,
    });
    if (!base.editable) {
      base.warnings.push('This file name contains characters ShortcutForge does not edit. Rename the file to letters, numbers, dots, hyphens, or underscores to manage it here.');
    }
    if (parsed.type && parsed.type !== 'Application') {
      base.warnings.push(`Type is "${parsed.type}", not Application. Editing keeps the file but writes Type=Application.`);
    }
    return base;
  }

  async function list() {
    const entries = [];
    const folderNotes = [];
    let truncated = false, totalDesktopFiles = 0;
    for (const location of ['apps', 'desktop']) {
      const dir = dirs[location];
      let names;
      try {
        const st = await fsp.lstat(dir);
        if (st.isSymbolicLink()) {
          folderNotes.push(`${displayPath(dir)} is a symbolic link, so ShortcutForge does not read or write it.`);
          continue;
        }
        if (!st.isDirectory()) {
          folderNotes.push(`${displayPath(dir)} exists but is not a folder.`);
          continue;
        }
        names = await fsp.readdir(dir);
      } catch (e) {
        if (e.code === 'ENOENT') {
          folderNotes.push(`${displayPath(dir)} does not exist yet. Creating a shortcut there will create the folder.`);
          continue;
        }
        folderNotes.push(`Could not read ${displayPath(dir)} (${e.code || 'error'}).`);
        continue;
      }
      const allDesktopFiles = names
        .filter(n => n.endsWith('.desktop') && !n.startsWith('.'))
        .sort((a, b) => a.localeCompare(b));
      const desktopFiles = allDesktopFiles.slice(0, core.MAX_ENTRIES_PER_DIR);
      if (allDesktopFiles.length > desktopFiles.length) {
        folderNotes.push(`${displayPath(dir)} list truncated: showing first ` +
          `${desktopFiles.length} of ${allDesktopFiles.length} shortcuts.`);
        truncated = true; totalDesktopFiles += allDesktopFiles.length;
      } else totalDesktopFiles += allDesktopFiles.length;
      for (const filename of desktopFiles) {
        // Filenames that cannot form a safe id are still listed read-only
        // under a sanitized display, but never become editable targets.
        const entry = await readEntry(location, filename);
        if (entry) entries.push(entry);
      }
    }
    // Broken Exec / icon checks (existence only; nothing is launched).
    const cache = new Map();
    for (const e of entries) {
      if (e.symlink) continue;
      if (!e.exec) {
        e.broken = true; e.brokenReason = 'No Exec key, so this shortcut cannot start anything.';
      } else if (!e.execValid) {
        e.broken = true; e.brokenReason = `Exec is not valid: ${e.execError}`;
      } else if (!(await programExists(e.program, cache))) {
        e.broken = true;
        e.brokenReason = e.program.startsWith('/')
          ? `Program ${e.program} does not exist or is not executable.`
          : `Command "${e.program}" was not found executable in your PATH.`;
      }
      if (e.icon && e.icon.startsWith('/')) {
        try {
          const st = await fsp.stat(e.icon);
          e.iconBroken = !st.isFile();
        } catch { e.iconBroken = true; }
        if (e.iconBroken) e.warnings.push(`Icon file ${e.icon} does not exist.`);
      }
    }
    const groups = core.duplicateGroups(entries);
    const dupIds = new Set(groups.flatMap(g => g.ids));
    for (const e of entries) e.duplicate = dupIds.has(e.id);
    entries.sort((a, b) =>
      a.name.toLowerCase().localeCompare(b.name.toLowerCase()) ||
      a.location.localeCompare(b.location) ||
      a.filename.localeCompare(b.filename));
    return {
      ok: true,
      entries, truncated, totalDesktopFiles,
      summary: core.summarize(entries),
      duplicateGroups: groups,
      sameExecGroups: core.sameExecGroups(entries),
      folderNotes,
      folders: {
        apps: displayPath(dirs.apps),
        desktop: displayPath(dirs.desktop),
        backups: displayPath(backupDir),
      },
    };
  }

  /* Extra filesystem validation for a form payload: absolute icon and
     working-directory paths must really exist. */
  async function validateOnDisk(value) {
    const errors = [];
    const warnings = [];
    if (value.iconKind === 'path') {
      try {
        const st = await fsp.stat(value.icon);
        if (!st.isFile()) errors.push(`Icon path ${value.icon} is not a file.`);
      } catch { errors.push(`Icon file ${value.icon} does not exist. Choose an existing image or a theme icon name.`); }
    } else if (value.iconKind === 'theme') {
      warnings.push(`Icon "${value.icon}" is a theme icon name; whether it exists depends on your icon theme.`);
    }
    if (value.workingDirectory) {
      try {
        const st = await fsp.stat(value.workingDirectory);
        if (!st.isDirectory()) errors.push(`Working directory ${value.workingDirectory} is not a folder.`);
      } catch { errors.push(`Working directory ${value.workingDirectory} does not exist.`); }
    }
    return { errors, warnings };
  }

  async function previewCreate(input) {
    const check = core.validateShortcutInput(input);
    if (!check.ok) return { ok: false, errors: check.errors };
    const value = check.value;
    const disk = await validateOnDisk(value);
    if (disk.errors.length) return { ok: false, errors: disk.errors, warnings: disk.warnings };
    const target = path.join(dirs[value.location], value.filename);
    let exists = false;
    try { await fsp.lstat(target); exists = true; } catch {}
    const { entries } = await list();
    const duplicates = core.findDuplicatesFor(
      { name: value.name, exec: value.exec }, entries, null);
    const warnings = [...disk.warnings];
    if (exists) {
      warnings.push(`${displayPath(target)} already exists. ShortcutForge never overwrites an existing file when creating; choose a different file name or edit the existing shortcut.`);
    }
    if (duplicates.length) {
      warnings.push(`A shortcut with the same name and Exec already exists (${duplicates.map(d => `${d.location}/${d.filename}`).join(', ')}).`);
    }
    return {
      ok: true, kind: 'create', value, warnings, duplicates,
      exists, content: core.serializeDesktop(value),
      targetDisplay: displayPath(target),
      canConfirm: !exists,
    };
  }

  async function writeNewAtomic(target, content, mode) {
    const tmp = path.join(path.dirname(target),
      `.shortcutforge-${crypto.randomBytes(6).toString('hex')}.tmp`);
    try {
      await fsp.writeFile(tmp, content, { mode, flag: 'wx' });
      // Re-check immediately before linking: the folder must not have
      // been swapped for a symlink since the earlier check.
      const dirErr = await symlinkComponentError(path.dirname(target));
      if (dirErr) throw new Error(dirErr);
      // link() fails if the target appeared in the meantime, so create can
      // never overwrite, even under a race.
      await fsp.link(tmp, target);
      await fsp.unlink(tmp);
    } catch (e) {
      try { await fsp.unlink(tmp); } catch {}
      throw e;
    }
  }

  async function writeReplaceAtomic(target, content, mode) {
    const tmp = path.join(path.dirname(target),
      `.shortcutforge-${crypto.randomBytes(6).toString('hex')}.tmp`);
    try {
      await fsp.writeFile(tmp, content, { mode, flag: 'wx' });
      const dirErr = await symlinkComponentError(path.dirname(target));
      if (dirErr) throw new Error(dirErr);
      await fsp.rename(tmp, target);
    } catch (e) {
      try { await fsp.unlink(tmp); } catch {}
      throw e;
    }
  }

  /* Read back the whole written file and compare every byte. */
  async function verifyWritten(target, content) {
    try {
      const st = await fsp.lstat(target);
      if (!st.isFile() || st.isSymbolicLink()) return false;
      return (await fsp.readFile(target, 'utf8')) === content;
    } catch { return false; }
  }

  async function makeBackup(location, filename, content) {
    const err = await ensureDir(backupDir, 0o700);
    if (err) throw new Error(err);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const safe = filename.replace(/[^A-Za-z0-9._-]/g, '_');
    const name = `${location}-${safe}.${stamp}-${crypto.randomBytes(3).toString('hex')}.bak`;
    const target = path.join(backupDir, name);
    await fsp.writeFile(target, content, { mode: 0o600, flag: 'wx' });
    return { path: target, displayPath: displayPath(target), filename: name };
  }

  /* Resolve an id to a real, editable file or return an error. This is the
     single choke point for edit/toggle, so system folders and symlinks can
     never be reached: the id grammar has no slash, the folder is one of
     the two user folders, and the file itself must not be a symlink. */
  async function resolveEditable(id) {
    const parsed = core.validateEntryId(id);
    if (!parsed) {
      return { ok: false, error: 'Invalid shortcut id. Only shortcuts in your applications or Desktop folder can be edited; system shortcuts are never touched.' };
    }
    const dirErr = await symlinkComponentError(dirs[parsed.location]);
    if (dirErr) return { ok: false, error: dirErr };
    const full = path.join(dirs[parsed.location], parsed.filename);
    let st;
    try { st = await fsp.lstat(full); }
    catch { return { ok: false, error: `${displayPath(full)} no longer exists. Refresh the list.` }; }
    if (st.isSymbolicLink()) {
      return { ok: false, error: `${displayPath(full)} is a symbolic link. ShortcutForge never edits or writes through symbolic links.` };
    }
    if (!st.isFile()) return { ok: false, error: `${displayPath(full)} is not a regular file.` };
    if (st.size > core.MAX_FILE_BYTES) {
      return { ok: false, error: `${displayPath(full)} is too large to edit safely.` };
    }
    const text = await fsp.readFile(full, 'utf8');
    return { ok: true, ...parsed, full, text, mode: st.mode & 0o777 };
  }

  async function createInner(input, options) {
    if (!options || options.confirm !== true) {
      return { ok: false, canceled: true, error: 'Nothing was written. Creating a shortcut requires preview and explicit confirmation.' };
    }
    const preview = await previewCreate(input);
    if (!preview.ok) return preview;
    if (preview.exists) {
      return { ok: false, error: `${preview.targetDisplay} already exists and was not overwritten.` };
    }
    if (preview.duplicates.length && options.acknowledgeDuplicates !== true) {
      return { ok: false, error: 'A duplicate shortcut already exists. Confirm that you want another copy before creating.' };
    }
    const dir = dirs[preview.value.location];
    const dirErr = await ensureDir(dir, 0o755);
    if (dirErr) return { ok: false, error: dirErr };
    const target = path.join(dir, preview.value.filename);
    const mode = preview.value.location === 'desktop' ? 0o755 : 0o644;
    try {
      await writeNewAtomic(target, preview.content, mode);
    } catch (e) {
      if (e.code === 'EEXIST') return { ok: false, error: `${displayPath(target)} already exists and was not overwritten.` };
      return { ok: false, error: `Could not create ${displayPath(target)} (${e.code || e.message}).` };
    }
    if (!(await verifyWritten(target, preview.content))) {
      return { ok: false, error: `Read-back verification failed for ${displayPath(target)}: the file on disk does not match the confirmed shortcut.` };
    }
    return {
      ok: true, kind: 'create',
      id: `${preview.value.location}:${preview.value.filename}`,
      targetDisplay: displayPath(target), content: preview.content,
    };
  }

  async function previewUpdate(id, input) {
    const resolved = await resolveEditable(id);
    if (!resolved.ok) return { ok: false, errors: [resolved.error] };
    // Location and filename are identity, not editable fields.
    const check = core.validateShortcutInput({
      ...(input || {}), location: resolved.location,
      filenameStem: resolved.filename.replace(/\.desktop$/i, ''),
    });
    if (!check.ok) return { ok: false, errors: check.errors };
    const disk = await validateOnDisk(check.value);
    if (disk.errors.length) return { ok: false, errors: disk.errors, warnings: disk.warnings };
    const content = core.applyDesktopChanges(
      resolved.text, core.changesFromValue(check.value));
    const { entries } = await list();
    const duplicates = core.findDuplicatesFor(
      { name: check.value.name, exec: check.value.exec }, entries, id);
    const warnings = [...disk.warnings];
    if (duplicates.length) {
      warnings.push(`Another shortcut already has this name and Exec (${duplicates.map(d => `${d.location}/${d.filename}`).join(', ')}).`);
    }
    return {
      ok: true, kind: 'update', id, value: check.value, warnings, duplicates,
      content, before: resolved.text,
      diff: core.diffDesktop(resolved.text, content),
      targetDisplay: displayPath(resolved.full), canConfirm: true,
    };
  }

  async function updateInner(id, input, options) {
    if (!options || options.confirm !== true) {
      return { ok: false, canceled: true, error: 'Nothing was written. Saving changes requires preview and explicit confirmation.' };
    }
    const preview = await previewUpdate(id, input);
    if (!preview.ok) return preview;
    if (preview.duplicates.length && options.acknowledgeDuplicates !== true) {
      return { ok: false, error: 'This would duplicate another shortcut. Confirm that you want the duplicate before saving.' };
    }
    const resolved = await resolveEditable(id);
    if (!resolved.ok) return { ok: false, error: resolved.error };
    // Recompute against the freshest file body, then back up before writing.
    const content = core.applyDesktopChanges(
      resolved.text, core.changesFromValue(preview.value));
    let backup;
    try {
      backup = await makeBackup(resolved.location, resolved.filename, resolved.text);
      await writeReplaceAtomic(resolved.full, content, resolved.mode || 0o644);
    } catch (e) {
      return { ok: false, error: `Could not save ${displayPath(resolved.full)} (${e.code || e.message}).` +
        (backup ? ` A backup was kept at ${backup.displayPath}.` : '') };
    }
    if (!(await verifyWritten(resolved.full, content))) {
      return { ok: false, error: `Read-back verification failed for ${displayPath(resolved.full)}: the file on disk does not match the confirmed change. A backup was kept at ${backup.displayPath}.` };
    }
    return {
      ok: true, kind: 'update', id, content,
      targetDisplay: displayPath(resolved.full),
      backupDisplay: backup.displayPath,
      diff: core.diffDesktop(resolved.text, content),
    };
  }

  function validateToggleChange(change) {
    if (!change || typeof change !== 'object') return null;
    const out = {};
    if (change.hidden !== undefined) {
      if (typeof change.hidden !== 'boolean') return null;
      out.Hidden = change.hidden ? 'true' : null;
    }
    if (change.noDisplay !== undefined) {
      if (typeof change.noDisplay !== 'boolean') return null;
      out.NoDisplay = change.noDisplay ? 'true' : null;
    }
    return Object.keys(out).length ? out : null;
  }

  async function previewToggle(id, change) {
    const changes = validateToggleChange(change);
    if (!changes) return { ok: false, errors: ['Choose Hidden and/or NoDisplay on or off.'] };
    const resolved = await resolveEditable(id);
    if (!resolved.ok) return { ok: false, errors: [resolved.error] };
    const content = core.applyDesktopChanges(resolved.text, changes);
    const parsed = core.parseDesktop(resolved.text);
    return {
      ok: true, kind: 'toggle', id, change, content, before: resolved.text,
      diff: core.diffDesktop(resolved.text, content),
      name: parsed.name || resolved.filename,
      targetDisplay: displayPath(resolved.full), canConfirm: true,
      warnings: [
        'Hidden=true removes the shortcut from menus and treats it as deleted by desktop environments. ' +
        'NoDisplay=true keeps it installed but hides it from menus. A backup is saved before any change.',
      ],
    };
  }

  async function toggleInner(id, change, options) {
    if (!options || options.confirm !== true) {
      return { ok: false, canceled: true, error: 'Nothing was written. Changing Hidden/NoDisplay requires preview and explicit confirmation.' };
    }
    const changes = validateToggleChange(change);
    if (!changes) return { ok: false, error: 'Choose Hidden and/or NoDisplay on or off.' };
    const resolved = await resolveEditable(id);
    if (!resolved.ok) return { ok: false, error: resolved.error };
    const content = core.applyDesktopChanges(resolved.text, changes);
    let backup;
    try {
      backup = await makeBackup(resolved.location, resolved.filename, resolved.text);
      await writeReplaceAtomic(resolved.full, content, resolved.mode || 0o644);
    } catch (e) {
      return { ok: false, error: `Could not update ${displayPath(resolved.full)} (${e.code || e.message}).` +
        (backup ? ` A backup was kept at ${backup.displayPath}.` : '') };
    }
    if (!(await verifyWritten(resolved.full, content))) {
      return { ok: false, error: `Read-back verification failed for ${displayPath(resolved.full)}: the file on disk does not match the confirmed change. A backup was kept at ${backup.displayPath}.` };
    }
    return {
      ok: true, kind: 'toggle', id, content,
      targetDisplay: displayPath(resolved.full),
      backupDisplay: backup.displayPath,
      diff: core.diffDesktop(resolved.text, content),
    };
  }

  async function exportData(kind) {
    if (!['json', 'text'].includes(kind)) return { ok: false, error: 'Invalid export type.' };
    const { entries } = await list();
    const at = new Date().toISOString();
    return {
      ok: true, kind,
      body: kind === 'json'
        ? JSON.stringify(core.buildExportObject(entries, at), null, 2) + '\n'
        : core.buildExportText(entries, at),
    };
  }

  const create = (input, options) => claim(() => createInner(input, options));
  const update = (id, input, options) => claim(() => updateInner(id, input, options));
  const toggle = (id, change, options) => claim(() => toggleInner(id, change, options));
  return {
    list, previewCreate, create, previewUpdate, update,
    previewToggle, toggle, exportData, dirs, backupDir, displayPath,
  };
}

module.exports = { createEngine };
