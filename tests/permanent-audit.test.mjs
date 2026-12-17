// Permanent-test audit regression tests by A.R.J (2026-12-17, group D):
// main-process claim across create/update/toggle, truncated flag.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createEngine } = require('../engine.js');
const core = require('../core.js');

function seeded() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-audit-'));
  const apps = path.join(home, '.local', 'share', 'applications');
  const bin = path.join(home, 'bin');
  fs.mkdirSync(apps, { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  const prog = path.join(bin, 'my-app');
  fs.writeFileSync(prog, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  return { home, apps, bin, prog };
}

test('concurrent create+toggle: one wins, other busy-refused', async () => {
  const { home, bin, prog } = seeded();
  const engine = createEngine({ homeDir: home, pathEnv: bin });
  const input = { name: 'Audit App', exec: prog, categories: 'Utility;', location: 'apps' };
  const created = await engine.create(input, { confirm: true });
  assert.equal(created.ok, true, JSON.stringify(created));
  const [r1, r2] = await Promise.all([
    engine.toggle(created.id, { noDisplay: true }, { confirm: true }),
    engine.create({ ...input, name: 'Second App', filenameStem: 'second-app' },
      { confirm: true, acknowledgeDuplicates: true }),
  ]);
  const oks = [r1, r2].filter(r => r.ok);
  const busy = [r1, r2].filter(r => r.busy);
  assert.equal(oks.length, 1, JSON.stringify([r1, r2]));
  assert.equal(busy.length, 1, JSON.stringify([r1, r2]));
  // After the winner finishes, the refused change can be confirmed again.
  const retry = r1.ok
    ? await engine.create({ ...input, name: 'Second App', filenameStem: 'second-app' },
        { confirm: true, acknowledgeDuplicates: true })
    : await engine.toggle(created.id, { noDisplay: true }, { confirm: true });
  assert.equal(retry.ok, true, JSON.stringify(retry));
});

test('per-directory cap is flagged truncated with total and folder note', async () => {
  const { home, apps, bin } = seeded();
  for (let i = 0; i < core.MAX_ENTRIES_PER_DIR + 3; i++) {
    fs.writeFileSync(path.join(apps, `app-${String(i).padStart(4, '0')}.desktop`),
      `[Desktop Entry]\nType=Application\nName=App ${i}\nExec=my-app\n`);
  }
  const engine = createEngine({ homeDir: home, pathEnv: bin });
  const list = await engine.list();
  assert.equal(list.truncated, true);
  assert.equal(list.totalDesktopFiles, core.MAX_ENTRIES_PER_DIR + 3);
  assert.equal(list.entries.length, core.MAX_ENTRIES_PER_DIR);
  assert.ok(list.folderNotes.some(n => /list truncated/.test(n)));
});
