// ShortcutForge packaged-GUI smoke by A.R.J.
// Launches a packaged build (AppImage, extracted .deb binary, or
// linux-unpacked binary) under Xvfb with a seeded HOME, then uses the
// Chromium DevTools protocol to verify the real window renders the seeded
// shortcuts through the real engine. Kills the whole process group and
// verifies nothing is left running.
// Usage: xvfb-run -a node tools/packaged-smoke.mjs <binary-or-AppImage> [label]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const target = process.argv[2];
const label = process.argv[3] || path.basename(target || '');
if (!target || !fs.existsSync(target)) {
  console.error('Usage: node tools/packaged-smoke.mjs <binary-or-AppImage> [label]');
  process.exit(2);
}
let checks = 0, failures = 0;
function check(name, cond, detail = '') {
  checks++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failures++;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Seeded home: one good shortcut, one broken, one duplicate pair member.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'shortcutforge-pkg-'));
const apps = path.join(home, '.local', 'share', 'applications');
const desktop = path.join(home, 'Desktop');
const bin = path.join(home, 'bin');
fs.mkdirSync(apps, { recursive: true });
fs.mkdirSync(desktop, { recursive: true });
fs.mkdirSync(bin, { recursive: true });
const prog = path.join(bin, 'seeded-app');
fs.writeFileSync(prog, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
fs.writeFileSync(path.join(apps, 'seeded.desktop'),
  `[Desktop Entry]\nType=Application\nName=Seeded Shortcut\nExec=${prog} %U\nIcon=seeded\nCategories=Utility;\n`);
fs.writeFileSync(path.join(desktop, 'seeded.desktop'),
  `[Desktop Entry]\nType=Application\nName=Seeded Shortcut\nExec=${prog} %U\n`);
fs.writeFileSync(path.join(apps, 'broken.desktop'),
  '[Desktop Entry]\nType=Application\nName=Seeded Broken\nExec=/definitely/missing/program\n');

const port = 19300 + Math.floor(Math.random() * 500);
const isAppImage = target.endsWith('.AppImage');
const args = [
  ...(isAppImage ? ['--appimage-extract-and-run'] : []),
  '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${port}`,
];
const child = spawn(target, args, {
  detached: true,
  env: { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH || ''}` },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let stderr = '';
child.stderr.on('data', d => { stderr = (stderr + d).slice(-4000); });
child.stdout.on('data', d => { stderr = (stderr + d).slice(-4000); });

async function fetchTargets() {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`);
  return res.json();
}
async function evaluate(wsUrl, expression) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => { ws.close(); reject(new Error('CDP timeout')); }, 15000);
    ws.onopen = () => ws.send(JSON.stringify({
      id: 1, method: 'Runtime.evaluate',
      params: { expression, returnByValue: true, awaitPromise: true },
    }));
    ws.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (msg.id === 1) {
        clearTimeout(timer);
        ws.close();
        const result = msg.result && msg.result.result;
        if (result && 'value' in result) resolve(result.value);
        else reject(new Error(JSON.stringify(msg).slice(0, 300)));
      }
    };
    ws.onerror = e => { clearTimeout(timer); reject(e); };
  });
}

let page = null;
for (let i = 0; i < 60 && !page; i++) {
  await sleep(1000);
  try {
    const targets = await fetchTargets();
    page = targets.find(t => t.type === 'page' && /ShortcutForge/.test(t.title || ''));
  } catch {}
  if (child.exitCode !== null) break;
}
check(`${label}: packaged window opens with ShortcutForge title`, !!page,
  page ? page.title : `exit=${child.exitCode} stderr tail: ${stderr.slice(-300)}`);

if (page) {
  await sleep(2500); // let the first engine list() render
  const text = await evaluate(page.webSocketDebuggerUrl,
    'document.body.innerText.slice(0, 4000)');
  check(`${label}: seeded shortcut rendered from seeded HOME`,
    text.includes('Seeded Shortcut'));
  check(`${label}: broken Exec counted in overview`, /Broken Exec/.test(text));
  check(`${label}: scope note rendered`,
    text.includes('System shortcuts are never edited'));
  const counts = await evaluate(page.webSocketDebuggerUrl,
    `document.querySelector('#statCards').innerText.replace(/\\n/g, ' | ')`);
  console.log(`      ${label} stat cards: ${counts}`);
  const nav = await evaluate(page.webSocketDebuggerUrl,
    `document.querySelector('[data-view="shortcuts"]').click();
     new Promise(r => setTimeout(() => r(
       document.querySelectorAll('#shortcutList .shortcut-row').length), 600))`);
  check(`${label}: shortcuts view lists 3 seeded entries`, nav === 3, `rows=${nav}`);
}

// Kill the whole process group; nothing may remain (no zombies/orphans).
try { process.kill(-child.pid, 'SIGTERM'); } catch {}
await sleep(2500);
let alive = true;
try { process.kill(-child.pid, 0); } catch { alive = false; }
if (alive) {
  try { process.kill(-child.pid, 'SIGKILL'); } catch {}
  await sleep(1000);
  try { process.kill(-child.pid, 0); } catch { alive = false; }
}
check(`${label}: no processes left after close`, !alive);
fs.rmSync(home, { recursive: true, force: true });

console.log(failures ? `\nPackaged smoke (${label}): ${failures}/${checks} FAILURES`
  : `\nPackaged smoke (${label}): all ${checks} checks passed`);
process.exit(failures ? 1 : 0);
