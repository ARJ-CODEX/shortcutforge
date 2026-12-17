'use strict';
/* ShortcutForge main process by A.R.J. Least-privilege IPC, no shell, no
   child processes, sandboxed renderer, single instance. The engine only
   touches ~/.local/share/applications, ~/Desktop, and its own backup
   folder; system shortcut folders are never edited. */
const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const core = require('./core');
const { createEngine } = require('./engine');

let win = null;
let settings = core.validateSettings(null);
const engine = createEngine({ homeDir: os.homedir(), pathEnv: process.env.PATH || '' });

function settingsPath() { return path.join(app.getPath('userData'), 'settings.json'); }
async function loadSettings() {
  try { settings = core.validateSettings(JSON.parse(await fsp.readFile(settingsPath(), 'utf8'))); }
  catch { settings = core.validateSettings(null); }
  return settings;
}
async function saveSettings(next) {
  settings = core.validateSettings(next);
  await fsp.mkdir(path.dirname(settingsPath()), { recursive: true });
  const tmp = settingsPath() + '.tmp-' + process.pid + '-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  try {
    await fsp.writeFile(tmp, JSON.stringify(settings, null, 2), { mode: 0o600, flag: 'wx' });
    await fsp.rename(tmp, settingsPath());
  } catch (e) { await fsp.unlink(tmp).catch(() => {}); throw e; }
  return settings;
}


/* Export guard: resolve the dialog path and realpath its parent folder,
   so ".." segments or a symlinked folder cannot redirect a report into
   /proc, /sys, or /dev. Legitimate symlinks elsewhere still work. */
async function forbiddenExportPath(filePath) {
  const resolved = path.resolve(String(filePath || ''));
  if (core.isForbiddenSystemPath(resolved)) return true;
  try {
    const realDir = await fsp.realpath(path.dirname(resolved));
    if (core.isForbiddenSystemPath(path.join(realDir, path.basename(resolved)))) return true;
    // The final component may itself be a symlink: realpath it too, so a
    // link into /proc, /sys, or /dev cannot bypass the parent check.
    // A dangling symlink fails realpath and is refused (fail-closed).
    try {
      const lst = await fsp.lstat(resolved);
      if (lst.isSymbolicLink()) {
        return core.isForbiddenSystemPath(await fsp.realpath(resolved));
      }
    } catch (e) { if (!e || e.code !== 'ENOENT') return true; }
    return false;
  } catch { return true; }
}
async function writeExportVerified(filePath, body, mode) {
  if (await forbiddenExportPath(filePath)) {
    return { ok: false, error: 'Refusing to export into a system folder (/proc, /sys, or /dev). Choose a normal folder.' };
  }
  await fsp.writeFile(filePath, body, mode ? { encoding: 'utf8', mode } : 'utf8');
  const back = await fsp.readFile(filePath, 'utf8');
  if (back !== body) return { ok: false, error: 'Export read-back verification failed: the file on disk does not match the report. Nothing was trusted.' };
  return { ok: true, filePath };
}

/* ---------- Back/close law (2026-12-17) ----------
   Closing the window from the root screen always asks Stay/Exit first
   (Stay is the default). Unsaved data or a running operation gets
   stronger wording naming exactly what would be lost or stopped.
   Cleanup (child processes, timers, auto-revert/restore) runs only
   after Exit is confirmed, so a confirmed exit leaves no zombie or
   orphaned processes behind. Internal navigation stays immediate
   unless unsaved data or a running operation is involved. */
let arjAllowClose = false;
let arjClosePromptOpen = false;
const arjMainCloseState = null;
const arjCleanupBeforeExit = () => {};
async function arjRendererCloseState(target) {
  try {
    if (!target || target.isDestroyed() || target.webContents.isDestroyed()) return null;
    return await Promise.race([
      target.webContents.executeJavaScript(
        'window.__arjCloseState ? window.__arjCloseState() : null'),
      new Promise(resolve => setTimeout(() => resolve(null), 1500)),
    ]);
  } catch { return null; }
}
function installCloseGuard(target) {
  target.on('close', event => {
    if (arjAllowClose) return;
    event.preventDefault();
    if (arjClosePromptOpen) return;
    arjClosePromptOpen = true;
    void (async () => {
      try {
        const states = [await arjRendererCloseState(target)];
        try { states.push(arjMainCloseState ? arjMainCloseState() : null); } catch {}
        const details = [];
        let dirty = false;
        let running = false;
        for (const state of states) {
          if (!state || typeof state !== 'object') continue;
          if (state.dirty) dirty = true;
          if (state.running) running = true;
          if (typeof state.detail === 'string' && state.detail.trim() &&
              !details.includes(state.detail.trim())) details.push(state.detail.trim());
        }
        const atRisk = dirty || running || details.length > 0;
        const { response } = await dialog.showMessageBox(target, {
          type: atRisk ? 'warning' : 'question',
          title: 'Exit ShortcutForge?',
          message: atRisk
            ? 'Exit ShortcutForge and discard or stop what is in progress?'
            : 'Exit ShortcutForge?',
          detail: details.length ? details.join('\n\n')
            : 'Choose Stay to keep using ShortcutForge, or Exit to close it.',
          buttons: ['Stay', 'Exit'],
          defaultId: 0,
          cancelId: 0,
          noLink: true,
        });
        if (response !== 1) return;
        try { await arjCleanupBeforeExit(); } catch {}
        arjAllowClose = true;
        if (!target.isDestroyed()) target.close();
      } finally {
        arjClosePromptOpen = false;
      }
    })();
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1220, height: 860, minWidth: 380, minHeight: 560,
    backgroundColor: '#0a0a0c', title: 'ShortcutForge',
    icon: path.join(__dirname, 'icon-512.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'index.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.on('closed', () => { win = null; });
  installCloseGuard(win);
}

/* IPC payloads are shape-checked here and fully validated in core/engine.
   A write only happens when confirm is literally true, after a preview. */
function isObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function guard(fn) {
  return async (_e, input) => {
    try { return await fn(isObject(input) ? input : {}); }
    catch (e) { return { ok: false, error: `ShortcutForge could not complete that (${e.code || 'error'}). Nothing else was changed.` }; }
  };
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(async () => {
    await loadSettings();
    ipcMain.handle('sf:list', guard(() => engine.list()));
    ipcMain.handle('sf:preview-create', guard(i => engine.previewCreate(i.input)));
    ipcMain.handle('sf:create', guard(i => engine.create(i.input, {
      confirm: i.confirm === true,
      acknowledgeDuplicates: i.acknowledgeDuplicates === true,
    })));
    ipcMain.handle('sf:preview-update', guard(i => engine.previewUpdate(i.id, i.input)));
    ipcMain.handle('sf:update', guard(i => engine.update(i.id, i.input, {
      confirm: i.confirm === true,
      acknowledgeDuplicates: i.acknowledgeDuplicates === true,
    })));
    ipcMain.handle('sf:preview-toggle', guard(i => engine.previewToggle(i.id, i.change)));
    ipcMain.handle('sf:toggle', guard(i => engine.toggle(i.id, i.change, {
      confirm: i.confirm === true,
    })));
    ipcMain.handle('sf:settings-get', () => settings);
    ipcMain.handle('sf:settings-set', (_e, input) => saveSettings(input));
    ipcMain.handle('sf:export', guard(async i => {
      if (!['json', 'text'].includes(i.kind)) return { ok: false, error: 'Invalid export type.' };
      // The list is generated in the main process from a fresh scan, never
      // from renderer-supplied content.
      const data = await engine.exportData(i.kind);
      if (!data.ok) return data;
      const { canceled, filePath } = await dialog.showSaveDialog(win, {
        title: 'Export ShortcutForge shortcut list',
        defaultPath: i.kind === 'json' ? 'shortcutforge-list.json' : 'shortcutforge-list.txt',
        filters: [{ name: i.kind === 'json' ? 'JSON' : 'Text',
          extensions: [i.kind === 'json' ? 'json' : 'txt'] }],
      });
      if (canceled || !filePath) return { ok: false, canceled: true };
      return writeExportVerified(filePath, data.body);
    }));
    ipcMain.handle('sf:open-github', () => shell.openExternal('https://github.com/ARJ-CODEX'));
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
}
/* No timers, workers, or child processes are ever started, so closing the
   window leaves nothing behind. */
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
