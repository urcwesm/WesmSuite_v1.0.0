const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopAPI', {
  isDesktop: true,
  minimize: () => ipcRenderer.send('desktop:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('desktop:toggle-maximize'),
  getWindowState: () => ipcRenderer.invoke('desktop:get-window-state'),
  onWindowStateChange: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('desktop:window-state', listener);
    return () => ipcRenderer.removeListener('desktop:window-state', listener);
  },
  startWindowDrag: () => ipcRenderer.send('desktop:drag-move-start'),
  endWindowDrag: () => ipcRenderer.send('desktop:drag-move-end'),
  startDragResize: (payload) => ipcRenderer.send('desktop:drag-resize-start', payload),
  moveDragResize: () => ipcRenderer.send('desktop:drag-resize-move'),
  endDragResize: () => ipcRenderer.send('desktop:drag-resize-end'),
  close: () => ipcRenderer.send('desktop:close'),
  getDefaultOutputFolder: () => ipcRenderer.invoke('desktop:get-default-output-folder'),
  selectOutputFolder: (payload) => ipcRenderer.invoke('desktop:select-output-folder', payload),
  openFolder: (folderPath) => ipcRenderer.invoke('desktop:open-folder', folderPath),
  checkExistingFiles: (payload) => ipcRenderer.invoke('desktop:check-existing-files', payload),
  saveFilesToFolder: (payload) => ipcRenderer.invoke('desktop:save-files-to-folder', payload),
  captureScreen: (payload) => ipcRenderer.invoke('desktop:capture-screen', payload),
  readClipboard: () => ipcRenderer.invoke('desktop:read-clipboard'),
  openComplianceWindow: (payload) => ipcRenderer.invoke('desktop:open-compliance-window', payload),
  updateComplianceWindow: (payload) => ipcRenderer.invoke('desktop:update-compliance-window', payload),
  closeComplianceWindow: () => ipcRenderer.invoke('desktop:close-compliance-window'),
  getComplianceWindowData: () => ipcRenderer.invoke('desktop:get-compliance-window-data'),
  onComplianceWindowData: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('desktop:compliance-window-data', listener);
    return () => ipcRenderer.removeListener('desktop:compliance-window-data', listener);
  },
  onComplianceWindowClosed: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = () => callback();
    ipcRenderer.on('desktop:compliance-window-closed', listener);
    return () => ipcRenderer.removeListener('desktop:compliance-window-closed', listener);
  },
  minimizeComplianceWindow: () => ipcRenderer.send('desktop:compliance-window-minimize'),
  toggleMaximizeComplianceWindow: () => ipcRenderer.invoke('desktop:compliance-window-toggle-maximize'),
  closeComplianceWindowSelf: () => ipcRenderer.send('desktop:compliance-window-close'),
  selectFile: (payload) => ipcRenderer.invoke('desktop:select-file', payload),
  readFile: (payload) => ipcRenderer.invoke('desktop:read-file', payload),
  selectSerFolder: (payload) => ipcRenderer.invoke('desktop:select-ser-folder', payload),
  scanSerFolder: (payload) => ipcRenderer.invoke('desktop:scan-ser-folder', payload),
  getExecutableInfo: () => ipcRenderer.invoke('desktop:get-executable-info'),
  applyUpdate: (payload) => ipcRenderer.invoke('desktop:apply-update', payload),
  installStagedUpdate: () => ipcRenderer.invoke('desktop:install-staged-update'),
  opt4GetStatus: () => ipcRenderer.invoke('desktop:opt4-get-status'),
  opt4CheckReady: () => ipcRenderer.invoke('desktop:opt4-check-ready'),
  opt4Calibrate: () => ipcRenderer.invoke('desktop:opt4-calibrate'),
  opt4ExportXml: (payload) => ipcRenderer.invoke('desktop:opt4-export-xml', payload),
  opt4AttachXml: (payload) => ipcRenderer.invoke('desktop:opt4-attach-xml', payload),
  prepareFirefoxExtension: (payload) => ipcRenderer.invoke('desktop:prepare-firefox-extension', payload),
  prepareChromiumExtension: (payload) => ipcRenderer.invoke('desktop:prepare-chromium-extension', payload),
  quickSetupChromiumExtension: (payload) => ipcRenderer.invoke('desktop:quick-setup-chromium-extension', payload),
  openFirefoxDebugging: () => ipcRenderer.invoke('desktop:open-firefox-debugging'),
  quickSetupFirefoxExtension: () => ipcRenderer.invoke('desktop:quick-setup-firefox-extension'),
  onFirefoxSetupProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('desktop:firefox-setup-progress', listener);
    return () => ipcRenderer.removeListener('desktop:firefox-setup-progress', listener);
  },
  onUpdateProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('desktop:update-progress', listener);
    return () => ipcRenderer.removeListener('desktop:update-progress', listener);
  },
});
