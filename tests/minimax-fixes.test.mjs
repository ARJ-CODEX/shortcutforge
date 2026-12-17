// ShortcutForge MiniMax-pattern regression tests by A.R.J.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const core = require('../core.js');
const { createEngine } = require('../engine.js');

function fixture() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-home-'));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-bin-'));
  fs.writeFileSync(path.join(bin, 'myapp'), '#!/bin/sh\n', { mode: 0o755 });
  return { home, engine: createEngine({ homeDir: home, pathEnv: bin }) };
}
const input = { name: 'My App', exec: 'myapp', location: 'apps', filenameStem: 'myapp' };

test('traversal and system ids can never reach a write', async () => {
  const { engine } = fixture();
  for (const id of ['apps:../../etc/passwd.desktop', 'apps:/proc/self/x.desktop',
                    'desktop:../x.desktop', 'apps:..desktop', 'system:x.desktop']) {
    const r = await engine.toggle(id, { hidden: true }, { confirm: true });
    assert.equal(r.ok, false, id);
  }
  assert.equal(core.isForbiddenSystemPath('/home/u/../../sys/x'), true);
  assert.equal(core.isForbiddenSystemPath('/home/u/x.desktop'), false);
});

test('symlinked applications folder is refused on create', async () => {
  const { home, engine } = fixture();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-outside-'));
  fs.mkdirSync(path.join(home, '.local', 'share'), { recursive: true });
  fs.symlinkSync(outside, path.join(home, '.local', 'share', 'applications'));
  const r = await engine.create(input, { confirm: true });
  assert.equal(r.ok, false);
  assert.deepEqual(fs.readdirSync(outside), []);
});

test('create and toggle read back the whole file', async () => {
  const { home, engine } = fixture();
  const created = await engine.create(input, { confirm: true });
  assert.equal(created.ok, true, JSON.stringify(created));
  const file = path.join(home, '.local', 'share', 'applications', 'myapp.desktop');
  assert.equal(fs.readFileSync(file, 'utf8'), created.content);
  const toggled = await engine.toggle(created.id, { hidden: true }, { confirm: true });
  assert.equal(toggled.ok, true, JSON.stringify(toggled));
  assert.equal(fs.readFileSync(file, 'utf8'), toggled.content);
  assert.match(toggled.content, /Hidden=true/);
});

test('CSP stays strict and no inline style attributes exist', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  assert.match(html, /style-src 'self'/);
  assert.doesNotMatch(html, /unsafe-inline/);
  assert.doesNotMatch(html + app, /\sstyle\s*=/);
  assert.doesNotMatch(app, /\.style\.(width|transform)/);
});
