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
  const tmp = settingsPath() + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(settings, null, 2), { mode: 0o600 });
  await fsp.rename(tmp, settingsPath());
  return settings;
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
      await fsp.writeFile(filePath, data.body, 'utf8');
      return { ok: true, filePath };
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
