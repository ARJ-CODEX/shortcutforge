// ShortcutForge Rust vs JavaScript desktop-entry parsing benchmark by A.R.J.
// Workload: parsing .desktop file bodies (the only parsing ShortcutForge
// does) into entry/exec/hidden counts and name/exec checksums. Identical
// input, identical output required, including the shared 10,000-entry cap.
// Build first:  cargo build --release --manifest-path rust/Cargo.toml
// Run:          node tools/bench.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const core = createRequire(import.meta.url)('../core.js');
const BIN = new URL('../rust/target/release/shortcutforge-desktop', import.meta.url).pathname;
if (!fs.existsSync(BIN)) {
  console.error('Rust helper not built. Run: cargo build --release --manifest-path rust/Cargo.toml');
  process.exit(2);
}
const MAX_ENTRIES = 10000;
function checksum(s) {
  let acc = 0n;
  for (let i = 0; i < s.length; i++) {
    acc = (acc + BigInt(s.charCodeAt(i)) * BigInt(i + 1)) & ((1n << 64n) - 1n);
  }
  return acc;
}
function jsParse(text) {
  let entries = 0, withExec = 0, hidden = 0;
  let nameChecksum = 0n, execChecksum = 0n;
  for (const chunk of text.split('\n@@@\n')) {
    if (!chunk.trim()) continue;
    if (entries >= MAX_ENTRIES) break;
    entries++;
    const parsed = core.parseDesktop(chunk);
    if (parsed.exec) withExec++;
    if (parsed.hidden) hidden++;
    nameChecksum = (nameChecksum + checksum(parsed.name)) & ((1n << 64n) - 1n);
    execChecksum = (execChecksum + checksum(parsed.exec)) & ((1n << 64n) - 1n);
  }
  return { entries, withExec, hidden,
    nameChecksum: Number(nameChecksum), execChecksum: Number(execChecksum) };
}
function rustParse(text) {
  const r = spawnSync(BIN, [], { input: text, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(r.stdout.trim());
}
function synthetic(n) {
  const files = [];
  for (let i = 0; i < n; i++) {
    files.push([
      '[Desktop Entry]', 'Type=Application', `Name=App Number ${i}`,
      `Comment=Synthetic shortcut ${i} for benchmarking`,
      `Exec=/usr/bin/app-${i % 97} --flag value-${i} %U`,
      `Icon=app-${i % 97}`, 'Categories=Utility;TextEditor;',
      'Keywords=bench;synthetic;', `Terminal=${i % 5 === 0}`,
      ...(i % 11 === 0 ? ['Hidden=true'] : []),
      '[Desktop Action new]', 'Name=New Window', `Exec=/usr/bin/app-${i % 97} --new`,
    ].join('\n'));
  }
  return files.join('\n@@@\n') + '\n';
}
function bench(label, text, runs) {
  const jsOut = jsParse(text), rustOut = rustParse(text);
  const identical = JSON.stringify(jsOut) === JSON.stringify(rustOut);
  let t = performance.now();
  for (let i = 0; i < runs; i++) jsParse(text);
  const jsMs = (performance.now() - t) / runs;
  t = performance.now();
  for (let i = 0; i < runs; i++) rustParse(text);
  const rustMs = (performance.now() - t) / runs;
  const result = { label, runs, identical,
    jsMsPerParse: +jsMs.toFixed(3), rustMsPerParseInclSpawn: +rustMs.toFixed(3),
    speedupInclSpawn: +(jsMs / rustMs).toFixed(2), output: jsOut };
  console.log(JSON.stringify(result, null, 2));
  return result;
}
// Real workload: this machine's own user shortcut folders, read-only.
function realWorkload() {
  const home = os.homedir();
  const bodies = [];
  for (const dir of [path.join(home, '.local', 'share', 'applications'),
                     path.join(home, 'Desktop')]) {
    try {
      for (const name of fs.readdirSync(dir)) {
        if (!name.endsWith('.desktop')) continue;
        const full = path.join(dir, name);
        if (fs.lstatSync(full).isSymbolicLink()) continue;
        bodies.push(fs.readFileSync(full, 'utf8'));
      }
    } catch {}
  }
  return bodies;
}
const real = realWorkload();
const results = [];
if (real.length) {
  results.push(bench(`real user shortcuts on this machine (${real.length} files)`,
    real.join('\n@@@\n') + '\n', 200));
} else {
  console.log('No real user .desktop files on this machine; using synthetic workloads only.');
}
results.push(bench('synthetic typical user (40 shortcuts)', synthetic(40), 200));
results.push(bench('synthetic heavy user (500 shortcuts)', synthetic(500), 100));
results.push(bench('synthetic extreme (20000 shortcuts, capped at 10000)', synthetic(20000), 10));
if (results.some(r => !r.identical)) { console.error('OUTPUT MISMATCH'); process.exit(1); }
console.log('All outputs identical between JavaScript and Rust.');
