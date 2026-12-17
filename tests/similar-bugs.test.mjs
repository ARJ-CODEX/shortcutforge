// ShortcutForge similar-bugs audit regression tests by A.R.J (2026-12-17, group 6).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('export guard realpaths a symlinked final component; settings tmp is wx', () => {
  const main = read('main.js');
  assert.match(main, /lst\.isSymbolicLink\(\)[\s\S]*?realpath\(resolved\)/,
    'final-component symlink into /proc,/sys,/dev cannot bypass the parent check');
  assert.match(main, /flag: 'wx'/, 'unique settings tmp opened exclusively');
  assert.doesNotMatch(main + read('engine.js') + read('app.js'), /\.unref\(\)/);
});

test('no spawn, whole-file read-back, filter-before-cap listing', () => {
  const engine = read('engine.js');
  assert.doesNotMatch(engine + read('main.js'), /child_process|execFile|spawn\(/);
  assert.match(engine, /readFile\(target, 'utf8'\)\) === content/,
    'every byte verified, not a first-item sample');
  assert.match(engine, /\.filter\(n => n\.endsWith\('\.desktop'\)[\s\S]*?\.slice\(0, core\.MAX_ENTRIES_PER_DIR\)/,
    'relevant entries filtered before the cap');
});
