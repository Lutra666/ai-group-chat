'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nexusDesktop', {
  getAppInfo: () => ipcRenderer.invoke('nexus:get-app-info'),
  checkForUpdates: () => ipcRenderer.invoke('nexus:check-updates'),
});
