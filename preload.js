'use strict';
/* ShortcutForge preload by A.R.J. Narrow, explicit bridge only. */
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('shortcutForge', {
  list: () => ipcRenderer.invoke('sf:list'),
  previewCreate: input => ipcRenderer.invoke('sf:preview-create', { input }),
  create: (input, acknowledgeDuplicates) => ipcRenderer.invoke('sf:create',
    { input, confirm: true, acknowledgeDuplicates: !!acknowledgeDuplicates }),
  previewUpdate: (id, input) => ipcRenderer.invoke('sf:preview-update', { id, input }),
  update: (id, input, acknowledgeDuplicates) => ipcRenderer.invoke('sf:update',
    { id, input, confirm: true, acknowledgeDuplicates: !!acknowledgeDuplicates }),
  previewToggle: (id, change) => ipcRenderer.invoke('sf:preview-toggle', { id, change }),
  toggle: (id, change) => ipcRenderer.invoke('sf:toggle', { id, change, confirm: true }),
  settingsGet: () => ipcRenderer.invoke('sf:settings-get'),
  settingsSet: s => ipcRenderer.invoke('sf:settings-set', s),
  exportList: kind => ipcRenderer.invoke('sf:export', { kind }),
  openGithub: () => ipcRenderer.invoke('sf:open-github'),
});
