'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/**
 * Безпечний місток renderer <-> main.
 * contextIsolation: true, nodeIntegration: false — React-код не має
 * доступу до Node, лише до цих явно дозволених методів.
 */
const info = ipcRenderer.sendSync('app:info-sync');

contextBridge.exposeInMainWorld('swiftlyDesktop', {
  isDesktop: true,
  platform: info.platform,
  appVersion: info.appVersion,
  versions: info.versions,
  userDataDir: info.userDataDir,

  getInfo: () => ipcRenderer.invoke('app:info'),
  openDataFolder: () => ipcRenderer.invoke('app:open-data-folder'),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  notify: (payload) => ipcRenderer.invoke('app:notify', payload),
  saveInvoicePdf: (payload) => ipcRenderer.invoke('invoice:save-pdf', payload),
});
