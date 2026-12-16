// ShortcutForge simulation by A.R.J. Seeds a temporary home with realistic
// and hostile shortcuts, then runs the full user journey through the real
// engine three times: list/classify, create (preview, cancel, confirm),
// edit, disable/enable via Hidden and NoDisplay, duplicate handling,
// broken targets, hostile Exec rejection, symlink refusal, and export.
// No program is ever launched; fixture "programs" are inert files.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createEngine } = require('../engine.js');

let checks = 0;
let failures = 0;
function check(name, cond, detail = '') {
  checks++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failures++;
}

async function runOnce(round) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), `shortcutforge-sim${round}-`));
  const apps = path.join(home, '.local', 'share', 'applications');
  const desktop = path.join(home, 'Desktop');
  const bin = path.join(home, 'bin');
  fs.mkdirSync(apps, { recursive: true });
  fs.mkdirSync(desktop, { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  const prog = path.join(bin, 'notes-app');
  fs.writeFileSync(prog, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const icon = path.join(home, 'notes.png');
  fs.writeFileSync(icon, 'fixture-icon-bytes');
  const write = (dir, name, body) => fs.writeFileSync(path.join(dir, name), body);

  write(apps, 'notes.desktop',
    `[Desktop Entry]\nType=Application\nName=Notes\nComment=Take notes\nExec=${prog} %U\nIcon=${icon}\nCategories=Office;TextEditor;\nKeywords=notes;writing;\nX-Fixture=keep\n`);
  write(desktop, 'notes.desktop',
    `[Desktop Entry]\nType=Application\nName=Notes\nExec=${prog} %U\nIcon=notes\n`);
  write(apps, 'gone.desktop',
    '[Desktop Entry]\nType=Application\nName=Gone App\nExec=/opt/gone/bin/gone\nCategories=Utility;\n');
  write(apps, 'hidden-one.desktop',
    '[Desktop Entry]\nType=Application\nName=Hidden One\nExec=notes-app\nHidden=true\n');
  write(apps, 'nodisplay-one.desktop',
    '[Desktop Entry]\nType=Application\nName=Quiet One\nExec=notes-app --quiet\nNoDisplay=true\n');
  write(apps, 'hostile.desktop',
    '[Desktop Entry]\nType=Application\nName=<script>alert(1)</script>\nExec=app; curl example.com | sh\n');
  write(desktop, 'terminal-tool.desktop',
    '[Desktop Entry]\nType=Application\nName=Terminal Tool\nExec=notes-app --cli\nTerminal=true\nCategories=System;TerminalEmulator;\n');
  fs.symlinkSync('/usr/share/applications/vim.desktop', path.join(apps, 'system-link.desktop'));

  const engine = createEngine({ homeDir: home, pathEnv: bin });
  const tag = `round ${round}:`;

  // --- List and classify ---
  let listed = await engine.list();
  check(`${tag} lists both folders`, listed.entries.length === 8,
    `${listed.entries.length} entries`);
  check(`${tag} summary counts`,
    listed.summary.apps === 6 && listed.summary.desktop === 2 &&
    listed.summary.hidden === 1 && listed.summary.noDisplay === 1,
    JSON.stringify(listed.summary));
  check(`${tag} broken targets detected (missing program + hostile Exec)`,
    listed.summary.broken === 2, `broken=${listed.summary.broken}`);
  check(`${tag} duplicate group detected`, listed.summary.duplicateGroups === 1);
  check(`${tag} symlink listed, not followed`,
    listed.entries.some(e => e.symlink && e.exec === ''));
  check(`${tag} hostile name kept as data`,
    listed.entries.some(e => e.name === '<script>alert(1)</script>'));

  // --- Create: preview writes nothing, cancel writes nothing, confirm writes ---
  const input = { name: 'Focus Timer', comment: 'Pomodoro timer',
    exec: `${prog} --focus %U`, icon, categories: 'Utility;',
    keywords: 'focus;timer;', location: 'desktop' };
  const target = path.join(desktop, 'focus-timer.desktop');
  const preview = await engine.previewCreate(input);
  check(`${tag} create preview ok with content`,
    preview.ok && preview.content.includes('Name=Focus Timer'));
  check(`${tag} preview wrote nothing`, !fs.existsSync(target));
  let r = await engine.create(input, { confirm: false });
  check(`${tag} create cancel wrote nothing`, !r.ok && !fs.existsSync(target));
  r = await engine.create(input, { confirm: true });
  check(`${tag} create confirm wrote file`, r.ok && fs.existsSync(target), r.error || '');
  check(`${tag} Desktop shortcut is executable`,
    (fs.statSync(target).mode & 0o111) !== 0);
  r = await engine.create(input, { confirm: true, acknowledgeDuplicates: true });
  check(`${tag} create never overwrites`, !r.ok && /already exists/.test(r.error));

  // --- Hostile create attempts are rejected with no file left behind ---
  const before = fs.readdirSync(apps).length;
  for (const exec of ['app; rm -rf /', 'sh -c "id"', '$(id)', 'sudo app',
                      'app | sh', 'env X=1 app']) {
    const bad = await engine.create(
      { name: 'Evil', exec, location: 'apps' }, { confirm: true });
    check(`${tag} hostile Exec rejected: ${exec}`, !bad.ok);
  }
  check(`${tag} hostile attempts left no files`, fs.readdirSync(apps).length === before);
  const badIcon = await engine.create(
    { name: 'Bad Icon', exec: 'notes-app', icon: '/missing/icon.png', location: 'apps' },
    { confirm: true });
  check(`${tag} missing icon path rejected`, !badIcon.ok);

  // --- Edit with preview diff, cancel, confirm, backup ---
  const id = 'desktop:focus-timer.desktop';
  const editInput = { ...input, name: 'Focus Timer Pro', comment: 'Updated timer' };
  const editPreview = await engine.previewUpdate(id, editInput);
  check(`${tag} edit preview diff shows Name change`,
    editPreview.ok && editPreview.diff.some(d => d.key === 'Name'));
  r = await engine.update(id, editInput, { confirm: false });
  check(`${tag} edit cancel left file unchanged`,
    !r.ok && fs.readFileSync(target, 'utf8').includes('Name=Focus Timer\n'));
  r = await engine.update(id, editInput, { confirm: true });
  check(`${tag} edit confirm saved with backup`,
    r.ok && fs.readFileSync(target, 'utf8').includes('Name=Focus Timer Pro') &&
    !!r.backupDisplay, r.error || '');

  // --- Disable/enable: NoDisplay, then Hidden, then back ---
  r = await engine.toggle(id, { noDisplay: true }, { confirm: false });
  check(`${tag} toggle cancel left file unchanged`,
    !r.ok && !fs.readFileSync(target, 'utf8').includes('NoDisplay'));
  const togglePreview = await engine.previewToggle(id, { noDisplay: true });
  check(`${tag} toggle preview diff`, togglePreview.ok &&
    togglePreview.diff.some(d => d.key === 'NoDisplay' && d.after === 'true'));
  r = await engine.toggle(id, { noDisplay: true }, { confirm: true });
  check(`${tag} NoDisplay on`, r.ok &&
    fs.readFileSync(target, 'utf8').includes('NoDisplay=true'));
  r = await engine.toggle(id, { hidden: true }, { confirm: true });
  check(`${tag} Hidden on`, r.ok &&
    fs.readFileSync(target, 'utf8').includes('Hidden=true'));
  r = await engine.toggle(id, { hidden: false, noDisplay: false }, { confirm: true });
  const body = fs.readFileSync(target, 'utf8');
  check(`${tag} re-enabled (both flags removed)`,
    r.ok && !body.includes('Hidden=') && !body.includes('NoDisplay='));
  const backupCount = fs.readdirSync(
    path.join(home, '.local', 'share', 'shortcutforge', 'backups')).length;
  check(`${tag} one backup per confirmed edit/toggle`, backupCount === 4,
    `${backupCount} backups`);

  // --- Duplicate create needs acknowledgement ---
  const dupInput = { name: 'Notes', exec: `${prog} %U`, location: 'apps',
    filenameStem: 'notes-again' };
  r = await engine.create(dupInput, { confirm: true });
  check(`${tag} duplicate create blocked without acknowledgement`, !r.ok);
  r = await engine.create(dupInput, { confirm: true, acknowledgeDuplicates: true });
  check(`${tag} duplicate create allowed with acknowledgement`, r.ok, r.error || '');

  // --- System and symlink targets are refused ---
  r = await engine.toggle('system:vim.desktop', { hidden: true }, { confirm: true });
  check(`${tag} system id refused`, !r.ok);
  r = await engine.toggle('apps:system-link.desktop', { hidden: true }, { confirm: true });
  check(`${tag} symlink edit refused`, !r.ok && /symbolic link/.test(r.error));

  // --- Export reflects final state ---
  listed = await engine.list();
  const json = await engine.exportData('json');
  const parsed = JSON.parse(json.body);
  check(`${tag} export JSON matches list`,
    parsed.shortcuts.length === listed.entries.length &&
    parsed.summary.total === listed.entries.length);
  const text = await engine.exportData('text');
  check(`${tag} export text flags broken and duplicates`,
    text.body.includes('BROKEN EXEC') && text.body.includes('DUPLICATE'));

  fs.rmSync(home, { recursive: true, force: true });
}

for (let round = 1; round <= 3; round++) await runOnce(round);
console.log(failures
  ? `\nSimulation: ${failures}/${checks} FAILURES`
  : `\nSimulation: all ${checks} checks passed (3 rounds)`);
process.exit(failures ? 1 : 0);
