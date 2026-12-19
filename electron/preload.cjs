const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopAPI', {
  isDesktop: true,
  minimize: () => ipcRenderer.send('desktop:minimize'),
  close: () => ipcRenderer.send('desktop:close'),
  getDefaultOutputFolder: () => ipcRenderer.invoke('desktop:get-default-output-folder'),
  selectOutputFolder: () => ipcRenderer.invoke('desktop:select-output-folder'),
  openFolder: (folderPath) => ipcRenderer.invoke('desktop:open-folder', folderPath),
  saveFilesToFolder: (payload) => ipcRenderer.invoke('desktop:save-files-to-folder', payload),
});
