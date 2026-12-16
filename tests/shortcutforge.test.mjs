// ShortcutForge unit tests by A.R.J. Pure core validation/parsing plus
// engine tests against a seeded temporary home. No app is ever launched;
// "programs" in fixtures are tiny files created by the test itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const core = require('../core.js');
const { createEngine } = require('../engine.js');

/* ---------------- Exec validation ---------------- */
test('valid Exec forms are accepted', () => {
  for (const exec of [
    'my-app',
    'my-app --flag value',
    '/usr/bin/my-app %U',
    'my-app "file with spaces.txt" %f',
    '/opt/MyApp/run.sh --opt=1 --path=/home/user/docs',
    'xdg-open https://example.com/page',
    'my-app %% %i %c %k',
  ]) {
    const r = core.validateExec(exec);
    assert.equal(r.ok, true, `${exec}: ${r.error || ''}`);
  }
});

test('hostile Exec forms are rejected', () => {
  for (const exec of [
    'my-app; rm -rf /home/user',
    'my-app && curl example.com',
    'my-app | tee /tmp/x',
    'my-app $(id)',
    'my-app `id`',
    'my-app > /tmp/x',
    'my-app < /etc/passwd',
    "my-app 'single quoted'",
    'sh -c "id"',
    '/bin/bash -c id',
    'bash -lc id',
    'env FOO=1 my-app',
    '/usr/bin/env my-app',
    'sudo my-app',
    'pkexec my-app',
    './relative-app',
    '../up-app',
    '~/bin/app',
    'my-app *.txt',
    'my-app %x',
    'my-app %',
    '-rf',
    'my-app\nHidden=false',
    'my-app "unterminated',
    '',
    '   ',
    '/usr/bin/../bin/app',
  ]) {
    const r = core.validateExec(exec);
    assert.equal(r.ok, false, `should reject: ${JSON.stringify(exec)}`);
    assert.ok(r.error.length > 10);
  }
});

test('Exec tokenization groups quoted arguments', () => {
  const r = core.validateExec('app "a b" c');
  assert.deepEqual(r.tokens, ['app', 'a b', 'c']);
  assert.equal(r.program, 'app');
});

/* ---------------- Icon / field validation ---------------- */
test('icon validation: theme, absolute path, rejections', () => {
  assert.equal(core.validateIcon('text-editor').kind, 'theme');
  assert.equal(core.validateIcon('/usr/share/pixmaps/app.png').kind, 'path');
  assert.equal(core.validateIcon('').kind, 'none');
  for (const bad of ['../icon.png', 'icons/app.png', '/tmp/../etc/icon.png',
                     '/tmp/icon.txt', 'icon;rm', 'a b', '..']) {
    assert.equal(core.validateIcon(bad).ok, false, bad);
  }
});

test('shortcut input validation catches injection and bad fields', () => {
  const good = { name: 'My App', exec: 'my-app %U', icon: 'my-app',
    categories: 'Utility;TextEditor;', location: 'apps' };
  const ok = core.validateShortcutInput(good);
  assert.equal(ok.ok, true, ok.errors.join(' '));
  assert.equal(ok.value.filename, 'my-app.desktop');
  assert.deepEqual(ok.value.categories, ['Utility', 'TextEditor']);

  for (const bad of [
    { ...good, name: 'Evil\nExec=rm' },
    { ...good, name: '' },
    { ...good, exec: 'my-app; id' },
    { ...good, categories: 'NotACategory;' },
    { ...good, location: 'system' },
    { ...good, location: '/usr/share/applications' },
    { ...good, filenameStem: '../evil' },
    { ...good, filenameStem: 'a/b' },
    { ...good, terminal: 'yes' },
    { ...good, workingDirectory: 'relative/path' },
    { ...good, workingDirectory: '/home/user/../etc' },
    { ...good, keywords: 'ok;bad$word' },
    { ...good, comment: 'x'.repeat(201) },
  ]) {
    assert.equal(core.validateShortcutInput(bad).ok, false, JSON.stringify(bad));
  }
});

test('entry ids cannot escape the user folders', () => {
  assert.ok(core.validateEntryId('apps:my-app.desktop'));
  assert.ok(core.validateEntryId('desktop:My.App_1.desktop'));
  for (const bad of ['system:vim.desktop', 'apps:../vim.desktop',
    'apps:/usr/share/applications/vim.desktop', 'apps:vim',
    'apps:vim.desktop/extra', 'apps:.hidden.desktop', '', null, 42,
    'desktop:..desktop', 'apps:a..b.desktop']) {
    assert.equal(core.validateEntryId(bad), null, String(bad));
  }
});

/* ---------------- Parsing / serialization ---------------- */
test('parseDesktop reads keys, lists, flags, and warnings', () => {
  const parsed = core.parseDesktop([
    '[Desktop Entry]', 'Type=Application', 'Name=My App',
    'Comment=Does things', 'Exec=my-app %U', 'Icon=my-app',
    'Categories=Utility;TextEditor;', 'Keywords=notes;writing;',
    'Terminal=true', 'NoDisplay=true', 'Hidden=false',
    '[Desktop Action new]', 'Name=New Window', 'Exec=my-app --new',
  ].join('\n'));
  assert.equal(parsed.name, 'My App');
  assert.equal(parsed.exec, 'my-app %U');
  assert.equal(parsed.execValid, true);
  assert.deepEqual(parsed.categories, ['Utility', 'TextEditor']);
  assert.equal(parsed.terminal, true);
  assert.equal(parsed.noDisplay, true);
  assert.equal(parsed.hidden, false);
});

test('serialize then parse round-trips', () => {
  const check = core.validateShortcutInput({
    name: 'Round Trip', genericName: 'Tool', comment: 'A tool',
    exec: '/usr/bin/tool --flag %f', icon: 'tool', categories: ['Utility'],
    keywords: ['tool'], terminal: true, noDisplay: true, location: 'desktop',
  });
  assert.equal(check.ok, true, check.errors.join(' '));
  const text = core.serializeDesktop(check.value);
  const parsed = core.parseDesktop(text);
  assert.equal(parsed.name, 'Round Trip');
  assert.equal(parsed.exec, '/usr/bin/tool --flag %f');
  assert.equal(parsed.noDisplay, true);
  assert.equal(parsed.terminal, true);
  assert.match(text, /^\[Desktop Entry\]\nType=Application\nVersion=1\.0\n/);
});

test('applyDesktopChanges preserves unknown keys, comments, and actions', () => {
  const before = [
    '# my comment', '[Desktop Entry]', 'Type=Application', 'Name=App',
    'Exec=app', 'X-Custom-Key=keep-me', 'Comment=old',
    '[Desktop Action new]', 'Name=New', 'Exec=app --new', '',
  ].join('\n');
  const after = core.applyDesktopChanges(before,
    { Comment: null, Hidden: 'true', Icon: 'app' });
  assert.match(after, /# my comment/);
  assert.match(after, /X-Custom-Key=keep-me/);
  assert.doesNotMatch(after, /Comment=old/);
  assert.match(after, /\[Desktop Action new\]\nName=New\nExec=app --new/);
  // New keys land inside [Desktop Entry], before the action section.
  assert.ok(after.indexOf('Hidden=true') < after.indexOf('[Desktop Action'));
  assert.ok(after.indexOf('Icon=app') < after.indexOf('[Desktop Action'));
  const diff = core.diffDesktop(before, after);
  assert.deepEqual(diff.map(d => d.key).sort(), ['Comment', 'Hidden', 'Icon']);
});

test('applyDesktopChanges drops duplicate changed keys', () => {
  const before = '[Desktop Entry]\nName=A\nExec=a\nHidden=false\nHidden=false\n';
  const after = core.applyDesktopChanges(before, { Hidden: 'true' });
  assert.equal((after.match(/^Hidden=/gm) || []).length, 1);
  assert.match(after, /Hidden=true/);
});

/* ---------------- Duplicates / filter / export ---------------- */
const sampleEntries = [
  { id: 'apps:a.desktop', location: 'apps', filename: 'a.desktop', name: 'Alpha',
    exec: 'alpha', icon: 'alpha', categories: ['Utility'], keywords: [],
    comment: '', hidden: false, noDisplay: false, broken: false, duplicate: true, symlink: false },
  { id: 'desktop:a.desktop', location: 'desktop', filename: 'a.desktop', name: 'Alpha',
    exec: 'alpha', icon: 'alpha', categories: ['Utility'], keywords: [],
    comment: '', hidden: false, noDisplay: false, broken: false, duplicate: true, symlink: false },
  { id: 'apps:b.desktop', location: 'apps', filename: 'b.desktop', name: 'Beta',
    exec: '/missing/beta', icon: '', categories: ['Game'], keywords: ['play'],
    comment: '', hidden: true, noDisplay: false, broken: true, duplicate: false, symlink: false },
];

test('duplicate detection groups same name and Exec', () => {
  const groups = core.duplicateGroups(sampleEntries);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].ids.sort(), ['apps:a.desktop', 'desktop:a.desktop']);
  assert.equal(core.findDuplicatesFor(
    { name: 'alpha', exec: 'alpha' }, sampleEntries, 'apps:a.desktop').length, 1);
  assert.equal(core.summarize(sampleEntries).broken, 1);
});

test('filterEntries searches and filters', () => {
  assert.equal(core.filterEntries(sampleEntries, { query: 'beta' }).length, 1);
  assert.equal(core.filterEntries(sampleEntries, { status: 'broken' }).length, 1);
  assert.equal(core.filterEntries(sampleEntries, { status: 'duplicate' }).length, 2);
  assert.equal(core.filterEntries(sampleEntries, { location: 'desktop' }).length, 1);
  assert.equal(core.filterEntries(sampleEntries, { category: 'Game' }).length, 1);
  assert.equal(core.filterEntries(sampleEntries, { query: 'play' }).length, 1);
});

test('export text and JSON include status flags', () => {
  const text = core.buildExportText(sampleEntries, '2026-01-01T00:00:00.000Z');
  assert.match(text, /ShortcutForge shortcut list by A\.R\.J/);
  assert.match(text, /BROKEN EXEC/);
  assert.match(text, /DUPLICATE/);
  const obj = core.buildExportObject(sampleEntries, '2026-01-01T00:00:00.000Z');
  assert.equal(obj.summary.total, 3);
  assert.equal(obj.shortcuts[2].broken, true);
});

test('settings validation is strict', () => {
  assert.deepEqual(core.validateSettings(null),
    { reducedMotion: false, showHiddenEntries: true, defaultLocation: 'apps' });
  assert.deepEqual(core.validateSettings(
    { reducedMotion: 'yes', showHiddenEntries: false, defaultLocation: 'system' }),
    { reducedMotion: false, showHiddenEntries: false, defaultLocation: 'apps' });
});

/* ---------------- Engine against a seeded home ---------------- */
function seededHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'shortcutforge-test-'));
  const apps = path.join(home, '.local', 'share', 'applications');
  const desktop = path.join(home, 'Desktop');
  const bin = path.join(home, 'bin');
  fs.mkdirSync(apps, { recursive: true });
  fs.mkdirSync(desktop, { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  // A fake program that exists and is executable. It is never launched.
  const prog = path.join(bin, 'my-app');
  fs.writeFileSync(prog, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const icon = path.join(home, 'my-app.png');
  fs.writeFileSync(icon, 'not-a-real-png');
  return { home, apps, desktop, bin, prog, icon };
}
function writeDesktop(dir, filename, body) {
  fs.writeFileSync(path.join(dir, filename), body);
}

test('engine lists, classifies broken/duplicates, and never follows symlinks', async () => {
  const { home, apps, desktop, bin, prog } = seededHome();
  writeDesktop(apps, 'good.desktop',
    `[Desktop Entry]\nType=Application\nName=Good\nExec=${prog} %U\nIcon=good\nCategories=Utility;\n`);
  writeDesktop(desktop, 'good-copy.desktop',
    `[Desktop Entry]\nType=Application\nName=Good\nExec=${prog} %U\n`);
  writeDesktop(apps, 'broken.desktop',
    '[Desktop Entry]\nType=Application\nName=Broken\nExec=/definitely/missing/program\n');
  writeDesktop(apps, 'bare-broken.desktop',
    '[Desktop Entry]\nType=Application\nName=Bare Broken\nExec=no-such-command-xyz\n');
  writeDesktop(apps, 'bare-good.desktop',
    '[Desktop Entry]\nType=Application\nName=Bare Good\nExec=my-app\n');
  writeDesktop(apps, 'hostile.desktop',
    '[Desktop Entry]\nType=Application\nName=Hostile\nExec=app; rm -rf /\n');
  fs.symlinkSync('/usr/share/applications/vim.desktop', path.join(apps, 'linked.desktop'));
  fs.writeFileSync(path.join(apps, 'notes.txt'), 'ignore me');

  const engine = createEngine({ homeDir: home, pathEnv: bin });
  const { entries, summary } = await engine.list();
  assert.equal(entries.length, 7);
  const byName = Object.fromEntries(entries.map(e => [e.name, e]));
  assert.equal(byName.Good.broken, false);
  assert.equal(byName.Broken.broken, true);
  assert.match(byName.Broken.brokenReason, /does not exist/);
  assert.equal(byName['Bare Broken'].broken, true);
  assert.equal(byName['Bare Good'].broken, false);
  assert.equal(byName.Hostile.broken, true);
  assert.equal(byName.Hostile.execValid, false);
  assert.equal(summary.duplicateGroups, 1);
  const linked = entries.find(e => e.filename === 'linked.desktop');
  assert.equal(linked.symlink, true);
  assert.equal(linked.editable, false);
  // Symlink target content was not read.
  assert.equal(linked.exec, '');
  fs.rmSync(home, { recursive: true, force: true });
});

test('engine create requires confirm, refuses overwrite and unacknowledged duplicates', async () => {
  const { home, apps, bin, prog, icon } = seededHome();
  const engine = createEngine({ homeDir: home, pathEnv: bin });
  const input = { name: 'Created App', exec: `${prog} %U`, icon,
    categories: 'Utility;', location: 'apps' };

  // Cancel path: no confirm, no file.
  let r = await engine.create(input, { confirm: false });
  assert.equal(r.ok, false);
  assert.equal(fs.existsSync(path.join(apps, 'created-app.desktop')), false);

  const preview = await engine.previewCreate(input);
  assert.equal(preview.ok, true);
  assert.equal(fs.existsSync(path.join(apps, 'created-app.desktop')), false,
    'preview must not write');

  r = await engine.create(input, { confirm: true });
  assert.equal(r.ok, true, r.error);
  assert.match(fs.readFileSync(path.join(apps, 'created-app.desktop'), 'utf8'),
    /Name=Created App/);

  // Overwrite refusal.
  r = await engine.create(input, { confirm: true, acknowledgeDuplicates: true });
  assert.equal(r.ok, false);
  assert.match(r.error, /already exists/);

  // Duplicate (same name+Exec, different file) needs acknowledgement.
  const dup = { ...input, filenameStem: 'created-app-2' };
  r = await engine.create(dup, { confirm: true });
  assert.equal(r.ok, false);
  assert.match(r.error, /duplicate/i);
  r = await engine.create(dup, { confirm: true, acknowledgeDuplicates: true });
  assert.equal(r.ok, true, r.error);
  fs.rmSync(home, { recursive: true, force: true });
});

test('engine rejects hostile Exec and missing icon path on create', async () => {
  const { home, apps, bin } = seededHome();
  const engine = createEngine({ homeDir: home, pathEnv: bin });
  let r = await engine.create(
    { name: 'Evil', exec: 'app; rm -rf /', location: 'apps' }, { confirm: true });
  assert.equal(r.ok, false);
  assert.equal(fs.readdirSync(apps).length, 0);
  r = await engine.create(
    { name: 'No Icon', exec: 'my-app', icon: '/missing/icon.png', location: 'apps' },
    { confirm: true });
  assert.equal(r.ok, false);
  assert.match(r.errors.join(' '), /does not exist/);
  assert.equal(fs.readdirSync(apps).length, 0);
  fs.rmSync(home, { recursive: true, force: true });
});

test('engine edit and toggle back up first and preserve unknown keys', async () => {
  const { home, apps, bin, prog } = seededHome();
  writeDesktop(apps, 'edit-me.desktop',
    `[Desktop Entry]\nType=Application\nName=Before\nExec=${prog}\nX-Custom=keep\n\n[Desktop Action new]\nName=New\nExec=${prog} --new\n`);
  const engine = createEngine({ homeDir: home, pathEnv: bin });
  const id = 'apps:edit-me.desktop';

  // Cancel: no confirm, file unchanged, no backup.
  let r = await engine.update(id,
    { name: 'After', exec: prog, location: 'apps' }, { confirm: false });
  assert.equal(r.ok, false);
  assert.match(fs.readFileSync(path.join(apps, 'edit-me.desktop'), 'utf8'), /Name=Before/);

  const preview = await engine.previewUpdate(id,
    { name: 'After', exec: `${prog} --flag`, location: 'desktop', filenameStem: 'hacked' });
  assert.equal(preview.ok, true);
  assert.ok(preview.diff.some(d => d.key === 'Name'));
  // Identity fields in the payload are ignored.
  assert.match(preview.targetDisplay, /edit-me\.desktop$/);

  r = await engine.update(id,
    { name: 'After', exec: `${prog} --flag`, location: 'apps' }, { confirm: true });
  assert.equal(r.ok, true, r.error);
  const body = fs.readFileSync(path.join(apps, 'edit-me.desktop'), 'utf8');
  assert.match(body, /Name=After/);
  assert.match(body, /X-Custom=keep/);
  assert.match(body, /\[Desktop Action new\]/);
  assert.ok(r.backupDisplay.includes('backups'));
  const backups = fs.readdirSync(path.join(home, '.local', 'share', 'shortcutforge', 'backups'));
  assert.equal(backups.length, 1);
  assert.match(fs.readFileSync(
    path.join(home, '.local', 'share', 'shortcutforge', 'backups', backups[0]), 'utf8'),
    /Name=Before/);

  // Toggle Hidden on, then off again; each step backs up.
  r = await engine.toggle(id, { hidden: true }, { confirm: false });
  assert.equal(r.ok, false);
  assert.doesNotMatch(fs.readFileSync(path.join(apps, 'edit-me.desktop'), 'utf8'), /Hidden=true/);
  const tp = await engine.previewToggle(id, { hidden: true });
  assert.equal(tp.ok, true);
  assert.ok(tp.diff.some(d => d.key === 'Hidden' && d.after === 'true'));
  r = await engine.toggle(id, { hidden: true }, { confirm: true });
  assert.equal(r.ok, true, r.error);
  assert.match(fs.readFileSync(path.join(apps, 'edit-me.desktop'), 'utf8'), /Hidden=true/);
  r = await engine.toggle(id, { hidden: false, noDisplay: true }, { confirm: true });
  assert.equal(r.ok, true, r.error);
  const body2 = fs.readFileSync(path.join(apps, 'edit-me.desktop'), 'utf8');
  assert.doesNotMatch(body2, /Hidden=/);
  assert.match(body2, /NoDisplay=true/);
  assert.equal(fs.readdirSync(
    path.join(home, '.local', 'share', 'shortcutforge', 'backups')).length, 3);
  fs.rmSync(home, { recursive: true, force: true });
});

test('engine refuses system ids, symlink edits, and symlinked folders', async () => {
  const { home, apps, bin } = seededHome();
  const engine = createEngine({ homeDir: home, pathEnv: bin });
  for (const id of ['system:vim.desktop', 'apps:../vim.desktop',
                    'apps:/usr/share/applications/vim.desktop']) {
    const r = await engine.toggle(id, { hidden: true }, { confirm: true });
    assert.equal(r.ok, false, id);
  }
  const target = path.join(home, 'outside.desktop');
  fs.writeFileSync(target, '[Desktop Entry]\nName=Outside\nExec=my-app\n');
  fs.symlinkSync(target, path.join(apps, 'link.desktop'));
  let r = await engine.toggle('apps:link.desktop', { hidden: true }, { confirm: true });
  assert.equal(r.ok, false);
  assert.match(r.error, /symbolic link/);
  assert.doesNotMatch(fs.readFileSync(target, 'utf8'), /Hidden/);

  // Desktop folder replaced by a symlink: listing notes it, create refuses.
  fs.rmSync(path.join(home, 'Desktop'), { recursive: true });
  fs.symlinkSync(apps, path.join(home, 'Desktop'));
  const listed = await engine.list();
  assert.ok(listed.folderNotes.some(n => /symbolic link/.test(n)));
  r = await engine.create({ name: 'Sneaky', exec: 'my-app', location: 'desktop' },
    { confirm: true });
  assert.equal(r.ok, false);
  assert.equal(fs.existsSync(path.join(apps, 'sneaky.desktop')), false);
  fs.rmSync(home, { recursive: true, force: true });
});

test('engine export reflects a fresh scan', async () => {
  const { home, apps, bin, prog } = seededHome();
  writeDesktop(apps, 'one.desktop',
    `[Desktop Entry]\nName=One\nExec=${prog}\nCategories=Utility;\n`);
  const engine = createEngine({ homeDir: home, pathEnv: bin });
  const json = await engine.exportData('json');
  assert.equal(json.ok, true);
  assert.equal(JSON.parse(json.body).shortcuts.length, 1);
  const text = await engine.exportData('text');
  assert.match(text.body, /One \[apps\/one\.desktop\]/);
  assert.equal((await engine.exportData('yaml')).ok, false);
  fs.rmSync(home, { recursive: true, force: true });
});
