'use strict';
/* ShortcutForge UI-smoke stub preload by A.R.J. Seeded in-memory data,
   including hostile strings that must render escaped, never as markup.
   Preview/create/update/toggle simulate the engine contract. */
const { contextBridge } = require('electron');
const hostile = '<script>alert(1)</script>';

function entry(partial) {
  return Object.assign({
    genericName: '', comment: '', execValid: true, execError: '', program: '',
    tryExec: '', icon: '', iconBroken: false, categories: [], keywords: [],
    workingDirectory: '', terminal: false, hidden: false, noDisplay: false,
    startupNotify: false, type: 'Application', symlink: false, linkTarget: '',
    broken: false, brokenReason: '', duplicate: false, warnings: [],
    sizeBytes: 200, modifiedAt: '2026-12-16T10:00:00.000Z', editable: true,
  }, partial);
}
let entries = [
  entry({ id: 'apps:notes.desktop', location: 'apps', filename: 'notes.desktop',
    displayPath: '~/.local/share/applications/notes.desktop', name: 'Notes',
    comment: 'Take notes', exec: '/usr/bin/notes %U', program: '/usr/bin/notes',
    icon: 'notes', categories: ['Office', 'TextEditor'], keywords: ['notes'],
    duplicate: true }),
  entry({ id: 'desktop:notes.desktop', location: 'desktop', filename: 'notes.desktop',
    displayPath: '~/Desktop/notes.desktop', name: 'Notes',
    exec: '/usr/bin/notes %U', program: '/usr/bin/notes', icon: 'notes',
    categories: ['Office'], duplicate: true }),
  entry({ id: 'apps:gone.desktop', location: 'apps', filename: 'gone.desktop',
    displayPath: '~/.local/share/applications/gone.desktop', name: 'Gone App',
    exec: '/opt/gone/bin/gone', program: '/opt/gone/bin/gone',
    categories: ['Utility'], broken: true,
    brokenReason: 'Program /opt/gone/bin/gone does not exist or is not executable.' }),
  entry({ id: 'apps:hostile.desktop', location: 'apps', filename: 'hostile.desktop',
    displayPath: '~/.local/share/applications/hostile.desktop', name: hostile,
    comment: hostile, exec: 'app; rm -rf /', execValid: false,
    execError: 'Exec must not contain shell characters.',
    broken: true, brokenReason: 'Exec is not valid: shell characters.' }),
  entry({ id: 'apps:quiet.desktop', location: 'apps', filename: 'quiet.desktop',
    displayPath: '~/.local/share/applications/quiet.desktop', name: 'Quiet One',
    exec: 'notes --quiet', program: 'notes', noDisplay: true,
    categories: ['Utility'] }),
  entry({ id: 'apps:link.desktop', location: 'apps', filename: 'link.desktop',
    displayPath: '~/.local/share/applications/link.desktop', name: 'link',
    symlink: true, linkTarget: '/usr/share/applications/vim.desktop',
    editable: false,
    warnings: ['Symbolic link: ShortcutForge lists it but never follows, edits, or writes through it.'] }),
];
let settings = { reducedMotion: false, showHiddenEntries: true, defaultLocation: 'apps' };

function summary() {
  return {
    total: entries.length,
    apps: entries.filter(e => e.location === 'apps').length,
    desktop: entries.filter(e => e.location === 'desktop').length,
    enabled: entries.filter(e => !e.hidden && !e.noDisplay && !e.symlink).length,
    hidden: entries.filter(e => e.hidden).length,
    noDisplay: entries.filter(e => e.noDisplay && !e.hidden).length,
    broken: entries.filter(e => e.broken).length,
    invalidExec: entries.filter(e => e.exec && !e.execValid).length,
    symlinks: entries.filter(e => e.symlink).length,
    duplicateGroups: 1, duplicateEntries: 2,
  };
}
function listResult() {
  return {
    ok: true, entries, summary: summary(),
    duplicateGroups: [{ name: 'Notes', exec: '/usr/bin/notes %U',
      ids: ['apps:notes.desktop', 'desktop:notes.desktop'],
      locations: ['apps', 'desktop'] }],
    sameExecGroups: [{ exec: '/usr/bin/notes %U',
      ids: ['apps:notes.desktop', 'desktop:notes.desktop'], names: ['Notes', 'Notes'] }],
    folderNotes: [],
    folders: { apps: '~/.local/share/applications', desktop: '~/Desktop',
      backups: '~/.local/share/shortcutforge/backups' },
  };
}
function validateInput(input) {
  const errors = [];
  if (!input.name || !input.name.trim()) errors.push('Name is required.');
  if (!input.exec || /[;|&$`<>]/.test(input.exec)) {
    errors.push('Exec must not contain shell characters such as ; | & $ ` < or >.');
  }
  return errors;
}
function contentFor(input) {
  return `[Desktop Entry]\nType=Application\nVersion=1.0\nName=${input.name}\n` +
    `Exec=${input.exec}\nTerminal=${input.terminal ? 'true' : 'false'}\n`;
}
function duplicatesFor(input, excludeId) {
  return entries
    .filter(e => e.id !== excludeId && e.name === input.name && e.exec === input.exec)
    .map(e => ({ id: e.id, name: e.name, location: e.location, filename: e.filename }));
}

contextBridge.exposeInMainWorld('shortcutForge', {
  list: async () => listResult(),
  previewCreate: async input => {
    const errors = validateInput(input);
    if (errors.length) return { ok: false, errors };
    const stem = (input.filenameStem || input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'))
      .replace(/^-|-$/g, '');
    const filename = `${stem}.desktop`;
    const exists = entries.some(e => e.location === input.location && e.filename === filename);
    return { ok: true, kind: 'create', content: contentFor(input),
      targetDisplay: `~/${input.location === 'apps' ? '.local/share/applications' : 'Desktop'}/${filename}`,
      warnings: exists ? ['That file already exists and will not be overwritten.'] : [],
      duplicates: duplicatesFor(input, null), exists, canConfirm: !exists };
  },
  create: async (input, ack) => {
    const errors = validateInput(input);
    if (errors.length) return { ok: false, error: errors.join(' ') };
    const dups = duplicatesFor(input, null);
    if (dups.length && !ack) return { ok: false, error: 'Duplicate acknowledgement required.' };
    const stem = (input.filenameStem || 'shortcut').toLowerCase();
    const filename = `${stem}.desktop`;
    const created = entry({ id: `${input.location}:${filename}`,
      location: input.location, filename,
      displayPath: `~/${input.location}/${filename}`, name: input.name,
      comment: input.comment || '', exec: input.exec, icon: input.icon || '',
      categories: String(input.categories || '').split(';').filter(Boolean),
      hidden: !!input.hidden, noDisplay: !!input.noDisplay,
      terminal: !!input.terminal });
    entries = [...entries, created];
    return { ok: true, kind: 'create', id: created.id,
      targetDisplay: created.displayPath, content: contentFor(input) };
  },
  previewUpdate: async (id, input) => {
    const errors = validateInput(input);
    if (errors.length) return { ok: false, errors };
    const before = entries.find(e => e.id === id);
    const diff = [];
    if (before && before.name !== input.name) {
      diff.push({ key: 'Name', before: before.name, after: input.name });
    }
    if (before && before.exec !== input.exec) {
      diff.push({ key: 'Exec', before: before.exec, after: input.exec });
    }
    return { ok: true, kind: 'update', id, content: contentFor(input), diff,
      targetDisplay: before ? before.displayPath : id,
      warnings: [], duplicates: duplicatesFor(input, id), canConfirm: true };
  },
  update: async (id, input) => {
    entries = entries.map(e => e.id === id
      ? { ...e, name: input.name, exec: input.exec, comment: input.comment || '',
          hidden: !!input.hidden, noDisplay: !!input.noDisplay }
      : e);
    const e = entries.find(x => x.id === id);
    return { ok: true, kind: 'update', id, targetDisplay: e.displayPath,
      backupDisplay: '~/.local/share/shortcutforge/backups/stub.bak' };
  },
  previewToggle: async (id, change) => {
    const e = entries.find(x => x.id === id);
    const diff = [];
    if (change.hidden !== undefined) {
      diff.push({ key: 'Hidden', before: e.hidden ? 'true' : '(not set)',
        after: change.hidden ? 'true' : '(removed)' });
    }
    if (change.noDisplay !== undefined) {
      diff.push({ key: 'NoDisplay', before: e.noDisplay ? 'true' : '(not set)',
        after: change.noDisplay ? 'true' : '(removed)' });
    }
    return { ok: true, kind: 'toggle', id, diff,
      content: contentFor({ name: e.name, exec: e.exec, terminal: e.terminal }),
      targetDisplay: e.displayPath, warnings: ['A backup is saved before any change.'],
      canConfirm: true };
  },
  toggle: async (id, change) => {
    entries = entries.map(e => e.id === id ? {
      ...e,
      hidden: change.hidden !== undefined ? change.hidden : e.hidden,
      noDisplay: change.noDisplay !== undefined ? change.noDisplay : e.noDisplay,
    } : e);
    const e = entries.find(x => x.id === id);
    return { ok: true, kind: 'toggle', id, targetDisplay: e.displayPath,
      backupDisplay: '~/.local/share/shortcutforge/backups/stub.bak' };
  },
  settingsGet: async () => settings,
  settingsSet: async s => { settings = { ...settings, ...s }; return settings; },
  exportList: async kind => ({ ok: true, filePath: `/tmp/shortcutforge-list.${kind === 'json' ? 'json' : 'txt'}` }),
  openGithub: async () => {},
});
